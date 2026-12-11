# 024 · Crear una clase en varios días

- **Historias y requerimientos:** HU-17 (el administrador crea clases con nivel, día, hora, entrenador y aforo; bloques de
  1 hora; un entrenador no tiene dos clases en el mismo bloque), RN-09 (de 08:00 a 20:00, en bloques de 1 hora), RN-10
  (clases de distinto nivel en el mismo bloque, cada una con su entrenador), RN-11 (aforo de 20 a 50), sección 2.1
  ("Configurar planes, horarios y aforo": solo el administrador), RN-22 y RNF-06 (auditoría), D-23 (todo es por
  academia), D-29 (el Superadmin no ve datos internos), D-31 (economía de la entrega).
- **Decisiones que esta historia aplica:** las de Bryan del 10/12/2026 (P15, nota de la 024 en `specs/backlog.md`); las
  de la 004 sobre clases (DR-3: una clase por nivel y bloque; DR-4: nivel, día y hora no se cambian; DR-6: entrenador
  activo; D4 y criterio 32: los choques los decide la base; AT-1: el entrenador se bloquea junto con el actor); y las
  reglas de `docs/arquitectura.md` "Escrituras de usuarios de la academia" (DT-5 de 002) y "Entrenador bloqueado junto
  con el actor (AT-1 de 004)".
- **Ruta crítica:** en parte. Son críticos el aforo (RN-11), los permisos (sección 2.1), el actor vigente, el aislamiento
  entre academias (D-23, RLS), el todo o nada con sus carreras y la auditoría. La pantalla y los textos no lo son.
- **Estado:** borrador (11/12/2026), pendiente de la aprobación del responsable.

## Objetivo

Hoy el administrador arma una clase que se repite lunes, miércoles y viernes creando tres clases una por una, con los
mismos datos. Con esta historia elige varios días en el mismo formulario y el sistema crea, de una vez, una clase
independiente por cada día, con el mismo nivel, hora, entrenador y aforo. Si alguno de los días choca con una clase que
ya existe, no se crea ninguna y se le dice qué día chocó.

## Clasificación de ruta crítica

Llevan pruebas protegidas (escritas antes del código) y ataque adversarial los criterios marcados _(crítico)_:

- **Aforo (4):** RN-11; cada clase del lote nace con un aforo de 20 a 50, igual que una clase sola.
- **Permisos y actor vigente (5 y 6):** solo el administrador configura horarios (sección 2.1); un administrador
  desactivado con la petición en curso no crea nada (DT-5 de 002).
- **Aislamiento (7):** la academia sale solo de la sesión; ninguna clase nace en otra academia ni con un entrenador de
  otra academia; la seguridad a nivel de fila sigue de respaldo (D-23).
- **Todo o nada (9, 12 y 13):** decisión de Bryan (P15). Un lote a medias deja clases que el administrador no pidió así y
  que después ocupan cupos; las carreras sobre el mismo bloque no pueden dejar medio lote ni responder 500.
- **Auditoría (15):** cada clase creada deja su `CLASE_CREADA`, y ninguna queda sin ella (RN-22, RNF-06, P15).

Llevan _(prueba obligatoria)_, sin ser críticos: 1 a 3, 8, 10, 11, 14 y 16 (API y contratos) y 17 a 19 (web, con pruebas
de componentes). El 20 lo verifica el revisor.

## Definiciones

- **Lote:** el cuerpo de `POST /api/clases/lote`: los datos de una clase con `diasSemana` (una lista de días) en lugar de
  `diaSemana`.
- **Bloque, sesión válida, actor vigente, A y B:** los de la 004 y la 002. Los días van de 1 (lunes) a 7 (domingo).
- **Chocar:** un día del lote choca si ese día, en el mismo bloque, ya hay una clase **activa** del mismo nivel
  (`CLASE_DUPLICADA`, DR-3 de 004) o del mismo entrenador (`ENTRENADOR_OCUPADO`, HU-17). Son exactamente los choques del
  criterio 20 de la 004.
