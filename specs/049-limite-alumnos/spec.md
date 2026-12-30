# 049 · Límite de alumnos por academia

- **Historias y requerimientos:** D-44 punto 10; D-45 puntos 5 a 9; HU-01, HU-04, HU-08; RN-01, RN-28; D-05, D-06, D-23,
  D-29, D-42 punto 3; sección 2.1 (matriz de permisos).
- **Ruta crítica:** sí, casi toda. Decide quién se puede inscribir antes de pagar, cruza el aislamiento entre academias
  (el Superadmin ve un conteo) y no debe tocar ningún pago ya hecho.
- **Estado:** borrador. Falta la aprobación del responsable y las respuestas a P-1 y P-2.

## Objetivo

El Superadmin pone a cada academia un límite de alumnos activos. Cuando la academia se llena, no entran personas nuevas,
en línea ni en recepción, y se les dice antes de pagar. Quien ya es alumno y quien ya tiene una solicitud siguen igual. La
secretaria y el administrador ven su consumo y reciben un aviso a tiempo para pedir la ampliación.

## Definiciones

Todas usan «ahora» del reloj inyectable (`RELOJ`) y la zona America/Lima, nunca `now()` de la base.

- **M:** el mes en curso en Lima. **M+1:** el siguiente.
- **Alumno activo (del límite):** la persona de la academia, que no está `INACTIVO`, con al menos una matrícula `VIGENTE` de
  M o de M+1. Se cuenta una vez, aunque tenga las dos (D-45.5). El estado `ALUMNO_ACTIVO` **no** decide.
- **Consumo:** la cantidad de alumnos activos. Es lo que se muestra (D-45.6).
- **Reserva vigente de una persona nueva:** una matrícula `RESERVADA` de M o de un mes posterior, sin vencimiento (pago en
  verificación) o con vencimiento posterior a «ahora», de una persona `CLIENTE`.
- **Lugares tomados:** la cantidad de personas distintas que son alumnos activos, o tienen una reserva vigente de persona
  nueva, o tienen una matrícula `VIGENTE` de un mes posterior a M+1 y no están `INACTIVO` (esto último, según P-1). Solo
  sirve para bloquear: no se muestra.
- **Academia llena:** tiene límite y sus lugares tomados son iguales o mayores que el límite.
- **Persona nueva:** quien envía el formulario y la 005 deja inscribir: un DNI nuevo, o un `CLIENTE` sin solicitud activa.

## Clasificación de ruta crítica

| Criterios | Por qué |
| --- | --- |
| 1 a 5 | Aislamiento y permisos: quién cambia el límite, y que otra academia no lo lea ni lo escriba |
| 6 a 9 | El conteo decide si se bloquea; un error deja fuera a clientes que iban a pagar, o deja pasar a más |
| 10 a 16 | Bloqueo antes de pagar, concurrencia, y nunca un pago hecho |
| 17 a 19 | Entrada pública sin cifras y datos por rol |
| 20 a 24 | No críticos: apariencia y textos de las pantallas |

## Criterios de aceptación

### El límite (Superadmin)

1. Dado un Superadmin con sesión y una academia activa, cuando envía `PUT /api/plataforma/academias/{id}/limite-alumnos` con
   `{ "limite": 150 }`, entonces responde 200 con `{ limite: 150, activos }` y el límite queda guardado. Con
   `{ "limite": null }` la academia queda sin límite. Una academia sin fila guardada no tiene límite. _(crítico)_
2. El límite es un entero de 1 a 100 000, o `null`. Dado 0, un negativo, un decimal, un texto, un valor mayor, el campo
   ausente o un campo de más, responde 400 `SOLICITUD_INVALIDA` sin escribir. La base rechaza también un valor fuera de
   rango. _(crítico)_
3. **Menor que el consumo.** Dada una academia con 120 activos, cuando el Superadmin pone 100, entonces responde 200 y se
   guarda. Ningún alumno, matrícula, reserva, solicitud ni pago cambia; solo se bloquea a las personas nuevas (D-45.9).
   _(crítico)_
