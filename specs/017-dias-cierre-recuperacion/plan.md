# 017 · Plan técnico

Dos entregas de ruta crítica (propuesta, DR-13), sobre la 016 en `main`:

- **017a · cierres:** una migración (`cierres` y los triggers de defensa en `asistencias` e `inasistencias`), un módulo
  nuevo (`cierres`), cuatro rutas, cambios en el marcado, el registro posterior y la tarea de faltas (009), en las
  escrituras de particulares (016), la pantalla del administrador y los cambios A1 y A2 a pruebas protegidas.
- **017b · recuperaciones:** una migración (`recuperaciones_cierre` y nuevas versiones de las funciones de defensa), una
  ruta de escritura, dos rutas de lectura de los paneles, la sesión de recuperación en el marcado, el posterior, la tarea
  y la consulta del mes, y las pantallas.

**Estado:** borrador (04/12/2026). Las DT las acepta el orquestador; las DR y A1 y A2, Bryan.

## Módulos afectados

### 017a

- `backend/prisma/schema.prisma` (modelo `Cierre`, enums `MotivoCierre` y `EstadoCierre`) y
  `backend/prisma/migrations/<marca>_cierres/migration.sql` (criterios 1 a 3).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: `cierres`.
- `backend/src/modulos/cierres/` (nuevo; DT-11):
  - `dominio/` (puro, con pruebas unitarias en `TZ=Asia/Tokyo`): `franja.ts` (`intervaloDelCierre(cierre)` con
    `instanteEnLima` de la 009, `inicioDelCierre`, `seCruzan` sobre `[inicio, fin)`), `afectacion.ts`
    (`ocurrenciaCerrada(fecha, horaInicio, horaFin, cierres)`, `claseAfectada(clase, cierre)`), `permitido.ts` (las
    decisiones `PASADO`, `DEMASIADO_LEJOS`, `CIERRE_SUPERPUESTO` y `CIERRE_YA_EMPEZO`);
  - `bloqueo.ts`: `bloquearCierresExclusivo(tx)` y `bloquearCierresCompartido(tx)` (DT-4), exportados en `index.ts`;
  - `lectura.ts`: `leerCierresVigentesDelDia(tx, fecha)` (lo usan el marcado, el posterior y las particulares), la lista,
    el detalle con los afectados (DT-3) y las particulares afectadas;
  - `cierres.service.ts` (registrar y anular, con su auditoría), `cierres.controller.ts` (`@Controller('cierres')`),
    `errores.ts`, `cierres.module.ts` (en `app.module.ts`) e `index.ts`.
- `backend/src/modulos/asistencia/`:
  - `marcado.service.ts`: `bloquearCierresCompartido` justo después de `bloquearActorVigente`; con «ahora», la lectura de
    los cierres del día; la decisión suma `claseCerrada`.
  - `dominio/validaciones.ts`: `decidirMarcado` y `decidirPosterior` reciben `claseCerrada: boolean` y devuelven
    `CLASE_CERRADA` en su lugar del orden (criterios 13 y 14). Siguen puras.
  - `faltas.service.ts`: `bloquearCierresCompartido` después del `pg_try_advisory_xact_lock`; `candidatos` suma
    `NOT EXISTS` de un cierre vigente que se cruza con la ocurrencia (criterio 15).
- `backend/src/modulos/clases-particulares/`: `gestion.service.ts` toma el compartido después de `bloquearActorVigente`
  en crear, editar, autorizar y reprogramar; `disponibilidad.ts` suma `buscarCierre` (`HORARIO_CERRADO`, criterio 17).
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/cierres'` en `PREFIJOS_SIN_HEAD`.
- `packages/contratos/src/cierres.ts` (nuevo) y `asistencia.ts` (`CLASE_CERRADA`, criterio 19).
- `frontend/src/modulos/cierres/` (nuevo: `PaginaCierres.tsx`, `FormularioCierre.tsx`, `DetalleCierre.tsx`,
  `DialogoAnularCierre.tsx`, `api.ts`, `hooks.ts`, `claves.ts`, `mensajes.ts`, `etiquetas.ts`);
  `frontend/src/modulos/asistencia/mensajes.ts` (`CLASE_CERRADA`); `PaginaPanel.tsx` y `Rutas.tsx`.
- `backend/prisma/seed.ts`, `e2e/pruebas/cierres.spec.ts` y `e2e/utilidades/sembrar-cierres.ts` (criterio 21).
- Pruebas protegidas que cambian: A1 y A2.

### 017b

- `schema.prisma` (modelo `RecuperacionCierre`) y `<marca>_recuperaciones_cierre/migration.sql` (criterios 23 y 24).
- `backend/src/modulos/cierres/`: `dominio/recuperacion.ts` (puro: `ventanaDeLaRecuperacion`, `fechaPermitida` con
  `PASADO`, `OTRO_MES` y `DIA_DE_LA_CLASE`), `recuperaciones.service.ts` (criterios 26 a 28), `lectura.ts` (las
  recuperaciones del día de un alumno, `alumnosConClaseEseDia`), la ruta `PUT` en el controlador.
- `backend/src/modulos/clases-particulares/disponibilidad.ts`: `buscarChoque` suma las recuperaciones vigentes del
  entrenador (`tipo: 'RECUPERACION'`); la asignación de recuperaciones usa la misma función (criterio 27).
- `backend/src/modulos/asistencia/`: `lectura.ts` (`leerSesionesDelDia`: la clase normal más las recuperaciones con
  derecho, DT-17), `marcado.service.ts` (inserta `RECUPERACION`, `recuperacion?` en la respuesta), `faltas.service.ts`
  (segundo `SELECT` de candidatos de recuperación unido con `UNION ALL` en el mismo `INSERT`), `consulta.service.ts`
  (`LEFT JOIN recuperaciones_cierre` para las horas y `recuperacion?`, criterio 34).
- `backend/src/modulos/panel-alumno/` (`GET /api/mi-panel/cierres`, criterio 36) y `backend/src/modulos/panel-entrenador/`
  (`GET /api/mi-horario/cierres`, criterio 37).
- `packages/contratos/src/cierres.ts` y `asistencia.ts` (criterio 38).
- `frontend/src/modulos/cierres/` (`DialogoRecuperacion.tsx`), `asistencia/ResultadoAsistencia.tsx` (etiqueta),
  `panel-alumno/` (`CierresYRecuperaciones.tsx`) y `panel-entrenador/` (`MisCierres.tsx`).
- Semilla, E2E y documentación (criterios 39 y 40).

### 017b · corrección de la ronda 1 (criterios 41 y 42, DT-30 y DT-44)

- Migraciones `<marca>_recuperacion_fuera_de_una_por_dia` y `<marca>_recuperaciones_cierre_vigente` (posteriores a
  `20261206130000`); `schema.prisma` (`vigente` en `RecuperacionCierre`; el único parcial y el índice nuevo van solo en
  SQL, como `asistencias_un_dia_key`); `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs` (`UPDATE (vigente)`, si Bryan
  aprueba A8).
