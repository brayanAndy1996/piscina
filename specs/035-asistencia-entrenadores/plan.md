# 035 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, una migración (035a) y la semilla.
- `backend/src/modulos/asistencia-entrenadores/` (nuevo): controlador, `marcado.service.ts` (QR y a mano), `anulacion.service.ts`, `pendientes.service.ts` (seguidas y faltas), `dia.service.ts`, `qr.service.ts`, `lectura.ts`, `errores.ts` y
  `dominio/` (`bloque.ts`, `decision.ts`, `estado.ts`), puro y sin base de datos.
- `backend/src/modulos/`:
  - `asistencia/faltas.tarea.ts`: la vuelta llama también a los pendientes de entrenadores;
  - `usuarios/usuarios.service.ts`: QR al crear un entrenador; pendientes antes de desactivar;
  - `clases/clases.service.ts`: pendientes antes de un `PATCH` con `entrenadorId`, `activo` o vigencia;
  - `panel-entrenador/`: `GET /mi-horario/qr` (035a) y `/mi-asistencia` (035b);
  - `reportes/`: R6 en `acceso-asistencia.ts`, su servicio, su controlador y sus documentos (035b);
  - `caja/head-sin-ruta.ts`: suma `/asistencias-entrenadores` (el patrón de `/asistencias` no lo cubre).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.
- `packages/contratos/src/`: `asistencia-entrenadores.ts` (nuevo) y `reportes-asistencia.ts`. `carnet.ts` y `asistencia.ts` no cambian.
- `frontend/src/modulos/`: `asistencia` (el escáner elige la ruta; pestaña «Entrenadores»), `panel-entrenador` (tarjeta «Mi QR», «Mi asistencia») y `reportes`.
- `e2e/`: una prueba y su siembra (035b). `backend/carga/verificar-aislamiento.ts`: las tablas nuevas.

## Diseño

### 1. Sesiones, bloque y estado: una sola definición

`leerSesionesDeEntrenadores(tx, { desde, hasta, entrenadorId?, claseId? })` da las sesiones de un rango corto, con su titular, sus asistencias válidas, si a ese entrenador se le anuló una, su falta, si está cerrada y si tiene
alumnos. Usa `claseVigenteElDiaSql`, `recuperaciones_cierre` y los cierres vigentes. Para una fecha pasada suma las guardadas en `asistencias_entrenador` y `faltas_entrenador`, aunque la clase ya no sea de ese entrenador.

`dominio/bloque.ts` arma los bloques (sesiones y particulares no canceladas que encajan exactas) y marca las **seguidas**. `dominio/estado.ts` da el estado de cada sesión en un instante. Las usan el marcado, la tarea, el día y «Mi asistencia»:
no hay otra cuenta. La ventana y puntual o tarde salen de `asistencia/dominio/ventana.ts` y `llegada.ts`.

### 2. Marcar

Una transacción de la academia de la sesión:

1. Por QR, el entrenador se busca sin bloquear por `(academia_id, token)`; a mano, llega en el cuerpo.
2. `bloquearActorVigente(actor, { objetivoId: entrenador })`: las dos filas de `usuarios`, en una sentencia. Ordena las marcas del mismo entrenador y su desactivación. El 401 gana a todo.
3. Por QR, se relee el token: si cambió, 404. El objetivo debe ser `ENTRENADOR`.
4. `bloquearCierresCompartido` → la clave → «ahora» → sesiones, tolerancia y particulares → decisión pura → `INSERT` (y auditoría si es a mano).

La regeneración también toma la fila del entrenador, así que el paso 3 ve el token confirmado. Dos entrenadores sobre la misma sesión se ordenan con el único parcial: el que choca se revierte, vuelve a decidir una vez y responde 409, como en
`marcado.service.ts` de la 009.

`continuaHasta` es el fin de la última seguida del bloque. Es informativo: lo que vale se resuelve al terminar cada clase.

### 3. Pendientes: seguidas y faltas

`registrarPendientes(academiaId, ahora)`, una transacción por academia: consultivo `faltas-entrenadores:{academia}` → `bloquearCierresCompartido` → sesiones de ayer y hoy ya terminadas, por entrenador y hora. Para cada una sin asistencia válida del titular:

- si es seguida, `INSERT` de la asistencia con la llegada, el método, el motivo y quién registró la marca de origen, `continua_de` y sin clave;
- si no, y cumple el criterio 17, `INSERT` de la falta.

Los dos con `ON CONFLICT DO NOTHING`. Se recorre en orden de hora: la de las 18:00 se resuelve antes que la de las 19:00. Un registro a mano simultáneo puede dejar falta y asistencia: es correcto, porque la falta se lee como cubierta.

La tarea usa `pg_try_advisory_xact_lock` (si otra instancia lo tiene, se salta la academia). El `PATCH` de una clase y la desactivación lo **esperan**, en una transacción previa a la suya: así no mezclan sus bloqueos con los de `clases` y
`usuarios`. Si esa vuelta falla, se registra el error y el cambio sigue.

### 4. Anular

`bloquearActorVigente` con el entrenador de la asistencia como objetivo (leído antes, sin bloquear) → la asistencia `FOR UPDATE` → fecha → `UPDATE` de la anulación → si la sesión terminó y la asistencia era de titular, su falta con las reglas del 17 →
auditoría.

