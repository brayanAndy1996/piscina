# 016 · Plan técnico

Dos entregas de ruta crítica (propuesta, DR-12), sobre la 015 en `main`:

- **016a · generar, autorizar y cobrar:** una migración (tabla `clases_particulares` y los cambios de `pagos`), un módulo
  nuevo (`clases-particulares`), diez rutas nuevas, cambios en el módulo `pagos` (confirmación, bloqueos, bandeja,
  aprobación, rechazo y ticket), las pantallas del administrador y de recepción, y los cambios A1 y A2 a pruebas
  protegidas.
- **016b · sesión realizada y panel del entrenador:** una migración (`asistencias`), tres rutas, dos pantallas y el
  cambio A3.

**Estado:** borrador (30/11/2026). Las DT las acepta el orquestador; las DR y A1 a A3, Bryan.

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
  - `bloqueos.ts` (sin Nest): `bloquearClaseParticular(tx, id)` → alumno (`FOR UPDATE`) → clase (`FOR UPDATE`) → pagos
    de la clase (`FOR UPDATE`, el abierto primero y después los rechazados del más reciente al más antiguo, como
    `FilasDelCobro`);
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
    `claseParticularId`); `bloquearFilasDelPago` con la rama de la clase (alumno → clase → pagos de la clase), sin el
    bloqueo consultivo del DNI (no hay cuenta que crear).
  - `verificacion.service.ts`: la bandeja con `LEFT JOIN matriculas` y `LEFT JOIN clases_particulares` (DT-8); aprobar
    y rechazar con la rama de la clase (el rechazo no libera cupo ni bloquea clases grupales); sin avisos para la clase.
  - `ticket.service.ts`: la rama de la clase (DT-9).
  - El comprobante reutiliza lo de `comprobante.service.ts` y `renovacion-comprobante.service.ts` (lectura de la
    cabecera, `recodificarImagen`, `AlmacenArchivos`, relectura incierta); si hay que exportar algo de `pagos/index.ts`,
    se exporta sin cambiar su comportamiento.
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/clases-particulares'` en `PREFIJOS_SIN_HEAD`.
- `packages/contratos/src/clases-particulares.ts` (nuevo) y `pagos.ts` (criterio 37).
- `frontend/src/modulos/clases-particulares/` (nuevo: `PaginaClasesParticulares.tsx` con pestañas, `DialogoClaseParticular.tsx`
  (alta y edición), `DialogoReprogramar.tsx`, `DialogoCancelar.tsx`, `DialogoCobroParticular.tsx`, `api.ts`, `hooks.ts`);
  `frontend/src/modulos/pagos/` (bandeja y ticket); `frontend/src/modulos/panel/PaginaPanel.tsx` y
  `frontend/src/rutas/Rutas.tsx` (`/panel/clases-particulares`).
- `backend/prisma/seed.ts` (criterio 41), `e2e/pruebas/clases-particulares.spec.ts` y
  `e2e/utilidades/sembrar-clases-particulares.ts` (criterio 42).