- `backend/src/modulos/asistencia/`: `lectura.ts` (la asistencia de la sesión en lugar de la del día),
  `dominio/validaciones.ts` (la entrada de `e` pasa a ser «asistencia de la sesión elegida»; el dominio sigue puro),
  `marcado.service.ts` y el posterior (choque de `asistencias_una_por_recuperacion_key`, falta de la sesión),
  `faltas.service.ts` (las dos ramas del `UNION ALL`) y `consulta.service.ts` (orden por hora de la sesión).
- `backend/src/modulos/cierres/`: las lecturas de recuperaciones vigentes pueden usar `r.vigente` (equivalente a la
  unión con el cierre `VIGENTE`); `recuperaciones.service.ts` no cambia de orden: el 409 `DIA_DE_LA_CLASE` por otra fila
  de la misma clase y fecha mira solo las vigentes.
- `frontend/src/modulos/alumnos/DialogoAsistenciaPosterior.tsx` y la lista del mes: un día puede traer dos faltas o dos
  asistencias (llaves de React por fecha y hora, cada falta con su hora); `ASISTENCIA_YA_REGISTRADA` sigue con el mismo
  texto.
- Pruebas protegidas que cambian: A7 (aprobado) y A8 (pendiente).

## Diseño

### Tabla `cierres` (criterios 1 y 2)

```sql
CREATE TYPE motivo_cierre AS ENUM ('FERIADO', 'MANTENIMIENTO', 'OTRO');
CREATE TYPE estado_cierre AS ENUM ('VIGENTE', 'ANULADO');

CREATE TABLE cierres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  fecha date NOT NULL, todo_el_dia boolean NOT NULL, hora_inicio time(0), hora_fin time(0),
  motivo motivo_cierre NOT NULL, detalle text, estado estado_cierre NOT NULL DEFAULT 'VIGENTE',
  registrado_por uuid NOT NULL, registrado_en timestamptz(3) NOT NULL,
  anulado_por uuid, anulado_en timestamptz(3), motivo_anulacion text,
  clave_idempotencia uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT cierres_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT cierres_academia_id_clave_idempotencia_key UNIQUE (academia_id, clave_idempotencia),
  CONSTRAINT cierres_franja_valida CHECK (
    (todo_el_dia AND hora_inicio IS NULL AND hora_fin IS NULL)
    OR (NOT todo_el_dia AND hora_inicio IS NOT NULL AND hora_fin IS NOT NULL
        AND date_part('minute', hora_inicio) = 0 AND date_part('second', hora_inicio) = 0
        AND date_part('minute', hora_fin) = 0 AND date_part('second', hora_fin) = 0
        AND hora_inicio >= time '08:00' AND hora_inicio < hora_fin AND hora_fin <= time '20:00')),
  -- detalle visible de 3 a 200, obligatorio con OTRO; fecha de 2000 a 2100; anulación coherente
  ...
);
```

`hora_fin = 20:00` cabe en `time(0)`. Llaves compuestas `(academia_id, registrado_por)` y `(academia_id, anulado_por)` →
`usuarios (academia_id, id)`. Las funciones de los triggers son `plpgsql`, `SECURITY INVOKER`,
`SET search_path = pg_catalog, public` y `REVOKE ALL ON FUNCTION … FROM PUBLIC` (sin eso, la API responde 500
`ErrorRolBaseDatosInseguro` al arrancar). `cierres_sin_superposicion` lee los cierres de `NEW.academia_id` y `NEW.fecha`
bajo la RLS de la transacción: como la política de `INSERT` exige `academia_id = app_academia_actual()` (se aplica
después de los `BEFORE`), una fila de otra academia nunca se inserta, y la de la propia academia ve todo lo de su
academia (DT-10).

### Defensa en `asistencias` e `inasistencias` (criterio 3)

`asistencias_fuera_de_cierre` y `inasistencias_fuera_de_cierre` (`BEFORE INSERT`): si `NEW.clase_id` no es nulo, toman
las horas de la sesión (017a: las de la clase; 017b: las de la recuperación vigente de `(clase_id, fecha)` si existe) y
rechazan con 23514 si hay un cierre `VIGENTE` de `NEW.academia_id` y `NEW.fecha` que se cruza. No son diferidos: corren
en el mismo contexto de la fila (DT-10, regla DT-59 de 016 no aplica a triggers no diferidos, pero se prueba igual
cambiando el contexto antes del `INSERT`: el `INSERT` falla por la política). La tarea de faltas no choca con ellos: su
`SELECT` ya excluye lo cerrado; si una carrera lo permitiera, la academia falla esa vuelta y la siguiente la procesa.

### Bloqueo consultivo de cierres (DT-4, criterio 16)

```sql
-- exclusivo: registrar, anular, asignar o cambiar una recuperación
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierres:' || $academia, 0));
-- compartido: marcado, posterior, tarea de faltas, escrituras de particulares
SELECT pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('cierres:' || $academia, 0));
```

Orden en todas: `usuarios` (`bloquearActorVigente`) → consultivo → las filas de cada caso → «ahora». Los que toman el
exclusivo no bloquean filas después (solo leen e insertan filas nuevas; las llaves foráneas toman `FOR KEY SHARE`,
compatible con lo que tienen los demás). Así:

- un marcado que llega al borde del inicio de un cierre ve el cierre confirmado (`CLASE_CERRADA`) o lo confirma antes y
  el cierre, que lee «ahora» después, responde `PASADO`;
- la tarea de faltas no registra la falta de una ocurrencia que un cierre confirmado deja cerrada;
- dos cierres que se cruzan se ordenan y el segundo responde `CIERRE_SUPERPUESTO`;
- un cambio de recuperación y su marcado se ordenan igual (`RECUPERACION_YA_EMPEZO` o `FUERA_DE_HORARIO`).

Cobros, renovaciones, cambios de horario y cajas no toman el consultivo: no esperan a un cierre.

### Registrar y anular (criterios 7 a 10)

`registrar`: `bloquearActorVigente` → `bloquearCierresExclusivo` → clave (misma clave: mismo pedido compara fecha,
`todoElDia`, horas, motivo y detalle) → «ahora» → `permitido.ts` → `leerCierresVigentesDelDia` (superposición) →
**[017b]** recuperaciones vigentes de esa fecha que se cruzan → `INSERT` → auditoría. `anular`: lo mismo hasta «ahora»,
el cierre con `FOR UPDATE`, `CIERRE_YA_EMPEZO`, **[017b]** `RECUPERACION_YA_EMPEZO`, `UPDATE` y auditoría.

### Marcado, posterior y faltas (criterios 13 a 15)

- El marcado lee los cierres vigentes de hoy después de «ahora» y, para la clase de hoy, calcula `claseCerrada` con
  `ocurrenciaCerrada`. `decidirMarcado` lo evalúa justo después de la ventana.
