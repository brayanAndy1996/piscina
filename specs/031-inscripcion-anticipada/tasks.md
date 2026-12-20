# 031 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Las de una entrega se cierran antes de empezar la
siguiente; la 031b empieza con la 031a unida a `main`.

## 031a · Vigencia de las clases

- [x] T1 · test-writer · Revisar qué pruebas protegidas existentes cambian (A1 y A2 ya listadas; buscar comparaciones
  exactas de una clase en 004 y 024, y confirmar que 005, 010d, 010a, 010c, 018b y 020 no cambian). Listar con `grep` los
  `FROM clases` del backend para el revisor. Si aparece A3, parar y pedir aprobación (criterios 1, 3, «Impacto»)
- [x] T2 · test-writer · Commit «Pruebas protegidas (031): A1 y A2» con solo esos dos cambios, después de la aprobación
  de Bryan (criterio 1)
- [x] T3 · test-writer · Pruebas protegidas en rojo: modelo, `CHECK` y trigger como app y como dueño; regla única con
  `TZ=Asia/Tokyo` (criterios 1, 2)
- [x] T4 · test-writer · Pruebas protegidas en rojo: `PATCH` de la vigencia con meses con ocupación y cruces deterministas
  (criterios 4, 5)
- [x] T5 · test-writer · Pruebas protegidas en rojo: formulario, cotización y envío; renovación y horario; pago tras un
  rechazo; agenda y autorización; permisos y aislamiento (criterios 6 a 10)
- [x] T6 · tester · Confirmar que T3 a T5 fallan por la razón esperada
- [x] T7 · backend · Migración `<marca>_vigencia_clases`, `schema.prisma` y `rol-app.mjs` (criterio 1)
- [x] T8 · backend · `clases/dominio/vigencia.ts`, `clases/vigencia.ts` y contratos de clases (criterios 2, 11)
- [x] T9 · backend · Crear, lote, lista y `PATCH` con la vigencia; `mesesConOcupacion` en `matriculas/ocupacion.ts`
  (criterios 3, 4, 5, 10)
- [x] T10 · backend · Filtro y comprobación de vigencia en la inscripción, la renovación, el horario, `pagos/cupo.ts`, la
  agenda y la autorización (criterios 6 a 9)
- [x] T11 · frontend · Formulario y grilla de `/panel/clases` con la vigencia y el 409 nuevo (criterio 12)
- [x] T12 · adversarial · Ataque de la 031a (bordes de mes en Lima, cambio de año, carreras `PATCH` contra cupo, cada
  oferta de clases, aislamiento); registrar en `rondas.md`
- [x] T13 · revisor y tester (a la vez) · Revisión contra la spec (incluida la lista de `FROM clases` de T1); suite
  completa, lint y tipos
- [x] T14 · documentador · `docs/arquitectura.md`, guía de Windows, guía de uso y la nota de la 031 en `specs/backlog.md`
  (criterio 13)

## 031b · Apertura anticipada

- [ ] T15 · test-writer · Pruebas protegidas en rojo: tabla, RLS y privilegios; `GET` y `PUT` de las aperturas;
  permisos y aislamiento (criterios 14, 15, 22, 23)
- [ ] T16 · test-writer · Pruebas protegidas en rojo: meses de inscripción con bordes en Lima; formulario, cotización y
  envío con la apertura; D-06 desde la apertura; último cupo fuera de la ventana (criterios 16 a 19)
- [ ] T17 · test-writer · Pruebas protegidas en rojo: renovación anticipada; pagar con semanas de anticipación, el cierre
  de mes y la asistencia (criterios 20, 21)
- [ ] T18 · tester · Confirmar que T15 a T17 fallan por la razón esperada
- [ ] T19 · backend · Migración `<marca>_aperturas_inscripcion`, `rol-app.mjs` y el sembrador de catálogo (criterio 14)
- [ ] T20 · backend · Dominio de `ventana.ts` (`inicioInscripcionMesSiguiente`, `mesSiguienteAbierto`,
  `mesesPermitidos` con la apertura) y contratos (criterios 16, 24)
- [ ] T21 · backend · Módulo `inscripciones/aperturas/` con `GET` y `PUT` (criterios 15, 22, 23)
- [ ] T22 · backend · Meses de inscripción, formulario, cotización y envío con la apertura; renovación y `fechaOperacion`
  (criterios 16 a 21)
- [ ] T23 · frontend · Sección «Inscripción anticipada» en `/panel/clases` (criterio 25)
- [ ] T24 · frontend · Textos del formulario y la renovación según la API; E2E «abrir enero, inscribir y cobrar»
  (criterio 26)
- [ ] T25 · adversarial · Ataque de la 031b (bordes de la apertura en Lima, apertura de otra academia, D-06 con la
  apertura, último cupo, quitar la apertura en medio de un envío); registrar en `rondas.md`
- [ ] T25 b · test-writer y luego backend · Corrección de M1 (ronda 1 de 031b, decisión de Bryan del 20/12/2026).
  test-writer: confirmar que ninguna prueba protegida de 010a fija el mes por defecto de la oferta sin `mes` (si alguna
  cambia, parar y pedir aprobación) y escribir la prueba protegida en rojo de los casos del criterio 20 b (vencido sin
  diciembre con y sin apertura, con diciembre `VIGENTE` y en verificación, `?mes=` explícito); tester la confirma en rojo.
  backend: en `renovacion.service.ts` (`oferta`), elegir M si está en `mesesPermitidos`, si no M+1 si está permitido, si
  no M, sin tocar `mesesPermitidos`; actualizar el comentario de `obtenerOferta` en
  `frontend/src/modulos/mensualidades/api.ts`. `DialogoRenovar` ya preselecciona `oferta.mes` y no cambia (criterio 20 b)
- [ ] T26 · revisor y tester (a la vez) · Revisión contra la spec; suite completa, lint y tipos
- [ ] T27 · documentador · `docs/arquitectura.md`, guía de Windows («Probar la inscripción anticipada»), guía de uso y
  la nota de la 031 en `specs/backlog.md` (criterio 27)

## Solo ruta crítica

- [x] 031a: pruebas escritas por test-writer y confirmadas en rojo
- [x] 031a: pruebas en verde tras la implementación
- [x] 031a: ataque adversarial sin fallas críticas ni altas abiertas
- [ ] 031b: pruebas escritas por test-writer y confirmadas en rojo
- [ ] 031b: pruebas en verde tras la implementación
- [ ] 031b: ataque adversarial sin fallas críticas ni altas abiertas
