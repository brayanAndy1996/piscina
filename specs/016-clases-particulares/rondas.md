# Rondas adversariales: 016 · Clases particulares

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 016a · Ronda 1

- **Fecha:** 01/12/2026
- **Código atacado:** el servidor hasta `ff357d5` (incluye la corrección de 8 pruebas protegidas aprobada por Bryan).
- **Qué se atacó:** RN-13 en la base (pagar una clase no autorizada o por otro monto, triggers como app y como dueño);
  cobro y monto; claves de idempotencia cruzadas entre cobros (particular, solicitud y renovación); verificación
  concurrente (aprobar dos veces, aprobar y cancelar); caja (cobro con la caja cerrada o de otro día, cierre a la vez);
  DR-2 (el cliente sigue siendo cliente); orden de bloqueos y `40P01`; horario en America/Lima con el proceso en
  `TZ=Asia/Tokyo`; permisos y aislamiento entre academias; archivos del comprobante; entradas de la lista del
  administrador.
- **Resultado:** sin fallas críticas ni altas, así que no hubo más rondas ni criterios nuevos en `spec.md`.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | baja | `GET /api/clases-particulares` comparaba el tope de 366 días del rango como texto (`gestion.service.ts`, `listar`): con un año de 9635 o más, `sumarDias` da `"10000-01-02"`, que como texto es menor que `"9999-12-31"`, y rechazaba rangos válidos. El tope se mide como diferencia en días entre `hasta` y `desde` (DT-43): `2026-01-01` a `2027-01-02` se acepta. | Se corrige en esta entrega; el criterio 16 ya fija la diferencia en días. |
| F-2 | baja (teórica, no reproducida) | Con ediciones continuas de una `CREADA` que cambian su persona, si `ClaseParticularCambioDePersona` se repitiera más de 3 veces seguidas (DT-25), la respuesta sería un 500 en vez de un 409 o un 200. | Deuda en el backlog. |
| F-3 | baja (ya conocida) | Un usuario del personal puede crearse con el DNI de un cliente que pagó una clase particular (sigue `CLIENTE`, DR-2). Si ese cliente paga después su primera mensualidad, el cobro responde `DNI_DEL_PERSONAL` (regla de la 007). | Deuda en el backlog; la regla es de la 007 y no cambia en esta historia. |

- **Sin fallas en:** RN-13 en la base; cobro y monto; claves cruzadas entre cobros; verificación concurrente; caja; DR-2
  (el cliente sigue siendo cliente); orden de bloqueos; horario en Lima con el proceso en `TZ=Asia/Tokyo`; permisos y
  aislamiento; archivos; entradas de la lista.

## Entrega 016b · Ronda 1

- **Fecha:** 04/12/2026
- **Código atacado:** hasta `e65e953` (sesión realizada, «Por registrar», panel del entrenador y migración
  `20261203120000_asistencia_particular`).
- **Qué se atacó:** la ventana en America/Lima con el proceso en otra zona (bordes de la clase de 19:00 a 20:00, cambio de
  día en UTC, tolerancia por minuto); el registro posterior (hora fuera de la clase, motivo); el modelo (`CHECK`, único,
  llave compuesta y trigger diferido, como app y como dueño); que la asistencia `PARTICULAR` no descuente clases ni
  cuente para «una por día» ni para la tarea de faltas; concurrencia (dos registros, registro y reprogramación, registro
  y marcado normal, registro y tarea de faltas); una clase `REALIZADA` frente a los flujos de la 016a (editar, autorizar,
  reprogramar, cancelar, cobrar); permisos y aislamiento entre academias y entre entrenadores; entradas (cuerpo, ids,
  `?entrenadorId=`); auditoría.
- **Resultado:** sin fallas críticas ni altas, así que no hubo más rondas ni criterios nuevos. La falla media se corrigió
  en la entrega y su regla quedó en «Cambios al modelo de datos» y «Reglas para las historias siguientes» de `spec.md`
  (DT-59), sin criterio numerado nuevo.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | media | Los triggers diferidos `clases_particulares_asistencia_coherente` (016b) y `clases_particulares_pago_coherente` (016a) leían la clase bajo la RLS y, si no la veían (`IF NOT FOUND THEN RETURN NULL`), aceptaban. Como corren al `COMMIT` con el `app.academia_id` de ese momento, cambiar o vaciar el contexto antes del `COMMIT` los saltaba (una `REALIZADA` sin asistencia, una `PAGADA` sin pago confirmado). Solo con SQL manual como rol de la app; la API nunca lo hace. | Corregida en esta entrega: `2abc694` (migración `20261204120000_triggers_clase_particular_sin_contexto`: si no ven la clase, rechazan con 23514) y la prueba `1db08b4`. DT-59 en `plan.md`. |
| O-1 | observación | Registrar la asistencia de una clase `PAGADA` cuya persona está `INACTIVO` responde 201. | Bryan (04/12/2026): se permite, la clase ya está pagada y la sesión ocurrió. DR-13 en `spec.md`, criterio 30 y «Casos límite». |
| O-2 | baja | `GET /api/mi-horario/clases-particulares` no tiene tope de filas. | Deuda en el backlog. |

- **Sin fallas en:** la ventana en Lima con `TZ=Asia/Tokyo` y los bordes de 19:00 a 20:00; el registro posterior; el
  modelo; que no descuenta ni toca lo de la 009; la concurrencia; una `REALIZADA` frente a los flujos de la 016a;
  permisos y aislamiento; entradas; auditoría.
