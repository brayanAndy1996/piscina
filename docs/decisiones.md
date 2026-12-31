# Registro de decisiones

Decisiones tomadas con el cliente sobre los "Puntos por aclarar" del README y sobre los cambios de requerimientos
posteriores al documento v1.4. Cuando una decisión contradice a `Documentacion_Sistema_Academia_Natacion.pdf`,
**manda esta decisión**.

Estados: ✅ aprobada · ⏳ pendiente de confirmar. No quedan dudas abiertas.

| # | Tema | Estado | Fecha |
|---|---|---|---|
| D-01 | Stack: backend en Node.js (TypeScript) | ✅ | 28/10/2026 |
| D-02 | El sistema no calcula sueldos | ✅ | 28/10/2026 |
| D-03 | Los precios ya incluyen IGV; orden de cálculo del cobro. Cambiado por la D-43, puntos 10, 11 y 13 (039a) | ✅ | 28/10/2026 |
| D-04 | Caja a la que entra un Yape enviado fuera de horario | ✅ | 28/10/2026 |
| D-05 | Seguimiento de la solicitud del cliente | ✅ | 28/10/2026 |
| D-06 | Prioridad para conservar el horario al renovar (HU-12) | ✅ | 28/10/2026 |
| D-07 | Campos que faltan en el modelo de datos | ✅ | 28/10/2026 |
| D-08 | Se elimina WhatsApp; se amplía el panel del apoderado | ✅ | 28/10/2026 |
| D-09 | La facturación electrónica SUNAT pasa al último módulo | ✅ | 28/10/2026 |
| D-10 | Framework y librerías: NestJS + Prisma | ✅ | 28/10/2026 |
| D-11 | Tolerancia de tardanza: 10 minutos, configurable | ✅ | 28/10/2026 |
| D-12 | Escala por estilo: Básico, Intermedio, Avanzado | ✅ | 28/10/2026 |
| D-13 | El MVP incluye las Fases 1 y 2 | ✅ | 28/10/2026 |
| D-14 | El panel del apoderado es la cuenta del alumno, en solo lectura | ✅ | 28/10/2026 |
| D-15 | El nivel de cada estilo es independiente del nivel general | ✅ | 09/11/2026 |
| D-16 | La asistencia solo se marca mientras dura la clase | ✅ | 09/11/2026 |
| D-17 | Cada historia crea sus propias tablas | ✅ | 10/11/2026 |
| D-18 | PostgreSQL local con Docker | ✅ | 10/11/2026 |
| D-19 | Sin proveedor de correo por ahora: envío simulado | ✅ | 10/11/2026 |
| D-20 | Foto del alumno: la sube él o la toma la secretaria | ✅ | 10/11/2026 |
| D-21 | Hosting por decidir: el sistema debe ser portable | ✅ | 10/11/2026 |
| D-22 | Identidad visual genérica por ahora | ✅ | 10/11/2026 |
| D-23 | El sistema es para varias academias | ✅ | 10/11/2026 |
| D-24 | La foto del alumno es opcional | ✅ | 10/11/2026 |
| D-25 | Arquitectura y tecnologías | ✅ | 10/11/2026 |
| D-26 | Desarrollo en la nube; pruebas del responsable en Windows | ✅ | 10/11/2026 |
| D-27 | La academia se identifica con un nombre corto en la dirección | ✅ | 10/11/2026 |
| D-28 | El DNI es único por academia | ✅ | 10/11/2026 |
| D-29 | Rol Superadmin; sin cobro de suscripción en el MVP | ✅ | 10/11/2026 |
| D-30 | Lista de historias y estructura de carpetas | ✅ | 10/11/2026 |
| D-31 | Método más económico en tiempo y tokens | ✅ | 25/11/2026 |
| D-32 | Aviso médico, tiempos de la evaluación y observaciones | ✅ | 30/11/2026 |
| D-33 | La recuperación de un día de cierre no cuenta para «una asistencia por día» | ✅ | 05/12/2026 |
| D-34 | Yape o transferencia registrados por recepción; enlace a WhatsApp | ✅ | 10/12/2026 |
| D-35 | Nombres de los alumnos visibles para el personal | ✅ | 10/12/2026 |
| D-36 | Crear una clase en varios días a la vez | ✅ | 11/12/2026 |
| D-37 | Correo desactivado hasta tener proveedor | ✅ | 11/12/2026 |
| D-38 | Lote de ajustes para los cambios que salen de probar el sistema | ✅ | 18/12/2026 |
| D-39 | Caja por turnos y sin reapertura | ✅ | 18/12/2026 |
| D-40 | Inscripción anticipada al mes siguiente y vigencia de las clases | ✅ | 18/12/2026 |
| D-41 | Ajustes del lote 029 | ✅ | 18/12/2026 |
| D-42 | Fase 3: historias, permisos de los reportes, asistencia de entrenadores y auditoría | ✅ | 20/12/2026 |
| D-43 | Ingreso, inscripción, cupo por hora, cobro, caja, entrenador y pagos pendientes | ✅ | 22/12/2026 |

---

## D-01. Backend en Node.js

**Decisión:** el backend se desarrolla en **Node.js con TypeScript**, no en Laravel. Esto resuelve la mezcla de la
sección 8.4: las librerías de Node que sugería el documento (`qrcode`, ExcelJS, PDFKit) pasan a ser coherentes con el
backend.

Se mantienen PostgreSQL como base de datos y React + Vite + Tailwind CSS en el frontend.

**Consecuencia:** Greenter (PHP) deja de ser la opción para SUNAT. Como la facturación pasa al último módulo (D-09),
la forma de emitir se decide entonces.

## D-02. El sistema no calcula sueldos

**Decisión:** manda la RN-31. La asistencia de los entrenadores (HU-16) solo sirve para controlar la puntualidad
(reporte R6) y como referencia para el administrador. Se elimina de la HU-16 la frase "calcular sus pagos".

## D-03. Los precios ya incluyen IGV

**Decisión:** el precio del plan es el **monto final que paga el cliente** y ya incluye el IGV. El sistema no le
suma ni le resta nada. Un plan de S/ 100 se cobra S/ 100. Esto reemplaza a la RN-36 y a las respuestas Q19 y Q21.

**Orden de cálculo del cobro:**

1. Monto base = precio del plan (con IGV incluido).
2. Si la inscripción es a mitad de mes (RN-25):
   monto = precio_plan ÷ clases_por_mes × clases_restantes, **sin redondear todavía**.
3. Si el administrador ajusta el monto, el monto ajustado reemplaza al calculado (motivo obligatorio y auditoría).
4. Se aplica el código de descuento, si lo hay, sobre ese monto (HU-34). Un descuento de monto fijo también es un
   monto final, con IGV incluido. El monto nunca queda por debajo de cero.
5. El total se **redondea hacia arriba al sol entero**. Se redondea una sola vez, al final.

**Ejemplos:**

| Caso | Cálculo | Total |
|---|---|---|
| Plan S/ 100, mes completo | 100 | **S/ 100** |
| Plan S/ 100 de 12 clases, quedan 5 | 100 ÷ 12 × 5 = 41.67 | **S/ 42** |
| Lo anterior con 10 % de descuento | 41.67 × 0.90 = 37.50 | **S/ 38** |
| Plan S/ 210 de 12 clases, quedan 5 | 210 ÷ 12 × 5 = 87.50 | **S/ 88** |

**Pendiente para el módulo de facturación:** el comprobante de SUNAT exige mostrar el IGV por separado. Ese
desglose se calculará *desde* el total (valor de venta = total ÷ 1.18; IGV = total − valor de venta) solo al emitir
el comprobante, sin cambiar lo que paga el cliente. Hay que validarlo con el contador.

*Cambiado por la D-43, puntos 10, 11 y 13 (039a).*

## D-04. Yape enviado fuera de horario

**Decisión:** un pago por Yape o transferencia enviado en línea se registra **sin caja**, en estado
`PENDIENTE_VERIFICACION`. Cuando la secretaria lo verifica, el pago **entra a la caja que esté abierta en ese
momento**. Verificar exige tener la caja abierta, igual que la RN-17.

El movimiento se registra con su método (Yape o transferencia), por lo que no suma al efectivo esperado del cierre.
Se guardan por separado la fecha de la operación (la del comprobante) y la fecha de verificación, para los reportes.

## D-05. Seguimiento de la solicitud del cliente

**Decisión:** al enviar el formulario de inscripción, el cliente recibe:

- un **código de solicitud** corto (por ejemplo `AQ-7F3K9`);
- un **enlace secreto** `/solicitud/{token}`, que también se envía por correo si lo registró.

Con el enlace, o con el código y su DNI, el cliente consulta el estado de su solicitud. Si su pago se rechaza, puede
subir un nuevo comprobante desde el mismo enlace, siempre que todavía haya cupo.

## D-06. Prioridad al renovar (HU-12)

**Decisión:** se confirma la prioridad con una regla configurable.

- Durante los últimos N días del mes (por defecto, los mismos 5 días de "por vencer"), el cupo de cada alumno
  vigente en su mismo horario queda **reservado para él** en el mes siguiente.
- Las inscripciones nuevas para el mes siguiente solo pueden usar los cupos libres.
- El día 1 se liberan los cupos reservados que nadie renovó.

## D-07. Campos que faltan en el modelo de datos

**Decisión:** se agregan al modelo de la sección 9:

- **Asistencia:** `tipo` (NORMAL, RECUPERACION, FUERA_HORARIO, PARTICULAR), `autorizado_por` y
  `estado_llegada` (PUNTUAL, TARDE; ver D-08).
- **Consentimientos:** tabla propia con tipo (DATOS_PERSONALES, IMAGEN, DESLINDE), fecha, IP y versión del texto
  aceptado, como evidencia para la Ley 29733. Ya no hay consentimiento de WhatsApp (D-08).
- **Pago:** `fecha_operacion` y la caja asignada al verificar (D-04). El número de operación no puede repetirse entre
  pagos pendientes o confirmados. Los campos de IGV se agregan con el módulo de facturación (D-03, D-09).
