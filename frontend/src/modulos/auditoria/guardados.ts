import { NIVELES } from '@aquagestion/contratos';
import { z } from 'zod';
import type { AlumnoElegido } from '../reportes/ElegirAlumno';
import type { CamposDeAuditoria } from './consulta';

const guardadosSchema = z.object({
  auditoria: z.object({
    identidad: z.string(),
    campos: z.object({ desde: z.string(), hasta: z.string(), tipo: z.string(), quien: z.string() }),
    alumno: z.object({ id: z.string(), nombres: z.string(), apellidos: z.string(), nivel: z.enum(NIVELES) }).nullable(),
  }),
});

/** Los filtros que quedaron en el historial, solo si son de la misma persona y academia; si no, `null`. */
export function leerFiltrosGuardados(
  estado: unknown,
  identidad: string,
): { campos: CamposDeAuditoria; alumno: AlumnoElegido | null } | null {
  const leido = guardadosSchema.safeParse(estado);
  if (!leido.success || leido.data.auditoria.identidad !== identidad) return null;
  const { campos, alumno } = leido.data.auditoria;
  return { campos, alumno };
}
