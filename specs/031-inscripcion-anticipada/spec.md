# 031 · Inscripción anticipada para el mes siguiente

- **Historias y requerimientos:** HU-01 y HU-02 (formulario público, días y horario con cupo), HU-12 (renovación con
  prioridad), HU-17 (clases: nivel, día, hora, entrenador y aforo), HU-19 y RN-07 (planes con vigencia), RN-08, RN-09 a
  RN-11 (bloques, aforo), RN-25 y HU-34 (cobro), RN-28 (reserva mientras el pago está pendiente), RN-14 y RN-15
  (asistencia con la mensualidad del día), HU-36 (recuperación agendada), HU-38 y RN-30 (asistencia en otro horario).
  D-03, D-04, D-05, **D-06** (prioridad al renovar, aclarada por D-40), D-14, D-23, D-31 y **D-40**:
  inscripción anticipada, pedida por Bryan el 18/12/2026.
- **Specs que amplía:** [004](../004-planes-clases-aforo/spec.md) (clases), [005](../005-inscripcion-publica/spec.md) y
  [010d](../010d-inscripcion-mes-siguiente/spec.md) (meses de inscripción), [010](../010-mensualidades/spec.md) (010a
  renovación y 010c cambio de horario), [007](../007-pagos/spec.md) (cupo al pagar después de un rechazo),
  [018](../018-clases-recuperables/spec.md) (018b agenda), [020](../020-asistencia-otro-horario/spec.md) y
  [024](../024-clase-varios-dias/spec.md) (clases en lote).
- **Ruta crítica:** sí. Toca aforo y reservas, la prioridad de D-06, el cálculo del cobro del mes siguiente, la entrada
  pública, el aislamiento entre academias y fechas en America/Lima. Las pantallas no son críticas.
- **Estado:** aprobada por Bryan (18/12/2026), preguntas P1 a P7 resueltas (D-40). 031a implementada y atacada en dos
  rondas (19/12/2026, `rondas.md`): la ronda 1 corrigió F1 (criterio 8 b), F2 (criterios 3 y 11) y F4 (criterio 1); la
  ronda 2 no encontró fallas críticas ni altas. 031a revisada y probada, unida a `main` en el PR #66. 031b implementada y
  atacada en una ronda (20/12/2026, `rondas.md`), sin fallas críticas ni altas: la media M1 (el mes por defecto de la
  renovación) se corrigió con el criterio 20 b por decisión de Bryan (20/12/2026); la baja B1 queda como deuda, y la
  observación del cupo, como riesgo aceptado, en `specs/backlog.md`. La A1 de la 031b (las listas exactas de tablas y
  privilegios suman `aperturas_inscripcion`) la aprobó Bryan el 20/12/2026. 031b revisada y probada. **031 completa:** se
  une a `main` con la 031b, en el PR #67.

## Objetivo

La academia prepara con tiempo una temporada (por ejemplo, enero por vacaciones) y quiere que la gente se inscriba desde
antes, en cualquier mes del año, no solo en los últimos días del mes. Esta historia trae dos cosas:

1. **Vigencia de las clases (031a):** una clase se puede dictar desde un mes y hasta un mes. Así las clases de enero no
   se ofrecen ni se usan en diciembre, y las que terminan en diciembre no se ofrecen para enero.
2. **Apertura anticipada (031b):** el administrador abre la inscripción del mes siguiente desde la fecha que elija. Desde
   esa fecha, el formulario público, «Nueva inscripción» y la renovación en recepción ofrecen ese mes completo, sin
   quitarles el lugar a los alumnos actuales (D-06).

**Por qué Bryan vio el plan y no los horarios (diagnóstico, 18/12/2026).** El formulario ofrece un mes futuro solo
durante la ventana de renovación (los últimos `diasPrioridadRenovacion` días del mes, de 1 a 15; con 5, desde el 27/12;
con 15, como pide la guía de Windows para probar la 010d, desde el 17/12). Fuera de la ventana solo ofrece diciembre, y
un plan vigente desde el 01/01/2027 está `PROGRAMADO` y no aparece. Si el plan aparece, Bryan eligió «Enero completo».
En ese caso, las clases que se muestran son las activas del nivel con cupo libre en enero (`aforo − ocupación de enero −
lugares apartados para los alumnos de diciembre de esa clase`). Además, la web solo deja las que caen en un día y una
franja del plan (`clasesParaPlan`). El código no tiene otro filtro. Entonces, a esas clases les falla una de estas
condiciones: la hora de inicio no está entre las franjas marcadas del plan, el día no está entre sus días, el nivel es
otro, la clase está inactiva o no le queda cupo libre en enero. El orquestador lo confirma con Bryan (P0, en «Preguntas
abiertas»). Aunque eso se arregle, quedan dos problemas de diseño, que son los que resuelve esta historia: (a) no hay
forma de abrir enero antes de la ventana, y (b) las clases no tienen vigencia, así que una clase creada para enero se
ofrece y se usa en diciembre.

## Clasificación de ruta crítica

Llevan pruebas protegidas y ataque adversarial los criterios marcados _(crítico)_:

- **Aforo y vigencia (1, 2, 4 a 9, con 8 b):** ninguna matrícula, recuperación ni autorización queda en una clase que no
  se dicta en ese mes o que está inactiva, tampoco con operaciones a la vez ni al pagar después de un rechazo. Cambiar la
  vigencia no deja a nadie fuera.
- **Entrada pública y fechas en Lima (6, 16, 17):** qué meses se ofrecen y desde qué instante, y qué clases.
- **Aforo y prioridad (18, 19, 20):** desde la apertura, quien se inscribe al mes siguiente nunca toma el lugar apartado
  de un titular (D-06), aunque haya varias operaciones a la vez.
- **Cobro (17):** el mes siguiente se cotiza desde el día 1, con el tope del plan y redondeo una sola vez (D-03).
- **Cobro del mes correcto (20 b):** la renovación no propone por defecto cobrar M+1 a quien no tiene M; si se cobra, la
  persona paga y sigue vencida en el mes en curso.
- **Estado y asistencia (21):** quien paga el mes siguiente semanas antes sigue activo y no marca hasta el día 1.
- **Permisos y aislamiento (10, 14, 15, 22, 23):** matriz 2.1, D-23 y D-29.

Llevan _(prueba obligatoria)_, sin ser críticos: 3, 11, 12, 24, 25, 26. Los de documentación (13, 27) los verifica el
revisor.

## División en entregas (D-31)

Dos entregas desde esta carpeta, cada una con sus pruebas protegidas, su ataque (hasta 3 rondas) y su PR. Las pruebas
protegidas llevan la marca `// spec: 031-inscripcion-anticipada (pruebas protegidas)`, y los commits dicen «Pruebas
protegidas (031): 031a, …».

