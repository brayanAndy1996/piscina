# 028 · Correo desactivado hasta tener proveedor

- **Historias y requerimientos:** HU-01 (el formulario pide el correo), HU-08 y HU-09 (verificación del comprobante,
  aprobación y rechazo con motivo), D-05 (enlace de seguimiento), D-08 (sin WhatsApp automático), D-19 (sin proveedor de
  correo), D-21 (hosting por decidir), D-34 (el comprobante llega por WhatsApp), D-31 (economía de la entrega) y
  **D-37** (decisión de Bryan del 11/12/2026, que esta historia aplica; texto propuesto en el informe al orquestador).
- **Decisiones anteriores que se respetan:** DT-8 de 005 (el registro técnico nunca lleva el destinatario, el enlace ni
  el token), criterios 27, 51, 52 y 57 de 005 (correo después de confirmar, sin esperar, una vez por destinatario),
  criterio 51 de 007 (`PAGO_CONFIRMADO` y `PAGO_RECHAZADO`), criterio 15 de 010a (`RENOVACION_CONFIRMADA` y
  `RENOVACION_RECHAZADA`), criterio 30 de 023b (datos de pago en `SEGUIMIENTO_SOLICITUD`) y la regla de `TAREAS_PROGRAMADAS`
  (009b) como modelo de variable de entorno con valores cerrados.
- **Ruta crítica:** no. Motivo en "Clasificación de ruta crítica".
- **Estado:** borrador (11/12/2026).

## Objetivo

Hoy no hay proveedor de correo (D-19) y el envío es un simulacro que solo escribe una línea en el registro técnico, pero
la web promete correos que nunca llegan ("en el correo que le enviamos", "ahí te llega el enlace"). Con esta historia el
correo queda **apagado por defecto**: el servidor no intenta ningún envío y la web no promete correos. Se enciende por
configuración (`CORREO_PROVEEDOR` en el `.env` del servidor) cuando exista un proveedor, sin tocar la lógica de qué se
envía y cuándo, que se conserva entera.

## Clasificación de ruta crítica

Ningún criterio es de ruta crítica; la historia se salta las pruebas protegidas (paso 4) y el ataque adversarial (paso 6).
Los criterios llevan _(prueba obligatoria)_ y los escribe quien implementa.

- **No toca la lógica de pagos, inscripción ni verificación.** Los servicios (`inscripciones.service.ts`,
  `pagos/avisos.ts`, `verificacion.service.ts`, `cobros.service.ts`) no cambian: el interruptor solo elige qué
  implementación de `EnviadorCorreo` se inyecta (DT-1). El correo ya sale después de confirmar y sin esperar
  (`enviarSinEsperar`), así que ninguna respuesta depende de él; lo fijan pruebas protegidas de 005, 007 y 010a, que siguen
  intactas (criterio 17).
- **No puede filtrar datos.** La implementación nueva no hace nada: no registra, no guarda y no lee el mensaje
  (criterio 4). La simulada, que sí registra, no cambia y sigue fijada por los criterios 27 y 57 f de 005.
- **La ruta nueva no lleva datos de ninguna academia ni de ninguna persona:** responde un solo booleano de la instalación
  (criterio 9). No cambia la protección de rutas ni la matriz de permisos.

Si el orquestador prefiere tratar los criterios 4, 7 y 8 como críticos, son los candidatos naturales: no cambian las
respuestas y nada sale ni se registra con el correo apagado.

## Definiciones

- **Proveedor de correo:** el valor de `CORREO_PROVEEDOR` ya validado. Hoy: `ninguno` o `simulado`. Una historia futura
  sumará el del proveedor real (pregunta P2).
- **Correo apagado:** proveedor `ninguno`. **Correo activo:** cualquier otro valor (hoy, solo `simulado`, que existe solo
  en desarrollo y pruebas, criterio 3).
- **Enviador inyectado:** el proveedor del token `ENVIADOR_CORREO` (P7 de 005) que reciben los servicios.
- **Texto que promete un correo:** un texto visible de la web que dice o da a entender que la persona recibe, recibió o
  recibirá un correo del sistema.

## Criterios de aceptación

### A. Servidor: el interruptor

