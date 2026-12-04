# 016 · Plan técnico

Dos entregas de ruta crítica (propuesta, DR-12), sobre la 015 en `main`:

- **016a · generar, autorizar y cobrar:** una migración (tabla `clases_particulares` y los cambios de `pagos`), un módulo
  nuevo (`clases-particulares`), diez rutas nuevas, cambios en el módulo `pagos` (confirmación, bloqueos, bandeja,
  aprobación, rechazo y ticket), las pantallas del administrador y de recepción, y los cambios A1 y A2 a pruebas
  protegidas.
- **016b · sesión realizada y panel del entrenador:** una migración (`asistencias`), tres rutas, dos pantallas y el
  cambio A3.

**Estado:** aprobado (30/11/2026; DR-1 a DR-12 y A1 a A3 por Bryan). Las DT las acepta el orquestador; las DR y A1 a
A3, Bryan. La 016a está implementada: DT-21 a DT-42 salen de la implementación y DT-43 a DT-45 las tomó el orquestador
después de la ronda 1 y la revisión (01/12/2026). La 016b está implementada (04/12/2026): DT-46 a DT-58 salen de la
implementación y DT-59, de la corrección de F-1 de su ronda 1; Bryan aprobó A4, A5 y DR-13.

## Módulos afectados

### 016a

- `backend/prisma/schema.prisma` (modelo `ClaseParticular`, enum `EstadoClaseParticular`; en `Pago`, `matriculaId`
  opcional y `claseParticularId`) y `backend/prisma/migrations/<marca>_clases_particulares/migration.sql` (criterios 1
  a 3).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: `clases_particulares`.
- `backend/src/modulos/clases-particulares/` (nuevo; DT-13):
  - `dominio/` (puro): `horario.ts` (`horarioPermitido`, `finDeLaClase`, `instantesDeLaClase(fecha, horaInicio,
    duracion)` con `instanteEnLima` de la 009), `choque.ts` (`seCruzan(a, b)` sobre `[inicio, fin)`), `transiciones.ts`
    (qué acción admite cada estado: editar, autorizar, reprogramar, cancelar, cobrar; espejo del trigger para responder el
    409 antes de escribir);
  - el bloqueo de las filas de la clase no vive aquí: es `bloquearFilasDeLaClase(tx, { claseId, alumnoIdsAdicionales? })`
    en `pagos/bloqueos.ts` (DT-25), que toma alumno (`FOR UPDATE`) → clase (`FOR UPDATE`) → pagos de la clase
    (`FOR UPDATE`, el abierto primero y después los rechazados del más reciente al más antiguo, como `FilasDelCobro`);
  - `lectura.ts`: `claseParticularSchema` armado con el último pago; las tres listas (todas, por cobrar y, en la 016b,
    por registrar); la búsqueda de personas (DT-11);
  - `gestion.service.ts` (alta, edición, autorización, reprogramación, cancelación y su auditoría; criterios 8 a 15),
    `cobro.service.ts` (efectivo, criterios 18 a 20), `comprobante.service.ts` (Yape y transferencia, criterio 21);
  - `clases-particulares.controller.ts` (`@Controller('clases-particulares')`), `errores.ts`,
    `clases-particulares.module.ts` (registrado en `app.module.ts`) e `index.ts`.
- `backend/src/modulos/pagos/`:
  - `confirmacion.ts`: `EntradaDeConfirmacion` admite `{ matriculaId: null, claseParticularId }`; con la clase, salta
    los pasos 1, 5 y 6 (cuenta, matrícula y solicitud) y en su lugar pasa la clase a `PAGADA` (DT-5); la auditoría lleva
    `claseParticularId`.
  - `bloqueos.ts`: `leerDatosDelPago` con `LEFT JOIN` a `matriculas` y a `clases_particulares` (devuelve
    `claseParticularId`); `bloquearFilasDeLaClase` (nuevo, DT-25: alumno → clase → pagos de la clase, la usan el cobro,
    el comprobante, la gestión y la verificación) y `bloquearFilasDelPago` con la rama de la clase, sin el bloqueo
    consultivo del DNI (no hay cuenta que crear).
  - `verificacion.service.ts`: la bandeja con `LEFT JOIN matriculas` y `LEFT JOIN clases_particulares` (DT-8); aprobar
    y rechazar con la rama de la clase (el rechazo no libera cupo ni bloquea clases grupales); sin avisos para la clase.
  - `ticket.service.ts`: la rama de la clase (DT-9).
  - El comprobante reutiliza lo de `comprobante.service.ts` y `renovacion-comprobante.service.ts` (lectura de la
    cabecera, `recodificarImagen`, `AlmacenArchivos`, relectura incierta); si hay que exportar algo de `pagos/index.ts`,
    se exporta sin cambiar su comportamiento.
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/clases-particulares'` en `PREFIJOS_SIN_HEAD`.
- `backend/src/comun/http/parametro-crudo.ts`: el ayudante común de los parámetros de consulta, que usa la lista del
  administrador (DT-45).