- **Primer día que choca:** el menor número de día (1 a 7) entre los días del lote que chocan, sin importar el orden en
  que vinieron en el cuerpo (pregunta abierta P1, valor provisional).

## Criterios de aceptación

### A. Contrato y validación

1. **Crear un lote.** Dado un `ADMIN` de A, cuando envía `POST /api/clases/lote` con `crearClasesLoteSchema` válido
   (`nivel`, `diasSemana`, `horaInicio`, `entrenadorId`, `aforo`) y ningún día choca, entonces responde **201** con
   `{ clases }` (`respuestaClasesLoteSchema`): una clase por cada día pedido, **ordenadas por `diaSemana` ascendente**
   aunque el cuerpo los traiga en otro orden (`[5, 1, 3]` devuelve lunes, miércoles y viernes), cada una con
   `claseSchema` de la 004: su propio `id`, el `nivel`, la `horaInicio` y el `aforo` pedidos, `horaFin` una hora después,
   `activo: true` y el entrenador (`id`, `nombres`, `apellidos`, `activo`, sin DNI). Con un solo día crea una sola clase.
   Con los 7 días crea 7. `Cache-Control: no-store`, como las demás rutas de clases. `GET /api/clases` las devuelve como
   a cualquier otra clase. _(prueba obligatoria)_ (HU-17, P15)
2. **Validación de `diasSemana`.** Responde **400** `SOLICITUD_INVALIDA` sin escribir ni auditar si `diasSemana`: falta;
   no es una lista (`1`, `"1,3"`, `null`, `{}`); está vacía (`[]`); tiene repetidos (`[1, 1]`, `[3, 5, 3]`); tiene más de
   7 elementos; o algún elemento no es un entero de 1 a 7 (`0`, `8`, `-1`, `1.5`, `"1"`, `null`, `[1]`). En
   `detalles.errores[].campo` va `diasSemana.<índice>` cuando el error es de un elemento y `diasSemana` cuando es de la
   lista entera (falta, no es lista, vacía, repetidos, más de 7), como AT-4 de 004. _(prueba obligatoria)_ (P15)
3. **Los demás campos, como una clase sola.** `nivel`, `horaInicio` y `entrenadorId` se validan con los mismos esquemas
   de `crearClaseSchema` (criterio 17 de 004: `"07:00"`, `"20:00"`, `"08:30"`, `"8:00"`, `"08:00:00"` responden 400; la
   clase de las `"19:00"` termina a las `"20:00"`; un `entrenadorId` que no es UUID, 400). El esquema es estricto: un
   cuerpo con `diaSemana` (en singular), `horasInicio`, `activo`, `academiaId` o cualquier otro campo que no sea del
   contrato responde 400 sin escribir ni auditar. Hay una sola `horaInicio` para todo el lote (P15). _(prueba
   obligatoria)_ (RN-09, HU-17)
4. **Aforo de 20 a 50 en el lote (RN-11).** `aforo` es un entero de 20 a 50 con los dos extremos incluidos, con el mismo
   esquema que `crearClaseSchema`: `20` y `50` se aceptan; `19`, `51`, `0`, `-20`, `20.5`, `"30"`, `null` y la falta del
   campo responden 400 con el error en `aforo`, sin crear ninguna clase ni auditar. Todas las clases del lote se guardan
   con ese mismo aforo, y el `CHECK` de la base (criterio 4 de 004) sigue valiendo para cada fila. _(crítico)_ (RN-11,
   HU-17)

### B. Permisos, actor vigente y aislamiento

5. **Permisos.** `POST /api/clases/lote` lleva `@Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')`. Dadas sesiones válidas de
   cada rol de A con un cuerpo válido: el `ADMIN` recibe 201; `SECRETARIA`, `ENTRENADOR` y `ALUMNO` reciben 403
   `SIN_PERMISO` sin crear ni auditar nada. Sin sesión, 401 `NO_AUTENTICADO`; con el cambio de contraseña pendiente, 403
   `CAMBIO_DE_CLAVE_OBLIGATORIO`; con A suspendida, 403 `ACADEMIA_SUSPENDIDA`, en el orden de comprobaciones de 002
   (sesión → academia activa → cambio obligatorio → permiso → cuerpo → operación). La cookie del Superadmin
   (`aq_plataforma`) responde 401 y el Superadmin no tiene esta ruta (D-29). `MATRIZ_PERMISOS` no cambia. _(crítico)_
   (sección 2.1, D-29)
