import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type RegistrarAsistenciaEntrenadorManual,
  type ResultadoAsistenciaEntrenador,
  resultadoAsistenciaEntrenadorSchema,
  tokenDelContenidoQrEntrenador,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { horaEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { estadoDeLlegada } from '../asistencia/dominio/llegada';
import { ventanaDeLaClase } from '../asistencia/dominio/ventana';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente, type FilaBloqueada } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearCierresCompartido } from '../cierres/bloqueo';
import { leerConfiguracion } from '../configuracion/lectura';
import { analizarBloques, continuaHasta } from './dominio/bloque';
import { decidirLectura, decidirRegistro, fechaPermitida } from './dominio/decision';
import { planificarPendientes } from './dominio/pendientes';
import { claveDeSesion, type MarcaDeSesion, type SesionDeEntrenador } from './dominio/tipos';
import { claveYaUsada, noEncontrado, qrDeEntrenadorNoReconocido, rechazoDeEntrenador } from './errores';
import { insertarAsistencia } from './escritura';
import {
  type AsistenciaLeida,
  type DatosDelRango,
  type EntrenadorLeido,
  leerAsistenciaPorClave,
  leerEntrenadores,
  leerSesionesDeEntrenadores,
} from './lectura';
import { aAsistenciaDeRespuesta, aClaseDeRespuesta, aEntrenador, claseGuardada } from './respuestas';

/** Lo que responde el marcado: el resultado y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface MarcadoDeEntrenador {
  readonly resultado: ResultadoAsistenciaEntrenador;
  readonly creado: boolean;
}

type Actor = ReturnType<typeof actorDeSesion>;

const RESTRICCION_POR_SESION = 'asistencias_entrenador_una_por_sesion_key';
const RESTRICCION_POR_HORA = 'asistencias_entrenador_una_por_hora_key';
const RESTRICCION_CLAVE = 'asistencias_entrenador_clave_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;

/**
 * El marcado de la llegada de un entrenador, por QR y a mano (spec 035a, criterios 6 a 16). La academia sale siempre de la sesión. Una sola transacción, en este orden:
 *
 * 1. Por QR, el entrenador se busca sin bloquear por `(academia, token)`; a mano, llega en el cuerpo.
 * 2. `bloquearActorVigente` con el entrenador como objetivo: las dos filas de `usuarios` (ordena las marcas del mismo entrenador, su desactivación y la regeneración de su QR). El 401 gana a todo.
 * 3. Por QR, el token se relee con la fila ya bloqueada. El consultivo compartido de los cierres: un cierre que se está registrando se espera y se ve.
 * 4. La clave, «ahora» (después de todos los bloqueos), las sesiones y la decisión pura (`dominio/decision.ts`); el `INSERT` (y la auditoría, a mano).
 *
 * Dos entrenadores sobre la misma sesión se ordenan con el único parcial: el que choca se revierte, vuelve a decidir una vez y responde 409. No toca nada de los alumnos, la caja ni las clases.
 */
