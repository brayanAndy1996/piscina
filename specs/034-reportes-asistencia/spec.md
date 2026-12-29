# 034 · Reportes de asistencia y mensualidades

- **Historias y requerimientos:** HU-30 (reportes de asistencia general y por alumno; «por profesor» es R6, que va en la 035);
  HU-31 (mensualidades con filtros de estado, plan, nivel, horario y mes); sección 10 (R4, R5, R7, R10, R11, R13 y R15:
  «todos los reportes son exportables a Excel y PDF y tienen filtros por rango de fechas»); sección 2.1 (matriz: «Ver
  reportes de asistencia»: administrador y secretaria sí, entrenador «sus clases», alumno «propia»); RN-06, RN-14 a RN-16;
  RNF-05 y Ley 29733; RNF-11. D-11, D-14, D-16, D-23, D-29, D-33, D-35, D-40 y **D-42** (puntos 1, 2, 3 y 7).
- **Reutiliza, sin cambiar su comportamiento:** la base de la [033](../033-reportes-dinero/spec.md) (acceso, rango, tope de
  filas, exportación a Excel y PDF, cola, descarga); [009b](../009-asistencia/spec.md) (asistencia del mes de un alumno);
  [010b](../010-mensualidades/spec.md) (estado de la mensualidad y listado); [012](../012-panel-entrenador/spec.md) (clases
  del entrenador, DR-2 a DR-4); [016](../016-clases-particulares/spec.md); [017](../017-dias-cierre-recuperacion/spec.md);
  [018](../018-clases-recuperables/spec.md); [020](../020-asistencia-otro-horario/spec.md); [032](../032-dashboard/spec.md)
  (alumno activo, por vencer, ocupación).
- **Ruta crítica:** en parte. Son críticos los permisos y el alcance (la secretaria, el entrenador solo sus clases, el alumno
  y el Superadmin nada), el aislamiento entre academias y entre alumnos, los datos de menores y médicos en las respuestas y
  en los archivos, y que las cifras cuadren con la asistencia, las mensualidades, el dashboard y la ocupación. Los reportes
  como tales están fuera de la ruta crítica según `CLAUDE.md`.
- **Entregas (D-31):** **034a**, R4, R5, R7, la vista del entrenador y las opciones (criterios 1 a 22 y 31 a 40 para esos
  reportes); **034b**, R10, R11, R13 y R15 (criterios 23 a 30, y 1 a 6, 9, 11 a 14 y 31 a 40 para esos cuatro). Cada entrega
  tiene su PR y hasta 3 rondas de ataque.
- **Estado:** aprobada (21/12/2026). Bryan aprobó las dos entregas (034a y 034b) y las propuestas de P1 a P7. **034a**
  unida a `main` (PR #72). **034b** implementada, revisada y probada, pendiente de unir (ronda 1 del ataque sin fallas
  críticas ni altas: `rondas.md`). La suite está en verde salvo tres pruebas de volumen de la 033 que responden 500 en el
  contenedor de la nube (deuda (g) de la 034b en `specs/backlog.md`).

## Objetivo

El administrador necesita ver cómo se usa la academia: cuántos alumnos asisten a cada clase y qué tan llena está, la
asistencia de un alumno mes a mes, quién está al día o vencido, las clases particulares, la ocupación frente al aforo, las
excepciones que se autorizaron y los días de cierre con sus recuperaciones. La secretaria necesita los de asistencia y el de
mensualidades, y el entrenador, la asistencia de sus clases desde su panel. Esta historia suma siete reportes a la pantalla
«Reportes» de la 033, con la misma exportación a Excel y PDF, y una vista «Asistencia de mis clases» para el entrenador. Las
cifras cuadran con la ficha del alumno, el listado de mensualidades, el dashboard y la ocupación de las clases.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Permisos y alcance (1 a 3, 7, 33 y 34):** la matriz da `TODO` a la secretaria en «Ver reportes de asistencia», pero R10,
  R11, R13 y R15 muestran datos de pantallas solo del administrador (P1); el entrenador solo ve sus clases (2.1, D-42 punto
  2); el alumno y el Superadmin, nada aquí (D-14, D-29). Un error deja ver a quien no debe.
- **Aislamiento entre academias (4 a 6):** son lecturas de rangos largos y agregados; un filtro olvidado mezclaría otra
  academia sin que nadie lo note (D-23).
- **Aislamiento entre alumnos (8):** R5 es la asistencia de una persona, muchas veces un menor; un id cambiado no puede traer
  ni mezclar la de otro.
- **Datos sensibles (9 y 33):** los archivos salen de la academia; no pueden llevar DNI, datos médicos, del apoderado ni de
  contacto (RNF-05, Ley 29733).
- **Cifras que cuadran (17, 20, 22 y 26):** si la asistencia, las mensualidades o la ocupación no cuadran con la ficha, el
  listado y el dashboard, la academia deja de confiar en el sistema.
- **Archivos (32 y 33):** el archivo dice lo mismo que el JSON, con el alcance vigente al recibir el turno.

Llevan _(prueba obligatoria)_, sin ser críticos: 10 a 16, 18, 19, 21, 23 a 25, 27 a 31 (cálculos, rangos y formatos) y 35
a 39 (web). El 40 (documentación) lo verifica el revisor.

## Definiciones

Se reutilizan, sin copiarlas, las de la [033](../033-reportes-dinero/spec.md#definiciones) (hoy, rango, tope de filas, filas
de detalle), la [032](../032-dashboard/spec.md#definiciones) (mensualidad de M pagada, alumno activo, alumno por vencer,
clase del dashboard, ocupación y cupos libres de una clase) y la [012](../012-panel-entrenador/spec.md#definiciones) (clases
del entrenador: `activo` y con su `entrenador_id`, la asignación de ahora, DR-4). Además:

- **M:** el mes de hoy en Lima (`AAAA-MM`).
- **Alcance de asistencia:** la celda del rol en `MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA`: `TODO` (administrador y
  secretaria), `SUS_CLASES` (entrenador), `PROPIO` (alumno) o ninguna. En estas rutas solo valen `TODO` y `SUS_CLASES`.
- **Permiso del dato:** el permiso de la pantalla de la que sale cada reporte (tabla del criterio 1): el reporte exige
  además que el rol lo tenga (`puede`).
- **Asistencia de clase:** una fila de `asistencias` con `clase_id` (tipo `NORMAL`, `RECUPERACION` o `FUERA_HORARIO`); las
  `PARTICULAR` no tienen clase y van solo en R10 (P4). Su día es `asistencias.fecha` (la fecha de Lima de la llegada, 009)
  y su puntualidad, la guardada (`estado_llegada`, D-11).
