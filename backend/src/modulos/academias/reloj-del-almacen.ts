/**
 * La hora que usa el almacén en memoria de `@nestjs/throttler`: el reloj del proceso (`Date.now()`), no el reloj inyectable (`RELOJ`). Las
 * marcas y los avisos de los límites (spec 027) deben vencer a la par que los contadores del almacén, que ya cuentan con esa hora (criterio 14);
 * por eso son los únicos que la piden aquí. Ninguna hora de negocio se calcula con ella.
 */
// eslint-disable-next-line no-restricted-syntax -- vencen junto con los intentos del almacén, que usa el reloj del proceso
export const ahoraDelAlmacen = (): number => Date.now();