- `packages/contratos/src/clases-particulares.ts` (nuevo) y `pagos.ts` (criterio 37).
- `frontend/src/modulos/clases-particulares/` (nuevo: `PaginaClasesParticulares.tsx` con pestañas,
  `FormularioClaseParticular.tsx` (alta y edición), `BuscadorDePersona.tsx`, `ListaDeClases.tsx`, `TarjetaDeClase.tsx`,
  `DialogosDeGestion.tsx` (editar, autorizar, reprogramar y cancelar), `ClasesPorCobrar.tsx`, `DialogoCobrarClase.tsx`,
  `campos.ts`, `claves.ts`, `etiquetas.ts`, `mensajes.ts`, `api.ts` y `hooks.ts`);
  `frontend/src/modulos/pagos/` (bandeja y ticket); `frontend/src/modulos/panel/PaginaPanel.tsx` y
  `frontend/src/rutas/Rutas.tsx` (`/panel/clases-particulares`).
- `backend/prisma/seed.ts` (criterio 41), `e2e/pruebas/clases-particulares.spec.ts` y
  `e2e/utilidades/sembrar-clases-particulares.ts` (criterio 42).
- Pruebas protegidas que cambian: A1 (`privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `sembradores.ts`,
  `migraciones.test.mjs`) y A2 (`backend/test/integracion/pagos/tablas.test.ts`).

### 016b

- `backend/prisma/schema.prisma` (en `Asistencia`, `matriculaId` y `claseId` opcionales y `claseParticularId`) y
  `backend/prisma/migrations/20261203120000_asistencia_particular/migration.sql` (criterio 29); después de la ronda 1,
  `20261204120000_triggers_clase_particular_sin_contexto/migration.sql` (DT-59).
- `backend/src/modulos/clases-particulares/`: `dominio/sesion.ts` (puro: `decidirPorEstado` y `decidirSesion`, DT-50),
  `asistencia.service.ts` (criterios 30 a 34) y la lista «por registrar» (`leerClasesPorRegistrar` en `lectura.ts`,
  criterio 35); la ruta del registro y la de la lista, en `clases-particulares.controller.ts`. Reutiliza
  `ventanaDeLaClase`, `dentroDeLaVentana`, `instanteEnLima` y `estadoDeLlegada` de `asistencia/dominio/`,
  `bloquearFilasDeLaClase` de `pagos` y `leerConfiguracion` (tolerancia) de `configuracion/lectura`.
- `backend/src/modulos/asistencia/`: la fila leída por el marcado admite `matricula_id` y `clase_id` nulas, y el marcado
  con la clave de una asistencia particular responde `CLAVE_YA_USADA` (DT-46, DT-47).
- `backend/src/modulos/panel-entrenador/`: `mis-clases-particulares.service.ts` y una ruta más en
  `mi-horario.controller.ts`, con `exigirAlcanceDelEntrenador` (criterio 36). Usa `leerAlumnosConAvisoMedico` y la
  edad (`edadEnFecha`) como la 012.
- `packages/contratos/src/clases-particulares.ts`: `registrarAsistenciaParticularSchema`, sus respuestas,
  `TOPE_DE_CLASES_POR_REGISTRAR` y `misClasesParticularesSchema` (todo en este archivo, no en `panel-entrenador.ts`).
- `frontend/src/modulos/clases-particulares/` (pestaña «Por registrar»: `ClasesPorRegistrar.tsx`,
  `DialogoRegistrarAsistencia.tsx` y `ventana.ts`) y `frontend/src/modulos/panel-entrenador/` (`MisClasesParticulares.tsx`
  dentro de `PaginaMiHorario.tsx`).
- Pruebas protegidas que cambian: A3 (`backend/test/integracion/asistencia/tabla-modelo.test.ts`), A4 (la siembra de
  `REALIZADA` en las pruebas de la 016a) y A5 (las pestañas en `e2e/pruebas/clases-particulares.spec.ts`).
- `docs/arquitectura.md`, `docs/guia-local-windows.md`, `README.md` y `specs/backlog.md` (criterio 43, documentador, en
  cada entrega).

## Diseño

### Tabla `clases_particulares` (criterios 1 y 2)

```sql
CREATE TYPE estado_clase_particular AS ENUM ('CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA');

CREATE TABLE clases_particulares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  alumno_id uuid NOT NULL, entrenador_id uuid NOT NULL,
  fecha date NOT NULL, hora_inicio time(0) NOT NULL, duracion_minutos smallint NOT NULL,
  precio numeric(10,2) NOT NULL, estado estado_clase_particular NOT NULL,
  creado_por uuid NOT NULL, creado_en timestamptz(3) NOT NULL,
  autorizada_por uuid, autorizada_en timestamptz(3),
  cancelada_por uuid, cancelada_en timestamptz(3), motivo_cancelacion text,
  clave_idempotencia uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT clases_particulares_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT clases_particulares_academia_id_id_alumno_id_key UNIQUE (academia_id, id, alumno_id),
  CONSTRAINT clases_particulares_academia_id_clave_idempotencia_key UNIQUE (academia_id, clave_idempotencia),
  -- llaves compuestas a alumnos y a usuarios (entrenador_id, creado_por, autorizada_por, cancelada_por), RESTRICT
  CONSTRAINT clases_particulares_precio_valido CHECK (precio <> 'NaN' AND precio = trunc(precio) AND precio BETWEEN 1 AND 99999),
  CONSTRAINT clases_particulares_duracion_valida CHECK (duracion_minutos BETWEEN 30 AND 120 AND duracion_minutos % 15 = 0),
  CONSTRAINT clases_particulares_horario_valido CHECK (
    date_part('second', hora_inicio) = 0 AND date_part('minute', hora_inicio)::int % 15 = 0
    AND hora_inicio >= time '08:00' AND hora_inicio + make_interval(mins => duracion_minutos) <= time '20:00'
    AND hora_inicio < time '20:00'),
  -- fecha de 2000 a 2100; coherencia del estado con la autorización y la cancelación; motivo visible de 3 a 200
  ...
);
```

En PostgreSQL `time + interval` da la vuelta a medianoche, pero aquí no ocurre: con la hora de inicio desde las 08:00, la
duración de 120 minutos como máximo y el `CHECK` de `hora_inicio < 20:00`, la suma no pasa de las 21:45. `hora_inicio < 20:00` es una
defensa redundante, no una condición de la que dependa la suma (el comentario de la migración ya aplicada dice «por eso» y no se edita). El trigger `clases_particulares_transiciones`
compara `OLD` y `NEW` como `pagos_transiciones` de la 007 (mensaje sin datos, `CONSTRAINT` con su nombre).

### Pagos de una clase (criterio 3)

```sql
ALTER TABLE pagos ALTER COLUMN matricula_id DROP NOT NULL,
  ADD COLUMN clase_particular_id uuid,
  ADD CONSTRAINT pagos_academia_id_clase_particular_id_alumno_id_fkey FOREIGN KEY (academia_id, clase_particular_id, alumno_id)
    REFERENCES clases_particulares (academia_id, id, alumno_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT pagos_de_matricula_o_clase_particular CHECK (num_nonnulls(matricula_id, clase_particular_id) = 1),
  ADD CONSTRAINT pagos_clase_particular_concepto CHECK (clase_particular_id IS NULL OR concepto = 'CLASE_PARTICULAR');
CREATE UNIQUE INDEX pagos_un_abierto_por_clase_particular ON pagos (academia_id, clase_particular_id)
  WHERE estado IN ('PENDIENTE_VERIFICACION', 'CONFIRMADO') AND clase_particular_id IS NOT NULL;
-- Lectura y bloqueo de los pagos de una clase (último pago, bloquearFilasDeLaClase, cobro); no único.
CREATE INDEX pagos_academia_id_clase_particular_id_idx ON pagos (academia_id, clase_particular_id)
  WHERE clase_particular_id IS NOT NULL;
```

- `pagos_un_abierto_por_matricula` no cambia: con `matricula_id` nula, el índice no compara esas filas.
- `pagos_clase_particular_cobrable` (`BEFORE INSERT ON pagos`, por fila): si `NEW.clase_particular_id` no es nula, `SELECT
  estado, precio … FOR SHARE` de la clase bajo la RLS de la transacción; si no la ve, deja pasar (responde la llave,
  23503); si no está `AUTORIZADA` o `NEW.monto <> precio`, 23514. La API ya tiene la clase con `FOR UPDATE`, así que el
  `FOR SHARE` no espera.
- `clases_particulares_pago_coherente`: dos triggers de restricción diferidos con el mismo nombre, uno en
  `clases_particulares` (`AFTER INSERT OR UPDATE`) y otro en `pagos` (`AFTER INSERT OR UPDATE`, solo filas con
  `clase_particular_id`), que llaman a una función que revisa la clase con el estado actual de la fila (no el del evento)
  y cierra por defecto, como `pagos_confirmado_con_movimiento`. Desde `20261204120000_triggers_clase_particular_sin_contexto`,
  si al confirmar no ve la clase, rechaza (DT-59).

### Gestión (criterios 7 a 16)

Todas las escrituras: `conAcademia` → `bloquearActorVigente` (con `objetivoId` el entrenador cuando se asigna o se
vuelve a comprobar) → alumno → clase → pagos → «ahora» (`RELOJ`, después de bloquear) → decisiones → escritura →
auditoría. `editar` y `autorizar` leen antes, con RLS y sin bloqueo, el entrenador de la clase, para bloquearlo junto con
el actor en una sola sentencia ordenada (DT-44). El choque se consulta después de bloquear la fila del entrenador: dos transacciones que asignan el mismo
entrenador se ordenan ahí, y la 004 también bloquea esa fila al crear o editar una clase grupal con entrenador (DT-10).

- **Alta:** la clave se busca primero (`clave_idempotencia`): si existe y el pedido es el mismo (alumno, entrenador,
  fecha, hora, duración, precio y `autorizar`), 200 con la clase como está; si no, `CLAVE_YA_USADA`. Si dos altas con
  la misma clave chocan, el 409 o el 200 sale después del `ROLLBACK` releyendo la clave (como el cobro de la 007a).
- **Editar y autorizar:** el entrenador de la clase (en `editar`, el del cuerpo si viene) se lee sin bloqueo, se
  bloquea con el actor, y después se bloquea la clase y se comprueba que su entrenador sea el mismo; si cambió (un
  `PATCH` a la vez), se repite con el nuevo (DT-44).
- **Reprogramar:** `objetivoId` es el entrenador nuevo; el anterior no se bloquea (no se escribe su fila ni se decide
  con ella).

### Cobro, comprobante y verificación (criterios 17 a 26)

- **Efectivo:** como `cobros.service.ts` de la 007a: fuera de la transacción no hay hash (no se crea cuenta); en la
  transacción, `bloquearActorVigente` → `bloquearFilasDeLaClase` (DT-25) → «ahora» → la clave (`SELECT … FROM pagos WHERE
  clave_idempotencia`; si es de esta clase y el mismo monto, 200 con lo guardado; si es de otro pago, `CLAVE_YA_USADA`)
  → el estado → `MONTO_CAMBIO` → `confirmarPagoEnTransaccion` con `{ claseParticularId, matriculaId: null, solicitudId:
  null, concepto: 'CLASE_PARTICULAR', metodo: 'EFECTIVO', monto: precio, claveHash: null, nuevo: { claveIdempotencia } }`.
  Un choque con `pagos_un_abierto_por_clase_particular` o con la clave se decide después del `ROLLBACK` por el nombre de
  la restricción (`CLASE_PARTICULAR_YA_PAGADA` o `CLAVE_YA_USADA`).
- **Comprobante:** el mismo esqueleto que `renovacion-comprobante.service.ts`: comprobaciones antes de leer el cuerpo,
  lectura corta (actor, clase, clave), imagen recodificada y guardada, transacción de escritura y borrado o relectura
  después. El pago se inserta `PENDIENTE_VERIFICACION` con `clase_particular_id`; `NUMERO_OPERACION_YA_USADO` sale del
  nombre `pagos_numero_operacion_abierto_key`.
- **Aprobación y rechazo:** `leerDatosDelPago` devuelve `claseParticularId` y `matriculaId` (uno de los dos). Con la
  clase, `bloquearFilasDelPago` toma alumno → clase → pagos (el mismo orden que el cobro) y `aprobar` llama a
  `confirmarPagoEnTransaccion` con la clase; `rechazar` no llama a `bloquearClasesParaCupo` ni toca matrículas. `avisoDe`
  devuelve `null` para la clase (DR-8).
- **Bandeja:** `FROM pagos p LEFT JOIN matriculas m … LEFT JOIN clases_particulares cp … JOIN alumnos a …`, con el
  entrenador de `cp` (`LEFT JOIN usuarios`). Para la clase, `mes` = `to_char(cp.fecha, 'YYYY-MM')`, `mesTerminado` =
  `false` y la clave `claseParticular`; para la matrícula, lo de hoy, sin la clave.

### Asistencia de la sesión [016b] (criterios 29 a 34)

```sql
ALTER TABLE asistencias ALTER COLUMN matricula_id DROP NOT NULL, ALTER COLUMN clase_id DROP NOT NULL,
  ADD COLUMN clase_particular_id uuid,
  ADD CONSTRAINT asistencias_academia_id_clase_particular_id_alumno_id_fkey FOREIGN KEY (academia_id, clase_particular_id, alumno_id)
    REFERENCES clases_particulares (academia_id, id, alumno_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT asistencias_particular_coherente CHECK (
    (clase_particular_id IS NULL AND matricula_id IS NOT NULL AND clase_id IS NOT NULL)
    OR (clase_particular_id IS NOT NULL AND tipo = 'PARTICULAR' AND matricula_id IS NULL AND clase_id IS NULL));
CREATE UNIQUE INDEX asistencias_una_por_clase_particular_key ON asistencias (academia_id, clase_particular_id)
  WHERE clase_particular_id IS NOT NULL;
```

El registro: `bloquearActorVigente` → `bloquearFilasDeLaClase` (alumno `FOR UPDATE` → clase `FOR UPDATE` → sus pagos;
`null` es 404) → la clave (normalizada a minúsculas, DT-49) → el estado (`decidirPorEstado`) → «ahora» y la tolerancia,
leídos después de bloquear → la ventana (`decidirSesion`, DT-50) → `INSERT` de la asistencia → `UPDATE` de la clase a
`REALIZADA` → auditoría (DT-51). Un choque con `asistencias_una_por_clase_particular_key` o con la clave se vuelve a
decidir en un segundo intento (DT-48). El trigger diferido `clases_particulares_asistencia_coherente` (en
`clases_particulares` y en `asistencias`) revisa al confirmar que la clase `REALIZADA` tiene exactamente una asistencia
con su `clase_particular_id` y que las demás no tienen ninguna (DT-54); si no ve la clase, rechaza (DT-59). Las lecturas
de la 009, la 011 y la 012 unen `asistencias` con `clases` (`JOIN`), así que no ven estas filas; la tarea de faltas ya
excluye `PARTICULAR`.

### Panel del entrenador [016b] (criterio 36)

Una lectura sin bloqueos, en `REPEATABLE READ` (DT-53): las clases particulares con `entrenador_id` igual al usuario de
la sesión, `estado IN ('AUTORIZADA', 'PAGADA', 'REALIZADA')` y `fecha ≥ hoy` (Lima, leído una vez antes de la
transacción), por fecha, hora e id, con el alumno y su ficha médica solo para calcular `avisoMedico` con
`leerAlumnosConAvisoMedico` (el texto no sale de la API).

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. El estado se guarda en la fila y un trigger limita las transiciones | Calcularlo al leer, como el estado de la solicitud | Hay cinco estados de HU-23 con quién y cuándo; la base debe impedir pagar una no autorizada (RN-13) |
| DT-2. `pagos.matricula_id` nula y `clase_particular_id`, con exactamente una de las dos | Una tabla `pagos_clases_particulares` aparte | La caja solo acepta ingresos con `pago_id` de `pagos` (007a); la sección 9.1 ya pone las dos columnas en `PAGO` |
| DT-3. `CHECK` del concepto solo en un sentido (con clase, concepto `CLASE_PARTICULAR`) | En los dos sentidos | Una prueba protegida de la 007 inserta un pago de matrícula con concepto `CLASE_PARTICULAR` como control; la API nunca lo escribe |
| DT-4. El total es el precio guardado; no pasa por `totalACobrar` | Reutilizar `totalACobrar` con una matrícula falsa | No hay proporcional, ajuste ni descuento; el trigger de la base compara monto y precio |
| DT-5. `confirmarPagoEnTransaccion` admite la clase y salta cuenta, matrícula y solicitud | Una función de confirmación aparte | Una sola puerta para confirmar pagos (regla de la 007): caja, ticket y auditoría en el mismo orden |
| DT-6. Sin cuenta ni carnet al pagar una particular (pendiente de DR-2) | Crear la cuenta como en el primer pago de una mensualidad | El carnet sin mensualidad saldría vencido; si Bryan elige la alternativa, el criterio 23 cambia |
| DT-7. Comprobante en recepción con `X-Pago-Datos` y `datosComprobanteSchema` | Una cabecera nueva | El mismo contrato del comprobante público; la clase sale de la dirección |
| DT-8. La bandeja suma `claseParticular` solo en esos pagos, con `mesTerminado: false` | Hacer `mes` nulo | `mes` y `mesTerminado` son obligatorios en una prueba protegida de la 007b |
| DT-9. En el ticket, `plan` y `mes` opcionales y `claseParticular` opcional, con `superRefine` por concepto | Un esquema de ticket aparte | La página del ticket es una; las pruebas protegidas de la 007a no exigen `plan` ni `mes` |
| DT-10. El choque del entrenador se serializa con su fila de `usuarios` (`objetivoId`) | `EXCLUDE USING gist` | Necesita la extensión `btree_gist` y no cubre las clases grupales |
| DT-11. Búsqueda de personas propia, con clientes | Reutilizar `POST /api/alumnos/buscar` | La de la 008 excluye a los `CLIENTE` (RN-05) y pide `VER_CARNET` |
| DT-12. Rutas bajo `/api/clases-particulares`, con `/por-cobrar` y `/por-registrar` | Una sola lista con un parámetro de vista | Cada lista tiene su permiso (2.1) y su filtro fijo (HU-24) |
| DT-13. Módulo `clases-particulares`; el módulo `pagos` lee `clases_particulares` con SQL, sin importar el módulo | Todo dentro de `pagos` | Evita el ciclo entre módulos; `pagos` solo necesita la fila para bloquear y confirmar |
| DT-14. La asistencia va en `asistencias` (tipo `PARTICULAR`, sin matrícula ni clase) | Guardar la sesión en columnas de `clases_particulares` | D-07 ya previó el tipo y la 009 excluye `PARTICULAR` en sus lecturas; el `CHECK` deja válidas las filas que usan las pruebas de la 009 |
| DT-15. Códigos de error del contrato, con `detalles.estado` cuando dependen del estado | Un solo `CLASE_PARTICULAR_ESTADO_NO_VALIDO` | La web muestra un mensaje distinto por caso |
| DT-16. Acciones de auditoría por operación, con entidad `clase_particular` | Una sola acción con el tipo en los datos | Igual que la 015 y la 007 |
| DT-17. Rangos: la lista por omisión de hoy − 31 a hoy + 92 días, como mucho 366; fecha de la clase hasta hoy + 366 | Sin tope | Acota las lecturas como el historial de la caja (006b) |
| DT-18. Orden: `matriculas` → `clases_particulares` → `pagos` | La clase después de los pagos | El cobro bloquea la clase antes que sus pagos, como la matrícula |
| DT-19. Ruta del entrenador bajo `/mi-horario` con `VER_FICHA_ALUMNO` y `exigirAlcanceDelEntrenador` | Un permiso nuevo en la matriz | No cambia la matriz ni sus pruebas protegidas; ya está en `PREFIJOS_SIN_HEAD` |
| DT-20. E2E con el cobro en efectivo (016a) y el registro posterior (016b) | E2E durante la clase | La E2E no controla el reloj de la API; el registro durante la clase lo cubren las pruebas de integración con `RELOJ` |
| DT-21. Cancelar con un pago en verificación responde `PAGO_EN_VERIFICACION`; si la aprobación llegó antes (la clase ya está `PAGADA`), `CLASE_PARTICULAR_NO_CANCELABLE`: el estado decide antes que el pago | Decidir primero por el pago pendiente | Una `PAGADA` no se cancela nunca (DR-7); cada 409 dice qué hacer: rechazar el comprobante o reprogramar |
| DT-22. Un cobro y un cierre de caja a la vez se ordenan en la fila de la caja: si llega primero el cierre, el cobro responde `SIN_CAJA_ABIERTA` sin dejar nada; si llega primero el cobro, el cierre responde 409 (contó otros movimientos) y la caja sigue abierta con el ingreso | Bloquear la caja al principio del cobro | La caja va al final del orden de bloqueos (006) y el cierre ya compara los movimientos que vio |
| DT-23. Auditoría del pago: `PAGO_REGISTRADO` con `{ claseParticularId, metodo, monto, concepto, numeroTicket }` en lugar de `matriculaId`; `PAGO_APROBADO` sin cambios: el estado antes y después y el `numeroTicket` | `matriculaId: null` junto a la clase | La entrada dice de qué es el pago sin una clave vacía; sin DNI (RNF-06) |
| DT-24. El alta responde 201 la primera vez y 200 con la misma clase en el reintento con la misma clave y el mismo pedido | 201 en los dos | Igual que el cobro de la 007a: la web distingue lo creado de lo repetido |
| DT-25. `bloquearFilasDeLaClase` en `pagos/bloqueos.ts` (alumnos → clase → pagos); si la persona de la clase cambió entre leerla y bloquearla (`ClaseParticularCambioDePersona`), quien llama repite la transacción, hasta 3 intentos | `bloquearClaseParticular` en `clases-particulares/bloqueos.ts` | La verificación del módulo `pagos` también la necesita y no puede importar el módulo de la clase (DT-13); una sola función para cobro, comprobante, gestión y verificación |
| DT-26. Al editar con una persona nueva, la actual y la nueva se bloquean en una sola sentencia ordenada por id | Bloquear una y después la otra | Dos ediciones que intercambian personas no se esperan en orden inverso (`40P01`) |
| DT-27. «Mismo pedido» del alta: la misma persona, entrenador, fecha, hora, duración y precio (como número) y el mismo `autorizar`; una clase cuenta como autorizada en el alta si `autorizada_en` es igual a su `creado_en` | Comparar `autorizar` con el estado actual | Una clase creada y autorizada después no convierte en otro pedido el reintento del alta sin `autorizar`, y uno con `autorizar` distinto no se confunde con él |
| DT-28. El choque cuenta toda clase particular no `CANCELADA` del entrenador (también las `CREADA`) y las clases grupales activas | Contar solo las autorizadas o pagadas | La definición de DR-5; dos `CREADA` que se cruzan no se pueden autorizar las dos |
| DT-29. En la parte del servidor, un cambio mínimo en `PaginaTicket` para que compile con `plan` y `mes` opcionales; la línea de la clase llega con la web (DT-36) | Dejar la web sin compilar hasta su parte | Cada commit pasa la verificación de tipos |
| DT-30. La consulta de la lista es estricta (un parámetro que la API no define, 400) y el rango llega hasta 366 días; `desde ≤ hasta` y el tope los decide el servicio, con el 400 en `hasta` | Ignorar parámetros desconocidos | Igual que las demás consultas del sistema; un error de escritura en el parámetro no da una lista equivocada |
| DT-31. La semilla usa a la alumna de ejemplo Valeria (la `AUTORIZADA`) y al cliente de ejemplo Rodrigo (la `CREADA`) | Personas nuevas solo para la semilla | Ya existen en `delfines`, con su ficha; datos inventados |
| DT-32. En la edición, «sin cambios» se decide antes de validar persona, entrenador, horario y choque (después del estado) | Validar el resultado completo aunque no cambie nada | Un `PATCH` sin cambios de una clase cuya hora ya pasó responde 200 sin escribir, no `HORARIO_NO_PERMITIDO` |
| DT-33. En el comprobante, la lectura corta antes de procesar la imagen solo decide el actor (401), la clase (404) y la clave (200 o `CLAVE_YA_USADA`); el estado, el monto, la fecha y el número se deciden en la transacción de escritura, con las filas bloqueadas | Decidir todo en la lectura corta | Se decide una sola vez, con los datos bloqueados; un rechazo en la escritura borra el archivo (criterio 21) |
| DT-34. `clases_particulares_estado_coherente`: una `CANCELADA` conserva la autorización que tenía (`autorizada_por` y `autorizada_en`, las dos o ninguna) | Borrar la autorización al cancelar | El trigger no deja cambiar la autorización una vez escrita (criterio 2), y queda quién autorizó lo que se canceló |
| DT-35. La función `clases_particulares_pago_coherente` guarda el resultado del `CASE` en `v_concuerda` antes del `IF` | `IF CASE … END THEN` | En PL/pgSQL la condición del `IF` termina en el primer `THEN`, y el `CASE` tiene los suyos |
| DT-36. El concepto del ticket es literal el del criterio 27: «Clase particular · 15/12/2026, 10:00 a 11:00 · Entrenador …» | El formato del ticket de la mensualidad con plan y mes | No hay plan ni mes; el criterio fija el texto |
| DT-37. Los botones de cada fila tienen un nombre accesible con la fecha y la hora de la clase | «Cobrar» o «Autorizar» a secas | Con varias filas, el lector de pantalla y las pruebas distinguen cada clase |
| DT-38. Las pestañas dependen de `AUTORIZAR_CLASES_PARTICULARES`: con él (el administrador), «Todas», «Nueva clase» y «Por cobrar»; sin él (la secretaria), solo «Por cobrar», sin barra de pestañas (en la 016b la amplía DT-56) | Decidir por el rol | La matriz de permisos manda (2.1), como el resto de la web |
| DT-39. «Todas» se abre sin filtro: la API aplica el rango por omisión y la web muestra `desde` y `hasta` de la respuesta | Calcular el rango en la web | La web no calcula fechas (criterio 38); el reloj del navegador no manda |
| DT-40. Aprobar o rechazar en la bandeja invalida las listas de clases particulares | Esperar a que se refresquen solas | La clase pasa a `PAGADA` o vuelve a «Por cobrar» con el motivo; la pantalla lo muestra al instante |
| DT-41. El cobro con comprobante no consulta la caja | Pedir la caja abierta antes de mostrarlo | El comprobante no toca la caja (D-04); la caja se exige al aprobar |
| DT-42. La E2E espera unos 60 s al final para no agotar el límite de 10 ingresos por minuto que comparten las E2E | Hacer configurable el límite de la API de las E2E | Cambio mínimo para esta entrega; hacerlo configurable (o alargar el tiempo de `panel-alumno` y `panel-entrenador`) y quitar la espera queda como deuda |
| DT-43. En la lista del administrador, si solo viene un extremo del rango, el otro se calcula desde él: sin `hasta`, `desde` + 123 días; sin `desde`, `hasta` − 123 días (el ancho del rango por omisión, hoy − 31 a hoy + 92). El tope de 366 días es la diferencia en días entre `hasta` y `desde`: `2026-01-01` a `2027-01-02` se acepta | Completar el extremo que falta desde hoy | Desde hoy, un `desde` lejano daría un rango invertido o de más de 366 días; comparar fechas como texto falla con años de cinco cifras (F-1 de la ronda 1) |
| DT-44. En `editar` y `autorizar`, la lectura del entrenador de la clase va antes de `bloquearActorVigente`, con RLS y sin bloqueo; el 401 sigue saliendo antes que cualquier 404 o 409 | Bloquear la clase primero y el entrenador después | El entrenador se bloquea junto con el actor en una sola sentencia ordenada (DT-10, AT-1 de 004), sin romper el orden `usuarios` → `alumnos` → `clases_particulares` |
| DT-45. Los parámetros de consulta se leen con el ayudante común `comun/http/parametro-crudo.ts`, extraído de mensualidades: un parámetro repetido o con corchetes responde 400 en su campo | Una lectura propia en el controlador | Una sola regla para todas las consultas del sistema |
| DT-46. El marcado de la 009 (QR o manual) con la clave de una asistencia particular responde 409 `CLAVE_YA_USADA` | Tratarlo como el reintento del mismo marcado | La fila particular no tiene clase ni matrícula: no es el mismo registro, y la clave es única en toda la academia |
| DT-47. La fila de asistencia que leen las rutas de la 009 tiene `matricula_id` y `clase_id` nulas en el tipo; sus lecturas siguen excluyendo `PARTICULAR` o uniendo con `clases` | Un tipo aparte para las filas particulares | El tipo dice lo que la columna admite desde el criterio 29, sin cambiar lo que la 009 lee |
| DT-48. El registro repite la transacción si choca con `asistencias_una_por_clase_particular_key` o con la clave: como mucho dos intentos (el segundo decide 200, `ASISTENCIA_YA_REGISTRADA` o `CLAVE_YA_USADA` con lo que el otro confirmó); si la persona de la clase cambió, hasta tres (DT-25). Si el último intento choca, el 409 sale del nombre de la restricción | Responder el 409 directo por el nombre de la restricción | La misma clave a la vez debe responder 200 con el mismo cuerpo (criterio 33), no un 409 |
| DT-49. La clave de idempotencia se normaliza a minúsculas antes de compararla y guardarla | Usarla como llega | Un UUID en mayúsculas es la misma clave; la comparación en el código coincide con la de la columna `uuid` |
| DT-50. «Ahora» y la tolerancia se leen después de bloquear; la ventana la decide `decidirSesion` (puro, `dominio/sesion.ts`). Durante la clase, `horaLlegada` o `motivo` responden 400 `SOLICITUD_INVALIDA` en ese campo; en el registro posterior, la falta de motivo decide antes (`MOTIVO_OBLIGATORIO`) y la falta de hora responde `HORA_FUERA_DE_LA_CLASE` | Ignorar la hora y el motivo durante la clase; un código propio para la hora que falta | Lo que se manda de más no se guarda en silencio; una hora que falta tampoco está dentro de la clase; las pruebas de la ventana fijan esas lecturas |
| DT-51. La auditoría `ASISTENCIA_PARTICULAR_REGISTRADA` lleva en `datosDespues` `asistenciaId`, `fecha`, `horaLlegada`, `estadoLlegada` y `registroPosterior`, y el motivo del registro posterior en la columna `motivo` de la auditoría | El motivo dentro de `datosDespues` | Como la reprogramación y la cancelación de la 016a; `datosDespues` tiene las mismas claves en los dos modos |
| DT-52. «Por registrar» es una lectura sin bloqueos ni auditoría: las `PAGADA` con `fecha` ≤ hoy en Lima, por fecha, hora e id, tope 200 con `hayMas` (`TOPE_DE_CLASES_POR_REGISTRAR`); no mira la ventana | Listar solo las que ya empezaron | La ventana la decide el registro, con el reloj de la API después de bloquear; la lista no la repite |
| DT-53. `GET /api/mi-horario/clases-particulares` lee en `REPEATABLE READ`, con `hoy` tomado una vez antes de abrir la transacción y comparado por fecha | `READ COMMITTED` y `hoy` dentro de la consulta | Las clases y sus avisos médicos salen de la misma foto; la fecha de `hoy` y la de la edad son la misma |
| DT-54. El trigger `clases_particulares_asistencia_coherente` exige que una `REALIZADA` tenga exactamente una asistencia con su `clase_particular_id` y que las demás no tengan ninguna; las filas `PARTICULAR` de la 009, sin `clase_particular_id` (DT-14), no cuentan | Contar toda fila `PARTICULAR` del alumno ese día | Esas filas no son de ninguna clase particular; contarlas rompería las pruebas de la 009 |
| DT-55. El diálogo de «Registrar asistencia» elige el modo (un clic o la hora y el motivo) con el reloj del navegador en Lima (`ventana.ts`), solo para mostrar; si la API responde `MOTIVO_OBLIGATORIO`, pide la hora y el motivo; si responde 400 por campos de más, vuelve al clic único. La clave se fija al abrir el diálogo | Preguntar siempre la hora y el motivo | El caso común (durante la clase) es un clic; la API decide y el diálogo se corrige con su respuesta; la clave fija evita duplicados en un reintento |
| DT-56. Cada pestaña depende de su permiso: «Todas» y «Nueva clase», `AUTORIZAR_CLASES_PARTICULARES`; «Por cobrar», `COBRAR_CLASE_PARTICULAR`; «Por registrar», `REGISTRAR_ASISTENCIA`. Con una sola, sin barra (amplía DT-38; A5 ajusta la E2E de la 016a) | Mantener DT-38 (la secretaria con «Por cobrar» sola) | La sección 2.1 da `REGISTRAR_ASISTENCIA` al administrador y a la secretaria |
| DT-57. «Por registrar» muestra también las de hoy que todavía no empiezan, con la nota «Todavía no empieza: empieza a las HH:MM» | Ocultarlas en la web | La web no decide la ventana; la API las lista (DT-52) y el registro responde `CLASE_NO_INICIADA` |
| DT-58. «Mis clases particulares» es una consulta aparte, debajo de «Hoy» y «Semana» de `/panel/mi-horario`, sin enlace a la ficha y con las etiquetas de estado de la 016a | Mezclarlas con las clases grupales de «Hoy» y «Semana» | Tiene su propia ruta (criterio 36); la ficha de esa persona responde 404 («sus alumnos» no cambia, DR-10) |
| DT-59. Los triggers diferidos que leen bajo RLS rechazan (23514, mismo mensaje y restricción) si al confirmar no ven la fila del evento: `clases_particulares_pago_coherente` y `clases_particulares_asistencia_coherente`, en la migración `20261204120000_triggers_clase_particular_sin_contexto`; es la regla para los triggers diferidos que vengan | Dejar pasar si no ven la fila (la llave ya responde); `SECURITY DEFINER` sin RLS | Corren con el `app.academia_id` del `COMMIT`, que la app puede cambiar antes (F-1 de la ronda 1 de la 016b); la clase existe siempre (llave compuesta, sin `DELETE`), así que no verla solo es un contexto cambiado; `SECURITY DEFINER` saltaría la RLS |

## Migraciones

- **016a:** `20261201120000_clases_particulares` (tipo, tabla, `CHECK`, índices, RLS, privilegios, trigger de transiciones, y
  en `pagos`: columna, llave, `CHECK`, los dos índices parciales y los dos triggers). Reversible a mano: quitar los triggers, los `CHECK`, los
  índices y la columna de `pagos`, volver `matricula_id` a `NOT NULL` (solo si no hay pagos de clases), y quitar la tabla
  y el tipo.
- **016b:** `20261203120000_asistencia_particular` (columnas nulas, columna, llave, `CHECK`, único y trigger diferido) y,
  después de la ronda 1, `20261204120000_triggers_clase_particular_sin_contexto` (vuelve a crear las funciones de los
  dos triggers diferidos de la clase, DT-59; sin cambios de tablas; reversible a mano volviendo a crearlas como en las
  dos migraciones anteriores).
- Todas van después de `20261130180000_descuentos`. Sin migración de datos.

## Riesgos

- **Pruebas protegidas que fijan lo que cambia** (A1 a A3): el test-writer revisa antes las listas exactas y las claves
  de los esquemas; si encuentra otra, se pide aprobación (spec, «Impacto»).
- **Lecturas de `pagos` que asumen matrícula:** las que hacen `JOIN matriculas` dejan fuera los pagos de clases (es lo
  que se quiere); el revisor busca `FROM pagos` y `JOIN pagos` nuevos o con `LEFT JOIN` que pudieran contarlos.
- **Supuesto «un `CLIENTE` no tiene pagos confirmados»:** con DR-2, un cliente puede tenerlos. El adversarial lo busca
  en la 005 (reenvío con el mismo DNI), la 007 (creación de personal) y la 010 (estados).
- **Triggers diferidos nuevos:** se prueban como dueño y como app, con `SET CONSTRAINTS … IMMEDIATE` y sin él, como los de
  la 007a, y como app cambiando `app.academia_id` antes del `COMMIT` (DT-59).
- **Lista del entrenador sin tope [016b]:** `GET /api/mi-horario/clases-particulares` no limita las filas (observación
  baja de la ronda 1 de la 016b; deuda en el backlog).
- **`asistencias` con columnas nulas [016b]:** una lectura nueva de asistencias que no una con `clases` debe filtrar
  `clase_particular_id IS NULL` si no quiere las particulares.