- **Configuración:** tabla clave/valor con la tolerancia de tardanza, los días "por vencer", los días de prioridad
  para renovar, el máximo de intentos de inicio de sesión y el tiempo de bloqueo.
- **Solicitud de cambio de nivel:** alumno, entrenador que la recomienda, nivel actual, nivel propuesto, estado y
  quién la resolvió (HU-21).
- **Usuario:** `intentos_fallidos`, `bloqueado_hasta` y `ultimo_acceso`, para bloquear tras varios intentos fallidos.
- **Solicitud de inscripción:** `codigo_solicitud` y `token_seguimiento` (D-05).

## D-08. Se elimina WhatsApp y se amplía el panel del apoderado

**Cambio de requerimientos:** **no se envían avisos por WhatsApp.** En su lugar, el apoderado consulta todo en el
panel.

**Se elimina:** la RN-34, la HU-42, la sección 8.5.1, el reporte R16, la tabla `NOTIFICACION_WHATSAPP`, el
consentimiento de WhatsApp y el interruptor de avisos por alumno. La HU-33 deja de usar WhatsApp: si se hace, los
avisos se muestran dentro del panel.

**Se mantiene:** el registro de faltas. Al terminar cada clase, más la tolerancia, el sistema registra la falta de los
alumnos que no marcaron asistencia, con las mismas excepciones de antes: día de cierre, asistencia en otro horario
autorizado o recuperación agendada a esa hora.

**Panel del apoderado:** según la RN-29, padres y alumno usan la misma cuenta, así que el panel del apoderado es la
cuenta del alumno. Ahí se ven:

- **Asistencia, día por día y con la hora de llegada:**
  - días que llegó **puntual**;
  - días que llegó **tarde**;
  - días que **faltó**;
  - totales del mes.
- **Progreso en natación:**
  - nivel actual (Básico, Intermedio o Avanzado);
  - nivel de cada estilo (crol, espalda, pecho y mariposa), con la misma escala (D-12);
  - evolución mes a mes según las evaluaciones del entrenador (HU-21).

Para eso, cada asistencia guarda si fue puntual o tarde comparando la hora de llegada con la hora de inicio de la clase
más una tolerancia configurable (D-11).

## D-09. Facturación electrónica SUNAT al final

**Decisión:** la facturación electrónica (RN-26, HU-37, sección 8.5) sale de la Fase 1 y se desarrolla como **último
módulo** del proyecto. Mientras tanto, cada cobro genera solo un comprobante interno o ticket imprimible (HU-07).

Cuando llegue ese módulo se decidirá cómo emitir desde Node (generar y firmar el XML UBL 2.1 en el propio sistema o
usar un proveedor OSE/PSE). La emisión irá detrás de una interfaz `EmisorComprobantes`, para poder cambiar de
proveedor sin tocar el resto del sistema. Los trámites (certificado digital, clave SOL y validación con el contador)
pueden esperar hasta entonces.

## D-10. NestJS + Prisma

**Decisión:**

- **Backend:** NestJS (TypeScript), con Prisma como ORM y para las migraciones.
- **Autenticación:** JWT en una cookie `httpOnly`, roles con guards de NestJS y contraseñas con argon2.
- **Tareas programadas:** `@nestjs/schedule`, para el registro automático de faltas.
- **Librerías:** `qrcode` (QR), `pdfkit` (carnet, ticket y cierre de caja) y `exceljs` (reportes). En el frontend,
  `html5-qrcode` para leer el QR.
- **Repositorio:** monorepo con npm workspaces (`backend/` y `frontend/`).

## D-11. Tolerancia de tardanza

**Decisión:** el alumno llega **puntual** si marca asistencia hasta 10 minutos después de la hora de inicio de su
clase, y **tarde** si la marca después. Los 10 minutos se guardan en la tabla de configuración y el administrador
puede cambiarlos.

## D-12. Escala por estilo

**Decisión:** el nivel de cada estilo (crol, espalda, pecho y mariposa) usa **la misma escala que el nivel del
alumno: Básico, Intermedio o Avanzado**, más "Sin evaluar" mientras no tenga evaluación. Por ejemplo,
"Mariposa: Básico". El entrenador lo registra en la evaluación mensual (HU-21), que reemplaza las columnas
`tecnica_*` de la tabla `EVALUACION`.

## D-13. El MVP incluye las Fases 1 y 2

**Decisión:** el producto mínimo viable incluye **la Fase 1 y la Fase 2** (gestión académica). El orden de las
fases se mantiene para el desarrollo, pero no se entrega a la academia sin la Fase 2.

En el panel del apoderado:

- en la **Fase 1** se construyen la asistencia (puntual, tarde, faltas y horas) y el nivel actual;
- en la **Fase 2** se agregan el nivel por estilo y la evolución mes a mes, junto con las evaluaciones del entrenador.

## D-14. Panel del apoderado en solo lectura

**Decisión:** el panel del apoderado es **el mismo panel del alumno**, porque usan la misma cuenta (RN-29). Sirve
solo para consultar cómo va el alumno: ahí no se puede modificar ningún dato (ni personales, ni médicos, ni de
horario). La única acción permitida es cambiar la contraseña de la cuenta (HU-05, RNF-04).

## D-15. Nivel por estilo independiente del nivel general

**Decisión:** el nivel de cada estilo **puede ser distinto** del nivel general del alumno. Por ejemplo, un alumno de
nivel Intermedio puede tener "Mariposa: Básico" y "Crol: Avanzado". El nivel general es el que decide en qué clases
puede inscribirse; el nivel por estilo solo describe su progreso.

## D-16. La asistencia solo se marca mientras dura la clase

**Decisión:** el alumno puede marcar su asistencia (por QR o de forma manual) **solo mientras dura su clase**:
desde la hora de inicio hasta la hora de fin. Pasado ese tiempo ya no puede marcarla y queda como falta. Solo la
secretaria o el administrador pueden registrarla después, de forma manual y con un motivo obligatorio que queda en
auditoría.

Dentro de la clase, la asistencia es **puntual** hasta los 10 minutos de tolerancia (D-11) y **tarde** después.

## D-17. Cada historia crea sus propias tablas

**Decisión:** el modelo de datos no se crea completo al inicio. La historia `000-esqueleto` no crea ninguna tabla:
solo deja Prisma conectado con una migración inicial vacía. La auditoría y la configuración por academia las crea
`001`, y los usuarios, `002`, porque todas llevan `academia_id` (D-23) y necesitan antes la tabla de academias y la
seguridad a nivel de fila que crea `001`. Cada historia agrega sus tablas y columnas en la sección "Cambios al modelo de
datos" de su `spec.md`, con su propia migración. El modelo de la sección 9 del documento, ajustado por estas
decisiones, sirve de referencia.

**Nota (ajuste del 11/11/2026, decisión del responsable):** el texto anterior decía que `000-esqueleto` crearía
usuarios, auditoría y configuración. Se cambió porque esas tablas son por academia (D-23) y dependen de `001`. El
resto de la decisión no cambia.

## D-18. PostgreSQL local con Docker

**Decisión:** el responsable tiene Docker. En local, PostgreSQL se levanta con `docker compose`; el backend y el
frontend corren directamente con Node en Windows. La guía para levantar el sistema en local se escribe para Windows.

## D-19. Sin proveedor de correo por ahora

**Decisión:** todavía no hay proveedor de correo. Los envíos (por ejemplo, el enlace de seguimiento de D-05) pasan
por una interfaz `EnviadorCorreo`, con una implementación que solo registra el mensaje en el log. Cuando haya
proveedor, se agrega su implementación sin tocar el resto del sistema. Mientras tanto, el cliente sigue su solicitud
con el código y el enlace que ve al terminar el formulario.

## D-20. Foto del alumno para el carnet

**Decisión:** la foto la puede subir el cliente en el formulario de inscripción o la puede tomar la secretaria en
recepción, con la cámara de la PC o subiendo una imagen.

## D-21. Hosting por decidir

**Decisión:** todavía no se decide dónde se publicará el sistema. Mientras tanto, el sistema debe poder publicarse
en cualquier proveedor: toda la configuración va en variables de entorno y los archivos (comprobantes, fotos,
videos) pasan por una interfaz `AlmacenArchivos`, con disco local en desarrollo. El proveedor de archivos y los
respaldos diarios (RNF-08) se definen junto con el hosting, antes de salir a producción.

## D-22. Identidad visual genérica

**Decisión:** mientras no haya nombre comercial, logo ni colores definitivos, el sistema usa una identidad genérica
("Academia de Natación", sin logo). El nombre, el teléfono y el logo de la academia se leen de la configuración, para
cambiarlos sin tocar el código.

## D-23. Varias academias

**Decisión:** AquaGestión se diseña para **varias academias** en una misma instalación. Cada academia tiene sus
propios usuarios, alumnos, planes, clases, pagos, caja, configuración e identidad visual, y nunca ve los datos de
otra.

**Consecuencias:**

- **El aislamiento entre academias pasa a ser el primer punto de la ruta crítica.**
- Todas las tablas del negocio llevan `academia_id`. El aislamiento se aplica en dos capas: la API filtra siempre
  por la academia del usuario, y PostgreSQL lo refuerza con seguridad a nivel de fila (RLS). Así, un error en una
  consulta no puede mostrar datos de otra academia.
- Toda la configuración es por academia: tolerancia, días "por vencer", régimen tributario, nombre, teléfono y logo.
- Cuando llegue la facturación (D-09), cada academia emite con su propio RUC y certificado.

## D-24. Foto opcional

**Decisión:** la foto del alumno es **opcional** al inscribirse. Sin foto, el carnet muestra "Foto pendiente" y la
secretaria puede agregarla después (D-20).

## D-25. Arquitectura y tecnologías

**Decisión:** un solo sistema organizado por módulos (no microservicios), con la aplicación web y la API en el
mismo dominio (`/` y `/api`).

- **Repositorio:** monorepo con npm workspaces: `backend/`, `frontend/` y `packages/contratos/` (esquemas zod y
  tipos compartidos por la API y la web).
