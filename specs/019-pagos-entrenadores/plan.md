# 019 · Plan técnico

Una entrega de ruta crítica (DT-21), sobre la 018 en `main`: dos migraciones (el valor nuevo del enumerado y la tabla con
sus triggers), un módulo nuevo (`pagos-entrenadores`), una función nueva y un parámetro nuevo en la interfaz de la caja,
cuatro rutas, dos pantallas, el concepto nuevo en la caja de la web y en su PDF, la semilla, una E2E y los cambios A1, A2 y
A3 a pruebas protegidas.

**Estado:** aprobado el 07/12/2026. Bryan aprobó las DR-1 a DR-11 y los cambios A1, A2 y A3 (el A3, el mismo día, tras el fallo de la integración continua); el orquestador aceptó DT-1 a
DT-21 y, después de la ronda adversarial 1, DT-22 a DT-28 (ese mismo día).

## Módulos afectados

- `backend/prisma/schema.prisma`: valor `PAGO_ENTRENADOR` en `ConceptoMovimientoCaja`; enums `OrigenPagoEntrenador` y
  `EstadoPagoEntrenador`; modelo `PagoEntrenador` (`@@map("pagos_entrenadores")`) con sus relaciones en `Academia`,
  `Usuario` (`PagoEntrenadorEntrenador`, `PagoEntrenadorRegistradoPor`, `PagoEntrenadorAnuladoPor`) y `MovimientoCaja`
  (uno a uno opcional por el único de `movimiento_caja_id`). `map:` donde el nombre real de la llave no sea el que
  calcula Prisma (DT-19).
- `backend/prisma/migrations/<marca>_concepto_pago_entrenador/` y `<marca>_pagos_entrenadores/` (DT-3).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: `pagos_entrenadores`.
- `packages/contratos/src/caja.ts` (`CONCEPTOS_MOVIMIENTO`, `CONCEPTOS_EGRESO`), `pagos-entrenadores.ts` (nuevo) e
  `index.ts`.
- `backend/src/modulos/caja/movimientos.ts`, `errores.ts` (mensaje de `sinCajaAbierta` con el texto del pago) e
  `index.ts` (criterio 16; DT-5); `pdf/cierre-pdf.ts` (`NOMBRE_DE_CONCEPTO`); `head-sin-ruta.ts` (`/pagos-entrenadores`
  y `/mis-pagos`).
- `backend/src/modulos/pagos-entrenadores/` (nuevo; DT-12):
  - `dominio/` (puro, con pruebas unitarias en `TZ=Asia/Tokyo`): `periodo.ts` (de `AAAA-MM` a fecha y vuelta; M y M+1
    con `anioYMesEnLima`; límites del criterio 10), `descripcion.ts` (la descripción del egreso, DT-7), `rango.ts` (los
    valores por omisión y el tope del listado, DT-14);
  - `lectura.ts` (el pago por clave, el pago por id con `FOR UPDATE`, el listado y «mis pagos», con el `JOIN` a
    `usuarios` y a `movimientos_caja`/`cajas` para `movimientoCaja`);
  - `pagos-entrenadores.service.ts` (registrar y anular, con su auditoría), `pagos-entrenadores.controller.ts`
    (`@Controller('pagos-entrenadores')`), `mis-pagos.controller.ts` (`@Controller('mis-pagos')`), `errores.ts`,
    `pagos-entrenadores.module.ts` (en `app.module.ts`) e `index.ts`.
- `frontend/src/modulos/pagos-entrenadores/` (nuevo; DT-13): `PaginaPagosEntrenadores.tsx`, `DialogoRegistrarPago.tsx`,
  `DialogoAnularPago.tsx`, `PaginaMisPagos.tsx`, `api.ts`, `hooks.ts`, `claves.ts`, `mensajes.ts`; `rutas/Rutas.tsx`
  (`/panel/pagos-entrenadores` y `/panel/mis-pagos`); `panel/PaginaPanel.tsx` (dos opciones);
  `caja/ListaMovimientos.tsx` (etiqueta y título del concepto nuevo).