| Entrega | Qué trae | Críticos | Prueba obligatoria | Revisor |
| --- | --- | --- | --- | --- |
| **031a** · vigencia de las clases | columnas y trigger, crear y editar con vigencia, filtro en todas las ofertas y escrituras | 1, 2, 4 a 10 (con 8 b) | 3, 11, 12 | 13 |
| **031b** · apertura anticipada | tabla de aperturas, meses de inscripción, D-06 desde la apertura, renovación anticipada, pantallas | 14 a 23 (con 20 b) | 24, 25, 26 | 27 |

La 031a va primero: sin ella, abrir enero antes ofrecería en diciembre las clases nuevas. La 031b necesita la 031a unida.

## Definiciones

Se reutilizan, sin copiarlas, las de la [spec 010](../010-mensualidades/spec.md#definiciones) («Ahora» y hoy, M y M+1,
ventana de renovación, ocupación, titular de prioridad, reservas de prioridad, cupo libre) y las de la
[010d](../010d-inscripcion-mes-siguiente/spec.md#definiciones) (meses de inscripción, cupo libre para una inscripción
nueva, cotización del mes siguiente, plan disponible para el mes X, reserva sin pago). Además:

- **Vigencia de una clase:** `vigencia_inicio` (el día 1 de un mes, o nula: sin inicio) y `vigencia_fin` (el último día
  de un mes, o nula: sin fin). En la API se escriben como meses `AAAA-MM` (`vigenciaInicio`, `vigenciaFin`). Una clase
  creada antes de esta historia tiene las dos nulas y se dicta todos los meses, como hoy.
- **Clase vigente en el mes X:** activa, con `vigencia_inicio` nula o ≤ el día 1 de X, y con `vigencia_fin` nula o ≥ el
  día 1 de X. Una clase vigente en un día D es una clase vigente en el mes de D (fechas de Lima). Hay una sola definición:
  la función pura `claseVigenteEnMes` y el fragmento SQL que la repite, probados con los mismos casos (DT-6 del plan).
- **Meses con ocupación de una clase:** los meses X ≥ M en los que `contarOcupacion(c, X)` es mayor que 0 (matrículas
  `VIGENTE` o `RESERVADA` sin vencer de X, más las agendadas y autorizadas desde hoy, como `contarInscritos` de la 004).
  Los meses anteriores a M no cuentan.
- **Apertura anticipada del mes X:** la fila de `aperturas_inscripcion` de X con `abre_el` no nula. `abre_el` es un día
  del mes anterior a X.
- **Mes siguiente abierto** (con «ahora»): M+1 está abierto si la ventana de renovación de M está abierta (010d) o si hay
  apertura anticipada de M+1 con `abre_el` ≤ hoy. Se evalúa con la configuración y la apertura leídas en la transacción
  de la operación, sin caché.
- **Inicio de la inscripción de M+1:** el menor entre `abre_el` de la apertura de M+1 (si existe) y el primer día de la
  ventana de M. Desde las 00:00:00.000 de Lima de ese día, M+1 está abierto.
- **Meses de inscripción** (reemplaza la de la 010d): M siempre; M+1 si el mes siguiente está abierto. Ningún otro.

## Criterios de aceptación

### 031a · Vigencia de las clases

1. **[031a] Modelo.** La migración `<marca>_vigencia_clases` agrega a `clases` `vigencia_inicio date` y `vigencia_fin
   date`, nulas y sin valor por defecto. El `CHECK clases_vigencia_por_mes` exige que `vigencia_inicio` sea el día 1 de su
   mes, que `vigencia_fin` sea el último día de su mes y que `vigencia_inicio ≤ vigencia_fin` cuando hay las dos. El rol
   `aquagestion_app` suma `UPDATE (vigencia_inicio, vigencia_fin)` (`PRIVILEGIOS_APP`). El trigger
   `matricula_clases_clase_vigente` (`BEFORE INSERT`, por fila, `SECURITY INVOKER`, con `search_path` fijo y `REVOKE ALL …
   FROM PUBLIC`) rechaza con 23514 una fila de `matricula_clases` cuya clase no está vigente en el mes (`anio`, `mes`) de su
   matrícula, y cierra por defecto si no ve la clase o la matrícula. Pruebas como app y como dueño, con v (vigencia de
   2027-01 a 2027-03): insertar v en una matrícula de 2026-12 o de 2027-04 responde 23514, y en una de 2027-01, no; un
   `vigencia_inicio` del 2027-01-15, un `vigencia_fin` del 2027-03-30 o un inicio posterior al fin responden 23514. Las
   clases existentes quedan con las dos nulas. El CHECK no depende de la zona horaria de la sesión (ataque ronda 1 de
   031a, F4): calcula el último día del mes con `date_trunc('month', vigencia_fin::timestamp)`, sin pasar por
   `timestamptz`. Lo cambia una migración nueva (`<marca>_vigencia_clases_sin_zona`, que borra y vuelve a crear el CHECK
   con el mismo nombre); la migración `<marca>_vigencia_clases` ya aplicada no se edita. Prueba como dueño: los casos de
   este criterio y un `vigencia_fin` histórico (1900-12-31 se acepta; 1900-12-30, 23514) dan el mismo resultado con
   `SET TIME ZONE` en `UTC`, `America/Lima` y `Asia/Tokyo`. Cambia las pruebas protegidas A1 y A2 («Impacto»).
   _(crítico)_ (RN-11, D-40)
2. **[031a] Una sola regla de vigencia.** `claseVigenteEnMes(clase, mes)` (pura, en `clases/dominio/`) y su fragmento SQL
   dan el mismo resultado en una tabla de casos escrita a mano: las dos nulas; solo inicio; solo fin; inicio y fin en el
   mismo mes; el mes justo antes del inicio y justo después del fin; cambio de año (2026-12 → 2027-01); clase inactiva.
   El mes se calcula en Lima, también con el proceso en `TZ=Asia/Tokyo`: una fecha del 31/12/2026 a las 23:59:59.999 de
   Lima es de diciembre. _(crítico)_ (D-40)
3. **[031a] Crear con vigencia.** `POST /api/clases` y `POST /api/clases/lote` (024) aceptan `vigenciaInicio` y
   `vigenciaFin` opcionales (`AAAA-MM` o `null`; los esquemas siguen estrictos). Sin ellas, las dos quedan nulas, como hoy.
   Un `vigenciaFin` anterior a `vigenciaInicio` responde 400 `SOLICITUD_INVALIDA` en el campo `vigenciaFin`, sin escribir.
   El año de `vigenciaInicio` y de `vigenciaFin` va de 2000 a 2100, los dos incluidos (ataque ronda 1 de 031a, F2): fuera
   de ese rango (`'1999-12'`, `'0099-02'`, `'0000-01'`, `'2101-01'`), `POST /api/clases`, `POST /api/clases/lote` y el
   `PATCH` del criterio 4 responden 400 `SOLICITUD_INVALIDA` en ese campo, sin escribir ni auditar, nunca 500;
   `'2000-01'` y `'2100-12'` se aceptan. La respuesta (`claseSchema`), `GET /api/clases` y la auditoría `CLASE_CREADA`
   llevan `vigenciaInicio` y `vigenciaFin`. Los choques del bloque no cambian (P7): una clase activa ocupa su bloque, tenga o no vigencia, y otra del mismo nivel o
   del mismo entrenador en ese bloque responde `CLASE_DUPLICADA` o `ENTRENADOR_OCUPADO`, aunque sus vigencias no se crucen.
   _(prueba obligatoria)_ (HU-17, P6, P7)