4. **Auditoría.** Cada cambio deja una fila en la auditoría de **esa** academia, en la misma transacción: acción
   `LIMITE_DE_ALUMNOS_CAMBIADO`, actor `SUPERADMIN` con su id, `{ limite }` antes y después (con `null` si no había) y la IP.
   Enviar el mismo valor responde 200 sin escribir ni auditar. Con dos cambios a la vez, el «antes» de la segunda fila es el
   «después» de la primera. Si la auditoría falla, el límite no cambia. _(crítico)_
5. **Permisos y aislamiento.** _(crítico)_
   - a) `GET` y `PUT /api/plataforma/academias/{id}/limite-alumnos` sin sesión de plataforma, o con la sesión de un `ADMIN`,
     una `SECRETARIA`, un `ENTRENADOR` o un `ALUMNO`, responden 401 sin leer ni escribir.
   - b) Ninguna ruta de la academia cambia el límite; `PATCH /api/configuracion` con `limite` responde 400.
   - c) Con un id que no existe o no es un UUID, 404 `ACADEMIA_NO_ENCONTRADA`; con una academia suspendida, 403
     `ACADEMIA_SUSPENDIDA`, como en la 002.
   - d) En la base, el rol de la API con el contexto de la academia A no lee, crea ni cambia el límite de B; sin contexto o
     con el de plataforma, no ve ninguna fila; y en ningún caso puede borrar.

### El conteo

6. **Quién cuenta.** `activos` cuenta a la persona: _(crítico)_
   - a) con M `VIGENTE`, aunque su primera clase sea después o ya usó todas: sí;
   - b) con solo M+1 `VIGENTE`: sí;
   - c) con M y M+1 `VIGENTE`: una vez;
   - d) con M `CANCELADA` y otra M `VIGENTE`: una vez;
   - e) con solo un mes anterior, aunque la matrícula siga `VIGENTE` porque el cierre de mes todavía no corrió: no;
   - f) con solo un mes posterior a M+1: no;
   - g) con solo una matrícula `RESERVADA`, sea cliente o alumno que renueva: no;
   - h) que solo asiste con permiso sin pago (043b): no;
   - i) `INACTIVO`: no (como en la 032, criterio 12 g);
   - j) `ALUMNO_VENCIDO` en la fila, pero con M+1 pagado: sí;
   - k) entrenadores, secretarias y administradores: nunca.
7. **Cambio de mes.** Con «ahora» el 31/12/2026 a las 23:59:59 de Lima, M es diciembre; un segundo después, enero. Quien
   tenía diciembre y enero pagados cuenta en los dos instantes. El resultado es el mismo con el servidor en otra zona
   horaria, y no depende de que haya corrido la tarea del cierre de mes. _(crítico)_
8. **Lugares tomados.** Además de los activos cuentan, una sola vez por persona: _(crítico)_
   - a) el `CLIENTE` con una reserva de 24 horas sin vencer, y deja de contar en el instante exacto del vencimiento, sin
     esperar ninguna tarea;
   - b) el `CLIENTE` con el comprobante en verificación;
   - c) el `CLIENTE` con una solicitud de varios meses: una persona, no una por mes;
   - d) quien pagó y solo tiene meses posteriores a M+1 _(P-1)_.

   No cuentan la reserva de un alumno que renueva o regresa, la solicitud cancelada, la vencida ni la de pago rechazado.
9. **Aislamiento del conteo.** Dadas las academias A (llena) y B (con lugar), con alumnos, reservas y límites distintos,
   cada una se decide solo con lo suyo: agregar activos, reservas o un límite en B no cambia el consumo ni el bloqueo de A,
   y al revés. Una persona con el mismo DNI en las dos cuenta por separado en cada una. _(crítico)_

### El bloqueo