- `backend/prisma/seed.ts`, `e2e/pruebas/pagos-entrenadores.spec.ts` y `e2e/utilidades/sembrar-pagos-entrenadores.ts`.
- `docs/arquitectura.md` y, si lista las rutas, `README.md`.
- Pruebas protegidas que cambian: A1 y A2, y A3 (dos pruebas de RLS «como propietario», que se saltan si el dueño de la base es superusuario).

## Diseño

### Migración 1: el valor del enumerado (criterio 1; DT-3)

```sql
-- Va sola: PostgreSQL no deja usar un valor nuevo de un enumerado en la transacción que lo crea, y la migración siguiente
-- lo usa en sus CHECK y triggers (como 20261124180000_estado_solicitud_confirmada antes de la de pagos).
ALTER TYPE "concepto_movimiento_caja" ADD VALUE 'PAGO_ENTRENADOR';
```

### Migración 2: tabla, restricciones y triggers (criterios 1 a 3)

```sql
-- 1. Comprobación del rol aquagestion_app (como las anteriores).
-- 2. Tipos.
CREATE TYPE origen_pago_entrenador AS ENUM ('DESDE_CAJA', 'EXTERNO');
CREATE TYPE estado_pago_entrenador AS ENUM ('CANCELADO', 'ANULADO');

-- 3. Las restricciones de la caja y de los pagos, con el mismo nombre (DT-4).
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_ingreso_coherente,
  ADD CONSTRAINT movimientos_caja_ingreso_coherente CHECK (tipo <> 'INGRESO' OR (
    concepto IN ('INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR')
    AND alumno_id IS NOT NULL AND pago_id IS NOT NULL
    AND descripcion IS NULL AND comprobante IS NULL AND clave_idempotencia IS NULL));
ALTER TABLE movimientos_caja DROP CONSTRAINT movimientos_caja_egreso_coherente,
  ADD CONSTRAINT movimientos_caja_egreso_coherente CHECK (tipo <> 'EGRESO' OR (
    concepto IN ('EGRESO_MENOR', 'PAGO_ENTRENADOR') AND metodo = 'EFECTIVO'
    AND descripcion IS NOT NULL AND clave_idempotencia IS NOT NULL
    AND alumno_id IS NULL AND pago_id IS NULL));
ALTER TABLE pagos DROP CONSTRAINT pagos_concepto_de_ingreso,
  ADD CONSTRAINT pagos_concepto_de_ingreso CHECK (concepto IN ('INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR'));

-- 4. Tabla.
CREATE TABLE pagos_entrenadores (
  id uuid NOT NULL DEFAULT gen_random_uuid(), academia_id uuid NOT NULL,
  entrenador_id uuid NOT NULL, periodo date NOT NULL, monto numeric(10,2) NOT NULL, fecha_pago date NOT NULL,
  concepto text NOT NULL, origen origen_pago_entrenador NOT NULL, movimiento_caja_id uuid,
  estado estado_pago_entrenador NOT NULL DEFAULT 'CANCELADO',
  registrado_por uuid NOT NULL, registrado_en timestamptz(3) NOT NULL,
  anulado_por uuid, anulado_en timestamptz(3), motivo_anulacion text,
  clave_idempotencia uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pagos_entrenadores_pkey PRIMARY KEY (id),
  CONSTRAINT pagos_entrenadores_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT pagos_entrenadores_academia_id_clave_idempotencia_key UNIQUE (academia_id, clave_idempotencia),
  CONSTRAINT pagos_entrenadores_academia_id_movimiento_caja_id_key UNIQUE (academia_id, movimiento_caja_id),
  CONSTRAINT pagos_entrenadores_monto_valido CHECK (monto > 0 AND monto <= 99999.99 AND monto = round(monto, 2) AND monto <> 'NaN'),
  CONSTRAINT pagos_entrenadores_periodo_valido CHECK (
    periodo = date_trunc('month', periodo)::date AND periodo BETWEEN date '2000-01-01' AND date '2100-12-01'),
  CONSTRAINT pagos_entrenadores_fecha_pago_valida CHECK (
    fecha_pago BETWEEN date '2000-01-01' AND date '2100-12-31'
    AND fecha_pago <= (registrado_en AT TIME ZONE 'America/Lima')::date),
  CONSTRAINT pagos_entrenadores_concepto_valido CHECK (
    char_length(concepto) BETWEEN 3 AND 200 AND concepto ~ '[^[:space:]]' AND concepto !~ '[\n\r]'),
  CONSTRAINT pagos_entrenadores_origen_coherente CHECK (
    (origen = 'DESDE_CAJA') = (movimiento_caja_id IS NOT NULL)
    AND (origen <> 'DESDE_CAJA' OR fecha_pago = (registrado_en AT TIME ZONE 'America/Lima')::date)),
  CONSTRAINT pagos_entrenadores_anulacion_coherente CHECK (
    (estado = 'CANCELADO' AND anulado_por IS NULL AND anulado_en IS NULL AND motivo_anulacion IS NULL)
    OR (estado = 'ANULADO' AND anulado_por IS NOT NULL AND anulado_en IS NOT NULL AND anulado_en >= registrado_en
        AND motivo_anulacion IS NOT NULL   -- sin esto, un motivo nulo deja el CHECK en NULL y pasa (DT-27)
        AND char_length(motivo_anulacion) BETWEEN 3 AND 200 AND motivo_anulacion ~ '[^[:space:]]'))
);
-- Llaves compuestas, sin cascada: academias; usuarios (entrenador_id, registrado_por, anulado_por);
-- movimientos_caja (academia_id, movimiento_caja_id) -> (academia_id, id).
CREATE INDEX pagos_entrenadores_academia_id_entrenador_id_periodo_idx
  ON pagos_entrenadores (academia_id, entrenador_id, periodo);
```

