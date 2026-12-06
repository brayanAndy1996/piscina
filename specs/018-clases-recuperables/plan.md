# 018 · Plan técnico

Dos entregas de ruta crítica (propuesta, DR-14), sobre la 017 en `main`:

- **018a · clases recuperables:** una migración (`clases_recuperables`), un módulo nuevo (`recuperables`), dos permisos
  nuevos, cuatro rutas, la clave `recuperables?` en el escaneo, la sección de la ficha y la del panel del alumno, y los
  cambios A1 y A2 a pruebas protegidas.
- **018b · agenda:** dos migraciones (`recuperaciones_agendadas` y la nueva función de
  `asistencias_recuperacion_coherente`), la ocupación por día en `contarOcupacion` y `contarInscritos`, cinco rutas, la
  sesión de la agendada en el marcado, el posterior, la tarea y la consulta del mes, y las pantallas.

**Estado:** implementada y en revisión (018a unida en el PR #35; 018b, 06/12/2026). Las DT las acepta el orquestador; las
DR y los cambios a pruebas protegidas, Bryan (A1, A2 y A4 a A8; A3 no hizo falta). La ronda 1 de la 018b (06/12/2026)
suma la sección «Correcciones de la ronda 1 de la 018b» y las DT-25 a DT-28; la ronda 2 y la revisión, la sección
«Ronda 2 de la 018b y revisión». DT-26 la decidió el orquestador.

## Módulos afectados

### 018a

- `backend/prisma/schema.prisma` (modelo `ClaseRecuperable`, enum `EstadoClaseRecuperable`) y
  `backend/prisma/migrations/<marca>_clases_recuperables/migration.sql` (criterio 1).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: `clases_recuperables`.
- `packages/contratos/src/permisos.ts` (dos filas, A2), `recuperables.ts` (nuevo) y `asistencia.ts` (`recuperables?`).
- `backend/src/modulos/recuperables/` (nuevo; DT-13):
  - `dominio/` (puro, con pruebas unitarias en `TZ=Asia/Tokyo`): `meses.ts` (M−1, M+1 y el último día de M+1 desde hoy de
    Lima, con `anioYMesEnLima`), `estado.ts` (`estadoVisible`, `disponibles`), `habilitacion.ts` (las decisiones del
    criterio 5 en orden, sobre datos ya leídos);
  - `lectura.ts`: la matrícula de M−1 del alumno (`FOR SHARE`), la habilitación (`FOR UPDATE`), la ficha, el panel y
    `resumenParaElEscaneo(tx, alumnoId, hoy)` (la suma de disponibles y la fecha más próxima, criterio 12), exportada en
    `index.ts`;
  - `recuperables.service.ts` (habilitar y anular, con su auditoría), `recuperables.controller.ts`
    (`@Controller('clases-recuperables')`) y, en el mismo archivo, `RecuperablesDelAlumnoController` (`@Controller('alumnos')`,
    `:id/clases-recuperables`); `errores.ts`, `recuperables.module.ts` (en `app.module.ts`) e `index.ts`.
- `backend/src/modulos/asistencia/marcado.service.ts`: después de «ahora», `resumenParaElEscaneo` y la clave
  `recuperables` en la salida de registro y de rechazo (no cambia la decisión).
- `backend/src/modulos/panel-alumno/mi-panel.controller.ts`: `GET clases-recuperables` (criterio 13).
- `backend/src/modulos/caja/head-sin-ruta.ts`: `'/clases-recuperables'`.
- `frontend/src/modulos/recuperables/` (nuevo: `SeccionRecuperables.tsx`, `DialogoHabilitar.tsx`, `DialogoAnular.tsx`,
  `api.ts`, `hooks.ts`, `claves.ts`, `mensajes.ts`); la ficha `frontend/src/modulos/alumnos/` la incluye;
  `asistencia/ResultadoAsistencia.tsx` («Recuperables: N, vencen el …»); `panel-alumno/` (`MisRecuperables.tsx`).
- `backend/prisma/seed.ts`, `e2e/pruebas/clases-recuperables.spec.ts` y `e2e/utilidades/sembrar-clases-recuperables.ts`.
- Pruebas protegidas que cambian: A1 (primera parte) y A2.

### 018b

- `schema.prisma` (modelo `RecuperacionAgendada`, enum) y las migraciones `<marca>_recuperaciones_agendadas` y
  `<marca>_asistencia_de_agendada` (criterios 19 y 20); `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`.
- `backend/src/modulos/matriculas/ocupacion.ts`: `contarOcupacion` y `contarInscritos` suman las recuperaciones del mes
  (DT-7); nueva `contarAgendadasDelDia(tx, claseIds, fecha)`; `index.ts` la exporta.
- `backend/src/modulos/recuperables/`: `dominio/agenda.ts` (decisiones del criterio 25, `cupoDelDia` puro con
  `cupoLibre` de la 010a), `agenda.service.ts` (agendar y cancelar), `lectura.ts` (oferta, detalle, agendadas del día de un
  alumno, sesiones del día del alumno en otras clases para `ALUMNO_CON_SESION_ESE_DIA`), rutas nuevas.
- `backend/src/modulos/asistencia/`: `lectura.ts` (`leerSesionesDelDia` suma las agendadas y funciona sin matrícula del
  día; `bloquearHabilitacionesDelDia`), `dominio/sesiones.ts` (tipo `AGENDADA` y su lugar en P-1), `dominio/validaciones.ts`
  (la sesión agendada salta las validaciones de la mensualidad; sigue pura), `marcado.service.ts` (inserta la asistencia,
  llena `asistencia_id`, suma `usadas`; el posterior cubre la falta de esa agendada), `faltas.service.ts` (tercera rama
  del `UNION ALL`), `consulta.service.ts` (`recuperacionAgendada?`).
- `backend/src/modulos/panel-alumno/` (`GET /api/mi-panel/recuperaciones-agendadas`) y `panel-entrenador/`
  (`GET /api/mi-horario/recuperaciones`).
- `head-sin-ruta.ts`: `'/recuperaciones-agendadas'`.
- `packages/contratos/src/recuperables.ts` y `asistencia.ts` (criterio 38).
- `frontend/src/modulos/recuperables/` (`DialogoAgendar.tsx`, `DialogoCancelar.tsx`), `asistencia/ResultadoAsistencia.tsx`
  (etiqueta «Recuperación»), `alumnos/AsistenciaDelMes.tsx` (etiqueta), `panel-alumno/MisRecuperaciones.tsx` y
  `panel-entrenador/MisRecuperacionesEnMisClases.tsx`.
- Semilla, E2E y documentación (criterios 40 y 41). Pruebas protegidas: A1 (segunda parte) y, si aparece, A3.
- **Ronda 1 de la 018b:**
  - `backend/src/modulos/recuperables/cancelar-por-cierre.ts` (nuevo, DT-25) y `cierres/cierres.service.ts` (`registrar`
    lo llama; `anular` no cambia), para el criterio 35;
  - `asistencia/dominio/validaciones.ts` y `marcado.service.ts` (defensa del criterio 43, DT-28);
  - `backend/prisma/seed.ts` (F2, criterio 40) y la prueba no protegida `backend/test/integracion/semilla/semilla-recuperables.test.ts`
    (`fecha_limite_en_el_mes`);
  - `frontend/src/modulos/recuperables/DialogoAgendar.tsx` (B1, DT-27);
  - las pruebas protegidas de A6 y A7.

## Diseño

### Tabla `clases_recuperables` (018a, criterio 1)

```sql
CREATE TYPE estado_clase_recuperable AS ENUM ('VIGENTE', 'ANULADA');

CREATE TABLE clases_recuperables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  alumno_id uuid NOT NULL, matricula_origen_id uuid NOT NULL,
  cantidad smallint NOT NULL, usadas smallint NOT NULL DEFAULT 0, fecha_limite date NOT NULL, motivo text NOT NULL,
  estado estado_clase_recuperable NOT NULL DEFAULT 'VIGENTE',
  autorizado_por uuid NOT NULL, autorizado_en timestamptz(3) NOT NULL,
  anulado_por uuid, anulado_en timestamptz(3), motivo_anulacion text,
  clave_idempotencia uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT clases_recuperables_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT clases_recuperables_academia_id_id_alumno_id_key UNIQUE (academia_id, id, alumno_id),
  CONSTRAINT clases_recuperables_academia_id_clave_idempotencia_key UNIQUE (academia_id, clave_idempotencia),
  CONSTRAINT clases_recuperables_cantidad CHECK (cantidad BETWEEN 1 AND 50 AND usadas BETWEEN 0 AND cantidad),
  CONSTRAINT clases_recuperables_fecha_limite CHECK (
    fecha_limite BETWEEN date '2000-01-01' AND date '2100-12-31'
    AND fecha_limite >= (autorizado_en AT TIME ZONE 'America/Lima')::date),
  -- motivo visible de 3 a 200; anulación coherente con usadas = 0 …
  FOREIGN KEY (academia_id, alumno_id) REFERENCES alumnos (academia_id, id),
  FOREIGN KEY (academia_id, matricula_origen_id, alumno_id) REFERENCES matriculas (academia_id, id, alumno_id)
);
CREATE UNIQUE INDEX clases_recuperables_una_por_matricula_key ON clases_recuperables (academia_id, matricula_origen_id)
  WHERE estado = 'VIGENTE';
```

`clases_recuperables_coherente()` lee la matrícula de origen de `NEW.academia_id` bajo la RLS de la transacción (DT-38 de
017: si no la ve, `RETURN NEW` y responde la llave). Las funciones siguen la regla del criterio 124 de 001
(`plpgsql`, `SECURITY INVOKER`, `search_path` fijo, `REVOKE ALL … FROM PUBLIC`).

### Habilitar y anular (018a, criterios 5 a 9)

`habilitar`: `bloquearActorVigente` → `SELECT … FROM alumnos … FOR UPDATE` (no `CLIENTE`) → clave (mismo pedido compara
`cantidad`, `fechaLimite` y `motivo`) → «ahora» y M−1 → la matrícula de M−1 (`VIGENTE` o `FINALIZADA`, como mucho una por
el índice `matriculas_alumno_mes_ocupa_cupo_key`) con `FOR SHARE` → la habilitación `VIGENTE` de esa matrícula →
`habilitacion.ts` → `INSERT` → auditoría. El alumno con `FOR UPDATE` serializa con la tarea del cierre de mes (010b), que
toma alumnos y después matrículas con `FOR UPDATE`: así, el día 1, o la habilitación ve la matrícula `VIGENTE`
(`MES_NO_CERRADO`) o la ve ya `FINALIZADA`. `anular`: actor → alumno → habilitación `FOR UPDATE` → «ahora» → decisiones →
`UPDATE` → auditoría.

### Escaneo (018a, criterio 12)

`resumenParaElEscaneo` es una sola consulta: las habilitaciones `VIGENTE` del alumno con `fecha_limite ≥ hoy`, sus
disponibles (en la 018b, restando las agendadas que apartan con el «ahora» del marcado) y la menor fecha límite entre las
que tienen disponibles. Va en la misma transacción, después de «ahora» y de la decisión; no toma bloqueos nuevos.

### Tabla `recuperaciones_agendadas` (018b, criterio 19)

```sql
CREATE TYPE estado_recuperacion_agendada AS ENUM ('AGENDADA', 'CANCELADA');

CREATE TABLE recuperaciones_agendadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academia_id uuid NOT NULL REFERENCES academias(id),
  clase_recuperable_id uuid NOT NULL, alumno_id uuid NOT NULL, clase_id uuid NOT NULL, fecha date NOT NULL,
  estado estado_recuperacion_agendada NOT NULL DEFAULT 'AGENDADA', asistencia_id uuid,
  agendada_por uuid NOT NULL, agendada_en timestamptz(3) NOT NULL,
  cancelada_por uuid, cancelada_en timestamptz(3), motivo_cancelacion text,
  clave_idempotencia uuid NOT NULL, actualizado_en timestamptz(3) NOT NULL,
  CONSTRAINT recuperaciones_agendadas_academia_id_id_key UNIQUE (academia_id, id),
  CONSTRAINT recuperaciones_agendadas_academia_id_clave_idempotencia_key UNIQUE (academia_id, clave_idempotencia),
  CONSTRAINT recuperaciones_agendadas_una_asistencia_key UNIQUE (academia_id, asistencia_id),
  FOREIGN KEY (academia_id, clase_recuperable_id, alumno_id) REFERENCES clases_recuperables (academia_id, id, alumno_id),
  FOREIGN KEY (academia_id, clase_id) REFERENCES clases (academia_id, id),
  FOREIGN KEY (academia_id, asistencia_id, alumno_id, fecha) REFERENCES asistencias (academia_id, id, alumno_id, fecha)
  -- CHECK de fecha y de la cancelación …
);
CREATE UNIQUE INDEX recuperaciones_agendadas_una_por_dia_key ON recuperaciones_agendadas (academia_id, alumno_id, fecha)
  WHERE estado = 'AGENDADA';
CREATE INDEX recuperaciones_agendadas_academia_id_clase_id_fecha_idx ON recuperaciones_agendadas (academia_id, clase_id, fecha);
```

La llave hacia `asistencias (academia_id, id, alumno_id, fecha)` usa el único que ya existe (009a): la asistencia es del
mismo alumno y de la misma fecha. El trigger completa que sea `RECUPERACION` y de la misma clase.

### Ocupación por día (018b, criterios 21 y 22; DT-7)

```sql
-- las recuperaciones del mes de cada clase: el mayor número de agendadas en un mismo día del mes, desde hoy
SELECT clase_id, max(n) FROM (
  SELECT clase_id, fecha, count(*) AS n FROM recuperaciones_agendadas
   WHERE academia_id = $academia AND clase_id = ANY($ids) AND estado = 'AGENDADA'
     AND fecha >= greatest($primerDiaDelMes, $hoy) AND fecha <= $ultimoDiaDelMes
   GROUP BY clase_id, fecha) d GROUP BY clase_id;
```

`contarOcupacion` devuelve matrículas + ese máximo; `contarInscritos`, por cada mes ≥ M, matrículas + máximo y luego el
mayor de los meses. Los llamadores (005, 010a, 010c, 010d, `pagos/cupo.ts`, `clases.service.ts`) no cambian: ya bloquean
las clases con `bloquearClasesParaCupo` antes de contar, y la agenda también, así que las dos direcciones se serializan
en la fila de la clase. La agenda decide con `cupoDelDia`:
`aforo − matrículas(mes de D) − agendadas(C, D) − (D en M+1 ? reservas de prioridad : 0) ≥ 1`, con la parte de matrículas
de `contarOcupacion` (una función interna `contarMatriculasQueOcupan`, la de hoy) y `contarReservasDePrioridad`.

### Agendar y cancelar (018b, criterios 24 a 27)

`agendar`: actor → `bloquearCierresCompartido` → la habilitación sin bloquear (alumno) → alumno `FOR UPDATE` → clave →
habilitación `FOR UPDATE` (si su alumno cambió, imposible: la columna no cambia) → `bloquearClasesParaCupo([claseId])` →
«ahora» → lecturas sin bloqueo (agendadas que apartan, matrícula del mes de D y sus clases ese día, recuperaciones de
cierre de ese día, cierres vigentes del día con `leerCierresVigentesDelDia` y `ocurrenciaCerrada`, ocupación del día) →
`agenda.ts` → `INSERT` → auditoría. `cancelar`: actor → la agendada sin bloquear (alumno) → alumno `FOR UPDATE` →
habilitación y agendada `FOR UPDATE` → «ahora» → decisiones → `UPDATE` → auditoría. Cancelar no toma el consultivo ni
las clases: liberar un lugar no puede pasar del aforo.

### Marcado, posterior y faltas de la agendada (018b, criterios 28 a 34; DT-16)

- **Sesiones del día.** `leerSesionesDelDia(tx, { alumnoId, matricula | null, dia })` devuelve las de la 017 (si hay
  matrícula del día) más las agendadas `AGENDADA` del alumno con fecha D de habilitaciones `VIGENTE`, con la hora de su
  clase y `tipo: 'AGENDADA'`. Orden: por hora de inicio y, a igual hora, `NORMAL` (incluida) → `RECUPERACION` (fecha
  cerrada, `clase_id`) → `AGENDADA` (`agendada_en`, `id`). `elegirSesion` y `asistenciaDeLaSesionElegida` suman el tipo
  `AGENDADA`: su asistencia es la `RECUPERACION` de su clase y fecha (como la de cierre; nunca coinciden en la misma
  clase y fecha, DT-5 de 017).
- **Bloqueos.** Marcado y posterior: actor → compartido de cierres → alumno `FOR SHARE` → clave → la matrícula del día y,
  si el alumno tiene agendadas ese día, sus matrículas de origen, todas con `FOR UPDATE` en una sola sentencia ordenada
  por id → las habilitaciones de esas agendadas con `FOR UPDATE` → las agendadas del día con `FOR UPDATE` → las clases de
  la matrícula y de las agendadas con `FOR KEY SHARE`, en una sola sentencia → en el posterior, la falta de esa clase y
  fecha con `FOR UPDATE` → «ahora». Las matrículas de origen se bloquean porque la tarea de faltas bloquea las matrículas
  de sus candidatos (criterio 27 de 009): así un posterior y la tarea sobre la misma agendada se ordenan.
- **Decisión.** `decidirMarcado` y `decidirPosterior` reciben la sesión con su tipo; con `AGENDADA` saltan
  `PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES` y `CLASE_NO_INCLUIDA` (DR-8). El posterior suma
  `SIN_CLASES_RESTANTES` si `usadas + agendadas que apartan ≥ cantidad` (DR-10), en el lugar de `SIN_CLASES_RESTANTES`.
- **Registro.** `INSERT` de la asistencia `RECUPERACION` con `matricula_id` de origen → `UPDATE recuperaciones_agendadas
  SET asistencia_id` → `UPDATE clases_recuperables SET usadas = usadas + 1`. Sin `UPDATE` de `matriculas`. El 23505 de
  `asistencias_una_por_recuperacion_key` o de `recuperaciones_agendadas_una_asistencia_key` se trata como «esa sesión ya
  tiene su asistencia» (reintento y `ASISTENCIA_YA_REGISTRADA`).
- **Faltas.** Tercera rama del `INSERT … SELECT` de la tarea: por cada D de la ventana (ayer y hoy), las agendadas
  `AGENDADA` sin `asistencia_id` con fecha D y fin de la ocurrencia ≤ «ahora», habilitación `VIGENTE`, alumno no
  `INACTIVO`, ocurrencia no cerrada (el mismo `NOT EXISTS` de la 017a) y la regla de la misma hora de P-1 (DT-51 de 017)
  con las tres clases de sesión. `matricula_id` es la de origen. El bloqueo de alumnos y matrículas del criterio 27 de la
  009 se toma sobre la unión de las tres ramas. `ON CONFLICT ON CONSTRAINT inasistencias_una_por_clase_key DO NOTHING`
  sigue valiendo.
- **Consulta del mes.** `LEFT JOIN recuperaciones_agendadas a ON a.asistencia_id = s.id` para las asistencias y, para las
  faltas, la agendada `AGENDADA` de ese alumno, clase y fecha; `mesOrigen` sale de la matrícula de origen.

### Asistencia de una agendada en la base (018b, criterio 20)

`asistencias_recuperacion_coherente()` conserva su encabezado y su primera rama (017b) y suma, antes del `RAISE`:

```sql
IF EXISTS (
  SELECT 1 FROM public.recuperaciones_agendadas a
    JOIN public.clases_recuperables h ON h.academia_id = a.academia_id AND h.id = a.clase_recuperable_id
    JOIN public.clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id
   WHERE a.academia_id = NEW.academia_id AND a.alumno_id = NEW.alumno_id AND a.clase_id = NEW.clase_id
     AND a.fecha = NEW.fecha AND a.estado = 'AGENDADA' AND a.asistencia_id IS NULL
     AND h.estado = 'VIGENTE' AND h.matricula_origen_id = NEW.matricula_id
     AND NEW.llegada_en >= ((a.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima')
     AND NEW.llegada_en < ((a.fecha + c.hora_fin) AT TIME ZONE 'America/Lima')) THEN
  RETURN NEW;
END IF;
```

### Correcciones de la ronda 1 de la 018b (criterios 35, 40 y 43)

- **Cancelar al registrar un cierre (F1 (a), DT-25).** `cancelarAgendadasDelCierre(tx, { academiaId, cierre, actor, ip })`
  trabaja en dos fases, porque «ahora» se lee después de los bloqueos:
  - **antes de «ahora»:** lee sin bloquear las agendadas `AGENDADA` sin `asistencia_id` de la academia con
    `fecha = cierre.fecha` cuya ventana de clase (`hora_inicio`, `hora_fin` de `clases`) se cruza con el intervalo del
    cierre (todo el día o `[hora_inicio, hora_fin)`). Después bloquea sus alumnos con
    `SELECT … FROM alumnos WHERE id = ANY($ids) ORDER BY id FOR UPDATE` y las agendadas con
    `… WHERE id = ANY($ids) AND estado = 'AGENDADA' AND asistencia_id IS NULL ORDER BY id FOR UPDATE`;
  - **después de las decisiones de la 017 y del `INSERT` del cierre:** hace un
    `UPDATE … SET estado = 'CANCELADA', cancelada_por, cancelada_en = greatest(ahora, agendada_en), motivo_cancelacion`
    sobre las filas bloqueadas y escribe una auditoría por cada una.

  El texto del motivo sale de un mapa puro en el dominio de `recuperables`:
  `FERIADO → 'feriado'`, `MANTENIMIENTO → 'mantenimiento'`, `OTRO → 'otro motivo'`, con la fecha en `DD/MM/AAAA`. Si la
  clave repite o una decisión rechaza, el `ROLLBACK` suelta los bloqueos sin escribir.

  **Orden de bloqueos del registro del cierre** (DT-8, pedido por la revisión): el usuario del actor
  (`bloquearActorVigente`) → el consultivo **exclusivo** de cierres → (la clave y la lectura sin bloquear de las
  agendadas de la franja) → los alumnos de esas agendadas por id con `FOR UPDATE` → esas agendadas por id con
  `FOR UPDATE` → y solo después «ahora» y las decisiones de la 017. Nunca se bloquea una fila antes del consultivo ni un
  alumno después de una agendada.
- **Por qué no hace falta más.** Con el consultivo exclusivo tomado, nada crea, marca ni registra después una agendada
  de la franja. Por eso las agendadas que se leen sin bloquear son todas las que hay. La cancelación manual puede ganar
  la carrera, y el segundo filtro con `FOR UPDATE` la deja fuera.
- **Anular el cierre no cambia.** El hueco de F1 era que `apartadasDe` dejaba de contar la agendada mientras el cierre
  estaba vigente. Ahora la agendada ya no está `AGENDADA`.
- **Defensa en el marcado (F1 (b), DT-28).** `decidirMarcado`, con una sesión `AGENDADA`, recibe `usadas` y `cantidad`
  de la habilitación ya bloqueada y suma, después de `CLASE_CERRADA`, la decisión `SIN_CLASES_RESTANTES` si
  `usadas ≥ cantidad`. El servicio traduce el 23514 de `clases_recuperables_cantidad` o de `clases_recuperables_coherente`
  en el `UPDATE` de `usadas` al mismo 409, decidido por el nombre de la restricción y después del `ROLLBACK`, como el
  23505 de `YA_HABILITADAS`. `leerSesionesDelDia` ya filtra las habilitaciones `VIGENTE` (DT-26) y no cambia.
- **Semilla (F2).** La `fecha_limite` de la habilitación de ejemplo es el **último día de M+1** (DR-2), calculado con la
  función de `recuperables/dominio/meses.ts`, la misma que usa la regla `FECHA_LIMITE_NO_PERMITIDA`. El
  `generate_series` de la agendada va de hoy a `h.fecha_limite` y filtra
  `((d.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > ahora`, las ocurrencias cerradas y los días con otra
  sesión de la alumna. Entre los días que cumplen, la semilla conserva la preferencia por un día distinto de hoy
  (`ORDER BY (d = hoy)`) y después elige el primero.
- **Web (B1, DT-27).** `DialogoAgendar` muestra «Sin cupos» como información y no deshabilita el envío. Ante un 409
  `SIN_CUPO`, muestra el error en el campo de la clase e invalida la consulta de la oferta.

### Ronda 2 de la 018b y revisión

La ronda 2 (06/12/2026, `rondas.md`) no encontró fallas críticas ni altas. Sus dos fallas no cambian el código:

- **M1 (media), opción (b) del orquestador.** Recepción ve la agendada cancelada por un cierre como «Cancelada», sin el
  motivo: el detalle (criterio 24) no cambia. El motivo «Cierre del …» queda en `motivo_cancelacion` y en la auditoría.
  Se corrige el texto de «Casos límite» y «Riesgos aceptados» de `spec.md`. Mostrar el motivo en la ficha queda como
  deuda en `specs/backlog.md`.
- **B1 (baja).** Se aclara DT-26 y el criterio 25: la agendada de una habilitación no `VIGENTE` sigue ocupando su día y
  su lugar hasta que termina ese día. El código ya hace eso.

Correcciones que pidió la revisión, sin cambiar criterios ni pruebas protegidas:

- **I-1.** Quitar de `schema.prisma` la relación `alumno` de `RecuperacionAgendada`: en la base no hay llave de
  `recuperaciones_agendadas` a `alumnos` (el alumno lo garantiza la llave compuesta a `clases_recuperables`, criterio 19).
  No cambia la migración.
- **S-1.** Cuando la sesión es una agendada, el 409 `SIN_CLASES_RESTANTES` (criterio 43) lleva un mensaje propio que
  habla de las clases recuperables y no del plan. El código y `detalles` no cambian.
- **S-2.** Borrar `leerAlumnoDeLaAgendada`, que no se usa.
- **S-3.** El mapa del motivo del cierre (`FERIADO`, `MANTENIMIENTO`, `OTRO` y la fecha en `DD/MM/AAAA`) pasa a
  `recuperables/dominio`, como dice la sección anterior, con su prueba unitaria (los tres motivos y el largo de 30 a 36
  caracteres).
- **S-5.** La web pide la oferta solo con fechas entre hoy y la fecha límite de la habilitación; fuera de ese rango no
  llama a la API. La API sigue decidiendo (criterio 24: fuera de rango, oferta vacía).

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Dos tablas, `clases_recuperables` y `recuperaciones_agendadas`, como `CLASE_RECUPERABLE` y `RECUPERACION_AGENDADA` de 9.1. | Una sola tabla con la agenda dentro. | Una habilitación tiene varias agendadas, cada una con su estado y su asistencia. |
| DT-2. `estado` guardado solo `VIGENTE` y `ANULADA`; `VENCIDA` y `AGOTADA` se calculan al leer con hoy de Lima. | Tarea programada que marque `VENCIDA`. | Como el estado del plan (D10 de 004): nada que sincronizar ni vueltas que fallen; el vencimiento es exacto a medianoche de Lima. |
| DT-3. `usadas` guardado, con `CHECK 0 ≤ usadas ≤ cantidad` y un trigger que solo lo deja subir de uno en uno; lo suma la transacción del marcado. | Contar las agendadas asistidas al leer. | La base garantiza que nunca hay más usos que la cantidad (como `clases_usadas` en la 009). |
| DT-4. La agendada apunta a la asistencia (`asistencia_id`, como 9.1). | Columna `recuperacion_agendada_id` en `asistencias`. | La lista exacta de llaves de `asistencias` la fija una prueba protegida de la 009 (`tabla-modelo.test.ts`); así no cambia. |
| DT-5. La asistencia de una agendada es `RECUPERACION` (D-07), con una nueva versión de `asistencias_recuperacion_coherente`. | Un valor nuevo de `tipo_asistencia`. | D-07 fija los cuatro tipos y una prueba protegida de la 009 su lista exacta; `RECUPERACION` ya queda fuera de «una por día» (D-33). |
| DT-6. La asistencia y la falta de una agendada llevan `matricula_id` de la matrícula de origen. | La matrícula del día. | El alumno puede no tener matrícula del día (DR-8), y la clase que usa es de la matrícula de origen; `clases_usadas` no cambia. |
| DT-7. La ocupación de un mes suma el mayor número de agendadas en un mismo día del mes, desde hoy; la agenda decide por día. | Contar las agendadas solo al agendar. | Sin la otra dirección, una inscripción mensual podría llenar un día que ya tenía una recuperación (rompe RN-11). |
| DT-8. Orden de bloqueos: … `matriculas` → `clases_recuperables` → `recuperaciones_agendadas` → `clases_particulares` → `pagos` → `clases` → … | Habilitaciones después de `clases`. | El marcado toma la matrícula y después la habilitación; la agenda toma la habilitación y después la clase; sin ciclos. |
| DT-9. Rutas: `/api/alumnos/{id}/clases-recuperables`, `/api/clases-recuperables/{id}` (anulación, oferta, recuperaciones), `/api/recuperaciones-agendadas/{id}/cancelacion`, `/api/mi-panel/clases-recuperables`, `/api/mi-panel/recuperaciones-agendadas`, `/api/mi-horario/recuperaciones`. | Claves nuevas en la ficha, `miPanelSchema` o `miHorarioSchema`. | Esos esquemas son estrictos y los fijan pruebas protegidas de la 011 y la 012 (como DT-8 de 017). |
| DT-10. Claves opcionales `recuperables?` y `recuperacionAgendada?`, solo cuando corresponden. | `tipo` en todas las respuestas. | Las respuestas de hoy no cambian de claves (DT-9 de 017). |
| DT-11. En una asistencia agendada, `clases` es el contador de la habilitación (`usadas`, `cantidad`, `cantidad − usadas`). | `clases` de la matrícula del día. | Puede no haber matrícula y la web muestra «Le quedan X de Y recuperables» (HU-36: descuenta de las recuperables). |
| DT-12. Errores reutilizados donde ya significan lo mismo (`SIN_CUPO`, `HORARIO_NO_PERMITIDO`, `HORARIO_CERRADO`, `ALUMNO_INACTIVO`, `RECUPERACION_YA_EMPEZO`, `SIN_CLASES_RESTANTES`); nuevos solo los de la habilitación y la agenda. | Un código nuevo para el posterior sin lugar. | `CODIGOS_RECHAZO_ASISTENCIA` no cambia (su lista exacta es prueba protegida). |
| DT-13. Módulo nuevo `recuperables` con dominio puro; `asistencia` y `matriculas` importan de su `index.ts` o leen sus tablas en su propio SQL. | Dentro de `mensualidades` o `asistencia`. | Separa responsabilidades y evita ciclos (`recuperables` importa de `matriculas`, `clases`, `cierres` y `autenticacion`; nadie al revés salvo `asistencia`). |
| DT-14. Auditoría con entidad `clase_recuperable` para las cuatro acciones; el marcado no audita y el posterior sí (como la 009). | Entidad `recuperacion_agendada`. | El R13 agrupa las excepciones por habilitación. |
| DT-15. La agenda toma el consultivo compartido de cierres después de `bloquearActorVigente` (regla «Cierres» de 017) y la cancelación no. | Exclusivo. | Agendar programa una sesión con hora; cancelar no la crea. |
| DT-16. A la misma hora, P-1 elige normal incluida → recuperación de cierre → agendada. | La agendada primero. | La clase normal y la de cierre ya tienen su orden aprobado (P-1); la agendada la puso recepción y deja su unidad libre al terminar. |
| DT-17. Oferta de un día (`?fecha=`), no de un rango. | Rango de fechas. | La respuesta es pequeña y el cupo es por día. |
| DT-18. La habilitación se liga a la matrícula de origen con llave compuesta junto con el alumno, y el trigger comprueba `FINALIZADA` y las no usadas. | Solo en la API. | La base impide habilitar más de lo no usado aunque la escritura no pase por la API. |
| DT-19. Para saber el alumno de una habilitación o una agendada, se lee la fila sin bloquear antes de bloquear al alumno; la columna `alumno_id` no cambia nunca (trigger). | Bloquear primero la habilitación. | Respeta el orden `alumnos` → `clases_recuperables` (DT-8). |
| DT-20. `ALUMNO_CON_SESION_ESE_DIA` mira las matrículas `VIGENTE` y las `RESERVADA` que ocupan cupo del mes de D. | Solo las `VIGENTE`. | Como `ALUMNOS_CON_CLASE_ESE_DIA` de la 017: una renovación en verificación también es su horario. |
| DT-21. Formatos de la API de la 018a: `mes` y `mesOrigen` en `AAAA-MM`; `hoy`, `fechaLimite`, `desde`, `hasta` y `vencenEl` en `AAAA-MM-DD`; `autorizadoEn` y `anulacion.en` como instantes ISO. | Fechas como instantes. | Las fijan las pruebas protegidas de la 018a (T3 a T7); son las del resto de la API. |
| DT-22. `autorizado_en` es el instante de la app; `anulado_en` es max(ahora, `autorizado_en`). Anular una habilitación ya `ANULADA` devuelve la anulación original, sin otra auditoría. | 409 al anular dos veces. | Idempotencia de la escritura y reloj de la app por detrás, como F-1 de la 017a. |
| DT-23. Orden de los listados: la ficha, de la más nueva a la más vieja; el panel, por fecha límite ascendente y, en empate, por mes de origen. `mesAnterior` es nulo sin matrícula `VIGENTE` o `FINALIZADA` de M−1 (una `CANCELADA` no cuenta) y `habilitable` no mira la fecha límite. | Otro orden. | Lo fijan las pruebas protegidas de la 018a; lo que vence antes se ve primero. |
| DT-24. La fecha corta del escaneo va sin ceros a la izquierda, «5/1» y no «05/01», como en la 017 (`diaYMesCorto`): en el resultado y en el rechazo de `/panel/asistencia`. | Con ceros a la izquierda. | Lo pide el orquestador, como en la 017; lo fija la prueba de la web («vencen el 5/1» en `Recuperables.test.tsx`). |
| DT-25. La cancelación por cierre (criterio 35) vive en `recuperables/cancelar-por-cierre.ts`. No importa nada de `cierres` y `cierres.service.ts` la importa de ese archivo, no del `index.ts`. Recibe la `tx`, el cierre y el actor. | Escribir `recuperaciones_agendadas` con SQL propio dentro de `cierres`, o importar desde `recuperables/index.ts`. | La tabla y su auditoría son de `recuperables`. El `index.ts` importa `cierres` (DT-13), así que importarlo desde `cierres` armaría un ciclo. |
| DT-26 (decidida por el orquestador; la spec la dejaba para que la confirmara Bryan). La agendada de una habilitación no `VIGENTE` no es sesión: el marcado y el registro posterior responden lo de la 009 y la 017 sin ella, sin escribir, y la tarea no le registra falta. Aclaración de la ronda 2 (B1): deja de ser sesión solo para el marcado, el registro posterior y la falta; mientras siga `AGENDADA`, ocupa su día (una por día, criterio 25, y el índice `recuperaciones_agendadas_una_por_dia_key`) y su lugar en el aforo (criterio 21) hasta que termina ese día. | Tratarla como sesión y rechazarla con `SIN_CLASES_RESTANTES`; o (ronda 2) que anular la habilitación cancele sus agendadas `AGENDADA` sin asistencia. | Es lo que ya dicen las definiciones, el trigger del criterio 20 y el criterio 31, así que no se agrega otra excepción a P-1 ni a la falta. Después del criterio 35, la API solo llega a este caso con una agendada ya terminada (anular una habilitación exige que no aparte). |
| DT-27. La web de agendar no bloquea una clase por tener 0 cupos en la oferta que ya cargó: lo muestra como información y la API decide (`SIN_CUPO`, que invalida la oferta). | Deshabilitar «Agendar» con la oferta de la web. | Criterio 39: la web no decide. Una oferta vieja podía impedir tomar un lugar que se liberó (B1). |
| DT-28. En el marcado de una agendada, `SIN_CLASES_RESTANTES` se decide al final, después de `CLASE_CERRADA`, con `usadas ≥ cantidad`. Un 23514 de `clases_recuperables_cantidad` o de `clases_recuperables_coherente` en el `UPDATE` de `usadas` se traduce al mismo 409. | Ubicarlo en el lugar de `SIN_CLASES_RESTANTES` de la 009, o dejar que el 23514 salga como 500. | Es una defensa que la API no alcanza (criterio 43), así que no debe cambiar el orden aprobado de las demás validaciones. El 500 era F1. |
| DT-29. `hookTimeout` de 60 s en los proyectos `backend-integracion` y `backend-aislado` de `vitest.config.mts` (`539548d`). | Dejar los 10 s por defecto de vitest. | El `beforeAll` de `configuracion/mismo-trabajo-en-base` toma una instantánea de todas las tablas del negocio: tardó 9,6 s en la 018a y, con la tabla de la 018b, superaba los 10 s. No cambia ninguna aserción. |
| DT-30. `map:` en dos relaciones de `RecuperacionAgendada` en `schema.prisma` (`habilitacion` y `asistencia`), con los nombres reales de sus llaves en la migración `20261209120000_recuperaciones_agendadas` (`86d0c3d`). | Dejar que Prisma calcule los nombres. | PostgreSQL recorta a 63 caracteres los nombres de esas llaves y Prisma calculaba otro recorte: con `map:`, `migrate diff` contra la base de pruebas queda vacío. |

## Migraciones

- **018a:** `<marca>_clases_recuperables` (posterior a `20261207130000`). Sin migración de datos.
- **018b:** `<marca>_recuperaciones_agendadas` y `<marca>_asistencia_de_agendada` (posteriores a la de la 018a). La
  segunda hace `CREATE OR REPLACE FUNCTION` con el mismo nombre, `SECURITY INVOKER`, `search_path` fijo y
  `REVOKE ALL … FROM PUBLIC`; el trigger no se vuelve a crear. Reversibles a mano (comentado en cada una).
- **Ronda 1 de la 018b:** sin migración nueva ni migración de datos. La 018b no está en `main`, así que no hay agendadas
  en ocurrencias cerradas que cancelar. Una base de desarrollo que ya tenga alguna se arregla empezando de cero o
  cancelándola desde la ficha.

## Riesgos

- **Cambio de `contarOcupacion`:** lo usan seis flujos con pruebas protegidas de aforo. Sin agendadas el resultado es el
  mismo; con agendadas, las pruebas de concurrencia del criterio 22 cubren cada flujo. Si una prueba protegida anterior
  sembrara agendadas (no puede, la tabla es nueva), no cambia.
- **Rendimiento de la ocupación:** una consulta agrupada más por cada cálculo de cupo, con el índice
  `(academia_id, clase_id, fecha)`.
- **El marcado crece:** se arman sesiones sin matrícula del día. Las pruebas de la 009 y la 017 sin agendadas deben
  seguir iguales (criterios 18 y 42).
- **Datos de prueba del día 1:** el criterio 6 necesita sembrar la matrícula de M−1 `VIGENTE` y correr el cierre de mes
  con `RELOJ` fijo, como las pruebas de la 010b.
- **El registro de un cierre ahora bloquea filas (criterio 35).** Puede esperar a una cancelación manual o a una
  anulación de habilitación que tengan al alumno. Ninguna de las dos espera al consultivo de cierres, así que no hay
  ciclo. Las pruebas de concurrencia de la 017 no tienen agendadas y siguen iguales.
