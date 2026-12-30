import type { ColoresElegidos, RespuestaApariencia } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

interface FilaDeColores {
  color_botones: string | null;
  color_encabezados: string | null;
}

/** Los colores guardados de `tx.academiaId`, cada uno o `null`. Sin fila, los dos en `null`. Una sola consulta y sin escribir. */
export async function leerColores(tx: TransaccionAcademia): Promise<RespuestaApariencia> {
  const filas = await tx.cliente.$queryRaw<FilaDeColores[]>`
    SELECT color_botones, color_encabezados FROM apariencias_academia WHERE academia_id = ${tx.academiaId}::uuid`;
  return {
    colorBotones: filas[0]?.color_botones ?? null,
    colorEncabezados: filas[0]?.color_encabezados ?? null,
  };
}

/**
 * Solo lo elegido por la academia de la transacción (spec 048, criterios 10 y 11), o `undefined` si no tiene nada: así la clave
 * `apariencia` no viaja. Es una función sin Nest, como `leerConfiguracion`, para que la página pública, la sesión y el carnet la
 * llamen dentro de su transacción.
 */
export async function leerApariencia(tx: TransaccionAcademia): Promise<ColoresElegidos | undefined> {
  const { colorBotones, colorEncabezados } = await leerColores(tx);
  if (colorBotones === null && colorEncabezados === null) return undefined;
  return {
    ...(colorBotones === null ? {} : { colorBotones }),
    ...(colorEncabezados === null ? {} : { colorEncabezados }),
  };
}