Los nombres de las restricciones y los índices tienen menos de 63 caracteres (el más largo,
`pagos_entrenadores_academia_id_entrenador_id_periodo_idx`, tiene 56). Aun así, la deriva se comprueba (DT-19).

**`pagos_entrenadores_coherente()`** (`BEFORE INSERT OR UPDATE`, por fila; `plpgsql`, `SECURITY INVOKER`,
`SET search_path = pg_catalog, public`, `REVOKE ALL … FROM PUBLIC`):

- `INSERT`: `NEW.estado = 'CANCELADO'` (las columnas de la anulación ya las exige el `CHECK`). Lee el usuario
  `NEW.entrenador_id` de `NEW.academia_id`; si lo ve y su rol no es `ENTRENADOR`, 23514. Con `DESDE_CAJA`, lee el
  movimiento y su caja; si los ve, exige `tipo = 'EGRESO'`, `concepto = 'PAGO_ENTRENADOR'`, `metodo = 'EFECTIVO'`,
  `monto = NEW.monto`, `registrado_por = NEW.registrado_por` y `cajas.fecha = NEW.fecha_pago`. Si no ve una fila, no
  juzga y deja que responda la llave (23503), como DT-38 de 017.
- `UPDATE`: si `OLD.estado = 'ANULADO'`, 23514. Si no, solo admite `NEW.estado = 'ANULADO'` con todas las demás columnas
  iguales a `OLD` salvo `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`.

**`movimientos_caja_pago_entrenador_con_pago()`** (trigger de restricción `AFTER INSERT ON movimientos_caja`,
`DEFERRABLE INITIALLY DEFERRED`, por fila): si `NEW.concepto = 'PAGO_ENTRENADOR'` y no existe un pago de
`NEW.academia_id` con `movimiento_caja_id = NEW.id`, 23514 con el nombre del trigger. Es diferido porque el egreso se
inserta antes que su pago, en la misma transacción (como `pagos_confirmado_con_movimiento` de la 007). Los movimientos
no cambian ni se borran (trigger `movimientos_caja_no_cambian` de la 007), así que basta con `INSERT`.

**RLS** activada y forzada; políticas `pagos_entrenadores_leer`, `_crear` y `_modificar` de la forma del criterio 132
de 001. **Privilegios:** `GRANT SELECT, INSERT` y `GRANT UPDATE (estado, anulado_por, anulado_en, motivo_anulacion,
actualizado_en)` a `aquagestion_app` (el `UPDATE` también permite el `FOR UPDATE` de la anulación).