6. **El administrador sigue vigente dentro de la transacción.** La escritura del lote llama a `bloquearActorVigente`
   como primera sentencia de su `conAcademia`, con el entrenador como `objetivoId` (AT-1 de 004). Prueba de carrera
   determinista, como la del criterio 7 de 004: la prueba desactiva al `ADMIN` X (`estado = 'INACTIVO'`,
   `version_token + 1`) en una transacción sin confirmar; X envía un `POST /api/clases/lote` válido de tres días, que
   pasa el middleware y queda esperando (se comprueba en `pg_locks` o `pg_stat_activity`); la prueba confirma. Entonces
   responde 401 `NO_AUTENTICADO`, no se crea ninguna clase y no hay auditoría. Lo mismo si solo sube `version_token`.
   _(crítico)_ (DT-5 de 002)
7. **Aislamiento entre academias.** Dadas clases y entrenadores en A y en B, cuando un `ADMIN` de A envía un lote:
   - a) las clases nacen con la `academia_id` de la sesión (A), aparecen en `GET /api/clases` de A y nunca en el de B;
   - b) un cuerpo con `academiaId` (de A o de B) responde 400 sin escribir (criterio 3);
   - c) un parámetro `?academiaId=<id de B>` se ignora: el lote se crea en A y B no cambia;
   - d) un `entrenadorId` de un entrenador activo de B responde 409 `ENTRENADOR_NO_VALIDO`, con el mismo cuerpo que uno
     que no existe, sin crear nada;
   - e) una clase activa de B en el mismo nivel, día y bloque no cuenta como choque: el lote de A se crea;
   - f) las filas, la auditoría y la lista de clases de B quedan idénticas antes y después.

   Toda lectura y escritura corre con `conAcademia` (RLS de `clases`, criterio 3 de 004). _(crítico)_ (D-23)
8. **Entrenador válido.** `entrenadorId` debe ser un usuario de la academia con rol `ENTRENADOR` y estado `ACTIVO`
   (criterio 19 de 004, DR-6 de 004). Si no existe, es de otra academia, tiene otro rol o está inactivo, responde 409
   `ENTRENADOR_NO_VALIDO`, con el mismo cuerpo en los cuatro casos y **sin** `detalles` (no depende de ningún día), sin
   crear ni auditar nada. _(prueba obligatoria; el caso de otra academia es crítico en el 7)_ (HU-17, RN-10)

### C. Todo o nada y choques

9. **Todo o nada.** El lote se escribe en **una sola transacción**. Dada una clase activa de A que choca con uno de los
   días del lote, cuando el `ADMIN` envía el lote, entonces responde **409** con el código del choque
   (`CLASE_DUPLICADA` o `ENTRENADOR_OCUPADO`, criterio 10), `detalles` exactamente `{ "diaSemana": <ese día> }` y un
   `mensaje` que nombra el día en español ("miércoles"); y **no se crea ninguna clase** del lote ni se registra ninguna
   `CLASE_CREADA`: la cantidad de clases de A y su auditoría quedan idénticas. Vale igual si el día que choca es el
   primero, uno del medio o el último del lote (por ejemplo, lote `[1, 3, 7]` con choque el domingo: lunes y miércoles
   tampoco quedan). Si cualquier otra escritura de la transacción falla (por ejemplo, la auditoría de la segunda clase,
   simulada en la prueba sustituyendo `AuditoriaService`), responde 500 genérico y tampoco queda ninguna clase ni
   auditoría. _(crítico)_ (P15)
