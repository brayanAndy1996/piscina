import { Inject, Injectable } from '@nestjs/common';
import {
  consultaExcelDeAuditoriaSchema,
  MENSAJE_AUDITORIA_DEMASIADO_GRANDE,
  TIPOS_DE_AUDITORIA,
  TOPE_DE_FILAS_DE_REPORTE,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { type DefinicionDeReporte, type FiltroEnPalabras, reporteDemasiadoGrande } from '../reportes';
import { instantesDelRangoEnLima } from '../reportes/dominio/instantes';
import { resolverConsultaDeAuditoria } from './consulta';
import { CATALOGO, NOMBRE_DE_ACTOR_SIN_PERSONA } from './dominio/catalogo';
import { documentoDeAuditoria, filaDelArchivo, type LecturaDeAuditoria } from './dominio/documento';
import { YA_NO_EXISTE } from './dominio/formato';
import { contenidoDelRegistro, filaDelRegistro } from './filas';
import { leerIds, leerRegistros } from './lectura';
import { leerObjetosDelAlumno } from './objetos-del-alumno';
import { Referencias } from './referencias';

export const ACCION_AUDITORIA_DESCARGADA = 'AUDITORIA_DESCARGADA';

/** Cuántos registros se describen de una vez: una consulta por tabla por lote, y entre lotes el proceso atiende a los demás (criterio 29). */
const REGISTROS_POR_LOTE = 500;

export interface ConsultaDelArchivo {
  readonly desde: string;
  readonly hasta: string;
  readonly tipo?: string | undefined;
  readonly quien?: string | undefined;
  readonly alumnoId?: string | undefined;
}

export interface LecturaDelArchivo extends LecturaDeAuditoria {
  /** Lo pedido, como queda en la auditoría de la descarga. */
  readonly consulta: ConsultaDelArchivo;
}

const esActorSinPersona = (quien: string): quien is keyof typeof NOMBRE_DE_ACTOR_SIN_PERSONA =>
  Object.hasOwn(NOMBRE_DE_ACTOR_SIN_PERSONA, quien);

const cederElProceso = (): Promise<void> => new Promise((resolver) => setImmediate(resolver));

/**
 * El Excel de la auditoría (spec 036, criterios 25 a 29) como una definición más de `ExportacionService`: la cola de los reportes, la nueva comprobación de la
 * sesión con el turno y el archivo en memoria son los suyos. La lectura es la de la lista (mismos tramos e índices), en una sola transacción `REPEATABLE READ`:
 * primero solo los ids, con el corte en el tope más una (422 sin leer de más), y luego por lotes la misma descripción que usa el detalle. Con el archivo armado
 * escribe `AUDITORIA_DESCARGADA`; si no puede, no hay archivo.
 */
@Injectable()
export class ExportacionDeAuditoriaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly auditoria: AuditoriaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ExportacionDeAuditoriaService.name);
  }

  definicion(): DefinicionDeReporte<ConsultaDelArchivo, LecturaDelArchivo> {
    return {
      permiso: 'VER_AUDITORIA',
      nombreEnArchivo: 'auditoria',
      resolver: (_sesion, cruda) =>
        resolverConsultaDeAuditoria(consultaExcelDeAuditoriaSchema, cruda, this.reloj.ahora()),
      leer: (academiaId, consulta) => this.leer(academiaId, consulta),
      documento: documentoDeAuditoria,
      periodoEnElNombre: ({ desde, hasta }) => `${desde}-al-${hasta}`,
      antesDeEntregar: (vigente, lectura, ip) => this.registrarDescarga(vigente, lectura, ip),
    };
  }

  private async leer(academiaId: string, consulta: ConsultaDelArchivo): Promise<LecturaDelArchivo> {
    const desconocidos = new Map<string, Set<string>>();
    const lectura = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumnoId = consulta.alumnoId?.toLowerCase();
        const instante = this.reloj.ahora().toISOString();
        const objetos = alumnoId === undefined ? undefined : await leerObjetosDelAlumno(tx, alumnoId);
        const ids = await leerIds(tx, {
          ...instantesDelRangoEnLima(consulta.desde, consulta.hasta),
          tipo: TIPOS_DE_AUDITORIA.find((tipo) => tipo.valor === consulta.tipo)?.valor,
          quien: consulta.quien,
          objetos,
          limite: TOPE_DE_FILAS_DE_REPORTE + 1,
        });
        if (ids.length > TOPE_DE_FILAS_DE_REPORTE) {
          throw reporteDemasiadoGrande(TOPE_DE_FILAS_DE_REPORTE, MENSAJE_AUDITORIA_DEMASIADO_GRANDE);
        }
        const filas: (string | null)[][] = [];
        for (let desde = 0; desde < ids.length; desde += REGISTROS_POR_LOTE) {
          const registros = await leerRegistros(tx, ids.slice(desde, desde + REGISTROS_POR_LOTE));
          const referencias = await Referencias.leer(tx, registros, true);
          for (const registro of registros) {
            const contenido = contenidoDelRegistro(registro, referencias);
            const motivo = CATALOGO.get(registro.accion)?.motivo;
            filas.push(filaDelArchivo(filaDelRegistro(registro, referencias), contenido, motivo === 'SI'));
            for (const clave of contenido.desconocidos) {
              desconocidos.set(registro.accion, (desconocidos.get(registro.accion) ?? new Set()).add(clave));
            }
          }
          await cederElProceso();
        }
        const filtros = await this.filtrosEnPalabras(tx, consulta, alumnoId);
        return { consulta, desde: consulta.desde, hasta: consulta.hasta, instante, filtros, filas };
      },
      { aislamiento: 'RepeatableRead' },
    );
    // Una vez por operación: el nombre del dato, nunca su valor (criterio 14).
    for (const [operacion, datos] of desconocidos) {
      this.registro.warn(
        { operacion, datos: [...datos] },
        'Auditoría: hay datos guardados que el catálogo no conoce y no se muestran.',
      );
    }
    return lectura;
  }

  /** Los filtros del encabezado, con los nombres de hoy. Lo que no existe en la academia se dice, sin su id. */
  private async filtrosEnPalabras(
    tx: TransaccionAcademia,
    { tipo, quien }: ConsultaDelArchivo,
    alumnoId: string | undefined,
  ): Promise<FiltroEnPalabras[]> {
    const filtros: FiltroEnPalabras[] = [];
    const elTipo = TIPOS_DE_AUDITORIA.find((uno) => uno.valor === tipo);
    if (elTipo !== undefined) filtros.push({ etiqueta: 'Tipo', valor: elTipo.nombre });
    if (quien !== undefined) {
      const persona = esActorSinPersona(quien)
        ? NOMBRE_DE_ACTOR_SIN_PERSONA[quien]
        : await this.nombreDe(tx, 'persona', quien);
      filtros.push({ etiqueta: 'Quién', valor: persona });
    }
    if (alumnoId !== undefined) {
      filtros.push({ etiqueta: 'Alumno', valor: await this.nombreDe(tx, 'alumno', alumnoId) });
    }
    return filtros;
  }

  private async nombreDe(tx: TransaccionAcademia, de: 'persona' | 'alumno', id: string): Promise<string> {
    const filas =
      de === 'persona'
        ? await tx.cliente.$queryRaw<{ nombre: string }[]>`
            SELECT nombres || ' ' || apellidos || CASE WHEN estado = 'INACTIVO'::estado_usuario THEN ' (inactivo)' ELSE '' END AS nombre
              FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND rol <> 'ALUMNO'::rol_usuario`
        : await tx.cliente.$queryRaw<{ nombre: string }[]>`
            SELECT nombres || ' ' || apellidos || CASE WHEN estado::text = 'INACTIVO' THEN ' (inactivo)' ELSE '' END AS nombre
              FROM alumnos WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
    return filas[0]?.nombre ?? YA_NO_EXISTE;
  }

  /**
   * Quién descargó, cuándo, desde qué IP, de qué fechas, con qué filtros y cuántas operaciones (P-3, criterio 28). Como toda escritura pedida por un usuario,
   * empieza por `bloquearActorVigente`: si la persona dejó de estar vigente mientras se armaba, 401 y sin archivo.
   */
  private async registrarDescarga(
    vigente: SesionVerificada,
    { consulta, filas }: LecturaDelArchivo,
    ip: string | null,
  ): Promise<void> {
    const actor = actorDeSesion(vigente);
    const { desde, hasta, tipo, quien, alumnoId } = consulta;
    await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_AUDITORIA_DESCARGADA,
        entidad: 'auditoria',
        entidadId: null,
        // Los filtros que no se pidieron no se guardan (`JSON.stringify` los omite).
        datosDespues: {
          desde,
          hasta,
          tipo,
          quien: quien === undefined || esActorSinPersona(quien) ? quien : quien.toLowerCase(),
          alumnoId: alumnoId?.toLowerCase(),
          cantidad: filas.length,
        },
        ip,
      });
    });
  }
}