- **Backend:** NestJS con TypeScript estricto, Prisma y PostgreSQL 16; zod para validar y para documentar la API
  (OpenAPI); `@node-rs/argon2`; JWT en cookie `httpOnly` con versión de token por usuario; `helmet` y
  `@nestjs/throttler`; `date-fns` con `@date-fns/tz`; `Decimal` y `numeric(10,2)`; `sharp` para imágenes; `qrcode`,
  `pdfkit` y `exceljs`; `@nestjs/schedule` con bloqueo en PostgreSQL; `pino` para los logs.
- **Módulos del backend:** controlador (entrada y validación), servicio (caso de uso, transacción y auditoría) y
  dominio (cálculos puros, sin base de datos).
- **Frontend:** React, Vite, TypeScript y Tailwind CSS; React Router, TanStack Query, React Hook Form con los
  esquemas compartidos, shadcn/ui y `html5-qrcode`.
- **Pruebas y calidad:** Vitest en todo el repositorio, `supertest` contra PostgreSQL real, Playwright para E2E,
  ESLint, Prettier, `husky` con `lint-staged` y GitHub Actions.
- **Archivos y correo:** detrás de las interfaces `AlmacenArchivos` y `EnviadorCorreo` (D-19, D-21).

**Nota (ajuste del 08/12/2026, decisión del responsable, DR-15 de la [spec 021](../specs/021-diseno-visual/spec.md)):** el texto anterior nombraba shadcn/ui en el frontend. No se adopta: los componentes son propios, en `frontend/src/componentes/` (`ui.tsx` es el punto de importación), con `lucide-react` para los íconos. El resto de la decisión no cambia.

## D-26. Desarrollo en la nube y pruebas en Windows

**Decisión:** el desarrollo se hace en sesiones de Claude en la nube. El responsable trae los cambios a su PC con
Windows para probarlos. Por eso:

- **Base de datos:** en la nube se usa el PostgreSQL instalado en el contenedor (no hay Docker); en la PC, el de
  `docker compose` (D-18). Ambos se configuran con la misma variable `DATABASE_URL` en `.env`.
- **Preparación de cada sesión en la nube:** un script de inicio, escrito en Node, enciende PostgreSQL, crea la base
  de desarrollo y la de pruebas, instala las dependencias y aplica las migraciones. Solo actúa en la nube; en la PC
  no hace nada.
- **Misma versión de Node** en la nube, en la integración continua y en la PC (`.nvmrc` y `engines`): Node 22 LTS.
- **Finales de línea:** `.gitattributes` fija LF para que Windows no altere los archivos.
- **Dependencias con binarios por sistema operativo** (Prisma, `sharp`, `@node-rs/argon2`): la integración continua
  también instala y compila en Windows, para detectar a tiempo un `package-lock.json` que no funcione allí.
- **La guía para levantar el sistema en local** se escribe para Windows: `git pull`, `npm ci`,
  `docker compose up -d`, migraciones, datos de prueba y `npm run dev`.

## D-27. Identificación de la academia en las páginas públicas

**Decisión:** cada academia tiene un **nombre corto** único (por ejemplo, `delfines`) que va en la dirección de sus
páginas públicas: `/a/delfines/inscripcion` y `/a/delfines/solicitud/{token}`. Los usuarios que ya iniciaron sesión
no lo necesitan, porque su academia sale de su cuenta. Más adelante se puede pasar a subdominios
(`delfines.aquagestion.pe`).

## D-28. DNI único por academia

**Decisión:** el DNI es único **dentro de cada academia** (ajusta la RN-03). Una persona puede ser alumna de dos
academias, con una cuenta en cada una. Por eso el inicio de sesión de las academias también lleva su nombre corto
(`/a/delfines/ingresar`), y el usuario del alumno sigue siendo su DNI (RN-02).

## D-29. Superadmin

**Decisión:** se agrega el rol **Superadmin**, el dueño de AquaGestión. Crea academias, crea a su primer
administrador y puede suspenderlas. No ve los datos internos de ninguna academia (alumnos, pagos, caja). El cobro de
una suscripción a las academias queda **fuera del MVP**: por ahora el Superadmin las da de alta a mano. Cómo inicia
sesión el Superadmin lo define la especificación de la historia 001.

**Nota (ajuste del 11/11/2026, decisión del responsable):** el texto anterior decía que el Superadmin crea a su primer
administrador. Esa creación va en la historia `002`, junto con los usuarios y su inicio de sesión (DR-1 de la
especificación de `001`). El resto de la decisión no cambia.

## D-30. Lista de historias y estructura de carpetas

**Decisión:** el orden de desarrollo está en [`specs/backlog.md`](../specs/backlog.md) y la estructura de carpetas,
en [`docs/arquitectura.md`](arquitectura.md).

## D-31. Método más económico en tiempo y tokens

**Contexto:** hasta la 007a, la mayor parte del costo no estaba en programar sino en especificaciones muy largas
(la de la 001 llegó a 6 722 líneas y cada subagente la vuelve a leer), en rondas adversariales que seguían cuando ya
solo quedaban detalles menores (6 rondas en la 006b, 4 en la 007a) y en correr la suite completa, de unos 40 minutos,
varias veces por historia.

**Decisión:** desde la 007b, y para todas las historias siguientes:

1. **Tope de rondas adversariales y filtro por gravedad.**
   - Como máximo **3 rondas de ataque por entrega** (por ejemplo, la 007b).
   - En la misma entrega se corrigen solo las fallas de gravedad **crítica** o **alta**: las que cuestan dinero,
     mezclan datos entre academias o entre alumnos, dejan hacer algo a quien no tiene permiso, rompen el aforo o la
     caja, o duplican una escritura que debe ser idempotente.
   - Las fallas de gravedad **media** o **baja** no abren otra ronda: quedan anotadas como deuda en las notas de la
     historia en `specs/backlog.md`, con su número y su origen, igual que ya se hizo con el DT-14 de la 006.
   - Si la tercera ronda todavía encuentra una falla crítica o alta, se corrige y el orquestador pregunta al
     responsable si hace falta una cuarta ronda.
   - El adversarial ataca lo nuevo de la entrega y cómo se conecta con lo existente; no vuelve a atacar historias ya
     unidas a `main`.
2. **Especificaciones más cortas.**
   - `spec.md` tiene solo los criterios vigentes, sin la historia de cada ronda. Se busca que no pase de unas
     **800 líneas** por entrega.
   - El registro de cada ronda adversarial (qué se atacó, qué se encontró, qué se decidió) va en un archivo aparte,
     `specs/NNN-nombre/rondas.md`, que leen solo el especificador y el adversarial.
   - El orquestador pasa a cada subagente los criterios y las secciones de su tarea, no la especificación entera,
     salvo al revisor y al adversarial.
   - Las especificaciones ya escritas no se reescriben: la regla vale para lo que se agregue desde ahora.
3. **Pruebas por partes mientras se trabaja.**
   - Durante la implementación y entre rondas se ejecutan solo las pruebas de lo tocado (por proyecto de Vitest o por
     archivo), más el lint y los tipos de lo cambiado.
   - La suite completa se ejecuta **una vez por entrega**, en la revisión (paso 7), además de la que corre la
     integración continua.
   - Pendiente aparte: repartir las pruebas de integración de la integración continua en varios trabajos en paralelo
     para bajar su duración. Es un cambio de código y entra en su propio PR.
4. **Menos pasos sin valor propio.**
   - En la revisión, el revisor y el tester se lanzan a la vez, no uno después del otro.
   - Los commits intermedios (pruebas en rojo, implementación, correcciones de cada ronda) los hace el subagente que
     hizo el trabajo. El documentador entra solo al cierre, para marcar las tareas, actualizar la documentación y hacer
     el último commit.
5. **Trabajo en paralelo, con cuidado.**
   - Mientras se implementa una historia, otra conversación puede especificar una historia que no dependa de ella.
   - Solo una conversación a la vez edita `specs/backlog.md`, `docs/arquitectura.md`, `docs/decisiones.md` y
     `CLAUDE.md`: la del orquestador de la historia en curso, salvo que el responsable indique otra cosa.
6. **Una sola tanda de preguntas por historia.**
   - Las preguntas de negocio van al responsable en una sola tanda, cada una con su propuesta.
   - Las decisiones técnicas menores las toma el orquestador y quedan anotadas como DT en la especificación.

**Lo que no cambia:** las pruebas protegidas escritas antes de implementar, el ataque adversarial sobre la ruta
crítica, las pruebas de integración contra un PostgreSQL real y la aprobación del responsable antes de escribir
código y antes de unir a `main`.

## D-32. Aviso médico, tiempos de la evaluación y observaciones

**Fecha:** 30/11/2026. Responde a las preguntas abiertas de la 012 y la 013.

**Decisión:**

1. **Aviso médico.** Cuando el alumno no tiene alergias, el campo queda vacío; no se escribe «Ninguna conocida» ni
   frases parecidas. El sistema no interpreta textos como «ninguna»: cualquier texto visible cuenta como aviso médico.
   La semilla y el formulario se ajustan a esto.
2. **Tiempos de la evaluación.** Si vienen el tiempo de 25 m y el de 50 m, el de 50 m debe ser mayor que el de 25 m.
3. **Observaciones y motivos de la evaluación.** Van en una sola línea, como ya funciona.

## D-33. La recuperación de un día de cierre no cuenta para «una asistencia por día»

**Fecha:** 05/12/2026. Responde a la falla A-1 de la ronda 1 de la 017b
([`specs/017-dias-cierre-recuperacion/rondas.md`](../specs/017-dias-cierre-recuperacion/rondas.md)) y cambia la DR-10 de
esa historia.

**Contexto:** la recuperación de una clase cerrada se asigna sin que ningún alumno tenga ya una clase ese día (DR-9),
pero eso solo mira las matrículas del momento. Lo normal es registrar los feriados del mes siguiente antes de las
renovaciones, así que un alumno que renueva o se inscribe después puede terminar con su clase normal y la recuperación
el mismo día. Con «una asistencia por día» (RN-16) perdía una de las dos clases, aunque había pagado las dos.

