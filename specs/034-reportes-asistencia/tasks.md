# 034 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Las pruebas protegidas llevan al inicio
`// spec: 034-reportes-asistencia (pruebas protegidas)`, y su commit es «Pruebas protegidas (034a): … (en rojo)» o
«Pruebas protegidas (034b): … (en rojo)».

## Entrega 034a: base de asistencia, R4, R5, R7, vista del entrenador y opciones

- [ ] T1 · test-writer · Pruebas protegidas de integración, desde `spec.md` y el contrato, sin mirar la implementación:
      quién ve `asistencia-general`, `asistencia-alumno`, `mensualidades` y `opciones-asistencia` y sus `/xlsx` y `/pdf` (AD,
      S, E1, AL, sin sesión, cookie del Superadmin, academia suspendida, cambio obligatorio, `HEAD` y otros métodos,
      `no-store`); parámetros estrictos y `academiaId`; A y B sembradas; la RLS con el `academiaId` cambiado; E1 con c1, c2 y
      c3 (reasignación, desactivación, `claseId` y `entrenadorId` ajenos); R5 con AL1 y AL2 y con ids de B, inexistentes y de
      un cliente; sin datos sensibles en el JSON. (criterios 1 a 9 y 34)
- [ ] T2 · test-writer · Pruebas protegidas del cuadre y de los archivos: R4 contra el conteo de asistencias y faltas y
      contra R5 y la 009b; R5 contra `GET /api/alumnos/{id}/asistencias` y `GET /api/mi-panel/asistencias`; R7 contra `GET
      /api/mensualidades` (también con 501 alumnos) y contra el dashboard (activos y por vencer, con sus bordes de Lima); el
      Excel leído con `exceljs` igual al JSON; el encabezado «Solo las clases de …» para E1; la sesión que se vuelve a
      comprobar con el turno (E1 al que le quitan la clase mientras espera). (17, 20, 22, 32 y 33)
- [ ] T3 · tester · Confirmar que T1 y T2 fallan por la razón esperada (las rutas no existen). (1 a 9, 17, 20, 22, 32 a 34)
- [ ] T4 · backend · Contratos en `packages/contratos/src/reportes-asistencia.ts`: nombres, alcance, consultas estrictas de
      R4, R5, R7 y opciones (periodo de días, de meses y mes único; `horaInicio`), respuestas. Unitarias del esquema. (4, 11,
      13, 15, 19, 21, 34)
- [ ] T5 · backend · Lecturas reutilizables: `leerAsistenciaDelMes` y la lectura de sesiones por rango en `asistencia/`;
      `armarListado` puro en `mensualidades/` con el listado igual que antes (correr sus pruebas protegidas de la 010b). (15,
      17, 19 a 22)
- [ ] T6 · backend · Dominio: sesiones, sumas por clase y totales, promedios y porcentajes con `Decimal` (ejemplo del 16),
      totales de R5. Unitarias, también con `TZ=Asia/Tokyo` en los bordes del 12. (12, 14 a 16, 19)
- [ ] T7 · backend · `ReportesDeAsistenciaController`, `acceso-asistencia.ts`, servicios de R4, R5, R7 y opciones, en una
      `conAcademia` `REPEATABLE READ` sin bloqueos ni auditoría, con «ahora» dentro y el conteo previo del tope. Hacer pasar T1
      y la parte JSON de T2. (1 a 22, 34)
- [ ] T8 · backend · Exportación: `DefinicionDeReporte` en `ExportacionService` (los seis de dinero igual que antes: correr
      las pruebas protegidas de la 033), `volverAVerificar` con el permiso de la definición, celda `porcentaje`, documentos de
      R4, R5 y R7, nombres de archivo. Hacer pasar T2. (31 a 33)
- [ ] T9 · backend · Pruebas de integración obligatorias contra PostgreSQL real: periodos y bordes de Lima (19:55 del 31/12,
      medianoche del 01/01, `TZ=Asia/Tokyo` y `UTC`), tope de 5 000 y 5 001, periodo vacío, filtros de R4 combinados, lectura
      que no espera a una clase bloqueada, tolerancia cambiada y aforo cambiado, sesión de hoy en curso. (10 a 16, 18, 19, 21)
