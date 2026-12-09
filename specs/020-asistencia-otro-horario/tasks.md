# 020 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Empiezan después de la aprobación de Bryan (DR-1 a
DR-12).

- [x] T1 · test-writer · Pruebas protegidas de integración en `backend/test/integracion/fuera-de-horario/`, desde la
  spec y los contratos, sin mirar la implementación. Llevan la guarda «falta la ruta» y el encabezado protegido
  (criterios 1 a 18 y 20 a 27).
- [x] T2 · test-writer · Comprobar que ninguna prueba protegida existente fija las claves exactas de
  `resultadoAsistenciaSchema` o de `registroDeAsistenciaSchema` con una `FUERA_HORARIO`, ni el 200 de `repetir` con
  esa clase de clave. Si aparece alguna, avisar al orquestador como A1 antes de tocarla (sección «Impacto»).
- [x] T3 · tester · Confirmar que T1 falla en rojo por la razón esperada («falta la ruta», `fueraDeHorario` ausente u
  ocupación sin autorizadas), no por errores de montaje. Hacer el commit «Pruebas protegidas (020): … (en rojo)».
- [x] T4 · backend · Contratos: crear `asistencia-fuera-de-horario.ts` y agregar `fueraDeHorario?` a los dos esquemas
  de `asistencia.ts` (criterio 35).
- [x] T5 · backend · Dominio: `decidirAutorizacion` y `cuposLibres` en `dominio/autorizacion.ts`, con sus pruebas
  unitarias (criterios 4, 5 y 19).
- [x] T6 · backend · Ocupación: el conteo por fecha suma las autorizadas y se agrega `contarOcupacionDelDia`. La agenda
  no cambia (criterios 6, 22 y 23).
- [x] T7 · backend · `POST /api/asistencias/fuera-de-horario`: controlador, servicio, errores, orden de bloqueos,
  «ahora» después de los bloqueos, registro, descuento, cubrir la falta, auditoría y reintentos (criterios 1 a 3 y 6
  a 18).
- [x] T8 · backend · `GET /api/asistencias/fuera-de-horario/clases` (criterios 20 y 21).
- [x] T9 · backend · Lo existente: `repetir` del marcado y `fueraDeHorario` en `leerDelMes`. Comprobar que el marcado,
  el registro posterior y la tarea de faltas se comportan como piden los criterios 24 a 28.
- [x] T10 · frontend · La carpeta `fuera-de-horario/` (botón, diálogo, avisos, envío, errores y marca del resultado) y
  los cambios mínimos en `PaginaAsistencia.tsx`, `ResultadoAsistencia.tsx`, `ListaDeAsistencia.tsx` y `api.ts`, con
  sus pruebas de componentes (criterios 29 a 34).
- [x] T11 · frontend · E2E no protegida de la etiqueta en la ficha y en «Mi asistencia» (criterio 36).
- [x] T12 · adversarial · Ataque de lo nuevo: bordes de Lima, último cupo, la misma clave, aislamiento, la tarea de
  faltas y el marcado del mismo alumno (criterios críticos).
- [x] T13 · revisor · Comparar con la spec y las convenciones, incluidas las reglas de 021 para la web (criterio 37).
- [x] T14 · tester · Suite completa, lint y verificación de tipos.
- [x] T15 · documentador · Actualizar `docs/arquitectura.md` («Cupo de una clase», el módulo de asistencia, la ruta
  nueva y la auditoría), marcar las tareas y hacer el último commit (criterio 37).

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo (T1 a T3)
- [x] Pruebas en verde tras la implementación (T4 a T14)
- [x] Ataque adversarial sin fallas críticas ni altas abiertas (T12; `rondas.md`)
