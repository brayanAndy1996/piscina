# 032 · Dashboard del administrador

- **Historias y requerimientos:** HU-32 (dashboard: ingresos del día y del mes, alumnos activos, pagos pendientes de
  verificar, ocupación por clase, alumnos por vencer); sección 2.1 (matriz de permisos: «Ver reportes financieros»,
  administrador todo y secretaria solo su caja); roles de la sección 2 («Administrador: Dashboard, …»); HU-11 (estados de
  la mensualidad y «por vencer» configurable); HU-27 y sección 4.3 (ingresos de caja por método); RN-11 (aforo); RN-28
  (pago en verificación que reserva el cupo); RNF-05 y Ley 29733 (datos sensibles). D-03, D-04, D-23, D-29, D-35, D-39,
  D-40 y **D-42** (puntos 1, 2 y 3).
- **Reutiliza, sin cambiarlas:** [010b](../010-mensualidades/spec.md) (estado de la mensualidad y listado),
  [030b](../030-caja-por-turnos/spec.md) (resumen del día), [007](../007-pagos/spec.md) (bandeja de verificación),
  [005](../005-inscripcion-publica/spec.md) y [018b](../018-clases-recuperables/spec.md) (ocupación de una clase),
  [031a](../031-inscripcion-anticipada/spec.md) (vigencia de las clases), [021b](../021-diseno-visual/spec.md) (inicio de
  recepción).
- **Ruta crítica:** en parte. Son críticos los permisos (solo el administrador, D-42 punto 2; el Superadmin no ve nada,
  D-29) y el aislamiento entre academias (D-23). Las cifras son un tablero de consulta, fuera de la ruta crítica según
  `CLAUDE.md` («dashboard»), pero llevan prueba obligatoria contra PostgreSQL real porque deben cuadrar con la caja, la
  bandeja y el listado de mensualidades.
- **Estado:** revisada y probada; unida a `main` en el PR #69. Aprobada por Bryan el 20/12/2026, con las propuestas de P1 a P4.

## Objetivo

El administrador quiere ver el estado de la academia de un vistazo, sin recorrer varias pantallas: cuánto entró hoy y en
el mes, cuántos alumnos tienen el mes pagado, cuántos pagos esperan verificación, qué tan llenas están las clases y cuántos
alumnos están por vencer. Esta historia agrega una sección «Indicadores de la academia» al inicio del administrador,
alimentada por una sola lectura de la API, con cifras que cuadran con las pantallas que ya existen (Cajas del día,
Pagos por verificar, Mensualidades y Clases).

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Permisos (1 y 2):** el dashboard muestra los ingresos de todas las cajas de la academia, un dato financiero que la
  secretaria no puede ver (2.1: «parcial, su caja»); el entrenador, el alumno y el Superadmin no ven nada (D-29, D-42).
- **Aislamiento entre academias (3 a 5):** son agregados de toda la academia; un filtro olvidado mezclaría dinero, alumnos
  y clases de otra academia sin que nadie lo note. Se exige en la API y en la RLS (D-23).
- **Datos personales (6):** la respuesta no lleva datos de alumnos ni de pagos individuales (Ley 29733, RNF-05).

Llevan _(prueba obligatoria)_, sin ser críticos: 7 a 15 (solo lectura y cálculo de cada cifra) y 16 a 19 (web). El 20
(documentación) lo verifica el revisor.

