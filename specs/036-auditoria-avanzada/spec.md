# 036 · Auditoría avanzada

- **Historias y requerimientos:** RN-22, RNF-05, RNF-06, RNF-12; secciones 2.1 y 9 (`AUDITORIA`); D-14, D-23, D-29, D-31, **D-42 (punto 6, y el tope del punto 7)** y D-43 (puntos 13, 14 y 16, y P12). Los
  requerimientos no tienen una HU de auditoría: la fuente es D-42 punto 6.
- **Fuente:** [`docs/decisiones.md`](../../docs/decisiones.md). Se apoya en la [001](../001-academias-aislamiento/spec.md) (tabla `auditoria`), la [033](../033-reportes-dinero/spec.md) (base de exportación), la
  [042](../042-edicion-datos-alumno/spec.md) (valores de una edición) y la [044](../044-reporte-inscripciones-en-linea/spec.md) (descarga registrada). La 035a (`specs/035-asistencia-entrenadores/`, en desarrollo) suma tres operaciones.
- **Ruta crítica:** sí. Permisos, aislamiento entre academias, datos de salud y de menores, y que nadie altere el registro.
- **Estado:** aprobada por Bryan el 27/12/2026, con las propuestas de P-1 a P-3. Los criterios que dependen de una llevan su marca (P-n).

## Objetivo

El sistema ya anota quién hizo cada operación importante, cuándo y qué cambió, pero nadie puede leerlo sin entrar a la base de datos. El administrador tendrá una pantalla para buscar esas
operaciones, ver el antes y el después en palabras sencillas y llevárselas a Excel. **Solo consulta:** nadie borra ni edita el registro (D-42 punto 6).

## Entregas (D-31)

| Entrega | Qué trae | Criterios | Crítica |
| --- | --- | --- | --- |
| **036a · Consultar** | Registro inalterable, permiso, lista con filtros, detalle y pantalla «Auditoría» | 1 a 21 | Sí |
| **036b · Excel y datos anteriores** | Descarga a Excel y «Ver datos anteriores» de una edición de alumno (042) | 22 a 31 | Sí |

Cada una con su PR y hasta 3 rondas, en ese orden y después de la 035a. Entre las dos el sistema queda coherente: el detalle de una edición de alumno ya dice qué campos cambiaron, sin los valores.

## Clasificación de ruta crítica

- **Registro inalterable (1):** si se pudiera cambiar, no probaría nada.
- **Quién, de qué academia y de quién (3 a 5, 10):** la auditoría junta en un solo lugar dinero, alumnos y personal.
- **Qué sale y qué no (6, 11 a 16, 22, 23, 26):** el registro guarda DNI, motivos y referencias que no deben verse, y crecerá con cada historia.
- **Fechas (7)** y **descarga (24, 25, 27 y 28).**

Los demás llevan _(prueba obligatoria)_ o _(revisor)_.

## Definiciones

A y B son academias; AD, un administrador de A; S, una secretaria; E, un entrenador; X, un alumno. Se reutilizan de la 033: hoy, rango y tope de 5 000 filas. **Las fechas de los ejemplos son de marzo de 2027,
que empieza en lunes,** siempre en hora de Lima.

- **Registro:** una fila de `auditoria`. **Operación:** lo que se hizo (`accion`), con su nombre en palabras. **Tipo:** el grupo de la operación.
- **Catálogo:** la lista cerrada de operaciones de esta spec: nombre, tipo, qué datos se ven y si se ve el motivo. **Lo que no está en el catálogo no se ve.**
- **Quién:** la persona del personal o el alumno que hizo la operación; «Persona desde la web», sin cuenta; «AquaGestión», el Superadmin; o «Sistema».
- **Dato de salud:** tipo de sangre, enfermedades, alergias, medicamentos y seguro.

## Catálogo

Motivo: **Sí**, en el detalle y en el Excel; **Pantalla**, solo en el detalle; **No**, nunca (P-2); «—», esa operación no guarda motivo. «(antes y después)» quiere decir que se ven las dos versiones. Un alumno,
entrenador, plan, clase, caja o cierre se ve por su nombre o su fecha, nunca por su id.

