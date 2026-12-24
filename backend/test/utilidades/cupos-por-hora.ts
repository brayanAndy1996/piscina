// spec: 038-cupo-por-hora (pruebas protegidas)
import { ejecutarComo } from './base-datos';
import type { Retenedor } from './planes-clases';

/**
 * Ayudas de la 038b para el cupo por hora (`cupos_por_hora`, criterio 16) y para traducir los ids de clase de las pruebas
 * anteriores al `horario` (día y hora) de los contratos nuevos (criterio 23). Solo SQL: nada de la implementación.
 */

/** El cupo que siembran los escenarios en las horas que usan; las pruebas de cupo escriben el suyo con `ponerCupo`. */
export const CUPO_DE_SIEMBRA = 50;

// ---------------------------------------------------------------------------------------------------------------------
// Traducción de ids de clase a día y hora
// ---------------------------------------------------------------------------------------------------------------------

export interface DiaYHora {
  diaSemana: number;
  horaInicio: string;
}

const clasesConocidas = new Map<string, DiaYHora>();

/** Recuerda el día y la hora de una clase creada por las utilidades (el día, la hora y el nivel de una clase no cambian). */
export function registrarClase(id: string, diaSemana: number, horaInicio: string): void {
  clasesConocidas.set(id.toLowerCase(), { diaSemana, horaInicio: horaInicio.slice(0, 5) });
}

/** El día y la hora de una clase sembrada. */
export function diaYHoraDeClase(claseId: string): DiaYHora {
  const conocida = clasesConocidas.get(claseId.toLowerCase());
  if (conocida === undefined) {
    throw new Error(`Utilidad de pruebas: la clase ${claseId} no se sembró con las utilidades (falta registrarClase).`);
  }
  return { ...conocida };
}

/** El `horario` (lista de `{ diaSemana, horaInicio }`) de los ids de clase de una prueba anterior, en el orden dado. */
export function horarioDeClases(claseIds: readonly string[]): DiaYHora[] {
  return claseIds.map(diaYHoraDeClase);
}

// ---------------------------------------------------------------------------------------------------------------------
// Esquema: la tabla nueva y la columna que se retira (para que las siembras funcionen antes y después de la migración)
// ---------------------------------------------------------------------------------------------------------------------

let tablaDeCupos = false;
let columnaAforo: boolean | undefined;

async function hayTablaDeCupos(): Promise<boolean> {
  if (tablaDeCupos) return true;
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.cupos_por_hora') IS NOT NULL AS existe`,
  );
  tablaDeCupos = (rows[0] as { existe: boolean }).existe;
  return tablaDeCupos;
}

