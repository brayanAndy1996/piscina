// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ejecutarComo } from './base-datos';
import { leerAuditoriaDeAcademia } from './datos';
import { instanteEnLima } from './inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from './planes-clases';

/**
 * Utilidades de las pruebas protegidas de la 031a (vigencia de las clases). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y
 * `plan.md`: lo que todavía no existe (la columna, la regla de vigencia) se pide con un mensaje claro de «Falta la funcionalidad de la 031a».
 *
 * Interpretaciones del contrato interno que las pruebas fijan (DT-6 del plan):
 * - `claseVigenteEnMes({ activo, vigenciaInicio, vigenciaFin }, { anio, mes })` está en `backend/src/modulos/clases/dominio/vigencia.ts`;
 *   las fechas de vigencia son textos `AAAA-MM-DD` (como las guarda la base: el día 1 y el último día de un mes) o `null`, y `mes` es
 *   `{ anio, mes }` (un `MesDeCalendario` de `ventana.ts`).
 * - `claseVigenteEnMesSql(alias, { anio, mes })` está en `backend/src/modulos/clases/vigencia.ts` y devuelve un fragmento de `sql` (del punto
 *   autorizado de `infraestructura/prisma`) sobre las columnas `<alias>.activo`, `<alias>.vigencia_inicio` y `<alias>.vigencia_fin`.
 */

export const T18_DIC = instanteEnLima('2026-12-18', '10:00');
export const T27_DIC = instanteEnLima('2026-12-27', '10:00');

export const MES_DIC_2026 = { anio: 2026, mes: 12 } as const;
export const MES_ENE_2027 = { anio: 2027, mes: 1 } as const;
export const TEXTO_DIC = '2026-12';
export const TEXTO_ENE = '2027-01';

export const MENSAJE_CLASE_NO_DISPONIBLE = 'Una de las clases elegidas no está disponible.';

// ---------------------------------------------------------------------------------------------------------------------
// La regla única (criterio 2)
// ---------------------------------------------------------------------------------------------------------------------

export interface MesDePrueba {
  anio: number;
  mes: number;
}

export interface ClaseParaLaRegla {
  activo: boolean;
  vigenciaInicio: string | null;
  vigenciaFin: string | null;
}

export interface ReglaDeVigencia {
  claseVigenteEnMes(clase: ClaseParaLaRegla, mes: MesDePrueba): boolean;
  claseVigenteEnMesSql(alias: string, mes: MesDePrueba): unknown;
}

const RAIZ_SRC = path.resolve(__dirname, '..', '..', 'src');

async function importar(rutaDesdeSrc: string): Promise<Record<string, unknown>> {
  try {
    return (await import(/* @vite-ignore */ pathToFileURL(path.join(RAIZ_SRC, rutaDesdeSrc)).href)) as Record<
      string,
      unknown
    >;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(`Falta la funcionalidad de la 031a: no se pudo cargar "backend/src/${rutaDesdeSrc}" (${motivo}).`, {
      cause: error,
    });
  }
}