| Operación (`accion`) | Nombre en pantalla | Qué se ve | Motivo |
| --- | --- | --- | --- |
| **Tipo «Caja»** | | | |
| `CAJA_ABIERTA` | Abrió la caja | Fecha, monto inicial | — |
| `CAJA_INGRESO_REGISTRADO` | Ingreso en la caja | Caja, número, concepto, método, monto, alumno | — |
| `CAJA_EGRESO_REGISTRADO` | Egreso de la caja | Caja, número, descripción, monto, comprobante | — |
| `CAJA_AJUSTE_REGISTRADO` | Ajuste de caja | Caja, número, si suma o resta, monto, caja que corrige | Sí |
| `CAJA_CERRADA` | Cerró la caja | N.º de cierre; esperado, declarado y diferencia de cada método; conteo; resultado; quién recibió; observación; si fue tardío | — |
| **Tipo «Pagos»** | | | |
| `PAGO_REGISTRADO` | Cobro en efectivo | Concepto, método, monto, ticket, meses, clases descontadas | — |
| `PAGO_COMPROBANTE_REGISTRADO` | Comprobante de pago recibido | Método, monto, número y fecha de la operación | — |
| `PAGO_APROBADO` | Aprobó un pago | Estado (antes y después), concepto, método, monto, ticket, meses, clases descontadas | — |
| `PAGO_RECHAZADO` | Rechazó un pago | Estado (antes y después), concepto, método, monto | Sí |
| `RENOVACION_REGISTRADA` | Renovó la mensualidad | Meses, plan, horario, clases, monto calculado, total, método, si conservó su horario | — |
| `MESES_PAGADOS_LIBERADOS` | Liberó meses pagados | Desde qué mes, meses | Pantalla |
| `PAGO_ENTRENADOR_REGISTRADO` | Pago a un entrenador | Entrenador, periodo, monto, fecha, concepto, si salió de caja | — |
| `PAGO_ENTRENADOR_ANULADO` | Anuló un pago a un entrenador | Estado (antes y después) | Sí |
| **Tipo «Ajustes de monto»** | | | |
| `MATRICULA_MONTO_AJUSTADO` | Ajustó el monto de un cobro | Monto ajustado y total (antes y después) | Sí |
| **Tipo «Horarios y clases del alumno»** | | | |
| `MATRICULA_HORARIO_CAMBIADO` | Cambió el horario de un alumno | Días, horas y nivel (antes y después) | Pantalla |
| `CLASES_EXTRA_ASIGNADAS` | Asignó clases extra | Fecha y hora de cada una | — |
| `CLASES_EXTRA_QUITADAS` | Quitó clases extra | Fecha y hora de cada una, estado (antes y después) | Pantalla |
| `CLASES_RECUPERABLES_HABILITADAS` | Pasó clases al mes siguiente | Mes de origen, no usadas, cantidad, fecha límite | Pantalla |
| `CLASES_RECUPERABLES_ANULADAS` | Anuló el pase de clases | Estado, cantidad y usadas (antes y después), mes de origen, fecha límite | Pantalla |
| `RECUPERACION_AGENDADA` | Agendó una recuperación | Clase, fecha | — |
| `RECUPERACION_AGENDADA_CANCELADA` | Canceló una recuperación | Clase, fecha, estado (antes y después), cierre que la canceló | Pantalla |
| **Tipo «Asistencia»** | | | |
| `ASISTENCIA_POSTERIOR_REGISTRADA` | Registró una asistencia después de la clase | Clase, fecha, llegada, puntual o tarde, si cubrió una falta, si fue recuperación o extra | Pantalla |
| `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA` | Autorizó asistir en otro horario | Clase, fecha, llegada, puntual o tarde, cómo se identificó, si es de otro nivel, faltas cubiertas | Pantalla |
| `PERMISO_SIN_PAGO_ACTIVADO` | Permitió asistir sin pagar | Tope de clases (antes y después), mes | — |
| `PERMISO_SIN_PAGO_RETIRADO` | Quitó el permiso de asistir sin pagar | Mes, tope, usadas | — |
| `ASISTENCIAS_SIN_PAGO_AVISADAS` | Avisó a la familia de clases sin pagar | Cuántas | — |
| `ASISTENCIA_ENTRENADOR_REGISTRADA` (035a) | Registró la llegada de un entrenador | Clase, fecha, hora, si es titular o reemplazo, llegada, puntual o tarde | No |
| `ASISTENCIA_ENTRENADOR_ANULADA` (035a) | Anuló la llegada de un entrenador | Clase, fecha, si era titular o reemplazo | No |
| **Tipo «Inscripciones»** | | | |
| `SOLICITUD_INSCRIPCION_CREADA` | Solicitud de inscripción | Plan, horario, meses, clases, monto calculado, hasta cuándo se reserva | — |
| `SOLICITUD_INSCRIPCION_CANCELADA` | Canceló una solicitud | Estado (antes y después) | Pantalla |
| **Tipo «Datos del alumno»** | | | |
| `ALUMNO_DATOS_EDITADOS` | Editó los datos de un alumno | Qué campos cambiaron, sin valores; si se cerraron sus sesiones; si pasó a ser menor; consentimientos registrados | — |
| `ALUMNO_FOTO_ACTUALIZADA` | Cambió la foto de un alumno | Si ya tenía foto, desde dónde | — |
| `CONSENTIMIENTO_IMAGEN_REGISTRADO` | Registró el permiso de uso de imagen | Aceptado (antes y después), quién lo dio, fotos eliminadas | — |
| `NIVEL_CAMBIADO` | Cambió el nivel de un alumno | Nivel (antes y después), si fue por recomendación del entrenador | Pantalla |
| `CUENTA_REACTIVADA` | Reactivó la cuenta de un alumno | Desde cuándo estuvo bloqueada, pagado hasta, si fue por el permiso sin pago | — |
| `CARNET_QR_REGENERADO` | Cambió el QR de un alumno | Fecha del QR (antes y después) | Pantalla |
| **Tipo «Aprobaciones»** | | | |
| `CAMBIO_NIVEL_RECHAZADO` | Rechazó un cambio de nivel | Estado (antes y después) | No |
| `EVALUACION_CONFIRMADA` | Confirmó una evaluación | Estado (antes y después), entrenador | — |
| `EVALUACION_RECHAZADA` | Rechazó una evaluación | Igual | No |
| `COMENTARIO_CONFIRMADO` | Confirmó un comentario | Igual | — |
| `COMENTARIO_RECHAZADO` | Rechazó un comentario | Igual | No |
| `COMENTARIO_ANULADO` | Anuló un comentario | Igual | No |
| `MULTIMEDIA_APROBADA` | Aprobó una foto | Igual | — |
| `MULTIMEDIA_RECHAZADA` | Rechazó una foto | Igual | No |
| `MULTIMEDIA_ELIMINADA` | Borró una foto | Estado (antes y después), mes | — |
| **Tipo «Clases particulares»** | | | |
| `CLASE_PARTICULAR_CREADA` | Creó una clase particular | Alumno, entrenador, fecha, hora, duración, precio, estado | — |
| `CLASE_PARTICULAR_ACTUALIZADA` | Editó una clase particular | Lo que cambió de lo anterior (antes y después) | — |
| `CLASE_PARTICULAR_AUTORIZADA` | Autorizó una clase particular | Estado (antes y después) | — |
| `CLASE_PARTICULAR_REPROGRAMADA` | Reprogramó una clase particular | Entrenador, fecha, hora y duración (antes y después) | Pantalla |
| `CLASE_PARTICULAR_CANCELADA` | Canceló una clase particular | Estado (antes y después) | Pantalla |
| `ASISTENCIA_PARTICULAR_REGISTRADA` | Registró la asistencia a una clase particular | Fecha, llegada, puntual o tarde, si se registró después | Pantalla |
| **Tipo «Planes, clases y cierres»** | | | |
| `PLAN_CREADO`, `PLAN_ACTUALIZADO`, `PLAN_ELIMINADO` | Creó, editó o eliminó un plan | Nombre, veces por semana, clases, duración, precio, días, horas, niveles, vigencia, activo (antes y después; solo lo que cambió) | — |
| `CLASE_CREADA`, `CLASE_ACTUALIZADA` | Creó o editó una clase | Nivel, día, horas, entrenador, activa, vigencia (antes y después; solo lo que cambió) | — |
| `CIERRE_REGISTRADO` | Registró un cierre | Fecha, horas o todo el día, causa, detalle | — |
| `CIERRE_ANULADO` | Anuló un cierre | Estado (antes y después) | Sí |
| `RECUPERACION_ASIGNADA` | Puso fecha a la recuperación de un cierre | Clase, fecha, hora | — |
| `RECUPERACION_CAMBIADA` | Cambió la recuperación de un cierre | Clase, fecha y hora (antes y después) | Sí |
| **Tipo «Configuración»** | | | |
| `CONFIGURACION_ACTUALIZADA` | Cambió la configuración | Cada opción que cambió, con el nombre que tiene en «Configuración» (antes y después) | — |
| `CUPOS_POR_HORA_ACTUALIZADOS` | Cambió los cupos por hora | Cupo de cada hora (antes y después) e inscritos, si quedó por debajo | — |
| `LOGO_ACADEMIA_ACTUALIZADO`, `LOGO_ACADEMIA_QUITADO` | Cambió o quitó el logo | Si había logo (antes y después) | — |
| `QR_YAPE_ACTUALIZADO`, `QR_YAPE_QUITADO` | Cambió o quitó el QR de Yape | Si había QR (antes y después) | — |
| **Tipo «Usuarios y contraseñas»** | | | |
| `USUARIO_CREADO` | Creó una cuenta | Rol, estado | — |
| `USUARIO_DESACTIVADO`, `USUARIO_REACTIVADO` | Desactivó o reactivó una cuenta | Estado (antes y después) | — |
| `USUARIO_CLAVE_RESTABLECIDA` | Restableció una contraseña | Solo de quién | — |
| `USUARIO_CLAVE_CAMBIADA` | Cambió su contraseña | Nada más | — |
| `QR_ENTRENADOR_REGENERADO` (035a) | Cambió el QR de un entrenador | Fecha del QR nuevo | Pantalla |
| **Tipo «Consultas y descargas»** | | | |
| `FICHA_CONSULTADA` | Un entrenador vio la ficha de un alumno que no es de sus clases | Solo de quién | — |
| `REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO` | Descargó «Inscripciones en línea» | Fechas, cantidad | — |
| `AUDITORIA_DESCARGADA` (nueva, 036b) | Descargó la auditoría | Fechas, filtros, cantidad | — |
| `DATOS_ANTERIORES_CONSULTADOS` (nueva, 036b) | Vio los datos anteriores de un alumno | De quién, de qué fecha es la edición | — |