4. **[031a] Editar la vigencia sin dejar fuera a nadie.** `PATCH /api/clases/{id}` acepta también `vigenciaInicio` y
   `vigenciaFin` (solo los que vienen cambian). Orden: `bloquearActorVigente` → `bloquearClasesParaCupo([id])` (como el
   criterio 22 de 004) → «ahora» → la vigencia resultante. Si el fin queda antes del inicio, 400 `SOLICITUD_INVALIDA` en
   el campo que vino. Si algún mes con ocupación de la clase queda fuera de la vigencia nueva, 409
   `VIGENCIA_CON_INSCRITOS` con `detalles.meses` (los meses fuera, `AAAA-MM`, en orden), sin escribir ni auditar. Si no,
   200 con `{ clase }` y un solo `CLASE_ACTUALIZADA` con `datosAntes` y `datosDespues` de los campos que cambiaron; sin
   cambios, 200 sin escribir ni auditar. Con `RELOJ` fijo el 18/12/2026 y c con 3 matrículas de diciembre `VIGENTE` y
   una reserva de 24 horas de enero sin vencer:
   - `vigenciaInicio: '2027-01'`: 409 con `meses: ['2026-12']`;
   - `vigenciaFin: '2026-12'`: 409 con `meses: ['2027-01']`; vencida la reserva, el mismo `PATCH` responde 200;
   - `vigenciaFin: '2027-03'`: 200.

   Una clase con solo matrículas `FINALIZADA` de noviembre acepta `vigenciaInicio: '2027-01'` (los meses pasados no
   cuentan). Una recuperación agendada (018b) o una autorizada (020) de un día de enero cuenta como ocupación de enero.
   _(crítico)_ (RN-11, DR-5 de 004, D-40)
5. **[031a] Vigencia y cupo a la vez.** Pruebas deterministas (espera comprobada en `pg_locks`), sin `40P01` ni 500:
   - a) un `PATCH` que pone `vigenciaFin` = M sobre c tiene la fila bloqueada; un envío público para M+1 con c espera; el
     `PATCH` confirma; el envío responde 409 `SELECCION_NO_VALIDA` con c, sin escribir;
   - b) un envío público para M+1 con c confirma su reserva mientras el `PATCH` espera; el `PATCH` responde 409
     `VIGENCIA_CON_INSCRITOS` con `meses: [M+1]`;
   - c) lo mismo que b con la renovación de M+1 (010a) y con un cambio de horario (010c) que lleva una matrícula de M+1
     a c.

   Después de cada prueba, ninguna matrícula de X que ocupa cupo incluye una clase no vigente en X. _(crítico)_ (RN-11)
6. **[031a] Formulario público, cotización y envío.** `GET /api/a/{nombreCorto}/inscripcion?mes=X` solo trae las clases
   vigentes en X. En la cotización y en el envío, una clase no vigente en el mes elegido da 409 `SELECCION_NO_VALIDA`, en
   `claseIds.{i}` (o `inscripcion.claseIds.{i}`), con el mismo mensaje que una clase inactiva («Una de las clases elegidas
   no está disponible.»), sin distinguir los casos. En el envío, la vigencia se lee de la fila ya bloqueada con
   `bloquearClasesParaCupo`. Con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5), v (`BASICO`, lunes 08:00, aforo 30,
   vigencia de 2027-01 a 2027-03) y d (`BASICO`, martes 08:00, `vigenciaFin` 2026-12): `?mes=2026-12` trae d y no v;
   `?mes=2027-01` trae v con `cuposRestantes` 30 y no d; un envío para diciembre con v responde `SELECCION_NO_VALIDA`.
   Sin vigencias, las respuestas tienen las mismas claves y valores que hoy. _(crítico)_ (HU-02, D-40)
7. **[031a] Renovación y cambio de horario.** La oferta de la renovación (`GET /api/alumnos/{id}/renovacion`, 010a) y
   `clasesDelPlan` del cambio de horario (`GET /api/alumnos/{id}/horario`, 010c) solo traen clases vigentes en el mes
   destino o en el de la matrícula. El registro de la renovación (efectivo y comprobante) y `POST
   /api/matriculas/{id}/horario` con una clase no vigente en ese mes responden 409 `SELECCION_NO_VALIDA` en su posición,
   sin escribir, sin auditar y sin dejar archivo. _(crítico)_ (HU-12, HU-03, RN-08)
8. **[031a] Pago después de un rechazo.** Cuando un nuevo comprobante o el cobro en efectivo de una solicitud rechazada
   vuelven a pedir el cupo (criterios 18 c y 41 de 007; criterio 10 de 010d), una clase de la matrícula que ya no está
   vigente en su mes cuenta como sin cupo: 409 `SIN_CUPO` con esa clase en `detalles.clasesSinCupo`, sin pago, sin
   archivo, sin movimiento de caja y sin auditoría. _(crítico)_ (RN-28, D-05)

   8 b. **[031a] Clase desactivada después de un rechazo** (ataque ronda 1 de 031a, F1). Una clase inactiva no está
   vigente en ningún mes (definición «clase vigente en el mes X»), así que para el criterio 8 cuenta como sin cupo, igual
   que una clase fuera de sus fechas. Dada una solicitud con la matrícula `CANCELADA` y el pago `RECHAZADO` en la clase x,
   y el ADMIN que hace `PATCH /api/clases/{x}` con `{ activo: false }` (200, porque una matrícula cancelada no ocupa
   cupo): cuando se envía un nuevo comprobante, entonces responde 409 `SIN_CUPO` con x en `detalles.clasesSinCupo`, sin
   pago, sin archivo guardado y sin auditoría; cuando se cobra en efectivo, entonces responde el mismo 409, sin pago, sin
   movimiento de caja y sin auditoría. En los dos casos la matrícula sigue `CANCELADA` y nunca queda `RESERVADA` ni
   `VIGENTE` en x. La comprobación usa la regla completa de `claseVigenteEnMes` (criterio 2: activa y fechas) sobre las
   clases ya bloqueadas con `bloquearClasesParaCupo`, no solo las fechas. _(crítico)_ (RN-28, RN-11, D-05)