- El posterior hace lo mismo con la fecha D.
- `candidatos` de la tarea suma:

```sql
AND NOT EXISTS (
  SELECT 1 FROM cierres z
   WHERE z.academia_id = m.academia_id AND z.fecha = f.fecha AND z.estado = 'VIGENTE'
     AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin)))
```

### Particulares (criterio 17)

`buscarCierre(tx, { fecha, horaInicio, duracionMinutos })` devuelve el primer cierre vigente de esa fecha que se cruza
con `[inicio, fin)` de la particular. Se llama en el mismo punto que `HORARIO_NO_PERMITIDO`, después del compartido.

### Recuperaciones (017b, criterios 23 a 28)

```sql
CREATE TABLE recuperaciones_cierre (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  cierre_id uuid NOT NULL, clase_id uuid NOT NULL, fecha date NOT NULL,
  hora_inicio time(0) NOT NULL, hora_fin time(0) NOT NULL,
  asignada_por uuid NOT NULL, asignada_en timestamptz(3) NOT NULL,
  actualizado_por uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT recuperaciones_cierre_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT recuperaciones_cierre_una_por_clase_key UNIQUE (academia_id, cierre_id, clase_id),
  CONSTRAINT recuperaciones_cierre_una_por_dia_key UNIQUE (academia_id, clase_id, fecha),
  CONSTRAINT recuperaciones_cierre_bloque CHECK (
    hora_inicio = ANY (ARRAY['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00']::time(0)[])
    AND hora_fin = hora_inicio + interval '1 hour'),
  ...
);
```

`asignar`: lee la clase con RLS (sin bloquear) para saber su entrenador → `bloquearActorVigente` con ese `objetivoId`
→ exclusivo → cierre y clase afectada (404) → la recuperación actual con `FOR UPDATE` → «ahora» → decisiones del
criterio 26 en orden → `INSERT` o `UPDATE` → auditoría. Si el entrenador cambió entre la lectura y el bloqueo, se
vuelve a leer y, si no coincide, se reintenta una vez (como DT-44 de 016).

`alumnosConClaseEseDia`: alumnos afectados con otra clase de su matrícula del mes con `dia_semana` igual al día ISO de
la fecha, o con otra recuperación vigente esa fecha.

### Sesiones del día en el marcado (017b, DT-17, criterios 29 a 31)

`leerSesionesDelDia(tx, matricula, dia)` devuelve la clase normal de D (si la hay) y las recuperaciones vigentes con
fecha D de las clases de la matrícula para las que la ocurrencia cerrada está incluida en la mensualidad
(`ocurrenciaIncluida` de la 009 con el inicio de la ocurrencia cerrada). El marcado elige la que contiene «ahora»; si
ninguna, la primera por hora de inicio para `claseDeHoy`. El posterior elige la que contiene `horaLlegada`; si ninguna,
la primera. `decidirMarcado` y `decidirPosterior` reciben la sesión con su ventana y no cambian de orden. La respuesta
suma `recuperacion` solo si la sesión es una recuperación (DT-9).

### Faltas de la recuperación (017b, criterio 32)

El `INSERT … SELECT` de la tarea toma `candidatos UNION ALL candidatosDeRecuperacion`: por cada fecha D y cada
recuperación vigente con fecha D y fin ≤ «ahora», los alumnos con la recuperación (matrícula `VIGENTE` o `FINALIZADA`
del mes, la clase en `matricula_clases`, ocurrencia cerrada incluida, pago confirmado antes del inicio de la
recuperación, le quedan clases, no `INACTIVO`, sin la asistencia `RECUPERACION` de esa clase y D desde la ronda 1, DT-44).
El bloqueo de alumnos y matrículas del criterio 27 de la 009 se toma sobre la unión. `ON CONFLICT ON CONSTRAINT
inasistencias_una_por_clase_key` sigue valiendo: una clase tiene como mucho una sesión por día (criterio 23).

### La recuperación fuera de «una por día» (ronda 1, A-1, DT-44, criterio 41)

```sql
DROP INDEX "asistencias_un_dia_key";
CREATE UNIQUE INDEX "asistencias_un_dia_key" ON "asistencias"("academia_id", "alumno_id", "fecha")
  WHERE "tipo" NOT IN ('PARTICULAR', 'RECUPERACION');
CREATE UNIQUE INDEX "asistencias_una_por_recuperacion_key" ON "asistencias"("academia_id", "alumno_id", "clase_id", "fecha")
  WHERE "tipo" = 'RECUPERACION';
```

El `DROP` y el `CREATE` van en la misma migración (transacción): nunca queda una ventana sin el índice. Hoy no hay dos
asistencias de un alumno el mismo día fuera de las `PARTICULAR`, así que el índice nuevo se crea sin conflictos.

`asistencias_recuperacion_coherente()` (`plpgsql`, `SECURITY INVOKER`, `search_path` fijo, `REVOKE … FROM PUBLIC`;
trigger `BEFORE INSERT` por fila): si `NEW.tipo <> 'RECUPERACION'`, `NEW.clase_id IS NULL` o
`NEW.clase_particular_id IS NOT NULL`, `RETURN NEW` (las juzga el `CHECK asistencias_particular_coherente` de la 016,
que corre después de los `BEFORE`); si no ve la clase de `NEW.academia_id`, `RETURN NEW` (responde la llave o la
política, DT-38); si no hay una fila de `recuperaciones_cierre` con `vigente`, su cierre `VIGENTE`, esa academia,
`clase_id` y `fecha`, y con `NEW.llegada_en` en `[(fecha + hora_inicio) AT TIME ZONE 'America/Lima',
(fecha + hora_fin) AT TIME ZONE 'America/Lima')`, 23514 con `CONSTRAINT = 'asistencias_recuperacion_coherente'`. El
nombre ordena el trigger después de `asistencias_fuera_de_cierre`, que sigue respondiendo primero en una ventana cerrada
(lo fijan pruebas protegidas de la 017b).

En la API:

- `lectura.ts`: `leerAsistenciaDeLaSesion(tx, alumnoId, fecha, sesion)`: para la clase normal, la de D con `tipo NOT IN
  ('PARTICULAR', 'RECUPERACION')`; para una recuperación, la `RECUPERACION` de su `clase_id` y D. Reemplaza a la
  lectura de «la asistencia de hoy» en el marcado y el posterior; la decisión `e` recibe esa asistencia.
- Elección de la sesión (DT-17 y DT-36) sin cambios, salvo P-1: con dos sesiones que contienen «ahora» (misma hora), la
  clase normal y luego la recuperación de la fecha cerrada más antigua y menor `clase_id`; la asistencia de una de las
  sesiones de esa hora cuenta como la de todas ellas para `e` (valor provisional).
- `marcado.service.ts`: un 23505 de `asistencias_una_por_recuperacion_key` se trata como el de `RESTRICCION_UN_DIA`
  (reintentable; tras el `ROLLBACK` se decide otra vez y sale `ASISTENCIA_YA_REGISTRADA`). Con la matrícula `FOR UPDATE`
  (criterio 14 de la 009) los dos marcados del mismo alumno ya se ordenan; el índice es el respaldo.