Una sola entrega: la historia solo lee, no tiene migración y cabe en una spec corta (D-31).

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («ahora» y hoy, M y M+1,
ocupación), las de la [030](../030-caja-por-turnos/spec.md) (la caja de una persona, el ajuste) y las de la
[031a](../031-inscripcion-anticipada/spec.md#definiciones) (clase vigente en el mes X). Además:

- **Ahora, hoy y M:** «ahora» es `RELOJ.ahora()`; «hoy» es `hoyEnLima(ahora)` (`AAAA-MM-DD`) y M es el mes de hoy
  (`AAAA-MM`). Nada depende de la zona horaria del servidor ni de la de la base.
- **Ingresos de una caja:** la suma, por método (efectivo, Yape y transferencia), de sus movimientos `INGRESO`: cobros de
  inscripción, mensualidad y clase particular en efectivo, Yape o transferencia verificados (que entran a la caja de quien
  verifica, D-04 y D-39) y ajustes de ingreso del administrador (030). Es la misma cuenta de `ingresos` del resumen del
  día (030b, criterio 34). Los egresos no se restan (P1).
- **Ingresos del día:** la suma de los ingresos de todas las cajas de la academia con `fecha` igual a hoy, abiertas o
  cerradas, de cualquier persona. La `fecha` de una caja es la de Lima de su apertura (030).
- **Ingresos del mes:** la suma de los ingresos de todas las cajas de la academia con `fecha` entre el día 1 de M y hoy,
  ambos incluidos.
- **Pago por verificar:** un pago `PENDIENTE_VERIFICACION` de la academia, sea de una matrícula (inscripción o renovación)
  o de una clase particular: los mismos de la bandeja de verificación (`GET /api/pagos/pendientes`, criterio 45 de 007),
  pero contados todos, sin el tope de 200 de la bandeja.
- **Mensualidad de M pagada:** la definición del listado de mensualidades (010b, criterio 24): el alumno, en estado
  `ALUMNO_ACTIVO` o `ALUMNO_VENCIDO`, tiene una matrícula de M `VIGENTE` o `FINALIZADA` (en el mes en curso, en la
  práctica, `VIGENTE`: la tarea del cierre de mes solo finaliza meses anteriores).
- **Alumno activo** (D-42, punto 3): el que tiene la mensualidad de M pagada. Quien solo tiene la de M en verificación no
  es activo: su pago se cuenta en «pagos por verificar».
- **Alumno por vencer:** el alumno cuyo estado de la mensualidad en M es `POR_VENCER` según `estadoDeMensualidad` (010b),
  con `diasPorVencer` de la configuración de la academia (HU-11): tiene M pagada, hoy está en los últimos
  `diasPorVencer` días de M y no tiene M+1 pagada ni en verificación. Es la misma cifra que `totales.POR_VENCER` del
  listado de mensualidades de M sin filtros.
- **Inicio de «por vencer»:** el día `último día de M − diasPorVencer + 1` (como mínimo, el día 1), `AAAA-MM-DD`. Antes de
  ese día nadie está por vencer.
- **Clase del dashboard:** una clase de la academia vigente en M (031a: activa y con M dentro de su vigencia).
- **Ocupación de una clase:** `contarOcupacion(clase, M)` (005 y 018b): las matrículas de M que ocupan cupo (`VIGENTE`, o
  `RESERVADA` con el pago en verificación o con la reserva de 24 horas sin vencer, RN-28) más el mayor número de
  recuperaciones agendadas y asistencias autorizadas en otro horario de un mismo día de M, desde hoy.
- **Cupos libres de una clase:** `max(0, aforo − ocupación)`: la misma cifra que `cuposRestantes` de
  `GET /api/clases/ocupacion` (criterio 40 de 005).

## Criterios de aceptación

Vocabulario: A y B son dos academias activas; AD es un administrador de A, S una secretaria de A, E un entrenador de A y
AL un alumno de A; ADB es un administrador de B. «El dashboard» es `GET /api/dashboard`. Los montos viajan como texto con
dos decimales y se suman con `Decimal`, nunca con `number`.

### A. Permisos y aislamiento

1. **Solo el administrador.** El dashboard responde 200 a AD. Responde 403 `SIN_PERMISO` a S, E y AL, sin leer cajas,
   pagos, matrículas ni clases (aunque la dirección traiga parámetros: el 403 va antes que el 400). Sin sesión, o solo con
   la cookie del Superadmin (`aq_plataforma`), responde 401 `NO_AUTENTICADO`. Con la academia suspendida, 403
   `ACADEMIA_SUSPENDIDA`; con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`. El orden es el de
   siempre: sesión → academia activa → cambio obligatorio → permiso → alcance → parámetros → lectura. `HEAD` responde
   404, y `POST`, `PUT`, `PATCH` y `DELETE` en esa dirección, 404, como una ruta que no existe. Ninguna respuesta escribe
   ni audita. _(crítico)_ (D-42 punto 2, D-29, 2.1)
2. **El alcance sale de la matriz.** La ruta exige `VER_REPORTES_FINANCIEROS` y, antes de leer, que la celda del rol sea
   `TODO` (`alcanceDeCajas(rol) === 'TODO'`, la misma función del historial y del resumen del día), no el nombre del rol:
   `SU_CAJA` (la secretaria) o una celda vacía responden 403 `SIN_PERMISO` (falla cerrada). `MATRIZ_PERMISOS` no cambia.
   _(crítico)_ (2.1, D-42 punto 2; DT-1)
3. **La academia sale de la sesión.** La ruta no recibe academia ni ningún otro parámetro: cualquier parámetro de consulta
   (`academiaId`, `fecha`, `mes`, `alumnoId`, uno inventado o repetido) responde 400 `SOLICITUD_INVALIDA` a AD, sin leer
   nada. _(crítico)_ (D-23)
4. **Cada academia ve solo lo suyo.** Con A y B sembradas de modo que cada cifra de B sea distinta de cero y distinta de la
   de A (cajas de hoy y de otros días del mes con ingresos por los tres métodos, pagos por verificar, alumnos activos y por
   vencer, clases vigentes con ocupación), AD recibe exactamente las cifras de A y ADB las de B. La lista de clases de A no
   tiene ninguna clase de B, y el entrenador que se muestra siempre es de A. Agregar en B un cobro, un pago por verificar,
   una matrícula o una clase entre dos lecturas de AD no cambia nada de la respuesta de AD. _(crítico)_ (D-23)
5. **Dos capas: filtro y RLS.** Todas las lecturas del dashboard corren en una sola transacción `conAcademia` de la
   academia de la sesión, con el rol de la API (RLS forzada), y cada tabla de cada consulta lleva `academia_id =
   tx.academiaId` (también en los `JOIN` y subconsultas). Prueba: si las funciones de lectura del dashboard reciben una
   transacción abierta para A cuyo `academiaId` se cambió a B (un error de programación simulado), no devuelven ninguna
   fila de B: la RLS de A lo impide, y las cifras salen en cero y la lista de clases vacía. Ninguna lectura usa el cliente
   del dueño de la base ni `$queryRawUnsafe`. _(crítico)_ (D-23)
6. **Sin datos personales de alumnos.** La respuesta cumple `respuestaDashboardSchema`, estricto: solo cifras agregadas y,
   por clase, su id, nivel, día, horas, aforo, ocupación, cupos libres y los nombres y apellidos de su entrenador. No lleva
   nombres, DNI, fechas de nacimiento, contactos, datos médicos ni del apoderado de ningún alumno, ni ids de alumnos, pagos,
   matrículas o cajas, ni números de operación, comprobantes, montos individuales o datos de quién cobró. Responde con
   `Cache-Control: no-store`. _(crítico)_ (RNF-05, Ley 29733, D-35)

### B. Lectura y cifras

7. **Solo lectura, sin bloqueos.** El dashboard no escribe, no audita y no toma bloqueos de filas (`FOR UPDATE`,
   `FOR SHARE`). Prueba: con otra transacción que tiene bloqueada una clase de A con `bloquearClasesParaCupo` y la fila de
   una caja abierta de A, el dashboard responde sin esperar a que termine. Todas las cifras salen de una sola foto de la
   base (una transacción `REPEATABLE READ`): un pago que se aprueba mientras se arma la respuesta aparece o como pago por
   verificar o como ingreso, nunca en los dos ni en ninguno. _(prueba obligatoria)_
8. **Ingresos del día.** `ingresos.dia` trae `efectivo`, `yape`, `transferencia` y `total` (la suma de los tres) de los
   ingresos del día. En el mismo instante, cada método es igual al de `totales.ingresos` de
   `GET /api/cajas/resumen-del-dia` de AD sin fecha (030b). Casos, con cajas de AD, S y otra secretaria:
   - a) cuentan las cajas abiertas y las cerradas de hoy, de todas las personas;
   - b) un Yape enviado ayer y verificado hoy cuenta hoy, en la caja de quien lo verificó (D-04, D-39); un pago
     `PENDIENTE_VERIFICACION` o `RECHAZADO` no cuenta;
   - c) un ajuste de ingreso del administrador cuenta; un ajuste de egreso, un egreso menor y un pago a entrenador no
     restan (P1);
   - d) una caja abierta ayer que sigue abierta hoy no aporta a hoy: sus ingresos son del día de su `fecha`;
   - e) sin cajas hoy, los cuatro valen `"0.00"`;
   - f) céntimos exactos: ingresos de `0.10` y `0.20` suman `"0.30"`.

   _(prueba obligatoria)_ (HU-32, HU-27, D-39)
9. **Ingresos del mes.** `ingresos.mes` trae `efectivo`, `yape`, `transferencia` y `total` de los ingresos del mes. Es
   igual a la suma, día por día del 1 de M a hoy, de `totales.ingresos` del resumen del día de AD. Una caja con `fecha` del
   último día del mes anterior no cuenta, aunque se haya cerrado hoy; una del día 1 de M sí. Con las mismas reglas b), c) y
   f) del criterio 8. _(prueba obligatoria)_ (HU-32)
10. **Fechas en Lima.** `hoy`, `mes` y todas las cifras que dependen del día se calculan con hoy de Lima, también con el
    proceso en `TZ=Asia/Tokyo` y en `TZ=UTC`:
    - a) con «ahora» el 31/12/2026 a las 23:59:59.999 de Lima, `hoy` es `2026-12-31`, `mes` es `2026-12` y los ingresos del
      mes suman las cajas de diciembre;
    - b) con «ahora» el 01/01/2027 a las 00:00:00.000 de Lima (05:00 UTC), `hoy` es `2027-01-01`, `mes` es `2027-01`, los
      ingresos del mes solo suman cajas del 01/01/2027 (cero si no hay) y los alumnos activos son los que tienen enero
      pagado;
    - c) con «ahora» el 30/11/2026 a las 21:00 de Lima (02:00 UTC del 01/12), `mes` sigue siendo `2026-11`.

    _(prueba obligatoria)_ (convención de fechas de `CLAUDE.md`)
11. **Pagos por verificar.** `pagosPorVerificar` trae `cantidad` (todos los pagos por verificar de la academia), `monto` (la
    suma de sus montos) y `masAntiguoEn` (el `registrado_en` más antiguo, ISO 8601, o `null` si no hay). Cuentan los de
    inscripción, renovación y clase particular, por Yape o transferencia; los `CONFIRMADO` y `RECHAZADO` no. Con 201
    pendientes, `cantidad` es 201 (la bandeja muestra 200). Sin pendientes: `0`, `"0.00"` y `null`. Aprobar o rechazar uno
    baja la cifra en la lectura siguiente. _(prueba obligatoria)_ (HU-32, HU-08, D-42 punto 3)
12. **Alumnos activos.** `alumnos.activos` cuenta a los alumnos activos. Casos:
    - a) con la matrícula de M `VIGENTE`: activo, aunque ya usó todas sus clases;
    - b) con solo la de M en verificación (RN-28): no activo;
    - c) con M pagada y la renovación de M+1 en verificación: activo (y su pago está en el criterio 11);
    - d) con solo M+1 pagada (inscripción anticipada, D-40) o en verificación: no activo;
    - e) con solo M−1 pagada (vencido): no activo;
    - f) con la matrícula de M `RESERVADA` de 24 horas sin pago, `CANCELADA`, o con la reserva vencida: no activo;
    - g) una persona `CLIENTE` o un alumno `INACTIVO`: no activo, como en el listado de mensualidades;
    - h) un alumno con dos matrículas de M (una `CANCELADA` y una `VIGENTE`) cuenta una vez.

    _(prueba obligatoria)_ (D-42 punto 3, HU-11)
13. **Alumnos por vencer.** `alumnos.porVencer` cuenta a los alumnos por vencer y `alumnos.porVencerDesde` trae el inicio de
    «por vencer» de M. En el mismo instante, `porVencer` es igual a `totales.POR_VENCER` de `GET /api/mensualidades` sin
    parámetros. Con `diasPorVencer` = 5 en diciembre de 2026, `porVencerDesde` es `2026-12-27`:
    - a) el 26/12 a las 23:59:59.999 de Lima, `porVencer` es 0 aunque nadie haya renovado;
    - b) el 27/12 a las 00:00 de Lima, cuenta a quien tiene diciembre pagado y enero ni pagado ni en verificación; no
      cuenta a quien ya pagó enero ni a quien lo tiene en verificación;
    - c) al cambiar `diasPorVencer` a 10, la lectura siguiente usa `2026-12-22`;
    - d) en febrero de 2027 con `diasPorVencer` = 15, `porVencerDesde` es `2027-02-14`.

    Todo alumno por vencer es también activo. _(prueba obligatoria)_ (HU-32, HU-11)
14. **Ocupación por clase.** `ocupacion.clases` lista las clases del dashboard, en el orden de la grilla (`ordenDeClases`:
    día, hora de inicio, nivel e id), cada una con `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin` (`HH:MM` de Lima),
    `aforo`, `ocupados` (su ocupación en M), `libres` (sus cupos libres) y `entrenador` (`nombres` y `apellidos`). Casos:
    - a) una clase sin nadie sale con `ocupados` 0 y `libres` igual al aforo;
    - b) cuentan las matrículas de M `VIGENTE` y las `RESERVADA` con el pago en verificación o con la reserva de 24 horas
      sin vencer; no cuentan las `CANCELADA`, las reservas vencidas ni las matrículas de M+1;
    - c) una recuperación agendada o una asistencia autorizada en otro horario de hoy o de un día posterior de M suma como
      en `contarOcupacion`; una de un día pasado no;
    - d) una clase inactiva, una con vigencia desde M+1 y una con vigencia hasta M−1 no salen;
    - e) `libres` es igual a `cuposRestantes` de `GET /api/clases/ocupacion` para la misma clase en el mismo instante; si
      la ocupación pasara el aforo, `libres` es 0 y `ocupados` se muestra tal cual;
    - f) sin clases vigentes, la lista está vacía.

    _(prueba obligatoria)_ (HU-32, RN-11, RN-28, D-40)
15. **Respuesta completa.** La respuesta trae siempre `hoy`, `mes`, `generadoEn` (el «ahora» de la lectura, ISO 8601) y los
    cinco bloques, también en una academia recién creada sin datos (todo en cero, `masAntiguoEn` en `null` y la lista de
    clases vacía), nunca un 500. _(prueba obligatoria)_

### C. Web

16. **Indicadores en el inicio del administrador.** En `/panel`, AD ve una sección «Indicadores de la academia» antes de
    los bloques de recepción (021b, que no cambian), con un bloque por cifra:
    - **Ingresos:** el total de hoy y el del mes («Diciembre de 2026»), cada uno con su desglose por método; enlace «Ver
      cajas del día» a `/panel/cajas/dia`;
    - **Alumnos activos:** la cifra, con la aclaración «con la mensualidad de diciembre pagada»; enlace a
      `/panel/mensualidades`;
    - **Pagos por verificar:** la cantidad, el monto y desde cuándo espera el más antiguo; enlace a `/panel/pagos`;
    - **Alumnos por vencer:** la cifra; si hoy es anterior a `porVencerDesde`, el texto «Se cuentan desde el 27 de
      diciembre»; enlace a `/panel/mensualidades?estado=POR_VENCER`;
    - **Ocupación por clase:** las clases agrupadas por día, cada una con nivel, horario, entrenador, «ocupados / aforo»
      y una barra; la insignia «Llena» cuando `libres` es 0; cada clase enlaza a `/panel/alumnos?clase={id}` (025b).

    Pide el dashboard una sola vez al entrar; mientras carga, muestra «Cargando los indicadores…»; si falla, «No se pudieron
    cargar los indicadores» con «Reintentar». Muestra «Datos de las HH:MM» (de `generadoEn`, hora de Lima) y un botón
    «Actualizar» que vuelve a pedirlos. Los montos se muestran con `formatearSoles`, sin pasar por coma flotante. Ante un
    401 o un 403, no queda ninguna cifra a la vista. _(prueba obligatoria)_ (HU-32, P2)
17. **Los demás roles no cambian.** En `/panel`, S, E y AL ven lo mismo que antes de esta historia y la web no pide
    `GET /api/dashboard` (prueba de componente con la red simulada). El menú no cambia para ningún rol.
    _(prueba obligatoria)_ (D-42 punto 2)
18. **Mensualidades filtradas por la dirección.** `/panel/mensualidades?estado=POR_VENCER` abre el listado con el filtro
    «Por vencer» elegido; un `estado` que no es uno de los cuatro (`AL_DIA`, `POR_VENCER`, `VENCIDO`,
    `PENDIENTE_VERIFICACION`) se ignora y abre sin filtro. Sin el parámetro, la pantalla es la de siempre (010, criterio
    32). _(prueba obligatoria)_ (DT-10)
19. **Legible en celular y accesible.** En 360 px de ancho los bloques van uno debajo de otro, sin desplazamiento
    horizontal; cada bloque es una `section` con su título; la barra de ocupación tiene su texto («18 de 20») y no depende
    solo del color. _(prueba obligatoria)_ (021)

### D. Documentación

20. **Documentación.** `docs/arquitectura.md` suma la sección de la 032 (ruta, permiso, de dónde sale cada cifra y las
    funciones que reutiliza) y la guía de uso del administrador, si existe, explica cada indicador. `specs/backlog.md`
    marca la historia al unirla. (D-42)

## Casos límite

- **Medianoche y cambio de mes:** criterio 10. La caja de ayer que sigue abierta no suma a hoy (8 d). El día 1, los
  ingresos del mes empiezan en cero y los activos son los del mes nuevo; quien no renovó deja de ser activo a las 00:00.
- **Yape de fin de mes verificado el día 1:** suma al mes nuevo, porque entra a la caja de quien verifica ese día (D-04,
  D-39). Así cuadra con la caja; queda en «Riesgos aceptados».
- **Ajustes:** un ajuste de ingreso suma a los ingresos del día en que se registra, aunque corrija una caja de otro día
  (P1).
- **Pago por verificar de un mes ya terminado:** sigue contando en «pagos por verificar» hasta que se resuelva.
- **Más de 200 pagos por verificar:** la cifra es exacta (criterio 11), aunque la bandeja liste 200.
- **Alumno con todas sus clases usadas:** sigue activo: tiene el mes pagado (12 a).
- **`diasPorVencer` mayor que los días que faltan:** «por vencer» empieza como mínimo el día 1 (13 d).
- **Clase llena por reservas sin pago:** la reserva de 24 horas ocupa cupo mientras no vence (14 b), igual que en la
  inscripción.
- **Mes siguiente abierto (D-40):** la ocupación es solo la de M; las matrículas de M+1 y los lugares apartados para los
  titulares no se muestran (P3).
- **Academia sin datos:** criterio 15.
- **Clase cuyo entrenador está inactivo:** sale con su nombre, igual que en la grilla de clases.

## Reglas de negocio aplicables

- HU-32: los cinco indicadores.
- D-42, punto 2: solo el administrador; el Superadmin no ve ningún dato de una academia (D-29).
- D-42, punto 3: activo es quien tiene la mensualidad de M pagada; los que están en verificación se cuentan como pagos por
  verificar.
- HU-11 y D-23: «por vencer» con los días configurables de cada academia.
- D-04 y D-39: un ingreso pertenece a la caja de quien cobra o verifica, y la caja tiene la fecha de Lima de su apertura.
- RN-11 y RN-28: la ocupación cuenta las reservas con el pago pendiente.
- D-40: solo las clases vigentes en M.
- D-03: los montos ya incluyen IGV; el dashboard no calcula impuestos.

## Contrato

- **Endpoint:** `GET /api/dashboard`, sin parámetros (`consultaDashboardSchema`: objeto vacío estricto). Responde 200 con
  `respuestaDashboardSchema` (nuevo, `packages/contratos/src/dashboard.ts`), `Cache-Control: no-store`:

  ```text
  {
    hoy: AAAA-MM-DD,                 // hoy en Lima
    mes: AAAA-MM,                    // M
    generadoEn: ISO 8601,            // «ahora» de la lectura
    ingresos: {
      dia: { efectivo, yape, transferencia, total },   // montos como texto "0.00"
      mes: { efectivo, yape, transferencia, total }
    },
    alumnos: { activos: entero ≥ 0, porVencer: entero ≥ 0, porVencerDesde: AAAA-MM-DD },
    pagosPorVerificar: { cantidad: entero ≥ 0, monto: "0.00", masAntiguoEn: ISO 8601 | null },
    ocupacion: {
      clases: [{ id, nivel, diaSemana, horaInicio, horaFin, aforo, ocupados, libres,
                 entrenador: { nombres, apellidos } }]
    }
  }
  ```

  Los montos usan `montoDeLecturaSchema` de `caja.ts`; las fechas, `fechaSchema` y `mesSchema`. Todos los objetos son
  estrictos.
- **Errores:** 401 `NO_AUTENTICADO`; 403 `ACADEMIA_SUSPENDIDA`, `CAMBIO_DE_CLAVE_OBLIGATORIO` o `SIN_PERMISO`; 400
  `SOLICITUD_INVALIDA` con cualquier parámetro; 404 con `HEAD` y con otros métodos.
- **Permisos:** `VER_REPORTES_FINANCIEROS` con alcance `TODO` (hoy, solo el administrador). `MATRIZ_PERMISOS` no cambia.
- **Eventos:** ninguno. No escribe, no audita y no envía nada.

## Cambios al modelo de datos

- Ninguno: sin migraciones, tablas, columnas, índices ni políticas nuevas. Lee `cajas`, `movimientos_caja`, `pagos`,
  `matriculas`, `matricula_clases`, `alumnos`, `planes`, `clases`, `usuarios`, `recuperaciones_agendadas`, `asistencias`
  y `configuraciones`, todas con `academia_id` y RLS.

## Fuera de alcance

- Los reportes y su exportación a Excel y PDF (033 y 034), y cualquier filtro por fechas, plan, nivel o persona.
- Egresos, saldo neto, comparación con meses anteriores, tendencias y gráficos históricos (P1).
- Alumnos vencidos, asistencia del día, faltas y asistencia de entrenadores (034 y 035).
- La ocupación del mes siguiente y los lugares apartados para los titulares (P3).
- Lista de nombres de los alumnos por vencer en el dashboard (P4): está en Mensualidades.
- Cambios al panel de la secretaria, del entrenador o del alumno, y al menú.
- Indicadores de plataforma para el Superadmin.
- Actualización automática o en tiempo real (DT-6).

## Impacto en especificaciones anteriores

- **021b (inicio de recepción):** `PaginaPanel` suma, solo para el alcance `TODO` de `VER_REPORTES_FINANCIEROS`, la
  sección de indicadores antes de `InicioDeRecepcion`, que no cambia. Se conserva la importación directa de
  `MATRIZ_PERMISOS` que pide la prueba protegida del criterio 65 b de la 005b.
- **010 (Mensualidades, criterio 32):** la pantalla acepta `?estado=` como filtro inicial (criterio 18). La API del
  listado no cambia.
- **030 (caja):** el módulo de caja exporta una función de lectura de ingresos por método y rango de fechas (DT-3).
  `ResumenDelDiaService` y sus pruebas protegidas no cambian.
- **Mensualidades, matrículas y clases:** se exportan desde su `index.ts` las funciones que se reutilizan, sin cambiarlas.
- **`PREFIJOS_SIN_HEAD`:** suma `/dashboard`.
- Ninguna prueba protegida existente cambia.

## Riesgos aceptados

- **Cifras del momento, sin historia:** el dashboard calcula todo al pedirlo; no guarda fotos diarias. Lo histórico va en
  los reportes (033 y 034).
- **Un ingreso cuenta el día de su caja, no el de la operación del cliente:** un Yape del 31 verificado el 1 suma al mes
  nuevo. Es la regla de la caja (D-04, D-39) y hace que el dashboard cuadre con Cajas del día y con los cierres.
- **Costo de la lectura:** cada visita lee las mensualidades de tres meses y la ocupación de todas las clases vigentes. Con
  cientos de alumnos y decenas de clases es pequeño; si una academia crece mucho, se puede guardar en caché por unos
  segundos sin cambiar el contrato.
- **Ajustes como ingreso:** un ajuste de ingreso que corrige un cobro olvidado suma ese día, y un ajuste de egreso no resta
  (P1). Cuadra con Cajas del día.

## Decisiones

Las decisiones técnicas están en `plan.md` (DT-1 a DT-10). Las de negocio son las respuestas a P1 a P4, abajo.

## Preguntas resueltas

Bryan aprobó las cuatro propuestas el 20/12/2026. Los «valores provisionales» quedan como definitivos.

- **P1. ¿Qué cuenta como «ingreso»?** Propuesta: todos los ingresos de caja (cobros en efectivo, Yape y transferencias
  verificados y ajustes de ingreso del administrador), por la fecha de la caja en que entraron, sin restar egresos, con el
  desglose por método, igual que «Cajas del día». Los egresos y el saldo neto no se muestran en el dashboard: van en los
  reportes de dinero (033). Alternativas: contar solo los cobros de pagos confirmados (sin ajustes) o mostrar también los
  egresos y el neto. Valor provisional: la propuesta.
- **P2. ¿Dónde se ve el dashboard?** Propuesta: en el inicio del administrador (`/panel`), arriba de sus bloques de
  recepción (su caja, comprobantes y solicitudes), sin una opción nueva en el menú. Alternativa: una página propia
  «Indicadores» en el menú. Valor provisional: la propuesta.
- **P3. ¿Ocupación solo del mes en curso?** Propuesta: sí, la de M. Cuando la inscripción del mes siguiente está abierta
  (ventana o apertura anticipada, D-40), la ocupación de M+1 y los lugares apartados podrían agregarse más adelante.
  Valor provisional: solo M.
- **P4. ¿«Alumnos por vencer» con la lista de nombres?** Propuesta: solo la cifra, con un enlace a Mensualidades ya
  filtrado por «Por vencer», donde están los nombres, el plan y el horario. Valor provisional: la propuesta.