9. **[031a] Recuperación agendada y asistencia en otro horario.** Una clase no vigente en el mes del día pedido se trata
   como inactiva: la agenda de recuperación (018b) no la ofrece para ese día y su registro responde 409
   `HORARIO_NO_PERMITIDO` con `motivo: 'CLASE_INACTIVA'`; la autorización en otro horario (020) no la ofrece y responde
   409 `CLASE_NO_EN_CURSO` con `motivo: 'CLASE_INACTIVA'`. Sin escribir ni auditar. Los motivos no cambian (DT-8).
   _(crítico)_ (HU-36, HU-38, RN-30)
10. **[031a] Permisos y aislamiento.** Editar la vigencia exige `CONFIGURAR_PLANES_HORARIOS_AFORO` (`ADMIN`):
    `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403; sin sesión, 401; el Superadmin no entra (D-29). Con A y B: un `PATCH` sobre
    una clase de B responde 404 `NO_ENCONTRADO` sin tocarla; los meses con ocupación de una clase de A solo cuentan
    matrículas, agendadas y autorizadas de A; el trigger del criterio 1 no ve clases de B. _(crítico)_ (sección 2.1, D-23)
11. **[031a] Contratos.** En `packages/contratos/src/clases.ts`: `vigenciaInicio` y `vigenciaFin` (`mesSchema` o `null`,
    opcionales) en `crearClaseSchema`, `crearClasesLoteSchema` y `actualizarClaseSchema`, con la regla «fin ≥ inicio»
    cuando vienen las dos; `claseSchema` las lleva siempre (nulas si no hay). El código `VIGENCIA_CON_INSCRITOS`. El
    esquema de la vigencia de entrada exige un año de 2000 a 2100, los dos incluidos, con el error en el campo
    (`vigenciaInicio` o `vigenciaFin`) y el mensaje «El mes debe ser de un año entre 2000 y 2100.» (ataque ronda 1 de 031a,
    F2). El rango va solo en los esquemas de clases: `mesSchema` no cambia, porque lo comparten otras historias (DT-16).
    Pruebas de los esquemas, con `'1999-12'`, `'0099-02'`, `'0000-01'` y `'2101-01'` rechazados y `'2000-01'` y
    `'2100-12'` aceptados en los tres esquemas de entrada. _(prueba obligatoria)_
12. **[031a] Web de clases.** En `/panel/clases`, el formulario de crear y el de editar tienen «Se dicta desde» y «Hasta»
    (mes y año, opcionales), con la ayuda «Déjalos vacíos si la clase se dicta todo el año. Si la clase sigue igual el mes
    siguiente, no le pongas fin: sus alumnos conservan la prioridad para renovar.». La grilla marca cada clase con
    vigencia («Desde ene. 2027», «Hasta dic. 2026», «Terminó en nov. 2026»). El 409 `VIGENCIA_CON_INSCRITOS` dice los
    meses («Tiene alumnos en diciembre de 2026: muévelos antes de cambiar la vigencia.»). _(prueba obligatoria,
    componentes)_ (HU-17)
13. **[031a] Documentación.** `docs/arquitectura.md` («Lo que construye la historia 031a»: la vigencia, la regla única,
    el trigger y la lista de lugares que filtran por vigencia), la guía de Windows («Probar la vigencia de las clases») y la
    guía de uso. _(revisor)_

### 031b · Apertura anticipada del mes siguiente

14. **[031b] Modelo.** La migración `<marca>_aperturas_inscripcion` crea `aperturas_inscripcion`: `id`, `academia_id`,
    `anio` (`smallint`), `mes` (`smallint`, de 1 a 12), `abre_el` (`date`, nula: sin apertura), `actualizado_por` (usuario
    de la academia), `creado_en` y `actualizado_en`. Tiene una fila por academia y mes (`UNIQUE (academia_id, anio,
    mes)`), y el `CHECK aperturas_abre_el_mes_anterior` exige que `abre_el`, si no es nula, sea un día del mes anterior a
    (`anio`, `mes`). Las llaves foráneas son compuestas con `academia_id`, con `RESTRICT`. RLS activada y forzada, de la
    forma de 001. El rol `aquagestion_app` tiene `SELECT`, `INSERT` y `UPDATE (abre_el, actualizado_por, actualizado_en)`,
    sin `DELETE`. Hay un sembrador para las pruebas de catálogo de la 001. Pruebas como app y como dueño: un `abre_el` del
    mismo mes o de dos meses antes responde 23514; una segunda fila del mismo mes, 23505; como app, una fila de otra
    academia no se ve ni se escribe. _(crítico)_ (D-23, D-40)
15. **[031b] Leer y programar la apertura.** `GET /api/inscripciones/aperturas` responde 200 `aperturasInscripcionSchema`
    (estricto): `hoy` y `meses`, con M+1 y M+2 en orden. Cada uno trae `mes`, `abreEl` (o `null`), `ventanaDesde` (el primer
    día de la ventana del mes anterior, con el `diasPrioridadRenovacion` de hoy), `inscripcionDesde` (el inicio de la
    inscripción de ese mes) y `abierta` (solo M+1 puede estar abierta). `PUT /api/inscripciones/aperturas/{mes}` con `{
    abreEl }` (`fechaSchema` o `null`, estricto):
    - `{mes}` que no es `AAAA-MM`: 400. Un mes que no es M+1 ni M+2: 409 `MES_NO_PERMITIDO` con
      `detalles.mesesPermitidos`. Un `abreEl` que no es un día del mes anterior a `{mes}`: 400 `SOLICITUD_INVALIDA` en
      `abreEl`.
    - Si no, crea o actualiza la fila (`abre_el`, `actualizado_por`, `actualizado_en`) y audita `APERTURA_INSCRIPCION_ACTUALIZADA`
      (entidad `apertura_inscripcion`, actor `USUARIO`, `datosAntes: { mes, abreEl }`, `datosDespues: { mes, abreEl }`),
      todo en una transacción que empieza con `bloquearActorVigente` y bloquea la fila del mes (`FOR UPDATE`) antes de
      leerla. El mismo valor responde 200 sin escribir ni auditar. Responde 200 con el `GET`.
    - Un `abreEl` de un día ya pasado del mes en curso se acepta: M+1 queda abierto desde ya.
    - Dos `PUT` a la vez sobre el mismo mes, sin fila previa: los dos responden 200, nunca 500, y quedan una fila y dos
      auditorías encadenadas.

    Con `RELOJ` fijo el 18/12/2026: `PUT /2027-01` con `2026-12-20` responde 200; con `2026-11-30` o `2027-01-05`, 400;
    `PUT /2027-02` con `2027-01-15`, 200; `PUT /2026-12` o `/2027-03`, 409. _(crítico)_ (D-40, RN-22)
16. **[031b] Meses de inscripción con apertura.** `GET /api/a/{nombreCorto}/inscripcion/meses` (criterio 1 de 010d)
    ofrece M+1 cuando el mes siguiente está abierto (`fechaInicio` el día 1 de M+1 e `inscripcionHasta` el último día de M,
    como hoy). `aperturaMesSiguiente` es el inicio de la inscripción de M+1 mientras no está abierto, y `null` cuando sí lo
    está. Con `RELOJ` fijo, N = 5, el proceso en `TZ=Asia/Tokyo` y la apertura de `2027-01` con `abre_el` `2026-12-10`:
    - el 09/12/2026 a las 23:59:59.999 de Lima (`2026-12-10T04:59:59.999Z`): solo `2026-12`; apertura `2026-12-10`;
    - el 10/12 a las 00:00:00.000 (`2026-12-10T05:00:00.000Z`) y el 31/12 a las 23:59:59.999
      (`2027-01-01T04:59:59.999Z`): `2026-12` y `2027-01`; apertura `null`;
    - el 01/01/2027 a las 00:00:00.000 (`2027-01-01T05:00:00.000Z`): solo `2027-01`; apertura `2027-01-27` (la ventana de
      enero), o `2027-01-15` si también está la apertura de `2027-02` con ese día.

    Sin ninguna apertura, todo es exactamente como en la 010d. Con `abre_el` `2026-12-29` y N = 5, M+1 se abre el 27/12 (la
    ventana manda). Una apertura de `2027-02` guardada en diciembre no abre nada en diciembre. Poner `abreEl: null` cierra
    M+1 desde la petición siguiente si la ventana no está abierta. Academia inexistente o suspendida, como el criterio 1 de
    010d. No escribe, no bloquea y no audita. _(crítico)_ (D-40, D-06, RNF-12)
17. **[031b] Formulario, cotización y envío con el mes abierto por apertura.** Los criterios 2 a 5 de 010d valen con «el
    mes siguiente está abierto» en lugar de «la ventana está abierta»: la oferta de M+1 (planes disponibles el día 1,
    clases vigentes en M+1 con el cupo libre para una inscripción nueva, con las reservas de prioridad), la cotización del
    mes siguiente (desde el día 1, con el tope del plan y el redondeo hacia arriba una vez, con `Decimal`), la reserva de 24
    horas y `MES_CAMBIO` con `detalles.mes` igual a M cuando M+1 no está abierto. La apertura se lee en la transacción
    del envío. Con `RELOJ` fijo el 10/12/2026 a las 10:00 de Lima, la apertura de enero desde el 10/12, el plan «Verano»
    (S/ 150.00, 12 clases, lunes, miércoles y viernes, vigente desde el 01/01/2027) y tres clases v de esos días
    (vigencia de 2027-01 a 2027-03, aforo 30):
    - `?mes=2027-01` trae «Verano» y las tres v con 30 cupos; `?mes=2026-12` no trae ni el plan ni las v;
    - la cotización para enero da `clasesTotales` 12 (13 ocurrencias, tope 12), S/ 150, no proporcional, `fechaInicio`
      `2027-01-01`;
    - el envío responde 201 con `reservaVenceEn` `2026-12-11T15:00:00.000Z` y la matrícula de 2027-01 `RESERVADA`;
    - con la apertura quitada, el siguiente envío para `2027-01` responde 409 `MES_CAMBIO`, y la reserva ya hecha sigue
      valiendo y se puede pagar (criterio 9 de 010d).

    _(crítico)_ (HU-01, HU-02, HU-34, RN-25, RN-28, D-03)
18. **[031b] D-06 desde la apertura.** Mientras M+1 está abierto, desde el inicio de la inscripción y no solo en la
    ventana, una inscripción nueva para M+1 solo usa los cupos libres: `aforo − ocupación(c, M+1) − reservas(c)` (P4). El
    día 1 las reservas dejan de existir solas, como hoy. Con `RELOJ` fijo el 05/12/2026 a las 10:00 (N = 5, la ventana
    empieza el 27/12), la apertura de enero desde el 01/12 y c (aforo 20) con 18 titulares de diciembre:
    - K1 y K2 se inscriben a c para enero (201 y 201); K3 recibe 409 `SIN_CUPO`; `?mes=2027-01` deja de traer c y
      `?mes=2026-12` la trae con 2 cupos;
    - un titular renueva enero en c ese mismo día (criterio 20): 201;
    - el 01/01/2027 a las 00:00:00.000, con 10 titulares sin renovar, c tiene 10 lugares libres en enero para cualquiera.

    _(crítico)_ (D-06, RN-11, P4)
19. **[031b] Último cupo a la vez, fuera de la ventana.** Las pruebas deterministas del criterio 7 de 010d se repiten con
    `RELOJ` fijo en un día con M+1 abierto solo por la apertura (por ejemplo, el 10/12/2026 con N = 5). Además, un envío
    para M+1 y un `PUT` que quita la apertura a la vez terminan sin `40P01` ni 500: el envío decide con la apertura que
    leyó (201 o `MES_CAMBIO`), y nunca se pasa del aforo. _(crítico)_ (RN-11, D-06)
20. **[031b] Renovación anticipada (P5).** Los meses permitidos de la renovación (010a) son M y, si el mes siguiente está
    abierto (también por la apertura), M+1. `ventana.desde` de la oferta de la renovación pasa a ser el inicio de la
    inscripción de M+1 (DT-12); sin apertura, no cambia. La `fechaOperacion` de un comprobante de M+1 no puede ser
    anterior a ese día (criterio 7 de 010a). Las reglas de titular, del cupo libre y del criterio 44 de 010a no cambian;
    el mes que la oferta elige sin `mes` lo fija el criterio 20 b. Con `RELOJ` fijo el 05/12/2026 y la apertura de enero desde el 01/12, para un alumno con diciembre pagado: la oferta
    trae `mesesPermitidos: ['2027-01']`; renovar enero en efectivo responde 201 con la caja abierta de hoy; un Yape con
    `fechaOperacion` `2026-11-30` responde 409 `FECHA_OPERACION_NO_VALIDA`. Sin apertura, el 05/12 enero responde 409
    `MES_NO_PERMITIDO`, como hoy. _(crítico)_ (HU-12, D-06, RN-17, D-04)

    20 b. **[031b] Mes por defecto de la renovación** (decisión de Bryan del 20/12/2026, ataque ronda 1 de 031b, M1). Sin
    `mes`, la oferta de la renovación (`GET /api/alumnos/{id}/renovacion`) elige M cuando el alumno no tiene registrada la
    mensualidad de M (ni `VIGENTE` ni `RESERVADA` en verificación) y M está en `mesesPermitidos`; si ya la tiene, elige
    M+1 cuando está permitido, como hasta ahora, y si no, M. `mesesPermitidos` no cambia, y el diálogo «Renovar»
    (`DialogoRenovar`) preselecciona el `mes` de la oferta, sin lógica propia ni el reloj del navegador. Con `RELOJ` fijo
    el 05/12/2026 y la apertura de enero desde el 01/12: un alumno `ALUMNO_VENCIDO` sin diciembre recibe `mes` `2026-12`
    con `mesesPermitidos` `['2026-12', '2027-01']`; uno con diciembre `VIGENTE` o en verificación recibe `2027-01` con
    `['2027-01']`. Sin apertura, el 28/12/2026 (N = 5, ventana abierta), el alumno vencido sin diciembre también recibe
    `2026-12`. Pedir `?mes=2027-01` explícito sigue trayendo enero. _(crítico)_ (HU-12, D-06, criterio 2 de 010a)
21. **[031b] Pagar con semanas de anticipación.** Los criterios 9, 11 y 12 de 010d valen para todo el tiempo en que M+1
    está abierto. Con `RELOJ` fijo y `TZ=Asia/Tokyo`, un cliente que pagó enero en efectivo el 10/12/2026 pasa a
    `ALUMNO_ACTIVO` con su usuario y su QR. Las vueltas de la tarea del cierre de mes del 10/12, del 31/12 a las
    23:59:59.999 y del 01/01/2027 a las 00:00:00.000 lo dejan `ALUMNO_ACTIVO`. Su marcado en una clase de diciembre
    responde 409 `MENSUALIDAD_NO_VIGENTE` sin descontar, la tarea de faltas no le registra faltas en diciembre y el
    01/01 marca su clase de enero dentro del horario. _(crítico)_ (HU-04, RN-14, RN-15, RN-23, DR-2 de 010d)
22. **[031b] Aislamiento.** Con A y B, el mismo mes y el mismo `abre_el`: la apertura de A no abre nada en B (el 10/12,
    `/a/{B}/inscripcion/meses` solo trae diciembre); `GET` y `PUT` de las aperturas solo leen y escriben filas de A; las
    reservas de prioridad y la ocupación de M+1 solo cuentan matrículas de A; `?academiaId=` no cambia nada. _(crítico)_
    (D-23, D-27)
23. **[031b] Permisos.** `GET` y `PUT /api/inscripciones/aperturas…` exigen `CONFIGURAR_PLANES_HORARIOS_AFORO`
    (`ADMIN`): `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403; sin sesión, 401; clave pendiente de cambio, la respuesta de la
    002; el Superadmin no entra (D-29). `HEAD` sobre esas rutas responde 404. Sin filas nuevas en la matriz.
    _(crítico)_ (sección 2.1, D-29)