1. **La variable `CORREO_PROVEEDOR`.** `validarEntorno` lee `CORREO_PROVEEDOR` (recortada) y la deja en el campo
   `CORREO_PROVEEDOR` del entorno validado, con el texto exacto `ninguno` o `simulado`. Ausente o en blanco, vale
   `ninguno` (salvo el criterio 2). Cualquier otro valor (`Simulado`, `si`, `true`, `smtp`, `nada`) impide arrancar con un
   `ErrorEntorno` cuyo problema nombra `CORREO_PROVEEDOR` y no repite el valor: "La variable CORREO_PROVEEDOR debe ser
   ninguno o simulado.". Sigue las reglas de `TAREAS_PROGRAMADAS` (009b). _(prueba obligatoria)_ (D-37)
2. **En las pruebas, el simulado.** Con `NODE_ENV=test` y `CORREO_PROVEEDOR` ausente o en blanco, vale `simulado`, así el
   entorno de pruebas (`crearEntornoDePruebas`, que fija `NODE_ENV=test`) conserva el comportamiento de hoy sin tocar
   pruebas protegidas (DT-3). Un valor explícito manda siempre: `NODE_ENV=test` con `CORREO_PROVEEDOR=ninguno` vale
   `ninguno`. Con `NODE_ENV` ausente, `development` o `production`, el valor por defecto es `ninguno`. _(prueba obligatoria)_
3. **El simulado no va a producción.** Con `NODE_ENV=production` y `CORREO_PROVEEDOR=simulado`, la API no arranca:
   `ErrorEntorno` con el problema "La variable CORREO_PROVEEDOR no puede ser simulado en producción." (sin el valor de
   ninguna otra variable). Con `NODE_ENV=production` y la variable ausente, arranca con `ninguno`. _(prueba obligatoria)_
   (DT-4)
4. **Con `ninguno`, nada sale ni se registra.** El enviador inyectado es `EnviadorCorreoDesactivado`
   (`infraestructura/correo/`), que implementa `EnviadorCorreo` así: `enviar(mensaje)` devuelve una promesa ya resuelta,
   **no lee ninguna propiedad del mensaje**, no escribe en el registro técnico, no guarda nada y no abre conexiones. Prueba
   unitaria: con un mensaje que es un `Proxy` que lanza al leer cualquier propiedad, `enviar` resuelve sin lanzar; con un
   registro espía, no hay ninguna llamada. _(prueba obligatoria)_ (D-37)
5. **Con `simulado`, lo de hoy.** El enviador inyectado es `EnviadorCorreoSimulado`, sin cambios: una línea `info` con
   `academiaId` y `plantilla` por envío, nunca el destinatario, el enlace ni el token (criterios 27 y 57 f de 005, DT-8
   de 005). _(prueba obligatoria; la cubren las pruebas protegidas de 005 sin tocarlas)_
6. **La lógica de qué se envía y cuándo no cambia.** `inscripciones.service.ts`, `pagos/avisos.ts`,
   `verificacion.service.ts`, `cobros.service.ts` y `enviar-sin-esperar.ts` no cambian su comportamiento: siguen armando
   los mismos mensajes (plantillas `SEGUIMIENTO_SOLICITUD`, `PAGO_CONFIRMADO`, `PAGO_RECHAZADO`, `RENOVACION_CONFIRMADA` y
   `RENOVACION_RECHAZADA`, con sus `datos`) después de confirmar y los entregan al enviador inyectado. El interruptor solo
   decide cuál se inyecta (DT-1). Un enviador de prueba puesto con `overrideProvider(ENVIADOR_CORREO)` reemplaza al del
   interruptor en cualquier modo: con `CORREO_PROVEEDOR=ninguno` y un enviador de prueba, una inscripción con correo le
   entrega el mismo `SEGUIMIENTO_SOLICITUD` que hoy. `PlantillaDeCorreo`, `MensajeDeCorreo` y `ENVIADOR_CORREO` no
   cambian, y `infraestructura/correo/index.ts` sigue exportando `CorreoModule`, `ENVIADOR_CORREO`,
   `EnviadorCorreoSimulado`, `enviarSinEsperar` y `tipoDeError`, y suma `EnviadorCorreoDesactivado`. _(prueba
   obligatoria)_ (D-37)
