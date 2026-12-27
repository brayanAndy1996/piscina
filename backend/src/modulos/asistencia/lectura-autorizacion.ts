import type { NivelNatacion } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { claseVigenteEnMesSql } from '../clases/vigencia';
import { type CierreVigente, ocurrenciaCerrada } from '../cierres';
import { dentroDeLaVentana, ventanaDeLaClase } from './dominio/ventana';
import { leerClasesDelDia } from './lectura';

/**
 * Lecturas y la escritura de la falta de la autorización fuera de horario (spec 020), sin Nest, con la `tx` de quien llama. Todas filtran por la academia de `tx` (y la RLS lo repite en la base). Las lecturas no
 * bloquean; el bloqueo de las filas lo toma el servicio (`bloquearHorasParaCupo`, la clase y `bloquearFaltasDelDia`) antes de leer «ahora».
 */

/** El mes (Lima) de un día `AAAA-MM-DD`: la vigencia de una clase es por mes (031a). */
export function mesDelDia(dia: string): { anio: number; mes: number } {
  const [anio = 0, mes = 0] = dia.slice(0, 7).split('-').map(Number);
  return { anio, mes };
}

/** Una clase en curso en la que se puede autorizar (criterio 20), con lo que hace falta para armar la respuesta. */
export interface ClaseEnCurso {
  id: string;
  nivel: NivelNatacion;
  horaInicio: string;
  horaFin: string;
  entrenador: { nombres: string; apellidos: string };
}

interface FilaDeClaseEnCurso {
  id: string;
  nivel: NivelNatacion;
  hora_inicio: string;
  hora_fin: string;
  nombres: string;
  apellidos: string;
}

/**
 * Las clases activas y vigentes en el mes de hoy (031a, criterio 9) de la academia con `dia_semana` de hoy cuya ventana `[inicio, fin)` contiene «ahora» y cuya ocurrencia de hoy no está cerrada (con los `cierres` vigentes de hoy), menos las unidas al horario de la matrícula del
 * día del alumno (criterio 20; 038a: vista `horarios_con_clase`). Ordenadas por hora de inicio, nivel e id. La ventana se compara en TypeScript con `ventanaDeLaClase` (Lima), no con la hora de la base.
 */
