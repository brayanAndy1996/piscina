# Rondas adversariales: 033 · Reportes de dinero y exportación a Excel y PDF

Registro de los ataques a la ruta crítica de esta historia (D-31): permisos y alcance de la secretaria, aislamiento entre
academias, datos personales en las respuestas y en los archivos, cuadre de los montos con la caja y archivos exportados
(criterios 1 a 9, 21, 23, 25, 34 a 38 y 40 de `spec.md`). Lo leen el especificador y el adversarial; el resto de los
subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten en criterios
de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 033a · Ronda 1

- **Fecha:** 21/12/2026.
- **Resultado:** sin fallas críticas ni altas; una media (F1) y una baja (F2). El orquestador decidió corregir las dos en
  esta entrega, como M1 en la 031b (criterio 20 b), sin abrir una ronda nueva. Criterio nuevo: **7 e** _(crítico)_; se
  aclara la redacción de 7 a sin cambiar el comportamiento. Tareas T11 b y T11 c.
- **Qué se atacó sin encontrar fallas:**
  - permisos: los roles de la tabla del criterio 1, el orden de las comprobaciones, el Superadmin, la academia suspendida,
    el cambio obligatorio, `HEAD` y los otros métodos, `no-store`;
  - parámetros: desconocidos, repetidos, `academiaId`, formas inválidas, `personaId` ajeno (403 igual para todos);
  - aislamiento y RLS: ids, planes y códigos de B usados desde A; transacción con el `academiaId` cambiado; consultas sin
    el cliente del dueño ni `$queryRawUnsafe`;
  - fórmulas y metadatos de los archivos: textos que empiezan con `=`, `+`, `-` o `@`; propiedades del libro y del PDF sin
    ids ni datos sensibles;
  - archivos en disco: nada en el directorio temporal ni en el almacén;
  - la cola de exportación y la del PDF del cierre de la 006b: límites, 429, liberación con descargas abandonadas y la
    sesión que se vuelve a comprobar con el turno;
  - rendimiento y cuadre: R1, R2 y R3 contra el resumen del día y el historial, céntimos, bordes de día y de mes en Lima.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F1 | Media | Con `personaId` igual a su propio id, S recibía otro resultado que sin el filtro. Sin `personaId`, `SU_CAJA` usa `condicionDeAlcance` (cajas que S abrió o cerró); con él, `alcanceYPersona` (`backend/src/modulos/caja/lecturas-por-rango.ts`) agregaba `c.abierta_por = personaId` y desaparecían las cajas que S solo cerró (compartidas de antes de la 030, o cerradas cuando era administradora). Reproducción: caja de S2 del 05/11 con 77.70 en efectivo cerrada por S y caja de S del 06/11 con 10.00 por Yape; R1 sin filtro 87.70, con `personaId=S` 10.00; R3, 2 cajas y 1; R1 del 05/11 con `personaId=S`, 0.00 contra 77.70 del resumen del día. Contradecía 7 b y 21 a. | Corregida en esta entrega: criterio 7 e. Con `SU_CAJA` y `personaId` igual al `usuarioId` de la sesión, el filtro no se aplica a las lecturas (el alcance ya limita a sus cajas visibles); `filtros.personaId` se sigue devolviendo. T11 b y T11 c. |
| F2 | Baja | El propio id de S en MAYÚSCULAS daba 403 `SIN_PERMISO`, porque `exigirPersonaPropia` compara los textos con `!==`. Falla cerrada, pero incoherente: es el mismo UUID. | Corregida en esta entrega: criterio 7 e (cualquier forma de mayúsculas). Normalizar `personaId` a minúsculas en el contrato o comparar sin distinguir mayúsculas. T11 b y T11 c. |

- **Aclaración pedida por el adversarial (no es falla):** con una caja abierta por S2 y cerrada por S, S ve esa caja
  completa (la persona S2, sus cobros y sus montos). Coincide con «Cajas visibles», con el caso límite de las cajas de antes
  de la 030 y con lo que S ya ve en el historial y en el resumen del día, pero 7 a decía «nada de S2». Se aclaró la
  redacción de 7 a sin cambiar el comportamiento; limitarlo a `abierta_por` rompería el cuadre de 21 a.
- **Observaciones sin falla:**
  - «Oráculo» de códigos: el filtro `codigo` de R1 le permite a S probar textos de código. No es nuevo: S ya aplica códigos
    en `PUT /api/solicitudes/{id}/descuento`. Sin cambios.
  - Rendimiento: la medición se hizo sobre una base recién sembrada, sin `ANALYZE` (PostgreSQL sin estadísticas). Es una
    condición de la base de prueba, no del código. Sin cambios ni índice nuevo.

## Entrega 033b · Ronda 1

- **Fecha:** pendiente.
- **Qué se atacó:** pendiente.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