10. **Qué choca, como una clase sola.** Para cada día del lote valen los criterios 20 a a 20 e de la 004:
    - a) un día con clases activas de **otros** niveles y **otros** entrenadores en el mismo bloque no choca;
    - b) un día en que el entrenador ya tiene otra clase activa en ese bloque responde 409 `ENTRENADOR_OCUPADO`;
    - c) un día con una clase activa del mismo nivel en ese bloque responde 409 `CLASE_DUPLICADA`;
    - d) las clases **inactivas** no chocan;
    - e) si en ese día chocan el nivel y el entrenador a la vez, responde `CLASE_DUPLICADA`;
    - f) una clase del mismo nivel o del mismo entrenador en **otro bloque** del mismo día no choca.

    Dos días del mismo lote nunca chocan entre sí (son días distintos, criterio 2). _(prueba obligatoria)_ (RN-10, HU-17;
    DR-3 de 004)
11. **Si chocan varios días, se nombra el primero.** Dado un lote en el que chocan dos o más días, el 409 nombra el
    **primer día que choca** (definición), con el código del choque de **ese** día: por ejemplo, lote `[5, 3, 1]` con
    `ENTRENADOR_OCUPADO` el miércoles y `CLASE_DUPLICADA` el viernes responde `ENTRENADOR_OCUPADO` con
    `{ "diaSemana": 3 }`. Sin carreras, el resultado es determinista: el mismo lote contra las mismas clases da siempre la
    misma respuesta. _(prueba obligatoria)_ (P1, valor provisional)
12. **Carreras sobre el mismo bloque, nunca medio lote.** Dadas dos escrituras simultáneas que comparten al menos un día
    y chocan en él (mismo nivel, o mismo entrenador, a la misma hora), en cada uno de estos casos exactamente una termina
    con éxito y la otra responde 409 con el código del choque y `detalles.diaSemana` igual a un día compartido; la que
    pierde no deja **ninguna** clase ni auditoría; nadie responde 500 ni `40P01`; al final hay tantas filas y tantas
    `CLASE_CREADA` como clases creó la que ganó:
    - a) **doble envío:** el mismo lote enviado dos veces a la vez (doble clic o reintento); la que pierde responde
      `CLASE_DUPLICADA` con el primer día del lote;
    - b) dos lotes con el mismo nivel y entrenadores distintos, `[1, 3]` y `[3, 5]`: la que pierde nombra el 3;
    - c) un lote y un `POST /api/clases` de un solo día que coincide con uno del lote;
    - d) un lote y un `PATCH /api/clases/{id}` que reactiva una clase, o le asigna el entrenador del lote, en un bloque
      de uno de sus días (si gana el `PATCH`, el lote responde 409; si gana el lote, el `PATCH` responde su 409 de la
      004).

    Lo garantizan los índices únicos parciales de `clases` (D4 de 004), no una consulta previa. _(crítico)_ (P15; RN-10;
    criterio 20 f de 004)
13. **La clase que chocó cambia entre medio, nunca 500.** Como el criterio 32 de la 004: dada una clase activa C que
    choca con un día del lote, si otra transacción confirma `activo = false` en C mientras el lote espera, la respuesta
    es el 201 (el lote completo, si ya no choca) o el 409 de ese día, nunca 500. El código del 409 se decide por la
    restricción que la base informa como violada (`clases_nivel_bloque_activo_key` → `CLASE_DUPLICADA`,
    `clases_entrenador_bloque_activo_key` → `ENTRENADOR_OCUPADO`), y `detalles.diaSemana` es el día cuya escritura chocó,
    sin releer las clases para averiguarlo. La consulta posterior que afina el 20 e solo puede cambiar
    `ENTRENADOR_OCUPADO` por `CLASE_DUPLICADA`, nunca el día ni convertir la respuesta en un 500. _(crítico)_ (criterio 32
    de 004)
14. **Entrenador desactivado a la vez.** Dado un lote con el entrenador E mientras el mismo u otro administrador
    desactiva a E (`POST /api/usuarios/{id}/desactivar` de 002), las dos peticiones terminan sin `40P01` ni 500: el lote
    responde 201 (y sus clases quedan con `entrenador.activo: false`, como el criterio 25 de 004) o 409
    `ENTRENADOR_NO_VALIDO`. _(prueba obligatoria)_ (AT-1 de 004)