export async function leerClasesEnCurso(
  tx: TransaccionAcademia,
  entrada: {
    hoy: string;
    diaIso: number;
    ahora: Date;
    matriculaId: string | null;
    cierres: readonly CierreVigente[];
  },
): Promise<ClaseEnCurso[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeClaseEnCurso[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
           u.nombres, u.apellidos
      FROM clases c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND ${claseVigenteEnMesSql('c', mesDelDia(entrada.hoy))} AND c.dia_semana = ${entrada.diaIso}::int
       AND NOT EXISTS (SELECT 1 FROM horarios_con_clase h
                        WHERE h.academia_id = c.academia_id AND h.matricula_id = ${entrada.matriculaId}::uuid AND h.clase_id = c.id)
     ORDER BY c.hora_inicio, c.nivel, c.id`;
  return filas
    .filter(
      (fila) =>
        dentroDeLaVentana(entrada.ahora, ventanaDeLaClase(entrada.hoy, fila.hora_inicio, fila.hora_fin)) &&
        !ocurrenciaCerrada(entrada.hoy, fila.hora_inicio, fila.hora_fin, entrada.cierres),
    )
    .map((fila) => ({
      id: fila.id,
      nivel: fila.nivel,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
      entrenador: { nombres: fila.nombres, apellidos: fila.apellidos },
    }));
}

/**
 * Su clase normal pendiente (definiciones): la clase normal más temprana de la matrícula del día con `dia_semana` de hoy cuyo inicio es posterior a «ahora» y que no está cerrada. Es la que el alumno ya no podrá
 * marcar si se autoriza (DR-2). `null` sin matrícula del día o sin una clase así.
 */
export async function leerClaseNormalPendiente(
  tx: TransaccionAcademia,
  entrada: {
    hoy: string;
    diaIso: number;
    ahora: Date;
    matriculaId: string | null;
    cierres: readonly CierreVigente[];
  },
): Promise<{ horaInicio: string; horaFin: string } | null> {
  if (entrada.matriculaId === null) return null;
  const clases = await leerClasesDelDia(tx, entrada.matriculaId, entrada.diaIso);
  const pendiente = clases.find(
    (clase) =>
      ventanaDeLaClase(entrada.hoy, clase.hora_inicio, clase.hora_fin).inicio.getTime() > entrada.ahora.getTime() &&
      !ocurrenciaCerrada(entrada.hoy, clase.hora_inicio, clase.hora_fin, entrada.cierres),
  );
  return pendiente ? { horaInicio: pendiente.hora_inicio, horaFin: pendiente.hora_fin } : null;
}

/**
 * Cubre con la autorizada la falta de su clase normal de hoy (criterio 9), con `asistencia_id` y `cubierta_en` como el registro posterior (009b, criterio 28). Solo la del alumno, de hoy, sin cubrir, de la
 * matrícula del día y de una hora de su horario de hoy (con clase o sin ella, 038a), que no es la falta de una recuperación de cierre (017b) ni de una agendada (018b). Las filas ya están bloqueadas con
 * `bloquearFaltasDelDia`. Devuelve los ids de las faltas cubiertas (vacío si no había).
 */
export async function cubrirLaFaltaDeSuClase(
  tx: TransaccionAcademia,
  entrada: {
    asistenciaId: string;
    alumnoId: string;
    matriculaId: string;
    hoy: string;
    diaIso: number;
    ahora: Date;
  },
): Promise<string[]> {
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    UPDATE inasistencias i
       SET asistencia_id = ${entrada.asistenciaId}::uuid, cubierta_en = ${entrada.ahora}::timestamptz
     WHERE i.academia_id = ${tx.academiaId}::uuid AND i.alumno_id = ${entrada.alumnoId}::uuid AND i.fecha = ${entrada.hoy}::date AND i.asistencia_id IS NULL
       AND i.matricula_id = ${entrada.matriculaId}::uuid
       AND EXISTS (SELECT 1 FROM matricula_horarios h
                    WHERE h.academia_id = i.academia_id AND h.matricula_id = i.matricula_id
                      AND h.dia_semana = ${entrada.diaIso}::int AND h.hora_inicio = i.hora_inicio)
       AND NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r
                        WHERE r.academia_id = i.academia_id AND r.clase_id = i.clase_id AND r.fecha = i.fecha AND r.vigente)
       AND NOT EXISTS (SELECT 1 FROM recuperaciones_agendadas ra
                        WHERE ra.academia_id = i.academia_id AND ra.alumno_id = i.alumno_id AND ra.clase_id = i.clase_id AND ra.fecha = i.fecha
                          -- Una extra quitada (045a) ya no es la sesión de esa falta.
                          AND (ra.matricula_id IS NULL OR ra.estado = 'AGENDADA'::estado_recuperacion_agendada))
    RETURNING i.id::text AS id`;
  return filas.map((fila) => fila.id).sort();
}

/** Los nombres de un usuario de la academia (quien autorizó): para `fueraDeHorario.autorizadoPor`. */
export async function leerNombresDelUsuario(
  tx: TransaccionAcademia,
  usuarioId: string,
): Promise<{ nombres: string; apellidos: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
    SELECT nombres, apellidos FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${usuarioId}::uuid`;
  return filas[0] ?? null;
}

/** Quién registró una asistencia (`registrado_por`): los nombres de ese usuario de la academia. Para repetir la respuesta de una autorización con `autorizadoPor` (criterio 10). */
export async function leerQuienRegistro(
  tx: TransaccionAcademia,
  asistenciaId: string,
): Promise<{ nombres: string; apellidos: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
    SELECT u.nombres, u.apellidos
      FROM asistencias s
      JOIN usuarios u ON u.academia_id = s.academia_id AND u.id = s.registrado_por
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.id = ${asistenciaId}::uuid`;
  return filas[0] ?? null;
}

/**
 * El alumno de un id para la consulta de las clases en curso (criterio 20), sin bloquear: de la academia de `tx` y nunca un `CLIENTE`. `null` si no existe, es de otra academia, es un `CLIENTE` o `id` no es un UUID.
 */
export async function leerAlumnoParaLaConsulta(
  tx: TransaccionAcademia,
  id: string,
): Promise<{ id: string; nivel: NivelNatacion } | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await tx.cliente.$queryRaw<{ id: string; nivel: NivelNatacion }[]>`
    SELECT id::text AS id, nivel::text AS nivel
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado <> 'CLIENTE'`;
  return filas[0] ?? null;
}

/** El id de la matrícula del día del alumno (`VIGENTE`, del mes de `hoy`, que cubre `hoy`), sin bloquear; `null` si no hay (la consulta de las clases en curso no toma bloqueos). */
export async function leerIdDeLaMatriculaDelDia(
  tx: TransaccionAcademia,
  alumnoId: string,
  hoy: string,
): Promise<string | null> {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND estado = 'VIGENTE'
       AND anio = ${anio}::int AND mes = ${mes}::int
       AND fecha_inicio <= ${hoy}::date AND fecha_fin >= ${hoy}::date`;
  return filas[0]?.id ?? null;
}
