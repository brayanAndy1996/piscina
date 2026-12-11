# 026 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Historia no crítica: sin pruebas protegidas ni ataque
adversarial (pasos 4 y 6 del flujo). La revisión (revisor y tester a la vez) y el cierre siguen el flujo de `CLAUDE.md`
en cada entrega. Herramienta: k6 (DR-1).

## 026a · Base de carga, siembra, lanzador, escenario de QR e informe

- [ ] T1 · backend · Comprobación previa: instalar k6 en la nube (con `carga:instalar-k6` o a mano), fijar la versión
      1.x en DT-12, y comprobar `localIPs` sobre `127.0.0.0/8` en Linux y la cookie `Secure` mandada a mano. Informar al
      orquestador de lo encontrado (Windows lo comprueba T12). (criterios 10, 29; DT-5, DT-6, DT-12)
- [ ] T2 · backend · `scripts/carga/lib/guardas.mjs` con sus pruebas unitarias: base dedicada, servidor permitido,
      confirmación, `NODE_ENV`, datos ajenos (la parte pura) y mensajes sin URL ni clave. (1 a 5, 7, 54)
- [ ] T3 · backend · `.gitignore` (`resultados-carga/`, `.herramientas/`), `.env.example` (`DATABASE_URL_CARGA` y
      `CARGA_HOSTS_PERMITIDOS`, comentadas), comandos en `package.json`, `backend/tsconfig.json`, `vitest.config.mts` y el
      bloque de ESLint para k6. (7, 22, 54; DT-13)
- [ ] T4 · backend · `carga:instalar-k6` y `lib/k6.mjs`: elegir el archivo por sistema y arquitectura, SHA-256,
      descompresión con JavaScript puro en `.herramientas/k6/`, detección en `PATH` y versión mínima; pruebas unitarias de
      la elección del archivo y la suma. (29, 54; DT-12)
- [ ] T5 · backend · `carga:preparar`: recrear, migrar y comprobar el rol, reutilizando `crear-bases.mjs` y `prisma.mjs`.
      (5, 6, 22)
- [ ] T6 · backend · `backend/carga/generador.ts` con sus pruebas: PRNG, reparto, nombres y apellidos por academia, DNIs
      repetidos entre `carga-1` y `carga-2`, horario sin pasar el aforo, franja pico e historia. (12 a 18, 54)
- [ ] T7 · backend · `backend/carga/sembrar.ts`: escritura por lotes con el contexto de cada academia, un solo hash,
      manifiesto y resumen; medir el tiempo. (11 a 15, 19, 21)
- [ ] T8 · backend · `backend/carga/verificar-aislamiento.ts`. (20)
- [ ] T9 · backend · `carga:correr`: guardas, hora válida, compilación, API de carga con el medidor, espera de salud,
      muestreo de PostgreSQL, k6, cierre ordenado sin procesos sueltos y código de salida. (4, 9, 22 a 25, 28, 30)
- [ ] T10 · backend · k6: `lib/sesion.js`, `lib/manifiesto.js`, `lib/metas.js` con `metas.json`, `lib/aislamiento.js` y
      `qr.js` con `qr-nominal`, `qr-pico` y `qr-spike`; verificación posterior de escrituras. (10, 31, 40 a 43; DT-15)
- [ ] T11 · backend · `informe.mjs`: resumen de k6, medidor y muestreo → `informe.md` e `informe.json`, veredictos,
      hallazgos y comprobación de que no salen datos prohibidos; pruebas unitarias. (26 a 28, 52, 54)
- [ ] T12 · tester · En la nube: `qr-nominal`, `qr-pico` y `qr-spike` en horario de clases de Lima, más una corrida corta de
      `GET /api/salud` frente a `GET /api/sesion` (costo de la RLS, parte de 45); suite unitaria, lint y tipos. Preparar las
      instrucciones para que Bryan corra `qr-pico` en Windows, y anotar si `localIPs` funciona allí. (21, 31, 42, 43, 45, 51)
- [ ] T13 · documentador · `docs/guia-carga.md` (instalación de k6 en Windows con winget o choco, en Mac con brew, en
      Linux o con `carga:instalar-k6`; preparar, correr, leer el informe y reportar un hallazgo); informe versionado de la
      026a en `informes/`; marcar tareas. (50, 56)

## 026b · Resto de escenarios, riesgos y recomendación de hosting

- [ ] T14 · backend · `backend/carga/imagenes.ts`: las tres imágenes de P-8, deterministas y aceptadas por la API. (39)
- [ ] T15 · backend · `cobros.js`: caja, renovación en efectivo, comprobante, aprobación y rechazo; cuadre de la caja al
      final. (32, 40, 41)
- [ ] T16 · backend · `inscripciones.js`: formulario completo, foto y comprobante desde IPs distintas; renovación tardía y,
      si la ventana está abierta, del mes siguiente. (33, 40, 44)
- [ ] T17 · backend · `subidas.js` con goteo de QR e ingresos; parámetro `--hilos`. (34, 47, 48)
- [ ] T18 · backend · `paneles.js` (alumno y entrenador). (35, 40)
- [ ] T19 · backend · `ingreso.js` y `misma-ip.js`. (36, 44, 48)
- [ ] T20 · backend · `backend/carga/medir-tareas.ts` y la opción `--mes-anterior-abierto` de la siembra. (37, 46)
- [ ] T21 · backend · `mixto.js` con `mixto-pico`, `resistencia` y `estres`; barrido de `--pool` 5, 10 y 20. (38, 45)
- [ ] T22 · backend · `lib/dimensionamiento.mjs` con pruebas y la sección «Dimensionamiento» del informe. (49, 54)
- [ ] T23 · backend · `.github/workflows/carga.yml`, solo `workflow_dispatch` (si P-6 es sí). (55)
- [ ] T24 · tester · En la nube: todos los escenarios de la 026b, la corrida extra de 3 academias (P-4) y el informe
      consolidado con hallazgos; suite unitaria, lint y tipos. (32 a 49, 52)
- [ ] T25 · tester · Instrucciones y acompañamiento para que Bryan corra `qr-pico` y `mixto-pico` en Windows con Docker.
      (51)
- [ ] T26 · documentador · Informes versionados de la 026b (nube y Windows), guía actualizada, lista de hallazgos para el
      orquestador; marcar tareas. (50, 52, 56)

## 026c · Repetición con la 021, la 022 y la 023 en `main`

- [ ] T27 · backend · Ajustar los escenarios a las rutas o respuestas que hayan cambiado esas historias (sin cambiar las
      metas). (53)
- [ ] T28 · tester · Repetir `qr-pico`, `mixto-pico`, `subidas` y `estres` con la misma semilla y parámetros; informe
      comparativo con las diferencias de más del 20 %. (53)
- [ ] T29 · documentador · Informe versionado de la 026c y recomendación actualizada si cambia; hallazgos nuevos para el
      orquestador. (49, 50, 52, 53)

## Al cerrar cada entrega (orquestador)

- [ ] Comprobar con `git diff main` que no cambió `backend/src/`, el esquema, las migraciones, los contratos ni la web
      (criterio 8).
- [ ] Abrir una historia por cada hallazgo crítico o alto y anotar los medios y bajos como deuda en la nota de la 026
      (criterio 52). Un `cruce_academia` mayor que 0 se lleva a Bryan antes de seguir.
