# 012 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empiezan con la spec aprobada por Bryan el 29/11/2026 (DR-1 a DR-9) y
DT-1 a DT-20 aceptadas por el orquestador. Los commits de pruebas protegidas dicen «Pruebas protegidas (012): … (en
rojo)», y las pruebas llevan al inicio `// spec: 012-panel-entrenador (pruebas protegidas)` (DT-20).

## Aprobación

- [x] T0 · orquestador y responsable · Bryan responde P1 a P9; el orquestador acepta DT-1 a DT-20. **Hecho
  (29/11/2026):** Bryan aprobó la propuesta de las nueve (DR-1 a DR-9 de `spec.md`) y el orquestador aceptó DT-1 a DT-20;
  ningún criterio cambió de contenido.

## Pruebas protegidas

- [x] T1 · test-writer · Antes de escribir, comprobar que ninguna prueba protegida fija lo que cambia: el cuerpo de la
  consulta del mes (009b, 011), la lista de `PREFIJOS_SIN_HEAD` y el inventario del alumno (011). Si alguna lo fija,
  parar y avisar al orquestador. (Impacto en especificaciones anteriores)
  _(Hecha antes de escribir, sin commit propio. Ninguna prueba protegida de 008 a 011 cambió. Sí cambió una prueba que
  ya existía y no es protegida: `frontend/src/modulos/carnet/Carnet.test.tsx` (008), en `6b55ed1`, porque el entrenador
  ya ve «Mi horario» en el inicio; ahora la prueba fija esa única opción.)_
- [x] T2 · test-writer · «Sus alumnos»: los casos a) a g) en las tres rutas; reasignación de la clase, cambio de horario
  (010c) y entrenador desactivado (criterios 1 y 2).
  _(`afd537c`)_
- [x] T3 · test-writer · El entrenador sale de la sesión: agregados en la consulta, el cuerpo y las cabeceras
  (criterio 3).
  _(`afd537c`)_
- [x] T4 · test-writer · Permisos y su orden; el 404 idéntico para los siete casos; las rutas del personal en 403
  (criterios 4 a 6).
  _(`afd537c`)_
- [x] T5 · test-writer · Dos academias con la misma persona entrenadora (D-28), con RLS y con B suspendida (criterio 7).
  _(`afd537c`)_
- [x] T6 · test-writer · Solo lectura (20 lecturas, sin cambios ni auditoría; otros métodos en 404) e inventario de
  escrituras del entrenador con `PERMITIDAS_AL_ENTRENADOR = ['POST /api/sesion/clave']` y un mínimo de escrituras
  encontradas (criterios 8 y 9; DT-18). Si aparece otro manejador que deja pasar al entrenador, parar y avisar.
  _(`afd537c`)_
- [x] T7 · test-writer · Contenido: claves exactas de la lista (criterio 11), de la ficha del entrenador para un adulto y
  un menor (criterio 14) y de la ficha de recepción (criterio 21); textos únicos sembrados que no aparecen (criterios 11
  y 15).
  _(`afd537c`; `db817e3` añade la prueba de la ficha de recepción (criterio 21): no lee matrículas)_
- [x] T8 · test-writer · Asistencia de sus clases: igual a la de recepción sin los registros de la clase de otro
  entrenador; errores de `mes` antes del 404 (criterio 19).
  _(`afd537c`)_
- [x] T9 · tester · Confirmar que T2 a T8 fallan por la razón esperada; commit «Pruebas protegidas (012): … (en rojo)».
  _(`afd537c`, en rojo)_

## Implementación

- [x] T10 · backend · Contratos de `panel-entrenador.ts` y `tieneAvisoMedico`, con sus pruebas unitarias (criterios 13 y
  22).
  _(`1b4e19b`)_
- [x] T11 · backend · `alumnos/alumnos-del-entrenador.ts` y `alumnos/ficha.ts`; exportarlos en `alumnos/index.ts`
  (criterios 1 y 2; DT-3, DT-13).
  _(`1c27526`)_
- [x] T12 · backend · Filtro de clases en `leerDelMes` y `delMesDelEntrenador`; correr por archivo las pruebas de la
  consulta del mes de la 009b y de la 011 (criterio 19; DT-9).
  _(`1c27526`)_