### D. Auditoría

15. **Una `CLASE_CREADA` por clase.** Con un 201, por cada clase creada se registra una `CLASE_CREADA` en la misma
    transacción, igual que al crear una clase sola (criterio 16 de 004): entidad `clase`, `entidadId` el id de esa clase,
    actor `USUARIO` con el id del administrador, su IP y `datosDespues` con exactamente `id`, `nivel`, `diaSemana`,
    `horaInicio`, `horaFin`, `entrenadorId`, `aforo` y `activo`, con los valores de esa clase. Un lote de 3 días deja 3
    registros, uno por día; ninguno sin su clase ni ninguna clase sin el suyo. Con 400, 401, 403 o 409 no se registra
    ninguno. No hay un registro aparte "del lote" (DT-5). _(crítico)_ (RN-22, RNF-06, P15)

### E. Lo que ya existe

16. **`POST /api/clases` y la edición, intactos.** `POST /api/clases` (un día) responde exactamente como hoy, con
    `crearClaseSchema` y sus 409 **sin** `detalles`; `PATCH /api/clases/{id}` y `GET /api/clases` no cambian. Las clases
    creadas por un lote son independientes: dado un lote de lunes, miércoles y viernes, un `PATCH` que desactiva la del
    miércoles o le cambia el aforo solo cambia esa fila; las otras dos siguen igual. Las pruebas de la 004 (protegidas y
    no protegidas) siguen pasando sin tocarlas. _(prueba obligatoria)_ (P15)

### F. Web

17. **Varios días en "Nueva clase".** En `/panel/clases`, el formulario "Nueva clase" reemplaza el selector "Día" por un
    grupo de casillas "Días" (lunes a domingo, `GrupoCasillas` de `componentes/ui.tsx`, como los días del plan), con la
    ayuda "Se crea una clase por cada día, con el mismo nivel, hora, entrenador y aforo." Sin ningún día marcado, muestra
    "Elige al menos un día." junto al grupo y no envía. El botón dice "Crear clase" con un día marcado y "Crear N clases"
    con N mayor que uno. Valida con `crearClasesLoteSchema` antes de enviar y envía siempre `POST /api/clases/lote`
    (también con un solo día, DT-4) con los días en orden ascendente. "Editar clase" no cambia: muestra su único día, sin
    casillas, y sigue editando una clase a la vez (P15). _(prueba obligatoria, de componentes)_
18. **El 409 en la pantalla.** Ante un 409 del lote con `detalles.diaSemana` válido, el formulario sigue abierto con lo
    escrito, muestra junto al grupo "Días" un mensaje que nombra el día y dice que no se creó ninguna clase:
    - `CLASE_DUPLICADA`: "El miércoles ya hay una clase activa de ese nivel a esa hora. No se creó ninguna clase: quita
      ese día o cambia el nivel o la hora.";
    - `ENTRENADOR_OCUPADO`: "El miércoles ese entrenador ya tiene otra clase activa a esa hora. No se creó ninguna
      clase: quita ese día o elige otro entrenador.";

    y vuelve a pedir la lista de clases (para que la grilla muestre la que chocó). Si `detalles` falta o no cumple
    `detallesChoqueDeLoteSchema`, muestra los mensajes de hoy (`MENSAJE_CLASE_DUPLICADA` en "Nivel",
    `MENSAJE_ENTRENADOR_OCUPADO` en "Entrenador") seguidos de "No se creó ninguna clase.". `ENTRENADOR_NO_VALIDO` y los
    400 se muestran como hoy, junto a su campo (los errores de `diasSemana.N`, en el grupo "Días"). El mensaje del choque
    se borra al cambiar los días, el nivel, el bloque o el entrenador. _(prueba obligatoria, de componentes)_
