# Rondas adversariales: 022 · Logo de la academia

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios de ruta crítica que se atacan:

- **022a:** criterios 1 a 20, todos críticos (tabla y `CHECK`, permisos y origen de la academia, orden de comprobaciones,
  validación y recodificación de la imagen, guardar y borrar, concurrencia, auditoría, dirección pública, límite y archivo
  ilegible).

## Entrega 022a · Ronda 1

**Fecha:** 17/12/2026. **Alcance:** los ataques previstos en T18 sobre la 022a: subida, aislamiento, permisos por rol
(con el Superadmin, la contraseña pendiente y la academia suspendida), concurrencia, caché y `ETag`, y límite.

**Resultado:** sin fallas críticas ni altas. No se abre otra ronda (D-31): `spec.md` no cambia y no hay pruebas protegidas
nuevas.

- **R1-1 (media). Deuda.** Con una cookie de `ADMIN` o `SECRETARIA` de la academia, la dirección pública del logo se salta
  el límite de 120 peticiones por minuto. La exención `esDeRecepcion` de `backend/src/modulos/academias/proteccion-de-prefijos.ts`
  (la de la 007, criterios 33 a 35) no excluye la regla `logo`. Contradice los criterios 14 y 18 (una cookie que viene se
  ignora, y el límite es por conexión) y añade una consulta a la base por carga. Arreglo: excluir la regla `logo` de esa
  exención.
- **R1-2 (baja). Deuda.** Un `GET` en vuelo durante un cambio de logo devuelve 404. Arreglo: releer la fila una vez si
  `leer` falla, en `backend/src/modulos/academias/logo-publico.service.ts`.
- **R1-3 (baja, criterio 12). Deuda.** Un `DELETE /api/configuracion/logo` con un cuerpo que no es JSON devuelve 400 o 413.
  Arreglo: añadir `DELETE /configuracion/logo` a `noLeerCuerpoEn` en `backend/src/crear-app.ts`, el predicado que se pasa a
  `instalarLectorDeCuerpos`.

La revisión (T20) deja cuatro menores, B-1 a B-4, que están en la nota de la 022 de `specs/backlog.md`.