Una operación del código o un dato que falte aquí se corrige en esta tabla antes de implementarlo.

## Criterios de aceptación

### 036a · El registro

1. **[a] Nadie lo cambia ni lo borra.** Un `UPDATE` o un `DELETE` de una fila de `auditoria`, `auditoria_plataforma` o `cambios_datos_alumno` falla: como app, con 42501, igual que hoy; como dueño de las tablas, con 23514, por un
   disparador nuevo. Insertar sigue igual. La API no tiene ninguna ruta que escriba, edite ni borre registros: `POST`, `PUT`, `PATCH` y `DELETE` en `/api/auditoria` y lo que cuelga de ella son 404. _(crítico)_ (D-42 punto 6, RN-22)
2. **[a] Índices.** La migración crea los de «Cambios al modelo de datos» sin tocar ninguna fila ni perder los que ya existen. _(prueba obligatoria)_

### 036a · Quién

3. **[a] Solo el administrador.** Todas las rutas piden el permiso nuevo `VER_AUDITORIA`, solo de `ADMIN` con alcance `TODO`. `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o con la del **Superadmin, 401**; academia
   suspendida o cambio de contraseña pendiente, los 403 de siempre. Orden: sesión → academia → cambio de clave → permiso → parámetros → registro. Un rechazo no lee registros ni escribe. `Cache-Control: no-store` siempre, también en
   los errores; `HEAD`, 404. La matriz pasa de 29 a 30 filas y ninguna otra celda cambia. _(crítico)_ (D-42 punto 6, D-29, 2.1)
4. **[a] Dos academias.** Con registros en A y en B, del mismo DNI y en el mismo instante, AD recibe solo los de A en la lista, el detalle y las opciones. Un registro, alumno o persona de B en la dirección o en un filtro responde lo mismo
   que uno inventado: 404 en la dirección y 200 con la lista vacía en un filtro. `?academiaId=`, un parámetro que no existe o uno repetido, 400. Cada tabla de la lectura filtra por academia además de la RLS: con una transacción de A cuyo `academiaId` se cambió a B no sale nada de B.
   _(crítico)_ (D-23)
5. **[a] Lo que hizo AquaGestión, la web y el sistema.** Si el Superadmin creó a un administrador de A o restableció su contraseña, AD lo ve con quién «AquaGestión», sin nombre, correo ni IP. Una solicitud enviada desde la web dice
   «Persona desde la web». Un registro sin persona dice «Sistema». Nada de `auditoria_plataforma` sale por estas rutas. _(crítico)_ (D-29; DR-11 de 002)

### 036a · La lista

6. **[a] Qué trae cada fila.** `GET /api/auditoria` da por cada registro: su id, la fecha y hora, quién (nombre, rol y si está inactivo), el tipo, el nombre de la operación, sobre qué fue y el alumno, si hay uno. Ejemplo: «08/03/2027 17:20 ·
   Rosa Alvarez, Secretaria · Pagos · Aprobó un pago · Pago de marzo de 2027 · Camila Huaman». **La lista nunca lleva valores, motivos, IP, DNI ni códigos** (`PAGO_APROBADO`, `movimiento_caja`, un id que no sea el del registro o el del
   alumno). Los esquemas son estrictos. _(crítico)_ (RNF-05)
7. **[a] Fechas de Lima.** `desde` y `hasta` siguen el criterio 10 de la 033: sin ellas, del día 1 a hoy; como mucho 12 meses; nada futuro; mal escritas, 400. Con «ahora» el 01/04/2027 a las 10:00:

   | Registro (Lima) | En UTC | `hasta=2027-03-31` | `desde=2027-04-01` |
   | --- | --- | --- | --- |
   | 31/03/2027 23:59:59.999 | 01/04 04:59:59.999 | Sale | No |
   | 01/04/2027 00:00:00.000 | 01/04 05:00:00.000 | No | Sale |

   Del `2026-04-02` al `2027-04-01` vale; del `2026-04-01` al `2027-04-01`, 400 en `desde`. Igual con el proceso en `TZ=UTC` y en `TZ=Asia/Tokyo`. _(crítico)_ (RNF-12, D-42 punto 7)
8. **[a] Orden y páginas.** Del más nuevo al más antiguo y, en el mismo instante, el último que se registró primero. De 50 en 50: la respuesta dice si `hayMas`, y `despuesDe=<id del último>` trae los siguientes. Con 120 registros, tres pedidos
   dan 50, 50 y 20, sin repetir ni saltar ninguno, aunque entre uno y otro se registren operaciones nuevas y aunque 60 tengan la misma fecha y hora. Un `despuesDe` que no es de A o no existe, 400. Sin registros, 200 con la lista vacía.
   _(prueba obligatoria)_
9. **[a] Filtros por tipo y por quién.** Se combinan entre sí y con las fechas:
   - `tipo`: uno de los trece del catálogo u «Otras» (15);
   - `quien`: una persona del personal, activa o no; o `WEB`, `AQUAGESTION` o `SISTEMA`.

   Cada operación del catálogo sale en su tipo y en ningún otro, y la suma de los tipos es la lista sin filtro. Un tipo que no existe, 400. _(prueba obligatoria)_ (D-42 punto 6)
10. **[a] Filtro por alumno.** `alumnoId` trae todo lo registrado sobre X y solo sobre X: sus datos, foto, QR, nivel y cuenta de ingreso; sus solicitudes, cobros, pagos e ingresos de caja; su horario, extras y recuperaciones; sus
    asistencias; sus clases particulares; sus evaluaciones, comentarios, fotos y consentimientos. Se prueba con un registro de cada clase para X y otro igual para otro alumno de A. Sirve también con X inactivo. Los cambios de una clase,
    un plan o un cierre no salen, aunque le afecten. _(crítico)_ (RNF-05)

### 036a · El detalle

11. **[a] Antes y después en palabras.** `GET /api/auditoria/{id}` da lo de la fila y los datos del catálogo, cada uno con su nombre, antes y después. Ejemplo: Rosa ajusta un cobro el 08/03/2027 a las 10:15:

    | Dato | Antes | Después |
    | --- | --- | --- |
    | Monto ajustado | Sin ajuste | S/ 100.00 |
    | Total | S/ 120.00 | S/ 100.00 |

    y debajo, «Motivo: Descuento por hermanos». Los montos van con `S/` y dos decimales, exactos, sin pasar por coma flotante; las fechas, `08/03/2027`; los meses, «Marzo de 2027»; los días y horas, «Lunes 18:00»; sí y no; y los estados,
    métodos, niveles y roles, con la palabra que ya usa el sistema. Un dato vacío dice «Sin dato». Si la operación no guarda un «antes», esa columna no aparece. Hay una muestra de **cada** operación del catálogo, con su texto
    exacto. _(crítico)_ (D-42 punto 6)
12. **[a] Lo que nunca sale.** Aunque esté guardado, ni la lista ni el detalle llevan: contraseñas ni nada sobre ellas salvo que se cambiaron; DNI (**la contraseña inicial es el DNI**, RN-02), también el que guarda `USUARIO_CREADO`; el QR o su
    contenido; el código o el enlace de una solicitud; claves, huellas o medidas de archivos; datos de salud; el texto de una evaluación o un comentario; ni ids internos. `ALUMNO_DATOS_EDITADOS` dice «Alergias», no qué
    alergia. Se prueba poniendo un texto único en cada uno de esos lugares, y ninguno aparece. _(crítico)_ (RNF-05, Ley 29733)
13. **[a] Motivos (P-2).** Según la columna «Motivo» del catálogo: con «Sí» o «Pantalla», el detalle lo trae; con «No», dice «Se guardó un motivo, pero aquí no se muestra». Una copia del motivo dentro de los datos tampoco sale. _(crítico)_
    (RNF-05)
14. **[a] Dato desconocido.** Si un registro guarda un dato que el catálogo no conoce (hoy, o porque una historia futura lo agregó), no sale ni su nombre ni su valor: el detalle dice «Hay otros datos guardados que no se muestran». El
    registro técnico anota la operación y el nombre del dato, sin el valor. Lo que el catálogo conoce y oculta a propósito (ids, DNI, código de la solicitud, medidas) no da ese aviso. _(crítico)_ (RNF-05)
15. **[a] Operación desconocida.** Un registro con una operación que no está en el catálogo sale en la lista con el tipo «Otras» y el nombre «Operación sin descripción», con su fecha y quién la hizo; el detalle no trae ningún dato ni el
    motivo. Nunca se esconde ni da error. Además, **una prueba lee el código y falla si alguna operación que se registra no está en el catálogo**, para que cada historia futura la agregue. _(crítico)_ (RNF-06)
16. **[a] Nombres de hoy y cosas que ya no están.** Las personas, planes, clases y cierres se muestran como se llaman hoy: si a un alumno le corrigieron el nombre, el anterior no aparece. Una persona desactivada o un alumno inactivo
    salen con su nombre y «(inactivo)». Un plan eliminado sale con el nombre que guardó el registro y «(eliminado)». Una foto borrada dice «Foto (borrada)». Si lo referido no existe, «Ya no existe». Un registro mal formado (datos que no son
    un objeto, sin id, un monto que no es un número) muestra «No se puede mostrar» en ese dato, y la lista y el detalle siguen respondiendo 200. _(crítico)_ (deuda 034b-b)
17. **[a] Consultar no deja rastro ni cambia nada.** La lista, el detalle y las opciones no escriben, no bloquean filas y no se registran en la auditoría. Leen en una sola transacción. _(prueba obligatoria)_ (033 P5)

### 036a · Pantalla y cierre

18. **[a] Opciones.** `GET /api/auditoria/opciones` da los tipos, con su nombre, y las personas del personal de A, también las inactivas, con nombre y rol, sin DNI. El alumno se busca con el buscador que ya usan los reportes.
    _(prueba obligatoria)_
19. **[a] Pantalla «Auditoría».** Solo AD la ve en el menú, después de «Usuarios» (`/panel/auditoria`). a) Filtros: fechas, tipo, quién y alumno; «Ver operaciones» y «Limpiar». b) La lista, con «Ver más», y «No hay operaciones con esos
    filtros». c) Al tocar una fila se abre el detalle, con «Antes» y «Después» en columnas; en 360 px, uno debajo del otro. d) Si hay alumno, un enlace a su ficha. e) Ningún código a la vista ni botón para editar o borrar. f) Los
    filtros se conservan al volver del detalle. g) Con 401 o 403 no queda ningún dato a la vista. h) S que escribe la dirección ve «sin permiso» y no se pide nada a la API. _(prueba obligatoria)_
20. **[a] Rápido con años de registros.** Dos academias con 500 000 registros cada una, repartidos en cinco años. La lista de 12 meses responde en menos de 500 ms, en la primera página y en una lejana, sin filtros, con cada filtro solo y con
    todos a la vez, también si no encuentra nada. **Se cumple igual con la base sin estadísticas** (tabla recién cargada, sin `ANALYZE` ni autovacuum). El plan de cada consulta usa un índice y nunca recorre la tabla entera: esto se
    comprueba con una prueba más pequeña. Registrar una operación no tarda más de 5 ms adicionales. _(prueba obligatoria para el plan; revisor para los tiempos, que se anotan en `plan.md`)_
21. **[a] E2E, semilla y documentación.** S cambia el horario de un alumno; AD entra a «Auditoría», filtra por ese alumno y ve quién, cuándo, el horario de antes y el de después. No depende del día ni de la hora. _(prueba obligatoria)_ La semilla
    no cambia: la auditoría registra solo lo que se hace por la API. `docs/arquitectura.md` (el catálogo y cómo se agrega una operación), la guía de uso y la de Windows. _(revisor)_

### 036b · Datos anteriores de un alumno

22. **[b] La base solo entrega lo permitido (P-1).** La app gana `SELECT` de dos columnas nuevas de `cambios_datos_alumno`, calculadas por la base, con los valores anteriores y nuevos **sin los datos de salud**. Leer las columnas completas sigue fallando con
    42501, igual que `SELECT *`. Un campo que la base no conoce impide guardar la edición (23514), para que una historia futura decida si es de salud. Las ediciones ya guardadas también quedan con sus columnas. _(crítico)_
    (Ley 29733, 042 criterio 2)
23. **[b] Ver datos anteriores (P-1).** En el detalle de `ALUMNO_DATOS_EDITADOS`, `GET /api/auditoria/{id}/datos-anteriores` da el valor anterior y el nuevo de los campos personales, del contacto de emergencia y del apoderado que cambiaron,
    incluido el DNI. Ejemplo: «Celular del apoderado: antes 987 000 111; después 987 000 222». Si cambió un dato de salud, dice solo «Alergias: cambió. El valor no se muestra». Los valores salen **solo** por esta ruta: ni la lista,
    ni el detalle, ni el Excel, ni el registro técnico los llevan. Un registro de otra operación, de B o inventado, el mismo 404. _(crítico)_ (D-43 punto 14, D-42 punto 6)
24. **[b] Queda registrado quién los vio (P-3).** Cada consulta escribe `DATOS_ANTERIORES_CONSULTADOS` con quién, cuándo, la IP y de qué alumno y edición, sin valores; como mucho una por persona, edición y día de Lima, también con dos pedidos a la
    vez. Si no se puede escribir, 500 y no se entregan. Si AD deja de estar vigente mientras tanto, 401. _(crítico)_ (RNF-05)

### 036b · Excel

25. **[b] Quién y de dónde.** `GET /api/auditoria/xlsx`, con los mismos filtros y el mismo permiso que la lista. Los criterios 3 y 4 valen igual. Al llegar su turno se vuelve a comprobar la sesión, como en la 033 (criterio 38): si AD fue
    desactivado o la academia se suspendió, no hay archivo. No hay PDF: D-42 pide solo Excel. `despuesDe` aquí es 400. _(crítico)_
26. **[b] Qué lleva.** Una hoja, «Auditoría»: fecha y hora, quién, rol, tipo, operación, sobre qué, alumno, antes, después y motivo. «Antes» y «Después» juntan los datos del detalle: «Monto ajustado: S/ 100.00; Total: S/ 100.00». El motivo sale
    solo en las operaciones con «Sí»; en «Pantalla» dice «Ver en el sistema» y en «No», «No se muestra» (P-2). Los criterios 12 a 16 valen también dentro del `.xlsx` descomprimido, y tampoco lleva IP, datos anteriores ni la edición de datos con
    valores. _(crítico)_ (RNF-05)
27. **[b] Dice lo mismo que la pantalla.** Con los mismos filtros y sin operaciones nuevas entre medio, las filas del archivo son las de todas las páginas de la lista, en el mismo orden, y cada una dice lo mismo que su detalle. El encabezado lleva
    las fechas, los filtros en palabras, quién lo generó y «Contiene datos del personal y de los alumnos. No lo compartas.». Un texto que empieza con `=` es texto. Nombre: `{nombreCorto}-auditoria-{desde}-al-{hasta}.xlsx`. Sin registros, el
    archivo sale con «Sin datos en el periodo». _(crítico)_ (RNF-11)
28. **[b] Tope, cola y registro (P-3).** Con 5 000 registros, 200; con 5 001, 422 `REPORTE_DEMASIADO_GRANDE`, sin armar nada. Usa la cola de los reportes (429 si no hay lugar) y vive solo en memoria. Con el archivo armado y antes de enviarlo escribe
    **una** `AUDITORIA_DESCARGADA` con quién, cuándo, la IP, las fechas, los filtros y la cantidad; si no puede, 500 y sin archivo. Un 4xx o una descarga cortada no la escriben. Ese registro no sale en el archivo que lo generó, y sí en la
    lista siguiente. _(crítico)_ (RNF-06, 044 criterio 14)
29. **[b] Rendimiento del Excel.** 5 000 filas, sobre los datos del criterio 20 y sin estadísticas, en menos de 20 s y sin que otra petición espere más de 1 s. _(revisor)_
30. **[b] Pantalla.** «Descargar Excel» baja lo que se está viendo, con los filtros aplicados. Un 422 dice «Son más de 5 000 operaciones. Elige menos días o un tipo.». En el detalle de una edición, «Ver datos anteriores», con el aviso «Queda
    registrado que los viste.»; no se piden hasta pulsarlo y desaparecen al cerrar. _(prueba obligatoria)_
31. **[b] Documentación.** `docs/arquitectura.md` (quién puede leer los valores de la 042 y cuáles no), la guía de uso y la de Windows. _(revisor)_

## Casos límite

- **La misma acción deja dos o tres registros** (cobrar en efectivo: el pago, el ingreso de caja y la cuenta creada). Salen los tres, juntos: el registro muestra lo que se guardó.
- **Quien se inscribió y nunca pagó:** no está en la lista de alumnos, así que no se puede elegir en el filtro. Se encuentra por el tipo «Inscripciones» y las fechas.
- **Una clase particular que cambió de alumno antes de autorizarse:** sale en el filtro del alumno que tiene hoy.
- **El administrador consulta sus propias operaciones:** salen como las de cualquiera.
- **Un pago aprobado:** el registro no guarda el monto; se toma del pago, que ya no cambia.
- **Operaciones que ya no existen** (reabrir caja, códigos de descuento, apertura anticipada): solo están en bases de prueba antiguas y salen como «Operación sin descripción».
- **Una operación que terminó de guardarse después de abrir la lista:** aparece al volver a consultar, en su hora.

## Reglas de negocio aplicables

- **D-42 punto 6:** pantalla del administrador, filtros por fecha, usuario y tipo, detalle de qué cambió, Excel y solo lectura. **Punto 7:** hasta 12 meses por consulta.
- **RN-22 y RNF-06:** toda operación de caja, verificación de pago, cambio de horario y descuento queda registrada: quién, cuándo y qué.
- **D-29:** el Superadmin no ve los datos internos de una academia. **D-14:** el alumno y su apoderado solo ven su panel.
- **RNF-05, Ley 29733 y RN-21:** los datos de salud y de menores son sensibles y de acceso restringido. **D-43 punto 14:** la edición guarda el valor anterior y el nuevo.

## Operaciones que hoy no se registran

Revisado en el código. **Lo que exigen RN-22 y RNF-06 se registra todo:** caja, pagos, verificaciones, cambios de horario y ajustes de monto. No quedan en `auditoria`, y esta historia no lo cambia:

| Qué | Dónde queda |
| --- | --- |
| Asistencia normal, por QR o a mano durante la clase | En la asistencia: quién la registró y cómo |
| Lo que envía el entrenador (evaluación, comentario, recomendación, foto) | En la propuesta: quién y cuándo. Su aprobación sí se registra |
| Foto que sube el administrador, y foto que sube la persona al inscribirse | En la foto, quién la subió; la de la web, sin persona |
| Bloqueo automático de una cuenta, cierre de mes, faltas y reservas vencidas | En sus tablas, sin persona: los hace el sistema |
| Ingresos al sistema, intentos fallidos y bloqueos por contraseña | Solo en el registro técnico |
| Descargas de los demás reportes y del PDF del cierre | No quedan (033 P5) |
| Renovación por Yape o transferencia | Sí se registra, pero sin el número de operación, que está en el pago |
| Alta, suspensión y reactivación de la academia | En `auditoria_plataforma`, que solo ve AquaGestión |

## Contrato

| Método y ruta | Entrega | Respuestas |
| --- | --- | --- |
| `GET /api/auditoria?desde&hasta&tipo&quien&alumnoId&despuesDe` | a | 200; 400; 401; 403 |
| `GET /api/auditoria/opciones` | a | 200; 400 con cualquier parámetro; 401; 403 |
| `GET /api/auditoria/{id}` | a | 200; 401; 403; 404 `NO_ENCONTRADO` |
| `GET /api/auditoria/{id}/datos-anteriores` | b | 200; 401; 403; 404 |
| `GET /api/auditoria/xlsx?desde&hasta&tipo&quien&alumnoId` | b | 200 con el archivo; 400; 401; 403; 422; 429 |

```text
Fila    { id, fechaHora, quien: { nombre, rol: texto | null, inactivo }, tipo: texto, operacion: texto, sobre: texto | null,
          alumno: { id, nombres, apellidos, inactivo } | null }
