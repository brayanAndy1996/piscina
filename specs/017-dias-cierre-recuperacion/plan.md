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
recuperación, le quedan clases, no `INACTIVO`, sin asistencia no `PARTICULAR` en D). El bloqueo de alumnos y matrículas
del criterio 27 de la 009 se toma sobre la unión. `ON CONFLICT ON CONSTRAINT inasistencias_una_por_clase_key` sigue
valiendo: una clase tiene como mucho una sesión por día (criterio 23).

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

## Migraciones

- `<marca>_cierres` (017a): tipos, tabla, `CHECK`, índices, RLS, privilegios y cuatro triggers con sus funciones.
- `<marca>_recuperaciones_cierre` (017b): tabla, `CHECK`, únicos, RLS, privilegios, `recuperaciones_cierre_coherente`,
  `cierres_anulacion_sin_asistencias` y `CREATE OR REPLACE` de las funciones de `cierres_sin_superposicion`,
  `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre`, con la misma firma, `SECURITY INVOKER`,
  `search_path` y `REVOKE`.
- Sin migración de datos. La marca de cada una, posterior a `20261204120000`.

## Riesgos

- **Bloqueo consultivo en el marcado:** cada marcado toma el compartido; un cierre que espera detrás de muchos marcados
  tarda lo que dure el más largo (milisegundos). Se mide en la prueba de concurrencia.
- **Cambios en la 009 de ruta crítica:** el marcado, el posterior y la tarea cambian; sus pruebas protegidas deben
  seguir en verde sin tocarlas (salvo A2).
- **`CREATE OR REPLACE` de funciones de trigger en la 017b:** si cambia la firma o el `search_path`, la API no arranca;
  se prueba con `migraciones.test.mjs`.
- **Rendimiento de la tarea:** suma un `NOT EXISTS` por ocurrencia y una segunda rama de recuperaciones; con el índice
  `(academia_id, fecha)` de las dos tablas es acotado.
