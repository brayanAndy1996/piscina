# 038 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la 037 y la 034b en `main` y con P-1 y P-2 respondidas.

## 038a · Día y hora del alumno

- [x] T1 · test-writer · Utilidades: sembrar `matricula_horarios` a partir de los ids de clase de hoy. Commit propio (criterio 5)
- [x] T2 · test-writer · Protegidas que cambian en la 038a, por carpeta y con su motivo: listas exactas, modelos de asistencia y
  faltas, trigger de 031a, clase inactiva sin sesión, horas y domingo (criterios 1, 6, 14)
- [x] T3 · test-writer · Protegidas nuevas en rojo (criterios 1 a 8, 10 a 14)
- [x] T4 · test-writer · Confirmado: las nuevas fallan por la razón esperada
- [x] T5 · backend · Contratos de horas y días, migración 1, `schema.prisma`, `PRIVILEGIOS_APP`, `rol-app.mjs` (criterios 1, 2, 6, 14)
- [x] T6 · backend · Escrituras: inscripción, renovación, horario y nivel guardan día, hora y nivel (criterios 5, 13)
- [x] T7 · backend · Ocupación por clase con la vista, clases y vigencia, entrenador, carnet, seguimiento, mensualidades, lista,
  dashboard, R4, R5 y R7 (criterios 3 a 5, 11, 12)
- [x] T8 · backend · Marcado, posterior, otro horario, faltas, cierres, recuperaciones y agenda (criterios 7 a 10); semilla
  y siembra de carga (`backend/carga/`)
- [x] T9 · frontend · Horas y días en los formularios; «Sin entrenador asignado» donde el id o el entrenador es `null` (criterios 7,
  10, 12, 15)
- [x] Ataque adversarial de la 038a (`rondas.md`, máximo 3 rondas), revisor y tester a la vez
- [x] documentador · Criterio 15 y cierre

## 038b · Cupo por hora

- [x] T10 · test-writer · Protegidas que se retiran o reescriben, un commit por grupo de la tabla de `spec.md`; utilidades con
  cupos por hora y traducción a `horario`
- [x] T11 · test-writer · Protegidas nuevas en rojo: tabla, rutas, permisos, bloqueo, ocupación y prioridad (criterios 16 a 22)
- [x] T12 · test-writer · Protegidas nuevas en rojo: contratos, vías, último cupo por pares y orden de bloqueos (criterios 23 a 34) y
  lecturas (35 a 37, 39)
- [x] T13 · tester · Confirma el rojo
- [x] T14 · backend · Migración 2, `cupos-por-hora.ts`, `GET` y `PUT`, `bloquearHorasParaCupo`, conteos y prioridad por hora
  (criterios 16 a 22, 34)
- [x] T15 · backend · Inscripción, solicitudes, pagos, renovación, horario y nivel con `horario` (criterios 23 a 28)
- [x] T16 · backend · Agenda, otro horario, recuperación de cierre y clases sin aforo; se borra `bloquearClasesParaCupo`
  (criterios 29 a 33)
- [x] T17 · backend · Dashboard, R4, R11, ocupación de la semana y lista por hora, con Excel y PDF; semilla y carga (criterios 35 a
  39, 43)
- [x] T18 · frontend · «Cupos por hora», grilla de clases, dashboard, reportes y lista (criterios 35 a 41)
- [ ] T19 · frontend · Paso del plan con días y hora; «Renovar», «Cambiar horario» y «Cambiar nivel» (criterio 42). backend · Corrida
  de carga de la 026 con cupos por hora
- [ ] Ataque adversarial de la 038b (máximo 3 rondas), revisor y tester a la vez
- [ ] documentador · Criterio 43 y cierre

## 038c · Formulario

- [ ] T20 · test-writer · Protegidas: las que fijan la forma de los planes públicos y las nuevas de los criterios 44 y 46 (API), en
  rojo; tester las confirma
- [ ] T21 · backend · `planes[].meses` y `vigenciaInicio` (criterio 44)
- [ ] T22 · frontend · «¿A quién inscribes?», orden, coherencia, mes en el plan, planes desactivados, errores y borrador versión 3
  (criterios 45 a 50)
- [ ] T23 · frontend · E2E (criterio 51)
- [ ] Ataque adversarial de la 038c, revisor y tester a la vez
- [ ] documentador · Criterio 52, y la nota de la historia en `specs/backlog.md` cuando esté libre

## Solo ruta crítica (en cada entrega)

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