10. **Bloqueo al enviar.** Dada una academia llena, cuando una persona nueva envía `POST /api/a/{nombreCorto}/inscripcion`,
    entonces responde 409 `INSCRIPCIONES_CERRADAS` y no crea ni cambia nada: ni alumno, ni solicitud, ni cobro, ni matrícula,
    ni reserva, ni consentimiento, ni auditoría, ni correo. Vale para el público y para una `SECRETARIA` o un `ADMIN` desde
    recepción, sin excepción por rol, y para una inscripción en cualquier mes, de M a M+12. _(crítico)_
11. **El borde.** Con límite N y N − 1 lugares tomados, entra una persona nueva y la siguiente recibe el 409. Al subir el
    límite, al quitarlo, al vencer o cancelarse una reserva, el siguiente envío ya entra. Sin límite, nunca hay 409 por esta
    causa. _(crítico)_
12. **Un cliente que vuelve** (`CLIENTE` sin solicitud activa, por ejemplo con la reserva vencida o cancelada) es una persona
    nueva: con la academia llena recibe el 409; con un lugar libre entra y ocupa **uno**. Sus reservas viejas no suman.
    _(crítico)_
13. **Dos a la vez.** Dado un solo lugar libre y dos envíos simultáneos de personas distintas, con otro plan, otra hora y otra
    conexión, y tanto en línea como uno en línea y otro en recepción, exactamente uno crea la solicitud y el otro recibe el
    409. Con diez envíos y tres lugares, entran tres. No hay interbloqueos ni 500, tampoco con cobros, aprobaciones y
    cancelaciones a la vez. Los envíos de dos academias no se esperan entre sí por el límite. _(crítico)_
14. **Nunca un pago ni a quien ya estaba** (D-44.10, D-45.7). Con la academia llena, o con más lugares tomados que el límite,
    funciona igual que sin límite: _(crítico)_
    - a) cobrar en efectivo una solicitud vigente;
    - b) subir el comprobante de una solicitud vigente, desde el seguimiento o desde recepción;
    - c) aprobar y rechazar un pago, con el paso de `CLIENTE` a alumno, su usuario y su carnet;
    - d) reintentar un pago rechazado **en la misma solicitud**, con otro comprobante o en efectivo, aunque al rechazarse
      haya dejado de contar y otra persona haya tomado ese lugar (sigue pidiendo el cupo de la hora, como hoy);
    - e) renovar, en efectivo o con comprobante, a un `ALUMNO_ACTIVO` o `ALUMNO_VENCIDO`, también después de meses sin pagar.

    El consumo puede pasar del límite («152 de 150»).
15. **Orden de los errores.** `INSCRIPCIONES_CERRADAS` va después de `SOLICITUD_YA_REGISTRADA`, `TEXTOS_ACTUALIZADOS`,
    `MES_CAMBIO`, `MES_SOLO_EN_RECEPCION`, `PLAN_NO_DISPONIBLE` y `DNI_YA_REGISTRADO`, y antes de
    `LIMITE_DE_RESERVAS_PENDIENTES` y los demás. Así, repetir el envío que tomó el último lugar responde
    `SOLICITUD_YA_REGISTRADA` con su código, y un alumno o quien tiene una solicitud activa recibe `DNI_YA_REGISTRADO`, no el
    aviso de academia llena. _(crítico)_
16. **Cambio del límite durante un envío.** Un `PUT` que baja un límite ya puesto y un envío simultáneo se ordenan: el envío
    se decide completo con el límite anterior o con el nuevo, y ninguna solicitud confirmada se deshace. _(crítico)_

### Lo que ve cada uno

17. **Formulario público.** `GET /api/a/{nombreCorto}/inscripcion` agrega `recibeInscripciones`: `false` si la academia está
    llena y `true` si no, con la misma regla del envío, sea cual sea `mes` o `meses` y tenga o no sesión quien pide. El resto
    de la respuesta no cambia. No bloquea, no escribe y no audita. _(crítico)_