- **Falta:** una fila de `inasistencias` sin cubrir (`asistencia_id` nulo). Una falta cubierta ya es una asistencia.
- **Sesión:** un par (clase, fecha) con al menos una asistencia de clase o una falta (DT-6). Es **de recuperación de cierre**
  si ese día la clase tiene una recuperación vigente (`recuperaciones_cierre`, 017b): sus horas son las de la recuperación;
  si no, es **normal**, con las horas de la clase. En una sesión normal cuentan las asistencias `NORMAL`, las `FUERA_HORARIO`
  (vino de otro horario, 020) y las `RECUPERACION` de una recuperación agendada (018b); en una de recuperación de cierre,
  las `RECUPERACION` (P4).
- **Porcentaje de ocupación de una sesión:** asistentes × 100 ÷ aforo de la clase (el aforo de ahora), con `Decimal`,
  redondeado a un decimal (mitad hacia arriba) y como texto (`"45.0"`). De varias sesiones: suma de asistentes × 100 ÷ suma
  de aforos (P3).
- **Excepción (R13):** una clase recuperable otorgada (018a), una recuperación agendada (018b), una asistencia autorizada en
  otro horario (020) o un ajuste del monto de una matrícula (007). Su **fecha** es la de Lima del acto: `autorizado_en`,
  `agendada_en`, `llegada_en` o la de la auditoría `MATRICULA_MONTO_AJUSTADO` (P6).

## Criterios de aceptación

Vocabulario: A y B son dos academias activas; AD es un administrador de A; S una secretaria de A; E1 y E2 entrenadores de A
(E1 con las clases c1 y c2; E2 con c3); AL un alumno de A; ADB un administrador de B. «Un reporte» es cualquiera de las
rutas de la tabla del criterio 1, en JSON o en sus exportaciones (`/xlsx` y `/pdf`), salvo que el criterio diga otra cosa.

### A. Acceso, alcance y aislamiento (034a, y 034b para sus reportes)

1. **Quién ve cada reporte.** Con `GET`:

   | Reporte | Ruta (`/api/reportes/…`) | Permiso del dato | AD | S | E | AL |
   | --- | --- | --- | --- | --- | --- | --- |
   | R4 Asistencia general | `asistencia-general` | — | todo | todo | sus clases (7) | 403 |
   | R5 Asistencia por alumno | `asistencia-alumno` | — | todo | todo | 403 | 403 |
   | R7 Mensualidades | `mensualidades` | `REGISTRAR_INSCRIPCION_Y_COBRO` | todo | todo | 403 | 403 |
   | R10 Clases particulares | `clases-particulares` | `AUTORIZAR_CLASES_PARTICULARES` | todo | 403 | 403 | 403 |
   | R11 Ocupación de aforo | `ocupacion-aforo` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | todo | 403 | 403 | 403 |
   | R13 Excepciones | `excepciones` | `AJUSTAR_MONTO_COBRO` | todo | 403 | 403 | 403 |
   | R15 Cierres y recuperaciones | `cierres-recuperaciones` | `REGISTRAR_DIAS_CIERRE` | todo | 403 | 403 | 403 |
   | Opciones | `opciones-asistencia` | — | criterio 34 | criterio 34 | criterio 34 | 403 |

   Cada reporte tiene además `/{ruta}/xlsx` y `/{ruta}/pdf`, con las mismas reglas. Sin sesión, o solo con la cookie del
   Superadmin (`aq_plataforma`), 401 `NO_AUTENTICADO`; con la academia suspendida, 403 `ACADEMIA_SUSPENDIDA`; con el cambio
   de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`. El alumno sigue viendo su asistencia en su panel (011) y el
   entrenador la de sus alumnos en su ficha (012), sin cambios. _(crítico)_ (2.1, D-42 punto 2, D-29, D-14; P1)
2. **Orden de las comprobaciones.** Sesión → academia activa → cambio obligatorio → permiso `VER_REPORTES_ASISTENCIA` →
   alcance (`TODO`, o `SUS_CLASES` solo en R4 y las opciones) → permiso del dato → parámetros → entrenador propio (criterio 7)
   → lectura. Un 403 va antes que un 400 aunque la dirección traiga parámetros inválidos, y ninguna respuesta de error lee
   asistencias, matrículas, clases ni alumnos. `HEAD` responde 404, y `POST`, `PUT`, `PATCH` y `DELETE`, 404, como una ruta
   que no existe. Todas las respuestas, también las de error y las de archivo, llevan `Cache-Control: no-store`. Ningún
   reporte escribe, audita ni toma bloqueos de filas. _(crítico)_
3. **El alcance sale de la matriz.** Las rutas deciden con la celda de `VER_REPORTES_ASISTENCIA` y con `puede(rol, permiso
   del dato)`, no con el nombre del rol: `PROPIO`, una celda vacía o la falta del permiso del dato responden 403
   `SIN_PERMISO`. `MATRIZ_PERMISOS` no cambia. _(crítico)_ (DT-2)
4. **La academia sale de la sesión.** Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`, un
   parámetro inventado, uno repetido o uno con forma inválida responden 400 `SOLICITUD_INVALIDA` con el campo, sin leer
   nada. _(crítico)_ (D-23)
5. **Cada academia ve solo lo suyo.** Con A y B sembradas de modo que cada cifra de B sea distinta de cero y de la de A
   (asistencias de los cuatro tipos, faltas, matrículas en los cuatro estados de la mensualidad, clases particulares,
   recuperables, recuperaciones, ajustes de monto, cierres con recuperación), AD recibe solo cifras y filas de A y ADB solo
   las de B, en JSON y en los archivos. Un `claseId`, `entrenadorId` o `planId` de B usado por AD da el reporte de A con ese
   filtro: sin filas y en cero, igual que un id que no existe. Un `alumnoId` de B en R5 responde lo mismo que uno que no
   existe (criterio 8). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD. _(crítico)_ (D-23)