- Pruebas protegidas que cambian: A1 (`privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `sembradores.ts`,
  `migraciones.test.mjs`) y A2 (`backend/test/integracion/pagos/tablas.test.ts`).

### 016b

- `backend/prisma/schema.prisma` (en `Asistencia`, `matriculaId` y `claseId` opcionales y `claseParticularId`) y
  `backend/prisma/migrations/<marca>_asistencia_particular/migration.sql` (criterio 29).
- `backend/src/modulos/clases-particulares/`: `asistencia.service.ts` (criterios 30 a 34) y la lista «por registrar»
  (criterio 35). Reutiliza `ventanaDeLaClase`, `dentroDeLaVentana`, `instanteEnLima` y `estadoDeLlegada` de
  `asistencia/dominio/` y `leerConfiguracion` (tolerancia) de `configuracion/lectura`.
- `backend/src/modulos/panel-entrenador/`: `mis-clases-particulares.controller.ts` (o una ruta más en
  `mi-horario.controller.ts`) con `exigirAlcanceDelEntrenador`, y su lectura (criterio 36). Usa `tieneAvisoMedico` y la
  edad como la 012.
- `packages/contratos/src/clases-particulares.ts` (`registrarAsistenciaParticularSchema`) y `panel-entrenador.ts`
  (`misClasesParticularesSchema`).
- `frontend/src/modulos/clases-particulares/` (pestaña «Por registrar» y `DialogoAsistenciaParticular.tsx`) y
  `frontend/src/modulos/panel-entrenador/PaginaMiHorario.tsx` (sección «Mis clases particulares»).
- Prueba protegida que cambia: A3 (`backend/test/integracion/asistencia/tabla-modelo.test.ts`).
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

`hora_inicio + interval` da la vuelta a medianoche en `time`; por eso el `CHECK` pide también `hora_inicio < 20:00` y la
duración acotada (con 08:00 a 19:30 y 120 minutos como máximo, no hay vuelta). El trigger `clases_particulares_transiciones`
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
```

- `pagos_un_abierto_por_matricula` no cambia: con `matricula_id` nula, el índice no compara esas filas.
- `pagos_clase_particular_cobrable` (`BEFORE INSERT ON pagos`, por fila): si `NEW.clase_particular_id` no es nula, `SELECT
  estado, precio … FOR SHARE` de la clase bajo la RLS de la transacción; si no la ve, deja pasar (responde la llave,
  23503); si no está `AUTORIZADA` o `NEW.monto <> precio`, 23514. La API ya tiene la clase con `FOR UPDATE`, así que el
  `FOR SHARE` no espera.
- `clases_particulares_pago_coherente`: dos triggers de restricción diferidos con el mismo nombre, uno en
  `clases_particulares` (`AFTER INSERT OR UPDATE`) y otro en `pagos` (`AFTER INSERT OR UPDATE`, solo filas con
  `clase_particular_id`), que llaman a una función que revisa la clase con el estado actual de la fila (no el del evento)
  y cierra por defecto, como `pagos_confirmado_con_movimiento`.

### Gestión (criterios 7 a 16)

Todas las escrituras: `conAcademia` → `bloquearActorVigente` (con `objetivoId` el entrenador cuando se asigna o se
vuelve a comprobar) → alumno → clase → pagos → «ahora» (`RELOJ`, después de bloquear) → decisiones → escritura →
auditoría. El choque se consulta después de bloquear la fila del entrenador: dos transacciones que asignan el mismo
entrenador se ordenan ahí, y la 004 también bloquea esa fila al crear o editar una clase grupal con entrenador (DT-10).

- **Alta:** la clave se busca primero (`clave_idempotencia`): si existe y el pedido es el mismo (alumno, entrenador,
  fecha, hora, duración, precio y `autorizar`), 200 con la clase como está; si no, `CLAVE_YA_USADA`. Si dos altas con
  la misma clave chocan, el 409 o el 200 sale después del `ROLLBACK` releyendo la clave (como el cobro de la 007a).
- **Autorizar:** el entrenador de la clase se lee sin bloqueo, se bloquea con el actor, y después se bloquea la clase y
  se comprueba que su entrenador sea el mismo; si cambió (un `PATCH` a la vez), se repite una vez con el nuevo.
- **Reprogramar:** `objetivoId` es el entrenador nuevo; el anterior no se bloquea (no se escribe su fila ni se decide
  con ella).

### Cobro, comprobante y verificación (criterios 17 a 26)

- **Efectivo:** como `cobros.service.ts` de la 007a: fuera de la transacción no hay hash (no se crea cuenta); en la
  transacción, `bloquearActorVigente` → `bloquearClaseParticular` → «ahora» → la clave (`SELECT … FROM pagos WHERE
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

El registro: `bloquearActorVigente` → alumno (`FOR UPDATE`) → clase (`FOR UPDATE`) → «ahora» → decisiones → `INSERT`
de la asistencia (con la clave) → `UPDATE` de la clase a `REALIZADA` → auditoría. El trigger diferido
`clases_particulares_asistencia_coherente` (en `clases_particulares` y en `asistencias`) revisa al confirmar que la
clase `REALIZADA` tiene su asistencia y viceversa. Las lecturas de la 009, la 011 y la 012 unen `asistencias` con
`clases` (`JOIN`), así que no ven estas filas; la tarea de faltas ya excluye `PARTICULAR`.

### Panel del entrenador [016b] (criterio 36)

Una lectura sin bloqueos: las clases particulares con `entrenador_id` igual al usuario de la sesión, `estado IN
('AUTORIZADA', 'PAGADA', 'REALIZADA')` y `fecha ≥ hoy` (Lima), con el alumno y su ficha médica solo para calcular
`avisoMedico` con `tieneAvisoMedico` (el texto no sale de la API).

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

## Migraciones

- **016a:** `<marca>_clases_particulares` (tipo, tabla, `CHECK`, índices, RLS, privilegios, trigger de transiciones, y
  en `pagos`: columna, llave, `CHECK`, índice y los dos triggers). Reversible a mano: quitar los triggers, los `CHECK`, el
  índice y la columna de `pagos`, volver `matricula_id` a `NOT NULL` (solo si no hay pagos de clases), y quitar la tabla
  y el tipo.
- **016b:** `<marca>_asistencia_particular` (columnas nulas, columna, llave, `CHECK`, único y trigger diferido).
- Las dos usan `<marca>` con la fecha y la hora de la entrega, después de `20261130180000_descuentos`. Sin migración de
  datos.

## Riesgos

- **Pruebas protegidas que fijan lo que cambia** (A1 a A3): el test-writer revisa antes las listas exactas y las claves
  de los esquemas; si encuentra otra, se pide aprobación (spec, «Impacto»).
- **Lecturas de `pagos` que asumen matrícula:** las que hacen `JOIN matriculas` dejan fuera los pagos de clases (es lo
  que se quiere); el revisor busca `FROM pagos` y `JOIN pagos` nuevos o con `LEFT JOIN` que pudieran contarlos.
- **Supuesto «un `CLIENTE` no tiene pagos confirmados»:** con DR-2, un cliente puede tenerlos. El adversarial lo busca
  en la 005 (reenvío con el mismo DNI), la 007 (creación de personal) y la 010 (estados).
- **Triggers diferidos nuevos:** se prueban como dueño y como app, con `SET CONSTRAINTS … IMMEDIATE` y sin él, como los de
  la 007a.
- **`asistencias` con columnas nulas [016b]:** una lectura nueva de asistencias que no una con `clases` debe filtrar
  `clase_particular_id IS NULL` si no quiere las particulares.