19. **Éxito y doble envío.** Con el 201, el diálogo se cierra, la grilla muestra todas las clases nuevas sin recargar y
    se vuelve a pedir la ocupación (como hoy). El aviso dice "Clase creada: Intermedio, martes de 19:00 a 20:00." con una
    clase y "Se crearon 3 clases: Intermedio, lunes, miércoles y viernes de 19:00 a 20:00." con varias. Mientras se
    guarda, los campos y el botón quedan desactivados (un doble clic envía una sola petición), y se mantienen las
    lecciones de la 003 del criterio 29 de 004 (claves con la identidad de la sesión, desbloqueo al responder la
    escritura, un error de una consulta en segundo plano no borra lo escrito). _(prueba obligatoria, de componentes)_
20. **Documentación.** La guía de uso (`docs/guia-de-uso/index.html`, sección "Clases y horarios"), la guía local
    (`docs/guia-local-windows.md`, "Probar planes y clases") y `docs/arquitectura.md` (sección de clases) explican cómo
    crear una clase en varios días, que se crea una clase independiente por día y que si un día choca no se crea
    ninguna. _(verificación del revisor)_

## Casos límite

- **Un solo día en el lote:** crea una clase, como `POST /api/clases`, pero responde `{ clases: [ … ] }` y su 409 lleva
  `detalles.diaSemana` (criterios 1 y 9).
- **Los 7 días:** crea 7 clases; si el domingo choca, no queda ninguna (criterio 9).
- **Días desordenados en el cuerpo** (`[7, 1, 4]`): se aceptan; la respuesta y la auditoría van de lunes a domingo
  (criterios 1 y 15).
- **Días repetidos** (`[1, 1]`): 400 en `diasSemana`; nunca se intenta crear dos clases el mismo día (criterio 2). Aunque
  llegara un repetido, el índice único de la base respondería 409, no 500.
- **Lista vacía, fuera de 1 a 7, texto o decimal:** 400 (criterio 2).
- **`diaSemana` en singular en el lote:** 400 (esquema estricto, criterio 3).
- **Dos días del mismo lote no chocan entre sí:** son días distintos (criterio 10).
- **Choque con una clase inactiva:** no cuenta; el lote se crea (criterio 10 d).
- **Choque solo en otra academia:** no cuenta (criterio 7 e).
- **Varios días chocan:** se nombra solo el primero en orden 1 a 7 (criterio 11, P1). El administrador lo corrige,
  reenvía y, si hay otro, lo ve en el siguiente 409.
- **Doble clic o reintento con la respuesta perdida:** no se duplica nada (criterio 12 a); el segundo envío responde 409
  `CLASE_DUPLICADA` con el primer día. La web vuelve a pedir la lista y muestra las clases que sí se crearon (criterio 18;
  "Riesgos aceptados").
- **La clase de 19:00 a 20:00 en varios días:** cada una termina a las 20:00 (criterio 3).
- **Entrenador inactivo, de otra academia o con otro rol:** un solo 409 `ENTRENADOR_NO_VALIDO` sin `detalles`, antes de
  mirar los días (criterio 8).
- **`GET /api/clases/lote`:** 404 (no existe esa ruta). **`PATCH /api/clases/lote`:** lo atiende el `PATCH /api/clases/{id}`
  de la 004 con un id que no es UUID: 404 `NO_ENCONTRADO`, como hoy.
- **Días de cierre (017):** no intervienen en el alta de clases hoy ni en esta historia; las clases son semanales y los
  cierres, fechas.
- **Horas y zona horaria:** el lote no calcula fechas; las horas de las clases son horas locales de Lima sin zona
  (reglas de la 004).

## Reglas de negocio aplicables

- **P15 (Bryan, 10/12/2026):** endpoint nuevo `POST /api/clases/lote` con `diasSemana[]` (de 1 a 7, sin repetidos) y los
  demás datos de la clase; una clase independiente por día, con la misma hora para todas y una sola hora a la vez; todo o
  nada en una sola transacción; si un día choca, 409 nombrando ese día (`detalles: { diaSemana }`) y no crea ninguna;
  solo al crear (editar sigue clase por clase); `CLASE_CREADA` por cada clase; `POST /api/clases` queda intacto.