7. **Las respuestas no cambian.** Con `CORREO_PROVEEDOR=ninguno`, sin reemplazar el enviador, contra PostgreSQL real:
   - a) `POST /api/a/{nombreCorto}/inscripcion` con correo del alumno y del apoderado responde 201 con el mismo cuerpo que
     hoy (`RespuestaInscripcionCreada`: código, token y enlace incluidos);
   - b) aprobar y rechazar un comprobante pendiente en la bandeja (`PagoConfirmado` / rechazo de 007b) responden como hoy;
   - c) el cobro en efectivo de una solicitud (007a) responde como hoy.

   Status, forma del cuerpo y efectos en la base (solicitud, pago, caja, cuenta y carnet) son los mismos que con
   `simulado`. _(prueba obligatoria)_ (D-37)
8. **Con `ninguno`, el registro técnico no menciona el correo.** En las peticiones del criterio 7, con el registro al
   nivel `trace` en memoria, ninguna línea contiene una plantilla (`SEGUIMIENTO_SOLICITUD`, `PAGO_CONFIRMADO`,
   `PAGO_RECHAZADO`), el texto "Correo simulado", los correos del formulario, el token ni el enlace de seguimiento.
   _(prueba obligatoria)_ (D-37, DT-8 de 005)

### B. Lo que la web necesita saber

9. **`GET /api/salud/correo`.** Ruta pública, sin sesión y sin academia, bajo el prefijo `/api/salud` (que ya no es ruta de
   academia, spec 002), así que no cambia `rutas-de-academia.ts` ni la protección de prefijos. Responde **200** con
   `estadoCorreoSchema`: exactamente `{ "activo": true }` si el proveedor no es `ninguno` y `{ "activo": false }` si lo es.
   `Cache-Control: no-store`. No lee la base (responde 200 aunque `GET /api/salud` responda 503), no lee cookies ni
   cabeceras, y nunca devuelve el nombre del proveedor, credenciales, remitentes ni otra variable. Con una cookie de academia
   o de la plataforma responde lo mismo. `GET /api/salud` no cambia. _(prueba obligatoria)_ (D-37, DT-5)
10. **Contrato compartido.** `packages/contratos/src/correo.ts` exporta `estadoCorreoSchema = z.strictObject({ activo:
    z.boolean() })` y el tipo `EstadoCorreo`, desde `index.ts`. Rechaza una clave de más (`proveedor`), `activo` que no sea
    booleano (`"true"`, `1`, `null`) y la falta de `activo`. _(prueba obligatoria)_

### C. Web

11. **`useCorreoActivo()`.** Un hook compartido (`frontend/src/lib/correo.ts`) pide `GET /api/salud/correo` con
    `estadoCorreoSchema` y devuelve `true` **solo** si la respuesta es 200, cumple el esquema y trae `activo: true`.
    Mientras carga, ante cualquier error (red, 401, 404, 500) o un cuerpo que no cumple el esquema, devuelve `false`: ante
    la duda no se promete un correo (DT-6). Se pide una vez por carga de la página (`staleTime: Infinity`, sin reintentos)
    y un error de esta consulta no dispara el manejo de sesión perdida (`useAlPerderSesion`) ni muestra alertas.
    _(prueba obligatoria, de componentes)_
12. **El formulario de inscripción.** Los campos "Correo (opcional)" (paso de datos) y "Correo del apoderado (opcional)"
    (paso del apoderado) se mantienen con su etiqueta, su validación y su envío en el cuerpo, como hoy (D-37). La ayuda del
    campo del alumno, "Si lo escribes, ahí te llega el enlace para seguir tu solicitud.", se muestra solo con
    `useCorreoActivo()` en `true`; con el correo apagado el campo no lleva ayuda. El campo del apoderado no tiene ayuda hoy
    y no la suma. _(prueba obligatoria, de componentes)_ (D-37)
