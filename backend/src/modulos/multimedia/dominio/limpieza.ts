import { MULTIMEDIA_SUBIDA_VENCE_MINUTOS } from '@aquagestion/contratos';

/**
 * Cuánto se espera, después de que una subida pudo escribir por última vez, para dar por borrados los archivos de una fila `DESCARTADA` (spec 014, criterio 33; DT-22 y DT-27). Es mayor
 * que lo que tarda una escritura del almacén: ninguna subida puede escribir después del margen. Vive en el backend y no en los contratos: la web no lo usa.
 */
export const MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS = 15;

const MS_POR_MINUTO = 60_000;

/** ¿La subida de una fila creada en `creadoEn` ya venció en `ahora`? Desde `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` no escribe más archivos (DT-22). */
export function subidaVencida(creadoEn: Date, ahora: Date): boolean {
  return ahora.getTime() - creadoEn.getTime() >= MULTIMEDIA_SUBIDA_VENCE_MINUTOS * MS_POR_MINUTO;
}

/** Las filas `SUBIENDO` con `creado_en` anterior a este instante se descartan (criterio 25): más de `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` minutos. */
export function limiteParaDescartar(ahora: Date): Date {
  return new Date(ahora.getTime() - MULTIMEDIA_SUBIDA_VENCE_MINUTOS * MS_POR_MINUTO);
}

/**
 * Las filas `DESCARTADA` con `creado_en` anterior a este instante ya pasaron el margen (30 minutos: los de la subida y los del margen): ninguna subida puede seguir escribiendo
 * sus archivos, y solo entonces la tarea los borra y anota `archivos_borrados_en` (criterio 33).
 */
export function limiteParaAnotarElBorrado(ahora: Date): Date {
  return new Date(
    ahora.getTime() - (MULTIMEDIA_SUBIDA_VENCE_MINUTOS + MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS) * MS_POR_MINUTO,
  );
}