24. **[031b] Contratos.** En `packages/contratos/src/inscripcion.ts`: `aperturasInscripcionSchema` y
    `programarAperturaSchema`. `mesesInscripcionSchema` no cambia de forma. Pruebas de los esquemas. _(prueba
    obligatoria)_
25. **[031b] Web del administrador.** En `/panel/clases`, la sección «Inscripción anticipada» muestra, para el mes
    siguiente y el que le sigue: «Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).» o «Abiertas
    desde el 10/12.», con «Abrir desde…» (un día del mes anterior), «Abrir hoy» y «Quitar apertura». Los errores 400 y 409
    van junto al campo. Las claves de las consultas llevan la identidad de la sesión. _(prueba obligatoria, componentes)_
26. **[031b] Web pública y de recepción.** El formulario (también «Nueva inscripción») ya pregunta «¿Desde cuándo?» con
    dos meses (010d, criterio 17). Ahora lo hace durante todo el tiempo en que M+1 está abierto, con la fecha límite y sin
    cambios de diseño. El aviso de `SIN_CLASES_EN_EL_MES` usa la fecha de apertura nueva. En la ficha del alumno, «Renovar»
    ofrece M+1 cuando la API lo permite, según `mesesPermitidos` y `ventana.desde`, y no según el reloj del navegador. Una
    E2E: el administrador abre enero; un cliente se inscribe a una clase vigente desde enero; recepción cobra en
    efectivo; la persona queda `ALUMNO_ACTIVO` con la mensualidad de enero. _(prueba obligatoria, componentes y E2E)_
