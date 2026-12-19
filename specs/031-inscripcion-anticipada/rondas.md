# Rondas adversariales: 031 · Inscripción anticipada para el mes siguiente

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## 031a · Ronda 1 (19/12/2026): una alta

Se atacó el backend de la 031a: la vigencia de las clases al crear, crear en lote y editar; el CHECK y el trigger de la
base; la oferta, la cotización y el envío públicos; la renovación, el cambio de horario y el cambio de nivel; el pago
después de un rechazo (comprobante nuevo y efectivo); la agenda de recuperación y la autorización en otro horario; las
fechas en America/Lima, y los permisos y el aislamiento entre academias.

- **F1 (alta, se corrige: criterio 8 b):** tras un rechazo se puede volver a pagar una clase desactivada, y la
  matrícula queda en ella. Pasos: solicitud con la matrícula `CANCELADA` y el pago `RECHAZADO` en la clase x; el ADMIN
  hace `PATCH /api/clases/{x}` con `{ activo: false }` y recibe 200, porque una cancelada no cuenta como inscrita.
  Después, un comprobante nuevo responde 201 y la matrícula queda `RESERVADA`; el cobro en efectivo responde 201 y queda
  `VIGENTE`, en una clase inactiva. Lo esperado (criterio 8 y la definición «clase vigente en el mes», que incluye estar
  activa) es 409 `SIN_CUPO` con x en `detalles.clasesSinCupo`, sin pago, archivo, caja ni auditoría. Causa:
  `backend/src/modulos/pagos/cupo.ts` solo mira las fechas con `clasesFueraDeVigencia` y no lee `activo`. El trigger de
  la base no lo frena porque mira solo las fechas (DT-15). Se agrega el criterio 8 b (crítico), con los dos caminos de
  pago y la regla completa de `claseVigenteEnMes`.
- **F2 (media, se corrige en esta entrega por decisión del orquestador: criterios 3 y 11):** un año menor que 0100 en
  `vigenciaInicio` o `vigenciaFin` (`'0099-02'`, `'0000-01'`) da 500 en `POST /api/clases`, en el lote y en el
  `PATCH`. Causa: `mesSchema` acepta cualquier año de 4 cifras y `textoDelMes`, en `mensualidades/dominio/ventana.ts`,
  no rellena el año con ceros. Decisión del especificador (DT-16): el año de la vigencia va de 2000 a 2100, los dos
  incluidos, exigido en los esquemas de clases y no en `mesSchema` (lo comparten unos quince contratos de otras
  historias); fuera del rango, 400 `SOLICITUD_INVALIDA` en el campo. Rellenar con ceros, solo, se descartó porque deja
  guardar una clase «desde el año 99»; el backend puede hacerlo además, como defensa.
- **F3 (baja, deuda):** en el cambio de horario (`horario.service.ts:103`) y en el cambio de nivel directo, el error de
  vigencia apunta a una posición equivocada de `claseIds`, porque las clases pedidas se ordenan antes de calcularla. Va a
  las notas de la historia en `specs/backlog.md`.
- **F4 (baja, se corrige en esta entrega por decisión del orquestador: criterio 1):** el
  `CHECK clases_vigencia_por_mes` usa `date_trunc('month', vigencia_fin)` sobre un `date`, que se convierte en
  `timestamptz` y depende de la zona de la sesión. Afecta solo fechas históricas. Una migración nueva
  (`<marca>_vigencia_clases_sin_zona`) vuelve a crear el CHECK con `date_trunc('month', vigencia_fin::timestamp)`; la
  migración ya aplicada no se edita.
- **Observación (no es falla de la 031a):** otros endpoints que reciben un `mesSchema` (evaluaciones, multimedia, pagos a
  entrenadores…) podrían tener el mismo 500 con un año menor que 0100 si lo formatean sin rellenar. No se atacaron en
  esta ronda; si el orquestador lo considera, va al backlog como revisión aparte.

Se abre la ronda 2 después de corregir F1, F2 y F4, sobre lo cambiado.

## 031a · Ronda 2 (19/12/2026): sin fallas críticas ni altas

Se atacó el commit `8a42adb`, con las correcciones de F1, F2 y F4 de la ronda 1. Las tres resisten.

- **Sin fallas en F1 (criterio 8 b):** se probaron las tres puertas que reactivan una matrícula `CANCELADA` en una clase
  desactivada: el cobro en efectivo, el comprobante público y el comprobante desde recepción
  (`PUT /api/solicitudes/{id}/comprobante`). También una matrícula con dos clases, una de ellas desactivada, y carreras
  deterministas entre el `PATCH` que desactiva la clase y el pago, en 8 combinaciones de orden, sin interbloqueos
  (`40P01`) ni respuestas 500.
- **Sin fallas en F2 (criterios 3 y 11):** los bordes `1999-12`, `2000-01`, `2100-12` y `2101-01` y formatos inválidos
  dan lo esperado en la creación, el lote y el `PATCH`.
- **Sin fallas en F4 (criterio 1):** el CHECK `clases_vigencia_por_mes` da el mismo resultado en 10 zonas horarias de
  sesión, y el trigger de vigencia es coherente con él.
- **B1 (baja, deuda):** aprobar un Yape que estaba en verificación para un mes ya pasado (por ejemplo, noviembre, aprobado
  el 01/12) deja la matrícula `VIGENTE` en una clase que se desactivó o cuya vigencia empieza en diciembre.
  `confirmarPagoEnTransaccion` no revisa la vigencia, y los meses anteriores a M no cuentan como ocupación. Desactivar ya
  fallaba así antes de la 031a. No toca el aforo actual ni el dinero. Va a las notas de la historia en
  `specs/backlog.md`.
- **B2 (baja, deuda):** el CHECK `clases_vigencia_por_mes` acepta `infinity` y `-infinity` si se escribe directo en la
  base; la API no puede enviarlos. Arreglo posible: agregar `isfinite(...)` al CHECK con una migración nueva. Va a las
  notas de la historia en `specs/backlog.md`.

Se cierran las rondas de la 031a: la ronda 2 no encontró fallas críticas ni altas (D-31).
