import { Inject, Injectable } from '@nestjs/common';
import {
  type ConsentimientoImagen,
  consentimientoImagenSchema,
  type ConsentimientoImagenVigente,
  consentimientoImagenVigenteSchema,
  esMenorDeEdad,
  type RespuestaConsentimientoImagen,
  respuestaConsentimientoImagenSchema,
  VERSION_CONSENTIMIENTOS,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { ipParaAuditoria } from '../auditoria/ip';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { ArchivosEnDosPasos, type FotoConArchivos } from './archivos-en-dos-pasos';
import { alumnoNoEncontrado } from './errores';
import { type ConsentimientoVigente, leerAlumnoDelAdministrador, leerConsentimientoVigente } from './lectura';

export const ACCION_CONSENTIMIENTO_IMAGEN_REGISTRADO = 'CONSENTIMIENTO_IMAGEN_REGISTRADO';

/** El consentimiento vigente como lo ve recepción: sin IP, versión ni quién lo registró (criterio 23). `registradoEn` es el `aceptado_en` de la fila. */
function aVigente(vigente: ConsentimientoVigente): ConsentimientoImagenVigente {
  return consentimientoImagenVigenteSchema.parse({
    aceptado: vigente.aceptado,
    otorgadoPor: vigente.otorgadoPor,
    origen: vigente.origen,
    registradoEn: vigente.aceptadoEn.toISOString(),
  });
}

/** El resultado del registro: el vigente que queda y si se escribió una fila (201) o ya estaba así (200). */
export interface ResultadoDelRegistro {
  readonly respuesta: RespuestaConsentimientoImagen;
  readonly creada: boolean;
}

/**
 * El consentimiento de imagen (spec 014, criterios 23 y 24; D-07, RNF-05, Ley 29733, DR-5, DR-6; DT-8, DT-12). Lo consultan y lo registran el administrador y la secretaria
 * (`REGISTRAR_INSCRIPCION_Y_COBRO`, celda `TODO`).
 *
 * - **Consultar**: `{ esMenor, vigente }` de un alumno de la academia que no es `CLIENTE` (también un `INACTIVO`), con la fecha de nacimiento y hoy en Lima. Una lectura `REPEATABLE READ`.
 * - **Registrar**: una transacción con el orden de DT-8: `bloquearActorVigente` → la fila del alumno `FOR UPDATE` → «ahora» → el vigente. Si `aceptado` ya es el vigente (o es `false`
 *   sin vigente), 200 sin escribir. Si no, una fila `IMAGEN` de recepción con `aceptado_en = max(ahora, vigente + 1 ms)` (DT-12: el orden entre dos registros con el mismo «ahora» es
 *   estricto), una sola entrada `CONSENTIMIENTO_IMAGEN_REGISTRADO` y, al revocar un vigente aceptado, todas las fotos `VISIBLE` del alumno pasan a `ELIMINADA` y las `SUBIENDO` a
 *   `DESCARTADA` en la misma transacción. Los archivos se borran después de confirmar (DR-6); un fallo del almacén no cambia la respuesta.
 */
@Injectable()
export class ConsentimientoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly archivos: ArchivosEnDosPasos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ConsentimientoService.name);
  }

  /** `GET /api/alumnos/{id}/consentimiento-imagen` (criterio 23). */
  async consultar(academiaId: string, alumnoIdPedido: string): Promise<ConsentimientoImagen> {
    const respuesta = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const hoy = hoyEnLima(this.reloj.ahora());
        const alumno = await leerAlumnoDelAdministrador(tx, alumnoIdPedido);
        const vigente = await leerConsentimientoVigente(tx, alumno.id);
        return {
          esMenor: esMenorDeEdad(alumno.fechaNacimiento, hoy),
          vigente: vigente === null ? null : aVigente(vigente),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return consentimientoImagenSchema.parse(respuesta);
  }

  /** `POST /api/alumnos/{id}/consentimiento-imagen` (criterio 24). */
  async registrar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    aceptado: boolean,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    const actor = actorDeSesion(sesion);
    const resultado = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      if (!PATRON_UUID.test(alumnoIdPedido)) throw alumnoNoEncontrado();
      await tx.cliente.$queryRaw`
        SELECT 1 AS uno FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoIdPedido}::uuid
           FOR UPDATE`;
      // «Ahora», después de los bloqueos.
      const ahora = this.reloj.ahora();
      const alumno = await leerAlumnoDelAdministrador(tx, alumnoIdPedido);
      const vigente = await leerConsentimientoVigente(tx, alumno.id);
      if ((vigente === null && !aceptado) || vigente?.aceptado === aceptado) {
        return {
          creada: false as const,
          vigente,
          eliminadas: [] as FotoConArchivos[],
          descartadas: [] as FotoConArchivos[],
          cantidad: 0,
        };
      }

      // DT-12: la hora es la de ahora, pero nunca igual ni anterior a la del vigente: el orden entre dos registros queda estricto con cualquier reloj.
      const despuesDelVigente = vigente === null ? null : new Date(vigente.aceptadoEn.getTime() + 1);
      const aceptadoEn = despuesDelVigente !== null && despuesDelVigente > ahora ? despuesDelVigente : ahora;
      const otorgadoPor = esMenorDeEdad(alumno.fechaNacimiento, hoyEnLima(ahora)) ? 'APODERADO' : 'TITULAR';
      const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
        INSERT INTO consentimientos (academia_id, alumno_id, registrado_por, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
        VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${actor.id}::uuid, 'IMAGEN'::tipo_consentimiento, ${VERSION_CONSENTIMIENTOS},
                ${aceptadoEn}::timestamptz, ${ipParaAuditoria(ip)}::inet, ${otorgadoPor}::otorgante_consentimiento, ${aceptado}::boolean)
        RETURNING id::text AS id`;
      const consentimientoId = filas[0]?.id;
      if (consentimientoId === undefined) throw new Error('El consentimiento no se guardó.');

      // Revocar (DR-6): las fotos visibles se eliminan y las que se estaban subiendo se descartan, en la misma transacción.
      let eliminadas: FotoConArchivos[] = [];
      let descartadas: FotoConArchivos[] = [];
      let cantidad = 0;
      if (!aceptado) {
        const visibles = await tx.cliente.$queryRaw<{ id: string; archivo_clave: string; miniatura_clave: string }[]>`
          UPDATE multimedia
             SET estado = 'ELIMINADA', eliminada_en = ${ahora}::timestamptz, eliminada_por = ${actor.id}::uuid, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND estado = 'VISIBLE'
          RETURNING id::text AS id, archivo_clave, miniatura_clave`;
        const reservadas = await tx.cliente.$queryRaw<{ id: string; archivo_clave: string; miniatura_clave: string }[]>`
          UPDATE multimedia SET estado = 'DESCARTADA', actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND estado = 'SUBIENDO'
          RETURNING id::text AS id, archivo_clave, miniatura_clave`;
        cantidad = visibles.length;
        const conArchivos = (fila: { id: string; archivo_clave: string; miniatura_clave: string }) => ({
          id: fila.id,
          archivoClave: fila.archivo_clave,
          miniaturaClave: fila.miniatura_clave,
        });
        eliminadas = visibles.map(conArchivos);
        descartadas = reservadas.map(conArchivos);
      }

      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_CONSENTIMIENTO_IMAGEN_REGISTRADO,
        entidad: 'consentimientos',
        entidadId: consentimientoId,
        datosAntes: vigente === null ? null : { aceptado: vigente.aceptado },
        datosDespues: { aceptado, otorgadoPor, multimediaEliminada: cantidad },
        ip,
      });
      const nuevo: ConsentimientoVigente = { aceptado, otorgadoPor, origen: 'RECEPCION', aceptadoEn };
      return { creada: true as const, vigente: nuevo, eliminadas, descartadas, cantidad };
    });

    // Después de confirmar: los archivos de las fotos eliminadas (se anotan) y de las descartadas, cuya subida todavía puede escribir: se borran sin anotar y solo la tarea lo anota,
    // pasado el margen (criterio 33). Un fallo no cambia la respuesta (la tarea lo reintenta).
    if (resultado.eliminadas.length > 0) await this.archivos.borrarYAnotar(actor.academiaId, resultado.eliminadas);
    if (resultado.descartadas.length > 0) await this.archivos.borrarSinAnotar(actor.academiaId, resultado.descartadas);
    return {
      respuesta: respuestaConsentimientoImagenSchema.parse({
        vigente: resultado.vigente === null ? null : aVigente(resultado.vigente),
      }),
      creada: resultado.creada,
    };
  }
}
