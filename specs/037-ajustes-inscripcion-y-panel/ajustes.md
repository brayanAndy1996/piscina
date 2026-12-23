# 037 · Lote de ajustes del 21 y 22/12/2026: ingreso, inscripción, pantallas de pago, planes y fotos

- **Método:** lote de ajustes (D-38). Sin `spec.md`, `plan.md` ni `tasks.md`; las tareas por rol van al final y el registro
  adversarial de los cambios C va en `rondas.md` (uno por entrega).
- **Fuente:** D-43 (aprobada, en [`docs/decisiones.md`](../../docs/decisiones.md)), puntos 1, 3, 4, 11 (solo el
  comentario), 12, 18 y 22. Cambia D-41 punto 4 (contacto de emergencia), el tipo de sangre obligatorio de 005 y «el plan no
  se borra, se desactiva» de 004. El sistema no está lanzado: no hay datos que migrar.
- **Estado:** **aprobado por Bryan el 22/12/2026** (niveles, partición y DT). La 034b ya está en `main`. **037a: implementada,
  pendiente de unir** (commits de `dfa39a4` al de cierre; la ronda 1 de [`rondas.md`](rondas.md) no tiene fallas críticas ni
  altas). **037b: implementada, en revisión** (commits de `2172e60` a `d9655fe`, en el mismo PR #74 que la 037a; la ronda 1
  tampoco tiene críticas ni altas).
- **Entregas (D-38, punto 3: tres cambios C):** **037a** = cambios 1, 2, 3, 4, 7 y 8 (C: 4 y 7, una tanda adversarial);
  **037b** = cambios 5 y 6 (C: 6, otra tanda). Cada una con su revisión; las dos van en el PR #74, como pidió Bryan.

## Cambios

| # | Cambio (punto D-43) | Nivel | Criterio (resumen; detalle abajo) | Afecta | Entrega |
| --- | --- | --- | --- | --- | --- |
| 1 | Botón «Inscripción» en el ingreso (1) | A | Bajo los textos de ayuda: separador, «¿Todavía no eres alumno?» y botón secundario a `/a/{nombreCorto}/inscripcion` | 002 | 037a |
| 2 | Título «Datos personales del alumno» (3) | A | `ETIQUETA_PASO.datos` cambia; la ficha del personal no | 005 | 037a |
| 3 | Comentario del descuento por hermanos (11) | A | Texto en el resumen con el teléfono de la academia o «acércate» | 005 | 037a |
| 4 | Ficha médica opcional; contacto obligatorio para menores (4) | C | Tipo de sangre opcional en contrato, API y base; la API exige el contacto a un menor; el paso se salta; el apoderado va antes de la ficha | HU-01, 005, 012, 029 | 037a |
| 5 | Orden de la confirmación y del seguimiento (12) | B | WhatsApp arriba, Yape, cuenta, monto, reserva, código, enlace; pagos solo en espera de pago | 005, 007b, 023b | 037b |
| 6 | QR de Yape (12) | C | El administrador lo sube, cambia y quita; se ve en confirmación, seguimiento y recepción; solo con el token | 007b, 022, 023 | 037b |
| 7 | Eliminar un plan sin matrículas (18) | C | `DELETE /api/planes/{id}`; con cualquier matrícula, 409 y se desactiva | 004 | 037a |
| 8 | Descargar mis fotos (22) | B | Una a una y todas en un ZIP armado en el navegador, con la ruta de hoy | 014a | 037a |

**Niveles revisados:** el 7 sube a C (da `DELETE` sobre una tabla del negocio al rol de la app, con política RLS nueva, y
compite con la inscripción: aislamiento entre academias). El 8 baja a B: con el ZIP en el navegador (DT-8) no hay ruta ni
lectura nueva en el servidor; usa `GET /api/mi-panel/multimedia/{id}/archivo`, cuyo aislamiento ya prueban las protegidas de 014.

## Criterios

### Cambio 1 · Botón «Inscripción» (A)

1.1. En `PaginaIngresarAcademia.tsx`, solo con la academia cargada (no al cargar, suspendida, inexistente ni con error),
     después de los dos textos de ayuda, que no cambian: un separador, «¿Todavía no eres alumno?» y un `Link`
     «Inscripción» con `ESTILO_BOTON.secundario w-full` a `/a/{encodeURIComponent(nombreCorto)}/inscripcion`. El ingreso
     del Superadmin no cambia. Estilo según P1 de la D-43.