- [x] T13 · backend · `GET /api/alumnos/:id/ficha` con alcance `TODO` (criterio 21; DT-10; DR-6).
  _(`1c27526`)_
- [x] T14 · backend · Módulo `panel-entrenador`: controladores, alcance, servicios en `REPEATABLE READ`, foto después de
  la transacción, `no-store` y los dos prefijos en `PREFIJOS_SIN_HEAD` (criterios 3 a 8, 10, 11, 14 a 18; DT-1, DT-2,
  DT-6 a DT-8, DT-11, DT-12, DT-14).
  _(`1c27526`)_
- [x] T15 · backend · Pruebas de integración no protegidas: horario y su orden (criterio 10), bordes de Lima con
  `TZ=Asia/Tokyo` (criterios 12 y 20), clases y meses de la ficha (criterio 16), foto (criterio 17), cabeceras, `HEAD` y
  registro técnico (criterio 18).
  _(`6496a9a`)_
- [x] T16 · frontend · `DatosMedicos` compartido; «Mi horario» en el inicio; `/panel/mi-horario` con «Hoy» y «Semana» y la
  lista de la clase; `/panel/mis-alumnos/:id` con la asistencia por mes; la sección «Ficha» de recepción; sin reloj del
  navegador, con claves de la sesión y sus pruebas de componentes (criterios 23 a 26; DT-15, DT-17).
  _(`6b55ed1`; correcciones de la revisión en `eccc6e9`)_
- [x] T17 · frontend · E2E del entrenador con el sembrador por SQL (criterio 27; DT-19).
  _(`40c96ee`; el sembrador está en `e2e/utilidades/sembrar-entrenador.ts`)_

## Ataque, revisión y cierre

- [x] T18 · adversarial · Ataque de la 012 (hasta 3 rondas, D-31; registro en `rondas.md`): ids de alumnos de otro
  entrenador, de otra academia, de clientes y de meses pasados o siguientes; reasignaciones y cambios de horario a la vez
  que las lecturas; agregados en la dirección, el cuerpo y las cabeceras; sesiones vencidas, restablecidas o con cambio
  pendiente; datos sensibles en el cuerpo, los registros y las cabeceras; escrituras con la cuenta del entrenador; bordes
  de Lima (19:00 a 20:00, cambio de mes, domingo); la ficha de recepción con el entrenador y el alumno.
  _(Una ronda, 29/11/2026, sin fallas críticas, altas ni medias. El registro está en `rondas.md`, en el commit de cierre.)_
- [x] T19 · revisor y tester (a la vez) · Revisión contra la spec y las convenciones (incluidos los ciclos de importación
  de DT-13); suite completa, lint y tipos. Antes, el orquestador revisa con `git diff` que ningún commit de
  implementación tocó las pruebas protegidas.
  _(Revisión: un hallazgo importante, los dos textos de la spec que no estaban implementados, corregido en `eccc6e9`; de
  los menores, ocho se corrigieron en `eccc6e9` (web y contratos) y `814810b` (backend), y queda uno como deuda. Suite
  completa: 19 720 pasan, 0 fallan y 95 se saltan; E2E, 14 de 14 en tres corridas seguidas; lint, tipos y build en verde.)_
- [x] T20 · documentador · `docs/arquitectura.md` (con «Reglas para las historias siguientes» de la spec), la guía de
  Windows («Ver el panel del entrenador») y la nota de la 012 en `specs/backlog.md`; marcar estas tareas (criterio 28).
  _(En el commit de cierre, «Cierre (012)».)_

## Solo ruta crítica

- [x] Pruebas escritas por test-writer y confirmadas en rojo _(`afd537c` (en rojo) y `db817e3` (criterio 21))_
- [x] Pruebas en verde tras la implementación _(`1b4e19b`, `1c27526`, `6496a9a`, `6b55ed1` y `40c96ee`; correcciones de la
  revisión en `eccc6e9` y `814810b`; suite completa de 19 720 pasan, 0 fallan y 95 se saltan)_
- [x] Ataque adversarial sin fallas críticas ni altas abiertas _(una ronda, 29/11/2026, sin fallas críticas, altas ni
  medias; ver `rondas.md`)_
</content>
