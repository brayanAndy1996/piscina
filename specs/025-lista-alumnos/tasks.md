# 025 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Dos entregas (dos PR): la 025b empieza con la 025a
unida. Ninguna tarea empieza antes de que Bryan apruebe la spec y responda P-1 a P-6.

## Entrega 025a · Lista con filtros y acciones (criterios 1 a 24)

### Pruebas protegidas (antes del código)

- [x] T1 · test-writer · Prueba protegida de contratos `packages/contratos/src/lista-alumnos-protegido.test.ts`, cargando
  el módulo como `montos-aforo-protegido.test.ts` de la 004 (falla en rojo por la ausencia del esquema y no por
  compilación): claves exactas de `alumnoDeLaListaSchema` y `listaAlumnosSchema` (rechaza `dni`, `fechaNacimiento`,
  `apoderado`, `fichaMedica`, `edad`); `consultaListaAlumnosSchema` estricto (rechaza `academiaId`, `dni`, `porPagina`),
  `pagina` de 1 a 10 000 (criterios 4, 8 y 14).
- [x] T2 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/lista-alumnos/`, contra PostgreSQL
  real y solo con el contrato público:
  - `permisos.test.ts`: los cuatro roles, sin sesión, cookie del Superadmin, cambio de clave, academia suspendida, sesión
    invalidada, alumno con cuerpo inválido (403 antes del 400), métodos y `HEAD` (criterio 1);
  - `aislamiento.test.ts`: casos a a e del criterio 3, con la persona P en A y en B (D-28);
  - `datos-sensibles.test.ts`: los textos únicos sembrados del criterio 4, también buscando por el DNI; claves exactas;
  - `solo-lectura.test.ts`: tablas sin cambios, sin auditoría y el texto buscado ausente del registro capturado, también
    con un 400 (criterio 5);
  - `poblacion.test.ts`: nunca un `CLIENTE` (pendiente, en verificación, rechazado, cancelado), ni por DNI ni por nombre;
    aparece al confirmarse su pago (criterio 6).
- [x] T3 · test-writer · Cambio en la prueba protegida de la 011
  (`backend/test/integracion/panel-alumno/inventario-de-escrituras.test.ts`): sumar `POST /api/alumnos/lista` a
  `PERMITIDAS_AL_ALUMNO` y al caso que la pide con la sesión del alumno (403, sin cambios en las tablas). Solo si Bryan
  aprobó P-6; si no, se omite y el especificador ajusta los criterios 1 y 2 (criterio 2).
- [x] T4 · tester · Confirmar que T1 a T3 fallan por la razón esperada (la ruta o el esquema no existen; la 011 falla
  porque la ruta todavía no está). Commit «Pruebas protegidas (025a): lista de alumnos (en rojo)».

### Implementación

- [x] T5 · backend · Contratos de la 025a en `packages/contratos/src/lista-alumnos.ts` e `index.ts`, con pruebas no
  protegidas de los casos de 400 de los criterios 11 a 14 (criterios 4, 8, 11 a 14; DT-6).
- [x] T6 · backend · Mover `normalizarPalabra` y `escaparParaLike` a `backend/src/comun/busqueda/normalizar.ts`,
  reexportadas desde `busqueda-solicitudes.ts`; las pruebas de la 023b pasan sin tocarlas (DT-5).
- [x] T7 · backend · `alumnos/dominio/lista.ts` (puro) con pruebas unitarias: coincidencia por nombre (tildes, NFD,
  mayúsculas, comodines, más de 5 palabras), filtros, `SIN_MENSUALIDAD`, orden con `Intl.Collator('es')` y página
  (criterios 7, 8, 11 a 14; DT-3, DT-4, DT-18).
- [x] T8 · backend · `ListaDeAlumnosService` y `@Post('lista')` en `alumnos.controller.ts` (alcance antes del cuerpo,
  `RepeatableRead`, `coincide_dni` en SQL, estado con `elegirMensualidades`, `listaAlumnosSchema.parse`) (criterios 1, 3
  a 6, 9, 10; DT-1, DT-2, DT-5).
- [x] T9 · backend · Pruebas de integración no protegidas en `backend/test/integracion/lista-alumnos/api.test.ts`: orden
  (7), paginación con 121 alumnos (8), estado frente a `GET /api/mensualidades` (9), bordes de Lima con `TZ=Asia/Tokyo`
  (10), filtros y combinaciones (11 a 14), medición con 3 000 alumnos (riesgo de DT-3). Correr solo `lista-alumnos/`,
  `carnet/` y `panel-alumno/inventario-de-escrituras.test.ts` mientras se trabaja.
- [x] T10 · frontend · `componentes/MenuDeAcciones.tsx` con su prueba (teclado, Escape, clic fuera, foco de vuelta) y la
  extracción de «Cambiar horario» de `SeccionMensualidad.tsx` a un componente reutilizable sin cambiar lo que dibuja
  (criterios 18, 19; DT-12).
- [x] T11 · frontend · `alumnos/api.ts` y `hooks.ts` (`useListaAlumnos`), `PaginaAlumnos.tsx`, `FiltrosDeLaLista.tsx`,
  `FilaDeAlumno.tsx`: búsqueda, filtros en la dirección (sin el texto), página, avisos y nombres accesibles del criterio 15
  (criterios 15 a 17, 21; DT-11, DT-15).
- [x] T12 · frontend · `AccionesDeLaFila.tsx` y `DialogosDeLaFila.tsx` con los cinco diálogos y los enlaces a secciones
  según permisos; `id` estables y desplazamiento al `#` en `PaginaCarnetAlumno.tsx` y sus secciones; enlace «← Volver a la
  lista de alumnos» (criterios 18 a 20; DT-13, DT-14).