### 5. R6 y «Mi asistencia»

`leerRegistrosDeEntrenadores(tx, rango, entrenadorId?)` lee las dos tablas, no la definición de sesión: por eso reasignar una clase no cambia el pasado. Excluye anuladas, faltas cubiertas, sesiones sin terminar y las que cruzan un cierre
vigente. Las particulares salen de `leerClasesDelRango` (016), la misma de R10. «Mi asistencia» usa la misma lectura con el id de la sesión y quita quién reemplazó.

R6 es una entrada más del catálogo de la 034: `REQUISITOS_DE_REPORTE` con `soloConTodo: true` y sin permiso del dato.

### 6. Web

El escáner no cambia de aspecto ni de foco. `leerQr` mira el prefijo y elige la llamada; el antirrebote de 5 segundos y el reintento con la misma clave son los de hoy. El contenido del QR no se guarda en ningún lado. «Mi QR» se dibuja con `qrcode`
y `OPCIONES_QR`, como el carnet.

### 7. Orden de bloqueos

`usuarios` (actor y entrenador) → consultivo de cierres → `asistencias_entrenador`. No se toma `alumnos`, `matriculas`, `cupos_por_hora` ni `clases`, salvo el `KEY SHARE` de las llaves foráneas. El consultivo de pendientes va antes que el de cierres y
nadie más toma los dos.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tabla `qr_entrenadores` | Columnas en `usuarios` | `usuarios` se lee en todo el sistema: una lectura de más filtraría el token. Tampoco cambian sus privilegios ni sus pruebas |
| **DT-2.** Prefijo `AQE1:` y ruta propia | Que `/asistencias/qr` reconozca a los dos | Su respuesta estricta lleva alumno y mensualidad; cambiarla toca decenas de pruebas protegidas y el camino más usado de recepción |
| DT-2 | `AQ2:` | La prueba protegida de la 009 lo usa como ejemplo de QR inválido |
| **DT-3.** Seguidas al terminar cada clase | Guardar todo el bloque al leer | Un cierre, un reemplazo o un cambio de entrenador dejaría asistencias futuras falsas que alguien tendría que anular |
| DT-3 | Calcularlas siempre al leer | Si después cambia la clase, cambiaría el pasado |
| **DT-4.** Falta que solo se inserta | `cubierta_en` y `reemplazada_por` en la fila | Al anular habría que deshacerlos; calcularlo no se desincroniza |
| **DT-5.** Permisos que ya existen | `VER_MI_QR` o `MARCAR_ENTRENADORES` | Son las mismas celdas; obligaría a cambiar las pruebas que cuentan 29 filas |
| **DT-6.** Dentro de la tarea `faltas` | Otra tarea programada | La prueba protegida de la 009 fija las tres tareas; el horario es el mismo |
| **DT-7.** Pendientes en una transacción previa | Dentro del `PATCH` o de la desactivación | Las llaves foráneas tomarían `usuarios` después de `clases`, al revés de la desactivación: `40P01` |
| DT-7 | Una columna «entrenador desde» en `clases` | No guarda quién era el anterior, que es de quien es la falta |
| **DT-8.** R6 lee lo registrado | Recalcular las sesiones del periodo | No hay historial de entrenadores por clase (012, DR-4) |

## Migraciones

1. `<marca>_asistencia_entrenadores` (035a), con fecha posterior a la última de `main` (`20261228120100_clases_extra`):
   - tipo `tipo_asistencia_entrenador`; las tres tablas, sus llaves compuestas y CHECK;
   - únicos `asistencias_entrenador_una_por_sesion_key` y `asistencias_entrenador_una_por_hora_key`, parciales (`WHERE anulada_en IS NULL`); `asistencias_entrenador_clave_key`; `faltas_entrenador_una_por_sesion_key`; índices por
     `(academia_id, fecha)` y `(academia_id, entrenador_id, fecha)`;
   - trigger `asistencias_entrenador_se_anula_una_vez` (`SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`);
   - RLS, políticas y privilegios;
   - un QR para cada entrenador que ya existe, academia por academia con su contexto, como en `carnet_qr` (sin él, la RLS forzada no dejaría ver ninguna fila y no habría error).

La 035b no trae migraciones. No hay paquetes ni variables nuevas.

## Riesgos

- **Pruebas protegidas que comparan todas las tablas.** Un `PATCH` de clase o una desactivación rechazados ahora pueden dejar una falta de entrenador si había una sesión terminada con alumnos. No se vio ninguna que lo compare así, pero no se ejecutaron.
  Si aparece, se avisa antes de tocarla.
- **Cuentas creadas sin pasar por el servicio** (semilla y sembradores): sin QR hasta regenerarlo. «Mi QR» lo dice; la semilla lo crea.
- **«Con alumnos» se calcula en cada vuelta para toda la academia.** Se mide con la carga de la 026, también sin estadísticas (como F5 de la 045b), junto con el día y R6 de 12 meses.
- **12 meses de R6 sin filtro** pueden pasar de 5 000 registros en una academia grande: 422 con el mensaje de siempre, y se descarga por partes.
- **Cruce con la 045b y la 036.** La 035 empieza con la 045b en `main`. La 036 leerá las tres acciones nuevas de auditoría.
