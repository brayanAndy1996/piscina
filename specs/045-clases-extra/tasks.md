# 045 · Tareas

Cada tarea indica su rol y los criterios que cubre. La 045a empieza con la 044 en `main` y con P-2 y P-3 respondidas. La 045b empieza con la 045a en `main` y con P-1 y P-4 respondidas.

## 045a · Clases extra y varias por día

- [ ] T1 · test-writer · Protegidas que cambian, según la tabla de `spec.md`, con su motivo en la cabecera. Commit propio (criterios 1, 2, 12, 13, 18, 22)
- [ ] T2 · test-writer · Nuevas en rojo: modelo, como app y como dueño (criterios 1 a 3)
- [ ] T3 · test-writer · Nuevas en rojo: cuántas faltan, asignar, orden, bordes, cupo, último lugar, cambiar y quitar (criterios 4 a 10)
- [ ] T4 · test-writer · Nuevas en rojo: qué escaneo cuenta, dos seguidas, reintentos, completar el plan, faltas, registro posterior y otro horario (criterios 11 a 18)
- [ ] T5 · test-writer · Nuevas en rojo: permisos, aislamiento, idempotencia, auditoría, cierres, horario y nivel (criterios 19 a 22)
- [ ] T6 · tester · Confirma que fallan por la razón esperada
- [ ] T7 · backend · Contratos, las dos migraciones y `schema.prisma` (criterios 1 a 3)
- [ ] T8 · backend · Dominio puro con unitarias, `leerClasesDelMes`, ocupación por rango de días, ficha, oferta y el `POST` (criterios 4 a 10, 19 a 21)
- [ ] T9 · backend · Marcado, registro posterior, faltas, completar el plan y otro horario (criterios 11 a 18)
- [ ] T10 · backend · Cierres, cambio de horario y de nivel, agenda de recuperables, asistencia del mes, paneles y reportes (criterios 22, 23)
- [ ] T11 · frontend · «Clases del mes» en la ficha, escáner, «Autorizar otra clase» y panel del alumno, con pruebas de componentes (criterio 24)
- [ ] T12 · frontend · E2E y su siembra, que no dependan del día ni de la hora en que corren (criterio 24)
- [ ] T13 · backend · Semilla y medición del marcado y de la oferta con la carga de la 026 (criterio 24)
- [ ] T14 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - pasar del plan o del cupo asignando, moviendo y marcando a la vez;
  - una lectura que cuenta para otra clase, o que descuenta dos: 18:59:59.999 y 19:00, reintentos y otra zona horaria;
  - fin de mes: extra del 31, espera que cruza la medianoche, falta registrada el día 1;
  - una extra que sobrevive a un cierre, a un cambio de horario o al completar el plan, o que toma lugar sin servir;
  - otro horario, recuperación de cierre, recuperable y extra el mismo día, a la misma hora y a horas distintas;
  - ids de B, de otro alumno o de una agendada de la 018; claves mezcladas
- [ ] T15 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T16 · documentador · Criterio 24, `CLAUDE.md`, requerimientos y cierre

## 045b · Pase al mes siguiente y avisos

- [ ] T17 · test-writer · Protegidas que cambian. Commit propio (criterios 25, 27)
- [ ] T18 · test-writer · Nuevas en rojo: quién pasa, cuántas, una sola vez, hasta cuándo, sin mensualidad, dos bolsas y auditoría (criterios 25 a 30)
- [ ] T19 · test-writer · Nuevas en rojo: acceso y aislamiento de las dos lecturas nuevas (criterios 31, 32)
- [ ] T20 · tester · Confirma el rojo
- [ ] T21 · backend · Permiso, fecha límite, «Clases por completar» y el aviso del alumno (criterios 25 a 32)
- [ ] T22 · frontend · Menú y página, «Pasar clases de…» y aviso en el panel, con pruebas de componentes (criterio 33)
- [ ] T23 · frontend y backend · E2E, semilla y medición de la lista con la carga de la 026 (criterios 31, 34)
- [ ] T24 · adversarial · Máximo 3 rondas. Atacar:
  - pasar dos veces, más de las no usadas o lo que ya se había pasado;
  - bordes del día 1 y del último día del mes, antes y después del cierre de mes;
  - usar una clase pasada como del plan, o al revés; con la cuenta bloqueada o con permiso sin pago;
  - datos de otro alumno o de B en las listas y en el aviso
- [ ] T25 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T26 · documentador · Criterio 34, requerimientos y cierre

## Solo ruta crítica (en cada entrega)

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
