# 040 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la spec aprobada. No espera a la 038 ni a la
039.

## Pruebas primero

- [x] T1 · test-writer · Utilidades: `cuerpoCierre`, `filaCierreValida`, `cerrarCajaDePrueba`, el sembrador de `cierres_caja` y los
  modelos de historial, resumen del día y R3. Commit propio (criterios 1, 6, 18, 20)
- [x] T2 · test-writer · Protegidas que cambian por el cierre, según la tabla de `spec.md`, con su motivo. Commit propio (criterios 2, 3,
  6 a 9, 11, 17 a 20)
- [x] T3 · test-writer · Protegidas que cambian por el múltiplo de 0.10. Commit propio
  (criterio 15)
- [x] T4 · test-writer · Nuevas en rojo: modelo y migración con cierres existentes, suma y diferencias, entrada, quién recibió,
  observación por método (criterios 1 a 5, 7 a 9, 16)
- [x] T5 · test-writer · Nuevas en rojo: carrera con la aprobación de un Yape, doble clic, permisos y aislamiento, método equivocado,
  auditoría y registro técnico (criterios 10 a 14)
- [x] T6 · test-writer · Nuevas en rojo: la misma caja en el detalle, el historial, el resumen, el PDF y R3; R1, R2 y dashboard
  iguales (criterios 17 a 21)
- [x] T7 · tester · Confirma que las nuevas fallan por la razón esperada

## Implementación

- [x] T8 · backend · Contratos: denominaciones, `sumarDesglose`, esquemas del cierre, `MIXTO`, montos en efectivo (criterios 4, 7, 8, 15)
- [x] T9 · backend · Migración y `schema.prisma` (criterios 1 a 3)
- [x] T10 · backend · `calcularDiferencias`, `cerrar`, clave, auditoría e interfaces de egreso y ajuste (criterios 5 a 16)
- [x] T11 · backend · Lecturas con la función común, resumen del día, R3 con su exportación y PDF del cierre (criterios 17 a 21)
- [x] T12 · backend · Semilla y carga (criterio 28)
- [x] T13 · frontend · `ConteoDeEfectivo` y `DialogoCierre` (criterios 22 a 24)
- [x] T14 · frontend · Resultado, detalle, historial, «Cajas del día», R3, apertura y mensajes del 0.10 (criterios 25 y 26)
- [x] T15 · frontend · E2E, también a 360 px y solo con teclado; `caja`, `caja-historial`, `caja-por-turnos` (esta, por test-writer),
  `cajas-del-dia` y las capturas (criterio 27)

## Cierre

- [x] Ataque adversarial (`rondas.md`, máximo 3 rondas): total falso del cliente, `MIXTO` que se muestra como «Cuadra», aprobación de
  Yape durante el cierre, clave repetida con otro desglose, céntimos por las cuatro entradas, cierre de otra persona u otra academia
- [ ] revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] documentador · Criterio 28 y cierre; `docs/arquitectura.md`, `README.md` y `specs/backlog.md`, cuando estén libres

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas abiertas