**Decisión (ajusta la RN-16):**

1. La asistencia a una **recuperación de un día de cierre** no cuenta para «una asistencia por día». El alumno puede
   asistir a su clase normal y a la recuperación el mismo día, y cada una descuenta su clase: las dos están pagadas.
2. Si falta a las dos, son dos faltas: son dos sesiones distintas.
3. Cada recuperación admite una sola asistencia por alumno, y un reintento no la duplica.
4. La RN-16 sigue valiendo entre las clases normales.
5. Al asignar la recuperación se sigue revisando que ningún alumno de la clase tenga ya una clase ese día (DR-9): no se
   programan choques a propósito.

Las recuperaciones de clases que agende la historia 018 no entran en esta decisión: su especificación lo define con el
responsable.

**Nota de la 045a (27/12/2026, D-43 punto 15).** El punto 4 cambia: la regla de «una asistencia por día» (RN-16) pasa a «una asistencia por hora de clase». Los puntos 1, 2, 3 y 5 siguen igual. La recuperación de un cierre no entra en la regla de la hora; a la misma hora, la clase de su horario gana sobre ella, y cuentan como una sola asistencia (criterio 14 de la [045](../specs/045-clases-extra/spec.md)).

## D-34. Yape o transferencia registrados por recepción para una solicitud; enlace a WhatsApp

**Fecha:** 10/12/2026. Responde a las preguntas P1 a P8 de la historia 023
([`specs/023-yape-recepcion-datos-pago/`](../specs/023-yape-recepcion-datos-pago/spec.md)) y cambia la DR-7 de la 007
([`specs/007-pagos/spec.md`](../specs/007-pagos/spec.md)), que decía que recepción solo cobraba en efectivo.

**Contexto:** quien paga con Yape en el mostrador solo podía subir el comprobante desde su propio enlace de seguimiento.
Si no lo tenía a mano, recepción no podía hacer nada: el enlace no se puede reenviar, porque solo se guarda el hash del
token (D-05).

**Decisión:**

1. **Recepción registra el comprobante.** El administrador y la secretaria (permiso `REGISTRAR_INSCRIPCION_Y_COBRO`)
   pueden registrar, desde Solicitudes, el comprobante de Yape o transferencia de una solicitud, con la foto. Es la
   alternativa (c) de esa DR-7.
2. **Dos pasos.** El pago queda pendiente en «Pagos por verificar» y se aprueba o se rechaza en la bandeja como
   cualquier otro. La misma persona puede aprobarlo si tiene `VERIFICAR_PAGOS`. Aprobar exige la caja abierta y crea la
   cuenta y el carnet, como hoy (D-04).
3. **Mismas reglas que el comprobante del enlace:** foto JPG o PNG de hasta 5 MB, que se vuelve a codificar; número de
   operación normalizado y sin duplicados; fecha de la operación entre el día de la solicitud y hoy, en Lima; monto
   exactamente igual al total.
4. **No con la reserva vencida.** Se registra en una solicitud pendiente de pago o con el pago rechazado (en este caso,
   si todavía hay cupo y el código de descuento todavía se puede usar, como en el enlace); con la reserva vencida, la
   persona se vuelve a inscribir.
5. **WhatsApp de la academia.** En Configuración > Datos de pago hay un campo propio, distinto del teléfono: «WhatsApp
   de la academia para enviar comprobantes», un celular peruano de 9 dígitos. Si está vacío, no se muestra.
6. **Enlace a WhatsApp.** La persona ve ese número y un enlace `wa.me` (prefijo 51) que abre WhatsApp en su propio
   teléfono con un mensaje ya escrito: el código de la solicitud, el nombre del alumno y el monto. Sin DNI, sin enlace
   de seguimiento y sin datos de salud.
7. **Sin horario de atención** por ahora.
8. **Datos de pago a la vista.** El número de Yape y su titular, el monto y el WhatsApp se muestran en la pantalla de
   confirmación de la inscripción, en el seguimiento y en los datos del correo de confirmación, con el aviso de que el
   cupo queda reservado 24 horas o hasta fin de mes, lo que ocurra primero.

**Aclara D-08:** el sistema sigue sin enviar nada por WhatsApp y sin guardar consentimiento de WhatsApp. Solo muestra
un número de la academia y un enlace que abre WhatsApp en el teléfono de la persona, que decide si envía el mensaje.

**Descartado:** reenviar el enlace de seguimiento desde recepción (solo se guarda el hash del token) y confirmar el Yape
al instante sin pasar por la bandeja.

## D-35. Nombres de los alumnos visibles para el personal

**Fecha:** 10/12/2026.

**Decisión:** el nombre y los apellidos del alumno, aunque sea menor de edad, no se ocultan en las pantallas del
personal (administrador y secretaria): el personal necesita ver y encontrar a todos los alumnos. Sigue protegido lo
sensible: la ficha médica, los datos del apoderado y los demás datos personales (Ley 29733).

**Cambia** el criterio con que se diseñó la búsqueda de alumnos de la 008 (DNI exacto o un texto de 3 a 60 caracteres,
con 20 resultados como máximo). Se aplica en la historia 025 (lista de alumnos con filtros). La búsqueda
`POST /api/alumnos/buscar` de la 008 queda como está: la usa la asistencia y la fijan pruebas protegidas.

## D-36. Crear una clase en varios días a la vez

**Fecha:** 10/12/2026 (P15) y 11/12/2026 (P1, DT-3 y DT-4 de la 024).

**Decisión:** el administrador puede crear la misma clase (nivel, hora, entrenador y aforo) en varios días de la semana
de una vez, con `POST /api/clases/lote`. Se crea **una clase independiente por día**; después cada una se edita por
separado. Es **todo o nada**: si un día choca con otra clase del mismo nivel o con el entrenador ocupado, no se crea
ninguna y el error nombra el primer día que choca, de lunes a domingo (P1). No lleva clave de idempotencia, igual que
`POST /api/clases`: un doble envío lo rechaza la base de datos con un choque (DT-3). La web usa siempre el lote, también
con un solo día (DT-4); `POST /api/clases` sigue en la API. Se aplica en la historia 024.

## D-37. Correo desactivado hasta tener proveedor

**Fecha:** 11/12/2026. Cambia D-19.

**Contexto:** todavía no hay proveedor de correo (D-19) y el envío simulado solo registraba una línea, mientras la web
prometía correos que no llegaban. El comprobante del Yape ya llega por WhatsApp (D-34), así que el correo no es crítico.

**Decisión:**

1. Mientras no haya un proveedor configurado, el sistema no envía ni intenta enviar correos, y no registra nada de ellos.
2. Se activa en producción por configuración, con la variable `CORREO_PROVEEDOR` del `.env` del servidor, sin cambiar
   código, una vez que exista el adaptador del proveedor elegido: lo agrega la historia que elija el proveedor, junto con
   el hosting (D-21).
3. Se conserva la lógica de qué se envía y cuándo (seguimiento de la solicitud, pago confirmado o rechazado, renovación
   confirmada o rechazada), para que funcione al activarlo.
4. Mientras esté apagado, la web no muestra textos que prometan un correo. Al rechazar una renovación, el diálogo pide a
   la secretaria avisarle el motivo al alumno.
5. Los campos «Correo (opcional)» y «Correo del apoderado (opcional)» del formulario de inscripción se mantienen, para
   tener los correos cuando se active.
6. El envío simulado queda solo para desarrollo y pruebas; no se permite en producción.

Se aplica en la historia 028.


## D-38. Lote de ajustes para los cambios que salen de probar el sistema

**Fecha:** 18/12/2026. Complementa D-31.

**Contexto:** al probar el sistema aparecen muchos cambios, la mayoría pequeños (por ejemplo, agregar opciones a un
campo). Hacer una especificación completa por cada uno, con `spec.md`, `plan.md` y `tasks.md`, cuesta más que el cambio.

**Decisión:**

1. Los cambios que salen de las pruebas del responsable se agrupan en un **lote de ajustes**: una sola carpeta
   `specs/NNN-ajustes-…/` con un único `ajustes.md`, que tiene una tabla con una fila por cambio: número, descripción,
   nivel, criterio de aceptación de una línea y el HU, RN o D que afecta. No lleva `plan.md` ni `tasks.md` por cambio.
2. El orquestador clasifica cada cambio en un nivel, y el responsable lo ve antes de que se escriba código:
   - **A. Trivial** (opciones de un campo, textos, etiquetas, orden de columnas, estilos): se implementa directo, con
     lint y tipos, y una prueba si cambia un contrato o un enum de la base.
   - **B. Normal** (un filtro, una validación, un dato más en una pantalla o un reporte): el criterio de la tabla y las
     pruebas que el desarrollador considere necesarias.
   - **C. Ruta crítica** (cobro, caja, pagos, aforo, asistencia, permisos, aislamiento, autenticación, entradas
     públicas): pruebas protegidas primero y **una sola tanda de ataque adversarial para todos los C del lote juntos**,
     con el tope de 3 rondas y el filtro por gravedad de D-31. Que parezca trivial no lo saca del nivel C: una opción
     nueva en un campo que toca la caja o los pagos es C.
   - **D. Grande** (un módulo o flujo nuevo): sale del lote y va como historia propia, con el flujo normal.
3. Todo el lote lleva **una sola tanda de preguntas**, **una sola revisión** (revisor y tester a la vez, con la suite
   completa una vez) y **un solo PR**. Si el lote pasa de unos 10 a 15 cambios o tiene varios de nivel C, se parte en
   entregas (por ejemplo, 029a y 029b), cada una con su PR.
4. Si un cambio modifica una regla de negocio de los requerimientos, se anota además como decisión en este archivo.
5. Si un cambio obliga a modificar una prueba protegida existente, se hace en un commit «Pruebas protegidas (NNN): …»
   del lote, que el revisor comprueba.

**Lo que no cambia:** la aprobación del responsable antes de escribir código y antes de unir a `main`.

## D-39. Caja por turnos y sin reapertura