18. **Sin cifras en público.** Ni el formulario, ni el 409, ni ninguna otra respuesta de `/api/a` lleva el límite, el
    consumo, los lugares tomados ni cuántos faltan. El 409 no lleva `detalles`. Su mensaje es: _(crítico)_
    - para el público, «Por ahora no recibimos inscripciones nuevas.»;
    - con sesión de recepción de esa academia, «La academia llegó a su límite de alumnos. Pide la ampliación a Mybra Tech.».
19. **Consumo de la academia.** `GET /api/limite-alumnos` responde a `ADMIN` y `SECRETARIA` con
    `{ limite, activos, aviso }` de su academia. `ENTRENADOR` y `ALUMNO`, 403; sin sesión, 401. `aviso` es: _(crítico)_
    - `COMPLETO` si la academia está llena;
    - `CERCA` si no lo está y `activos` llega al 90 % del límite (`activos × 10 ≥ limite × 9`, con enteros): con 150, desde
      135; con 10, desde 9;
    - `NINGUNO` en los demás casos y siempre que no haya límite.

    El Superadmin recibe solo `{ limite, activos }` de cada academia: ningún nombre, DNI, id, reserva ni aviso (D-29).
20. **Consumo en el panel.** En el inicio y en la lista de alumnos, la secretaria y el administrador ven siempre «120 de 150
    alumnos activos», con la aclaración «Con este mes o el siguiente pagado». Sin límite, «120 alumnos activos». Si la
    consulta falla, el resto de la pantalla funciona.
21. **Avisos en el panel.** Junto al consumo:
    - con `CERCA`: «Tu academia está cerca de su límite de alumnos. Pide la ampliación a Mybra Tech.»;
    - con `COMPLETO`: «No se aceptan inscripciones nuevas: los alumnos activos y las inscripciones en curso llegaron al
      límite. Pide la ampliación a Mybra Tech. Tus alumnos pueden renovar con normalidad.».
22. **Al abrir el formulario** con `recibeInscripciones: false` no se muestran los pasos, sino «Por ahora no recibimos
    inscripciones nuevas.» y «Contáctanos: {teléfono}» con su enlace para llamar; sin teléfono configurado, «Acércate a
    recepción.». Siguen los enlaces para consultar una solicitud e ingresar. Con sesión de recepción se ve el texto del
    criterio 18 y un enlace al panel.
23. **Al enviar** con la academia que se llenó mientras tanto: se muestra el mismo aviso que al abrir, sin sugerir otro plan
    ni otra hora, y lo escrito no se pierde (el borrador y su clave se conservan). El botón permite intentar de nuevo.
24. **Pantalla del Superadmin.** Cada academia activa de la lista muestra «120 de 150 alumnos activos», o «120 alumnos activos
    · sin límite», y el botón «Límite de alumnos», que abre un diálogo con el valor actual (vacío: sin límite). Si el nuevo
    límite es menor que el consumo, avisa antes de guardar: «Hay 120 alumnos activos. Nadie pierde su lugar, pero no
    entrarán personas nuevas.». Si el conteo de una academia no carga, las demás se ven igual. En las suspendidas no se
    muestra.
25. **Auditoría visible.** El administrador ve la operación en «Auditoría» como «Cambió el límite de alumnos», tipo
    Configuración, hecha por «Mybra Tech», con el límite anterior y el nuevo («Sin límite» si es `null`), también en el
    Excel. _(prueba obligatoria: el catálogo de la 036 la exige)_

## Casos límite

- **Reserva de fin de mes:** una reserva de M en verificación al empezar el mes siguiente deja de contar, porque su mes ya
  pasó. Si después se aprueba, no se bloquea (criterio 14).
- **Solicitud de varios meses que empezó el mes anterior:** cuenta por sus meses de M en adelante.
- **Confirmar un pago:** la persona pasa de reserva a activa en la misma transacción; los lugares tomados no cambian, salvo
  P-1.