27. **[031b] Documentación.** `docs/arquitectura.md` («Lo que construye la historia 031b»: aperturas, mes siguiente abierto,
    D-06 desde la apertura), la guía de Windows («Probar la inscripción anticipada», sin tener que subir los días de
    prioridad) y la guía de uso. _(revisor)_

## Casos límite

- **El administrador abre enero el 01/12 y la ventana empieza el 27/12:** del 01/12 al 31/12, los clientes se inscriben
  a enero con los cupos libres, y los alumnos de diciembre renuevan en recepción con su lugar apartado (criterios 18 y
  20).
- **Apertura de un día ya pasado del mes:** abre desde ya (criterio 15).
- **Quitar la apertura con reservas hechas:** las reservas y los pagos siguen (como bajar `diasPrioridadRenovacion` en la
  010d).
- **Plan vigente desde enero y clases sin vigencia:** el plan solo se ofrece para enero; las clases sin vigencia se
  ofrecen para los dos meses.
- **Clase de enero en el mismo bloque que una de diciembre:** no se puede crear (P7). Si el horario sigue igual, se usa la
  misma clase y se le sube el aforo; sus alumnos de diciembre conservan la prioridad.
- **Clase que termina en diciembre (`vigenciaFin` 2026-12):** no se ofrece para enero. Sus titulares no tienen dónde usar
  la prioridad y renuevan en otra clase con los cupos libres.
- **Cliente con una solicitud de diciembre activa que quiere enero:** `DNI_YA_REGISTRADO`, como en la 010d (una sola
  solicitud activa por persona).
- **Alumno actual que usa el formulario público para enero:** `DNI_YA_REGISTRADO`; renueva en recepción (criterio 20).
- **Recuperación de un día de cierre (017) en una fecha fuera de la vigencia de su clase:** se permite como hoy; la
  decide el administrador (riesgo aceptado).
- **Clase de 19:00 a 20:00 el 31/12 y envío a las 19:30 para enero:** la cotización de enero cuenta desde el 01/01
  (010d); la de diciembre ya no cuenta esa clase.

## Reglas de negocio aplicables

- **D-40:** la academia abre el mes siguiente cuando decide, con una fecha; las clases tienen vigencia
  por mes; desde la apertura, el lugar de los alumnos actuales queda apartado (aclara D-06).