- Posterior: la falta que cubre es la de `(alumno, clase_id de la sesión, D)` con `FOR UPDATE`, nunca otra del día.
- `faltas.service.ts`: la rama de clases normales cambia `s.tipo <> 'PARTICULAR'` por `s.tipo NOT IN ('PARTICULAR',
  'RECUPERACION')`; la de recuperaciones, por `s.tipo = 'RECUPERACION' AND s.clase_id = r.clase_id`. Con P-1
  provisional, las dos ramas excluyen además la sesión cuyo inicio coincide con el de otra sesión del alumno ese día que
  tiene asistencia.
- `consulta.service.ts`: `ORDER BY fecha, hora de inicio de la sesión` (la de la recuperación si la hay), y después el
  orden de hoy.

### La recuperación de un cierre anulado libera su fecha (ronda 1, M-2, DT-30, criterio 42)

```sql
ALTER TABLE "recuperaciones_cierre" ADD COLUMN "vigente" BOOLEAN NOT NULL DEFAULT true;
UPDATE "recuperaciones_cierre" r SET "vigente" = false
  FROM "cierres" z WHERE z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'ANULADO';
ALTER TABLE "recuperaciones_cierre" DROP CONSTRAINT "recuperaciones_cierre_una_por_dia_key";
CREATE UNIQUE INDEX "recuperaciones_cierre_una_por_dia_key" ON "recuperaciones_cierre"("academia_id", "clase_id", "fecha")
  WHERE "vigente";
GRANT UPDATE ("vigente") ON "recuperaciones_cierre" TO "aquagestion_app";
```