### Cambio 2 · Título del paso de datos (A)

2.1. `ETIQUETA_PASO.datos` = «Datos personales del alumno» (lo usan el título del paso y el indicador de avance).
     `SeccionFicha.tsx` no cambia. Las pruebas que buscan «Datos personales» por subcadena siguen valiendo.

### Cambio 3 · Comentario del descuento por hermanos (A)

3.1. En `PasoResumen.tsx`, debajo de «Monto a pagar»: «¿Inscribes a hermanos? Para el descuento por hermanos, comunícate
     con la academia al {teléfono} o acércate a ella.»; sin teléfono: «… acércate a la academia.». El sistema no calcula
     nada. La sección del código de descuento sigue hasta la 039.

### Cambio 4 · Ficha médica opcional y contacto para menores (C)

Ruta crítica: entrada pública (formulario) y datos médicos y de menores (Ley 29733).

4.1. **Contrato.** `fichaMedicaSchema.tipoSangre` pasa a `.optional()`: ausente significa «no lo indicó»; `null` o un valor
     fuera de la lista, 400 en `fichaMedica.tipoSangre`. `NO_SABE` («No sé») sigue: es una respuesta («lo pregunté y no lo
     sé»), distinta de no responder (DT-1). `fichaMedica` sigue obligatorio como objeto (`{}` es válido) y estricto.
     `contactoEmergencia.nombre` pasa de 80 a 121 caracteres (nombres y apellidos del apoderado, DT-3). _(crítico)_
4.2. **Base.** Migración `<marca>_ficha_medica_opcional`: `fichas_medicas.tipo_sangre` sin `NOT NULL`; `schema.prisma` con
     `TipoSangre?`. El tipo enumerado y los privilegios no cambian. La fila de la ficha se escribe siempre, también si se
     saltó el paso (todas sus columnas opcionales en `NULL`). _(crítico)_
4.3. **API.** En `validarDatosDeHoy`, con la fecha de Lima: una persona menor de edad sin `fichaMedica.contactoEmergencia`
     responde 400 `SOLICITUD_INVALIDA` con el campo `fichaMedica.contactoEmergencia` y «Para una persona menor de edad, el
     contacto de emergencia es obligatorio; puede ser su apoderado.», junto a los demás errores de ese paso, sin escribir
     nada (ni persona, ni reserva de cupo, ni auditoría). Un mayor sin contacto sigue en 201. La API no copia el apoderado
     por su cuenta (DT-2). Vale igual desde recepción (la misma ruta, DR-3 de 005). Un cliente que vuelve (criterio 21 b de
     005) reemplaza la ficha entera: lo que no envía queda en `NULL`, también el tipo de sangre. _(crítico)_
4.4. **Lecturas.** `fichaMedicaVisibleSchema.tipoSangre` pasa a `.nullable()` y `leerFichaMedica` devuelve `null`. La ficha
     del entrenador (012) y la del personal la traen así; `DatosMedicos.tsx` muestra «No registrado» con `null` y «No sé» con
     `NO_SABE`. El carnet, la bandeja de verificación y la lista de alumnos siguen sin mostrarla. _(crítico)_
4.5. **Orden de los pasos.** `pasosDeInscripcion(true)` = `datos → apoderado → ficha → plan → foto → resumen` (el mayor, sin
     cambios; con dos meses, `mes` va primero). El orden completo de la D-43 (apoderado primero, sin «¿Desde cuándo?») es
     de la 038.
4.6. **Paso de la ficha.** «Tipo de sangre (opcional)» con la opción vacía «Sin indicar»; `validarPaso('ficha')` ya no
     exige elegirlo. Mayor: «Contacto de emergencia (opcional)», como hoy. Menor: «Contacto de emergencia» con la casilla
     «Es el apoderado ({nombres} {apellidos}, {celular})»; marcada, los campos se desactivan con esos datos y
     `construirEnvio` envía `{ nombre: "{nombres} {apellidos}", telefono }` del apoderado vigente al enviar. Un menor sin
     contacto y sin la casilla no avanza: «Para un menor de edad, el contacto de emergencia es obligatorio. Puedes usar los
     datos del apoderado.». Un contacto a medias sigue con los mensajes de 029 (4.5).