- **D-06:** las inscripciones nuevas para el mes siguiente solo usan los cupos libres; el día 1 se liberan los apartados.
- **DR-10 de 010 y 010d:** el mes siguiente completo, desde el día 1, con reserva de 24 horas y el tope del plan.
- **D-03, RN-25 y HU-34:** precio con IGV; proporcional sin redondear; redondeo hacia arriba una sola vez.
- **RN-28, D-04 y D-05:** reserva sin vencimiento mientras se verifica; el Yape entra a la caja al aprobarlo.
- **RN-11 y DR-5 de 004:** nunca más inscritos que el aforo; no se deja fuera a quien ya está inscrito.

## Contrato

**Esquemas** (`packages/contratos/`): `vigenciaInicio` y `vigenciaFin` en los de clases (criterio 11);
`aperturasInscripcionSchema` y `programarAperturaSchema` (criterio 24).

| Método y ruta | Acceso | Respuesta | Cambio |
| --- | --- | --- | --- |
| `POST /api/clases`, `POST /api/clases/lote` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | 201 | suma la vigencia |
| `PATCH /api/clases/{id}` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | 200 | suma la vigencia; 409 `VIGENCIA_CON_INSCRITOS` |
| `GET /api/clases` | igual que hoy | 200 | cada clase con su vigencia |
| `GET /api/inscripciones/aperturas` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | 200 `aperturasInscripcionSchema` | nueva |
| `PUT /api/inscripciones/aperturas/{mes}` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | 200 `aperturasInscripcionSchema` | nueva |
| `GET /api/a/{nombreCorto}/inscripcion/meses` | público | 200 | M+1 también con apertura |
| `GET …/inscripcion?mes=`, cotización y envío | público y recepción | como hoy | clases vigentes; M+1 con apertura |
| renovación (010a), horario (010c), agenda (018b), autorización (020) | como hoy | como hoy | clases vigentes; renovación de M+1 con apertura |

**Códigos nuevos:** `VIGENCIA_CON_INSCRITOS` (409, `detalles.meses`). Se reutilizan `SELECCION_NO_VALIDA`, `SIN_CUPO`,
`MES_CAMBIO`, `MES_NO_PERMITIDO`, `HORARIO_NO_PERMITIDO` y `CLASE_NO_EN_CURSO` (con `motivo: 'CLASE_INACTIVA'`).
**Permisos:** sin filas nuevas en la matriz. **Auditoría:** `CLASE_CREADA` y `CLASE_ACTUALIZADA` con la vigencia;
`APERTURA_INSCRIPCION_ACTUALIZADA` (nueva). **Correos:** ninguno nuevo. **Límites:** las rutas públicas siguen en sus
reglas de `LIMITES_PUBLICOS`.

## Cambios al modelo de datos

- **031a:** `clases.vigencia_inicio` y `clases.vigencia_fin` (`date`, nulas), `CHECK clases_vigencia_por_mes`, `UPDATE`
  de las dos columnas para la app y el trigger `matricula_clases_clase_vigente`. Una segunda migración,
  `<marca>_vigencia_clases_sin_zona`, vuelve a crear el CHECK sin depender de la zona de la sesión (criterio 1). Los
  índices únicos del bloque (`clases_nivel_bloque_activo_key`, `clases_entrenador_bloque_activo_key`) no cambian (P7).
- **031b:** la tabla `aperturas_inscripcion` (criterio 14), con RLS, sus privilegios y su sembrador.

## Fuera de alcance

- Inscribirse para M+2 o meses más lejanos, elegir varios meses en una inscripción o pagar varios meses juntos (P2, P3).
- Dos clases del mismo nivel o del mismo entrenador en el mismo bloque con vigencias que no se cruzan (P7).
- Vigencia de una clase por fecha exacta, a mitad de mes (P6).
- Cambios programados de una clase (otro entrenador o aforo desde un mes).
- Mostrar la vigencia en «Mi horario» del entrenador (012) y en el panel del alumno: una clase futura aparece allí sin
  alumnos hasta su primer mes.
- Avisos o correos de apertura; que el alumno renueve desde su panel (D-14).
- Dar la prioridad de una clase que termina a otra clase distinta (no hay continuidad entre clases).

## Impacto en especificaciones anteriores

- **004:** `clases` suma la vigencia y el `PATCH` la edita (criterios 1, 3, 4). **Cambian dos pruebas protegidas**, con
  aprobación de Bryan y en un commit «Pruebas protegidas (031): A1 y A2»:
  - **A1:** `backend/test/integracion/planes-clases/tablas.test.ts` (criterio 1 de 004, columnas exactas de `clases`)
    suma `vigencia_inicio` y `vigencia_fin` (`date`, nulas, sin valor por defecto);
  - **A2:** `backend/test/integracion/planes-clases/privilegios.test.ts` (criterio 2 de 004, `UPDATE_DE_CLASES`) suma
    esas dos columnas.

  `bloquearClasesParaCupo` no cambia su resultado (DT-3), así que su prueba protegida (criterio 23 de 004) no cambia.
  El test-writer revisa en T1 las pruebas protegidas de 004 y 024 que comparan una clase con claves exactas; si alguna
  cambia, se lista como A3 y se pide la aprobación antes de tocarla.
- **005 y 010d:** «meses de inscripción» se amplía con la apertura, y la oferta, la cotización y el envío filtran por
  vigencia. Sin apertura y sin vigencias, todo es igual: sus pruebas protegidas no cambian (lo confirma T1).
- **007:** `exigirCupoDeLaMatricula` cuenta una clase no vigente o inactiva como sin cupo (criterios 8 y 8 b).
- **010a:** meses permitidos de la renovación y el sentido de `ventana.desde` con una apertura (criterio 20, DT-12). Sin
  apertura, no cambian. El mes por defecto de la oferta (criterio 2 de 010a: «M+1 si la ventana está abierta y está
  permitido») cambia también sin apertura (criterio 20 b): un alumno sin la mensualidad de M recibe M. La búsqueda del
  especificador no encontró pruebas protegidas que fijen ese valor por defecto (las de la oferta piden `mes` explícito, y
  las de componentes simulan la respuesta); el test-writer lo confirma en T25 b y, si alguna cambia, se pide aprobación.
- **010c, 018b y 020:** las clases no vigentes se tratan como inactivas (criterios 7 y 9). Sus códigos y motivos no
  cambian, porque `MOTIVOS_CLASE_NO_EN_CURSO` lo fija una prueba protegida de la 020.
- **024:** el lote acepta la vigencia (criterio 3).
- **010b:** el cierre de mes no cambia: ya deja activo a quien tiene la matrícula `VIGENTE` de M+1 (criterio 11 de 010d).
- **001:** las pruebas de catálogo suman `aperturas_inscripcion` con su sembrador.

## Riesgos aceptados

- **Reservas falsas durante más tiempo:** con enero abierto todo diciembre, una persona puede reservar hasta 5 lugares
  por conexión durante 24 horas, más días que con la ventana. Lo mitigan el límite por conexión, el vencimiento, la
  cancelación desde el panel y que los lugares de los titulares no se pueden tomar.
