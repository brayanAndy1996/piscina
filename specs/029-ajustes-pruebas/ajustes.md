# 029 · Lote de ajustes de las pruebas del 18/12/2026

- **Método:** lote de ajustes (D-38). Sin `plan.md` ni `tasks.md` por cambio; las tareas por rol van al final y el
  registro adversarial del cambio 2 (único de nivel C) va en [`rondas.md`](rondas.md).
- **Aprobado por Bryan:** 18/12/2026, los cuatro cambios con su nivel. **Entregas:** una sola (4 cambios, un solo C).
- **Estado:** ✅ implementado y documentado el 18/12/2026; el PR está pendiente de unirse a `main`. La nota del lote está en
  [`specs/backlog.md`](../backlog.md), en la sección de mejoras posteriores al MVP de recepción.
- **Decisiones que el orquestador anota en `docs/decisiones.md` (D-38, punto 4):** los cambios 2 y 4 modifican reglas de
  los requerimientos o de specs anteriores (el nivel general ya no cambia solo por recomendación, 013; el contacto de
  emergencia deja de ser obligatorio, HU-01 y 005); el cambio 1 amplía la lista de grados de 005.

## Cambios

| # | Cambio | Nivel | Criterio de aceptación (resumen; detalle abajo) | Afecta | Estado |
| --- | --- | --- | --- | --- | --- |
| 1 | Grado: «Superior técnico» y «Universidad» | A | El campo opcional del formulario ofrece las dos opciones después de «5.° de secundaria» y antes de «No estudia»; la API y la base las aceptan y la ficha las muestra con su nombre. | HU-01, 005 (N5) | ✅ |
| 2 | Cambio de nivel directo por recepción, con clases opcionales | C | Admin o secretaria cambian `alumnos.nivel` con motivo y auditoría, y en el mismo paso, si quieren, las clases de una matrícula (reglas de la 010c); el entrenador no puede. | HU-03, HU-21, RN-11, RN-22, sección 2.1, 010c, 013 | ✅ |
| 3 | Borrador de la inscripción en la pestaña | B | Al recargar `/a/{nombreCorto}/inscripcion` se recupera lo escrito (sin archivos ni consentimientos); se borra al enviar, al cerrar la pestaña o con «Borrar datos y empezar de nuevo». | HU-01, D-27 | ✅ |
| 4 | Contacto de emergencia opcional | B | Se puede enviar la inscripción sin contacto; si se llena, nombre y celular van juntos; las fichas muestran «No registrado». | HU-01, 005, 012 | ✅ |

## Criterios

### Cambio 1 · Grado (A)

1.1. `GRADOS_COLEGIO` y `NOMBRE_GRADO_COLEGIO` (`packages/contratos/src/inscripcion.ts`) suman `SUPERIOR_TECNICO`
     («Superior técnico») y `UNIVERSIDAD` («Universidad»), en ese orden, entre `SECUNDARIA_5` y `NO_ESTUDIA`. El
     comentario deja de decir «de inicial a 5.° de secundaria».
1.2. La migración `<marca>_grados_superiores` hace `ALTER TYPE "grado_colegio" ADD VALUE 'SUPERIOR_TECNICO' BEFORE
     'NO_ESTUDIA'` y lo mismo con `UNIVERSIDAD` (sin usar los valores nuevos en la misma migración); el enum
     `GradoColegio` de `schema.prisma` queda en el mismo orden. Prueba (no protegida): los valores de `grado_colegio`
     en la base son exactamente `GRADOS_COLEGIO`, en orden, y una inscripción con `UNIVERSIDAD` responde 201.
1.3. El selector de `PasoDatos.tsx` y la ficha del personal (`SeccionFicha.tsx`) muestran los nombres nuevos (los toman
     de `NOMBRE_GRADO_COLEGIO`; el tipado exige las dos etiquetas). La etiqueta del campo, ver DT-1.

### Cambio 2 · Cambio de nivel directo (C)