La migración corre como dueño con la RLS forzada: el `UPDATE` de datos se hace con `SET LOCAL row_security = off` o
con la forma que ya usan las migraciones de datos del proyecto (el backend lo confirma). `recuperaciones_cierre_al_anular()`
(`AFTER UPDATE OF estado ON cierres`, por fila, `WHEN (OLD.estado = 'VIGENTE' AND NEW.estado = 'ANULADO')`):
`UPDATE recuperaciones_cierre SET vigente = false WHERE academia_id = NEW.academia_id AND cierre_id = NEW.id AND
vigente`. Corre con el rol y el contexto de la anulación (la política de `UPDATE` de `recuperaciones_cierre` lo deja
pasar porque es la misma academia). `recuperaciones_cierre_coherente` suma, antes de la salida temprana del `UPDATE`
que no mueve la sesión: en `INSERT`, `NEW.vigente` debe ser verdadero; en `UPDATE`, `OLD.vigente = false` ⇒ ninguna
columna cambia; `NEW.vigente = false AND OLD.vigente` ⇒ su cierre está `ANULADO` y nada más cambia. El `UPDATE` que solo
apaga `vigente` no toca `actualizado_por` ni `actualizado_en` (no es un cambio de horario; la auditoría es
`CIERRE_ANULADO`).

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Una franja por fila de `cierres`, con `todo_el_dia` y horas nulas (el modelo `DIA_CIERRE` de 9.1). | Tabla hija de franjas por día. | Un cierre con varias franjas complica la superposición y la anulación; varias filas bastan (DR-2). |
| DT-2. `estado` guardado (`VIGENTE`, `ANULADO`) con trigger de transiciones; sin `DELETE`. | Borrar la fila al anular. | La auditoría y el R15 necesitan el cierre anulado (RN-22). |
| DT-3. Los afectados se calculan al leer con la regla de «ocurrencia incluida». | Guardar la lista al registrar. | La lista guardada envejece con altas, renovaciones y cambios de horario; la asistencia decide con los datos de ese momento. |
| DT-4. Bloqueo consultivo `cierres:{academia}`: exclusivo para cierres y recuperaciones, compartido para marcado, posterior, faltas y particulares. | `FOR UPDATE` de las clases afectadas. | Un cierre de todo el día tomaría muchas clases y chocaría con los cobros (`bloquearClasesParaCupo`); no cubre las particulares ni la tarea. El compartido no se espera entre marcados. |
| DT-5. La asistencia y la falta de una recuperación se reconocen por `(clase_id, fecha)`, con «una sesión de la clase por día» garantizada por la base. | Columna `recuperacion_cierre_id` en `asistencias` e `inasistencias`. | La columna cambia llaves e índices que fijan pruebas protegidas de la 009 y la 016 (`asistencias_un_dia_key`, `inasistencias_una_por_clase_key`, listas de llaves); con RN-16 no hace falta. |
| DT-6. `CLASE_CERRADA` con alerta amarilla, después de `FUERA_DE_HORARIO`. | Roja. | La roja es un problema del alumno (vencido, sin clases); la amarilla es «día u horario no corresponde» (4.2). |
| DT-7. Rutas bajo `/api/cierres`; la recuperación con `PUT …/recuperaciones/{claseId}`, idempotente por contenido. | `POST` con clave de idempotencia. | Una recuperación por cierre y clase: el mismo `PUT` repetido no cambia nada. |
| DT-8. Rutas nuevas `/api/mi-panel/cierres` y `/api/mi-horario/cierres`. | Claves nuevas en `miPanelSchema` y `miHorarioSchema`. | Son estrictos y los fijan pruebas protegidas de la 011 y la 012 (como la 016 con `/mi-horario/clases-particulares`). |
| DT-9. `recuperacion?` solo en las respuestas de una recuperación. | `tipo` en todas. | Las respuestas existentes no cambian de claves (lo exigen sus pruebas protegidas). |
| DT-10. Triggers de defensa `BEFORE INSERT`, no diferidos. | Diferidos al confirmar. | Corren con el contexto que exige la política de la fila; la regla DT-59 de 016 es para los diferidos. |
| DT-11. Módulo nuevo `cierres` con dominio puro. | Dentro de `clases` o `asistencia`. | Separa responsabilidades y evita ciclos; `asistencia` y `clases-particulares` importan de `cierres/index.ts`. |
| DT-12. «Todo el día» es `[00:00, 24:00)` de la fecha en Lima. | `[08:00, 20:00)`. | Cubre cualquier sesión con hora de ese día sin depender de RN-09. |
| DT-13. Cierres hasta 366 días adelante; lista por omisión del primer día del mes a hoy + 92; recuperación en el mismo mes. | Sin límites. | Mismos límites que la 016 (DT-17 de 016) y DR-8. |
| DT-14. Errores: `CIERRE_NO_PERMITIDO`, `CIERRE_SUPERPUESTO`, `CIERRE_YA_EMPEZO`, `CIERRE_ANULADO`, `HORARIO_CERRADO`, `RECUPERACION_EN_EL_CIERRE`, `RECUPERACION_YA_EMPEZO`, `ALUMNOS_CON_CLASE_ESE_DIA`, `CLASE_CERRADA`. | Reutilizar `HORARIO_NO_PERMITIDO` para todo. | La web muestra mensajes distintos y las pruebas distinguen los casos. |
| DT-15. Auditoría con entidad `cierre` para las cuatro acciones; el marcado de la recuperación no audita (como el normal). | Entidad `recuperacion_cierre`. | El R15 y el panel de auditoría agrupan por cierre. |
| DT-16. Orden general: `usuarios` → consultivo de cierres → `alumnos` → … → la caja. | Consultivo después de las clases en el marcado. | Con el compartido después de filas, un exclusivo en espera podría encolar a un marcado detrás de la tarea (ciclo con la matrícula); antes de cualquier fila no hay ciclo. |
| DT-17. El marcado elige la sesión del día que contiene «ahora»; el posterior, la que contiene `horaLlegada`. | Preguntar a la secretaria qué sesión. | El QR no trae la sesión; con DR-9 casi siempre hay una sola. |
| DT-18 (017a). Los bloqueos consultivos de cierres (`pg_advisory_xact_lock` y `pg_advisory_xact_lock_shared`) se toman con `$executeRaw`, no con `$queryRaw`. | `$queryRaw`. | Las funciones devuelven `void`, que Prisma no sabe deserializar y responde 500. |
| DT-19 (017a). Las decisiones de asistencia reciben `claseCerrada` como entrada opcional (ausente = falso); `CLASE_CERRADA` va después de `FUERA_DE_HORARIO` y antes de `CLASE_NO_INCLUIDA` (marcado) o `CLASE_NO_TERMINADA` (posterior). | Entrada obligatoria. | No rompe a quien ya llama a las decisiones (009) y respeta el orden de las respuestas que fijan las pruebas. |
| DT-20 (017a). En las particulares, `HORARIO_CERRADO` va después de `HORARIO_NO_PERMITIDO` y antes del choque de agenda; reprogramar revisa siempre; editar solo si cambia la fecha, la hora o la duración (ronda 1: cambiar solo el entrenador en una reprogramación también mira los cierres, criterio 17). | Revisar siempre en editar. | Una edición que no mueve la clase no debe fallar por un cierre registrado después; una reprogramación sí es el acto de agendarla de nuevo. |
| DT-21 (017a). El trigger `cierres_transiciones` rechaza cualquier UPDATE que no sea VIGENTE a ANULADO y deja congeladas las demás columnas; un ANULADO no vuelve a cambiar. | Permitir reanular o editar el motivo. | Anular es idempotente a nivel de API (200 con el mismo cierre) y la base no necesita más. |
| DT-22 (017a). Anular no toma `FOR UPDATE` sobre la fila: ya tiene el bloqueo consultivo exclusivo de cierres, que serializa los registros y anulaciones de la academia. | `SELECT ... FOR UPDATE`. | Evita un segundo bloqueo y respeta el orden DT-16. |
| DT-23 (017a). Las clases particulares afectadas se devuelven como `{ id, fecha, horaInicio, horaFin, estado, alumno{nombres,apellidos}, entrenador{nombres,apellidos} }`, con la hora de fin calculada con la duración. Los alumnos afectados de una clase se calculan al leer (DT-3) e incluyen las matrículas `RESERVADA` que ocupan cupo con `pagoPendiente` verdadero. | Guardar la lista al registrar. | Siempre refleja la matrícula actual; nada que sincronizar. |
| DT-24 (017a, web). El formulario de «Registrar cierre» empieza con «Todo el día» marcado (el caso común: un feriado); sin esa casilla se piden «Hora de inicio» (08:00 a 19:00) y «Hora de fin» (09:00 a 20:00) en horas enteras, con las constantes de `cierres.ts`. Valida con `registrarCierreSchema`; que sea hacia adelante, que no se cruce y qué afecta lo decide la API. | Casilla desmarcada; entradas de hora libres. | Es lo que hace casi siempre quien registra y las horas enteras de 08:00 a 20:00 son la regla de RN-09. |
| DT-25 (017a, web). El filtro por estado de la lista es de la web (la API solo filtra por fechas, criterio 11); las fechas del filtro viajan a la API solo si se eligieron. | Parámetro `estado` en la API. | La lista tiene como mucho 500 cierres y los dos estados ya vienen en la respuesta; evita cambiar un contrato de la 017a. |
| DT-26 (017a, web). Las particulares afectadas del detalle se enlazan a `/panel/clases-particulares` (no a una clase concreta): la pantalla de la 016 no tiene enlaces profundos, así que la web dice la fecha, la hora, la persona y el estado de cada una y el administrador usa «Reprogramar» de «Todas». | Abrir el diálogo de reprogramar desde el cierre. | Evita acoplar la 017a a los diálogos de la 016 y a un rango de fechas que puede estar a más de 92 días. |
| DT-27 (017a, web). `HORARIO_CERRADO` se dice junto a la fecha en crear, editar y reprogramar, y arriba en autorizar, con el cierre que la cierra («el del 15/12/2026, todo el día») si la API lo trae; `CLASE_CERRADA` usa el texto de la API («La piscina está cerrada a esta hora.») y, en el registro posterior, «La piscina estuvo cerrada a la hora de la clase de ese día.». | Mensaje único sin el cierre. | El administrador necesita saber qué cierre lo causa para anularlo o elegir otra hora; la alerta amarilla de la asistencia es la de DT-6. |
| DT-28 (017b). `PUT /api/cierres/{id}/recuperaciones/{claseId}` lee el entrenador de la clase con RLS y sin bloquear, y toma `bloquearActorVigente` con ese `objetivoId` (como la 016, DT-44) y después el consultivo exclusivo de cierres; si el entrenador cambió mientras esperaba, repite la transacción (3 intentos). La clase y el cierre se leen después de bloquear. | Bloquear solo al actor. | La 004 y la 016 bloquean la fila del entrenador al crear o mover clases; así el choque del entrenador se decide con la misma serialización. |
| DT-29 (017b). `claseId` que no es UUID, de otra academia, inexistente o no afectada por el cierre responde el mismo 404 `NO_ENCONTRADO`, antes de mirar el estado del cierre (un cierre anulado con una clase afectada responde `CIERRE_ANULADO`). El orden de decisiones es el del criterio 26; una repetición con la misma fecha y hora responde 200 con lo guardado sin escribir ni auditar, y un cambio sobre una recuperación cuya ventana ya empezó responde `RECUPERACION_YA_EMPEZO` antes que la comparación. | Comparar primero el contenido. | Lo que ya empezó no se toca ni con el mismo valor: el cliente debe saberlo. |
| DT-30 (017b; actualizada en la ronda 1, M-2, criterio 42). `recuperaciones_cierre` tiene la columna `vigente` (verdadera al nacer; la pone en falso el trigger `recuperaciones_cierre_al_anular` en la misma transacción que anula el cierre; nunca vuelve a verdadera) y `recuperaciones_cierre_una_por_dia_key` es un índice único parcial `WHERE vigente`: la recuperación de un cierre anulado deja de ocupar su fecha y, al anular y volver a registrar el cierre (DR-4), se puede asignar la misma fecha. Entre recuperaciones vigentes, la API sigue respondiendo `HORARIO_NO_PERMITIDO` con `motivo` `DIA_DE_LA_CLASE` si la clase ya tiene una en esa fecha, en lugar de un 500. Texto anterior (descartado en la ronda 1): el único contaba también la fila anulada, con la fecha bloqueada para siempre. | a) Índice parcial con una subconsulta al cierre (PostgreSQL no lo admite). b) Quitar el único y comprobarlo solo en el trigger (sin respaldo ante escrituras simultáneas, como B-3). c) Borrar la fila al anular (sin `DELETE` por la auditoría, DT-2). d) Dejarlo como deuda (mensaje engañoso y una clase sin fecha posible a fin de mes). | Una columna derivada que se mantiene en la misma transacción permite el índice parcial y conserva la fila para la auditoría y el R15. La invariante `vigente` ⇔ cierre `VIGENTE` la prueba el criterio 42. Cuesta A8 (pruebas protegidas del criterio 23) y `UPDATE (vigente)` para la app, porque las funciones son `SECURITY INVOKER`. |
| DT-31 (017b). `asignarRecuperacionSchema` valida `horaInicio` en punto de 08:00 a 19:00 con `horaEnPunto` y las constantes de `cierres.ts`; `motivo` es opcional en el esquema (la primera asignación no lo guarda ni lo audita) y obligatorio al cambiar (`MOTIVO_OBLIGATORIO`). Un motivo que no cumple `motivoDeAnulacionSchema` es 400 y no `MOTIVO_OBLIGATORIO`. | `horaFin` en el cuerpo. | La duración es siempre una hora (DR-7); el cliente no puede equivocarse. |
| DT-32 (017b). Las claves nuevas de los contratos son opcionales y solo aparecen cuando hay recuperación: `recuperacion` en el resultado del marcado y en los registros de asistencia y de falta, y `clasesSinRecuperacion` en la lista de cierres. `miPanelSchema` y `miHorarioSchema` no cambian. | Clave siempre presente con `null`. | Las respuestas de 009 y 017a no cambian de forma para quien no usa recuperaciones. |
| DT-33 (017b). `GET /api/mi-panel/cierres` y `GET /api/mi-horario/cierres` son rutas nuevas, de solo lectura, con `Cache-Control: no-store` y una transacción `REPEATABLE READ`. Alumno: las ocurrencias cerradas desde el primer día del mes en curso de Lima, de sus matrículas `VIGENTE` del mes en curso o del siguiente, con la ocurrencia incluida en su mensualidad (inicio posterior a `creado_en` y a `agregada_en`), con `recuperacion` sin ids (`{ fecha, horaInicio, horaFin }`) o `null`. | Colgarlas de `miPanelSchema`. | Cada pantalla pide lo suyo y no se rompe el contrato de 011 ni el de 012. |
| DT-34 (017b). En el panel del entrenador, una clase suya sin alumnos afectados y sin recuperación no se lista (y un cierre sin clases visibles no aparece): el administrador la ve en el detalle del cierre con 0 alumnos. Los alumnos afectados son los de `leerAlumnosAfectados` (matrículas `VIGENTE` y `RESERVADA` vigente, sin nombres). | Listar todas las clases afectadas. | El entrenador no tiene nada que hacer con una clase sin alumnos; el escenario de pruebas tiene clases suyas de lunes a las 08:00 y 17:00 sin matrículas. |
| DT-35 (017b). El choque del entrenador de la 016 suma el tipo `RECUPERACION`: la recuperación vigente (cierre `VIGENTE`) de una clase `activo` del entrenador, con `excluirRecuperacionId` para no chocar consigo misma al cambiarla. El módulo `cierres` importa `buscarChoque` y `entrenadorOcupado` de `clases-particulares/` por archivo (sin pasar por su `index`) para evitar un ciclo de módulos. | Mover el choque a un módulo común. | Cambio mínimo; la 016 ya tiene todo en un solo lugar. |
| DT-36 (017b). Sesiones del día: `leerSesionesDelDia` devuelve la clase normal del día (también cerrada, para responder `CLASE_CERRADA` y no `FUERA_DE_HORARIO`) y las recuperaciones vigentes de ese día de clases de la matrícula, ya filtradas por «alumno con la recuperación» (ocurrencia cerrada incluida): quien no cumple no tiene sesión y recibe `FUERA_DE_HORARIO`. La respuesta lleva `clase` con las horas de la clase y `recuperacion` con las de la sesión y `fechaCerrada`; se repite igual con la misma clave. La asistencia se inserta con `tipo` `RECUPERACION` y el posterior audita `recuperacion: true`. | Filtrar en el dominio. | Sin sesión no hay nada que decidir; el dominio de 009 no cambia. |
| DT-37 (017b). La tarea de faltas une (`UNION ALL`) los candidatos de las clases normales con los de las recuperaciones vigentes (fin de la ventana de la recuperación, ocurrencia cerrada incluida, pago confirmado no posterior al inicio de la recuperación, sin asistencia ese día, ventana no cerrada); la falta es de la clase y la fecha de la recuperación. La consulta del mes toma las horas de la recuperación con un `LEFT JOIN` y agrega `recuperacion: { fechaCerrada }`. | Una tabla de faltas de recuperación. | DT-5: sin columnas nuevas ni tabla nueva. |
| DT-38 (017b). El trigger `recuperaciones_cierre_coherente` deja pasar sin juzgar la fila cuyo `academia_id` no es el del contexto, para que la política de INSERT y de UPDATE responda 42501 (criterio 133 de 001); lo corrige la migración `<marca>_recuperaciones_cierre_otra_academia`. | Editar la migración anterior. | Las dos migraciones son de esta rama y ya estaban aplicadas en las bases locales. |
| DT-39 (017b). La semilla asigna la recuperación del Intermedio de los lunes a las 19:00 (entrenador 10000003) al cierre del 18/01/2027: sábado 23/01/2027 a las 10:00; `INSERT … SELECT … WHERE NOT EXISTS` (el trigger corre antes de cualquier `ON CONFLICT`), sin auditoría; con prueba no protegida `semilla-recuperaciones.test.ts`. Las demás clases del feriado quedan sin recuperación. | Dejar el cierre sin recuperaciones. | Que el panel muestre los dos estados en desarrollo. |
| DT-40 (017b, web). «Cierres y recuperaciones» (panel del alumno y «Mi horario») no se muestra si no hay cierres; si la carga falla, la sección lo dice y ofrece «Volver a intentar» sin tocar el resto de la página. Las fechas se dicen «D/M» sin ceros («10/1»), como la E2E; una recuperación cuya fecha ya pasó (según el `hoy` de la API) dice «se recuperó el» en lugar de «se recupera el». | Ocultar la sección ante un error. | Un error callado deja a la familia sin saber que hay una clase cerrada; el texto en pasado evita prometer lo que ya ocurrió. |
| DT-41 (017b, web). El diálogo «Asignar recuperación» o «Cambiar recuperación» está en `cierres/` y valida con `asignarRecuperacionSchema`; sin clave de idempotencia (el `PUT` es idempotente). En la primera asignación no envía `motivo`; al cambiar lo exige y parte de lo guardado; si no cambió ni la fecha ni la hora, no envía nada. La clase del diálogo se busca por id en lo último que respondió la API, así que tras un 409 ve el estado de ahora. Los 409 se dicen junto a su campo (`fecha`: pasado, otro mes, día de la clase; `horaInicio`: `HORARIO_CERRADO` y `ENTRENADOR_OCUPADO`; `motivo`) y `ALUMNOS_CON_CLASE_ESE_DIA` lista los nombres; `CIERRE_ANULADO` y `RECUPERACION_YA_EMPEZO` dejan solo «Cerrar». También se dicen `RECUPERACION_EN_EL_CIERRE` (junto a la fecha de «Registrar cierre») y `RECUPERACION_YA_EMPEZO` al anular. | Enviar el cambio sin comprobar si es el mismo. | Lo que la API ya decide no se reescribe; solo se evita un envío sin sentido. |
| DT-42 (017b, web). La etiqueta «Recuperación»: en el resultado del marcado reemplaza la línea «Clase de …» por la insignia, la fecha y las horas de la recuperación y «Recupera la clase cerrada del lunes 7/12»; en la lista del mes (recepción, panel del alumno y del entrenador) una insignia azul y «Recupera la clase cerrada del 7/12» junto a las horas de la recuperación; en el registro posterior, la falta de una recuperación dice «(falta de recuperación)». | Una columna aparte. | Reutiliza los componentes compartidos de la 009 sin cambiar su forma para quien no tiene recuperaciones. |
| DT-43 (017b, web). El mensaje de `ENTRENADOR_OCUPADO` de las clases particulares (016) suma el tipo `RECUPERACION` («una recuperación»): su esquema solo conocía `CLASE` y `CLASE_PARTICULAR` y caía en el mensaje genérico. | Dejarlo genérico. | La API ya devuelve ese tipo desde la 017b. |
| DT-44 (017b, ronda 1, A-1, D-33, criterio 41). La asistencia `RECUPERACION` sale de «una por día» cambiando el predicado de `asistencias_un_dia_key` a `tipo NOT IN ('PARTICULAR', 'RECUPERACION')` (mismo nombre y columnas) y se limita a una por alumno y recuperación con el único parcial `asistencias_una_por_recuperacion_key` sobre `(academia_id, alumno_id, clase_id, fecha) WHERE tipo = 'RECUPERACION'` (la recuperación se identifica por clase y fecha, DT-5). El trigger `asistencias_recuperacion_coherente` exige que toda `RECUPERACION` sea de una recuperación vigente y dentro de su ventana, para que el tipo no sirva para saltarse «una por día». El marcado, el posterior y la tarea comparan con «la asistencia de la sesión» (la normal: no `PARTICULAR` ni `RECUPERACION` de D; la recuperación: su `RECUPERACION`). `inasistencias_una_por_clase_key` no cambia: las dos sesiones de un día son de clases distintas (criterio 23). | a) Columna `recuperacion_cierre_id` en `asistencias` e `inasistencias` con el único por recuperación (descartada en DT-5: cambia llaves y listas que fijan pruebas protegidas de la 009 y la 016, y la migración de datos). b) Un valor nuevo de `tipo_asistencia` (`RECUPERACION_CIERRE`) para no tocar el significado de `RECUPERACION` de la 018 (cambia la lista exacta del tipo, protegida en la 009, y deja `RECUPERACION` sin uso). c) Incluir `tipo` en la llave de «una por día» (dejaría dos recuperaciones de distintas clases el mismo día en conflicto entre sí y no limita una por recuperación). | Es el cambio más pequeño: `NOT IN` se escribe `<> ALL (ARRAY[…])` en el catálogo y las pruebas protegidas de la 009 y la 016 que miran el predicado (`/tipo/`, `/PARTICULAR/`, `/<>/`) siguen en verde; A7 solo toca los casos que exigían RN-16 entre la clase y la recuperación. Si la 018 usa `RECUPERACION` para sus recuperaciones agendadas, su spec decide si cuentan para «una por día» y ajusta el trigger. |
| DT-46 (backend, ronda 1, P-1, criterio 41). La elección de la sesión y «la asistencia de la sesión» son dominio puro en `asistencia/dominio/sesiones.ts` (`elegirSesion`, `esAsistenciaDeLaSesion`, `asistenciaDeLaSesionElegida`, con pruebas unitarias no protegidas); `decidirMarcado` y `decidirPosterior` no cambian (`yaMarcoHoy` y `yaTieneAsistencia` reciben la asistencia de la sesión elegida o de otra que empieza a la misma hora). `leerSesionesDelDia` ordena a igual hora: clase normal, luego recuperaciones por fecha cerrada y `clase_id`. Sin sesión elegida, la validación `e` mira la asistencia de la clase normal (no `PARTICULAR` ni `RECUPERACION`), como hasta ahora. | Pasar la lista de asistencias al dominio de decisiones. | Mantiene puro y sin cambios el dominio de la 009 y concentra P-1 en un solo archivo. |
| DT-47 (backend, ronda 1, criterios 41 y 42). La tarea de faltas aplica P-1 con dos `NOT EXISTS` por rama: la de la clase normal no genera falta si hay una `RECUPERACION` del alumno ese día cuya recuperación vigente empieza a la misma hora que la clase; la de la recuperación no genera falta si hay una asistencia de la clase normal (la hora de la clase de esa asistencia) o de otra recuperación vigente que empieza a la misma hora. Quien no va a ninguna recibe sus dos faltas **solo si las sesiones empiezan a distinta hora**: a la misma hora rige DT-51 (como mucho una falta por hora). | Un solo `NOT EXISTS` por hora sin distinguir ramas. | Cada rama conserva su definición de «asistencia de la sesión» (D-33) y P-1 solo suma la excepción de la misma hora. |
| DT-48 (backend, ronda 1, criterio 42). `asistencias_recuperacion_coherente` nace en la migración de «una por día» sin mirar `vigente` (la columna aún no existe; basta el cierre `VIGENTE`, equivalente por el invariante) y la migración de `vigente` la reemplaza con `r.vigente AND z.estado = 'VIGENTE'`. La migración de datos desactiva `FORCE ROW LEVEL SECURITY` en `cierres` y `recuperaciones_cierre` solo alrededor de su `UPDATE` y lo vuelve a activar en la misma transacción (DT-45); el `UPDATE` corre antes de la nueva versión de `recuperaciones_cierre_coherente`. | Referir `vigente` desde la primera migración. | Cada migración deja la base coherente por sí sola. |
| DT-49 (backend, ronda 1, criterio 42). Toda lectura que une `recuperaciones_cierre` con una asistencia o falta por `(clase_id, fecha)` filtra `r.vigente` (la consulta del mes, `leerRecuperacionDeLaAsistencia`, `claseYaSeDictaEseDia`, las sesiones del marcado y la rama de recuperaciones de la tarea): con la fila de un cierre anulado y la nueva del mismo día habría dos filas y se duplicarían los registros. Las lecturas por `cierre_id` de un cierre `VIGENTE` no cambian. `schema.prisma` pierde el `@@unique` de `recuperaciones_cierre_una_por_dia_key` (queda solo en SQL, como `asistencias_un_dia_key`). | Dejar el `@@unique` en el esquema. | Prisma no sabe de índices parciales y declararlo como único total contradice la base. |
| DT-50 (frontend, ronda 1, criterio 41). En «Registrar asistencia posterior» cada opción de «Día de la clase» se identifica por `fecha|horaInicio` y no solo por la fecha: con dos faltas el mismo día (la de la clase y la de una recuperación, D-33) la fecha repetía el `value`, y la hora mínima y la ayuda salían de la primera falta. El cuerpo a la API no cambia: manda solo la `fecha` de la falta elegida, porque la API elige la sesión por la hora de llegada (DT-46). El texto de la opción ya distingue la falta de recuperación y trae las horas; los textos de la E2E protegida no cambian. La llave de las filas de `ListaDeAsistencia` suma si el registro es de recuperación. | Mandar también la hora de inicio a la API. | Cambiaría el contrato de la 009 sin necesidad: la hora de llegada ya decide la sesión. |
| DT-51 (backend, ronda 2, M-1 y B-2, criterio 41, P-1). **Como mucho una falta por hora**: la tarea registra la falta de la sesión que P-1 elegiría y ninguna otra de esa hora. `candidatosDeRecuperacion` no genera la falta de una recuperación si el alumno tiene ese día su clase normal activa a la misma hora con la ocurrencia incluida en su mensualidad (inicio posterior a `matriculas.creado_en` y a `matricula_clases.agregada_en`), ni si tiene otra recuperación vigente a la misma hora, de un cierre `VIGENTE` y con su ocurrencia cerrada incluida, que P-1 elegiría antes (fecha cerrada más antigua y, a igual fecha, menor `clase_id`); la rama de la clase normal no cambia (la clase normal incluida siempre gana, y la no incluida ya no genera falta). B-2: `leerSesionesDelDia` marca cada clase normal con `incluida` (`ocurrenciaIncluida`, la misma regla de la validación `CLASE_NO_INCLUIDA`) y `elegirSesion` hace ceder a la normal no incluida ante una recuperación que empieza a su hora; sola, se elige igual para que el marcado responda `CLASE_NO_INCLUIDA`. Así la sesión del marcado, la del posterior y la de la falta son siempre la misma por hora. | Marcar el resto de las faltas de esa hora como cubiertas al registrar la asistencia (cubrir ambas desde el posterior). | Cubrir dos faltas con una asistencia cambia la relación de una falta con su asistencia (criterio 27 de la 009); no registrar la segunda falta evita el problema de raíz y respeta «la que no se marcó no genera falta» (P-1). |

