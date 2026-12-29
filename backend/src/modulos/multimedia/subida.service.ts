import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type FotoTipo,
  MULTIMEDIA_LADO_GUARDADO,
  MULTIMEDIA_LADO_MINIATURA,
  MULTIMEDIA_MAXIMO_POR_MES,
  type Multimedia,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { anioYMesEnLima } from '../../comun/fechas';
import { medirJpeg, recodificarImagen, reducirJpeg } from '../../comun/http/recodificar-imagen';
import {
  BaseDatos,
  ErrorAcademiaNoEncontrada,
  ErrorAcademiaSuspendida,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { type MesDelEntrenador, leerAlumnoVisible } from '../alumnos';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { exigirAudiencia } from './acceso';
import { ArchivosEnDosPasos, type ClavesDeLaFoto } from './archivos-en-dos-pasos';
import { hayLugarEnElMes } from './dominio/limite';
import { subidaVencida } from './dominio/limpieza';
import { type AudienciaConAcceso, type AudienciaDeMultimedia, estadoAlSubir } from './dominio/visibilidad';
import { alumnoInactivo, claveYaUsada, limiteDeMultimedia, sinConsentimientoDeImagen, subidaEnCurso } from './errores';
import {
  bloquearAlumno,
  contarDelMes,
  leerAlumnoDelAdministrador,
  leerConsentimientoVigente,
  leerFotoConfirmada,
} from './lectura';
import { aMultimedia, type FilaPublicaDeMultimedia } from './respuestas';

const INDICE_DE_LA_CLAVE = 'multimedia_clave_idempotencia_key';

/** El resultado de la subida: la foto y si se creó (201) o ya estaba con esa clave (200). */
export interface ResultadoDeLaSubida {
  readonly multimedia: Multimedia;
  readonly creada: boolean;
}

interface Actor {
  readonly id: string;
  readonly academiaId: string;
  readonly versionToken: number;
}

/** Lo que el servicio decide antes de tocar archivos y guarda para las dos transacciones. */
interface Reserva {
  readonly id: string;
  readonly alumnoId: string;
  readonly claves: ClavesDeLaFoto;
  readonly ancho: number;
  readonly alto: number;
}

/** Las decisiones de la propia transacción (401, 404, 409, academia): con ellas es seguro que no se confirmó nada. */
function esRechazoDeLaTransaccion(error: unknown): boolean {
  return (
    error instanceof ErrorAcademiaNoEncontrada ||
    error instanceof ErrorAcademiaSuspendida ||
    error instanceof ErrorNegocio
  );
}

/**
 * Subir una foto del alumno (spec 014, criterios 9 a 16; HU-22, RN-19, RNF-05; DT-6 a DT-10, DT-18). El tipo, la codificación y el tamaño ya los decidió el lector binario antes de
 * leer el cuerpo; la celda, la cabecera `X-Clave-Idempotencia` y el actor, el controlador. Aquí siguen, en este orden:
 *
 * 1. **Comprobación previa** (una transacción corta, sin bloqueos ni escrituras): actor vigente (401), alumno (404), clave repetida (200 o 409), alumno inactivo (409), consentimiento
 *    (409) y límite del mes (409). Así un alumno ajeno o una imagen inválida no gasta CPU de `sharp`.
 * 2. **La imagen**, fuera de toda transacción: `recodificarImagen` a 1 600 píxeles y la miniatura a 400 (400 `IMAGEN_NO_VALIDA`). Se generan el id, el UUID de las claves y las dos claves.
 * 3. **Reserva** (transacción 1): `bloquearActorVigente` → fila del alumno `FOR UPDATE` → «ahora» y M → alumno del entrenador o del administrador → clave → consentimiento → límite →
 *    `INSERT` `SUBIENDO` con el mes de M (DT-10). El orden de bloqueos es el de DT-8 (el mismo de 010c, 013, el borrado y la revocación).
 * 4. **Archivos**: la foto y la miniatura, una tras otra. Si falla, la fila pasa a `DESCARTADA`, se borra lo que se haya guardado y la respuesta es 500 `ERROR_INTERNO`.
 * 5. **Confirmación** (transacción 2): el mismo orden, otra vez; si algo ya no se cumple (401, 404, 409) la propia transacción deja la fila `DESCARTADA` y, después del `COMMIT`, se
 *    borran los dos archivos. Si no, la del entrenador pasa a `PENDIENTE` y la del administrador a `VISIBLE`, resuelta por él (041b, criterio 39).
 * 6. Un error que no decidió la transacción 2 (no se sabe si se confirmó): se relee el estado con `FOR SHARE` y espera máxima. `PENDIENTE` o `VISIBLE`: 201. `SUBIENDO`: se descarta y
 *    se borran los archivos (500). Si la relectura falla, no se borra nada (500) y la tarea de limpieza decide después.
 *
 * Una foto nunca se sirve mientras está `SUBIENDO`. La subida no se audita (DR-4): la fila guarda quién y cuándo.
 */
@Injectable()
export class SubidaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly archivos: ArchivosEnDosPasos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(SubidaService.name);
  }

  async subir(
    sesion: SesionVerificada,
    audienciaPedida: AudienciaDeMultimedia,
    alumnoIdPedido: string,
    claveDeIdempotencia: string,
    cuerpo: Buffer,
    tipo: FotoTipo,
    ip: string | null,
  ): Promise<ResultadoDeLaSubida> {
    const audiencia = exigirAudiencia(audienciaPedida);
    const actor = actorDeSesion(sesion);
    const clave = claveDeIdempotencia.toLowerCase();

    // 1. Comprobación previa: sin bloqueos, sin escrituras y sin tocar archivos.
    const previa = await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      this.comprobar(tx, actor, audiencia, alumnoIdPedido, clave, ip, false),
    );
    if (previa.tipo === 'REPETIDA') return { multimedia: aMultimedia(previa.foto), creada: false };

    // 2. La imagen, fuera de toda transacción.
    const foto = await recodificarImagen(cuerpo, tipo, MULTIMEDIA_LADO_GUARDADO);
    const miniatura = await reducirJpeg(foto, MULTIMEDIA_LADO_MINIATURA);
    const { ancho, alto } = await medirJpeg(foto);
    const sufijo = randomUUID();
    const carpeta = `academias/${actor.academiaId}/alumnos/${previa.alumnoId}/multimedia`;
    const reserva: Reserva = {
      id: randomUUID(),
      alumnoId: previa.alumnoId,
      claves: { archivoClave: `${carpeta}/foto-${sufijo}.jpg`, miniaturaClave: `${carpeta}/miniatura-${sufijo}.jpg` },
      ancho,
      alto,
    };

    // 3. Reserva de la fila.
    const reservada = await this.reservar(actor, audiencia, alumnoIdPedido, clave, reserva, ip);
    if (reservada.tipo === 'REPETIDA') return { multimedia: aMultimedia(reservada.foto), creada: false };

    // 4. Los dos archivos, después de la reserva y antes de confirmar. Una subida que ya cumplió 15 minutos desde el `creado_en` de su fila no escribe nada (DT-22, criterio 33).
    const guardados = await this.archivos.guardarLosDos(
      actor.academiaId,
      reserva.claves,
      foto,
      miniatura,
      () => !subidaVencida(reservada.creadoEn, this.reloj.ahora()),
    );
    if (!guardados.ok) {
      // Se descarta la fila y se borra lo que se haya escrito, sin anotar `archivos_borrados_en`: solo la tarea lo anota, pasado el margen (criterio 33).
      await this.archivos.descartar(actor.academiaId, reserva.id);
      await this.archivos.borrarSinAnotar(actor.academiaId, [reserva.claves]);
      // Un error nuevo y sin causa: el del almacén lleva la ruta. La respuesta es 500 `ERROR_INTERNO`.
      throw new Error('No se pudo guardar la foto.');
    }

    // 5. Confirmación.
    let resultado: Confirmacion;
    try {
      resultado = await this.confirmar(actor, audiencia, alumnoIdPedido, reserva, ip);
    } catch (error) {
      if (esRechazoDeLaTransaccion(error)) {
        // La academia no responde (suspendida): la fila sigue `SUBIENDO` y la tarea la limpia al reactivarla; los archivos de esta subida no los referencia nadie más.
        await this.archivos.borrarSinFallar(actor.academiaId, reserva.claves.archivoClave);
        await this.archivos.borrarSinFallar(actor.academiaId, reserva.claves.miniaturaClave);
        throw error;
      }
      return this.resolverConfirmacionIncierta(actor, reserva, error);
    }
    if (resultado.tipo === 'RECHAZADA') {
      // La propia transacción dejó la fila `DESCARTADA`: ahora, ya confirmada, se borran los dos archivos, sin anotar (criterio 33).
      await this.archivos.borrarSinAnotar(actor.academiaId, [reserva.claves]);
      throw resultado.error;
    }
    this.registro.info({ academiaId: actor.academiaId }, 'Foto guardada');
    return { multimedia: aMultimedia(resultado.foto), creada: true };
  }

  /**
   * Las comprobaciones comunes, en el orden del criterio 10 d: actor vigente → alumno (404) → clave repetida (200 o 409) → alumno inactivo → consentimiento → límite. Con `bloqueando`
   * toma la fila del alumno `FOR UPDATE` antes de decidir (la reserva); sin él, es la comprobación previa. Devuelve `REPETIDA` con la foto si la clave ya la subió, o `SEGUIR` con
   * el alumno y M (de «ahora», que se lee después de los bloqueos).
   */
  private async comprobar(
    tx: TransaccionAcademia,
    actor: Actor,
    audiencia: AudienciaConAcceso,
    alumnoIdPedido: string,
    clave: string,
    ip: string | null,
    bloqueando: boolean,
  ): Promise<
    { tipo: 'REPETIDA'; foto: FilaPublicaDeMultimedia } | { tipo: 'SEGUIR'; alumnoId: string; mes: MesDelEntrenador }
  > {
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    if (bloqueando) await bloquearAlumno(tx, alumnoIdPedido);
    // «Ahora» y M, después de los bloqueos.
    const mes = anioYMesEnLima(this.reloj.ahora());
    const alumno = await this.alumnoParaSubir(tx, audiencia, alumnoIdPedido);
    const repetida = await this.decidirLaClave(tx, actor.id, clave, alumno.id);
    if (repetida !== null) return { tipo: 'REPETIDA', foto: repetida };
    if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
    const consentimiento = await leerConsentimientoVigente(tx, alumno.id);
    if (consentimiento === null || !consentimiento.aceptado) throw sinConsentimientoDeImagen();
    if (!hayLugarEnElMes(await contarDelMes(tx, alumno.id, mes))) throw limiteDeMultimedia(MULTIMEDIA_MAXIMO_POR_MES);
    return { tipo: 'SEGUIR', alumnoId: alumno.id, mes };
  }

  /** El alumno de la dirección para esta sesión: visible para el entrenador (404 si no, con `INACTIVO` incluido) o de la academia que no es `CLIENTE` (administrador). */
  private async alumnoParaSubir(
    tx: TransaccionAcademia,
    audiencia: AudienciaConAcceso,
    alumnoIdPedido: string,
  ): Promise<{ id: string; estado: string }> {
    if (audiencia === 'ENTRENADOR') {
      const alumno = await leerAlumnoVisible(tx, alumnoIdPedido);
      return { id: alumno.id, estado: 'ACTIVO' };
    }
    const alumno = await leerAlumnoDelAdministrador(tx, alumnoIdPedido);
    return { id: alumno.id, estado: alumno.estado };
  }

  /**
   * La clave de idempotencia del actor (criterio 13 de la 014 y 39 de la 041b): sin fila, `null`; con una `PENDIENTE` o `VISIBLE` del mismo alumno, esa foto (200); con otro alumno,
   * una `RECHAZADA` o una `ELIMINADA` (DT-9), 409 `CLAVE_YA_USADA`; con una `SUBIENDO`, 409 `SUBIDA_EN_CURSO`. Las `DESCARTADA` no cuentan (el índice único parcial las deja fuera).
   */
  private async decidirLaClave(
    tx: TransaccionAcademia,
    actorId: string,
    clave: string,
    alumnoId: string,
  ): Promise<FilaPublicaDeMultimedia | null> {
    const filas = await tx.cliente.$queryRaw<{ id: string; alumno_id: string; estado: string }[]>`
      SELECT id::text AS id, alumno_id::text AS alumno_id, estado::text AS estado FROM multimedia
       WHERE academia_id = ${tx.academiaId}::uuid AND subido_por = ${actorId}::uuid
         AND clave_idempotencia = ${clave}::uuid AND estado <> 'DESCARTADA'`;
    const fila = filas[0];
    if (fila === undefined) return null;
    if (fila.alumno_id !== alumnoId) throw claveYaUsada();
    if (fila.estado === 'SUBIENDO') throw subidaEnCurso();
    if (fila.estado !== 'PENDIENTE' && fila.estado !== 'VISIBLE') throw claveYaUsada();
    const foto = await leerFotoConfirmada(tx, fila.id);
    if (foto === null) throw claveYaUsada();
    return foto;
  }

  /**
   * La transacción 1: decide otra vez con el alumno bloqueado y escribe la fila `SUBIENDO` con el mes de M (DT-10). Con una carrera por la clave contra otro alumno (el bloqueo del
   * alumno no las ordena), el `INSERT` choca con `multimedia_clave_idempotencia_key` y se vuelve a decidir una vez con lo que esa transacción confirmó.
   */
  private async reservar(
    actor: Actor,
    audiencia: AudienciaConAcceso,
    alumnoIdPedido: string,
    clave: string,
    reserva: Reserva,
    ip: string | null,
  ): Promise<{ tipo: 'REPETIDA'; foto: FilaPublicaDeMultimedia } | { tipo: 'RESERVADA'; creadoEn: Date }> {
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
          const decision = await this.comprobar(tx, actor, audiencia, alumnoIdPedido, clave, ip, true);
          if (decision.tipo === 'REPETIDA') return decision;
          const ahora = this.reloj.ahora();
          await tx.cliente.$executeRaw`
            INSERT INTO multimedia (id, academia_id, alumno_id, subido_por, tipo, anio, mes, estado, archivo_clave, miniatura_clave, ancho, alto,
                                    clave_idempotencia, creado_en, actualizado_en)
            VALUES (${reserva.id}::uuid, ${tx.academiaId}::uuid, ${decision.alumnoId}::uuid, ${actor.id}::uuid, 'FOTO'::tipo_multimedia,
                    ${decision.mes.anio}::smallint, ${decision.mes.mes}::smallint, 'SUBIENDO'::estado_multimedia,
                    ${reserva.claves.archivoClave}, ${reserva.claves.miniaturaClave}, ${reserva.ancho}::smallint, ${reserva.alto}::smallint,
                    ${clave}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)`;
          return { tipo: 'RESERVADA' as const, creadoEn: ahora };
        });
      } catch (error) {
        if (restriccionDeUnicidadViolada(error) === INDICE_DE_LA_CLAVE) {
          if (intento === 0) continue;
          throw claveYaUsada();
        }
        throw error;
      }
    }
  }

  /**
   * La transacción 2 (criterio 14): vuelve a comprobar actor, alumno y consentimiento con el mismo orden de bloqueos y pasa la fila a `PENDIENTE` (entrenador) o `VISIBLE`
   * (administrador, como quien resuelve) con un `UPDATE … WHERE estado = 'SUBIENDO'`. Si una comprobación falla (401, 404, 409), la propia transacción deja la fila `DESCARTADA` y se confirma: el error se lanza después, con el `COMMIT` hecho (si se
   * lanzara dentro, el `ROLLBACK` dejaría la fila `SUBIENDO`). El mes de la foto es el de la reserva (DT-10). No vuelve a mirar el límite del mes:
   * la fila ya cuenta en él.
   */
  private async confirmar(
    actor: Actor,
    audiencia: AudienciaConAcceso,
    alumnoIdPedido: string,
    reserva: Reserva,
    ip: string | null,
  ): Promise<Confirmacion> {
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      try {
        await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        await bloquearAlumno(tx, reserva.alumnoId);
        const ahora = this.reloj.ahora();
        const alumno = await this.alumnoParaSubir(tx, audiencia, alumnoIdPedido);
        if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
        const consentimiento = await leerConsentimientoVigente(tx, alumno.id);
        if (consentimiento === null || !consentimiento.aceptado) throw sinConsentimientoDeImagen();
        const estado = estadoAlSubir(audiencia);
        // La del administrador nace aprobada por él; la del entrenador, sin resolver.
        const resueltaPor = estado === 'VISIBLE' ? actor.id : null;
        const resueltaEn = estado === 'VISIBLE' ? ahora : null;
        const actualizadas = await tx.cliente.$queryRaw<{ id: string }[]>`
          UPDATE multimedia
             SET estado = ${estado}::estado_multimedia, resuelta_por = ${resueltaPor}::uuid, resuelta_en = ${resueltaEn}::timestamptz,
                 actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${reserva.id}::uuid AND estado = 'SUBIENDO'
          RETURNING id::text AS id`;
        if (actualizadas.length === 0) {
          // La tarea de limpieza la descartó (una subida de más de 15 minutos): no hay fila que mostrar y los archivos hay que borrarlos.
          return { tipo: 'RECHAZADA' as const, error: new Error('La subida venció antes de confirmarse.') };
        }
        const confirmada = await leerFotoConfirmada(tx, reserva.id);
        if (confirmada === null) throw new Error('La foto confirmada no se encuentra en su propia transacción.');
        return { tipo: 'CONFIRMADA' as const, foto: confirmada };
      } catch (error) {
        if (!(error instanceof ErrorNegocio)) throw error;
        // Una decisión de negocio (401, 404 o 409): la fila queda `DESCARTADA` en esta misma transacción.
        const ahora = this.reloj.ahora();
        await tx.cliente.$executeRaw`
          UPDATE multimedia SET estado = 'DESCARTADA', actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${reserva.id}::uuid AND estado = 'SUBIENDO'`;
        return { tipo: 'RECHAZADA' as const, error };
      }
    });
  }

  /**
   * La confirmación terminó con un error que no decidió ella (criterio 14). Se relee el estado: `PENDIENTE` o `VISIBLE` (la base confirmó): 201 con la foto y los archivos se
   * conservan;
   * `SUBIENDO` (no se confirmó): se descarta, se borran los dos archivos y se relanza el error original (500); si la relectura falla o la espera se agota, no se borra nada y
   * se relanza el original: la tarea de limpieza decide después.
   */
  private async resolverConfirmacionIncierta(
    actor: Actor,
    reserva: Reserva,
    errorOriginal: unknown,
  ): Promise<ResultadoDeLaSubida> {
    const estado = await this.archivos.releerEstado(actor.academiaId, reserva.id, errorOriginal);
    if (estado === 'PENDIENTE' || estado === 'VISIBLE') {
      const foto = await this.releerFotoConfirmada(actor.academiaId, reserva.id);
      if (foto !== null) {
        this.registro.info({ academiaId: actor.academiaId }, 'Foto guardada');
        return { multimedia: aMultimedia(foto), creada: true };
      }
      throw errorOriginal;
    }
    if (estado === 'SUBIENDO' || estado === 'OTRO') {
      if (await this.archivos.descartar(actor.academiaId, reserva.id)) {
        await this.archivos.borrarSinAnotar(actor.academiaId, [reserva.claves]);
      }
    }
    throw errorOriginal;
  }

  /** La foto ya confirmada tras una confirmación incierta; `null` si no se puede leer (la subida responde 500 y la foto queda como está). */
  private async releerFotoConfirmada(academiaId: string, id: string): Promise<FilaPublicaDeMultimedia | null> {
    try {
      return await this.baseDatos.conAcademia(academiaId, (tx) => leerFotoConfirmada(tx, id));
    } catch {
      return null;
    }
  }
}

type Confirmacion = { tipo: 'CONFIRMADA'; foto: FilaPublicaDeMultimedia } | { tipo: 'RECHAZADA'; error: Error };
