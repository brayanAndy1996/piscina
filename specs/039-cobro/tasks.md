# 039 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la 038c en `main` (con su E2E, T23 de la 038) y con P-1 a P-6
respondidas. La 039b empieza con la 039a en `main`; la 039c, con la 039b en `main`.

## 039a · Precio fijo y descuento manual

- [x] T1 · test-writer · Se retiran las pruebas de códigos de descuento y de cobro proporcional, un commit por grupo de la tabla de
  `spec.md`, con su motivo (criterios 1, 4, 7)
- [x] T2 · test-writer · Utilidades sin las columnas borradas, con la misma firma. Commit propio (criterio 6)
- [x] T3 · test-writer · Protegidas nuevas en rojo: total, clases completas, cotización, envío y renovación, sin clases por delante,
  modelo, rutas eliminadas (criterios 1, 2, 4 a 7)
- [x] T4 · test-writer · Protegidas nuevas en rojo: permisos, ajuste de solicitud y de renovación, idempotencia, acceso y aislamiento
  de R9, cuadre con R1 (criterios 8 a 13)
- [x] T5 · tester · Confirma que fallan por la razón esperada
- [x] T6 · backend · Contratos, permisos, migración 1, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 6 a 8)
- [x] T7 · backend · `totalDelCobro`, cotización, envío y renovación; se borra el módulo `descuentos` (criterios 1 a 5, 7)
- [x] T8 · backend · Ajuste al renovar y quién ajustó (criterios 9 a 11)
- [x] T9 · backend · R9, R1, opciones y R13, con Excel y PDF; semilla y carga (criterios 12 a 14)
- [x] T10 · frontend · Sin códigos; «Ajustar monto» para la secretaria, «Cambiar el monto» al renovar, texto del mes completo, reportes
  (criterios 7, 8, 12 a 14)
- [x] Ataque adversarial de la 039a (`rondas.md`, máximo 3 rondas); revisor y tester a la vez
- [x] documentador · Criterio 14 y cierre

## 039b · Un pago para varios meses (modelo)

- [x] T11 · test-writer · Utilidades: cada matrícula sembrada crea su cobro de un mes, con la misma firma; utilidad nueva para cobros
  de varios meses. Commit propio (criterio 18)
- [x] T12 · test-writer · Protegidas que cambian: listas exactas, lecturas por `matricula_id`, `periodo` (criterios 15 a 18)
- [x] T13 · test-writer · Protegidas nuevas en rojo: tabla, cobro completo, pago por cobro (criterios 15 a 17)
- [x] T14 · test-writer · Protegidas nuevas en rojo con el cobro de tres meses: confirmar, rechazar, volver a pagar, vencer, cancelar,
  carreras, asistencia, cierre de mes, lecturas y cuadre (criterios 19 a 26)
- [x] T15 · tester · Confirma el rojo
- [x] T16 · backend · Migración 2, `schema.prisma`, privilegios, contratos con `periodo` (criterios 15 a 18)
- [x] T17 · backend · Escrituras y pagos: inscripción, renovación, bloqueos, confirmación, verificación, cupo tras un rechazo, ajuste y
  cancelación (criterios 18 a 23, 27)
- [x] T18 · backend · Faltas, marcado, cierre de mes, carnet, panel de solicitudes, seguimiento, límite por conexión, ticket, caja y
  reportes; semilla y carga (criterios 24 a 27)
- [x] T19 · frontend · `periodo` en cotización, seguimiento, solicitudes, pagos, ticket, renovación y reportes (criterios 18, 26)
- [x] Ataque adversarial de la 039b (máximo 3 rondas); revisor y tester a la vez
- [x] documentador · Criterio 27 y cierre

## 039c · Varios meses y meses futuros

- [ ] T20 · test-writer · Se retiran las de aperturas, ventana y días de prioridad; las de meses siguientes pasan a meses elegibles, un
  commit por grupo (criterios 28, 39, 41)
- [ ] T21 · test-writer · Protegidas nuevas en rojo: meses elegibles, racha, día 15, cupo por meses, prioridad (con la función de
  referencia), día 1 y una sola lectura (criterios 28 a 35, 37)
- [ ] T22 · test-writer · Protegidas nuevas en rojo: último cupo con rachas, envío, renovación, meses ya pagados (criterios 36, 38 a 41)
- [ ] T23 · test-writer · Protegidas nuevas en rojo: horario, nivel, cierres, liberar, aislamiento y permisos (criterios 42 a 45, 47, 48)
- [ ] T24 · tester · Confirma el rojo
- [ ] T25 · backend · Contratos, migración 3, `mesesElegibles`, día 15 y aperturas fuera (criterios 28 a 30, 41)
- [ ] T26 · backend · `leerLugares` por lista de meses, titulares de todo mes futuro, cupo mostrado (criterios 31 a 35, 37, 44)
- [ ] T27 · backend · Envío y renovación de una racha; meses pagados por delante; cobertura (criterios 36, 38 a 40, 46)
- [ ] T28 · backend · Horario «en adelante», nivel en meses futuros y liberar meses (criterios 42, 43, 45, 47, 48)
- [ ] T29 · backend · Semilla y corrida de carga de la 026 con ofertas de 12 meses (criterio 53)
- [ ] T30 · frontend · Paso del plan con mes y cantidad, mensaje del día 15, borrador versión 4 (criterios 49, 50)
- [ ] T31 · frontend · Renovar, cambiar horario, liberar meses, «Pagado hasta», Configuración y Clases sin aperturas (criterios 41, 46, 51)
- [ ] T32 · frontend · E2E (criterio 52)
- [ ] Ataque adversarial de la 039c (máximo 3 rondas); revisor y tester a la vez
- [ ] documentador · Criterio 53, y los documentos compartidos cuando estén libres

## Solo ruta crítica (en cada entrega)

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas abiertas