### Interfaz de la caja (criterio 16; DT-5)

En `movimientos.ts`:

- `ConceptoIngreso = Exclude<ConceptoMovimiento, ConceptoEgreso>` y `CONCEPTOS_DE_INGRESO` filtra los dos conceptos de
  egreso: `registrarIngresoEnCaja` con `PAGO_ENTRENADOR` lanza `RangeError` en `validarFormaDelIngreso`.
- `EgresoEnCaja.concepto?: ConceptoEgreso`. `validarYNormalizarEgreso` lo valida contra `CONCEPTOS_EGRESO` (si no,
  `RangeError` antes de tocar la base) y lo devuelve normalizado (`'EGRESO_MENOR'` si falta). La búsqueda por clave
  compara también `previo.concepto`. El `INSERT` usa `${concepto}::concepto_movimiento_caja` en lugar del literal.
- `registrarEgresoEnCajaAbierta(tx, egreso, ahora)`: `validarYNormalizarEgreso` → `bloquearCajaAbierta(tx)` → si es
  `null`, `sinCajaAbierta('Abre la caja antes de pagar desde caja')` → `registrarEgresoEnCaja(tx, { ...egreso, cajaId:
  caja.id }, ahora)`, que vuelve a tomar la misma fila (sin espera: la transacción ya la tiene) y decide
  `CAJA_DE_OTRO_DIA` y `EFECTIVO_INSUFICIENTE`. `CAJA_CERRADA` no puede salir: la fila bloqueada está `ABIERTA`.
- `sinCajaAbierta(mensaje?)` acepta el mensaje; el de la 007 no cambia.

### Registrar (criterios 8 a 15)

`PagosEntrenadoresService.registrar(actor, cuerpo, ip)` dentro de `conAcademia`:

1. `bloquearActorVigente(tx, actor, { objetivoId: cuerpo.entrenadorId, … })`: el actor y el entrenador en una sola
   sentencia, `ORDER BY id FOR UPDATE` (DT-8). 401 si el actor no sigue vigente.
2. La clave: `SELECT … FROM pagos_entrenadores WHERE academia_id = … AND clave_idempotencia = …`. Si existe, compara los
   datos normalizados (entrenador, periodo, monto con `montosIguales`, concepto recortado, origen y, con `EXTERNO`,
   `fechaPago`): iguales, 200 con el pago como está ahora; distintos, 409 `CLAVE_YA_USADA`.
3. El entrenador: `objetivo` existe y su rol es `ENTRENADOR` (`INACTIVO` vale, DR-9); si no, 409 `ENTRENADOR_NO_VALIDO`
   (el código de la 004, con el mensaje propio de DT-23; el mismo cuerpo en todos los casos del criterio 11).
4. «Ahora» con `RELOJ.ahora()`; hoy y M en Lima. `periodo ≤ M+1` y `≥ 2000-01`; con `EXTERNO`, `fechaPago ≤ hoy` y
   `≥ 2000-01-01`. Si no, 400 `SOLICITUD_INVALIDA` con el campo (`dominio/periodo.ts`, puro).
5. `id = randomUUID()`. Con `DESDE_CAJA`: `registrarEgresoEnCajaAbierta(tx, { claveIdempotencia: id, concepto:
   'PAGO_ENTRENADOR', descripcion: descripcionDelEgreso(objetivo, periodo), monto, comprobante: null, usuarioId:
   actor.id, ip }, ahora)`; `fechaPago` = fecha de la caja.
6. `INSERT INTO pagos_entrenadores` con ese `id`, `registrado_en = ahora` y `actualizado_en = ahora`.
7. `PAGO_ENTRENADOR_REGISTRADO` con `insertarEnAuditoriaDeAcademia`.
8. Lee el pago armado (`lectura.ts`) y responde 201.