- **HU-17, RN-09:** bloques de 1 hora de 08:00 a 20:00.
- **HU-17, RN-10, DR-3 de 004:** clases de distinto nivel en el mismo bloque, cada una con su entrenador; como mucho una
  por nivel y bloque; un entrenador no tiene dos clases en el mismo bloque.
- **HU-17, RN-11:** aforo de 20 a 50.
- **DR-4 de 004:** el nivel, el día y la hora de una clase creada no se cambian; para moverla se desactiva y se crea otra.
- **DR-6 de 004:** una clase nueva exige un entrenador activo.
- **Sección 2.1:** "Configurar planes, horarios y aforo", solo el administrador. **D-23 y D-29.**
- **RN-22, RNF-06, D9 de 004:** se audita todo cambio de clases.

## Contrato

### Ruta

| Método y ruta | Permiso | Entrada | Éxito | Errores |
| --- | --- | --- | --- | --- |
| `POST /api/clases/lote` | `CONFIGURAR_PLANES_HORARIOS_AFORO` | `crearClasesLoteSchema` | 201 `RespuestaClasesLote` | 400, 401, 403, 409 `ENTRENADOR_NO_VALIDO`, 409 `CLASE_DUPLICADA` o `ENTRENADOR_OCUPADO` con `detalles: { diaSemana }` |

Mismas reglas que las demás rutas de clases de la 004: `Cache-Control: no-store`, JSON con esquema estricto, las reglas
de cuerpos de la 001 (incluido su límite de tamaño) y la academia solo de la sesión. Orden de las respuestas: 401 de
sesión → 403 (academia suspendida, cambio de clave, permiso) → 400 del cuerpo → 401 del actor vigente (criterio 6) →
409 `ENTRENADOR_NO_VALIDO` → 409 del primer día que choca (criterios 9 a 11).

Cuerpo del 409 de un choque:

```json
{ "codigo": "CLASE_DUPLICADA", "mensaje": "Ya hay una clase activa de ese nivel el miércoles en ese bloque. No se creó ninguna clase.", "detalles": { "diaSemana": 3 } }
```

El texto del `mensaje` es orientativo (las pruebas comprueban el código, `detalles` y que el mensaje nombre el día); la
web arma su propio texto con `detalles.diaSemana` (criterio 18).

### Esquemas compartidos (`packages/contratos/src/clases.ts`)

- `crearClasesLoteSchema`: estricto, `{ nivel, diasSemana, horaInicio, entrenadorId, aforo }`. `nivel`, `horaInicio`,
  `entrenadorId` y `aforo` usan los mismos esquemas que `crearClaseSchema` (`nivelNatacionSchema`, `horaBloqueSchema`,
  el UUID del entrenador y `aforoSchema`). `diasSemana`: lista de `diaSemanaSchema`, de 1 a 7 elementos, sin repetidos.
  Mensajes: vacía, "Elige al menos un día."; repetidos, "Los días no pueden repetirse."; más de 7, "Elige como mucho 7
  días."; cada elemento, los de `diaSemanaSchema`. Tipo `CrearClasesLote`.
- `respuestaClasesLoteSchema`: estricto, `{ clases: claseSchema[] }` (de 1 a 7). Tipo `RespuestaClasesLote`.
- `detallesChoqueDeLoteSchema`: estricto, `{ diaSemana: diaSemanaSchema }`. Tipo `DetallesChoqueDeLote`. Lo usa la web
  para leer el 409.
- `crearClaseSchema`, `actualizarClaseSchema`, `claseSchema` y los demás no cambian. Todo se exporta en `index.ts`.

### Auditoría

`CLASE_CREADA` (entidad `clase`), una por clase, con la forma del criterio 16 de 004 (criterio 15). Sin acciones nuevas.

### Códigos de error

Ninguno nuevo. Se reutilizan `SOLICITUD_INVALIDA`, `ENTRENADOR_NO_VALIDO`, `CLASE_DUPLICADA` y `ENTRENADOR_OCUPADO`
(estos dos, en el lote, con `detalles: { diaSemana }`) y los de sesión y permisos de 002.

