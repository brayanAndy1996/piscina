import {
  type AparienciaPublica,
  type ColoresDeAcademia,
  type ColoresElegidos,
  type FondosElegidos,
  FORMAS_DE_FONDO,
  type FormaDeFondo,
  type RespuestaApariencia,
} from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

interface FilaDeColores {
  color_botones: string | null;
  color_encabezados: string | null;
}

interface FilaDeFondo {
  forma: FormaDeFondo;
  version: string;
  ancho: number;
  alto: number;
  actualizado_en: Date;
}

/** Los colores guardados de `tx.academiaId`, cada uno o `null`. Sin fila, los dos en `null`. Una sola consulta y sin escribir. */
export async function leerColores(tx: TransaccionAcademia): Promise<ColoresDeAcademia> {
  const filas = await tx.cliente.$queryRaw<FilaDeColores[]>`
    SELECT color_botones, color_encabezados FROM apariencias_academia WHERE academia_id = ${tx.academiaId}::uuid`;
  return {
    colorBotones: filas[0]?.color_botones ?? null,
    colorEncabezados: filas[0]?.color_encabezados ?? null,
  };
}

/** Las imágenes de fondo vigentes de `tx.academiaId` (048b): las formas sin imagen no salen. */
async function leerFilasDeFondo(tx: TransaccionAcademia): Promise<FilaDeFondo[]> {
  return tx.cliente.$queryRaw<FilaDeFondo[]>`
    SELECT forma, version::text AS version, ancho, alto, actualizado_en FROM fondos_academia
     WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`;
}

/** La apariencia entera para el Superadmin (048, criterios 5 y 22): cada color y cada fondo, o `null`. No escribe. */
export async function leerAparienciaDePlataforma(tx: TransaccionAcademia): Promise<RespuestaApariencia> {
  const colores = await leerColores(tx);
  const fondos: RespuestaApariencia['fondos'] = { escritorio: null, celular: null };
  for (const { forma, version, ancho, alto, actualizado_en } of await leerFilasDeFondo(tx)) {
    fondos[forma] = { ancho, alto, version, actualizadoEn: actualizado_en.toISOString() };
  }
  return { ...colores, fondos };
}

/**
 * Solo lo elegido por la academia de la transacción (spec 048, criterios 10 y 11), o `undefined` si no tiene nada: así la clave
 * `apariencia` no viaja. Es una función sin Nest, como `leerConfiguracion`, para que la sesión y el carnet la llamen dentro de su
 * transacción. Solo trae los colores: la sesión no lleva los fondos.
 */
export async function leerApariencia(tx: TransaccionAcademia): Promise<ColoresElegidos | undefined> {
  const { colorBotones, colorEncabezados } = await leerColores(tx);
  if (colorBotones === null && colorEncabezados === null) return undefined;
  return {
    ...(colorBotones === null ? {} : { colorBotones }),
    ...(colorEncabezados === null ? {} : { colorEncabezados }),
  };
}

/**
 * Lo que sabe la página pública (spec 048, criterios 10 y 34): los colores elegidos y la versión de cada imagen que existe (sin clave, tamaño ni fecha). `undefined` si no
 * hay nada elegido.
 */
export async function leerAparienciaPublica(tx: TransaccionAcademia): Promise<AparienciaPublica | undefined> {
  const colores = await leerApariencia(tx);
  const filas = await leerFilasDeFondo(tx);
  const fondos: FondosElegidos = {};
  for (const forma of FORMAS_DE_FONDO) {
    const fila = filas.find((una) => una.forma === forma);
    if (fila) fondos[forma] = fila.version;
  }
  if (filas.length === 0) return colores;
  return { ...colores, fondos };
}
