import {
  type Carnet,
  carnetSchema,
  contenidoQr,
  type EstadoConCarnet,
  type NivelNatacion,
} from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { elegirMatriculaDelCarnet, vigenteHoy } from './dominio/matricula-del-carnet';

/**
 * La consulta y el armado del carnet de un alumno (spec 008a, criterios 4 a 10), para uno o para varios: los usan el carnet individual y «descargar todos»
 * (047b, criterio 34), de modo que las dos tarjetas de una persona no se puedan separar. La foto se lee aparte, fuera de la transacción.
 */
export interface FilaDelAlumnoDelCarnet {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  nivel: NivelNatacion;
  estado: EstadoConCarnet;
  foto_clave: string | null;
  qr_token: string | null;
  qr_generado_en: Date | null;
  academia_nombre: string;
}

export interface FilaDeMatriculaDelCarnet {
  alumno_id: string;
  estado: 'VIGENTE' | 'FINALIZADA';
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
  creado_en: Date;
  plan: string;
  clases: { diaSemana: number; horaInicio: string; horaFin: string }[];
}

/**
 * Los alumnos de la academia de `tx` por sus ids, o el de una cuenta. `sinClientes` deja fuera al `CLIENTE` (RN-05), que no tiene carnet individual; el de una cuenta tampoco lo trae.
 * «Descargar todos» no lo pide: ahí decide la mensualidad, no `alumnos.estado` (047b, «Alumno activo para la descarga»).
 */
export function leerAlumnosParaCarnet(
  tx: TransaccionAcademia,
  criterio: { readonly alumnoIds: readonly string[]; readonly sinClientes: boolean } | { readonly usuarioId: string },
): Promise<FilaDelAlumnoDelCarnet[]> {
  if ('usuarioId' in criterio) {
    return tx.cliente.$queryRaw<FilaDelAlumnoDelCarnet[]>`
      SELECT a.id::text AS id, a.nombres, a.apellidos, a.dni, a.nivel::text AS nivel, a.estado::text AS estado, a.foto_clave,
             a.qr_token, a.qr_generado_en, ac.nombre AS academia_nombre
        FROM alumnos a JOIN academias ac ON ac.id = a.academia_id
       WHERE a.academia_id = ${tx.academiaId}::uuid AND a.usuario_id = ${criterio.usuarioId}::uuid AND a.estado <> 'CLIENTE'`;
  }
  return tx.cliente.$queryRaw<FilaDelAlumnoDelCarnet[]>`
    SELECT a.id::text AS id, a.nombres, a.apellidos, a.dni, a.nivel::text AS nivel, a.estado::text AS estado, a.foto_clave,
           a.qr_token, a.qr_generado_en, ac.nombre AS academia_nombre
      FROM alumnos a JOIN academias ac ON ac.id = a.academia_id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ANY(${[...criterio.alumnoIds]}::uuid[])
       AND (NOT ${criterio.sinClientes}::boolean OR a.estado <> 'CLIENTE')`;
}

/** Las matrículas `VIGENTE` y `FINALIZADA` de esos alumnos, con su plan y sus clases, en una sola consulta. */
export function leerMatriculasParaCarnet(
  tx: TransaccionAcademia,
  alumnoIds: readonly string[],
): Promise<FilaDeMatriculaDelCarnet[]> {
  return tx.cliente.$queryRaw<FilaDeMatriculaDelCarnet[]>`
    SELECT m.alumno_id::text AS alumno_id, m.estado::text AS estado, m.anio::int AS anio, m.mes::int AS mes,
           to_char(m.fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(m.fecha_fin, 'YYYY-MM-DD') AS hasta, m.creado_en, p.nombre AS plan,
           COALESCE((
             SELECT json_agg(json_build_object(
                      'diaSemana', h.dia_semana::int,
                      'horaInicio', to_char(h.hora_inicio, 'HH24:MI'),
                      'horaFin', to_char(h.hora_fin, 'HH24:MI'))
                    ORDER BY h.dia_semana, h.hora_inicio)
               FROM horarios_con_clase h
              WHERE h.academia_id = m.academia_id AND h.matricula_id = m.id
           ), '[]'::json) AS clases
      FROM matriculas m JOIN planes p ON p.academia_id = m.academia_id AND p.id = m.plan_id
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ANY(${[...alumnoIds]}::uuid[])
       AND m.estado IN ('VIGENTE', 'FINALIZADA')`;
}

/**
 * El carnet de un alumno a partir de su fila, sus matrículas, su foto ya leída y «hoy» en Lima. Se valida con `carnetSchema`: si sobrara un campo, falla en lugar de
 * filtrarlo.
 */
export function armarCarnet(
  alumno: FilaDelAlumnoDelCarnet,
  matriculas: readonly FilaDeMatriculaDelCarnet[],
  foto: string | null,
  hoy: string,
): Carnet {
  const elegida = elegirMatriculaDelCarnet(
    matriculas.map((fila) => ({ ...fila, creadoEn: fila.creado_en })),
    hoy,
  );
  return carnetSchema.parse({
    academia: { nombre: alumno.academia_nombre },
    alumno: {
      id: alumno.id,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      dni: alumno.dni,
      nivel: alumno.nivel,
      estado: alumno.estado,
    },
    foto,
    matricula: elegida
      ? {
          plan: elegida.plan,
          clases: elegida.clases.map(({ diaSemana, horaInicio, horaFin }) => ({ diaSemana, horaInicio, horaFin })),
          desde: elegida.desde,
          hasta: elegida.hasta,
          vigenteHoy: vigenteHoy(elegida, hoy),
        }
      : null,
    qr:
      alumno.qr_token !== null && alumno.qr_generado_en !== null
        ? { contenido: contenidoQr(alumno.qr_token), generadoEn: alumno.qr_generado_en.toISOString() }
        : null,
  });
}