Un choque de `pagos_entrenadores_academia_id_clave_idempotencia_key` (dos envíos simultáneos con la misma clave que
pasaron el paso 2 a la vez) no debería ocurrir, porque el paso 1 los serializa en la fila del actor; si ocurre, se
reconoce por el nombre de la restricción después del `ROLLBACK` y se vuelve a decidir con lo confirmado (regla «El 409
de un choque» de 004): 200 o 409 `CLAVE_YA_USADA`, nunca 500.

### Anular (criterio 18)

`anular(actor, id, cuerpo, ip)`: `bloquearActorVigente` → `SELECT … FROM pagos_entrenadores … FOR UPDATE` (404 si no
existe en la academia o el id no es UUID) → si ya está `ANULADO`, 200 sin escribir → «ahora»; `anulado_en =
max(ahora, registrado_en)` (DT-20) → `UPDATE` → `PAGO_ENTRENADOR_ANULADO` → 200. No toca la caja.

### Lecturas (criterios 19 a 21)

Una transacción de la academia de solo lectura, sin bloqueos (como DT-7 de 012). El listado del administrador: `WHERE
academia_id = … AND periodo BETWEEN … [AND entrenador_id = …]`, con `JOIN usuarios` (entrenador, quien registró y quien
anuló) y `LEFT JOIN movimientos_caja … JOIN cajas` para `movimientoCaja`. «Mis pagos»: `WHERE entrenador_id =
sesion.usuario.id`, sin `JOIN` a la caja ni a otros usuarios, y el esquema de salida estricto (`miPagoSchema`) como
segunda barrera.

### Web (criterios 23 a 25)

- El entrenador del formulario sale de `listarPersonal()` de `usuarios/api` (como `listarEntrenadores` de la 004), sin
  DNI en la vista; el estado de la caja, de `GET /api/cajas/actual`, que el administrador ya puede leer
  (`ABRIR_CERRAR_CAJA`). Ninguno decide: la API responde.
- La clave se genera con `crypto.randomUUID()` al abrir el diálogo y se conserva en los reintentos; después de un 201 o
  un 200 se descarta.
- Los montos se muestran con `formatearSoles` y el disponible se compara con la función de céntimos de la caja
  (criterio 39 de 006), sin coma flotante.