### Eventos

Ninguno.

## Cambios al modelo de datos

Ninguno. Sin migraciones, sin columnas nuevas (no hay "id de lote": cada clase es independiente, P15), sin cambios de
índices, políticas ni privilegios. `PRIVILEGIOS_APP` no cambia (la app ya tiene `INSERT` en `clases`).

## Fuera de alcance

- **Editar, desactivar o reactivar varias clases a la vez:** P15, editar sigue clase por clase.
- **Horas, aforos, niveles o entrenadores distintos por día dentro del mismo lote:** P15, una sola hora y los mismos
  datos para todas.
- **Avisar en la pantalla, antes de enviar, qué días chocarían:** la API decide; la web solo muestra su 409.
- **Agrupar las clases de un lote** (columna, etiqueta o vista de "serie"): son independientes.
- **Copiar una semana o un horario entero, plantillas de horario.**
- **Nombrar todos los días que chocan en un solo 409:** P15 nombra uno (ver P1).

## Impacto en especificaciones anteriores

- **004, criterio 28 (web):** el formulario de crear clase cambia el selector "Día" por casillas y llama a
  `POST /api/clases/lote`. Las pruebas de componentes de `frontend/src/modulos/clases/Clases.test.tsx` que eligen el día
  con el selector o simulan `POST /api/clases` (no protegidas) se actualizan en la tarea de la web, sin quitar lo que
  comprueban del entrenador, el bloque, el aforo y los errores. La edición no cambia.
- **004, criterios 16 a 20, 32 y contrato:** no cambian; `POST /api/clases` queda como está (criterio 16).
- **002, criterio 26 (matriz):** no cambia (mismo permiso).
- **`docs/arquitectura.md`:** la sección de clases suma la ruta del lote y su forma de escribir (criterio 20).
- **E2E de diseño y capturas** (`e2e/pruebas/diseno.spec.ts`, `e2e/capturas/pantallas.ts`): abren "Nueva clase"; deben
  seguir pasando con el grupo de casillas.

## Riesgos aceptados

- **Respuesta perdida y reintento:** sin clave de idempotencia (DT-3), un reintento después de un 201 que no llegó
  responde 409 `CLASE_DUPLICADA` con el primer día, aunque las clases ya estén creadas. No se duplica nada (índices
  únicos), y la web vuelve a pedir la lista ante el 409, así que las clases se ven en la grilla.
- **Un solo día en el 409:** si chocan varios, el administrador los descubre de a uno (P1).
- **La auditoría no une las clases de un lote** (DT-5): se reconocen por el mismo actor, la misma IP y el mismo instante.
- **Hasta 7 inserciones y 7 auditorías en una transacción** con las filas del actor y del entrenador bloqueadas: es poco
  tiempo y solo ordena otras escrituras del mismo administrador o del mismo entrenador.

## Decisiones

- **P15 de Bryan (10/12/2026):** ver "Reglas de negocio aplicables". Es el punto de partida de esta spec.
- **Decisiones técnicas propuestas (DT-1 a DT-8):** en `plan.md`, con la alternativa descartada de cada una. Las que
  conviene que el orquestador apruebe expresamente: DT-3 (sin clave de idempotencia) y DT-4 (la web usa siempre el lote).

## Preguntas abiertas

- **P1. Si chocan varios días, ¿cuál se nombra?** P15 dice "nombrando ese día" en singular, pero no qué hacer cuando
  chocan dos o más. **Propuesta:** el primero en orden de lunes (1) a domingo (7), sin importar el orden del cuerpo ni el
  tipo de choque, con el código del choque de ese día (criterio 11). Es predecible para el administrador y para las
  pruebas, y respeta el contrato de P15 (`detalles: { diaSemana }`). Alternativa: nombrar todos
  (`detalles: { diasSemana: [...] }`), que cambia el contrato decidido y obliga a buscar los choques antes de escribir.
  **Valor provisional:** la propuesta; no bloquea el avance.
