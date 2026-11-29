# Rondas adversariales: 012 · Panel del entrenador y ficha del alumno

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Una sola entrega (012). Lo que se ataca: los criterios críticos 1 a 9, 11, 14, 15, 19 y 21, y cómo se conectan con la
002 (sesión, desactivación y cambio de clave), la 004 (reasignación de clases), la 008 (el 404 del alumno y la foto), la
009b (consulta del mes y su filtro de clases) y la 010c (cambio de horario). No se vuelven a atacar historias ya unidas a
`main`.

## Entrega 012 · Ronda 1

- **Fecha:** 29/11/2026
- **Qué se atacó:** la única puerta de «sus alumnos» (DT-5); los estados combinados de la matrícula; 40 reasignaciones de
  clases en paralelo durante las lecturas (DT-7); los bordes de Lima con el proceso en `Pacific/Kiritimati` y en
  `Pacific/Pago_Pago`; las variantes de dirección y de métodos; los permisos y las escrituras; los datos sensibles y la
  marca «Aviso médico»; y el rendimiento.
- **Resultado:** ninguna falla crítica, alta ni media. Una baja, F-1, pasa a deuda en la nota de la 012 de
  `specs/backlog.md`. No hubo criterios nuevos.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | Baja | Un `{id}` con codificación por ciento mal formada (`%E0%A4%A`, `%`) responde 400 `SOLICITUD_INVALIDA` y no 404, incluso antes del 403 de alcance. Viene de Express 5 al decodificar el parámetro y pasa igual en `/api/alumnos/{id}/carnet`. No filtra datos y respeta el 401. | Deuda. Propuesta: en el filtro global de errores, convertir el «Failed to decode param» en el 404 `NO_ENCONTRADO`. |

- **Sin fallas en:**
  - la única puerta de «sus alumnos» (DT-5);
  - los estados combinados de la matrícula;
  - 40 reasignaciones en paralelo durante las lecturas (DT-7);
  - los bordes de Lima con `Pacific/Kiritimati` y `Pacific/Pago_Pago`;
  - las variantes de dirección y de métodos;
  - los permisos y las escrituras;
  - los datos sensibles y «Aviso médico»;
  - el rendimiento.
- **Nota aceptada:** la `edad` diaria permite deducir el cumpleaños del alumno. DR-1 lo acepta: Bryan eligió la edad y no
  la fecha de nacimiento.

## Cierre de la 012

- **Fecha:** 29/11/2026. El ataque se cerró en 1 de 3 rondas, sin fallas críticas, altas ni medias, así que no hubo
  rondas adicionales ni criterios nuevos. La baja F-1 queda como deuda.
- **Revisión.** El revisor encontró un hallazgo importante: dos textos de la spec no estaban implementados, «Sin ficha
  médica registrada. Avisa a recepción.» (en los datos médicos) y «Todavía no tienes clases asignadas» (en «Mi horario»
  de un entrenador sin clases). Se corrigieron en `eccc6e9`. De los menores, ocho se corrigieron en `eccc6e9` y en
  `814810b`; queda uno como deuda.
- **Ajustes a pruebas.** Ninguna prueba protegida de 008 a 011 cambió. Sí cambió una prueba anterior que no es protegida:
  `frontend/src/modulos/carnet/Carnet.test.tsx` (008), en `6b55ed1`. La prueba «el entrenador no ve ninguna de las dos»
  ahora fija que el entrenador ve solo «Mi horario» en el inicio, sin el `if` que la dejaba pasar con la lista vacía.
- **Suite completa:** 19 720 pasan, 0 fallan y 95 se saltan.
- **E2E:** 14 de 14 en tres corridas seguidas.
- **Lint, tipos y build:** en verde.
- **Commits.** Pruebas en rojo `afd537c` y el criterio 21 en `db817e3`; contratos `1b4e19b`; «sus alumnos», ficha de
  recepción, filtro de clases y módulo `1c27526`; pruebas no protegidas `6496a9a`; web `6b55ed1`; E2E `40c96ee`;
  correcciones de la revisión `eccc6e9` (web y contratos) y `814810b` (backend). El commit de cierre es «Cierre (012):
  tareas, ronda, deuda y documentación del panel del entrenador».