/** `true` mientras `clases.aforo` exista (antes de la migración de la 038b, criterio 16): las siembras deben llenarla. */
export async function hayColumnaAforo(): Promise<boolean> {
  if (columnaAforo !== undefined) return columnaAforo;
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'clases' AND column_name = 'aforo'`,
  );
  columnaAforo = (rows[0] as { n: number }).n > 0;
  return columnaAforo;
}

async function exigirTablaDeCupos(): Promise<void> {
  if (!(await hayTablaDeCupos())) {
    throw new Error('Falta la funcionalidad de la 038b: la tabla public.cupos_por_hora no existe (criterio 16).');
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Filas de `cupos_por_hora`
// ---------------------------------------------------------------------------------------------------------------------

const SQL_ESCRIBIR = `INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por, creado_en, actualizado_en)
  VALUES ($1::uuid, $2::time(0), $3::int, (SELECT u.id FROM usuarios u WHERE u.academia_id = $1::uuid ORDER BY u.id LIMIT 1),
          now(), now())`;

/** Escribe (o reemplaza) el cupo de una hora como dueño de las tablas; `null` = cerrada. */
export async function ponerCupo(academiaId: string, horaInicio: string, cupo: number | null): Promise<void> {
  await exigirTablaDeCupos();
  await ejecutarComo(
    'propietario',
    `${SQL_ESCRIBIR} ON CONFLICT (academia_id, hora_inicio) DO UPDATE SET cupo = EXCLUDED.cupo`,
    [academiaId, horaInicio, cupo],
    { academiaId },
  );
}

/** `ponerCupo` para varias horas (`{ '18:00': 1, '19:00': null }`). */
export async function ponerCupos(academiaId: string, cupos: Readonly<Record<string, number | null>>): Promise<void> {
  for (const [hora, cupo] of Object.entries(cupos)) await ponerCupo(academiaId, hora, cupo);
}

/**
 * Siembra el cupo por defecto de una hora si todavía no tiene fila (no pisa el que escribió la prueba). Antes de la migración de la
 * 038b no hace nada, para que las pruebas que no miran el cupo no dependan de la tabla.
 */
export async function asegurarCupo(academiaId: string, horaInicio: string, cupo = CUPO_DE_SIEMBRA): Promise<void> {
  if (!(await hayTablaDeCupos())) return;
  await ejecutarComo(
    'propietario',
    `${SQL_ESCRIBIR} ON CONFLICT (academia_id, hora_inicio) DO NOTHING`,
    [academiaId, horaInicio, cupo],
    { academiaId },
  );
}

/** Los cupos escritos de una academia, por hora (`HH:MM` → número o `null`). */
export async function leerCupos(academiaId: string): Promise<Record<string, number | null>> {
  await exigirTablaDeCupos();
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT to_char(hora_inicio, 'HH24:MI') AS hora, cupo::int AS cupo FROM cupos_por_hora
      WHERE academia_id = $1::uuid ORDER BY hora_inicio`,
    [academiaId],
    { academiaId },
  );
  return Object.fromEntries((rows as { hora: string; cupo: number | null }[]).map((f) => [f.hora, f.cupo]));
}

/** Retiene con `SELECT … FOR UPDATE` (una sola sentencia, en el orden de la hora) las filas de cupo de las horas indicadas. */
export function retenerHoras(horas: readonly string[], academiaId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    const filas = await retenedor.consultar(
      `SELECT hora_inicio FROM cupos_por_hora WHERE academia_id = $1::uuid AND hora_inicio = ANY($2::time(0)[])
        ORDER BY hora_inicio FOR UPDATE`,
      [academiaId, [...horas]],
    );
    if (filas.length !== new Set(horas).size) {
      throw new Error(`Utilidad de pruebas: faltan filas de cupos_por_hora para retener ${horas.join(', ')}.`);
    }
  };
}

/**
 * Los cupos restantes, en una respuesta del formulario público (`horas`, criterio 24), del día y la hora de una clase (`undefined`
 * si esa hora no está abierta). Falla si la respuesta no trae `horas`.
 */
export function cuposEnFormulario(respuesta: { body: unknown }, claseId: string): number | undefined {
  const horas = (respuesta.body as { horas?: unknown } | null)?.horas;
  if (!Array.isArray(horas)) throw new Error('El formulario debe traer `horas` (038b, criterio 24).');
  const { diaSemana, horaInicio } = diaYHoraDeClase(claseId);
  return (horas as { diaSemana: number; horaInicio: string; cuposRestantes: number }[]).find(
    (h) => h.diaSemana === diaSemana && h.horaInicio === horaInicio,
  )?.cuposRestantes;
}

/** `horarioDeClases` ordenado por día y hora (el orden de las auditorías, criterio 23). */
export function horarioOrdenado(claseIds: readonly string[]): DiaYHora[] {
  return horarioDeClases(claseIds).sort(
    (a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio),
  );
}

/** Como `ponerCupo`, pero sin fallar antes de la migración de la 038b (para sembrados compartidos con pruebas que no miran el cupo). */
export async function ponerCupoSiHayTabla(academiaId: string, horaInicio: string, cupo: number | null): Promise<void> {
  if (await hayTablaDeCupos()) await ponerCupo(academiaId, horaInicio, cupo);
}