## Migraciones

- `<marca>_cierres` (017a): tipos, tabla, `CHECK`, índices, RLS, privilegios y cuatro triggers con sus funciones.
- `<marca>_recuperaciones_cierre` (017b): tabla, `CHECK`, únicos, RLS, privilegios, `recuperaciones_cierre_coherente`,
  `cierres_anulacion_sin_asistencias` y `CREATE OR REPLACE` de las funciones de `cierres_sin_superposicion`,
  `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre`, con la misma firma, `SECURITY INVOKER`,
  `search_path` y `REVOKE`.
- `<marca>_recuperaciones_cierre_otra_academia` (017b, DT-38): `CREATE OR REPLACE` de `recuperaciones_cierre_coherente` para que una fila de otra academia
  la rechace la política (42501) y no el trigger (23514).
- `<marca>_recuperacion_fuera_de_una_por_dia` (017b, ronda 1, DT-44): `asistencias_un_dia_key` con el predicado nuevo,
  `asistencias_una_por_recuperacion_key` y `asistencias_recuperacion_coherente`. Sin migración de datos.
- `<marca>_recuperaciones_cierre_vigente` (017b, ronda 1, DT-30): columna `vigente`, `vigente = false` en las
  recuperaciones de cierres ya anulados (única migración de datos de la 017), el único parcial, `UPDATE (vigente)`,
  `recuperaciones_cierre_al_anular` y `CREATE OR REPLACE` de `recuperaciones_cierre_coherente`.