6. **Dos capas: filtro y RLS.** Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con el
   rol de la API (RLS forzada); cada tabla de cada consulta (también en `JOIN`, subconsultas y lecturas reutilizadas de
   otros módulos) lleva `academia_id = tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una
   transacción abierta para A cuyo `academiaId` se cambió a B, no devuelven ninguna fila de B. Ninguna lectura usa el cliente
   del dueño de la base ni `$queryRawUnsafe`. _(crítico)_ (D-23)
7. **El entrenador solo ve sus clases (R4).** Con asistencias y faltas en c1, c2 y c3 en el rango:
   - a) E1 solo recibe sesiones, cifras y filas de c1 y c2 (sus clases de ahora, DR-4), en JSON y en los archivos; nada de c3;
   - b) si el administrador reasigna c3 a E1, la lectura siguiente de E1 trae c3 con su historia anterior, y E2 deja de
     verla (DR-4); una clase de E1 desactivada deja de salirle;
   - c) un `claseId` que no es de sus clases (c3, de B, inventado) da 200 sin filas y en cero, igual para todos;
   - d) `entrenadorId` igual a su propio id (en minúsculas, MAYÚSCULAS o mezclado) da lo mismo que sin el filtro; cualquier
     otro, de A, de B o inventado, 403 `SIN_PERMISO` antes de leer, el mismo para todos;
   - e) la respuesta no lleva nombres de alumnos (criterio 15).

   _(crítico)_ (2.1 «sus clases», D-42 punto 2, 012 DR-2 a DR-4; P2)
8. **R5 es de un solo alumno.** `alumnoId` es obligatorio. Uno que no es UUID, que no existe, que es de B o que es de un
   `CLIENTE` responde el mismo 404 `NO_ENCONTRADO` de la 009b (`alumnoNoEncontrado`), sin leer su asistencia ni decir por qué. Con AL1 y AL2
   de A en la misma clase y los mismos días, R5 de AL1 no trae ningún registro, cifra ni nombre de AL2, en JSON ni en los
   archivos; cambiar solo el `alumnoId` cambia a la persona, nunca mezcla las dos. _(crítico)_ (RNF-05, D-14)
9. **Sin datos sensibles.** Las respuestas cumplen su esquema estricto (sección «Contrato»). De un alumno o cliente solo
   llevan nombres y apellidos (y en R5, su nivel y estado); de una persona del personal, nombres y apellidos. No llevan DNI,
   fecha de nacimiento, edad, sexo, correo, teléfono, dirección, colegio, foto, datos médicos ni el «aviso médico», datos del
   apoderado, contacto de emergencia, IP, token del QR ni de seguimiento, ni el motivo de un registro posterior de asistencia.
   _(crítico)_ (RNF-05, Ley 29733, D-35)
10. **La 033 no cambia.** Las rutas, contratos y respuestas de R1, R2, R3, R8, R9, R14 y `GET /api/reportes/opciones` (su
    lista `reportes` sigue siendo de reportes de dinero) quedan iguales; sus pruebas protegidas pasan sin tocarlas. _(prueba
    obligatoria)_ (DT-1, DT-4)

### B. Reglas comunes

11. **Periodo de cada reporte.** Como el criterio 10 de la 033 (`desde` y `hasta` opcionales, `AAAA-MM-DD`; sin `hasta`, hoy;
    sin `desde`, el día 1 del mes de `hasta`; tope de 12 meses; anterior a `2000-01-01` o inexistente, 400), con estas
    diferencias:
    - a) **R5:** meses `AAAA-MM`, como R14 de la 033 (sin `hasta`, M; sin `desde`, igual a `hasta`; como mucho 12 contando
      los dos; posterior a M, 400) (DT-9);
    - b) **R7:** un solo `mes` `AAAA-MM` (sin él, M; posterior a M o anterior a `2000-01`, 400), como el listado (DT-11);
    - c) **R11:** sin periodo: siempre M; cualquier `mes`, `desde` o `hasta` es 400 (P5);
    - d) **R10 y R15:** `hasta` puede ser futuro (se programan clases y cierres), como mucho hoy + 12 meses − 1 día; sin
      `hasta`, el último día del mes de hoy (DT-12).

    La respuesta trae siempre el periodo aplicado. _(prueba obligatoria)_ (D-42 punto 7, sección 10)
12. **Fechas en Lima.** Todo «hoy», M, el día de cada registro y de cada acto se calculan en America/Lima, también con el
    proceso en `TZ=Asia/Tokyo` y en `TZ=UTC`. Casos:
    - a) una asistencia de la clase de 19:00 a 20:00 del 31/12/2026 marcada a las 19:55 de Lima (00:55 UTC del 01/01/2027)
      es del 31/12 en R4 y de `2026-12` en R5; su falta, registrada por la tarea después de las 20:00, también es del 31/12;
    - b) con «ahora» el 01/01/2027 a las 00:00 de Lima, M es `2027-01`, R7 sin `mes` es enero y R11 cuenta enero;
    - c) una recuperable otorgada el 31/01/2027 a las 23:30 de Lima (04:30 UTC del 01/02) es del 31/01 en R13;
    - d) las horas que se muestran (`horaInicio`, `horaFin`, `horaLlegada`, `hora`) son de Lima.

    _(prueba obligatoria)_
13. **Lo común de la 033.** Valen para estos reportes los criterios 12 (tope de 5 000 filas de detalle con 422), 13 (periodo
    sin datos: 200 en cero, y el archivo con «Sin datos en el periodo»), 14 (una sola transacción `REPEATABLE READ`, sin
    bloqueos: con otra transacción que tiene bloqueada una clase con `bloquearClasesParaCupo` y una matrícula, el reporte
    responde sin esperar) y 15 (respuesta común con `reporte`, `desde`, `hasta`, `generadoEn`, `alcance` y `filtros`; un filtro
    que no existe en la academia no se devuelve) de la 033. Aquí `alcance` es `TODO` o `SUS_CLASES`. Las filas de detalle son
    las sesiones de R4, los registros de R5, los alumnos de R7, las clases de R10 y de R11, las excepciones de R13 y las
    clases afectadas de R15. _(prueba obligatoria)_
14. **Lo guardado manda.** Puntual o tarde es lo que se guardó al marcar: cambiar la tolerancia (D-11) no cambia un reporte
    de días pasados. El aforo, el nivel, las horas y el entrenador de una clase son los de ahora (no hay historial, 012 DR-4):
    cambiar el aforo de c1 cambia el porcentaje de sus sesiones pasadas. _(prueba obligatoria)_

### C. R4 · Asistencia general (034a)

15. **Sesiones.** `sesiones` lista las sesiones del rango de las clases que cumplen los filtros (`claseId`, `nivel`,
    `horaInicio` `HH:MM` y `entrenadorId`, todos de la clase), ordenadas por fecha, hora de inicio, nivel e id de la clase,
    cada una con `fecha`, `tipo` (`NORMAL` o `RECUPERACION_CIERRE`), `clase` (`id`, `nivel`, `diaSemana`, `horaInicio`,
    `horaFin` de la clase), `horaInicio` y `horaFin` (las de la sesión), `entrenador`, `aforo`, `asistentes`, `puntuales`,
    `tardes`, `deOtroHorario` (las `FUERA_HORARIO`), `recuperando` (las `RECUPERACION`), `faltas` y `porcentajeOcupacion`.
    `asistentes` = `puntuales` + `tardes`. No lleva nombres de alumnos. Una clase sin ninguna sesión en el rango no aparece.
    _(prueba obligatoria)_ (sección 10, P3, P4)
16. **Por clase y totales.** `porClase` trae una fila por clase con sesiones (en el orden de la grilla: día, hora, nivel e
    id), con `clase`, `entrenador`, `aforo`, `sesiones` (cantidad) y las sumas de `asistentes`, `puntuales`, `tardes`,
    `deOtroHorario`, `recuperando` y `faltas`, `promedioPorSesion` (asistentes ÷ sesiones, un decimal, texto) y
    `porcentajeOcupacion` (definición). `totales` trae lo mismo de todas las sesiones. Ejemplo: c1 de aforo 20 con dos
    sesiones de 15 y 9 asistentes da 75.0 % y 45.0 %, `promedioPorSesion` `"12.0"` y 60.0 % de la clase (24 × 100 ÷ 40).
    _(prueba obligatoria)_ (sección 10, P3)
17. **Cuadra con la asistencia.** En el mismo instante y sin filtros, para A:
    - a) `totales.asistentes` es el número de asistencias de clase de A con fecha en el rango, y `totales.faltas`, el de
      faltas sin cubrir;
    - b) una falta que se cubre con un registro posterior (D-16) deja de contar como falta y pasa a contar como asistencia de
      la misma sesión, sin duplicarse;
    - c) para cada alumno y mes, sus asistencias y faltas en las sesiones de R4 son los `registros` de su R5 (y de `GET
      /api/alumnos/{id}/asistencias?mes=`, 009b) en esas clases: ni de más ni de menos;
    - d) una asistencia `PARTICULAR` no entra en R4; una recuperación de cierre (017b) es su propia sesión en la fecha de la
      recuperación; una asistencia en otro horario cuenta en la clase a la que vino; una recuperación agendada, en la clase
      donde recuperó.

    _(crítico)_ (RN-14, RN-16, D-33, 009, 017b, 018b, 020)
18. **Filtros y hoy.** Los filtros se combinan con «y». `horaInicio` deja todas las clases que empiezan a esa hora (por
    ejemplo, todas las de 19:00); uno que no es `HH:MM` es 400. Con `hasta` igual a hoy, las sesiones de hoy salen con lo
    registrado hasta ese instante (las faltas aparecen cuando la tarea las registra al terminar la clase). _(prueba
    obligatoria)_

### D. R5 · Asistencia por alumno (034a)

19. **Mes por mes.** Con `alumnoId` y el periodo de meses, la respuesta trae `alumno` (`nombres`, `apellidos`, `nivel` y
    `estado`) y `meses`: uno por cada mes del periodo, en orden, con `mes`, `matricula` (`clasesTotales`, `clasesUsadas`,
    `clasesRestantes` de la matrícula `VIGENTE` o `FINALIZADA` del mes, o `null`), `registros` (cada asistencia con fecha,
    horas de la clase, hora de llegada, puntual o tarde, método `QR` o `MANUAL`, si fue registro posterior, si cubrió una
    falta y las marcas de recuperación de cierre, recuperación agendada y otro horario; cada falta sin cubrir con su fecha y
    horas) y `totales` del mes (`asistencias`, `puntuales`, `tardes`, `faltas`, `qr`, `manuales`); y `totales` del periodo. Un
    alumno `INACTIVO` o `ALUMNO_VENCIDO` se puede consultar (su historia sigue). _(prueba obligatoria)_ (sección 10, RN-14,
    D-08)
20. **Cuadra con la ficha y el panel.** En el mismo instante, para cada mes, `matricula` y `registros` son exactamente los de
    `GET /api/alumnos/{id}/asistencias?mes=` (009b), y, para la cuenta del alumno, los de `GET /api/mi-panel/asistencias?mes=`
    (011). `clasesUsadas` es el número de asistencias de clase de esa matrícula (RN-14) y `clasesRestantes` = `clasesTotales`
    − `clasesUsadas`. _(crítico)_ (RN-14, 009b, 011)

### E. R7 · Mensualidades (034a)

21. **Los alumnos y sus estados.** Con `mes` y los filtros opcionales `estado` (`AL_DIA`, `POR_VENCER`, `VENCIDO`,
    `PENDIENTE_VERIFICACION`), `planId`, `nivel` y `claseId` (el «horario», DT-16), `alumnos` lista a los alumnos del listado
    de mensualidades de la 010b (no `CLIENTE` ni `INACTIVO`; con la mensualidad del mes pagada o en verificación, o la del
    mes anterior pagada), con el estado de `estadoDeMensualidad` y los `diasPorVencer` de la academia, cada uno con
    `alumnoId` (solo en el JSON, para enlazar a la ficha), `nombres`, `apellidos`, `nivel`, `estado`, `mesPagado` (la mensualidad del mes está pagada), `mensualidad` (`mes`, `plan`,
    `clases` con día y horas, `clasesUsadas`, `clasesTotales`) y `siguiente` (solo si el mes es M). Orden por apellidos,
    nombres e id. `totales` trae la cantidad por estado (con los demás filtros, sin el de estado, como el listado) y
    `conMesPagado`. Sin montos (P7). _(prueba obligatoria)_ (HU-31, HU-11, sección 10)
22. **Cuadra con el listado y el dashboard.** En el mismo instante:
    - a) con los mismos filtros y hasta 500 alumnos, `alumnos` y `totales` por estado son los de `GET /api/mensualidades`
      (010b), en el mismo orden y con los mismos valores en los campos que comparten; con 501, R7 lista los 501 (el listado
      corta en 500 con `hayMas`);
    - b) para M sin filtros, `totales.POR_VENCER` es `alumnos.porVencer` del dashboard y `totales.conMesPagado` es
      `alumnos.activos` (D-42 punto 3): con matrícula de M `VIGENTE`, activo aunque usó todas sus clases; con solo la de M en
      verificación, no; con M pagada y M+1 en verificación, sí (y su estado es `PENDIENTE_VERIFICACION`); con solo M+1 pagada
      (D-40), no;
    - c) en el borde de «por vencer» (el 26/12/2026 a las 23:59:59.999 y el 27/12 a las 00:00 de Lima, con `diasPorVencer`
      5), R7 y el dashboard cambian a la vez.

    _(crítico)_ (HU-31, D-42 punto 3, 010b, 032)

### F. R10 · Clases particulares (034b)

23. **Generadas, cobradas y realizadas.** `clases` lista las clases particulares con fecha en el rango (filtros `entrenadorId`
    y `estado`: `CREADA`, `AUTORIZADA`, `PAGADA`, `REALIZADA` o `CANCELADA`), por fecha, hora e id, cada una con `fecha`,
    `horaInicio`, `horaFin`, `duracionMinutos`, `alumno`, `entrenador`, `estado`, `precio` y `pago` (el último pago, como en la
    016: `metodo`, `estado` y `monto`, o `null`). `porEntrenador` (por apellidos) y `totales` traen `generadas` (todas las del
    rango, también las canceladas), `autorizadas`, `cobradas` (`PAGADA` o `REALIZADA`), `realizadas`, `canceladas` y
    `montoCobrado` (la suma de los pagos confirmados de las cobradas, con `Decimal`). _(prueba obligatoria)_ (HU-23, HU-24,
    sección 10)
24. **Cuadra con la lista de la 016.** Para el mismo rango y estado, las filas son las de `GET /api/clases-particulares`
    (016) sin su tope de 500, con el mismo estado y el mismo último pago. Una clase en verificación (`AUTORIZADA` con un pago
    pendiente) no es cobrada ni suma a `montoCobrado`. _(prueba obligatoria)_ (016)

### G. R11 · Ocupación de aforo (034b)

25. **Inscritos frente al aforo.** `clases` lista las clases del dashboard (vigentes en M, 031a) que cumplen los filtros
    (`claseId`, `nivel`, `horaInicio`, `entrenadorId`), en el orden de la grilla, cada una con `clase`, `entrenador`, `aforo`,
    `pagados` (matrículas de M `VIGENTE`), `reservados` (`RESERVADA` que ocupan cupo: pago en verificación o reserva de 24
    horas sin vencer, RN-28), `extras` (el mayor número de recuperaciones agendadas y asistencias en otro horario de un mismo
    día de M, desde hoy), `ocupados` (`pagados` + `reservados` + `extras`), `libres` y `porcentajeOcupacion` (`ocupados` × 100
    ÷ `aforo`). `totales` trae `clases`, `aforo`, `ocupados`, `libres` y el porcentaje del conjunto. `desde` y `hasta` son M.
    _(prueba obligatoria)_ (sección 10, RN-11, RN-28, P5)
26. **Cuadra con el dashboard y con las clases.** En el mismo instante, sin filtros, cada clase tiene los mismos `ocupados` y
    `libres` que en `ocupacion.clases` del dashboard (032) y `libres` es `cuposRestantes` de `GET /api/clases/ocupacion`
    (005). Si la ocupación pasa el aforo, `libres` es 0 y `ocupados` se muestra tal cual. Las matrículas de M+1 y los
    lugares apartados para los titulares (D-06, D-40) no cuentan. _(crítico)_ (RN-11, 032, 005)

### H. R13 · Excepciones del administrador (034b)

27. **Qué entra.** `excepciones` lista las excepciones (definición) con fecha en el rango (filtro `tipo`: `RECUPERABLE`,
    `RECUPERACION`, `FUERA_HORARIO` o `AJUSTE_MONTO`), por fecha, hora e id, cada una con `fecha`, `hora`, `tipo`, `alumno`,
    `registradoPor` (quien la hizo: administrador o secretaria), `motivo` y su `detalle` según el tipo:
    - `RECUPERABLE`: mes de origen, `cantidad`, `usadas`, `fechaLimite` y `estado` (`VIGENTE`, `VENCIDA`, `AGOTADA` o
      `ANULADA`, como en la 018a);
    - `RECUPERACION`: la clase y la fecha de la recuperación y su `estado` (como en la 018b);
    - `FUERA_HORARIO`: la clase a la que vino y la hora de llegada;
    - `AJUSTE_MONTO`: el mes de la matrícula, el plan, `montoCalculado`, `montoAnterior` (el ajuste previo, o `null`) y
      `montoAjustado`. Un ajuste repetido de la misma matrícula sale una vez por cada vez que se hizo.

    `totales` trae la cantidad por tipo. _(prueba obligatoria)_ (sección 10, RN-25, HU-35, HU-36, P6)
28. **Cuadra con los registros.** En el mismo instante: los `RECUPERABLE` son las habilitaciones de la 018a con
    `autorizado_en` en el rango (también las anuladas); los `RECUPERACION`, las recuperaciones agendadas con `agendada_en` en
    el rango (también las canceladas); los `FUERA_HORARIO`, las asistencias de ese tipo con fecha en el rango; los
    `AJUSTE_MONTO`, las auditorías `MATRICULA_MONTO_AJUSTADO` del rango. Los montos salen del registro, con dos decimales y
    sin pasar por `number`. _(prueba obligatoria)_ (RNF-06)

### I. R15 · Cierres y recuperaciones (034b)

29. **Días de cierre, clases afectadas y recuperaciones.** `cierres` lista los cierres con fecha en el rango, de los dos
    estados, por fecha, hora de inicio (todo el día primero) e id, cada uno con `fecha`, `todoElDia`, `horaInicio`, `horaFin`,
    `motivo`, `detalle`, `estado`, `anulacion` y, si está vigente, `clases`: las clases afectadas (017a) con `clase`,
    `entrenador`, `alumnosAfectados` (cantidad, sin nombres) y `recuperacion` (`fecha`, `horaInicio`, `horaFin`, o `null`). Un
    cierre anulado sale con `clases` vacía. `totales` trae `cierres`, `anulados`, `clasesAfectadas`, `conRecuperacion` y
    `sinRecuperacion`. _(prueba obligatoria)_ (HU-41, RN-33, sección 10)
30. **Cuadra con la pantalla de cierres.** En el mismo instante, cada cierre tiene los mismos `clasesAfectadas` y
    `clasesSinRecuperacion` que en `GET /api/cierres` con el mismo rango (017) y las mismas clases y recuperaciones que en `GET
    /api/cierres/{id}`, y `alumnosAfectados` es el largo de su lista de alumnos ahí. _(prueba obligatoria)_ (017)

### J. Exportación a Excel y PDF

31. **Rutas de archivo.** Como el criterio 32 de la 033: `GET /api/reportes/{ruta}/xlsx` y `/pdf` con los mismos parámetros,
    validación, permiso, alcance y tope que el JSON; nombre `{nombreCorto}-{ruta}-{desde}-al-{hasta}.{ext}`, solo ASCII (en R5
    y R11 con meses, como R14; en R7, `{nombreCorto}-mensualidades-{mes}.{ext}`). El nombre del archivo nunca lleva el nombre
    ni el id de un alumno, una clase o un entrenador. _(prueba obligatoria)_ (RNF-11)
32. **El archivo dice lo mismo que el JSON.** El Excel y el PDF salen de la misma respuesta validada (una lectura), con el
    formato del criterio 33 de la 033 (encabezado, montos como número con formato de soles, fechas de Lima, textos nunca como
    fórmulas, totales en negrita) y estas hojas:

    | Reporte | Hojas del Excel y tablas del PDF |
    | --- | --- |
    | R4 | «Por clase» (y fila «Total»), «Sesiones» |
    | R5 | «Resumen» (alumno y totales por mes), «Registros» (todos los meses) |
    | R7 | «Alumnos», «Totales» |
    | R10 | «Clases», «Por entrenador» (y fila «Total») |
    | R11 | «Clases» (y fila «Total») |
    | R13 | «Excepciones», «Totales» |
    | R15 | «Cierres», «Clases afectadas» |

    Los porcentajes van como número con un decimal y formato `0.0"%"`. Con el alcance `SUS_CLASES`, el encabezado dice «Solo
    las clases de {nombres} {apellidos}». Prueba: leído el Excel con `exceljs`, cada fila y cada total coinciden con el JSON de
    la misma consulta en el mismo instante, sin filas de más ni de menos. _(crítico)_ (RNF-11)
33. **La base de la 033, con este permiso.** Valen los criterios 35 a 39 de la 033 (nada sensible ni ids internos en los
    archivos, en memoria y nunca en disco, la misma cola de exportación con sus límites compartidos con los reportes de dinero,
    PDF por tramos). Cuando a una descarga le toca el turno, la sesión se vuelve a comprobar con `VER_REPORTES_ASISTENCIA`, el
    alcance y el permiso del dato: si mientras esperaba la persona fue desactivada, pasó de administrador a secretaria (en
    R10, R11, R13 o R15) o la clase pedida dejó de ser del entrenador, responde el error de una petición nueva o el archivo
    sale con el alcance vigente. _(crítico)_ (006b criterio 53, 033 criterio 38)

### K. Opciones de filtro

34. **Opciones según el alcance.** `GET /api/reportes/opciones-asistencia` (sin parámetros; cualquiera es 400) responde:
    - `reportes`: los que puede ver, en el orden de la tabla del criterio 1 (AD, los siete; S, R4, R5 y R7; E, solo R4);
    - `clases`: para `TODO`, las clases de la academia (activas o no) con `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`,
      `activa` y `entrenador`, en el orden de la grilla; para E, solo sus clases;
    - `entrenadores`: para `TODO`, los de la academia (por apellidos); para E, solo él;
    - `planes`: para `TODO`, los de la academia (como en la 033); para E, vacía.

    Nada de B; sin DNI ni alumnos. El alumno, 403. _(crítico)_ (2.1, D-23)

### L. Web

35. **Pantalla «Reportes».** `/panel/reportes` (033) pide también `opciones-asistencia` y muestra en el selector dos grupos,
    «Dinero» (los de la 033) y «Asistencia y operación» (los que lleguen); si una de las dos opciones falla, la otra se sigue
    mostrando. Esa regla vale para errores distintos de 401 y 403; ante un 401 o un 403 en cualquiera de las dos, manda el
    criterio 39 y la pantalla queda sin cifras. Cada reporte nuevo tiene su formulario de filtros con los valores por omisión
    del criterio 11, «Ver reporte» y las descargas con los mensajes de la 033 (criterio 43). _(prueba obligatoria)_
36. **Resultados en pantalla.** Cada reporte muestra sus totales arriba y sus tablas debajo, paginadas de 50 en 50, con fechas
    `DD/MM/AAAA`, estados y tipos en palabras («Al día», «Por vencer», «Recuperación de cierre», «Otro horario») y los
    porcentajes con un decimal. R4 alterna entre «Por clase» y «Sesiones»; R5 muestra un bloque por mes; R7 muestra los
    totales por estado como filtros rápidos y cada alumno enlaza a su ficha (`/panel/alumnos/{id}`). Mientras carga, «Cargando el reporte…»; sin datos, «Sin datos en el periodo».
    _(prueba obligatoria)_
37. **Elegir al alumno en R5.** El filtro de R5 busca al alumno con la búsqueda que ya existe (`POST /api/alumnos/buscar`,
    por DNI o nombre) y muestra nombres, apellidos y nivel para elegirlo; el DNI escrito no se guarda en la dirección ni en el
    nombre del archivo. Un 404 muestra «No se encontró al alumno». _(prueba obligatoria)_
38. **«Asistencia de mis clases» del entrenador.** El menú del entrenador suma «Asistencia de mis clases»
    (`/panel/asistencia-de-mis-clases`, para quien tiene `VER_REPORTES_ASISTENCIA` con `SUS_CLASES`), con R4 limitado a sus
    clases: fechas, selector de clase (solo las suyas), los resultados del criterio 36 y las dos descargas. El administrador,
    la secretaria y el alumno no ven la opción y la ruta les muestra el aviso de siempre sin pedir nada a la API. _(prueba
    obligatoria)_ (D-42 punto 2)
39. **La secretaria y el celular.** S ve en «Asistencia y operación» solo R4, R5 y R7. En 360 px los filtros van uno debajo de
    otro y las tablas se desplazan dentro de su recuadro; cada tabla tiene su título y sus encabezados. Ante un 401 o un 403
    no queda ninguna cifra a la vista. _(prueba obligatoria)_ (021)

### M. Documentación

40. **Documentación.** `docs/arquitectura.md` suma la sección de la 034 (rutas, permisos y alcance, de dónde sale cada
    cifra y con qué pantalla cuadra); la guía de uso explica cada reporte, sus filtros y la vista del entrenador;
    `specs/backlog.md` marca cada entrega al unirla. (D-42)

## Casos límite

- **Clase de 19:00 a 20:00 y medianoche:** criterio 12 a. La falta se registra después de terminar la clase y conserva la
  fecha de la clase.
- **Recuperación de cierre el mismo día que otra clase del alumno:** las dos asistencias cuentan, cada una en su sesión (D-33).
- **Falta cubierta por un registro posterior:** cuenta como asistencia (17 b); su método es `MANUAL` y R5 la marca como
  registro posterior, sin el motivo (9).
- **Sesión de hoy en curso:** sale con lo registrado; sin faltas hasta que la tarea las registre (18).
- **Clase reasignada o desactivada:** R4 la muestra con el entrenador de ahora (14, 7 b). Una clase desactivada sigue en R4
  para el administrador (su historia) y en las opciones con `activa: false`.
- **Clase con vigencia (D-40):** R11 solo cuenta las vigentes en M; R4 muestra sus sesiones pasadas aunque ya no esté vigente.
- **Alumno con todas sus clases usadas:** sigue al día y con `mesPagado` en R7 (22 b).
- **Alumno vencido hace más de un mes:** no sale en R7 de M (como el listado: solo con la de M−1 pagada) (P7).
- **Alumno `INACTIVO`:** no sale en R7; su asistencia pasada sigue en R4 y en R5.
- **Ocupación mayor que el aforo** (datos antiguos): `libres` 0 y porcentaje mayor que 100 (26).
- **Clase particular reprogramada o cancelada:** sale en su fecha actual y con su estado actual (23).
- **Ajuste de monto hecho dos veces:** dos filas, la segunda con `montoAnterior` igual al primer ajuste (27).
- **Cierre anulado:** sale con estado «Anulado», sin clases; su recuperación ya no cuenta (29).
- **Periodo de 12 meses exactos, rango de un día y R10 con fechas futuras:** válidos (11).
- **5 000 y 5 001 filas:** 200 y 422 (13).

## Reglas de negocio aplicables

- HU-30, HU-31 y la sección 10: R4, R5, R7, R10, R11, R13 y R15, exportables a Excel y PDF.
- Sección 2.1 y D-42 punto 2: «Ver reportes de asistencia»: administrador y secretaria; el entrenador, sus clases, desde su
  panel; el alumno, la suya (en su panel, 011); el Superadmin, nada (D-29).
- D-42 punto 3: alumno activo es quien tiene la mensualidad de M pagada.
- D-42 punto 7: hasta 12 meses por consulta.
- D-11 y D-16: puntual hasta la tolerancia, tarde después; registro posterior con motivo.
- RN-14 a RN-16 y D-33: cada asistencia de clase descuenta una; una por día salvo particulares y recuperaciones de cierre.
- RN-11 y RN-28: la ocupación cuenta las reservas con el pago pendiente.
- RNF-05, Ley 29733 y D-35: de un alumno, solo nombres y apellidos; nada médico ni del apoderado.

## Contrato

Esquemas nuevos en `packages/contratos/src/reportes-asistencia.ts`, todos estrictos, exportados en el índice del paquete.
`Persona` es `{ nombres, apellidos }`; `ClaseDeReporte` es `{ id, nivel, diaSemana, horaInicio, horaFin }`; los
porcentajes y promedios son texto con un decimal; los montos, `montoDeLecturaSchema`. La cabecera es la de la 033 con
`alcance` `TODO` o `SUS_CLASES`.

- **Comunes:** `NOMBRES_DE_REPORTE_DE_ASISTENCIA` (`ASISTENCIA_GENERAL`, `ASISTENCIA_ALUMNO`, `MENSUALIDADES`,
  `CLASES_PARTICULARES`, `OCUPACION_AFORO`, `EXCEPCIONES`, `CIERRES_RECUPERACIONES`); `alcanceDeReporteDeAsistenciaSchema`.
  `NOMBRES_DE_REPORTE` de la 033 no cambia.
- **R4** `GET /api/reportes/asistencia-general?desde&hasta&claseId&nivel&horaInicio&entrenadorId`:
  `{ …cabecera, sesiones: [{ fecha, tipo, clase, horaInicio, horaFin, entrenador, aforo, asistentes, puntuales, tardes,
  deOtroHorario, recuperando, faltas, porcentajeOcupacion }], porClase: [{ clase, entrenador, aforo, sesiones, asistentes,
  puntuales, tardes, deOtroHorario, recuperando, faltas, promedioPorSesion, porcentajeOcupacion }], totales: { sesiones,
  asistentes, puntuales, tardes, deOtroHorario, recuperando, faltas, promedioPorSesion, porcentajeOcupacion } }`.
- **R5** `GET /api/reportes/asistencia-alumno?alumnoId&desde&hasta` (meses):
  `{ …cabecera, alumno: { nombres, apellidos, nivel, estado }, meses: [{ mes, matricula: { clasesTotales, clasesUsadas,
  clasesRestantes } | null, registros: [registro de asistenciaDelMesSchema (009b)], totales: { asistencias, puntuales, tardes,
  faltas, qr, manuales } }], totales: { asistencias, puntuales, tardes, faltas, qr, manuales } }`.
- **R7** `GET /api/reportes/mensualidades?mes&estado&planId&nivel&claseId`: `{ …cabecera (desde = hasta = mes), alumnos:
  [{ alumnoId, nombres, apellidos, nivel, estado, mesPagado, mensualidad: { mes, plan: { nombre }, clases, clasesUsadas, clasesTotales },
  siguiente: { mes, estado } | null }], totales: { AL_DIA, POR_VENCER, VENCIDO, PENDIENTE_VERIFICACION, conMesPagado } }`.
- **R10** `GET /api/reportes/clases-particulares?desde&hasta&entrenadorId&estado`: `{ …cabecera, clases: [{ fecha,
  horaInicio, horaFin, duracionMinutos, alumno, entrenador, estado, precio, pago: { metodo, estado, monto } | null }],
  porEntrenador: [{ entrenador, generadas, autorizadas, cobradas, realizadas, canceladas, montoCobrado }], totales: { generadas,
  autorizadas, cobradas, realizadas, canceladas, montoCobrado } }`.
- **R11** `GET /api/reportes/ocupacion-aforo?claseId&nivel&horaInicio&entrenadorId`: `{ …cabecera (desde = hasta = M),
  clases: [{ clase, entrenador, aforo, pagados, reservados, extras, ocupados, libres, porcentajeOcupacion }], totales: { clases,
  aforo, ocupados, libres, porcentajeOcupacion } }`.
- **R13** `GET /api/reportes/excepciones?desde&hasta&tipo`: `{ …cabecera, excepciones: [{ fecha, hora, tipo, alumno,
  registradoPor, motivo, detalle }], totales: { RECUPERABLE, RECUPERACION, FUERA_HORARIO, AJUSTE_MONTO } }`, con `detalle`
  discriminado por `tipo` (criterio 27).
- **R15** `GET /api/reportes/cierres-recuperaciones?desde&hasta`: `{ …cabecera, cierres: [{ fecha, todoElDia, horaInicio,
  horaFin, motivo, detalle, estado, anulacion: { en, motivo } | null, clases: [{ clase, entrenador, alumnosAfectados,
  recuperacion: { fecha, horaInicio, horaFin } | null }] }], totales: { cierres, anulados, clasesAfectadas, conRecuperacion,
  sinRecuperacion } }`.
- **Opciones** `GET /api/reportes/opciones-asistencia`: `{ reportes, clases: [{ …ClaseDeReporte, activa, entrenador }],
  entrenadores: [{ id, nombres, apellidos }], planes: [{ id, nombre, activo }] }`.
- **Archivos:** `/xlsx` y `/pdf` de las siete rutas (criterio 31).
- **Errores:** 401 `NO_AUTENTICADO`; 403 `ACADEMIA_SUSPENDIDA`, `CAMBIO_DE_CLAVE_OBLIGATORIO` o `SIN_PERMISO`; 404
  `NO_ENCONTRADO` (R5, el alumno); 400 `SOLICITUD_INVALIDA`; 422 `REPORTE_DEMASIADO_GRANDE`; 429 `DEMASIADAS_SOLICITUDES`; 404
  con `HEAD` y con otros métodos.
- **Permisos:** `VER_REPORTES_ASISTENCIA` con su alcance y el permiso del dato (criterio 1). `MATRIZ_PERMISOS` no cambia.
- **Eventos:** ninguno. No escribe, no audita y no envía nada.

## Cambios al modelo de datos

- Ninguno: sin migraciones, tablas, columnas ni políticas nuevas. Lee `asistencias`, `inasistencias`, `clases`,
  `matriculas`, `matricula_clases`, `planes`, `alumnos`, `usuarios`, `clases_particulares`, `pagos`, `clases_recuperables`,
  `recuperaciones_agendadas`, `cierres`, `recuperaciones_cierre`, `auditoria` y `configuracion`, todas con `academia_id` y RLS.
  Si la prueba de rendimiento de R4 con 12 meses lo pide, un índice en `asistencias (academia_id, clase_id, fecha)` va en una
  migración aparte, anotada como DT.

## Fuera de alcance

- R6 (asistencia de los entrenadores, 035), R12 (SUNAT, D-09) y R16 (eliminado, D-08).
- Una vista nueva para el alumno o el apoderado: ya ve su asistencia en su panel (011).
- Nombres de los alumnos por sesión en R4 (P3) y montos adeudados en R7 (P7).
- La ocupación de M+1 con los lugares apartados y la de meses pasados en R11 (P5).
- En R13, los registros posteriores de asistencia y los cambios de nivel directos (P6; están en la auditoría de la 036).
- Gráficos, comparación con periodos anteriores, envío programado por correo y CSV.
- Registrar en auditoría las consultas o descargas (P5 de la 033).

## Impacto en especificaciones anteriores

- **033:** el módulo `reportes` suma un controlador, un acceso y un catálogo de reportes de asistencia; `ExportacionService`
  pasa a recibir la definición de cada reporte (permiso, resolución, lectura, documento y nombre en el archivo) sin cambiar el
  comportamiento de los seis de dinero (DT-5). Sus pruebas protegidas no cambian.
- **009b:** `asistencia/index.ts` exporta la lectura del mes (`leerAsistenciaDelMes`), sin cambiarla.
- **010b:** el armado del listado pasa a una función pura que usan el listado (con su tope de 500) y R7 (DT-10).
  `GET /api/mensualidades` no cambia.
- **016, 017, 018 y 020:** sus `index.ts` exportan, sin cambiarlas, las lecturas que reutilizan R10, R13 y R15.
- **032:** no cambia; las pruebas comparan con él.
- **Menú (021) y panel del entrenador (012):** el entrenador suma una opción. Si una prueba no protegida fija la lista
  exacta del menú del entrenador, se ajusta en el commit de la web.
- Ninguna prueba protegida existente cambia.

## Riesgos aceptados

- **Sin historial de clases:** el aforo, las horas y el entrenador son los de ahora (14). Es la regla de la 012 (DR-4).
- **Sesiones según los registros:** una sesión sin asistencias ni faltas (sin alumnos o con el registro de faltas apagado) no
  aparece (DT-6).
- **R10 por fecha de la clase y R1 por fecha de caja:** el cobrado de R10 no tiene por qué ser el concepto «Clase particular»
  de R1 del mismo rango (un cobro anticipado entra en la caja de otro día).
- **El archivo y la pantalla son dos lecturas:** como en la 033.
- **Cola por proceso:** como en la 033.

## Decisiones

Las decisiones técnicas están en `plan.md` (DT-1 a DT-35). Las de negocio son las respuestas a P1 a P7.

## Preguntas abiertas

Resueltas el 21/12/2026: Bryan aprobó la propuesta de cada una (no las alternativas).

- **P1. ¿Qué reportes ve la secretaria?** La matriz le da «Ver reportes de asistencia» completo, y D-42 dice «los de
  asistencia». Propuesta: R4 y R5 (asistencia) y R7 (ya ve ese listado en Mensualidades); no R10, R11, R13 ni R15, porque
  salen de pantallas que hoy son solo del administrador (clases particulares, aforo, excepciones con montos y cierres).
  Alternativa: sumarle R11 y R15, que no tienen dinero.
- **P2. ¿Qué ve el entrenador?** Propuesta: R4 de sus clases de ahora (la regla de la 012), en «Asistencia de mis clases»,
  con cifras por sesión y por clase y sin nombres de alumnos, hasta 12 meses por consulta y con descarga. Su ficha ya le
  muestra la asistencia de cada alumno (mes en curso y anterior). Alternativa: solo el mes en curso y el anterior, sin
  descarga.
- **P3. ¿Qué es «asistentes por clase y porcentaje de ocupación» (R4)?** Propuesta: por cada clase dictada en un día, cuántos
  llegaron (puntuales y tarde), cuántos faltaron y el porcentaje asistentes ÷ aforo; por clase, el promedio y el porcentaje
  del periodo. Sin la lista de nombres. Alternativa: el porcentaje sobre los inscritos (asistentes ÷ alumnos esperados), o
  sumar los nombres de quién vino.
- **P4. ¿Cómo cuentan las recuperaciones, el otro horario y las particulares?** Propuesta: cuentan en la clase a la que el
  alumno vino de verdad (la recuperación de un cierre, en su fecha; la agendada y el otro horario, en la clase donde
  asistió), marcadas aparte; las particulares no entran en R4 ni en R5 (van en R10).
- **P5. ¿R11 muestra solo el mes en curso?** Propuesta: sí, la ocupación de hoy, igual que el dashboard. Alternativa: sumar el
  mes siguiente cuando la inscripción está abierta, con los lugares apartados (útil en enero, D-40), o meses pasados.
- **P6. ¿Qué entra en R13 y con qué fecha?** Propuesta: las cuatro excepciones de la sección 10 (clases recuperables
  otorgadas, recuperaciones agendadas, asistencias en otro horario y ajustes de monto), con la fecha en que se hicieron, quién
  las hizo (administrador o secretaria) y el motivo. Los registros posteriores de asistencia y los cambios de nivel directos no
  (estarán en la auditoría de la 036). Alternativa: sumarlos.
- **P7. ¿R7 incluye a los alumnos inactivos o vencidos hace tiempo, y montos?** Propuesta: los mismos del listado de
  Mensualidades: no los inactivos, y como vencidos solo los que pagaron el mes anterior y no el actual; sin montos adeudados
  (el reporte dice el estado, no cuánto debe). Alternativa: todos los vencidos, o el precio del plan como monto por cobrar.

## Cambios de la 045a (impacto)

- **R4 y R5** muestran las clases extra: R5 con `claseExtra: true` y la etiqueta «Clase extra», y R4 las suma en `recuperando` (045a, criterio 23). **R13 no las lista**: están dentro del plan. Ver la [045](../045-clases-extra/spec.md).