13. **Rechazar un pago.** En `DialogoRechazarPago.tsx`, el texto explicativo depende de `useCorreoActivo()`:
    - inscripción, activo (como hoy): "El cliente verá este motivo en su seguimiento y en el correo que le enviamos. Se
      libera el cupo, y puede enviar otro comprobante mientras el mes siga abierto.";
    - inscripción, apagado: "El cliente verá este motivo en su seguimiento. Se libera el cupo, y puede enviar otro
      comprobante mientras el mes siga abierto.";
    - renovación, activo (como hoy): "La renovación queda cancelada y se libera el cupo. El motivo va en el correo que le
      enviamos al alumno (y a su apoderado, si es menor), y se puede registrar otra renovación del mismo mes.";
    - renovación, apagado: el texto de la pregunta P1 (provisional: "La renovación queda cancelada y se libera el cupo, y
      se puede registrar otra renovación del mismo mes.");
    - clase particular: sin cambios en los dos estados ("… No se envía ningún correo.").

    El resto del diálogo (motivo, botones, errores, doble envío) no cambia y el rechazo no espera a la consulta del estado.
    _(prueba obligatoria, de componentes)_ (D-37)
14. **Ningún otro texto promete un correo.** Fuera de los criterios 12 y 13, ninguna pantalla de `frontend/src` muestra un
    texto que prometa un correo, con el correo activo o apagado. Hoy no hay otros (búsqueda en `frontend/src`,
    `packages/contratos` y los mensajes del backend, 11/12/2026); los comentarios del código no cuentan. _(verificación del
    revisor)_

### D. Configuración y documentación

15. **`.env.example`.** Un bloque nuevo "Historia 028 (correo)", con la línea **comentada** `# CORREO_PROVEEDOR=ninguno`
    (como `TAREAS_PROGRAMADAS`; una línea activa cambiaría lo que leen `npm run env:completar` y sus pruebas) y un
    comentario que explica: que hoy no se envían correos; los valores `ninguno` (por defecto) y `simulado` (solo
    desarrollo, registra una línea por envío sin datos personales, prohibido en producción); que en las pruebas vale
    `simulado`; que se activará con el proveedor real (P2); y que cambiarla exige reiniciar la API. _(verificación del
    revisor)_
16. **Guías.** _(verificación del revisor)_
    - `docs/guia-local-windows.md`: sección "Después de traer la historia 028" y una sección "El correo
      (CORREO_PROVEEDOR)" como la de `ALMACEN_DIRECTORIO`; los pasos que hoy dicen que llega o se simula un correo
      ("Probar la inscripción pública", "Lo que ve la persona al confirmarse", "Probar la renovación de la mensualidad")
      dicen que con el valor por defecto no sale ni se registra ningún correo, y cómo verlo en desarrollo con `simulado`.
    - `docs/guia-de-uso/index.html`: donde dice que llega un correo (consejo del campo "Correo (opcional)", datos de pago,
      seguimiento con el enlace, tabla de rechazos de "Pagos por verificar"), aclara que **por ahora el sistema no envía
      correos**, que el correo que se escribe se guarda para cuando se active, y que lo activa quien administra la
      plataforma, sin que la academia haga nada.
    - `README.md`: una entrada de la 028 en "Qué está construido", y las líneas que dicen "en desarrollo el correo es
      simulado" o "recibe un correo" se ajustan a lo mismo.
    - `docs/arquitectura.md`: la sección "Correo" (interruptor, `EnviadorCorreoDesactivado`, `GET /api/salud/correo`), el
      árbol de carpetas y la lista de variables de entorno.

### E. Lo que ya existe

17. **Pruebas protegidas intactas.** Ningún commit de la 028 modifica una prueba protegida ni una utilidad protegida
    (`backend/test/utilidades/aplicacion.ts`, `inscripciones.ts`, `inscripciones-ronda1.ts`, `escenario-carnet.ts` y las
    demás con cabecera `// spec: … (pruebas protegidas)`), y todas pasan. Las que tocan el correo y por qué siguen igual
    están en `plan.md`, "Pruebas protegidas afectadas". Las no protegidas que fijan la forma exacta del entorno
    (`backend/src/infraestructura/entorno/entorno.test.ts`, el `toEqual` de `validarEntorno(BASE)`) se actualizan sumando
    `CORREO_PROVEEDOR: 'ninguno'`, sin quitar nada. _(verificación del orquestador con `git diff` y del tester con la suite
    completa)_

## Casos límite

- **`CORREO_PROVEEDOR=" simulado "`:** se recorta y vale `simulado`. **`SIMULADO` o `Ninguno`:** no arranca (valores
  exactos, como `TAREAS_PROGRAMADAS`).
- **`NODE_ENV=test` y `CORREO_PROVEEDOR=ninguno`:** `ninguno` (criterio 2); es lo que usan las pruebas nuevas de los
  criterios 7 y 8.
- **`NODE_ENV` con un valor no válido:** ya lo rechaza `validarEntorno`; el valor por defecto se calcula como si no
  estuviera (`ninguno`).
- **`NODE_ENV=production` y `simulado`:** no arranca (criterio 3). **`NODE_ENV` ausente y `simulado`:** arranca (desarrollo).
- **Una prueba que reemplaza `ENVIADOR_CORREO`:** recibe los mensajes en cualquier modo (criterio 6).
- **Inscripción sin correo:** no hay destinatarios, nada cambia en ningún modo (criterio 27 de 005).
- **`GET /api/salud/correo/`** (barra final) y `HEAD`: como el `GET` (reglas de Express). **`POST /api/salud/correo`:**
  404, como cualquier ruta inexistente. **Base caída:** 200 igual (criterio 9).
- **El administrador cambia la variable con la API encendida:** no se ve hasta reiniciar la API; la web lo ve al recargar
  la página.
- **La consulta del estado tarda o falla en la web:** no se muestra la promesa (criterio 11); el formulario y el diálogo
  funcionan igual.
- **E2E:** la API de Playwright corre con `CORREO_PROVEEDOR=ninguno` fijo (DT-10): las pantallas se ven como en producción.

## Reglas de negocio aplicables

- **D-37 (Bryan, 11/12/2026):** sin proveedor, el correo queda desactivado y oculto; no se intenta ningún envío; se activa
  en producción por configuración (variable de entorno en `.env`); se conserva la lógica de qué se envía y cuándo; la web
  no promete correos mientras esté apagado; los campos de correo del formulario se mantienen.
- **D-19:** el correo pasa por la interfaz `EnviadorCorreo`; el proveedor real se agrega sin tocar el resto. D-37 la
  cambia: el simulado ya no es el envío por defecto.
- **D-34:** el comprobante del Yape llega por WhatsApp; por eso el correo no es crítico.
- **D-05 y DT-8 de 005:** el enlace de seguimiento es una credencial; nunca se registra.
- **RNF-05, Ley 29733:** los correos son datos personales; con el correo apagado no salen ni se registran.

## Contrato

### Ruta

| Método y ruta | Permiso | Entrada | Éxito | Errores |
| --- | --- | --- | --- | --- |
| `GET /api/salud/correo` | ninguno (pública) | ninguna | 200 `EstadoCorreo` | ninguno propio |

`Cache-Control: no-store`. Sin sesión, sin academia y sin base de datos.

### Esquema compartido (`packages/contratos/src/correo.ts`)

- `estadoCorreoSchema`: estricto, `{ activo: boolean }`. Tipo `EstadoCorreo`. Exportado en `index.ts`.

### Entorno

- `CORREO_PROVEEDOR`: `ninguno` (por defecto) o `simulado` (por defecto con `NODE_ENV=test`; prohibido con
  `NODE_ENV=production`). Campo `CORREO_PROVEEDOR` del tipo `Entorno`, con `VALORES_DE_CORREO_PROVEEDOR` y el tipo
  `CorreoProveedor`, como `TAREAS_PROGRAMADAS`.

### Interfaces internas del backend

- `EnviadorCorreoDesactivado implements EnviadorCorreo` (criterio 4).
- `CorreoModule.registrar(entorno)`: módulo global que registra `ENVIADOR_CORREO` con `useClass` según el proveedor
  (criterio 6, DT-1).
- `correoActivo(entorno): boolean` (pura): `entorno.CORREO_PROVEEDOR !== 'ninguno'`. La usa la ruta del criterio 9.

### Auditoría, eventos y códigos de error

Ninguno nuevo.

## Cambios al modelo de datos

Ninguno. Sin migraciones; los correos de `alumnos` y `apoderados` se siguen guardando como hoy.

## Fuera de alcance

- **El adaptador del proveedor real** (SMTP o un servicio), sus credenciales, el remitente por academia y el texto de las
  plantillas: llegan con la historia que elija el proveedor (P2, D-19, D-21).
- Reenviar correos que no salieron mientras estaba apagado, una cola de envíos o un registro de entregas.
- Recuperar la contraseña por correo, enviar el comprobante SUNAT por correo (D-09) o cualquier aviso nuevo.
- Quitar los campos de correo del formulario (D-37 los mantiene).
- Un interruptor por academia: es de la instalación.

## Impacto en especificaciones anteriores

- **005 (criterio 27, DT-8, P7):** el simulado deja de ser el enviador por defecto; sigue igual en desarrollo con
  `simulado` y en las pruebas (criterio 2). La interfaz y el token no cambian.
- **005, 007 (criterio 51), 010a (criterio 15), 023b (criterio 30):** la lógica de los correos se conserva; solo salen
  con un proveedor activo.
- **003 y 005 (`GET /api/a/{nombreCorto}`):** no cambia (lo fija el criterio 21 de 003 con un `toEqual`).
- **002 (rutas de academia):** no cambia; `/api/salud/*` ya era pública.
- **007b (criterio 49, web del rechazo):** el texto del diálogo depende del estado del correo (criterio 13). Las pruebas
  de componentes no protegidas que buscan "El cliente verá este motivo" y "La renovación queda cancelada y se libera el
  cupo" siguen encontrando esos textos en los dos estados.
- **005 (web del paso de datos):** la ayuda del correo depende del estado (criterio 12).

## Riesgos aceptados

- **Con el correo apagado, nadie recibe nada:** ni el enlace de seguimiento, ni el aviso del pago confirmado (con la
  indicación de entrar con el DNI), ni el motivo de un rechazo. Lo mitigan la pantalla de confirmación con el código y el
  enlace (D-19), el seguimiento con el código y el DNI, el WhatsApp de la academia (D-34) y la recepción. El caso sin
  salida es el motivo de una renovación rechazada (P1).
- **`activo: true` con `simulado`:** en desarrollo la web promete correos que el simulado no envía. Solo pasa en
  desarrollo y pruebas (criterio 3).
- **El valor por defecto depende de `NODE_ENV=test`** (DT-3): una instalación con `NODE_ENV=test` por error usaría el
  simulado y la web prometería correos. Es una configuración equivocada que ya cambia otras cosas (registro técnico).
- **La ruta pública revela si la instalación envía correos.** No es un dato sensible ni de ninguna academia.

## Decisiones

- **D-37 de Bryan (11/12/2026):** ver "Reglas de negocio aplicables". Es el punto de partida de esta spec.
- **Decisiones técnicas propuestas (DT-1 a DT-10):** en `plan.md`, con la alternativa descartada de cada una.

## Preguntas abiertas

- **P1. Renovación rechazada con el correo apagado.** Hoy el motivo de una renovación rechazada solo le llega al alumno
  por correo: no aparece en su panel. Con el correo apagado, nadie se lo dice. **Propuesta:** el texto del diálogo, con el
  correo apagado, dice "La renovación queda cancelada y se libera el cupo. Avísale al alumno el motivo. Se puede registrar
  otra renovación del mismo mes." Mostrar el motivo en el panel del alumno sería otra historia. **Valor provisional**
  (no bloquea): quitar solo la frase del correo, "La renovación queda cancelada y se libera el cupo, y se puede registrar
  otra renovación del mismo mes."
- **P2. "Activarlo sin tocar código".** Hoy no existe ningún adaptador de proveedor real, solo el simulado. El
  interruptor de esta historia permite encender el correo por configuración, pero solo cuando exista ese adaptador.
  **Propuesta:** la historia que elija el proveedor (con el hosting, D-21) agrega su adaptador, un valor nuevo de
  `CORREO_PROVEEDOR` (por ejemplo `smtp`) y sus variables (servidor, usuario, clave, remitente), y escribe el texto de
  las cinco plantillas; desde ahí, activarlo en producción es solo cambiar el `.env` y reiniciar. **Valor provisional:**
  esta historia deja solo `ninguno` y `simulado`.