- La marca de cada una, posterior a `20261204120000`; las de la ronda 1, posteriores a `20261206130000` (`20261207120000_recuperacion_fuera_de_una_por_dia` y `20261207130000_recuperaciones_cierre_vigente`).

## Riesgos

- **Bloqueo consultivo en el marcado:** cada marcado toma el compartido; un cierre que espera detrás de muchos marcados
  tarda lo que dure el más largo (milisegundos). Se mide en la prueba de concurrencia.
- **Cambios en la 009 de ruta crítica:** el marcado, el posterior y la tarea cambian; sus pruebas protegidas deben
  seguir en verde sin tocarlas (salvo A2).
- **`CREATE OR REPLACE` de funciones de trigger en la 017b:** si cambia la firma o el `search_path`, la API no arranca;
  se prueba con `migraciones.test.mjs`.
- **Rendimiento de la tarea:** suma un `NOT EXISTS` por ocurrencia y una segunda rama de recuperaciones; con el índice
  `(academia_id, fecha)` de las dos tablas es acotado.
- **Ronda 1, recrear `asistencias_un_dia_key`:** el `DROP INDEX` toma un bloqueo exclusivo de `asistencias` durante la
  migración (tabla pequeña; la migración corre con la API detenida, como las demás).
- **Ronda 1, cambio de significado de `RECUPERACION`:** cualquier código que lea «la asistencia del día» con
  `tipo <> 'PARTICULAR'` (la 010 al cerrar el mes, los paneles, la consulta) debe revisarse: el backend busca
  `<> 'PARTICULAR'` en `backend/src` y decide en cada uso si es «la asistencia de la sesión» o «cualquier asistencia».

- **DT-45 (orquestador, 05/12/2026).** La migración de datos de `vigente` (cierres ya anulados) se prueba por la forma
  del catálogo (columna, índice parcial, trigger y privilegio), no reconstruyendo el esquema anterior: esa reconstrucción
  sería frágil y la 017b aún no tiene datos reales con cierres anulados. La migración corre sin contexto de academia
  con RLS forzada, así que debe desactivar `FORCE ROW LEVEL SECURITY` alrededor de su `UPDATE` (o equivalente).
