# Rondas adversariales: 018 · Clases recuperables y agenda de recuperación

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

## Entrega 018a · Ronda 1

- **Fecha:** 05/12/2026
- **Código atacado:** hasta `9927bb8` (backend de la 018a: migración `clases_recuperables` con sus triggers, RLS y
  privilegios; módulo `recuperables` con el panel del alumno y el escaneo; semilla; commits `644ab6b`, `2eec757` y
  `2ad2e2f`). La web (`e74de0a`) y el E2E (`c88accc`) llegaron después y no se atacaron en esta ronda.
- **Qué se atacó:** la base, con escrituras directas como el rol de la app sobre la matrícula de origen y sobre la
  habilitación; la semilla (dos ejecuciones y los endpoints de la alumna de ejemplo); el escaneo (reintento con la misma
  clave, seis escaneos a la vez, escaneo mientras se habilita o se anula, escaneo de un alumno inactivo); la concurrencia
  sin retenciones (habilitar diez veces a la vez, la misma clave para dos alumnos y con cuerpos distintos, anular y
  habilitar a la vez, habilitar contra el cierre de mes); las fechas en Lima con el proceso en `TZ=Asia/Tokyo` y
  `TZ=Pacific/Pago_Pago` (cambios de mes y de año, 29/02/2028, vencimiento a medianoche); las entradas (motivos con
  emojis, fechas fuera de rango, `cantidad`, ids en mayúsculas, `__proto__`); y la revisión del código de bloqueos, RLS,
  privilegios, panel y auditoría.
- **Resultado:** sin fallas críticas ni altas, así que no abre otra ronda (D-31). Quedan confirmadas una falla media
  (M-1) y dos bajas (B-1 y B-2). B-1 se corrige en esta entrega (`9e30700`); M-1 y B-2 quedan como deuda en
  `specs/backlog.md`. La sospecha para la 018b se avisa a Bryan antes de esa entrega.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| M-1 | media (confirmada) | Con una habilitación `VIGENTE` de 4 clases, el rol de la app podía escribir `clases_usadas` y `estado` de la matrícula de origen: una matrícula `FINALIZADA` con 8 de 12 usadas quedó con 12 usadas y `VIGENTE`, y el marcado podría gastar sus 4 clases además de las recuperables. El rol de la app no puede cambiar `clases_totales` (42501), pero sí esas dos columnas. Ninguna ruta de la API lo hace; aun así rompe la defensa en la base de DT-18 («la base impide habilitar más de lo no usado»). | Deuda en `specs/backlog.md`. Propuesta: un trigger en `matriculas` que rechace con 23514 cambiar el estado de una `FINALIZADA` o su `clases_usadas`, o al menos mientras tenga una habilitación `VIGENTE`; si es demasiado, documentarlo como riesgo aceptado. |
| B-1 | baja (confirmada) | La alumna de la semilla quedaba `ALUMNO_ACTIVO` sin matrícula del mes en curso: `GET /api/mensualidades` la mostraba `VENCIDO`, y el cierre de mes la iba a pasar a `ALUMNO_VENCIDO`. | Se corrige en esta entrega (`9e30700`): la semilla la deja `ALUMNO_VENCIDO`, el caso típico de DR-8, y se ajusta su prueba de la semilla (no protegida). |
| B-2 | baja (confirmada) | Escanear el QR de un alumno `INACTIVO` con una habilitación `VIGENTE` responde 409 `ALUMNO_INACTIVO` con `detalles.recuperables`: recepción ve «Recuperables: 2» de un alumno que no puede usarlas (DR-8). No descuenta nada. | Deuda en `specs/backlog.md`. Propuesta: omitir la clave `recuperables` con ese código. |
| Sospecha | baja (no es falla de la 018a) | Una habilitación `VIGENTE` cuya fecha límite ya pasó (`VENCIDA`) sigue dando `YA_HABILITADAS` para su matrícula, y para habilitar otra hay que anularla. Cuando haya usos (018b), anular responde `RECUPERABLES_CON_USO`, así que las no usadas de ese mes ya no se pueden habilitar. Es coherente con DR-4. | Aviso para la 018b: Bryan debe saberlo antes de aprobarla. |

- **Sin fallas en:** la suite protegida de `backend/test/integracion/recuperables/` (12 archivos, 326 pruebas) con
  `TZ=Asia/Tokyo` y `TZ=Pacific/Pago_Pago`; las fechas del dominio en esas zonas; la concurrencia sin retenciones (sin
  500 ni `40P01`, una sola habilitación `VIGENTE` por matrícula, auditoría cuadrada); el escaneo (el reintento con la
  misma clave responde 200 `repetida` sin descontar, `usadas` no cambia al marcar, el entrenador no registra
  asistencia); las entradas; y el código de bloqueos (`bloquearActorVigente` con `FOR SHARE`), RLS y privilegios
  (`PRIVILEGIOS_APP` y `rol-app.mjs` coinciden), el trigger, que no depende de la zona de la sesión, el panel, que
  identifica al alumno por `usuario_id` de la sesión, y la auditoría (IP y motivo, sin DNI).
- **No cubierto de forma explícita:** ataques de aislamiento entre academias y entre alumnos. El informe registra la
  revisión de la RLS, de los privilegios y del panel, pero no pruebas dirigidas a otra academia ni a otro alumno.
- **Siguiente:** sin ronda 2 (D-31). M-1 y B-2 pasan a `specs/backlog.md` con su propuesta. La sospecha se trae a la
  018b. Las pruebas de reproducción del adversarial están fuera del repositorio y no se commitean.