- **El día 1:** quien no renovó y solo tenía el mes anterior deja de contar a las 00:00 de Lima.
- **«Liberar meses» (039, P-4):** la matrícula liberada deja de ser `VIGENTE` y deja de contar.
- **Límite 1:** con un activo, el aviso es `COMPLETO`, sin pasar por `CERCA`.
- **`COMPLETO` con un consumo bajo:** 140 activos y 10 reservas, con límite 150, muestran «140 de 150» y el aviso de
  completo. El texto nombra las inscripciones en curso para que se entienda.
- **Cifra distinta en el mismo inicio:** el dashboard cuenta solo el mes en curso (D-42.3) y el consumo, también el
  siguiente (D-45.5). Cada cifra lleva su aclaración.

## Reglas de negocio aplicables

- D-44.10: solo el Superadmin pone el límite; aviso al 90 %; al 100 % se bloquea antes de pagar.
- D-45.5 a D-45.9: quién es activo, qué cuenta para bloquear, a quién nunca se bloquea, el texto sin cifras y el límite
  menor que el consumo.
- RN-01 y RN-28: el pago confirmado convierte en alumno; el pago en verificación conserva su lugar.
- D-23 y D-29: aislamiento, y el Superadmin no ve los datos internos.

## Contrato

Esquemas zod estrictos en `packages/contratos/src/limite-alumnos.ts`.

| Método y ruta | Quién | Entrada | Salida |
| --- | --- | --- | --- |
| `GET /api/plataforma/academias/{id}/limite-alumnos` | Superadmin | — | 200 `{ limite: entero \| null, activos: entero }` |
| `PUT /api/plataforma/academias/{id}/limite-alumnos` | Superadmin | `{ limite: entero \| null }` | 200, lo mismo que el `GET` |
| `GET /api/limite-alumnos` | `REGISTRAR_INSCRIPCION_Y_COBRO` | — | 200 `{ limite, activos, aviso }` |
| `GET /api/a/{nombreCorto}/inscripcion` | público | sin cambios | agrega `recibeInscripciones: boolean` |
| `POST /api/a/{nombreCorto}/inscripcion` | público y recepción | sin cambios | nuevo 409 `INSCRIPCIONES_CERRADAS`, sin `detalles` |

- **Eventos:** ninguno. No hay correos ni avisos automáticos (D-08).
- **Permisos:** sin filas nuevas en la matriz. `REGISTRAR_INSCRIPCION_Y_COBRO` ya es de `ADMIN` y `SECRETARIA`.
- La cotización (`POST …/inscripcion/cotizacion`) no cambia: no reserva ni escribe.

## Cambios al modelo de datos

- Tabla nueva `limites_alumnos`: `academia_id` (llave primaria, llave foránea a `academias` sin borrado en cascada), `limite`
  entero nulo con `CHECK` de 1 a 100 000, `creado_en` y `actualizado_en`. Una fila por academia como mucho; sin fila o con
  `limite` nulo, sin límite. Sin datos al migrar.
- RLS activada y forzada con la forma de la 001 (leer, crear y actualizar solo con la academia del contexto; sin política de
  borrado).
- Rol de la API: `SELECT`, `INSERT` y `UPDATE` solo de `limite` y `actualizado_en`. Sin `DELETE`.
- Ninguna función ni vista nueva; la lista de funciones `SECURITY DEFINER` permitidas (001, criterio 124) sigue vacía.

## Fuera de alcance

- Cobrar por la ampliación, planes de Mybra Tech o pedir la ampliación desde el sistema.
- Límites de entrenadores, usuarios, archivos o clases particulares.
- Avisos por correo o WhatsApp, y un historial de consumo.
- Lista de espera para personas nuevas.
- Poner el límite en el formulario de crear academia: nace sin límite y se pone después.

## Impacto en especificaciones anteriores

- **001 y 002:** dos rutas nuevas de plataforma y una tabla nueva. `AcademiaResumen` no cambia.
- **005, 007, 010d y 038:** el formulario tiene un campo más y el envío, un 409 más. Dos pruebas de integración comprueban
  las claves exactas del formulario (`inscripciones/lectura-publica.test.ts` y `mes-siguiente-formulario.test.ts`), y también
  lo hacen pruebas de `packages/contratos`. Las protegidas se actualizan en un commit propio «Pruebas protegidas (049): …».
