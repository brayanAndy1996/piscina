import { MULTIMEDIA_MAXIMO_POR_MES } from '@aquagestion/contratos';

/**
 * El límite del mes (spec 014, criterio 12; DR-2): como mucho `MULTIMEDIA_MAXIMO_POR_MES` fotos `SUBIENDO` o `VISIBLE` por alumno y mes, sumando a todos los que suben. Las `ELIMINADA` y
 * `DESCARTADA` no cuentan. Dominio puro: `usadas` lo cuenta la base dentro de la transacción que bloquea al alumno.
 */
export function hayLugarEnElMes(usadas: number, maximo: number = MULTIMEDIA_MAXIMO_POR_MES): boolean {
  return usadas < maximo;
}