- **La apertura se lee sin bloqueo:** un envío que ya leyó la apertura puede confirmarse después de que el administrador
  la quite (criterio 19). Es como la configuración en la 010d: nunca pasa del aforo.
- **Trigger sin bloqueo:** el trigger del criterio 1 no bloquea la clase; dos escrituras directas en la base, fuera de la
  API, podrían cruzarse con un cambio de vigencia. Por la API, las dos pasan por `bloquearClasesParaCupo`.
- **Una clase cuya vigencia terminó sigue ocupando su bloque** mientras esté activa (P7). Para usar el bloque con otra
  clase, se desactiva la anterior cuando ya no tiene alumnos.
- **Clases futuras visibles en «Mi horario» del entrenador**, sin alumnos (fuera de alcance).

## Decisiones

Técnicas, propuestas por el especificador para que el orquestador las acepte; el detalle y la alternativa descartada
están en `plan.md`: DT-1 (dos entregas), DT-2 (vigencia en columnas `date` por mes), DT-3 (la vigencia se lee aparte de
`bloquearClasesParaCupo`), DT-4 (trigger en `matricula_clases`), DT-5 (`VIGENCIA_CON_INSCRITOS`), DT-6 (una regla de
vigencia, pura y SQL), DT-7 (una clase no vigente da el mismo error que una inactiva), DT-8 (motivos sin cambios en 018b y
020), DT-9 (tabla `aperturas_inscripcion` con `abre_el` nula y sin `DELETE`), DT-10 (`mesesPermitidos` con la apertura
como argumento opcional), DT-11 (la apertura se lee en la transacción, sin bloqueo), DT-12 (`ventana.desde` como inicio
de la inscripción de M+1), DT-13 (pantalla en `/panel/clases`), DT-14 (una E2E) y DT-15 (el trigger mira solo las fechas, no `activo`).

DT-16 (especificador, ronda 1 de 031a, F2): el año de la vigencia de una clase va de 2000 a 2100 y se exige en los
esquemas de clases, no en `mesSchema`. Alternativas descartadas: (a) restringir `mesSchema`, que usan unos quince
contratos de otras historias (evaluaciones, pagos a entrenadores, multimedia, recuperables…) y cambiaría respuestas y
pruebas que no son de esta entrega; (b) solo rellenar el año con ceros en `textoDelMes`, que evita el 500 pero deja
guardar una clase «desde el año 99». El backend puede además rellenar el año con ceros como defensa, sin que eso cambie
ningún criterio. Va también en `plan.md` cuando el orquestador lo acepte.

## Preguntas abiertas

**Resueltas el 18/12/2026:** Bryan aprobó todas las propuestas de esta sección (registradas en D-40). La P0 de la 031 solo confirmaba el síntoma y queda sin respuesta.
El 19/12/2026 Bryan aprobó además cinco pruebas protegidas A3 (privilegios de `clases` en `rol-app-ronda3` y `privilegios-app`, y las respuestas y la auditoría de crear una clase y del lote), que solo suman las dos columnas de vigencia. El mismo día aprobó la A4: en `inscripciones/rls-llaves.test.ts` (005), la fila de `matricula_clases` con una clase de otra academia se rechaza con 23503 o 23514, porque el trigger de vigencia cierra por defecto.

Para Bryan, en una sola tanda. Cada una tiene una propuesta; los valores provisionales son las propuestas.

- **P0 (para confirmar el síntoma, no bloquea).** En tu prueba, ¿qué valor tenía «Días de prioridad para renovar» en
  Configuración? Y la clase que esperabas ver, ¿tiene la misma hora de inicio que una franja marcada del plan y un día
  marcado del plan? Con eso se confirma cuál de las condiciones del diagnóstico fallaba. **Propuesta:** el orquestador lo
  pregunta junto con P1 a P7; la historia no depende de la respuesta.
- **P1. ¿Cómo se abre la inscripción de un mes futuro?** **Propuesta:** el administrador elige, para el mes siguiente, la
  fecha desde la que se abre (o «Abrir hoy»), y puede quitarla. Sin fecha, todo sigue como hoy (se abre sola en los
  últimos días del mes). Alternativas descartadas: (b) abrir sola cuando hay un plan vigente ese mes (los planes sin fin
  están vigentes todos los meses, así que el mes siguiente quedaría siempre abierto); (c) un número fijo de días de
  anticipación en Configuración (igual para todos los meses, y Bryan quiere decidirlo según la temporada).
- **P2. ¿Hasta cuántos meses adelante?** **Propuesta:** solo el mes siguiente (en diciembre, enero; en enero, febrero).
  La fecha de apertura se puede dejar programada con un mes más de anticipación (en noviembre, programar que enero se
  abra el 01/12). Alternativa: hasta dos meses adelante (en diciembre, también febrero). Agrega reglas de prioridad en
  cadena y cambios en el cierre de mes; se puede hacer después.
- **P3. ¿El cliente puede elegir más de un mes en una inscripción?** **Propuesta:** no; se inscribe a un mes y los
  siguientes los renueva en recepción. Alternativa: pagar varios meses juntos (cambia el cobro y la caja; sería una
  historia aparte).
- **P4. Prioridad de los alumnos actuales (D-06) cuando el mes siguiente se abre antes.** **Propuesta:** desde que se
  abre enero, los lugares de los alumnos de diciembre en sus clases quedan apartados para ellos (no solo en los últimos
  días), y los nuevos usan solo los lugares libres; el 01/01 se liberan los que nadie renovó. Alternativa descartada:
  apartar solo en los últimos días; los nuevos podrían llenar enero antes de que los alumnos actuales puedan renovar.
- **P5. ¿Los alumnos actuales pueden renovar enero en recepción desde que se abre?** **Propuesta:** sí, con las mismas
  reglas de la renovación de hoy (su lugar apartado, efectivo o Yape). Alternativa: que sigan renovando solo en los
  últimos días del mes.
- **P6. ¿La vigencia de una clase es por mes?** **Propuesta:** sí: «se dicta desde enero de 2027 hasta marzo de 2027»,
  ambos opcionales; sin fin, se dicta siempre. Las mensualidades son por mes, así que una clase que empieza a mitad de mes
  complicaría el cobro. Alternativa: fechas exactas.
- **P7. ¿Dos clases del mismo nivel en el mismo día y hora, una hasta diciembre y otra desde enero?** **Propuesta:** no,
  por ahora. Si el horario sigue en enero, se usa la misma clase (se le sube el aforo si hace falta), y así sus alumnos
  conservan la prioridad. Para cambiar de entrenador desde enero, se edita la clase el 01/01. Alternativa: permitirlo
  cuando las vigencias no se cruzan. Es más trabajo (una restricción nueva en la base) y los alumnos de la clase de
  diciembre no tendrían prioridad en la de enero, porque son clases distintas.