- [ ] T10 · frontend · Grupo «Asistencia y operación» en `/panel/reportes`; filtros y resultados de R4, R5 (buscador de
      alumno) y R7; descargas; página «Asistencia de mis clases» del entrenador y su opción de menú; 360 px. Pruebas de
      componentes con la red simulada. (35 a 39)
- [ ] T11 · adversarial · Ataque a los criterios críticos de 034a: rol, alcance y permiso del dato (también al cambiar de rol
      o de clase durante una descarga), el entrenador con clases ajenas, reasignadas o desactivadas, `alumnoId` de otro alumno o
      de otra academia, parámetros, RLS, datos de menores y médicos en el JSON y en los archivos, cuadre con la ficha, el
      listado y el dashboard en los bordes de día y de mes. Hasta 3 rondas; registro en `rondas.md`. (1 a 9, 17, 20, 22, 32 a
      34)
- [ ] T12 · revisor y tester, a la vez · El revisor compara con `spec.md` y las convenciones (lecturas reutilizadas sin
      copias, porcentajes con `Decimal`, nada en disco) y revisa con `git diff` que ningún commit de implementación tocó
      pruebas protegidas, tampoco las de la 033 ni las de la 010b. El tester corre la suite completa, el lint y los tipos.
      (todos los de 034a)
- [ ] T13 · documentador · `docs/arquitectura.md` (sección de la 034), guía de uso de R4, R5, R7 y de la vista del
      entrenador, notas en `specs/backlog.md` y tareas marcadas. (40)

## Entrega 034b: R10, R11, R13 y R15

- [ ] T14 · test-writer · Pruebas protegidas: quién ve `clases-particulares`, `ocupacion-aforo`, `excepciones` y
      `cierres-recuperaciones` y sus archivos (S, E y AL, 403; AD, 200); A y B; RLS con el `academiaId` cambiado; sin datos
      sensibles; R11 contra el dashboard y `GET /api/clases/ocupacion`; el Excel igual al JSON. (1 a 6, 9, 26, 32, 33)
- [ ] T15 · tester · Confirmar que T14 falla por la razón esperada. (1 a 6, 9, 26, 32, 33)
- [ ] T16 · backend · Contratos, lecturas exportadas desde `clases-particulares`, `recuperables`, `cierres`, `matriculas` y
      `auditoria`, servicios y documentos de R10, R11, R13 y R15; periodo con futuro acotado en R10 y R15. Hacer pasar T14.
      (11, 23 a 30, 32)
- [ ] T17 · backend · Pruebas de integración obligatorias: R10 contra `GET /api/clases-particulares` (sin su tope) y en
      verificación; R13 con cada tipo, ajuste repetido y bordes de Lima en `autorizado_en`; R15 contra `GET /api/cierres` y
      `GET /api/cierres/{id}`, cierre anulado; R10 y R15 con fechas futuras. (11, 12, 23, 24, 27 a 30)
- [ ] T18 · frontend · Filtros y resultados de R10, R11, R13 y R15 en el mismo grupo; S no los ve. (35, 36, 39)
- [ ] T19 · adversarial · Ataque a los criterios críticos de 034b: los cuatro reportes para la secretaria y el entrenador
      (también con el rol cambiado durante una descarga), otra academia y RLS, montos y motivos en los archivos, ocupación en
      el borde del mes. Hasta 3 rondas; registro en `rondas.md`. (1 a 6, 9, 26, 32, 33)
- [ ] T20 · revisor y tester, a la vez · Revisión y suite completa, lint y tipos. (todos los de 034b)
- [ ] T21 · documentador · Guía de uso de R10, R11, R13 y R15, notas en `specs/backlog.md` y tareas marcadas. (40)

## Solo ruta crítica

- [ ] 034a: pruebas escritas por test-writer y confirmadas en rojo
- [ ] 034a: pruebas en verde tras la implementación
- [ ] 034a: ataque adversarial sin fallas abiertas
- [ ] 034b: pruebas escritas por test-writer y confirmadas en rojo
- [ ] 034b: pruebas en verde tras la implementación
- [ ] 034b: ataque adversarial sin fallas abiertas