- [x] T13 · frontend · Pruebas de componentes (`Lista.test.tsx`, ajustes en `Alumnos.test.tsx`) de los criterios 15 a 21;
  ajustar `e2e/pruebas/diseno.spec.ts` y `e2e/capturas/pantallas.ts` sin quitar lo que comprueban; correr la E2E
  protegida `e2e/pruebas/yape-recepcion.spec.ts` (criterios 15, 22).
- [x] T14 · frontend · E2E `e2e/pruebas/lista-alumnos.spec.ts` (criterio 23).

### Ataque, revisión y cierre

- [x] T15 · adversarial · Ataque de los criterios 1 a 6: roles y sesiones (Superadmin, alumno con cuerpos raros,
  entrenador), ids y `academiaId` de otra academia, DNI de la persona en dos academias, comodines y textos en NFD,
  páginas extremas, claves de más, búsqueda del DNI de un cliente, el texto en el registro. Máximo 3 rondas (D-31);
  `rondas.md`.
- [ ] T16 · revisor y tester (a la vez) · Antes, el orquestador revisa con `git diff` que ningún commit de implementación
  tocó las pruebas protegidas (el único cambio permitido en la de la 011 es el de T3, en el commit en rojo). Revisión
  contra la spec y las convenciones; suite completa, lint, formato y tipos (criterios 1 a 24).
- [x] T17 · documentador · Guía de uso, guía local y `docs/arquitectura.md` (criterio 24); marcar las tareas; nota de la
  025 en `specs/backlog.md`.

## Entrega 025b · Vista por clase y asistencia del día del entrenador (criterios 25 a 40)

### Pruebas protegidas (antes del código)

- [ ] T18 · test-writer · Prueba protegida de contratos (mismo archivo de T1, sección 025b): `claseId` y `mes` (y `mes`
  sin `claseId`, 400), claves exactas de `clasesDeLaListaSchema` y `asistenciaDeHoySchema` (`horaLlegada` nula si y solo
  si no es `PUNTUAL` ni `TARDE`) (criterios 25, 27, 29, 33).
- [ ] T19 · test-writer · Pruebas protegidas de integración:
  - `backend/test/integracion/lista-alumnos/por-clase.test.ts`: población (pagados, reserva de 24 horas, Yape en
    verificación, cliente, inactivo; no cancelada, vencida, de otro mes, agendada ni autorizada), `total` igual al de
    `GET /api/alumnos/clases` (criterio 25); bordes de la reserva y del mes con `TZ=Asia/Tokyo` (criterio 26); clase de B,
    inexistente e inactiva, cuerpos idénticos (criterio 28);
  - `backend/test/integracion/panel-entrenador/asistencia-de-hoy.test.ts`: permisos e ids ignorados (criterio 32);
    contenido, misma población que `GET /api/mi-horario`, falta cubierta, asistencia en otra clase (criterio 33); E1 y
    E2, reasignación, persona en dos academias, RLS (criterio 34); rutas del personal en 403 y solo lectura (criterio 35).
