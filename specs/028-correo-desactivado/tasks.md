# 028 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Una sola entrega (un PR). Sin ruta crítica: no hay
pruebas protegidas antes del código ni ataque adversarial; cada tarea lleva sus pruebas no protegidas.

## Implementación

- [ ] T1 · backend · Entorno: `CORREO_PROVEEDOR`, `VALORES_DE_CORREO_PROVEEDOR`, `CorreoProveedor`, valor por defecto con
  `NODE_ENV=test` y prohibición de `simulado` en producción; exportarlos en `entorno/index.ts`. Pruebas en
  `entorno/entorno-correo.test.ts` (valores, recorte, mayúsculas, blancos, valor inválido sin repetirlo, `test`,
  `production`, explícito que manda) y actualizar el `toEqual` de `entorno.test.ts` (criterios 1 a 3, 17; DT-2 a DT-4).
- [ ] T2 · backend · `EnviadorCorreoDesactivado`, `correoActivo` y `CorreoModule.registrar(entorno)`; `app.module.ts` usa
  `CorreoModule.registrar(entorno)`; `correo/index.ts` suma la clase nueva sin quitar nada. Pruebas unitarias: el
  `Proxy` que lanza y el registro espía; qué clase se inyecta con cada valor (criterios 4 a 6; DT-1, DT-7, DT-8).
- [ ] T3 · backend · Contrato `estadoCorreoSchema` y `EstadoCorreo` en `packages/contratos/src/correo.ts` e `index.ts`,
  con su prueba (criterio 10).
- [ ] T4 · backend · `EstadoCorreoController` (`GET /api/salud/correo`) en `salud.module.ts`, con `correoActivo` y
  `no-store` (criterio 9; DT-5, DT-9).
- [ ] T5 · backend · Pruebas de integración no protegidas en `backend/test/integracion/correo/` contra PostgreSQL real:
  - `estado.test.ts`: la ruta con `ninguno` y `simulado`, sin sesión, con cookies de academia y de plataforma, cuerpo
    exacto, `no-store`, `POST` 404 (criterio 9);
  - `desactivado.test.ts`: con `CORREO_PROVEEDOR=ninguno`, el enviador inyectado es `EnviadorCorreoDesactivado`;
    inscripción con correo del alumno y del apoderado, aprobar y rechazar un comprobante y cobrar en efectivo responden
    como hoy y dejan la base igual; el registro a nivel `trace` no menciona plantillas, "Correo simulado", los correos,
    el token ni el enlace (criterios 7 y 8);
  - `reemplazo.test.ts`: con `CORREO_PROVEEDOR=ninguno` y un enviador de prueba por `overrideProvider`, la inscripción le
    entrega el mismo `SEGUIMIENTO_SOLICITUD` de hoy (criterio 6).

  Mientras se trabaja, ejecutar solo `correo/`, `inscripciones/correo*.test.ts` y `entorno/`.
- [ ] T6 · frontend · `useCorreoActivo` en `frontend/src/lib/correo.ts`; `PasoDatos.tsx` (ayuda solo con el correo
  activo) y `DialogoRechazarPago.tsx` (textos del criterio 13, con el valor provisional de P1 si Bryan no responde otra
  cosa). Pruebas de componentes: activo, apagado, 404, 500, cuerpo inválido y cargando, en el paso de datos y en el
  diálogo (inscripción, renovación y clase particular); una sola petición por carga; un 401 de la consulta no cierra la
  sesión (criterios 11 a 13; DT-6).
- [ ] T7 · frontend · `e2e/playwright.config.ts`: `CORREO_PROVEEDOR: 'ninguno'` en el entorno de la API; comprobar que la
  E2E de diseño del paso de datos y del diálogo de rechazo sigue pasando con axe (DT-10; riesgo del `aria-describedby`).

## Revisión y cierre

- [ ] T8 · revisor y tester (a la vez) · Antes, el orquestador revisa con `git diff` que ningún commit tocó pruebas ni
  utilidades protegidas (criterio 17). Revisión contra la spec, con la búsqueda de textos que prometan un correo
  (criterio 14); suite completa, lint y verificación de tipos (todos los criterios).
- [ ] T9 · documentador · `.env.example` (criterio 15); guía local, guía de uso, `README.md` y `docs/arquitectura.md`
  (criterio 16); marcar las tareas; nota de la 028 en `specs/backlog.md`.
