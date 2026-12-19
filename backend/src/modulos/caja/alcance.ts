import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { type Fragmento, sql, vacio } from '../../infraestructura/prisma';

/**
 * El alcance de un rol sobre las cajas de la academia (spec 006b, PQ2; spec 030, criterio 30). Sale de la matriz de permisos
 * (`VER_REPORTES_FINANCIEROS[rol]`), no del nombre del rol:
 * - `TODO`: todas las cajas de la academia (hoy, solo el `ADMIN`); quien las ve todas también puede cerrar la de otra persona (spec 030, P1);
 * - `SU_CAJA`: las cajas que abrió y las que cerró alguna vez;
 * - `NADA`: ninguna (cualquier otro valor, o ninguno: falla cerrada).
 * Una sola función para la lista, el detalle y el PDF del historial (y el resumen del día de la 030b) y para el cierre: no pueden desviarse.
 */
export type AlcanceDeCajas = 'TODO' | 'SU_CAJA' | 'NADA';

export function alcanceDeCajas(rol: string): AlcanceDeCajas {
  const fila = Object.hasOwn(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS, rol)
    ? MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS[rol as keyof typeof MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS]
    : undefined;
  if (fila === 'TODO') return 'TODO';
  if (fila === 'SU_CAJA') return 'SU_CAJA';
  return 'NADA';
}

/**
 * El alcance de quien lee el historial (spec 006b, PQ2; spec 030, criterio 30), como una condición sobre `cajas c` que se agrega al `WHERE`. Sale de
 * la matriz de permisos (`alcanceDeCajas`), no del nombre del rol:
 * - `TODO`: todas las cajas de la academia;
 * - `SU_CAJA`: las que abrió y las que cerró alguna vez (algún cierre, vigente o reabierto, anteriores a la 030). Ya no ve la caja abierta de otra persona ni
 *   la caja de hoy de otra persona (D-39, DT-9);
 * - cualquier otro valor, o ninguno: nada (falla cerrada).
 * Una sola función para la lista, el detalle, el PDF y el resumen del día (030b): no pueden desviarse. La condición de la academia
 * (`c.academia_id`) la pone quien llama.
 */
export function condicionDeAlcance(rol: string, usuarioId: string): Fragmento {
  const alcance = alcanceDeCajas(rol);
  if (alcance === 'TODO') return vacio;
  if (alcance === 'SU_CAJA') {
    return sql`AND (c.abierta_por = ${usuarioId}::uuid
                 OR EXISTS (SELECT 1 FROM cierres_caja k
                             WHERE k.academia_id = c.academia_id AND k.caja_id = c.id AND k.cerrado_por = ${usuarioId}::uuid))`;
  }
  return sql`AND false`;
}
