# 015 · Plan técnico

Una sola entrega (propuesta, DR-12), de ruta crítica, sobre la 014a en `main`. Una migración (tabla `descuentos` y tres
columnas en `matriculas`), un módulo nuevo (`descuentos`), cinco rutas nuevas, un campo opcional en cinco entradas
existentes, una clave opcional en las respuestas que muestran el total, las pantallas del administrador, del formulario
y de recepción, y un cambio a pruebas protegidas (A1 de `spec.md`).

**Estado:** borrador (30/11/2026). Las DT las acepta el orquestador; las DR y A1, Bryan.

## Módulos afectados

- `backend/prisma/schema.prisma` y `backend/prisma/migrations/<marca>_descuentos/migration.sql` (criterios 1 y 2).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: `descuentos` y el `UPDATE` de
  las tres columnas de `matriculas`.
- `backend/src/modulos/descuentos/` (nuevo; DT-19):
  - `dominio/` (puro, sin Nest ni base): `estado.ts` (`estadoDelDescuento(fila, usos, hoy)`), `vigencia.ts`
    (`vigenteEn(fila, hoy)`), `validacion.ts` (`decidirDescuento(fila, contexto)` → motivo o `null`, en el orden de la
    definición);
  - `aplicacion.ts` (sin Nest, lo usan los otros módulos): `bloquearDescuentos(tx, ids)` (una sentencia
    `… WHERE academia_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE`), `buscarPorTexto(tx, texto)` (normaliza y busca
    sin bloquear; devuelve el id para bloquearlo), `contarUsos(tx, descuentoId, ahora, { alumnoId?, excluirMatriculaId? })`,
    `exigirDescuento(tx, { texto, planId, alumnoId?, ahora })` (busca, bloquea, valida y devuelve el descuento aplicado),
    `exigirUsoAlVolverAPagar(tx, matricula, ahora)` (criterio 27, DT-14) y `escribirDescuentoAplicado(tx, matriculaId, …)`;
  - `lectura.ts`: la lista con usos, usos confirmados y monto descontado (criterio 8; DT-17);
  - `descuentos.service.ts` (alta y `PATCH`, criterios 6 a 10), `descuentos.controller.ts` (`@Controller('descuentos')`),
    `errores.ts` y `descuentos.module.ts`, registrado en `app.module.ts`; `index.ts` reexporta `aplicacion.ts`.
- `backend/src/modulos/pagos/`: `dominio/total.ts` (DT-5); `cobros.service.ts` y `pagos.controller.ts` (o un
  `descuento-solicitud.service.ts` en el mismo módulo) para `PUT`/`DELETE /api/solicitudes/{id}/descuento` (DT-9);
  `cobros.service.ts` y `comprobante.service.ts` llaman a `exigirUsoAlVolverAPagar` después de `exigirCupoDeLaMatricula`;
  `ticket.service.ts`, `verificacion.service.ts` (bandeja) y `bloqueos.ts` (leen las columnas del descuento).
- `backend/src/modulos/inscripciones/`: `dominio/cotizacion.ts` sin cambios; `inscripciones.service.ts` (cotización y
  envío con el código, DT-12), `seguimiento.service.ts`, `panel-solicitudes.ts` y `lectura.ts` (el `descuento?` de las
  vistas).
- `backend/src/modulos/mensualidades/`: `renovacion.service.ts`, `renovacion-comprobante.service.ts` y `nucleo.ts`
  (cotización, registro y `esElMismoPedido` con el código; DT-13).
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/descuentos'` en `PREFIJOS_SIN_HEAD`.
- `packages/contratos/src/descuentos.ts` (nuevo) y los cambios de `inscripcion.ts`, `mensualidades.ts`, `pagos.ts` y
  `solicitudes.ts` (criterio 32).
- `frontend/src/modulos/descuentos/` (nuevo: `PaginaDescuentos.tsx`, `DialogoDescuento.tsx`, `api.ts`, `hooks.ts`);
  `frontend/src/modulos/inscripcion/` (el campo del código en el resumen), la página de seguimiento, el panel de
  solicitudes, el diálogo del cobro, la bandeja, `DialogoRenovar.tsx` y el ticket; `frontend/src/modulos/panel/PaginaPanel.tsx`
  y `frontend/src/rutas/Rutas.tsx` (`/panel/descuentos`).