Reutiliza las definiciones de la 010 (M, M+1, «ahora», cupo libre) y de la 013 (nivel general, recomendación).
**Matrícula modificable:** la que acepta `sePuedeCambiarElHorario` (criterio 35 de 010: de M o de M+1, `VIGENTE` o en
verificación; no una reserva de 24 horas, `FINALIZADA` ni `CANCELADA`).

2.1. **Lectura para la pantalla.** `GET /api/alumnos/{id}/cambio-de-nivel?nivel={N}` responde 200
     `opcionesCambioDeNivelSchema` (estricto): `alumno` (`id`, `nivel`), `nivel` (N), `recomendacionPendiente`
     (`{ id, nivelPropuesto }` o `null`) y `matriculas`: las modificables del alumno por mes, cada una con la forma de
     `matriculaDelHorarioSchema` (010c) más `planAplica` (`true` si `niveles_aplicables` del plan incluye N); su
     `clasesDelPlan` son las clases activas de **N** en los días y franjas del plan, con el cupo del criterio 46 de 010,
     o `[]` si `planAplica` es `false`. `?nivel` ausente o inválido, 400 `SOLICITUD_INVALIDA`; N igual al nivel
     actual, 409 `NIVEL_IGUAL_AL_ACTUAL`. Sin bloqueos, escrituras ni auditoría; `Cache-Control: no-store`; sin DNI,
     datos médicos ni datos de otros alumnos. _(prueba obligatoria)_
2.2. **Cambio.** `POST /api/alumnos/{id}/cambio-de-nivel` con `cambiarNivelSchema` (estricto): `nivelActual` (el que
     vio quien cambia), `nivel` (distinto de `nivelActual`; si no, 400), `motivo` (3 a 200 caracteres con 3 visibles,
     como `cambiarHorarioSchema`) y `horario` opcional `{ matriculaId (uuid), claseIds (claseIdsSchema) }`, para una
     sola matrícula. En una transacción: pasa `alumnos.nivel` a `nivel` (y `actualizado_en`) y, si vino `horario`,
     cambia las clases de esa matrícula como el criterio 35 de 010 (borra las que salen, inserta las que entran con
     `agregada_en` = «ahora»; dinero, clases totales y usadas no cambian). Responde 200
     `{ alumno: { id, nivel }, matricula }` (`matricula` con la forma de `respuestaCambioHorarioSchema`, o `null` sin
     `horario`). _(crítico)_ (HU-21, sección 2.1)