- **036:** el catálogo pasa de 76 a 77 operaciones; se actualiza su prueba (`auditoria-consulta/catalogo-de-la-spec.ts` y
  `catalogo.test.ts`). Su especificación no se reescribe: la operación queda descrita aquí (criterio 25).
- **032:** sin cambios. Su «alumnos activos» sigue siendo el de D-42.3.
- **046, 047 y 048:** sin dependencia. La 046 ya cambió la lista de academias del Superadmin, donde va el botón nuevo.

## Riesgos aceptados

- **Reservas falsas en línea.** Alguien puede llenar los lugares libres con solicitudes que no piensa pagar. Lo mitigan el
  tope de 5 reservas por conexión, el vencimiento a las 24 horas y que recepción puede cancelar solicitudes.
- **Pagó por Yape y dejó vencer su reserva.** Si nunca subió el comprobante, el sistema no sabe que pagó: su solicitud está
  vencida y, con la academia llena, tiene que esperar la ampliación. Hoy pasa lo mismo cuando la hora se llena.
- **El consumo puede pasar del límite** por renovaciones, regresos y pagos rechazados que se reintentan. Lo pide D-45.7.
- **Los envíos de una misma academia con límite se hacen de uno en uno.** Cada uno dura milisegundos; es el precio de no
  pasarse nunca.
- **Un envío que empezó cuando la academia no tenía límite** no espera al Superadmin que lo está poniendo por primera vez:
  puede entrar una persona de más. No afecta a ningún pago.

## Decisiones

- **DR-1.** El límite va en una tabla propia y no en `academias`: así el cambio y su auditoría en la academia van en la misma
  transacción (`academias` solo se escribe como plataforma, y `auditoria` solo con la academia). Tampoco en
  `configuraciones`, que es lo que edita el administrador.
- **DR-2.** El conteo para el Superadmin corre con `conAcademia` y el servicio devuelve solo dos números, como ya hace la 002
  con los administradores. Se descartó una función `SECURITY DEFINER`: la 001 las prohíbe y, con la RLS forzada, no se salta
  las políticas salvo que su dueño sea superusuario, algo que no se puede asumir en el hosting.
- **DR-3.** Una academia suspendida no admite cambiar ni ver su límite hasta reactivarla, igual que sus administradores.
- **DR-4.** El 409 tiene un solo código para el público y recepción; solo cambia el mensaje.
- **DR-5.** Un `INACTIVO` no cuenta aunque tenga meses pagados, como en la 032. Hoy ninguna pantalla pone ese estado.
- **DR-6.** El aviso del 90 % se mide con el consumo que se ve, y el de completo, con lo que de verdad bloquea.

## Preguntas abiertas

- **P-1. ¿Cuenta para bloquear quien ya pagó un mes lejano?** Alguien se inscribe en diciembre para marzo. Mientras no paga,
  su reserva cuenta (D-45.6), pero al pagar dejaría de contar hasta febrero, porque D-45.5 mira solo este mes y el
  siguiente. Con un límite de 150 podrían pagar 200 personas para marzo.
  **Propuesta:** que siga contando para bloquear, sin sumarse en lo que se muestra. **Valor provisional:** la propuesta. Si
  la respuesta es no, se quitan el criterio 8 d y la última parte de «Lugares tomados».
- **P-2. ¿Qué es «reintentar un pago rechazado» (D-45.7)?** La persona puede reintentar en su misma solicitud, con su enlace o
  en recepción, o llenar un formulario nuevo con el mismo DNI.
  **Propuesta:** la garantía vale para la misma solicitud; un formulario nuevo cuenta como persona nueva. Con la academia
  llena el formulario ni se abre y ofrece «Consulta tu solicitud», donde se reintenta. **Valor provisional:** la propuesta.