- `ListaMovimientos`: `ETIQUETA_CONCEPTO.PAGO_ENTRENADOR = 'Pago a entrenador'`, y `titulo()` devuelve solo la
  descripción cuando el concepto es `PAGO_ENTRENADOR` (la descripción ya empieza con «Pago a entrenador:»).

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Tabla `pagos_entrenadores` (el `PAGO_ENTRENADOR` de 9.1) con `academia_id`, `periodo date` (primer día del mes; `AAAA-MM` en la API) y sin columna `metodo`. | `periodo` como texto o como dos enteros; columna `metodo` con un solo valor. | Una fecha se compara y se ordena sin conversiones, y el `CHECK` del primer día es simple. RN-31 fija el efectivo: si cambia, se agrega la columna. |
| DT-2. Tipos `origen_pago_entrenador` (`DESDE_CAJA`, `EXTERNO`) y `estado_pago_entrenador` (`CANCELADO`, `ANULADO`); concepto de caja `PAGO_ENTRENADOR`. | `CAJA` como en 9.1; reutilizar `EGRESO_MENOR` para el pago. | `DESDE_CAJA` se lee igual que en HU-39. Un concepto propio separa el pago de los egresos menores en el cierre y en los reportes (R1, R14) y lo pide la nota de la 006. |
| DT-3. Dos migraciones: `<marca>_concepto_pago_entrenador`, solo con `ALTER TYPE … ADD VALUE`, y `<marca>_pagos_entrenadores`. Marcas posteriores a `20261209130000` (por ejemplo, `20261210120000` y `20261210120100`). | Una sola migración. | PostgreSQL no deja usar un valor nuevo de un enumerado en la transacción que lo agrega, y la segunda lo usa en `CHECK` y triggers. Es el camino de `20261124180000_estado_solicitud_confirmada`. |
| DT-4. Las tres restricciones del criterio 1 se reemplazan con su mismo nombre y pasan a listas cerradas (`IN (…)`). | Seguir con `<> 'EGRESO_MENOR'`. | Con `<>`, el valor nuevo entraría como ingreso de caja y como concepto de un pago de alumno. Las pruebas que buscan la restricción por nombre siguen sirviendo. |
| DT-5. `registrarEgresoEnCaja` suma `concepto` opcional (por omisión `EGRESO_MENOR`, comparado en la clave) y se agrega `registrarEgresoEnCajaAbierta`, que bloquea la caja abierta como el ingreso. | Que la 019 lea la caja con `leerCajaAbierta` y llame a `registrarEgresoEnCaja` con su id; o una función aparte con su propio `INSERT`. | Bloquear la abierta hace que un pago que se cruza con el cierre responda `SIN_CAJA_ABIERTA`, como un cobro (criterio 33 c de 006), y no un `CAJA_CERRADA` que depende del instante. Un solo `INSERT` de egresos mantiene en un lugar las reglas de los criterios 19 a 22 y 48 de 006. |
| DT-6. La clave del egreso es el id del pago, generado en el servidor; la idempotencia de la operación la da la clave del pago. | Reutilizar la clave que manda la web. | La misma clave podría ser la de un egreso menor ya registrado y respondería `CLAVE_YA_USADA` por otra operación; un id nuevo no choca nunca. |
| DT-7. Descripción del egreso: `Pago a entrenador: {nombres} {apellidos} ({MM}/{AAAA})`; si pasa de 200 unidades UTF-16 (`length`), se corta el nombre sin partir un par sustituto y se termina en `…` antes del periodo. `comprobante` nulo. Función pura en `dominio/descripcion.ts`. | Un texto fijo sin nombre; leer el nombre con un `JOIN` al mostrar la caja. | Con la propuesta de DR-2, la secretaria sabe a quién salió el dinero. Un `JOIN` cambiaría `movimientoCajaSchema`, que es estricto y lo fijan pruebas de la 006. Los nombres ya pasaron las reglas de texto de 002, así que el corte no deja caracteres inválidos. |
| DT-8. Orden de bloqueos: `bloquearActorVigente` con `objetivoId` = el entrenador (las dos filas en una sentencia, `ORDER BY id FOR UPDATE`) → `pagos_entrenadores` (solo la anulación, `FOR UPDATE`) → la caja al final (`registrarEgresoEnCajaAbierta`) → `INSERT` y auditoría. | Bloquear al entrenador con `FOR SHARE` en una sentencia aparte. | Es la forma ya probada contra ciclos (criterio 57 de 002), y la desactivación del entrenador toma las mismas filas en el mismo orden. Las llaves del `INSERT` del pago toman `FOR KEY SHARE` sobre filas que la transacción ya tiene. |
| DT-9. Defensa en la base: `pagos_entrenadores_coherente` (`BEFORE INSERT OR UPDATE`) y `movimientos_caja_pago_entrenador_con_pago` (diferido). | Solo los `CHECK` y la API. | Una escritura directa no puede dejar un pago desde caja sin su egreso igual, ni un egreso de pago sin su pago, ni un entrenador que no lo es (como la 007 con «confirmado ⇔ su movimiento»). |
| DT-10. Rutas `/api/pagos-entrenadores` (`GET`, `POST`), `/api/pagos-entrenadores/{id}/anulacion` y `/api/mis-pagos`; los dos prefijos en `PREFIJOS_SIN_HEAD`. | `/api/mi-horario/pagos` para el entrenador; `/api/pagos/entrenadores`. | `/api/pagos` es de los cobros a alumnos (007). Un prefijo propio para el entrenador no toca la lista de rutas de `/mi-horario` que fijan pruebas de la 012. |
| DT-11. Contratos en `packages/contratos/src/pagos-entrenadores.ts`; `registrarPagoEntrenadorSchema` es una unión discriminada por `origen`; `CONCEPTOS_EGRESO` en `caja.ts`. | Un solo objeto con `fechaPago` opcional. | La unión rechaza `fechaPago` con `DESDE_CAJA` y la exige con `EXTERNO` desde el esquema, igual en la API y en el formulario. |
| DT-12. Módulo nuevo `pagos-entrenadores` (controlador, servicio, dominio puro, lectura); importa de `caja`, `autenticacion` y `auditoria` por su `index.ts`; nadie lo importa. | Dentro de `caja` o de `panel-entrenador`. | Separa responsabilidades y no arma ciclos. |
| DT-13. Web en `frontend/src/modulos/pagos-entrenadores/`, con las dos páginas; el entrenador del formulario sale de `listarPersonal()`. | La página del entrenador en `panel-entrenador/`; una ruta nueva de entrenadores para el formulario. | Un módulo por historia; `GET /api/usuarios` ya lo puede leer el administrador (DT-4 de 004). |
| DT-14. Listado del administrador: filtros `entrenadorId`, `desde` y `hasta` por periodo; por omisión de M−11 a M+1; como mucho 36 meses; sin paginación. Un `entrenadorId` de otra academia da la lista vacía. | Rango por `fechaPago`; paginación. | El periodo es el filtro del R14. Unas decenas de pagos por entrenador y año caben sin paginar. La lista vacía no confirma que el id exista en otra academia. |
| DT-15. «Mis pagos» trae todos los pagos del entrenador, sin filtros ni paginación. | Filtrar por año. | El volumen es chico y el entrenador quiere ver si está al día. |
| DT-16. Ningún código de error nuevo: `ENTRENADOR_NO_VALIDO` (004), `CLAVE_YA_USADA`, `SIN_CAJA_ABIERTA` (con su mensaje), `CAJA_DE_OTRO_DIA` y `EFECTIVO_INSUFICIENTE` (006), `NO_ENCONTRADO` y `SOLICITUD_INVALIDA`. | Códigos propios (`ENTRENADOR_INEXISTENTE`, `SIN_CAJA`). | Significan lo mismo y la web ya sabe mostrarlos. |
| DT-17. Auditoría con entidad `pago_entrenador` (`PAGO_ENTRENADOR_REGISTRADO`, `PAGO_ENTRENADOR_ANULADO`, la segunda con `motivo`), más el `CAJA_EGRESO_REGISTRADO` de la caja en el pago desde caja. | Una sola entrada con todo. | Cada módulo audita lo suyo: el R3 lee la caja y el R14 los pagos. |
| DT-18. Semilla: tres pagos externos en `delfines` (dos `CANCELADO` y uno `ANULADO`), ninguno desde caja. | Un pago desde caja en la caja de ejemplo. | La caja de ejemplo ya está cerrada con sus montos (criterio 45 de 006); un egreso más cambiaría su cierre y las pruebas de la semilla. |
| DT-19. `map:` en `schema.prisma` donde el nombre real de una llave o un índice no sea el que calcula Prisma, y `node scripts/prisma.mjs --pruebas migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` vacío antes del commit. | Dejar que Prisma calcule los nombres. | Como DT-30 de 018: sin eso, `migrate diff` deja deriva. |
| DT-20. `registrado_en` es «ahora» de la app; `anulado_en` es el mayor entre «ahora» y `registrado_en`. | `now()` de la base. | Como DT-22 de 018 y F-1 de la 017a: el reloj de la app puede ir por detrás de la fila. |
| DT-21. Una sola entrega. | Dos (registrar y lecturas). | La spec tiene unas 540 líneas, debajo de las 800 de la D-31; un solo ataque cubre la caja, los permisos y las lecturas, que se prueban juntas. |
| DT-22. Rango del listado: como mucho 36 meses contando los dos extremos. Con un solo filtro, el otro se completa para conservar los 13 meses por omisión: sin `hasta`, M+1; sin `desde`, 12 meses antes de `hasta`, sin bajar de `2000-01` (`dominio/rango.ts`). Los errores del rango (invertido o demasiado largo) van en `desde`. Un `desde` o `hasta` anterior a `2000-01` responde 400 `SOLICITUD_INVALIDA`, nunca 500 (R1-1 de la ronda 1). | Exigir los dos extremos juntos; dejar que la base rechace el mes. | Un solo filtro es lo que la web suele mandar. `mesSchema` acepta `0000-MM` y `'0000-01-01'::date` falla en PostgreSQL (22008), que salía como 500. |
| DT-23. `ENTRENADOR_NO_VALIDO` lleva un mensaje propio: «El entrenador debe ser un entrenador de la academia.» | El mensaje de la 004. | El de la 004 habla de un entrenador activo, y el pago acepta al inactivo (DR-9). El código y el mismo cuerpo en los cinco casos del criterio 11 no cambian. |
| DT-24. Si el periodo y la fecha fallan a la vez frente a hoy o a sus límites, el 400 lleva los dos errores, `periodo` primero. | Cortar en el primero. | La web marca los dos campos de una vez y el orden es estable para las pruebas. |
| DT-25. La auditoría de la anulación usa la misma hora que `anulado_en` (DT-20). | La hora de la base o un segundo `RELOJ.ahora()`. | La fila y su auditoría dicen el mismo instante. |
| DT-26. `PaginaTicket.tsx` suma la etiqueta de `PAGO_ENTRENADOR`, porque `ticketSchema.concepto` acepta todos los conceptos de la caja. | Acotar ya el contrato del ticket a los conceptos de ingreso. | La verificación de tipos lo exige y no cambia el comportamiento; acotar el contrato del ticket queda como mejora. |
| DT-27. El `CHECK` `pagos_entrenadores_anulacion_coherente` exige `motivo_anulacion IS NOT NULL` en la rama `ANULADO`, y el trigger `pagos_entrenadores_coherente` rechaza cualquier `UPDATE` de un pago ya anulado. | Confiar en `char_length(…) BETWEEN 3 AND 200`. | Con un motivo nulo esa expresión da `NULL` y el `CHECK` pasa; es el mismo patrón de `cierres` (017) y `clases_recuperables` (018). |
| DT-28. El E2E lleva la cabecera de pruebas protegidas, como los demás E2E. | Dejarlo sin cabecera. | Cubre el flujo crítico de caja y pago, y así nadie lo debilita en una implementación. |