4.7. **Saltar el paso.** «Saltar este paso» (secundario, junto a «Siguiente»): si hay algo escrito en la ficha pide
     confirmar («Se borrará lo que escribiste en la ficha médica»), la vacía, a un menor le marca «Es el apoderado» y pasa
     al paso siguiente. Si la persona deja de ser menor (cambia la fecha), la casilla se ignora y el contacto vuelve a ser
     opcional. Un 400 en `fichaMedica.*` lleva al paso de la ficha (`pasoDeCampo`, sin cambios).
4.8. **Borrador (029, cambio 3).** `CamposInscripcion.fichaMedica.contactoEsApoderado` (inicial `false`) se guarda;
     `version` pasa a 2 y un borrador de la versión 1 se descarta, como cualquier otra versión.
4.9. **Pruebas protegidas nuevas** (integración): mayor sin tipo de sangre → 201 con `tipo_sangre` `NULL`; `NO_SABE` se
     guarda como tal; `tipoSangre: null` → 400; menor sin contacto → 400 sin filas, reservas ni auditoría; menor con el
     contacto igual al apoderado → 201; cliente que vuelve sin tipo de sangre → `NULL`; la ficha del entrenador y la del
     personal con `tipoSangre: null`; el mismo 400 desde recepción. De componentes (no protegidas): orden de los pasos,
     casilla, «Saltar», borrador v2. _(crítico)_

### Cambio 5 · Orden de la confirmación y del seguimiento (B)

5.1. **Confirmación** (`ConfirmacionInscripcion.tsx`), de arriba abajo: título; estado de la foto (subiendo, cargada o
     falló); el enlace de recepción (`EnlaceDeRecepcion`, solo personal); con la solicitud en espera de pago: WhatsApp (5.3),
     Yape (QR del cambio 6, número y titular), cuenta bancaria; luego monto («Monto a pagar» y «Tu inscripción es para»);
     reserva (vencimiento y «Paga … en recepción o por Yape o transferencia…»); el aviso «Guarda tu código y tu enlace»
     seguido de «Tu código»; «Tu enlace» con «Ver el seguimiento». Los nombres accesibles de las regiones no cambian.
5.2. **Seguimiento** (`PaginaSeguimiento.tsx`, `VistaSeguimiento.tsx`): título; el estado (insignia, «Hola, {nombre}» y
     la explicación, con el motivo del rechazo) siempre arriba; en `PENDIENTE_PAGO` y `PAGO_RECHAZADO`: WhatsApp, Yape,
     cuenta bancaria; luego monto (y el pago confirmado o el comprobante en revisión, según el estado); «Reserva hasta»;
     código; plan, días y horas, mes y clases; en espera de pago, el formulario del comprobante (región «Pagar con Yape o
     transferencia», ahora solo el formulario: los datos de pago salen de `SeccionComprobante` a la página); la foto
     (`SeccionFoto`, estados de hoy); avisos y «Actualizar». El seguimiento no repite el enlace (es la página abierta). En
     los demás estados no hay ningún bloque de pago ni de WhatsApp.
5.3. **Un solo WhatsApp, arriba.** Bloque «¿Dudas o ya pagaste? Escríbenos por WhatsApp» con «Envía la foto del
     comprobante o tu consulta al {celular}.» y el enlace `wa.me/51…` de hoy (`noopener noreferrer`), con el botón «Escribir
     por WhatsApp al {celular}» y el mensaje «Hola, les escribo por la solicitud {código} de {nombre}, por {monto}.»: los
     datos de D-34 P6, sin DNI, enlace, token ni datos de salud (P13). Número: `whatsappComprobantes`; si no hay
     el teléfono de la academia solo si, sin espacios, guiones ni paréntesis y sin un `+51` o `51`
     delante, queda en 9 dígitos que empiezan con 9; si no, sin botón y, con teléfono, «¿Dudas o ya pagaste? Llama a la
     academia al {teléfono}.». Una función pura `celularParaWhatsApp` con pruebas unitarias (fijo, `+51 987…`, `(01)…`).

### Cambio 6 · QR de Yape (C)

