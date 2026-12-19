import { MATRIZ_PERMISOS } from '@aquagestion/contratos';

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