- `backend/prisma/semilla/` (criterio 36), `e2e/pruebas/descuentos.spec.ts` y `e2e/utilidades/sembrar-descuentos.ts`
  (criterio 37).
- Pruebas protegidas que cambian (A1): `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `sembradores.ts` y
  `migraciones.test.mjs`.
- `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md` y `specs/backlog.md` (criterio 38, documentador).

## Diseño

### Tabla y columnas (criterios 1 y 2)

```sql
CREATE TYPE tipo_descuento AS ENUM ('PORCENTAJE', 'MONTO_FIJO');

CREATE TABLE descuentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  codigo text NOT NULL, descripcion text, tipo tipo_descuento NOT NULL, valor numeric(10,2) NOT NULL,
  fecha_inicio date NOT NULL, fecha_fin date NOT NULL, usos_maximos integer NOT NULL, usos_por_alumno smallint,
  plan_ids uuid[], activo boolean NOT NULL, creado_por uuid NOT NULL,
  creado_en timestamptz(3) NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT descuentos_academia_id_codigo_key UNIQUE (academia_id, codigo),
  CONSTRAINT descuentos_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT descuentos_creado_por_fkey FOREIGN KEY (academia_id, creado_por) REFERENCES usuarios (academia_id, id),
  CONSTRAINT descuentos_codigo_formato CHECK (codigo ~ '^[A-Z0-9]{4,20}$'),
  CONSTRAINT descuentos_valor_por_tipo CHECK (valor <> 'NaN' AND (
    (tipo = 'PORCENTAJE' AND valor = trunc(valor) AND valor BETWEEN 1 AND 99) OR
    (tipo = 'MONTO_FIJO' AND valor >= 0.01 AND valor <= 99999.99))),
  -- fechas, usos, descripción visible y forma de plan_ids (array_ndims = 1, array_lower = 1, 1 a 50, sin NULL; los repetidos, el trigger)
  ...
);
ALTER TABLE matriculas
  ADD COLUMN descuento_id uuid, ADD COLUMN descuento_tipo tipo_descuento, ADD COLUMN descuento_valor numeric(10,2),
  ADD CONSTRAINT matriculas_descuento_fkey FOREIGN KEY (academia_id, descuento_id) REFERENCES descuentos (academia_id, id),
  ADD CONSTRAINT matriculas_descuento_completo CHECK (...);
```

El trigger `descuentos_planes_de_la_academia` comprueba `NOT EXISTS (SELECT 1 FROM unnest(NEW.plan_ids) p WHERE NOT
EXISTS (SELECT 1 FROM planes WHERE academia_id = NEW.academia_id AND id = p))` y lanza 23503 con el nombre del trigger;
después, un plan repetido lanza 23514 con el nombre `descuentos_plan_ids_sin_repetir` (DT-35). Los `NULL` los ignora y
los rechaza el `CHECK` `descuentos_plan_ids_validos` (DT-27).
Como `planes` no tiene `DELETE` (004), la regla no se rompe después. Los `CHECK` van a mano en la migración (Prisma no
los genera). RLS y privilegios como en 013; `matriculas` solo gana el `UPDATE` de las tres columnas.

### Total (criterios 11 a 13; DT-5)

`totalACobrar(matricula)` recibe, además de `montoCalculado` y `montoAjustado`, `descuento: { tipo, valor } | null` y,
si hay descuento, `precioPlan`, `clasesPorMesPlan` y `clasesTotales`:

1. Sin descuento: lo de hoy (`calcularTotal` con `montoCalculado` o el ajuste). No cambia ninguna prueba de la 007.
2. Con descuento: `base = montoAjustado ?? baseProporcional(precioPlan, clasesPorMesPlan, clasesTotales)`;
   `total = calcularTotal({ base, descuento })`; si `total < 1`, `total = 1`.
3. `montoDescontado = totalSinDescuento − total` (los dos enteros). `totalSinDescuento` es el paso 1.

`calcularTotal` (criterio 10 de 005, protegido) no cambia: el tope de S/ 1 vive en `totalACobrar`. Toda lectura que
muestra un total (seguimiento, panel, bandeja, ticket, respuestas de cobro y renovación) arma esos datos desde la
matrícula con la misma función, en `pagos/dominio/total.ts` (y un ayudante `descuentoAplicadoDe(matricula)` que da
`descuentoAplicadoSchema`).

### Validar y aplicar (criterios 14 a 17; DT-3, DT-4, DT-8)

`exigirDescuento(tx, { texto, planId, alumnoId?, ahora, excluirMatriculaId? })`:

1. `normalizarCodigoDescuento(texto)`; si no es válido → `NO_EXISTE`.
2. Busca `(academia_id, codigo)` en la academia de `tx` (la RLS lo refuerza); si no hay fila → `NO_EXISTE`.
3. `bloquearDescuentos(tx, [id])` y vuelve a leer la fila bloqueada.
4. `decidirDescuento` con la fila, `hoyEnLima(ahora)`, el plan y los usos (`contarUsos` después del bloqueo):
   `NO_EXISTE` (inactivo) → `NO_VIGENTE` → `NO_APLICA_AL_PLAN` → `AGOTADO` → `LIMITE_DEL_ALUMNO` (si hay `alumnoId`).
5. Devuelve `{ id, codigo, tipo, valor }`; quien llama lo escribe en la matrícula.

`contarUsos` es una sola consulta:

```sql
SELECT count(*) AS usos, count(*) FILTER (WHERE m.alumno_id = $alumno) AS usos_alumno
  FROM matriculas m
 WHERE m.academia_id = $academia AND m.descuento_id = $descuento AND m.id <> coalesce($excluir, '00000000-…')
   AND (m.estado IN ('VIGENTE', 'FINALIZADA')
        OR (m.estado = 'RESERVADA' AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > $ahora)))