@Injectable()
export class MarcadoEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
    private readonly auditoria: AuditoriaService,
  ) {
    this.registro.setContext(MarcadoEntrenadorService.name);
  }

  marcarPorQr(
    sesion: SesionVerificada,
    contenido: string,
    claveIdempotencia: string,
    ip: string | null,
  ): Promise<MarcadoDeEntrenador> {
    const actor = actorDeSesion(sesion);
    const token = tokenDelContenidoQrEntrenador(contenido);
    const clave = claveIdempotencia.toLowerCase();
    return this.conReintento(actor, 'ASISTENCIA_YA_REGISTRADA', (tx) => this.leerQr(tx, actor, token, clave, ip));
  }

  registrarAMano(
    sesion: SesionVerificada,
    datos: RegistrarAsistenciaEntrenadorManual,
    ip: string | null,
  ): Promise<MarcadoDeEntrenador> {
    const actor = actorDeSesion(sesion);
    return this.conReintento(actor, 'CLASE_YA_REGISTRADA', (tx) => this.registrar(tx, actor, datos, ip));
  }

  /** Repite una vez ante un choque de unicidad (vuelve a decidir con lo que la otra transacción confirmó) y, si vuelve a chocar, el 409 que corresponde. */
  private async conReintento(
    actor: Actor,
    codigoDelChoque: 'ASISTENCIA_YA_REGISTRADA' | 'CLASE_YA_REGISTRADA',
    trabajo: (tx: TransaccionAcademia) => Promise<MarcadoDeEntrenador>,
  ): Promise<MarcadoDeEntrenador> {
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, trabajo);
      } catch (error) {
        const restriccion = restriccionDeUnicidadViolada(error);
        const conocida =
          restriccion === RESTRICCION_POR_SESION ||
          restriccion === RESTRICCION_POR_HORA ||
          restriccion === RESTRICCION_CLAVE;
        if (conocida && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (restriccion === RESTRICCION_CLAVE) throw claveYaUsada();
        if (restriccion === RESTRICCION_POR_HORA) throw rechazoDeEntrenador('ENTRENADOR_OCUPADO');
        if (restriccion === RESTRICCION_POR_SESION) throw rechazoDeEntrenador(codigoDelChoque);
        throw error;
      }
    }
  }

  private async leerQr(
    tx: TransaccionAcademia,
    actor: Actor,
    token: string | null,
    clave: string,
    ip: string | null,
  ): Promise<MarcadoDeEntrenador> {
    const candidato = token === null ? null : await this.entrenadorDelToken(tx, token);
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: candidato ?? undefined, registro: this.registro, ip },
    );
    if (token === null || candidato === null) throw qrDeEntrenadorNoReconocido();
    // Con la fila bloqueada: si el QR se regeneró mientras se esperaba, el anterior ya no sirve.
    if ((await this.entrenadorDelToken(tx, token)) !== candidato || objetivo?.rol !== 'ENTRENADOR') {
      throw qrDeEntrenadorNoReconocido();
    }
    await bloquearCierresCompartido(tx);

    const previa = await leerAsistenciaPorClave(tx, clave);
    if (previa) {
      if (previa.entrenadorId !== objetivo.id || previa.metodo !== 'QR') throw claveYaUsada();
      return this.repetir(tx, previa);
    }

    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const entrenadores = await leerEntrenadores(tx);
    const entrenador = this.exigirEntrenador(entrenadores, objetivo);
    if (objetivo.estado !== 'ACTIVO') {
      throw rechazoDeEntrenador('ENTRENADOR_INACTIVO', { entrenador: aEntrenador(entrenador) });
    }

    const datos = await leerSesionesDeEntrenadores(tx, { desde: hoy, hasta: hoy });
    const decision = decidirLectura({
      ahora,
      fecha: hoy,
      entrenadorId: objetivo.id,
      sesiones: datos.sesiones,
      particulares: datos.particulares,
      cierres: datos.cierres,
    });
    if (decision.tipo === 'RECHAZO') {
      const reemplazo =
        decision.codigo === 'CLASE_REEMPLAZADA' && decision.marca
          ? entrenadores.get(decision.marca.entrenadorId)
          : undefined;
      const mensaje =
        decision.codigo === 'SIN_CLASE_AHORA' && decision.proxima
          ? `Su clase es a las ${decision.proxima.horaInicio}. Puede marcar desde las ${decision.proxima.desde}`
          : reemplazo
            ? `Su clase la está cubriendo ${reemplazo.nombres} ${reemplazo.apellidos}.`
            : undefined;
      throw rechazoDeEntrenador(
        decision.codigo,
        {
          entrenador: aEntrenador(entrenador),
          clase: decision.sesion ? aClaseDeRespuesta(decision.sesion) : null,
          asistencia: decision.marca ? aAsistenciaDeRespuesta(decision.marca, hoy) : null,
          reemplazadoPor: reemplazo ? aEntrenador(reemplazo) : null,
          proxima: decision.proxima,
        },
        mensaje,
      );
    }

    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const { inicio } = ventanaDeLaClase(hoy, decision.sesion.horaInicio, decision.sesion.horaFin);
    const marca: MarcaDeSesion = {
      id: randomUUID(),
      entrenadorId: objetivo.id,
      tipo: 'TITULAR',
      llegadaEn: ahora,
      estadoLlegada: estadoDeLlegada(ahora, inicio, configuracion.toleranciaTardanzaMinutos),
      metodo: 'QR',
      motivo: null,
      registradoPor: actor.id,
      continuaDe: null,
    };
    await insertarAsistencia(tx, { marca, sesion: decision.sesion, registradoEn: ahora, clave });
    return this.responder(entrenador, marca, decision.sesion, datos, true);
  }

  private async registrar(
    tx: TransaccionAcademia,
    actor: Actor,
    datos: RegistrarAsistenciaEntrenadorManual,
    ip: string | null,
  ): Promise<MarcadoDeEntrenador> {
    const clave = datos.claveIdempotencia.toLowerCase();
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: datos.entrenadorId, registro: this.registro, ip },
    );
    // Primero lo que no existe: el entrenador (que sea entrenador) y la clase, de esta academia.
    if (!PATRON_UUID.test(datos.entrenadorId) || objetivo?.rol !== 'ENTRENADOR') throw noEncontrado();
    const claseId = await this.exigirClase(tx, datos.claseId);
    await bloquearCierresCompartido(tx);

    const tipo = datos.reemplazo ? 'REEMPLAZO' : 'TITULAR';
    const previa = await leerAsistenciaPorClave(tx, clave);
    if (previa) {
      const misma =
        previa.entrenadorId === objetivo.id &&
        previa.claseId === claseId &&
        previa.fecha === datos.fecha &&
        previa.tipo === tipo &&
        previa.metodo === 'MANUAL';
      if (!misma) throw claveYaUsada();
      return this.repetir(tx, previa);
    }

    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const entrenadores = await leerEntrenadores(tx);
    const entrenador = this.exigirEntrenador(entrenadores, objetivo);
    if (objetivo.estado !== 'ACTIVO') {
      throw rechazoDeEntrenador('ENTRENADOR_INACTIVO', { entrenador: aEntrenador(entrenador) });
    }

    // Antes de leer nada de esa fecha (también lo dice `decidirRegistro`, en este mismo orden).
    if (!fechaPermitida(datos.fecha, hoy)) {
      throw rechazoDeEntrenador('FECHA_NO_PERMITIDA', { entrenador: aEntrenador(entrenador) });
    }
    const delDia = await leerSesionesDeEntrenadores(tx, { desde: datos.fecha, hasta: datos.fecha });
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const decision = decidirRegistro({
      ahora,
      hoy,
      fecha: datos.fecha,
      entrenadorId: objetivo.id,
      claseId,
      reemplazo: datos.reemplazo,
      horaLlegada: datos.horaLlegada ?? null,
      toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
      sesiones: delDia.sesiones,
      particulares: delDia.particulares,
    });
    if (decision.tipo === 'RECHAZO') {
      const reemplazo =
        decision.marca?.tipo === 'REEMPLAZO' ? entrenadores.get(decision.marca.entrenadorId) : undefined;
      throw rechazoDeEntrenador(
        decision.codigo,
        {
          entrenador: aEntrenador(entrenador),
          clase: decision.sesion ? aClaseDeRespuesta(decision.sesion) : null,
          asistencia: decision.marca ? aAsistenciaDeRespuesta(decision.marca, datos.fecha) : null,
          reemplazadoPor: reemplazo ? aEntrenador(reemplazo) : null,
        },
        decision.codigo === 'CLASE_CERRADA' ? 'Esa clase está cerrada ese día.' : undefined,
      );
    }

    const marca: MarcaDeSesion = {
      id: randomUUID(),
      entrenadorId: objetivo.id,
      tipo,
      llegadaEn: decision.llegadaEn,
      estadoLlegada: decision.estadoLlegada,
      metodo: 'MANUAL',
      motivo: datos.motivo,
      registradoPor: actor.id,
      continuaDe: null,
    };
    await insertarAsistencia(tx, { marca, sesion: decision.sesion, registradoEn: ahora, clave });
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'ASISTENCIA_ENTRENADOR_REGISTRADA',
      entidad: 'asistencia_entrenador',
      entidadId: marca.id,
      motivo: datos.motivo,
      datosDespues: {
        entrenadorId: objetivo.id,
        claseId,
        fecha: datos.fecha,
        horaInicio: decision.sesion.horaInicio,
        tipo,
        horaLlegada: horaEnLima(marca.llegadaEn),
        estadoLlegada: marca.estadoLlegada,
      },
      ip,
    });
    const resultado = this.responder(entrenador, marca, decision.sesion, delDia, true);
    // En una fecha anterior a hoy, o en un reemplazo, las clases seguidas de esta marca que ya terminaron se guardan en el acto (criterio 13; DT-16): la tarea solo mira hoy y ayer, y la respuesta ya dice hasta cuándo vale.
    if (datos.fecha < hoy || tipo === 'REEMPLAZO') {
      await this.guardarSeguidas(
        tx,
        ahora,
        marca,
        decision.sesion,
        delDia,
        entrenadores,
        configuracion.toleranciaTardanzaMinutos,
      );
    }
    return resultado;
  }

  /** Las seguidas ya terminadas de la marca recién hecha. No registra faltas. */
  private async guardarSeguidas(
    tx: TransaccionAcademia,
    ahora: Date,
    marca: MarcaDeSesion,
    sesion: SesionDeEntrenador,
    datos: DatosDelRango,
    entrenadores: ReadonlyMap<string, EntrenadorLeido>,
    toleranciaMinutos: number,
  ): Promise<void> {
    const sesiones = datos.sesiones.map((otra) =>
      claveDeSesion(otra.claseId, otra.fecha) === claveDeSesion(sesion.claseId, sesion.fecha)
        ? { ...otra, marca }
        : otra,
    );
    const cubiertas = new Set([marca.id]);
    const pendientes = planificarPendientes({
      ahora,
      sesiones,
      particulares: datos.particulares,
      entrenadores,
      conAlumnos: new Set(),
      toleranciaMinutos,
      nuevoId: randomUUID,
    });
    for (const pendiente of pendientes) {
      if (pendiente.tipo !== 'SEGUIDA' || !cubiertas.has(pendiente.marca.continuaDe ?? '')) continue;
      const creada = await insertarAsistencia(
        tx,
        { marca: pendiente.marca, sesion: pendiente.sesion, registradoEn: ahora, clave: null },
        true,
      );
      if (creada) cubiertas.add(pendiente.marca.id);
    }
  }

  /** El 200 de un reintento con la misma clave: la misma asistencia, aunque desde entonces haya cambiado el estado del entrenador o se anulara. */
  private async repetir(tx: TransaccionAcademia, previa: AsistenciaLeida): Promise<MarcadoDeEntrenador> {
    const entrenadores = await leerEntrenadores(tx);
    const entrenador = entrenadores.get(previa.entrenadorId);
    if (!entrenador) throw noEncontrado();
    const datos = await leerSesionesDeEntrenadores(tx, { desde: previa.fecha, hasta: previa.fecha });
    const sesion = datos.sesiones.find((candidata) => candidata.claseId === previa.claseId);
    const clase = datos.clases.find((candidata) => candidata.id === previa.claseId);
    if (!clase) throw noEncontrado();
    const hasta =
      sesion?.marca?.id === previa.id
        ? continuaHasta(
            previa.claseId,
            previa.fecha,
            analizarBloques(entrenador.id, datos.sesiones, datos.particulares),
          )
        : null;
    return {
      resultado: resultadoAsistenciaEntrenadorSchema.parse({
        entrenador: aEntrenador(entrenador),
        asistencia: aAsistenciaDeRespuesta(previa, previa.fecha),
        clase: claseGuardada(clase, previa),
        continuaHasta: hasta,
        repetida: true,
      }),
      creado: false,
    };
  }

  private responder(
    entrenador: EntrenadorLeido,
    marca: MarcaDeSesion,
    sesion: SesionDeEntrenador,
    datos: DatosDelRango,
    creado: boolean,
  ): MarcadoDeEntrenador {
    const sesiones = datos.sesiones.map((otra) => (otra.claseId === sesion.claseId ? { ...otra, marca } : otra));
    const analisis = analizarBloques(entrenador.id, sesiones, datos.particulares);
    return {
      resultado: resultadoAsistenciaEntrenadorSchema.parse({
        entrenador: aEntrenador(entrenador),
        asistencia: aAsistenciaDeRespuesta(marca, sesion.fecha),
        clase: aClaseDeRespuesta(sesion),
        continuaHasta: continuaHasta(sesion.claseId, sesion.fecha, analisis),
        repetida: false,
      }),
      creado,
    };
  }

  private exigirEntrenador(
    entrenadores: ReadonlyMap<string, EntrenadorLeido>,
    objetivo: FilaBloqueada,
  ): EntrenadorLeido {
    const entrenador = entrenadores.get(objetivo.id);
    if (!entrenador) throw new Error('El entrenador bloqueado no devolvió fila.');
    return entrenador;
  }

  private async exigirClase(tx: TransaccionAcademia, claseId: string): Promise<string> {
    if (!PATRON_UUID.test(claseId)) throw noEncontrado();
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid`;
    const fila = filas[0];
    if (!fila) throw noEncontrado();
    return fila.id;
  }

  private async entrenadorDelToken(tx: TransaccionAcademia, token: string): Promise<string | null> {
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT entrenador_id::text AS id FROM qr_entrenadores WHERE academia_id = ${tx.academiaId}::uuid AND token = ${token}`;
    return filas[0]?.id ?? null;
  }
}