**Fecha:** 18/12/2026. Cambia HU-25 a HU-27, D-04 y la reapertura de la sección de estados de los requerimientos.

**Contexto:** en una academia hay varios turnos de caja al día (por ejemplo, de 8 a 13 h y de 13 a 20 h, o tres), cada
trabajador con su usuario, y los turnos pueden superponerse.

**Decisión:**

1. Cada usuario con permiso de caja abre **su propia caja** con su monto inicial. Puede haber **varias cajas abiertas a
   la vez**, pero **solo una abierta por usuario**; un usuario puede abrir varias en el mismo día, una tras otra.
2. Cada cobro, egreso, pago a entrenador desde caja y Yape o transferencia verificado entra a la **caja abierta de
   quien hace la operación** (D-04 pasa a ser «la caja abierta de quien verifica»). Sin caja propia abierta no se cobra
   ni se verifica.
3. **Una caja cerrada no se reabre nunca.** Un error que se descubre después del cierre lo corrige solo el
   administrador con un **ajuste** en efectivo en su propia caja abierta, como ingreso o egreso, con motivo obligatorio,
   la caja cerrada que corrige y auditoría; el egreso no puede dejar su efectivo en negativo.
4. La secretaria cierra solo su caja; el administrador puede cerrar la de otra persona (por ejemplo, si se fue sin
   cerrar), contando el efectivo.
5. Desde las 00:00 de Lima, la caja del día anterior no admite movimientos: quien sigue trabajando la cierra y abre otra.
6. El administrador ve todas las cajas y un resumen del día; la secretaria, las suyas.
7. Con turnos superpuestos, cada caja tiene su propio cajón, sobre o bolsa de efectivo (va en la guía de uso).

Se aplica en la historia 030.

## D-40. Inscripción anticipada al mes siguiente y vigencia de las clases

**Fecha:** 18/12/2026. Aclara D-06.

**Contexto:** en enero, por las vacaciones, se inscriben muchos alumnos, y la academia necesita crear con anticipación
los planes y las clases de la temporada y que la gente se vaya inscribiendo. La solución vale para todo el año.

**Decisión:**

1. El administrador elige la fecha desde la que se abre la inscripción del **mes siguiente** («Abrir desde…», «Abrir
   hoy» o «Quitar»), y puede dejarla programada. Sin fecha, todo sigue como hoy (la ventana de renovación de los
   últimos días del mes sigue abriéndolo sola). No se abren dos meses adelante por ahora.
2. Una inscripción es por un solo mes; los siguientes se renuevan en recepción.
3. Desde que se abre el mes siguiente, los lugares de los alumnos actuales en su mismo horario quedan apartados (D-06);
   el día 1 se liberan los que nadie renovó. Los alumnos actuales pueden renovar en recepción desde la apertura.
4. Cada clase puede tener una **vigencia por mes**, opcional («de enero a marzo»); sin vigencia, vale todo el año. Una
   clase solo se ofrece y solo admite alumnos en los meses de su vigencia.
5. No hay dos clases del mismo nivel en el mismo día y hora con vigencias distintas: si el horario continúa, se usa la
   misma clase y sus alumnos conservan la prioridad.

Se aplica en la historia 031.

## D-41. Ajustes del lote 029

**Fecha:** 18/12/2026. Cambia HU-01 y la 013.

1. **Grado de estudios:** el campo opcional del formulario se llama «Grado de estudios» y suma «Superior técnico» y
   «Universidad», entre «5.° de secundaria» y «No estudia».
2. **Cambio de nivel directo:** además de aprobar la recomendación de un entrenador (013), la secretaria y el
   administrador pueden cambiar el nivel general de un alumno directamente, con motivo obligatorio y auditoría, y en el
   mismo paso, si el plan aplica al nuevo nivel, sus clases de la matrícula vigente (con las reglas del cambio de
   horario y del aforo). El entrenador no puede.
3. **Borrador de la inscripción:** lo escrito en el formulario se conserva en esa pestaña del navegador si se recarga
   la página, sin la foto, el comprobante ni los consentimientos, y vence a las 2 horas; se borra al enviar o con
   «Borrar datos y empezar de nuevo».
4. **Contacto de emergencia opcional** para todos, también menores; si se llena, van juntos el nombre y el teléfono.

Se aplica en el lote 029.

## D-42. Fase 3: historias, permisos de los reportes, asistencia de entrenadores y auditoría

**Fecha:** 20/12/2026. Aprobado por Bryan. Ordena la Fase 3 (inteligencia del negocio) y responde las preguntas de
negocio que los requerimientos dejaban abiertas.

1. **Historias, en este orden:** 032 dashboard del administrador (HU-32); 033 reportes de dinero y exportación a Excel y
   PDF (R1, R2, R3, R8, R9, R14); 034 reportes de asistencia y mensualidades (R4, R5, R7, R10, R11, R13, R15); 035
   asistencia de los entrenadores (HU-16 y R6, sin calcular sueldos, D-02); 036 auditoría avanzada. Quedan fuera R12
   (SUNAT, último módulo, D-09) y R16 (eliminado por D-08).
2. **Quién ve qué reporte:** manda la matriz de permisos (sección 2.1). El administrador ve todos. La secretaria ve
   los de asistencia y, de los de dinero, solo los de su propia caja. El entrenador ve la asistencia de sus clases
   desde su panel. El Superadmin no ve ningún reporte de una academia (D-29).
3. **Alumno activo (dashboard):** el que tiene la mensualidad del mes en curso pagada y vigente. Los que están en
   verificación se cuentan aparte, como pagos por verificar.
4. **Asistencia del entrenador:** marca su llegada con un QR propio en el mismo escáner de recepción que los alumnos;
   la secretaria también puede registrarla a mano, con motivo y auditoría. Es tarde si llega después de la misma
   tolerancia que los alumnos (D-11).
5. **Falta del entrenador:** al terminar la clase, si no marcó, queda la falta. Si otro entrenador lo reemplaza, la
   secretaria registra al reemplazo a mano; la falta del titular se mantiene, anotada como reemplazada.
6. **Auditoría avanzada:** pantalla del administrador para consultar la auditoría con filtros por fecha, usuario y
   tipo de operación (caja, pagos, cambios de horario, ajustes de monto, usuarios), con el detalle de qué cambió y
   exportación a Excel. Solo lectura: nadie borra ni edita el registro.
7. **Tope de los reportes:** hasta 12 meses por consulta; un periodo mayor se exporta en partes.

## D-43. Cambios del 21 y 22/12/2026: ingreso, inscripción, cupo por hora, cobro, caja, entrenador y pagos pendientes

**Fecha:** 22/12/2026. Cada especificación que implemente estos cambios cita este punto en lugar de volver a preguntar.
El sistema todavía no se ha lanzado: no hay datos reales que migrar ni que conservar.

### Reglas anteriores que cambian

| Regla anterior | Cómo queda | Punto | Entrega |
| --- | --- | --- | --- |
| Cobro proporcional a mitad de mes (RN-25, HU-34, RN-27, D-03 pasos 2 y 4) | Se elimina: precio fijo. Siguen el IGV incluido, el ajuste con motivo y el redondeo hacia arriba al sol entero, una vez y al final | 10 | 039 |
| Códigos de descuento (RN-12, HU-10, historia 015, permiso `CREAR_CODIGOS_DESCUENTO`) | Se eliminan | 11 | 039 |
| Reporte R9, uso de códigos (033b) | Lista los ajustes de monto | 13 | 039 |
| Ajuste de monto solo del administrador (RN-25, `AJUSTAR_MONTO_COBRO`) | Administrador y secretaria | 13 | 039 |
| Aforo de 20 a 50 por clase (RN-11, HU-02, HU-17, 004, 005; la parte del aforo de D-36) | Cupo por hora de la piscina. RN-10 sigue: varios niveles a la vez, cada clase con su entrenador | 9 | 038 |
| Horario de 08:00 a 20:00 (RN-09) | Según P3 | 9 | 038 |
| «Abrir hoy / Abrir desde…» e inscripción de un solo mes (D-40, puntos 1 y 2) | Se eliminan: cualquier plan futuro y varios meses. Los puntos 4 y 5 (vigencia de las clases) siguen | 6 | 039 |
| Prioridad al renovar, solo el mes siguiente (D-06; D-40, punto 3) | Vale también para meses lejanos | 6 | 039 |
| Contacto de emergencia opcional para todos (D-41, punto 4) | Obligatorio para menores | 4 | 037 |
| Tipo de sangre obligatorio (005) | Opcional | 4 | 037 |
| Una asistencia por día (**RN-16**, D-33) | Varias por día | 15 | 045 |
| Rechazo con la mensualidad vencida (**RN-15**) | Sigue, salvo los alumnos que autorice la secretaria, con tope | 19 | 043 |
| Clases no usadas se pierden y solo el administrador las recupera (RN-23, HU-35) | La secretaria o el administrador las pasan al mes siguiente | 15 | 045 |
| Solo cuadra el efectivo (HU-27; D-39, puntos 4 y 6; spec 030) | Cuadran efectivo, Yape y transferencia. Los demás puntos de D-39 siguen | 17 | 040 |
| El entrenador ve solo a sus alumnos, con ficha médica y teléfonos de emergencia (RN-18, RN-21, 012, 013, 014) | Ve a todos con datos limitados; lo que propone lo aprueba la secretaria | 16 | 041 |
| La secretaria no ve fotos (RN-19, matriz 2.1) | Las ve, para aprobarlas | 16 | 041 |

**No cambian:** el IGV incluido (D-03), el panel del alumno en solo lectura (D-14; descargar sus fotos es lectura), que una
caja cerrada no se reabra (D-39), cada asistencia descuenta una clase (RN-14) y el QR (RN-06). El borrador citaba RN-14
y RN-06 para «una asistencia por día» y «rechazo por vencida»; las reglas correctas son RN-16 y RN-15.

### Parte 1: ingreso e inscripción

1. **Ingreso de la academia:** un botón «Inscripción» abajo, a la altura de «¿Olvidaste tu contraseña?…», que lleva al
   formulario de inscripción de esa academia. Los textos de ayuda no cambian. El ingreso del Superadmin no lo lleva.