## Migraciones

1. `<marca>_concepto_pago_entrenador`: `ALTER TYPE "concepto_movimiento_caja" ADD VALUE 'PAGO_ENTRENADOR';`, sola.
2. `<marca>_pagos_entrenadores`, en este orden: comprobación del rol; tipos; las tres restricciones reemplazadas; la
   tabla con sus `CHECK` y únicos; llaves compuestas; índice; las dos funciones con `SET search_path = pg_catalog, public`
   y `REVOKE ALL … FROM PUBLIC`; los dos triggers; RLS activada y forzada con sus políticas; privilegios.

Después de aplicarlas, en la base de pruebas:

```
node scripts/prisma.mjs --pruebas migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

debe salir vacío (DT-19). Ninguna migración de datos: las filas de hoy cumplen las restricciones nuevas (los ingresos
tienen uno de los tres conceptos de ingreso y los egresos son `EGRESO_MENOR`).

## Riesgos

- **Cambiar la interfaz de la caja, que es ruta crítica de la 006 y la usan la 007, la 010 y la 016.** El parámetro es
  opcional, con el valor de hoy por omisión, y las pruebas protegidas de la 006 y la 007 deben pasar sin tocarlas (salvo
  A2). El adversarial ataca el egreso nuevo y cómo se conecta con la caja, no la 006 ya unida (D-31).
- **Reemplazar `CHECK` de tablas con datos:** `ADD CONSTRAINT … CHECK` valida las filas existentes; si alguna base local
  tuviera una fila que no cumpla, la migración falla. Con los datos de hoy no hay ninguna (ver «Migraciones»).
- **Trigger diferido:** un error de coherencia aparece al confirmar, como 23514 del `COMMIT`. El servicio siempre inserta
  el pago en la misma transacción, así que por la API no debería salir; si sale, se registra con `errorParaRegistro` y
  responde 500 sin escribir.
- **Listas exactas en pruebas protegidas** (A1 y A2): el test-writer las revisa antes de escribir (T1).
- **Bloqueo de la fila del entrenador:** ver «Riesgos aceptados» de `spec.md`.
