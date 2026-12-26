# 044 · Tareas

Cada tarea indica su rol y los criterios que cubre. Una sola entrega, con un PR. Empieza con la 039c en `main` y con P-1 a P-3 respondidas; no depende de la 043.

- [ ] T1 · test-writer · Protegidas que cambian (`opciones` y `permisos-033b`), con su motivo en la cabecera. Commit propio (criterio 4)
- [ ] T2 · test-writer · Nuevas en rojo: permisos, sesión con el turno, dos academias y transacción con la academia cambiada (criterios 1 a 3)
- [ ] T3 · test-writer · Nuevas en rojo: la tabla de casos, fecha y bordes de Lima, varios meses y cuadre con R1, R2 y R8 (criterios 5 a 8)
- [ ] T4 · test-writer · Nuevas en rojo: datos exactos en la respuesta y dentro del `.xlsx`, cada imagen con su alumno, partes, cola, descarga cortada y auditoría (criterios 10 a 14)
- [ ] T5 · tester · Confirma que fallan por la razón esperada
- [ ] T6 · backend · Contratos, lectura en `caja`, dominio puro (totales y `partirPorFechas`, con unitarias), servicio, ruta JSON y `opciones` (criterios 1, 3 a 10, 12)
- [ ] T7 · backend · Celdas con imagen, `preparar` y `antesDeEntregar`, cola propia, documento, ruta `/xlsx` y auditoría (criterios 2, 11 a 15)
- [ ] T8 · backend · Medición con 200 inscripciones y vouchers de 2 000 píxeles; el resultado va a `plan.md` (criterio 17)
- [ ] T9 · frontend · Catálogo, resultado, botones por parte y avisos, con pruebas de componentes (criterio 16)
- [ ] T10 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - una fila, una foto o un voucher de otra academia o de otro alumno;
  - datos de más en la respuesta o dentro del `.xlsx` descomprimido;
  - un pago rechazado, repetido, de una renovación o registrado por recepción que se cuela, o uno que falta;
  - 200 y 201, el cambio de mes y una parte que repite o salta un día;
  - una descarga lenta que deja sin reportes a otra academia, o cortada a la mitad;
  - un archivo entregado sin su auditoría
- [ ] T11 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T12 · documentador · Criterio 18 y cierre

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