2. **Orden de los pasos:** primero el apoderado (si el alumno es menor; normalmente inscribe el papá), luego los datos
   del alumno, la ficha médica, el plan y horario, la foto y el resumen. Desaparece el paso «¿Desde cuándo?».
3. **Título del paso de datos:** «Datos personales del alumno». La ficha del panel del personal no cambia.
4. **Ficha médica:** todo es opcional y el paso se puede saltar; el tipo de sangre queda vacío si no se elige. El
   contacto de emergencia es obligatorio solo para menores de edad y puede ser el mismo apoderado; si un menor salta
   el paso, queda el apoderado. Cambia D-41 punto 4.
5. **Planes en la inscripción:** se muestran todos los planes creados y vigentes, aunque no tengan clases; los
   vencidos y los desactivados no se muestran. Un plan se crea con sus días, sus horas y su monto, y con eso se puede
   elegir y pagar. No se borran las clases ni los horarios que ya existen. Se guarda el día y la hora del
   alumno, y la clase con su entrenador se une sola si existe o cuando se cree **(P4)**.
6. **Inscripción por adelantado y por varios meses:** se puede inscribir en cualquier plan futuro (en enero, a un plan
   de marzo) y pagar uno, varios meses o el año completo en una sola inscripción. Desaparece el botón «Abrir hoy /
   Abrir desde…» del administrador. Los lugares de los alumnos que renuevan se apartan primero, también para meses
   lejanos (D-06) **(P5)**. Cambia D-40 puntos 1 y 2. Los meses son seguidos y como máximo 12; hay un solo
   pago por todos, y se reserva, se confirma o se libera todo junto. Si en uno de los meses no hay cupo, no se
   inscribe en ninguno.
7. **Mes en curso desde el día 15:** desde el 15 (hora de Lima) el mes en curso ya no se puede elegir en línea; solo
   queda comunicarse con la secretaria, con el teléfono de la academia. Del 15 al 21 el mensaje dice «faltan dos
   semanas» y del 22 a fin de mes, «falta una semana». En recepción sí se puede inscribir, al precio completo (punto
   10).
8. **Días y hora:** en el formulario público se eligen primero los días (tantos como las veces por semana del plan) y
   después una sola hora para todos ellos. Una hora llena en cualquiera de los días elegidos se muestra desactivada.
   La secretaria y el administrador, en recepción y en el cambio de horario, sí pueden poner horas distintas por día.
9. **Cupo por hora:** el cupo es de la piscina por hora (por ejemplo, 50 a las 7:00), compartido por todos los niveles
   y todos los planes, igual de lunes a sábado. Lo edita el administrador en una tabla «Cupos por hora» de la
   configuración de la academia. Reemplaza el aforo de cada clase (RN-09 a RN-11). Si se baja por debajo de los
   inscritos, nadie pierde su lugar y no entran nuevos hasta que se libere cupo (como DR-5 de 004). Sigue siendo ruta
   crítica: nunca más inscritos que el cupo, aunque dos personas tomen el último a la vez. Las recuperaciones
   y las asistencias en otro horario ocupan cupo de esa hora, y las clases particulares no: igual que hoy. El
   dashboard y los reportes R4 (034a) y R11 (034b) pasan a medir la ocupación por hora.
10. **Precio fijo:** el precio del plan es el mismo para todos, aunque falten dos días para terminar el mes.
    Desaparece el cobro proporcional (RN-25, HU-34). El precio sigue incluyendo IGV (D-03).
11. **Sin códigos de descuento:** se quitan de todo el sistema (formulario, renovación y pantalla de códigos, historia
    015, también en renovaciones y clases particulares). En el formulario va un comentario: si quieren descuento por
    hermanos, que se comuniquen al número de la academia o se acerquen a ella; ese descuento se arregla en persona y
    el sistema no hace nada más.
12. **Pantalla «Tu solicitud quedó registrada» y seguimiento,** en este orden: un solo botón de WhatsApp arriba (abre
    el chat con el número que configura el administrador, para consultas y para enviar el voucher, como alternativa a
    subirlo en el seguimiento); Yape con su QR y su número; la cuenta bancaria; el monto; la reserva; el código; el
    enlace. El QR de Yape es nuevo: lo sube el administrador en la configuración y también se muestra en recepción.
    Sin WhatsApp configurado, ver P2.

### Parte 2: otras áreas

13. **Descuento manual:** lo aplican en recepción la secretaria o el administrador con un ajuste del monto, con motivo
    y auditoría (`AJUSTAR_MONTO_COBRO` pasa a ADMIN y SECRETARIA). El reporte R9 pasa a listar esos ajustes en vez de
    los usos de códigos. También vale al renovar: hoy el ajuste solo existe para las inscripciones, y sin
    códigos una renovación se quedaría sin descuento. El reporte R13 (034b) sigue siendo solo del
    administrador (D-42): hoy usa ese mismo permiso, así que pasa a tener el suyo.
14. **Edición de datos del alumno:** solo la secretaria y el administrador, de todos los datos (DNI, nombres, fecha de
    nacimiento, contacto, ficha médica, apoderado), con auditoría del valor anterior y el nuevo. El alumno no edita:
    su panel sigue en solo lectura (D-14). Cambiar el DNI cambia también su usuario de ingreso y cierra sus
    sesiones; la contraseña no cambia. Si con la nueva fecha de nacimiento pasa a ser menor, se exigen el apoderado y
    el contacto.
15. **Clases del plan:** el alumno va a su horario; si le faltan clases para completar las del mes, la secretaria le
    asigna clases extra en otros días u horarios (por ejemplo, seguido de lunes a sábado la última semana). Puede
    hacer más de una clase por día. Las que no haga se pierden al terminar el mes, salvo que la secretaria o el
    administrador las pasen al mes siguiente, con auditoría **(P11)**.
16. **Entrenador:** de cualquier alumno ve solo nombre, edad, nivel, enfermedades, alergias, medicamentos, el nombre
    del apoderado y sus fotos y videos aprobados. No ve DNI, celulares, tipo de sangre, dirección, correo ni otros
    datos. Puede proponer cambio de nivel, escribir comentarios y subir fotos y videos de cualquier alumno; todo queda
    pendiente hasta que la secretaria lo confirme, sea su alumno o no **(P6, P7)**. El administrador también
    puede confirmar. Sigue sin poder subirse la foto de un alumno sin autorización de imagen (014). Los videos todavía
    no existen (014b espera al hosting): por ahora, solo fotos.
17. **Cierre de caja:** se declaran el efectivo, el Yape y la transferencia; la caja cuadra solo si cuadran los tres.
    El efectivo se cuenta por denominación (monedas de S/ 0.10, 0.20, 0.50, 1, 2 y 5; billetes de S/ 10, 20, 50, 100 y
    200) y la suma llena el efectivo contado. Se cuenta todo el efectivo, se entrega y se registra el nombre de quien
    lo recibió **(P8)**. Si algo no cuadra, se puede cerrar igual con la diferencia y una observación, como
    hoy. Cada cierre lleva un reporte de lo que entró por Yape, transferencia y efectivo. El monto inicial de la
    siguiente caja lo escribe la secretaria con lo que le entrega el dueño o el administrador.
18. **Eliminar planes:** solo un plan sin alumnos inscritos (creado por error), con confirmación y auditoría. Uno con
    alumnos solo se desactiva, por ejemplo al terminar una promoción.
19. **Asistencia sin pago:** solo para los alumnos que active la secretaria, con un tope que ella pone; el escáner
    deja pasar, la asistencia se cuenta y queda un pendiente para que la secretaria avise a los padres. Qué se cobra
    por esas clases lo decide el dueño fuera del sistema **(P9)**. Para todos los demás sigue el rechazo.
20. **Bloqueo por falta de pago:** desde el día siguiente al último pagado (periodo 01/01–31/01 → desde el 01/02), el
    perfil del alumno muestra «Renueva tu plan o tu cuenta será bloqueada». En los últimos 3 días: «Tu cuenta se
    bloqueará en 3 días. Por favor, cancela tu pago o acércate a la academia». A los 15 días sin pagar, la cuenta se
    bloquea: solo se ve el mensaje para pagar y se puede cambiar la contraseña. Después del pago, la secretaria pulsa
    «Reactivar cuenta», con auditoría. Un alumno con el permiso del punto 19 no se bloquea mientras dure su tope. Los
    avisos salen en el propio perfil (no hay WhatsApp, D-08, ni correo, D-37). Con enero pagado, el conteo va
    del 1 al 15 de febrero, el aviso final sale el 13, 14 y 15 («en 3 días», «en 2 días», «mañana») y la cuenta se
    bloquea el 16 a las 00:00 de Lima. Quien pagó un mes futuro no se bloquea mientras espera a que empiece.
21. **Reporte de inscripciones en línea:** un reporte propio de pagos, solo de las inscripciones en línea pagadas por
    Yape o transferencia, con sus datos, el voucher y la foto, en Excel; solo lo descarga el administrador; por rango
    de fechas si pesa mucho **(P10)**. Sin la ficha médica.
22. **Fotos en el panel del alumno:** el alumno puede descargar cada una de sus fotos y todas de golpe.

### Orden de las entregas

