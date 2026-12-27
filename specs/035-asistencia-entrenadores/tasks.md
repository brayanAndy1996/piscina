# 035 · Tareas

Cada tarea indica su rol y los criterios que cubre. La 035a empieza con la 045b en `main` y con las respuestas de Bryan a P-1 a P-7 pasadas a `spec.md`. La 035b empieza con la 035a en `main`.

## 035a · Marcar

- [x] T1 · test-writer · Protegidas que cambian: privilegios (dos listas) y sembradores, con su motivo en la cabecera. Commit propio (criterio 1)
- [x] T2 · test-writer · Nuevas en rojo: modelo como app y como dueño, QR, «Mi QR» y regenerar (criterios 1 a 5)
- [x] T3 · test-writer · Nuevas en rojo: las dos rutas del escáner, ventana y bordes, seguidas, separadas, orden, reintentos y carreras (criterios 6 a 12)
- [x] T4 · test-writer · Nuevas en rojo: a mano, plazo, reemplazo, falta, cambios de clase y anulación (criterios 13 a 19)
- [x] T5 · test-writer · Nuevas en rojo: permisos y aislamiento (criterio 20)
- [x] T6 · tester · Confirma que fallan por la razón esperada
- [x] T7 · backend · Contratos, migración, `schema.prisma` y privilegios (criterios 1, 2)
- [x] T8 · backend · Dominio puro con unitarias: bloque, seguidas, decisión y estado (criterios 7 a 10, 21)
- [x] T9 · backend · QR al crear la cuenta, «Mi QR» y regenerar (criterios 3 a 5)
- [x] T10 · backend · Marcado por QR y a mano, reemplazo y anulación (criterios 6 a 16, 19, 20)
- [x] T11 · backend · Pendientes en la tarea `faltas` y antes de cambiar una clase o desactivar a un entrenador (criterios 8, 17, 18)
- [x] T12 · backend · El día, `HEAD`, semilla y medición con la carga de la 026 (criterios 20 a 22)
- [x] T13 · frontend · Escáner, pestaña «Entrenadores» con sus diálogos y tarjeta «Mi QR», con pruebas de componentes (criterio 22)
- [x] T14 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - QR de otra academia, regenerado, de un alumno, de un inactivo o leído mientras se regenera;
  - bordes de la ventana, de la tolerancia y del fin de clase, con otra zona horaria y a medianoche;
  - bloques: hueco, particular, cierre, reemplazo y anulación en medio; una marca que sigue valiendo cuando no debe;
  - una falta a quien sí vino, dos asistencias en una clase o una falta que desaparece al reasignar o desactivar;
  - lectura, registro a mano, reemplazo, anulación, cierre y tarea a la vez; doble clic;
  - un entrenador que se marca solo o ve el QR de otro; ids de B; el motivo o el token donde no deben salir
- [ ] T15 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [x] T16 · documentador · Arquitectura, guías, HU-16, sección 9 y cierre (criterio 22)

## 035b · Consultar

- [ ] T17 · test-writer · Protegida que cambia: la lista de reportes de cada rol. Commit propio (criterio 23)
- [ ] T18 · test-writer · Nuevas en rojo: acceso, aislamiento y datos de R6, cuadre y «Mi asistencia» (criterios 23, 24, 26, 28)
- [ ] T19 · tester · Confirma el rojo
- [ ] T20 · backend · R6 en JSON, Excel y PDF, con sus pruebas, y «Mi asistencia» (criterios 23 a 28)
- [ ] T21 · frontend · R6 en «Reportes» y «Mi asistencia», con pruebas de componentes (criterio 29)
- [ ] T22 · frontend · E2E y su siembra (criterio 30)
- [ ] T23 · backend · Medición de R6 de 12 meses con la carga de la 026 (criterio 27)
- [ ] T24 · adversarial · Máximo 3 rondas. Atacar:
  - R6 o sus archivos con el rol equivocado, con un cambio de rol o una desactivación durante la espera, o con ids de B;
  - cifras que no cuadran con el día o con «Mi asistencia»: anuladas, cubiertas, reemplazadas, cerradas, en curso y clases reasignadas;
  - datos de otro entrenador, motivos o DNI en la respuesta, el archivo o su nombre
- [ ] T25 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T26 · documentador · Criterio 31 y cierre

## Solo ruta crítica (en cada entrega)

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