Ruta crítica: pagos (un QR cambiado desvía el dinero), aislamiento entre academias y una entrada pública con el token.

6.1. **Tabla `qrs_yape_academia`.** La forma y las invariantes de `logos_academia` (criterios 1 y 2 de 022): una fila por
     academia, RLS forzada, `aquagestion_app` con `SELECT`, `INSERT` y `UPDATE` (sin `DELETE`; `PRIVILEGIOS_APP` y
     `rol-app.mjs` igual), `clave` exactamente `academias/{academia_id}/qr-yape/qr-yape-{version}.png`, `ancho` y `alto` de
     1 a `QR_YAPE_LADO_GUARDADO` (1600, en `packages/contratos/src/qr-yape.ts`), `bytes > 0` y `sha256` (64 hexadecimales),
     todas nulas o ninguna. _(crítico)_
6.2. **`PUT /api/configuracion/qr-yape`.** Como los criterios 4 a 11 de 022 (solo `CONFIGURAR_ACADEMIA`; orden de las
     comprobaciones; JPEG o PNG de hasta 5 MB; validación; guardar primero y borrar después; cambios a la vez), con otra
     recodificación (`recodificarQrYape`): PNG sin pérdida, lado mayor de hasta 1600 px sin agrandar, aplanado sobre blanco,
     sin canal alfa, sRGB de 8 bits, con la
     orientación aplicada y sin metadatos, solo el primer cuadro y sin bytes después del final. Audita `QR_YAPE_ACTUALIZADO`
     (entidad `qr_yape_academia`, id de la academia, actor e IP, `datosAntes: { tieneQr, ancho, alto, sha256 }` y
     `datosDespues` igual con `tieneQr: true`, el SHA-256 del PNG guardado). Responde 200 `{ qrYape: { ancho, alto,
     actualizadoEn } }`, `no-store`. _(crítico)_
6.3. **Legible.** Prueba protegida: un QR generado con `qrcode` (ya en el backend), subido en PNG y en JPEG de calidad 90,
     a 600 px y a 3000 px, sale con lado mayor `min(original, 1600)`, y el centro de cada módulo, muestreado con `sharp`,
     tiene el color de la matriz de `QRCode.create` (oscuro por debajo de 128, claro por encima). Un PNG con transparencia
     sale con el fondo blanco. _(crítico)_
6.4. **Quitar y consultar.** `DELETE /api/configuracion/qr-yape` idempotente, como el criterio 12 de 022, auditando
     `QR_YAPE_QUITADO`; `GET /api/configuracion/qr-yape` → `{ qrYape: { ancho, alto, actualizadoEn } | null }`. Mismos
     permisos que 6.2. _(crítico)_
6.5. **Imagen para el personal.** `GET /api/qr-yape` con `REGISTRAR_INSCRIPCION_Y_COBRO` (administrador y secretaria;
     entrenador y alumno 403, sin sesión 401): los bytes del PNG de la academia de la sesión, o 404 `NO_ENCONTRADO`.
     `Content-Type: image/png`, `no-store`, `nosniff`, `Cross-Origin-Resource-Policy: same-origin`,
     `Content-Disposition: inline; filename="qr-yape.png"`. Ni la consulta ni las cabeceras cambian la academia. _(crítico)_
6.6. **Imagen pública, solo con el token (DT-6).** `GET /api/a/{nombreCorto}/solicitudes/qr-yape` con el token en
     `X-Token-Solicitud` (nunca en la dirección: una consulta `?token=` se ignora). Responde el PNG solo si el token es de
     una solicitud de esa academia que puede pagarse en ese instante, con la misma regla de `datosDePago` (criterio 53 de
     007, criterio 26 de 023b: `PENDIENTE_PAGO` o `PAGO_RECHAZADO`, con los mismos bordes de vencimiento y de fin de mes), y
     la academia tiene QR. Si no, 404 `NO_ENCONTRADO` con el mismo cuerpo (token inexistente, de otra academia, vencido,
     confirmado, en verificación, sin QR o archivo ilegible). Academia suspendida, 403. Cabeceras de 6.5. Regla nueva
     `qr-yape` en `LIMITES_PUBLICOS` (30 por minuto por conexión, contada antes de resolver la academia). No escribe ni
     audita, y el token no queda en el registro técnico (como la subida del comprobante). _(crítico)_