| Entrega | Puntos | Ruta crítica | Notas |
| --- | --- | --- | --- |
| 037 · Lote de ajustes | 1, 3, 4, 11 (comentario), 12, 18, 22 | En parte | [`ajustes.md`](../specs/037-ajustes-inscripcion-y-panel/ajustes.md), en dos PR: 037a (1, 3, 4, 11, 18 y 22) y 037b (12). El apoderado pasa antes de la ficha, porque el punto 4 lo necesita |
| 038 · Cupo por hora y planes en la inscripción | 2, 5, 8, 9 | Sí (aforo) | Al quitar «¿Desde cuándo?», el mes se elige en el paso del plan, con los meses de hoy, hasta la 039. Rehace la ocupación del dashboard, R4 y R11 |
| 039 · Cobro | 6, 7, 10, 11 (quitar códigos), 13 | Sí | Después de la 038: varios meses necesitan el cupo por hora. Rehace R9 y separa el permiso de R13 |
| 040 · Cierre de caja | 17 | Sí | Independiente |
| 041 · Entrenador y aprobaciones | 16 | Sí (permisos y datos sensibles) | Independiente |
| 042 · Edición de datos del alumno | 14 | Sí (datos sensibles, acceso) | Independiente |
| 043 · Pagos pendientes y bloqueo | 19, 20 | Sí (asistencia, autenticación) | Después de la 039: necesita los meses pagados por adelantado |
| 044 · Reporte de inscripciones en línea | 21 | Sí (datos de menores) | Después de la 039: un pago puede ser de varios meses |
| Antes del lanzamiento | 15 y sus avisos | Sí (asistencia) | P11 |

La 038 y la 039 son grandes y pueden partirse en entregas a y b al especificarlas. 040, 041 y 042 se pueden especificar en
paralelo. Las pruebas protegidas que dejan de valer se retiran o reescriben en commits propios «Pruebas protegidas (NNN): …».

### Respuestas de Bryan (22/12/2026)

- **P1.** El botón «Inscripción» es secundario, bajo «¿Todavía no eres alumno?», y el formulario empieza con «¿A quién
  inscribes?».
- **P2.** Sin WhatsApp configurado se usa el teléfono de la academia solo si es un celular; si es un fijo, se muestra el
  teléfono, sin botón.
- **P3.** La piscina puede abrir de 6:00 a 21:00, de lunes a sábado. Una hora sin cupo escrito está cerrada.
- **P4.** Un horario sin clase creada se puede elegir: el alumno asiste normal y sale como «Sin entrenador asignado» hasta que
  el administrador cree la clase de ese nivel, día y hora; entonces queda unido a ella.
- **P5.** Cada alumno con el mes en curso pagado conserva su hora en los meses siguientes en que su plan siga vigente. Si no
  renueva, el día 1 se liberan todos.
- **P6.** La evaluación mensual sigue la misma regla que las fotos: de cualquier alumno y pendiente hasta que se confirme.
- **P7.** Los comentarios confirmados del entrenador los ven el alumno y su apoderado, en su panel, y el personal.
- **P8.** El nombre de quien recibe el dinero es obligatorio para cerrar la caja, también si cierra el administrador.
- **P9.** Las clases a las que asistió sin pagar se descuentan de las clases del mes, si después paga ese mes.
- **P10.** Las imágenes van dentro del Excel, partido por fechas.
- **P11.** Desde la 039, quien se inscribe a fin de mes recibe todas las clases del plan. Las que falten las recupera el
  administrador con las «clases recuperables» que ya existen, y el punto 15 se hace antes del lanzamiento.
- **P12.** Las historias 035 y 036 van después de la 044.
- **P13.** El botón es «Escribir por WhatsApp al {número}» y el mensaje, «Hola, les escribo por la solicitud {código} de
  {nombre}, por {monto}.», con los mismos datos de D-34.

**Respuestas de la 039 (Bryan, 23/12/2026).** Aprobó la [especificación](../specs/039-cobro/spec.md), en tres entregas, y las
propuestas de sus preguntas:

- **039 P-1.** A un alumno con el mes pagado cuyo plan termina se le guarda su hora solo el mes siguiente, para que renueve con otro
  plan. Más adelante, solo si su plan sigue vigente (precisa P5).
- **039 P-2.** Si pagó meses con horas distintas, se le guarda la del último mes pagado.
- **039 P-3.** Se puede inscribir o pagar hasta 12 meses después del mes en curso.
- **039 P-4.** Si se retira con meses pagados, el administrador puede «Liberar meses», con motivo. El sistema no devuelve dinero: una
  devolución se registra como egreso.
- **039 P-5.** Al cambiar la hora, la secretaria elige «Solo este mes» o «Este mes y los siguientes». El nivel pasa solo a los meses
  siguientes.
- **039 P-6.** Sin ninguna clase de su horario por delante, no se puede inscribir en ese mes. Con una, sí, al precio completo.

Con P5, el número de «Días de prioridad» de la D-06 deja de tener efecto y sale de Configuración (039c).

**Respuestas de la 043 (Bryan, 26/12/2026).** Aprobó la [especificación](../specs/043-pagos-pendientes/spec.md), en dos entregas, y las
propuestas de sus preguntas:

- **043 P-1.** Quien solo tiene pagados meses que aún no empiezan sale en una lista aparte de «Mensualidades», «Por empezar».
- **043 P-2.** El tope para asistir sin pagar es una cantidad de clases y vale solo hasta fin de ese mes.
- **043 P-3.** Con un pago en revisión la cuenta no se bloquea. Si se rechaza y ya pasaron los 15 días, se bloquea en ese momento.
- **043 P-4.** El alumno con permiso va a su mismo día y hora, y solo si queda lugar.
- **043 P-5.** El permiso abre una cuenta bloqueada mientras dure; al terminarse, se vuelve a bloquear.
- **043 P-6.** A quien ya asistió ese mes sin pagar sí se le puede cobrar aunque no le quede ninguna clase por delante (precisa la 039 P-6).

**Respuestas de la 044 (Bryan, 26/12/2026).** Aprobó la [especificación](../specs/044-reporte-inscripciones-en-linea/spec.md) y las propuestas de sus preguntas:

- **044 P-1.** También sale quien se inscribió por la página y mandó su voucher por WhatsApp; una columna dice quién lo envió.
- **044 P-2.** Salen solo los datos necesarios: nombre y DNI del alumno, nombre del apoderado, un celular, plan, meses y datos del pago.
- **044 P-3.** Se guarda quién descargó el Excel y cuándo, solo en este reporte.

**Respuestas de la 045 (Bryan, 26/12/2026).** Aprobó la [especificación](../specs/045-clases-extra/spec.md) del punto 15, en dos entregas, y las propuestas de
sus preguntas:

- **045 P-1.** Las clases que se pasan al mes siguiente valen hasta el último día de ese mes (antes, un mes más; reemplaza la DR-2 de la 018).
- **045 P-2.** Con dos clases seguidas se marca una vez en cada una.
- **045 P-3.** Una clase extra es solo en una clase de su nivel que ya tenga entrenador.
- **045 P-4.** El aviso de clases por programar lo ven recepción y también la familia, en su panel.
- **045 O1 (Bryan, 27/12/2026).** Con el plan completo, si a la misma hora hay una clase recuperable y la recuperación de un
  cierre, el escáner usa la recuperable y el alumno entra.
- **045 O2 (Bryan, 27/12/2026).** Lo mismo si a esa hora cae la clase normal de su horario.

## D-44. Cambios del 29/12/2026: marca Mybra Tech, carnets, apariencia por academia y límite de alumnos

**Fecha:** 29/12/2026. Respuestas de Bryan, dadas una sola vez: cada especificación que implemente estos cambios cita
este punto en lugar de volver a preguntar. Lo que sigue abierto está en «Preguntas abiertas». El sistema todavía no se
ha lanzado: no hay datos reales que migrar ni que conservar.

### Reglas anteriores que cambian

| Regla anterior | Cómo queda | Punto |
| --- | --- | --- |
| El producto se llama «AquaGestión» (CLAUDE.md, README, pantallas, Excel, auditoría) | Se llama «Mybra Tech» en todo lo que se ve y en la documentación. Los nombres internos (paquetes `@aquagestion/*`, claves, base de datos, carpetas) no cambian | 1 |
| 035, fuera de alcance: «Foto y carnet en PDF del entrenador» | El entrenador tiene carnet con foto y PDF | 2 |
| D-43 punto 16: todo lo que sube el entrenador espera a la secretaria | Salvo su propia foto de perfil, que no necesita aprobación. Las fotos y videos de alumnos siguen igual | 2 |
| «Teléfono:» en las páginas y el ticket (003, DR-4; 005) | «Contáctanos:» | 3 |
| PDF del carnet: tarjeta horizontal de 85,6 × 54 mm en grises (008a, DR-1) | Tarjeta vertical de 54 × 85,6 mm con el diseño de la pantalla, frente y dorso | 4 |
| Color único para todas las academias; «color por academia, más adelante» (021, DR-3) | El Superadmin elige el color de botones y encabezados de cada academia | 6 |
| Distintivo genérico de olas sin logo de la academia (021, criterio 31) | El símbolo de Mybra Tech | 11 |
| El Superadmin crea, suspende, reactiva academias y gestiona sus administradores (001, 002, D-29) | Además: enlaces, colores, imágenes de fondo y límite de alumnos. Sigue sin ver los datos internos (D-29): del límite solo ve el conteo | 5, 6, 7, 10 |
| Academias sin límite de alumnos | Límite de alumnos activos por academia | 10 |

### Puntos

1. **Marca «Mybra Tech»:** reemplaza a «AquaGestión» en todo lo que se ve (pestaña, encabezados, página de inicio,
   ingreso y encabezado del Superadmin, ingreso de una academia inexistente o suspendida, título del seguimiento, Excel
   exportados, nombre del actor de la auditoría para el Superadmin) y en la documentación del proyecto (CLAUDE.md,
   README, `docs/`, guías). «mybratech» queda reservado como nombre corto, como hoy «aquagestion».
2. **Carnet del entrenador:** con el mismo diseño del carnet del alumno, con «CARNET DE ENTRENADOR»: foto, nombres y
   apellidos, DNI, «Entrenador», academia y QR (el QR sigue sin el DNI dentro). La foto la suben el propio entrenador
   (sin aprobación), la secretaria o el administrador, con archivo o con la cámara, como la del alumno (008b). El
   entrenador ve y descarga el suyo.
3. **«Contáctanos:»** en lugar de «Teléfono:» en todas las pantallas (ingreso, encabezados públicos y del panel, cuenta
   bloqueada) y en el ticket impreso.