- [ ] T20 · tester · Confirmar que T18 y T19 fallan por la razón esperada. Commit «Pruebas protegidas (025b): alumnos de
  una clase y asistencia de hoy (en rojo)».

### Implementación

- [ ] T21 · backend · Contratos de la 025b (`claseId`, `mes`, `clasesDeLaListaSchema`, `asistenciaDeHoySchema`) con
  pruebas no protegidas (criterios 25, 27, 29, 33).
- [ ] T22 · backend · `leerMatriculasQueOcupan` en `matriculas/ocupacion.ts` compartiendo el fragmento SQL con
  `contarMatriculasQueOcupan` (las pruebas de la 005, 018b y 020 pasan sin tocarlas); rama con clase en
  `ListaDeAlumnosService`; `ClasesDeLaListaService` y `@Get('clases')` (criterios 25 a 29; DT-7, DT-8).
- [ ] T23 · backend · `AsistenciaDeHoyService` y `@Get('asistencia-de-hoy')` en `mi-horario.controller.ts` (criterios 32
  a 37; DT-9, DT-10).
- [ ] T24 · backend · Pruebas de integración no protegidas: filtros con la clase (27), `GET /api/alumnos/clases` (29),
  bordes de Lima del entrenador (36), `GET /api/mi-horario` intacto (37). Correr solo `lista-alumnos/`,
  `panel-entrenador/`, `planes-clases/` y `ocupacion` mientras se trabaja.
- [ ] T25 · frontend · Filtro «Clase», cabecera, «Mes en curso / Mes siguiente», insignia «Pago pendiente» y filas de
  cliente en `/panel/alumnos` (criterio 30; P-1).
- [ ] T26 · frontend · «Ver alumnos (N)» en `GrillaSemanal.tsx` (fuera del botón) y el texto de ayuda de P-3 en
  `PaginaClases.tsx`; las pruebas de `Clases.test.tsx` y la E2E de diseño de Clases siguen pasando (criterio 31).
- [ ] T27 · frontend · `useAsistenciaDeHoy` y la asistencia en `ListaDeLaClase.tsx` para las clases de hoy (en «Hoy» y en
  «Semana»), «Actualizar» y el aviso de error; comentario de DR-7 actualizado (criterio 38; P-5).
- [ ] T28 · frontend · Pruebas de componentes de los criterios 30, 31 y 38 y la E2E del criterio 39 (con la semilla de
  la inscripción con Yape en verificación).

### Ataque, revisión y cierre

- [ ] T29 · adversarial · Ataque de los criterios 25, 26, 28 y 32 a 35: reservas en el instante de vencer, Yape aprobado
  o rechazado entre dos lecturas, cambio de mes y diciembre a enero, `claseId` de otra academia o de otro entrenador,
  entrenador con ids en la dirección o en cabeceras, alumno en clases de dos entrenadores, reasignación, la clase de 19:00
  a 20:00 y el domingo a medianoche. Máximo 3 rondas (D-31); `rondas.md`.
- [ ] T30 · revisor y tester (a la vez) · `git diff` de protegidas antes; revisión; suite completa, lint, formato y tipos
  (criterios 25 a 40).
- [ ] T31 · documentador · Guía de uso, guía local y `docs/arquitectura.md` (criterio 40; DR-7 de 012 cambiada por P16);
  marcar las tareas; nota de la 025 en `specs/backlog.md`.

## Solo ruta crítica

- [x] 025a: pruebas escritas por test-writer y confirmadas en rojo (T1 a T4)
- [x] 025a: pruebas en verde tras la implementación
- [x] 025a: ataque adversarial sin fallas críticas ni altas abiertas (T15)
- [ ] 025b: pruebas escritas por test-writer y confirmadas en rojo (T18 a T20)
- [ ] 025b: pruebas en verde tras la implementación
- [ ] 025b: ataque adversarial sin fallas críticas ni altas abiertas (T29)