/** La función pura y el fragmento SQL de la regla de vigencia (DT-6). Falla con un mensaje claro si faltan. */
export async function cargarReglaDeVigencia(): Promise<ReglaDeVigencia> {
  const dominio = await importar('modulos/clases/dominio/vigencia.ts');
  const sql = await importar('modulos/clases/vigencia.ts');
  if (typeof dominio['claseVigenteEnMes'] !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 031a: "backend/src/modulos/clases/dominio/vigencia.ts" no exporta claseVigenteEnMes.',
    );
  }
  if (typeof sql['claseVigenteEnMesSql'] !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 031a: "backend/src/modulos/clases/vigencia.ts" no exporta claseVigenteEnMesSql.',
    );
  }
  return {
    claseVigenteEnMes: dominio['claseVigenteEnMes'] as ReglaDeVigencia['claseVigenteEnMes'],
    claseVigenteEnMesSql: sql['claseVigenteEnMesSql'] as ReglaDeVigencia['claseVigenteEnMesSql'],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Clases con vigencia (siembra como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface VigenciaSembrada {
  /** `AAAA-MM-DD` (el día 1 de un mes) o `null`. */
  inicio?: string | null;
  /** `AAAA-MM-DD` (el último día de un mes) o `null`. */
  fin?: string | null;
}

/** Fija `vigencia_inicio` y `vigencia_fin` de una clase como dueño (los dos a la vez; lo que no se da queda como está). */
export async function ponerVigencia(academiaId: string, claseId: string, vigencia: VigenciaSembrada): Promise<void> {
  const asignaciones: string[] = [];
  const valores: unknown[] = [academiaId, claseId];
  if (vigencia.inicio !== undefined) {
    valores.push(vigencia.inicio);
    asignaciones.push(`vigencia_inicio = $${valores.length}::date`);
  }
  if (vigencia.fin !== undefined) {
    valores.push(vigencia.fin);
    asignaciones.push(`vigencia_fin = $${valores.length}::date`);
  }
  if (asignaciones.length === 0) return;
  await ejecutarComo(
    'propietario',
    `UPDATE clases SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    valores,
    { academiaId },
  );
}

export interface OpcionesDeClaseConVigencia extends VigenciaSembrada {
  /** De 1 (lunes) a 7. Por defecto, 4 (jueves: el escenario de la 010d no usa jueves). */
  dia?: number;
  hora?: string;
  nivel?: string;
  activo?: boolean;
  entrenadorId?: string;
}

/**
 * Una clase de A con un entrenador propio (un entrenador no da dos clases activas en el mismo bloque) y, si se pide, su vigencia. Se crea
 * sin vigencia y se le pone después, así que una clase inactiva o con vigencia futura se siembra igual.
 */
export async function crearClaseConVigencia(
  academiaId: string,
  opciones: OpcionesDeClaseConVigencia = {},
): Promise<ClaseDePrueba> {
  const entrenadorId = opciones.entrenadorId ?? (await crearEntrenadorDePrueba(academiaId)).id;
  const clase = await crearClaseDePrueba(academiaId, entrenadorId, {
    nivel: opciones.nivel ?? 'BASICO',
    dia_semana: opciones.dia ?? 4,
    hora_inicio: opciones.hora ?? '08:00',
    activo: opciones.activo ?? true,
  });
  await ponerVigencia(academiaId, clase.id, { inicio: opciones.inicio, fin: opciones.fin });
  return clase;
}

let contadorDePlanes = 0;

/** Un plan de una clase por semana (4 al mes, S/ 40.00) que permite los siete días y las doce franjas y los tres niveles. */
export function crearPlanDeVigencia(academiaId: string): Promise<PlanDePrueba> {
  contadorDePlanes += 1;
  return crearPlanDePrueba(academiaId, {
    nombre: `Plan de vigencia ${contadorDePlanes}`,
    veces_por_semana: 1,
    clases_por_mes: 4,
    precio: '40.00',
    dias_permitidos: [1, 2, 3, 4, 5, 6],
    franjas_permitidas: [
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
      '17:00',
      '18:00',
      '19:00',
    ],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas
// ---------------------------------------------------------------------------------------------------------------------

export interface VigenciaLeida {
  vigencia_inicio: string | null;
  vigencia_fin: string | null;
}

/** `vigencia_inicio` y `vigencia_fin` de una clase como texto `AAAA-MM-DD` (o `null`). Falla si la columna no existe todavía. */
export async function leerVigencia(academiaId: string, claseId: string): Promise<VigenciaLeida> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT to_char(vigencia_inicio, 'YYYY-MM-DD') AS vigencia_inicio, to_char(vigencia_fin, 'YYYY-MM-DD') AS vigencia_fin
       FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, claseId],
    { academiaId },
  );
  return rows[0] as VigenciaLeida;
}

/**
 * Todo lo que un rechazo no puede cambiar en las clases y la auditoría de las academias dadas: cada fila de `clases` completa (con
 * `actualizado_en` y la vigencia) y la auditoría. Un texto para compararlo antes y después.
 */
export async function instantaneaDeVigencia(academiaIds: readonly string[]): Promise<string> {
  const resultado: Record<string, unknown> = {};
  for (const academiaId of academiaIds) {
    const clases = await ejecutarComo(
      'propietario',
      'SELECT to_jsonb(c) AS fila FROM clases c WHERE c.academia_id = $1::uuid ORDER BY c.id',
      [academiaId],
      { academiaId },
    );
    resultado[academiaId] = {
      clases: (clases.rows as { fila: unknown }[]).map((r) => r.fila),
      auditoria: (await leerAuditoriaDeAcademia(academiaId)).map((fila) => `${fila.accion}:${fila.entidad_id}`),
    };
  }
  return JSON.stringify(resultado);
}

/**
 * Las matrículas de la academia que ocupan cupo (`VIGENTE`, o `RESERVADA`) y tienen una clase que no es vigente en su mes (la regla del
 * criterio 2, escrita aquí con SQL independiente: la vigencia es por mes, desde el día 1). Debe quedar vacía después de cada prueba de
 * carrera (criterio 5).
 */
export async function matriculasEnClaseNoVigente(
  academiaId: string,
): Promise<{ matricula_id: string; clase_id: string }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT mc.matricula_id::text AS matricula_id, c.id::text AS clase_id
       FROM horarios_con_clase mc
       JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
       JOIN clases c ON c.academia_id = mc.academia_id AND c.activo AND c.nivel = mc.nivel
        AND c.dia_semana = mc.dia_semana AND c.hora_inicio = mc.hora_inicio
      WHERE mc.academia_id = $1::uuid AND mc.clase_id IS NULL AND m.estado IN ('VIGENTE', 'RESERVADA')
        AND ((c.vigencia_inicio IS NOT NULL AND c.vigencia_inicio > make_date(m.anio, m.mes, 1))
          OR (c.vigencia_fin IS NOT NULL AND c.vigencia_fin < make_date(m.anio, m.mes, 1)))`,
    [academiaId],
    { academiaId },
  );
  return rows as { matricula_id: string; clase_id: string }[];
}

/** Los `campo` de `detalles.errores` de una respuesta 409 `SELECCION_NO_VALIDA` (o 400), con su mensaje. */
export function erroresDe(respuesta: { body: Record<string, unknown> | null }): { campo: string; mensaje: string }[] {
  const detalles = respuesta.body?.['detalles'] as { errores?: { campo: string; mensaje: string }[] } | undefined;
  return detalles?.errores ?? [];
}