4. **Carnet impreso (PDF):** una hoja A4 con el **frente** y el **dorso**, cada uno de 5,4 × 8,6 cm (vertical) con su
   línea de corte, y la instrucción «Recorta por la línea punteada, pega el frente y el dorso, y plastifica». El frente
   lleva el diseño de la pantalla reacomodado para que se lea (encabezado con logo y academia, foto, nombre, DNI, nivel y
   estado, plan, horario, vigencia sin «(no vigente hoy)», QR, «Muestra este QR en la entrada de la piscina» y «QR
   generado el …»; letras de 5 a 9 pt). El dorso lleva el logo de la academia centrado sobre el color del encabezado y
   su nombre; sin logo, solo el frente. Siguen las protecciones del PDF de la 008a (el token solo dentro del QR,
   metadatos sin datos personales, nombre de archivo fijo).
5. **Enlaces de la academia (Superadmin):** al crear una academia, y después con el botón «Enlaces» de cada fila, se ven
   por separado el enlace de **ingreso** (`/a/{nombre corto}/ingresar`) y el de **inscripción**
   (`/a/{nombre corto}/inscripcion`), cada uno con «Copiar» y «Enviar por WhatsApp» (abre WhatsApp con el mensaje ya
   escrito; lo envía la persona, no es un aviso automático, D-08). El mensaje explica que el usuario y la primera
   contraseña del administrador son su DNI y que se le pedirá cambiarla, sin escribir el DNI.
6. **Colores por academia:** solo el Superadmin elige, por academia, el color de los botones (y enlaces y menú activo)
   y el de los encabezados, o los colores por defecto para todas; con vista previa y «Restablecer». Los tonos de hover
   y foco se calculan solos, y no se guarda un color en el que el texto no se lea (contraste de la 021). El fondo no
   cambia. Se aplican en el panel, las páginas públicas y el carnet (pantalla y PDF).
7. **Imágenes de fondo por academia:** solo el Superadmin sube, cambia o quita dos imágenes por academia: una de
   **escritorio** (horizontal, sugerida 1920 × 1080) y una de **celular** (vertical, sugerida 1080 × 1920). Se elige
   por la forma de la pantalla: vertical, la de celular; horizontal, la de escritorio; si se gira, cambia. Con una
   sola, se usa en los dos casos; sin ninguna, fondo liso. Se ven en el ingreso, la inscripción y el seguimiento de esa
   academia, siempre con un velo para que se lean los textos y los formularios. JPG o PNG de hasta 5 MB, reducidas y
   sin datos ocultos (EXIF), en `AlmacenArchivos`. Cada academia solo muestra las suyas.
8. **Datos de pago más grandes** en «Tu solicitud quedó registrada» y en el seguimiento: etiquetas a 18 px, valores a
   20 px en negrita, y el número de Yape, la cuenta y el CCI a 24 px, cada uno con un botón «Copiar». Recepción no
   cambia.
9. **Descargar todos los carnets:** solo la secretaria y el administrador, desde la lista de alumnos. Trae los carnets
   de los **alumnos activos** (con el mes en curso pagado y vigente), aunque les falte la foto («Foto pendiente») u otro
   dato, y los de los **entrenadores**. Hojas A4 con 9 frentes y, en la hoja siguiente, sus 9 dorsos, para imprimir a
   doble cara. Cada descarga queda en la auditoría (junta DNI y fotos, también de menores; Ley 29733).
10. **Límite de alumnos por academia:** solo el Superadmin lo pone y lo cambia (vacío: sin límite). Cuenta **solo los
    alumnos activos**: no cuentan entrenadores, secretarias ni administradores. Al **90 %**, la secretaria y el
    administrador ven un aviso para pedir la ampliación al Superadmin. Al **100 %** se bloquean las inscripciones nuevas
    (en línea y en recepción) **antes de pagar**, nunca un pago ya hecho, hasta que el Superadmin suba el límite; los
    alumnos que ya están siguen igual. La secretaria y el administrador ven siempre su consumo («120 de 150 alumnos
    activos»). El Superadmin solo ve el conteo. Cambios del límite en la auditoría.
11. **Logo de Mybra Tech:** mientras la academia no tenga logo, el símbolo de Mybra Tech va en el cuadro del
    encabezado (donde hoy están las olas), en el ingreso, el panel y el carnet. Con logo de la academia, se ve el suyo y
    «Mybra Tech» aparece debajo del nombre de la academia y al pie de la página; el carnet no lleva Mybra Tech. En las
    pantallas del Superadmin, la página de inicio y el ícono de la pestaña va siempre Mybra Tech. Sin marca de agua ni
    logo de fondo. Bryan entregó el logo en WEBP de 1024 × 1024 con fondo transparente (símbolo «M» en degradado azul a
    verde y el texto «Mybra Tech»); el símbolo va dentro del cuadro blanco del distintivo para que se vea sobre el
    encabezado de color.

### Preguntas abiertas (se preguntan al especificar, en una sola tanda)

- Punto 1: no se cambian el PDF de requerimientos ni su texto extraído (`docs/requerimientos.md`), que son el documento
  original del cliente (propuesta).
- Punto 6: el PDF del cierre de caja y los reportes siguen sin los colores de la academia (propuesta).
- Punto 9: la secretaria y el administrador no tienen carnet (propuesta).
- Punto 11: cómo llega el archivo del logo al repositorio (público). Conviene además una versión SVG.

### Cómo se implementa (propuesta pendiente de aprobación)

Un lote de ajustes (D-38) para lo simple: puntos 1, 3, 5, 8 y 11. Una historia de carnets (2, 4 y 9: QR, fotos, DNI y
permisos), una de apariencia por academia (6 y 7: archivos públicos y aislamiento) y una del límite de alumnos (10:
inscripción, permisos y aislamiento). El límite no depende de las demás y se puede especificar en paralelo.

## D-45. Respuestas a las preguntas abiertas de la D-44

**Fecha:** 29/12/2026. Bryan aprobó las propuestas en una sola tanda. Precisa la D-44.

1. No se cambian el PDF de requerimientos ni `docs/requerimientos.md`: son el documento original del cliente.
2. El PDF del cierre de caja y los reportes siguen sin los colores de la academia.
3. La secretaria y el administrador no tienen carnet.
4. Bryan adjunta el logo de Mybra Tech (y la versión SVG si la tiene) y la sesión lo sube al repositorio.
5. **Alumno activo.** Para la descarga de carnets: con matrícula vigente del mes en curso (America/Lima), aunque su
   clase empiece después; no entran quienes asisten sin pago ni las reservas pendientes. Para el límite: quien tiene
   pagado el mes en curso **o el siguiente**, contado una vez (así el conteo no cae el día 1 hasta que renueven).
6. Para bloquear, las reservas vigentes de personas nuevas cuentan junto con los activos; no se suman en lo que se
   muestra.
7. El límite nunca bloquea a quien ya era alumno (renovación o regreso) ni a quien reintenta un pago rechazado. Se puede
   mostrar un consumo mayor que el límite («152 de 150»).
8. Academia llena: se avisa al abrir el formulario de inscripción y al enviarlo, sin cifras: «Por ahora no recibimos
   inscripciones nuevas. Contáctanos:».
9. El Superadmin puede poner un límite menor que el consumo actual; solo bloquea a los nuevos.
10. Los enlaces tienen mensajes separados: lo de la primera contraseña va solo en el de ingreso (el de inscripción es
    público).
11. Excepción a la 035: el QR del entrenador puede ir dentro de su carnet (pantalla y PDF), visible para el propio
    entrenador, el administrador y la secretaria.
12. La secretaria y el administrador tienen una vista «Carnets de entrenadores» con nombre, DNI, foto y carnet. La foto
    del entrenador la ven solo él, el administrador y la secretaria.
13. «Color de los encabezados»: además del carnet, una franja de ese color en el encabezado del panel y de las páginas
    públicas.

**Orden de entregas aprobado:** 046 (lote de ajustes: puntos 1, 3, 5, 8 y 11 de la D-44), 047 (carnets: 2, 4 y 9), 048
(apariencia por academia: 6 y 7) y 049 (límite de alumnos: 10).


## D-46. Carnet impreso: medidas y dorso

**Fecha:** 30/12/2026. Respuestas de Bryan al aprobar la especificación
[047](../specs/047-carnets/spec.md) (rama `claude/047-carnets`). Precisa la D-44 punto 4.

1. La tarjeta mide 54 × 86 mm.
2. El carnet impreso no lleva «Datos al».
3. Una academia sin logo imprime solo el frente, con el símbolo de Mybra Tech.


## D-47. Límite de alumnos: meses lejanos y reintento de un pago rechazado

**Fecha:** 30/12/2026. Bryan aprobó la especificación [049](../specs/049-limite-alumnos/spec.md) con las propuestas a sus
dos preguntas. Precisa la D-45, puntos 5 y 7.

1. Quien ya pagó solo un mes posterior al siguiente **sí ocupa un lugar** para bloquear inscripciones nuevas, pero no se
   suma en la cifra de consumo que se muestra.
2. «Reintentar un pago rechazado» vale solo sobre **la misma solicitud** (con su enlace o en recepción). Un formulario
   nuevo con el mismo DNI cuenta como persona nueva.


## D-48. Apariencia por academia: franja, colores e imágenes de fondo

**Fecha:** 30/12/2026. Bryan aprobó la especificación [048](../specs/048-apariencia-academia/spec.md) con las propuestas a
sus seis preguntas. Precisa la D-44, puntos 6 y 7, y la D-45, punto 13.

1. La franja del color de encabezados es una banda de 8 px en el borde superior, sin texto, en todas las academias (en aqua
   si no eligieron color).
2. El texto sobre un color es siempre blanco: un color claro que no se lea no se guarda, y se ofrece un tono más oscuro.
3. Los colores por defecto son los de hoy (`#0b7a7e`), fijos en el sistema, sin pantalla para cambiarlos en todas a la vez.
4. En la inscripción y el seguimiento el formulario va sobre un panel liso y la imagen se ve alrededor.
5. Una imagen pequeña o de otra forma se acepta con un aviso; solo se rechaza si mide menos de 100 px por lado.
6. Las barras de progreso, los anillos y el punto de «pendiente» siguen en aqua.