2.3. **Permisos.** Las dos rutas llevan `@Permiso('MODIFICAR_HORARIO_ALUMNO')` (DT-2): `ADMIN` y `SECRETARIA` pasan;
     `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`, sin escribir ni auditar; sin sesión o solo con la del Superadmin, 401;
     clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO` (orden del criterio 3 de 013). `MATRIZ_PERMISOS` no cambia.
     _(crítico)_ (sección 2.1, D-29)
2.4. **Aislamiento y errores, en este orden.** `{id}` que no es UUID, inexistente, de otra academia o de un `CLIENTE`:
     404 `NO_ENCONTRADO` con el cuerpo de `alumnoNoEncontrado`, idéntico en los cuatro casos → alumno `INACTIVO`: 409
     `ALUMNO_INACTIVO` → `alumnos.nivel` distinto de `nivelActual`: 409 `NIVEL_DESACTUALIZADO` → con `horario`: un
     `matriculaId` que no es una matrícula modificable de **este** alumno (de otro alumno, de otra academia, inexistente
     o no modificable): 409 `MATRICULA_NO_MODIFICABLE`, el mismo cuerpo en todos los casos → plan que no aplica a
     `nivel`: 409 `PLAN_NO_APLICA_AL_NIVEL` → clases que no cumplen el criterio 4 de 010 con el plan de hoy y el
     **nivel nuevo** (o de otra academia): 409 `SELECCION_NO_VALIDA` (errores uniformes, como 010c) → sin cupo: 409
     `SIN_CUPO` con `detalles.claseIds`. Cualquier rechazo deja todo como estaba: ni el nivel ni las clases cambian, sin
     auditoría. `?academiaId=` y las cabeceras `X-Academia-Id` o `X-Alumno-Id` no cambian nada; con la sesión de A, un
     alumno, una matrícula o una clase de B nunca se leen ni se escriben (RLS). _(crítico)_ (D-23, Ley 29733)
2.5. **Auditoría.** Un cambio exitoso escribe una entrada `NIVEL_CAMBIADO` (entidad `alumno`, `entidadId`, actor
     `USUARIO`, IP, `motivo`, `datosAntes: { nivel }`, `datosDespues: { nivel }`, sin `solicitudId`) y, si las clases
     cambiaron, una `MATRICULA_HORARIO_CAMBIADO` (criterio 40 de 010, con el mismo `motivo`). Un `horario` con las
     mismas clases que ya tiene no escribe esa segunda entrada. Sin DNI, nombres ni datos médicos. _(crítico)_ (RN-22,
     RNF-06)
2.6. **Aforo.** Las clases que entran necesitan cupo libre en el mes de la matrícula (criterio 36 de 010, con las
     reservas de prioridad si es de M+1); las que se quedan no se vuelven a comprobar. Pruebas deterministas: este
     cambio y una inscripción pública (005), una renovación (010a) o un cambio de horario (010c) de otro alumno por el
     último cupo de la misma clase: entra uno solo y el otro recibe `SIN_CUPO`; la ocupación nunca pasa del aforo.
     _(crítico)_ (RN-11)
2.7. **Bloqueos y concurrencia.** Orden: `bloquearActorVigente` → el alumno con `FOR UPDATE` → la matrícula de
     `horario` con `FOR UPDATE` → `bloquearClasesParaCupo` con las que salen y las que entran en una llamada → «ahora»
     → decisiones → escrituras y auditoría (el de 010c y 013, sin ciclos). Pruebas deterministas, sin `40P01` ni 500:
     dos cambios a la vez con el mismo `nivelActual` (doble clic o dos personas): uno 200 y el otro 409
     `NIVEL_DESACTUALIZADO`, una sola `NIVEL_CAMBIADO`; un cambio a la vez que la aprobación de una recomendación del
     mismo alumno (013): el que llega segundo responde 409 `NIVEL_DESACTUALIZADO` y el nivel cambia una sola vez; un
     cambio con `horario` a la vez que un `POST /api/matriculas/{id}/horario` de la misma matrícula, el marcado de
     asistencia del alumno o el cierre de mes: se serializan y el resultado es el de uno después del otro. _(crítico)_
2.8. **Recomendación pendiente.** El cambio directo no la toca: queda `PENDIENTE`. Si después se aprueba y
     `alumnos.nivel` ya no es su `nivel_actual`, responde 409 `NIVEL_DESACTUALIZADO` (criterio 17 de 013, sin cambio de
     código); rechazarla funciona como siempre. _(prueba obligatoria)_
2.9. **Sin `horario`.** Las clases de las matrículas no cambian (como el criterio 20 de 013): el alumno sigue marcando
     en ellas hasta que recepción use «Cambiar horario» o renueve con clases del nivel nuevo. _(prueba obligatoria)_
2.10. **Web.** En `/panel/alumnos/{id}`, junto al nivel, y en las acciones de la fila de la lista de alumnos (025),
     quien tiene `MODIFICAR_HORARIO_ALUMNO` ve «Cambiar nivel»: elige el nivel nuevo y el motivo; con la lectura 2.1,
     para la primera matrícula de la lista, si `planAplica` ofrece «Cambiar también sus clases de {mes}» con las
     `clasesDelPlan` y sus cupos; si no, dice «El plan {nombre} no es para {nivel}: sus clases se cambian al renovar»;
     si hay otra matrícula, dice que su horario se cambia después con «Cambiar horario»; si hay recomendación pendiente,
     lo avisa. `SIN_CUPO` vuelve a leer las opciones; `NIVEL_DESACTUALIZADO` recarga la ficha y lo dice. En
     `/panel/cambios-de-nivel`, una recomendación cuyo `alumno.nivel` ya no es su `nivelActual` muestra «El nivel ya
     cambió a {nivel}» y oculta «Aprobar». El entrenador no ve el botón. _(prueba obligatoria, componentes)_

### Cambio 3 · Borrador de la inscripción (B)

3.1. En `/a/{nombreCorto}/inscripcion` (el mismo formulario que usa recepción desde «Nueva inscripción», DR-3 de 005),
     cada cambio del formulario se guarda, con una espera corta (unos 500 ms), en `sessionStorage` (nunca
     `localStorage`) con la clave `aquagestion:inscripcion:{nombreCorto en minúsculas}` y el valor
     `{ version: 1, guardadoEn, claveIdempotencia, paso, campos }`; `campos` son los de `CamposInscripcion` **sin**
     `consentimientos`. Nunca se guardan la foto, archivos, la cotización, el código de descuento ni el token.
3.2. Al abrir la página, si hay un borrador válido (lo valida un esquema zod; `version` distinta, JSON roto, otra
     forma o más de 2 horas desde `guardadoEn` → se borra y se ignora, DT-5), se restauran los campos, la
     `claveIdempotencia` (DT-4) y el paso, y se avisa «Recuperamos los datos que habías escrito. Si elegiste una foto,
     vuelve a elegirla.».
3.3. Al restaurar, con la oferta del mes ya cargada: un mes que ya no se ofrece descarta mes, plan y clases; un plan
     que no está en la oferta descarta plan y clases; una clase que no está o tiene 0 cupos se quita. Un paso posterior
     al del plan (foto o resumen) vuelve al del plan, para cotizar de nuevo; un paso que no existe en el formulario
     (apoderado de un adulto) vuelve a «Datos». Nada de esto muestra un error de la página.
3.4. «Borrar datos y empezar de nuevo» (visible cuando hay algo escrito) borra el borrador, vacía el formulario, crea
     otra `claveIdempotencia` y vuelve al primer paso. El borrador también se borra con el 201 del envío y con el 409
     `SOLICITUD_YA_REGISTRADA` que trae el código; al cerrar la pestaña lo borra el navegador.
3.5. Si `sessionStorage` no está disponible o está lleno, el formulario funciona igual, sin borrador y sin error.
     Pruebas de componentes: recargar en el paso de la ficha restaura los datos; el plan que desapareció se descarta;
     otro `nombreCorto` no ve el borrador; enviar con éxito lo borra; el botón lo borra.

### Cambio 4 · Contacto de emergencia opcional (B)

4.1. `fichaMedicaSchema.contactoEmergencia` pasa a `.optional()` (mismo objeto estricto, con `nombre` y `telefono`
     obligatorios dentro): sin contacto, la inscripción responde 201; con el objeto y uno de los dos campos ausente o
     inválido, 400 `SOLICITUD_INVALIDA` en ese campo. No se acepta `null`.
4.2. Migración `<marca>_contacto_emergencia_opcional`: `contacto_emergencia_nombre` y `contacto_emergencia_telefono`
     de `fichas_medicas` pasan a `NULL` y se agrega el `CHECK` `fichas_medicas_contacto_completo`
     (`(contacto_emergencia_nombre IS NULL) = (contacto_emergencia_telefono IS NULL)`); `schema.prisma` con `String?`.
     Privilegios sin cambios. Prueba: un `INSERT` con solo uno de los dos responde 23514.
4.3. `inscripciones.service.ts` guarda los dos en `NULL` sin contacto. Una nueva inscripción del mismo DNI (D-28)
     reemplaza la ficha como hoy hace con los demás campos opcionales: sin contacto, queda en `NULL`.
4.4. `fichaMedicaVisibleSchema.contactoEmergencia` (`packages/contratos/src/panel-entrenador.ts`) pasa a
     `{ nombre, telefono } | null`; `leerFichaMedica` (`backend/src/modulos/alumnos/ficha.ts`) devuelve `null` si las
     columnas son `NULL`. La ficha del entrenador y la del personal (012) traen `contactoEmergencia: null` en ese caso.
4.5. Web: `PasoFicha.tsx` titula «Contacto de emergencia (opcional)»; `construirEnvio` omite el objeto si los dos
     campos están vacíos y lo envía si hay alguno; la validación del paso marca «Completa también el celular del
     contacto» o «Completa también el nombre del contacto». `DatosMedicos.tsx` muestra «No registrado» si es `null`.
     El carnet, la bandeja de verificación y la lista de alumnos no muestran el contacto (sin cambios).

## Decisiones técnicas

- **DT-1.** La etiqueta del campo pasa a «Grado de estudios (opcional)» en el formulario y «Grado de estudios» en la
  ficha, porque «Universidad» no es un grado del colegio. Los nombres técnicos (`grado_colegio`, `gradoColegio`) no
  cambian. Si Bryan prefiere «Grado del colegio», se revierte sin costo.
- **DT-2.** El cambio de nivel reutiliza `MODIFICAR_HORARIO_ALUMNO` (el de la aprobación de recomendaciones y del cambio
  de horario: `ADMIN` y `SECRETARIA`). Alternativa descartada: un permiso nuevo `CAMBIAR_NIVEL_ALUMNO`, que cambia
  `MATRIZ_PERMISOS` y su prueba protegida sin dar nada que el permiso actual no dé.
- **DT-3.** Una ruta propia que cambia nivel y clases a la vez (todo o nada) con `nivelActual` como control optimista.
  Alternativas descartadas: llamar a la ruta de nivel y luego a `POST /api/matriculas/{id}/horario` (si la segunda
  falla, el nivel queda cambiado y las clases no) y aceptar varias matrículas en un pedido (la prioridad de M+1
  depende de las clases de M; la segunda matrícula se cambia después con «Cambiar horario»). Se reutiliza
  `NIVEL_CAMBIADO` para que todos los cambios de nivel salgan en la misma consulta de auditoría; el directo se
  distingue por traer `motivo` y no `solicitudId`.
- **DT-4.** El borrador guarda la `claveIdempotencia`: si la respuesta del envío se perdió y la persona recarga,
  el reintento recibe `SOLICITUD_YA_REGISTRADA` con su código (criterio 23 de 005) en vez de chocar con su propio DNI.
- **DT-5.** El borrador vence a las 2 horas de su último cambio y no guarda los consentimientos (se vuelven a marcar
  al enviar). Motivo: en la PC de recepción la misma pestaña puede atender a otra persona; con el botón de 3.4 limitan
  que los datos de una persona aparezcan a la siguiente.

## Impacto en especificaciones anteriores

- **005:** criterio 12 (lista de campos obligatorios) y criterio 1 (columnas de `fichas_medicas`) cambian por el
  cambio 4; la lista N5 de grados suma dos valores (cambio 1).
- **013:** la definición «Nivel general: solo lo cambia la aprobación» y la regla para las historias siguientes quedan
  ampliadas por el cambio 2; los criterios 17 a 20 no cambian. «Fuera de alcance: cambiar el nivel sin una
  recomendación» queda resuelto aquí.
- **010c:** sin cambios; el cambio 2 reutiliza sus funciones (`sePuedeCambiarElHorario`, `validarSeleccion`,
  `cuposDelHorario`, `bloquearClasesParaCupo`).
- **012:** `fichaMedicaVisibleSchema.contactoEmergencia` pasa a nulo (cambio 4).

## Pruebas protegidas que cambian

Un commit «Pruebas protegidas (029): contacto de emergencia opcional», que el revisor comprueba:

- `backend/test/integracion/inscripciones/envio-validacion.test.ts` (criterio 12 de 005): quitar
  `['fichaMedica.contactoEmergencia', …]` de la lista de obligatorios (línea ~200) y sumar dos casos: el contacto con
  solo `nombre` responde 400 en `fichaMedica.contactoEmergencia.telefono` y con solo `telefono`, en `…nombre`. Los
  casos de teléfono inválido y nombre vacío (líneas ~140 a 147) y el del campo de más (línea ~267) se quedan.
- `backend/test/integracion/inscripciones/tablas.test.ts` (criterio 1 de 005): `contacto_emergencia_nombre` y
  `contacto_emergencia_telefono` con `obligatoria: false` (líneas 171 y 172).

Revisadas y **sin cambios** (envían o siembran un contacto completo, o solo lo usan como texto prohibido o privilegio):
`envio-correcto`, `privilegios`, `registro-tecnico`, `mes-siguiente-registro-tecnico`, `dni-registrado`,
`ficha-del-entrenador`, `ficha-del-personal`, `carnet-contenido`, `verificacion-bandeja-comprobante-007b`,
`ronda1-respuestas-protegido`, `inscripcion-010d-protegido`, `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs` y las
utilidades de `backend/test/utilidades/`. Grado: ninguna fija la lista (`tablas.test.ts` exige al menos un valor;
`lista-alumnos-protegido` y `datos-sensibles` usan `PRIMARIA_5` como dato). Nivel: ninguna; el inventario de
escrituras del entrenador (012) solo lista lo que el guard le deja pasar, y las rutas nuevas le responden 403;
`ESCRITURAS_QUE_EXISTEN_HOY` es un mínimo. Si al escribir las pruebas nuevas el test-writer ve otra que falla, para y
avisa al orquestador.

Pruebas protegidas **nuevas** (solo el cambio 2, en rojo antes del código): criterios 2.2 a 2.7.

## Riesgos aceptados

- **El borrador vive en el navegador:** DNI y ficha médica quedan en `sessionStorage` de esa pestaña hasta enviar,
  borrar, cerrar o vencer (2 horas). No sale del equipo ni va a la API.
- **Dos personas cambian el nivel a la vez:** la segunda recibe `NIVEL_DESACTUALIZADO` y lo vuelve a intentar con el
  nivel nuevo a la vista; no hay «último gana» silencioso.
- **Recomendación que queda obsoleta:** sigue en la bandeja hasta que recepción la rechace (2.8, 2.10).

## Preguntas abiertas

Ninguna. DT-1 cambia un texto visible: el orquestador lo muestra a Bryan junto con el lote.

## Tareas por rol

1. ✅ **test-writer:** el commit de pruebas protegidas de arriba; luego las protegidas nuevas de 2.2 a 2.7 (en rojo). (`9c5a684`)
2. ✅ **tester:** confirma que las nuevas fallan por la razón esperada.
3. ✅ **backend:** cambios 1 (contrato, migración), 4 (contrato, migración, servicio, ficha) y 2 (contratos
   `cambiarNivelSchema`, `opcionesCambioDeNivelSchema`, respuesta y error `PLAN_NO_APLICA_AL_NIVEL`; servicio y
   controlador en `backend/src/modulos/evaluaciones/` o `mensualidades/`; OpenAPI), con pruebas no protegidas de 1.2,
   2.1, 2.8, 2.9, 4.1 a 4.4.
4. ✅ **frontend:** 1.3, 2.10, 3.1 a 3.5 y 4.5, con pruebas de componentes.
5. ✅ **adversarial:** una tanda sobre el cambio 2 (registro en `rondas.md`, máximo 3 rondas; una ronda, sin críticas ni altas).
6. ✅ **revisor y tester:** una revisión del lote y la suite completa una vez. **documentador:** `docs/arquitectura.md`
   (cambio de nivel directo, contacto opcional), la guía de Windows y la nota del lote en `specs/backlog.md`.