Lista   { desde, hasta, operaciones: Fila[], hayMas }
Detalle { ...Fila, ip: texto | null, datos: [{ dato, antes?: texto, despues: texto }], motivo: { visible: true, texto } | { visible: false } | null,
          hayOtrosDatos, tieneDatosAnteriores }
Datos anteriores { alumno, datos: [{ dato, antes: texto | null, despues: texto | null } | { dato, reservado: true }] }
Opciones { tipos: [{ valor, nombre }], personas: [{ id, nombres, apellidos, rol, activo }] }
```

- **Permiso:** `VER_AUDITORIA`, nuevo, `{ ADMIN: 'TODO' }`. **IP:** solo en el detalle y solo si lo hizo alguien del personal.
- **Esquemas:** `packages/contratos/src/auditoria.ts`, nuevo, estrictos. **Códigos de error:** ninguno nuevo. **Eventos y correos:** ninguno.

## Cambios al modelo de datos

- **036a.** Ninguna tabla ni columna nueva.
  - Un disparador por tabla en `auditoria`, `auditoria_plataforma` y `cambios_datos_alumno` que rechaza `UPDATE` y `DELETE` para cualquier rol.
  - Índices de `auditoria`, todos por academia y terminados en `fecha_hora DESC, id DESC`: solo; por quién (`actor_id`; el tipo no puede ser condición de índice con RLS); por `accion`; por `entidad`, `entidad_id`. El primero reemplaza al de hoy, que no lleva el id.
  - Un índice de `clases_particulares` y otro de `multimedia` por alumno, que faltan para el criterio 10 (el de `multimedia` solo cubría las no borradas).
- **036b.** Dos columnas calculadas en `cambios_datos_alumno`, un CHECK con los 21 campos conocidos, y su `SELECT` en `PRIVILEGIOS_APP` y `scripts/lib/rol-app.mjs`.
- **RLS y políticas:** sin cambios. **Datos existentes:** no se convierte nada ni hay que recrear las bases.

## Fuera de alcance

- Avisar a los demás administradores cuando AquaGestión crea o restablece una cuenta (DR-11 de 002, opción b: mejora no decidida). Con esta historia ya lo pueden ver, con el filtro «AquaGestión».
- Una pantalla de auditoría para el Superadmin. Registrar operaciones que hoy no se registran (tabla de arriba).
- Deshacer una operación desde la auditoría. Alertas automáticas. PDF. Buscar por texto o por monto.
- Borrar o archivar registros antiguos: ningún documento fija un plazo, y D-42 dice que nadie los borra.
- El historial de un alumno dentro de su ficha.

## Impacto en especificaciones anteriores

- **001:** `auditoria` ya no se puede cambiar ni como dueño de las tablas. Vaciar una base de pruebas (`TRUNCATE`) sigue funcionando.
- **002:** la matriz suma `VER_AUDITORIA`. **021:** el menú del administrador suma «Auditoría».
- **033:** su P5 dejaba a la 036 decidir si se registran las descargas: se registra solo la de la auditoría (P-3); las demás siguen igual.
- **034:** R13 no cambia. Sus archivos ya llevan motivos de excepciones que aquí son «Pantalla»: siguen saliendo allí (criterio 27 y P6 de esa spec).
- **042:** decía que la 036 mostraría los valores «al administrador», sin separar los de salud. Con P-1, los de salud no se muestran. El criterio 27 de la 042 sigue valiendo para todas las demás rutas.
- **035a:** sus tres operaciones ya están en el catálogo. Su riesgo aceptado (el motivo puede decir «enfermo») se respeta: aquí es «No». Si la 036a se une antes, la prueba del criterio 15 obliga a revisarlo.
- **Toda historia futura:** agrega al catálogo cada operación nueva que registre, con lo que se ve y si se ve el motivo.

### Pruebas protegidas existentes que cambian

En commits «Pruebas protegidas (036a|036b): …», antes del código. Sale de leer las pruebas, no de ejecutarlas: si el test-writer encuentra otra, para y avisa.

| Archivo | Entrega | Qué cambia y por qué |
| --- | --- | --- |
| `packages/contratos/src/permisos.test.ts` | a | La matriz esperada suma `VER_AUDITORIA`: 30 filas |
| `packages/contratos/src/caja-turnos-protegido.test.ts` | a | Cuenta 29 filas: 30 |
| `backend/test/integracion/caja-turnos/permisos-aislamiento-turnos.test.ts` | a | Igual |
| `backend/test/integracion/caja/permisos.test.ts` e `historial-permisos.test.ts` | a | Igual |
| `backend/test/integracion/planes-clases/permisos.test.ts` | a | Igual |
| `backend/test/integracion/reportes-inscripciones-en-linea/acceso.test.ts` | a | Igual |
| `backend/src/infraestructura/prisma/privilegios-app.test.ts` y `scripts/test/rol-app-ronda3.test.mjs` | b | La lista exacta suma dos `SELECT` por columna |
| `backend/test/integracion/datos-alumno/modelo.test.ts` | b | La lista de columnas que lee la app pasa de cinco a siete, y «columnas y tipos» suma las dos nuevas |
| `auditoria-consulta/catalogo-de-la-spec.ts`, `catalogo.test.ts` y `codigo.test.ts` | b | El catálogo pasa de 74 a 76 operaciones |

**No cambian:** `rls-todas-las-tablas` (ya prevé tablas cuyo dueño no puede borrar: criterio 138 de 001), `rls`, `privilegios-de-mas`, `datos-alumno/privacidad` (recorre las rutas `GET` con los ids del alumno: ninguna lista, detalle o ruta
nueva lleva valores), los inventarios de escrituras de 011 y 012 (solo hay `GET`) y las de auditoría de cada historia.

**No protegidas que se ajustan:** `frontend/src/modulos/panel/MarcoPanel.test.tsx` (menú del administrador).

## Riesgos aceptados

- **El registro crece para siempre.** No hay plazo de borrado. Lo mitigan los índices y el tope de 12 meses; con el hosting (D-21) se decidirá cómo respaldarlo.
- **Quien administra el servidor puede vaciar la tabla o quitar el disparador.** El sistema impide cambiar filas, no protege de quien tiene la base entera. Lo cubren los respaldos (RNF-08).
- **Un motivo puede decir algo de salud aunque la operación no sea de salud** («cambia de hora por su asma»). Solo lo lee el administrador, uno por uno y en pantalla; no va al Excel (P-2).
- **El nombre de hoy, no el de entonces.** Es lo correcto para no mostrar datos corregidos; la hora y la persona no cambian.
- **El Excel sale del sistema** con nombres de alumnos y del personal. Lo limitan un solo rol, sin DNI, el aviso y el registro de quién lo bajó.
- **El administrador también es auditado, y es quien lee.** Puede ver lo suyo, pero no borrarlo; otro administrador de la academia también lo ve.

## Decisiones

Técnicas; la alternativa descartada está en `plan.md`.

- **DT-1.** Permiso propio `VER_AUDITORIA`. **DT-2.** Catálogo que solo muestra lo que nombra; la API responde ya en palabras.
- **DT-3.** El filtro por alumno se resuelve al leer, sin columna nueva ni tocar registros viejos. **DT-4.** Páginas por posición, sin total ni número de página.
- **DT-5.** Disparador también para el dueño; `TRUNCATE` queda libre para las pruebas. **DT-6.** Las columnas sin salud las calcula la base.
- **DT-7.** Una prueba que lee el código vigila el catálogo; en ejecución, lo desconocido se muestra sin datos. **DT-8.** La IP, solo en el detalle y del personal.
- **DT-9.** Mirar la lista o un detalle no se registra: llenaría el registro de consultas al registro.
- **DT-10.** Módulo propio que usa la exportación de `reportes`, con su misma cola.

## Preguntas respondidas

Bryan aprobó las tres propuestas el 27/12/2026: P-1 A (los datos de salud anteriores no se muestran), P-2 y P-3 como se proponen. No quedan preguntas abiertas.

- **P-1. Cuando alguien edita los datos de un alumno, el sistema guarda lo que decía antes, también la ficha médica. ¿El administrador puede ver aquí los datos de salud anteriores?** Ejemplo: la secretaria borró «alérgica a la penicilina».
  A) No: ves quién lo hizo, cuándo y que cambió «Alergias», pero no qué decía; se lo vuelves a preguntar a la familia. Los demás datos anteriores (DNI, nombres, celulares, dirección, apoderado) sí los ves, con un botón.
  B) Sí, también los de salud, con el mismo botón y dejando registrado que los viste. **Propuesta: A.** Los datos de salud de hoy ya están en la ficha, y la ley pide enseñar lo mínimo. A cambio, si se borra una alergia por
  error, el sistema no te dice cuál era. Al aprobar la edición de datos (042) se escribió que aquí verías los valores: por eso te lo confirmo. (Criterios 22 y 23.)
- **P-2. ¿Dónde se leen los motivos que escribe el personal?** Ejemplos: «sobró vuelto del turno», «cambia de hora por su asma», «el comentario habla de su enfermedad».
  **Propuesta:** los de dinero, cierres y ajustes, en pantalla y en Excel. Los de un alumno (cambio de horario, asistencia después de la clase, recuperaciones, cuenta), solo en pantalla, abriendo cada caso. Los de rechazar
  evaluaciones, comentarios, fotos o cambios de nivel, y los de la asistencia de un entrenador, no se muestran: pueden contar algo de salud. La alternativa es que leas todos en pantalla. Con la propuesta, para saber por qué se rechazó un
  comentario tendrás que preguntarle a quien lo hizo, cuyo nombre sí ves. (Criterios 13 y 26.)
- **P-3. ¿Dejamos anotado quién descarga el Excel de la auditoría y quién abre los datos anteriores de un alumno?** En «Inscripciones en línea» dijiste que sí; en los demás reportes, que no. **Propuesta: sí, en estos dos.** Es información
  delicada, y si un archivo aparece fuera de la academia se sabrá quién lo bajó. Nadie tiene que hacer nada. Mirar la lista en pantalla no se anota. (Criterios 24 y 28.)