6.7. **Aviso en la consulta.** En la respuesta del seguimiento (por token y por código con DNI), `academia.datosDePago`
     suma `qrYape: true` solo cuando ya trae datos de pago por la regla de 6.6 y la academia tiene QR; si no, la clave no
     está (ni `false` ni `null`). Con QR y sin otro dato de pago: `datosDePago: { qrYape: true }`. Va en un esquema propio,
     `datosDePagoPublicosSchema` (`datosDePagoSchema` más esa clave): la configuración no cambia. _(crítico)_
6.8. **Configuración.** Sección «QR de Yape» en Configuración, junto a los datos de pago y fuera del formulario de «Guardar
     cambios» (como el logo): vista previa local, guardar, cambiar y quitar con confirmación; la vista actual con
     `GET /api/qr-yape`. Ayuda: «Sube el QR que te da Yape para la cuenta de la academia. Es el que verán quienes paguen.»
6.9. **Confirmación y seguimiento.** Con `qrYape`, la web pide la imagen de 6.6 con el token en la cabecera, la muestra con
     una URL de objeto (`alt` «Código QR de Yape de {academia}»), ofrece «Guardar imagen del QR» (para pagar desde la galería
     del mismo celular) y, si hay titular, «Al escanear, Yape te muestra a quién le pagas: comprueba que sea {titular}.».
     Sin QR o si la imagen falla: solo el número, sin error. La URL se revoca al salir; nada va al almacenamiento.
6.10. **Recepción.** En `DialogoRegistrarComprobante`, `DialogoRenovar` y `DialogoCobrarClase`, con Yape elegido, la web
     pide `GET /api/qr-yape` una vez; con 200, «Mostrar QR de Yape» abre la imagen grande para girar la pantalla; con 404
     no se muestra nada.

### Cambio 7 · Eliminar un plan sin matrículas (C)

Ruta crítica: aislamiento entre academias (un `DELETE` nuevo para el rol de la app) y la carrera con la inscripción.