```

La cotización usa los pasos 1, 2 y 4 sin bloquear (lectura informativa, sin `LIMITE_DEL_ALUMNO` en la pública).

### Integración en cada flujo (criterios 18 a 30)

| Flujo | Dónde se valida | Bloqueo del código | Dónde va el 409 |
| --- | --- | --- | --- |
| Cotización pública (005, 010d) | después de plan, selección y clases del mes | no | al final |
| Envío público y de recepción | después del cupo, sin `LIMITE_DEL_ALUMNO` (DT-31) | después de `bloquearClasesParaCupo` | tras `SIN_CUPO`, antes de `MONTO_CAMBIO` |
| `PUT …/descuento` | después del estado | después de `pagos` (no toca clases) | tras `SOLICITUD_NO_AJUSTABLE` |
| Cobro o comprobante tras un rechazo | `exigirUsoAlVolverAPagar`, solo usos | después de clases, antes de la caja | tras `SIN_CUPO` |
| Cotización de la renovación | después de la oferta | no | al final, con `LIMITE_DEL_ALUMNO` |
| Renovación en efectivo o comprobante | en `nucleo.ts`, con el alumno | después de clases, antes de la caja | tras `SIN_CUPO`, antes de `MONTO_*` |

- **«Ahora».** Las rutas públicas usan el instante único de la petición (DT-6 de 010d); las de sesión, el leído después de
  los bloqueos.
- **Montos comparados.** El envío compara `montoMostrado` con `totalACobrar` de la matrícula que va a escribir (con el
  descuento); la renovación, igual; el cobro y el comprobante ya comparan con `totalACobrar`, que ahora incluye el
  descuento.
- **`PUT …/descuento`.** Toma las filas como el ajuste (`bloquearFilasDelCobro` sin clases): actor → consultivo del DNI →
  `alumnos` → `solicitudes_inscripcion` → `matriculas` → `pagos`; después, `bloquearDescuentos` con el código anterior y
  el nuevo en una sola sentencia ordenada por id; valida el nuevo con `excluirMatriculaId` = esta matrícula; escribe y
  audita. `DELETE` no valida nada más que el estado.
- **Reintento tras un rechazo (DT-14).** `exigirUsoAlVolverAPagar(tx, matricula, ahora)`: si la matrícula tiene
  `descuento_id`, bloquea el código y cuenta usos sin esta matrícula (que está `CANCELADA`): `AGOTADO` si los del código
  llegaron al máximo, `LIMITE_DEL_ALUMNO` si los del alumno llegaron al suyo. No mira `activo`, fechas ni planes.
- **Verificación de un pago pendiente.** Sin cambios: la aprobación usa el pago y la matrícula, y no toca `descuentos`
  (criterio 25).
- **`PATCH` del código.** `bloquearActorVigente` → `bloquearDescuentos([id])` → `contarUsos` con «ahora» → validar el
  resultado completo → `UPDATE` de los campos que cambian → `DESCUENTO_ACTUALIZADO`.

### Lecturas (criterios 8 y 31; DT-6, DT-17)

- La lista lee los códigos y, en una segunda consulta, las matrículas con `descuento_id` de esos códigos que son uso,
  con sus datos de la base y si tienen un pago `CONFIRMADO`; el monto descontado se suma en la API con `totalACobrar`.
- Las respuestas del criterio 31 suman `descuento` solo si la matrícula lo tiene: los esquemas lo declaran con
  `.optional()` y la API no escribe la clave cuando es `null`.

### Web (criterios 33 a 35)

- La página del administrador usa TanStack Query con la identidad de la sesión en la clave
  (`['descuentos', nombreCorto, usuarioId]`) y vuelve a pedir la lista después de cada alta o edición.
- El formulario guarda el código normalizado aplicado y la cotización con descuento; cambiar el plan, las clases o el
  mes descarta la cotización y vuelve a cotizar con el código.
- Recepción usa `PUT`/`DELETE …/descuento` y vuelve a pedir la solicitud; el cobro muestra el `monto` que trae la API.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Planes del código en `plan_ids uuid[]` (nulo = todos), con `CHECK` de forma y un trigger que exige planes de la academia. | Tabla `descuento_planes` con llaves compuestas. | La tabla necesita `DELETE` para editar los planes, y «ninguna tabla tiene `DELETE`» salvo `matricula_clases` está fijado en pruebas protegidas; los planes no se borran (004), así que el trigger basta. |
| DT-2. El descuento aplicado (`descuento_id`, `descuento_tipo`, `descuento_valor`) va en `matriculas`. | Columnas en `pagos` como el modelo 9.1 (`monto_bruto`, `monto_descuento`, `monto_neto`). | El total se decide en la matrícula (ajuste y total de la 007); un pago rechazado y su reintento comparten la matrícula; `pagos` no admite `UPDATE` del monto. |
| DT-3. Usos calculados al leer con la regla de «ocupa» de la 005, más `FINALIZADA`. | Contador `usos_actuales` en `descuentos`. | Un contador debería bajar cuando vence una reserva (que no escribe nada) y al rechazar, cancelar o quitar; calcularlo evita que se desfase. |
| DT-4. La fila del código con `FOR UPDATE` después de las clases y antes de la caja; dos códigos en una sola sentencia por id. | Bloqueo consultivo por código. | Sigue el patrón de `bloquearClasesParaCupo` y queda en `pg_locks` para las pruebas deterministas; el lugar en el orden no crea ciclos con las transacciones existentes. |
| DT-5. `totalACobrar` recibe el descuento y aplica el tope de S/ 1; `calcularTotal` no cambia. | Cambiar `calcularTotal` para que el mínimo sea S/ 1. | `calcularTotal` y su caso «monto fijo mayor que el monto → S/ 0» son pruebas protegidas de la 005. |
| DT-6. Las claves `descuento` y `codigoDescuento` son opcionales y solo aparecen con descuento. | Agregar `descuento: null` a todas las respuestas. | Las pruebas protegidas de 005, 007 y 010 fijan claves exactas de esas respuestas; así no cambian. |
| DT-7. El texto se guarda normalizado en ASCII (`A`–`Z`, `0`–`9`) y el único es sobre `codigo` tal cual. | Índice sobre `lower(codigo)` y texto libre. | Evita depender del `LC_CTYPE` (criterio 34 c de 004) y de reglas Unicode de mayúsculas. |
| DT-8. Un solo 409 `DESCUENTO_NO_APLICABLE` con `detalles.motivo`. | Un código de error por motivo. | La web muestra el mensaje según el motivo y el orden de los 409 de cada flujo solo suma una posición. |
| DT-9. `PUT` y `DELETE /api/solicitudes/{id}/descuento` en el módulo `pagos`, junto al ajuste. | Aplicar el código dentro del cobro en efectivo. | El comprobante de Yape también necesita el total con descuento antes de pagar, y el ajuste ya vive ahí con el mismo orden de bloqueos. |
| DT-10. `GET`, `POST` y `PATCH /api/descuentos`; activar y desactivar con `PATCH { activo }`. | Rutas `…/activacion` y `…/desactivacion`. | Es la forma de planes y clases (004). |
| DT-11. Estado del código calculado al leer con hoy de Lima. | Guardar el estado. | Como `estadoDelPlan` (D10 de 004): vence solo. |
| DT-12. El código en `inscripcion.codigoDescuento` y el `montoMostrado` con descuento. | Un campo aparte para el total con descuento. | Mantiene la regla «lo que se ve es lo que se guarda» (criterio 19 de 005) con un solo número. |
| DT-13. La renovación compara el código normalizado en `esElMismoPedido`. | Ignorar el código en la idempotencia. | Con otro código, el mismo pedido daría otro total: debe ser `CLAVE_YA_USADA`. |
| DT-14. `exigirUsoAlVolverAPagar` después de `exigirCupoDeLaMatricula`, con solo los usos. | Volver a validar todo el código. | DR-5: el descuento quedó fijo; solo el uso se había liberado. |
| DT-15. Acciones `DESCUENTO_CREADO`, `DESCUENTO_ACTUALIZADO`, `MATRICULA_DESCUENTO_APLICADO` y `MATRICULA_DESCUENTO_QUITADO`. | Una sola acción `DESCUENTO_CAMBIADO`. | Las acciones de la 007 y la 013 son por operación. |
| DT-16. Sin trigger que impida cambiar el descuento de una matrícula con un pago abierto. | Trigger en `matriculas`. | El ajuste de la 007 tampoco lo tiene; la API lo decide con el estado y el `monto` del pago no cambia. Riesgo aceptado. |
| DT-17. Monto descontado calculado al leer con `totalACobrar`. | Guardarlo en la matrícula o el pago. | Es determinista con lo guardado y evita una columna más que mantener. |
| DT-18. Sin límite público nuevo: la cotización con código usa la regla `cotizacion`. | Una regla aparte para probar códigos. | 30 por minuto por conexión ya acota; riesgo aceptado en `spec.md`. |
| DT-19. Módulo `descuentos` con `aplicacion.ts` sin Nest. | Ponerlo dentro de `pagos`. | Lo usan `inscripciones`, `pagos` y `mensualidades`; sin Nest evita ciclos entre módulos. |
| DT-20. Una E2E del flujo administrador → formulario → cobro → ticket. | Sin E2E. | Es un flujo de dinero completo (`CLAUDE.md`, «Pruebas»). |

Decisiones del orquestador del 30/11/2026, tomadas para llenar huecos de la especificación (DT-21 a DT-33):

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-21. `totalACobrar({ montoCalculado, montoAjustado, descuento?, precioPlan?, clasesPorMesPlan?, clasesTotales? })` devuelve `Decimal`; `descuento` es `{ tipo, valor: Decimal } \| null \| undefined`. Sin descuento se comporta igual que hoy; con descuento, `precioPlan`, `clasesPorMesPlan` y `clasesTotales` son obligatorios. | Una función aparte para el total con descuento, o los datos de la base siempre obligatorios. | Una sola fuente del total (criterio 13) sin tocar las llamadas ni las pruebas protegidas de la 007. |
| DT-22. En el 201 del envío público, `descuento` va en el nivel de arriba, junto a `solicitud` (`{ solicitud, descuento? }`); en `MONTO_CAMBIO`, en `detalles.descuento`; en la renovación, dentro de `renovacion`. | `descuento` dentro de `solicitud`. | Deja intacto el esquema de `solicitud` que fijan las pruebas de la 005 y la 010d (DT-6). |
| DT-23. Auditoría de `DESCUENTO_CREADO` y `DESCUENTO_ACTUALIZADO`: `entidadId` es el `id` de la fila; `datosAntes` y `datosDespues` en camelCase. Reemplazar el código de una solicitud se audita como `MATRICULA_DESCUENTO_APLICADO`, con `datosAntes` del código anterior. | `entidadId` con el texto del código; snake_case; una acción de reemplazo. | Como las demás auditorías por entidad; el reemplazo es una aplicación (criterio 21, DT-15). |
| DT-24. `valor` en `descuentoAplicadoSchema`: el porcentaje se acepta con o sin decimales (`"10"` o `"10.00"`); los montos y los tres totales van con dos decimales. | Forma única del porcentaje. | No obliga a una forma que la especificación no fija; los montos siguen la regla del contrato. |
| DT-25. Al crear, un porcentaje con decimales distintos de cero (`"10.50"`) responde 400; `"10.00"` lo resuelve DT-47 (se acepta). | Fijar `"10.00"` como rechazado. | El criterio 6 pide un entero; el caso de ceros no cambia ningún cobro. |
| DT-26. `normalizarCodigoDescuento` devuelve `null` con un texto no válido. | Lanzar un error. | Quien llama decide la respuesta: 400 al crear (criterio 7) y `NO_EXISTE` al aplicar. |
| DT-27. El trigger de `plan_ids` ignora los elementos `NULL`. | Que el trigger rechace el `NULL` con 23503. | Así el `CHECK` responde 23514 a `plan_ids` con `NULL` (criterio 1). |
| DT-28. El ajuste del administrador sigue aceptando solo soles enteros. | Ajuste con céntimos. | Es la regla de la 007; los céntimos solo entran con el monto fijo del código. |
| DT-29. Un `PATCH` que cambia `tipo` sin mandar `valor` responde 400. | Validar el `valor` guardado contra el tipo nuevo. | El criterio 9 dice que cambiar `tipo` exige `valor`. |
| DT-30. En el criterio 28, «un envío y un `PATCH` que baja `usosMaximos`» parte de `usos_maximos` 2 con un uso tomado y un `PATCH` a 1. | Partir de `usos_maximos` 1 sin usos. | Con 1 no se puede bajar: el mínimo es 1 (criterio 1). |
| DT-31. En el envío público, un DNI que ya es alumno sigue respondiendo `DNI_YA_REGISTRADO`; `LIMITE_DEL_ALUMNO` se da en `PUT …/descuento` y en la renovación. | Validar los usos del alumno en el envío. | El exalumno no se inscribe por el formulario (casos límite); su código lo aplica recepción. |
| DT-32. En las pruebas deterministas del criterio 30, la conexión que retiene toma el código con `FOR UPDATE`, luego las clases y luego la matrícula del cobro; las pruebas de ajuste y `PUT …/descuento` retienen la matrícula. El orden de la aplicación es el del criterio 30. | Retener solo el código. | Cada operación espera en un punto comprobable en `pg_locks`. |
| DT-33. Aprobación A1-bis (Bryan, 30/11/2026): las listas exactas de `matriculas` suman la llave `descuento_id` y las tres columnas `descuento_*` en `backend/test/integracion/inscripciones/tablas.test.ts`, `backend/test/integracion/inscripciones/privilegios.test.ts` y `backend/test/integracion/asistencia/privilegios.test.ts`. | Dejar esas pruebas sin cambios. | Fijan las columnas y privilegios exactos de `matriculas`, que el criterio 2 amplía; ver «Impacto en especificaciones anteriores» de `spec.md`. |

Decisiones del orquestador durante la implementación y la revisión (DT-34 a DT-47):

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-34. `PATCH` acepta `descripcion: null` para quitar la descripción. | No poder quitarla, o quitarla con un texto vacío. | La columna es nula y el `CHECK` exige un carácter visible; `null` es la única forma de volver a «sin descripción». |
| DT-35. Un plan repetido en `plan_ids` lo rechaza el trigger `descuentos_planes_de_la_academia` con 23514; el mensaje lo nombra `descuentos_plan_ids_sin_repetir`, pero no es una restricción. El `CHECK` `descuentos_plan_ids_validos` cubre el resto de la forma, y un `NULL` dentro da 23514 (DT-27). | Un `CHECK` de repetidos, o uno que llame a una función auxiliar. | Un `CHECK` no admite subconsultas, y una función auxiliar necesitaría `EXECUTE` para la app. |
| DT-36. Los esquemas de alta, edición y aplicación usan `z.object(...).catchall(...)`. | `.strict()`. | Así el 400 nombra el campo de más; siguen sin aceptar campos de más. |
| DT-37. Un `PUT …/descuento` con el mismo código que la matrícula ya tiene responde 200, sin validar ni escribir, aunque el código esté vencido, inactivo o agotado por ella misma. | Validar el código otra vez. | Es la idempotencia del criterio 21: el descuento ya aplicado quedó fijo, y su propio uso no puede agotarlo. |
| DT-38. `valor` sale siempre con dos decimales en la lista, el descuento aplicado y la auditoría. `usosPorAlumno` y `planIds` son obligatorios en el alta, con `null` para «sin límite» y «todos los planes». | El porcentaje sin decimales a la salida; los dos campos opcionales. | Una sola forma para los montos del contrato; el alta obliga a elegir explícitamente los dos casos amplios. |
| DT-39. El descuento de las respuestas usa `descuentoAplicadoDe` de `pagos/dominio/total.ts`, y `totalACobrar` es la única fuente. | Armar el descuento en cada lectura. | Criterio 13: una sola fuente del total. |
| DT-40. `MatriculaBloqueada` lleva `planId`, `descuentoId` y `descuento`, así que cobro, comprobante y ajuste incluyen el descuento. | Leer el descuento con otra consulta en cada flujo. | La fila bloqueada ya trae lo que decide el total; evita lecturas fuera del bloqueo. |
| DT-41. La idempotencia de la renovación compara el código normalizado de la matrícula guardada. Un texto no válido nunca coincide; con otro código responde `CLAVE_YA_USADA`. | Comparar el texto tal como se escribió. | `" verano-10 "` y `VERANO10` son el mismo pedido (DT-13); lo guardado es la referencia. |
| DT-42. La web usa las respuestas completas `{ cotizacion, descuento? }` y `{ solicitud, descuento? }`, también en la renovación. | Leer solo `cotizacion` o `solicitud`. | La web muestra lo que decide la API y no calcula el descuento (criterio 35). |
| DT-43. Al volver al paso del plan, la web cotiza otra vez con el código aplicado; si ya no aplica, sigue sin él y avisa. Ante `MONTO_CAMBIO` usa la cotización y el `descuento` del 409, sin otra consulta, y pide confirmar. «Continuar sin el código» tras un 409 de `DESCUENTO_NO_APLICABLE` usa el total sin descuento y pide confirmar. | Volver a cotizar tras `MONTO_CAMBIO`; reenviar sin confirmar. | El 409 ya trae el total vigente; la persona confirma el total que va a pagar antes de enviarlo. |
| DT-44. En la renovación, la cotización con código es una segunda consulta. El código solo viaja si se aceptó; con `DESCUENTO_NO_APLICABLE`, la web lo quita y avisa. | Mandar el código en la primera cotización. | La cotización sin código de la 010a no cambia, y un código no aceptado no frena la renovación. |
| DT-45. En el cobro, las líneas del descuento se ocultan si un `MONTO_CAMBIO` trae otro total. | Mostrar las líneas anteriores con el total nuevo. | Un desglose que no suma el total mostrado confunde a recepción. |
| DT-46. Al crear o editar desde la web, un porcentaje escrito «10.00» se normaliza a «10». Al editar, el porcentaje se muestra sin decimales. | Mandar y mostrar lo escrito tal cual. | El porcentaje es entero (criterio 6) y se lee como «10 %». |
| DT-47. La API acepta también un porcentaje entero escrito con «.00» (`"10.00"`); con decimales distintos de cero (`"10.50"`) sigue respondiendo 400. Resuelve DT-25. | Rechazar `"10.00"` con 400. | Lo que devuelve la lista (dos decimales, DT-38) se puede reenviar tal cual; el valor sigue siendo entero y no cambia ningún cobro. |

## Migraciones

- `<marca>_descuentos`: tipo, tabla, `CHECK`, trigger, RLS, privilegios y las columnas de `matriculas`. Sin datos.
- Las bases sembradas con una versión anterior de la rama migran sin pasos manuales (columnas nulas).

## Riesgos

- **Pruebas protegidas con claves exactas** (DT-6): si alguna fija la lista de claves de un esquema en el código (y no
  de una respuesta sin descuento), el test-writer avisa antes de cambiarla (T1).
- **Interbloqueos con el código en medio del orden:** cubiertos por las pruebas deterministas del criterio 30.
- **Lecturas de la lista con muchos usos:** como mucho 10 000 usos por código y 500 códigos; aceptable para el MVP.
- **Reloj del navegador:** la web no decide la vigencia ni el estado; los muestra la API.