7.1. **Ruta.** `DELETE /api/planes/{id}` con `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo `ADMIN`; los demás roles 403
     `SIN_PERMISO`, sin sesión o solo Superadmin 401, clave pendiente 403). Sin cuerpo. Un id que no es UUID, inexistente o
     de otra academia, 404 `NO_ENCONTRADO` con el cuerpo de `PATCH`. _(crítico)_
7.2. **Regla.** En una transacción: actor vigente → el plan con `FOR UPDATE` → si alguna matrícula de cualquier estado
     (también reservas vencidas, canceladas y finalizadas) lo usa, 409 `PLAN_CON_MATRICULAS` («Este plan tiene o tuvo
     alumnos: no se puede eliminar. Desactívalo para que no se ofrezca más.») → si algún código de descuento lo tiene en
     `plan_ids`, 409 `PLAN_EN_CODIGO_DE_DESCUENTO` («Quita este plan del código de descuento antes de eliminarlo.») →
     `DELETE` y auditoría `PLAN_ELIMINADO` (entidad `plan`, `datosAntes` con los datos del plan, `datosDespues: null`).
     Responde 204, `no-store`. Activo o desactivado, da igual. Repetirlo responde 404 sin auditar de nuevo. Un rechazo no
     escribe ni audita. _(crítico)_ (D-43, 18)
7.3. **Base.** Migración `<marca>_eliminar_planes`: `GRANT DELETE ON planes TO aquagestion_app` y una política `FOR
     DELETE USING (academia_id = app_academia_actual())` con la forma exacta de las demás políticas (criterio 132 de 001). La llave de
     `matriculas` hacia `planes` sigue `RESTRICT` (última garantía). `PRIVILEGIOS_APP` y `rol-app.mjs` suman
     `planes|*|DELETE`. Con la academia A, un `DELETE` directo de un plan de B borra 0 filas. _(crítico)_ (D-23)
7.4. **A la vez.** Pruebas deterministas: eliminar y, a la vez, una inscripción pública, una desde recepción o una
     renovación con ese plan: o gana la inscripción (201) y la eliminación responde 409 `PLAN_CON_MATRICULAS`, o gana la
     eliminación (204) y la inscripción responde 409 `PLAN_NO_DISPONIBLE` (el 23503 de la llave de `matriculas` hacia
     `planes` se traduce después del `ROLLBACK`, nunca un 500). Nunca queda una matrícula sin plan. Dos eliminaciones: 204 y
     404, una auditoría. Eliminar y editar (`PATCH`) se serializan. _(crítico)_
7.5. **Web.** En `PaginaPlanes.tsx`, «Eliminar» en cada plan abre «¿Eliminar el plan {nombre}? Solo se elimina un plan que
     nunca tuvo alumnos. No se puede deshacer.»; 204 lo quita de la lista; con `PLAN_CON_MATRICULAS` muestra el mensaje y,
     si está activo, «Desactivar» (el `PATCH` de hoy); con `PLAN_EN_CODIGO_DE_DESCUENTO`, el mensaje (DT-7).

### Cambio 8 · Descargar mis fotos (B)

8.1. **Una foto.** En `VisorDeFoto.tsx`, solo con `origen="propio"` (la galería del personal no cambia), «Descargar» pide
     el archivo con la ruta de hoy y lo guarda como `foto-AAAA-MM-DD-HHMM.jpg`, con `subidaEn` en hora de Lima.
8.2. **Todas.** En `MisFotos.tsx`, con al menos una foto, «Descargar todas ({n})»: arma en el navegador, con `fflate`
     (dependencia nueva de `frontend/`) y sin compresión (los JPEG ya lo están), `mis-fotos.zip` con
     `AAAA-MM/foto-AAAA-MM-DD-HHMM.jpg` (con `-2`, `-3` si se repite). Pide solo los ids de la lista ya cargada, de tres en
     tres; muestra «Preparando {i} de {n}…», desactiva el botón y permite «Cancelar». Los nombres no llevan nombres,
     DNI, autor ni ids. Sin fotos, no hay botón.
8.3. **Fallas.** Una foto que responde 404 (se borró después de la lista) se salta y al final se dice «No se pudo incluir
     {k} foto(s): puede que las hayan borrado.»; si fallan todas, no hay ZIP. Un 401 corta y sigue la regla de sesión
     perdida (`useAlPerderSesion`). Otro error corta con «No se pudo preparar la descarga. Inténtalo de nuevo o descarga las
     fotos una por una.». Nada va a `localStorage` ni `sessionStorage`; la URL de objeto se revoca.
8.4. **Sin cambios en el servidor.** Ni ruta, ni permiso, ni cabecera nueva. Pruebas de componentes: nombres, salto del
     404, solo los ids de la lista, sin botón sin fotos.

## Decisiones técnicas

- **DT-1.** Tipo de sangre: ausente (`NULL`, «No registrado») ≠ `NO_SABE` («No sé»). Se conservan los dos para no perder
  la diferencia entre no preguntar y no saber. Descartado: quitar `NO_SABE` (cambia el tipo enumerado y la semilla).
- **DT-2.** El contacto del menor lo arma la web («Es el apoderado») y la API solo lo exige. Descartado: que la API lo copie
  del apoderado (guardaría un dato que nadie vio ni confirmó).
- **DT-3.** El nombre del contacto admite 121 caracteres (60 + espacio + 60). Descartado: recortar el nombre del apoderado.
- **DT-4.** «Saltar este paso» vacía la ficha (con confirmación si había algo). Descartado: saltar sin vaciar, que enviaría
  datos que la persona creyó descartados.
- **DT-5.** El botón y el mensaje de WhatsApp pasan a ser neutros, porque D-43 lo pide también para consultas (P13).
- **DT-6.** El QR público se sirve con el token, no por nombre corto como el logo: hoy los datos de pago solo salen con
  una solicitud en espera de pago y las protegidas de 023b exigen que `GET /api/a/{nombreCorto}` y el formulario no los
  muestren. Se pide con `fetch` y la cabecera, como el comprobante. Descartado: `GET /api/a/{nombreCorto}/qr-yape`
  público y en caché (más simple, pero publica la cuenta de Yape a cualquiera que conozca el nombre corto).
- **DT-7.** Eliminar sin conocer antes las matrículas: el 409 lo dice y ofrece «Desactivar». Descartado: sumar
  `tieneMatriculas` a la lista de planes (cambia un contrato estricto). Borrado físico: la llave `RESTRICT` garantiza en
  la base que no quede una matrícula sin plan. Descartado: borrado lógico (filtro en cada lista y reporte, y un bloqueo
  nuevo en la inscripción y la renovación). Los códigos de descuento se quitan en la 039; hasta entonces, 409.
- **DT-8.** ZIP en el navegador. Descartado: ZIP en el servidor (transmitido y con límite de concurrencia), que suma una
  ruta de ruta crítica, una dependencia del backend en la lista protegida de 001 y una conexión larga. Con 20 fotos por
  mes como máximo (`MULTIMEDIA_MAXIMO_POR_MES`) y JPEG de 1600 px, el tamaño cabe en memoria en un celular.
- **DT-9.** Recepción ve el QR en los diálogos donde elige Yape; el QR no va en el correo de la inscripción.

## Impacto en especificaciones anteriores

- **005:** criterio 1 (`tipo_sangre` con nulos) y 12 (obligatorios) por el cambio 4; orden de los pasos y pantalla de
  confirmación (cambios 4 y 5). **029:** el contacto deja de ser opcional para menores (4.1 de 029); borrador v2.
- **012:** `fichaMedicaVisibleSchema.tipoSangre` nulo. **004:** «no se borra, se desactiva» pasa a «se borra si nunca tuvo
  matrículas» (cambio 7). **007b y 023b:** los datos de pago salen de `SeccionComprobante` y suman `qrYape`. **022:** el
  patrón se reutiliza en otra tabla; nada de lo del logo cambia. **014a:** «Mis fotos» suma la descarga (sigue en solo
  lectura, D-14).

## Pruebas protegidas que cambian

Cada grupo en su commit «Pruebas protegidas (037a|037b): …», antes de la implementación, que el revisor comprueba:

- **037a · ficha médica opcional:**
  - `backend/test/integracion/inscripciones/envio-validacion.test.ts`: quitar `['fichaMedica.tipoSangre', …]` de los
    obligatorios del criterio 12 (línea ~211). El caso «tipo de sangre fuera de la lista» se queda.
  - `backend/test/integracion/inscripciones/tablas.test.ts`: `tipo_sangre` con `obligatoria: false` (línea ~167).
- **037a · eliminar planes:**
  - `backend/src/infraestructura/prisma/privilegios-app.test.ts`: la lista exacta suma `planes|*|DELETE`, y la prueba de
    las excepciones a «sin DELETE» (línea ~325) suma `planes|*|DELETE`.
  - `scripts/test/rol-app-ronda3.test.mjs`: la lista exacta.
  - `backend/test/integracion/aislamiento/rol-app.test.ts` (001): la excepción a «ninguna tabla tiene DELETE» suma `planes`
    (la encontró el test-writer; misma autorización).
  - `backend/test/integracion/planes-clases/privilegios.test.ts`: `planes` pasa a `DELETE: true` (el `describe.each`
    se separa: `clases` sigue en `false`) y se quita el intento `DELETE` de planes (línea ~97); `TRUNCATE`, el de clases y
    los demás se quedan.
  - `backend/test/integracion/planes-clases/tablas.test.ts`: `planes` con política de `DELETE` (línea ~296); `clases`,
    sin ella.
- **037b · QR de Yape (solo suma):** `privilegios-app.test.ts` y `rol-app-ronda3.test.mjs` suman `qrs_yape_academia`
  (`SELECT`, `INSERT`, `UPDATE`); `scripts/test/integracion/migraciones.test.mjs` suma la tabla.
- **037b · WhatsApp sin configurar:** `frontend/src/modulos/seguimiento/EnlaceWhatsApp.test.tsx`,
  caso «sin whatsappComprobantes no se muestra nada de WhatsApp» (línea ~167): su academia tiene el teléfono `987654321`,
  un celular. Pasa a dos casos: con teléfono fijo no hay WhatsApp; con celular, el enlace va a ese número.

- **037b · Texto del WhatsApp:** `EnlaceWhatsApp.test.tsx`, protegida de 023b, fija el botón y el mensaje de hoy:
  cambia solo el texto y se queda lo que comprueba que no lleva DNI, enlace, token ni datos de salud.
  `SeguimientoWhatsApp.test.tsx` y `ConfirmacionDatosDePago.test.tsx` no llevan la cabecera de protegidas y cambian igual.
- **037b · Encontradas por el test-writer (solo suman):** `backend/test/integracion/logo/publica-limite.test.ts` (022, la lista de
  reglas suma `qr-yape`) y `backend/test/utilidades/sembradores.ts` (001, el sembrador de la tabla nueva).

Revisadas y **sin cambios:** las de 005 que envían un contacto completo (también los menores: la utilidad lo trae),
`ficha-del-entrenador`, `ficha-del-personal`, `seguimiento`, `carnet-contenido`, `datos-sensibles`, las de 007b y 023b de
datos de pago (sin QR sembrado no aparece `qrYape`), las de 022 (logo), `descuentos.spec.ts` y `yape-recepcion.spec.ts`
(mayores; «Tipo de sangre» y «Datos personales» se buscan por subcadena), `enlace-whatsapp-referrer.test.ts` y las de 014.
No protegidas que se actualizan: `planes-api.test.ts` (línea ~439), `grado-y-contacto-029.test.ts`, las de componentes de
inscripción y seguimiento, `e2e/utilidades/sembrar-021d.ts` y `e2e/capturas/pantallas.ts` (orden del menor). Si el
test-writer encuentra otra protegida que falla, para y avisa.

**Protegidas nuevas, en rojo antes del código:** 037a, criterios 4.1 a 4.4, 4.9 y 7.1 a 7.4; 037b, 6.1 a 6.7.

## Riesgos aceptados

- Un plan con solo una reserva vencida no se puede eliminar: se desactiva.
- Un administrador puede cambiar el QR por el de otra cuenta: solo él puede, queda auditado con la huella SHA-256 y la
  secretaria ve el QR vigente en recepción; la imagen anterior no se guarda.
- El sistema no lee el QR que se sube: si no es un QR de Yape, se ve en la vista previa antes de guardar.
- «Descargar todas» con cientos de fotos puede agotar la memoria de un celular viejo: queda la descarga una por una.
- Un código de descuento creado a la vez que se elimina su plan puede quedar con un id sin plan hasta la 039.

## Preguntas abiertas

Ninguna. Bryan aprobó P1, P2 y P13 (en [`docs/decisiones.md`](../../docs/decisiones.md) (D-43)) el 22/12/2026.

## Tareas por rol

**037a**

1. ✅ **test-writer:** los commits de protegidas que cambian (ficha, planes); luego las nuevas de 4.1 a 4.4, 4.9 y 7.1 a 7.4.
2. ✅ **tester:** confirma que las nuevas fallan por la razón esperada.
3. ✅ **backend:** 4.1 a 4.4 (contrato, migración, servicio, lectura de la ficha) y 7.1 a 7.4 (contrato del error, migración,
   `PRIVILEGIOS_APP`, `rol-app.mjs`, servicio, controlador, traducción del 23503, OpenAPI).
4. ✅ **frontend:** 1.1, 2.1, 3.1, 4.4 (`DatosMedicos`), 4.5 a 4.8, 7.5 y 8.1 a 8.4 (`fflate` en `frontend/package.json`),
   con pruebas de componentes; e2e no protegidas del orden del menor.
5. ✅ **adversarial:** una tanda sobre 4 y 7 (`rondas.md`, máximo 3 rondas).
6. ✅ **revisor y tester:** revisión y suite completa una vez. **documentador:** `docs/arquitectura.md`, guía de Windows si
   hace falta y la nota del lote en `specs/backlog.md` (cuando esté libre).

**037b**

7. ✅ **test-writer:** protegidas que suman (QR) y las de WhatsApp; luego las nuevas de 6.1 a 6.7.
8. ✅ **tester:** confirma el rojo.
9. ✅ **backend:** 6.1 a 6.7 (contrato `qr-yape.ts`, migración, recodificación, servicios y controladores, límite público,
   `datosDePagoPublicosSchema`, OpenAPI).
10. ✅ **frontend:** 5.1 a 5.3, 6.8 a 6.10, con pruebas de componentes y `celularParaWhatsApp` con unitarias.
11. ✅ **adversarial:** una tanda sobre 6. **revisor y tester**, luego **documentador**, como en 037a.
