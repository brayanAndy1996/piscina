# Rondas adversariales: 014 · Multimedia por alumno y mes

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Entrega 014a (fotos, consentimiento y galería). Lo que se ataca: los criterios críticos 1 a 11, 14, 15, 18 a 21, 24, 25 y
33 (este, desde la ronda 2),
y cómo se conectan con la 002 (sesión, desactivación y cambio de clave), la 004 (reasignación de clases), la 005b y la
008b (lector binario, `sharp` y `AlmacenArchivos`), la 010c (cambio de horario), la 011 (alumno de la sesión, hermanos e
inventario del alumno) y la 012 (`leerAlumnoDelEntrenador` e inventario del entrenador). No se vuelven a atacar historias
ya unidas a `main`.

## Entrega 014a · Ronda 1

- **Fecha:** 30/11/2026
- **Qué se atacó** (según los archivos de la ronda, en el scratchpad de la sesión, `ataque-014/pruebas/a01` a `a10`): el
  acceso; los metadatos; los archivos huérfanos; las carreras; las entradas (con PNG de prueba con trozos `zTXt`, `iTXt` e
  `iCCP`); el corte de la conexión; el rendimiento; los clientes (`CLIENTE`); los huérfanos sin caída; y el registro
  técnico.
- **Resultado:** una falla alta (F-1), que se convierte en el criterio 33 y abre la ronda 2, y dos bajas (F-2 y F-3).

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-1 | Alta | La revocación (`consentimiento.service.ts`, filas reservadas) y la tarea (`limpieza.service.ts`, filas vencidas) pasan una fila `SUBIENDO` a `DESCARTADA` y anotan `archivos_borrados_en` antes de que la subida en curso escriba sus archivos. Después la subida los escribe; si el proceso muere o su borrado falla, la tarea ya no los vuelve a mirar y la foto de un menor con el consentimiento revocado queda en el almacén para siempre. Viola el texto del criterio 14 (crítico), el 25 y DR-6. Reproducciones: `a09-huerfano-sin-caida.test.ts` (sin caída: el borrado de la subida falla una vez) y `a03-huerfanos.test.ts`. | Criterio 33 de `spec.md` (crítico) y DT-27 del plan: solo la tarea anota `archivos_borrados_en` de una `DESCARTADA`, después de borrar sus archivos y cuando pasaron 30 minutos (vencimiento de 15 más un margen de 15) desde su `creado_en`; la subida no escribe después de los 15 minutos (DT-22). Ajustes de redacción en los criterios 24 y 25. Prueba protegida en rojo y corrección; ronda 2. |
| F-2 | Baja | Con varias subidas en paralelo, la memoria crece: cada petición tiene su cuerpo de hasta 5 MB y `sharp` decodifica hasta 40 megapíxeles a la vez. | Deuda en la nota de la 014 del backlog. Propuesta: un semáforo alrededor de `recodificarImagen` (cuántas decodificaciones a la vez por proceso), que se decide con la 014b, donde los videos lo vuelven necesario. |
| F-3 | Baja | La cabecera `X-Clave-Idempotencia` aparece en el registro técnico de la subida. No es un dato personal, pero el criterio 26 pide que no salga nada de la petición más allá de lo necesario. | Se corrige de paso en esta ronda, ocultando la cabecera en el registro técnico (como `X-Token-Solicitud` de la 005b), sin criterio nuevo. |

- **Sin fallas en:** las demás áreas atacadas no dejaron fallas críticas ni altas, según lo que el orquestador trajo de la
  ronda (F-1 a F-3). Si el informe del adversarial detalla áreas que resistieron, se copian aquí.

## Entrega 014a · Ronda 2

- **Fecha:** 30/11/2026
- **Qué se atacó:** el criterio 33 (la corrección de la ronda 1) y el alcance de la entrega: los criterios críticos 1 a 11,
  14, 15, 18 a 21, 24, 25 y 33, con las mismas conexiones con la 002, la 004, la 005b, la 008b, la 010c, la 011 y la 012
  que la ronda 1.
- **Resultado:** sin fallas críticas ni altas. Una falla baja (F-4), que queda como deuda para la 014b. No hay criterio
  nuevo ni prueba protegida nueva en esta ronda.

| Falla | Gravedad | Qué pasó | Decisión |
| --- | --- | --- | --- |
| F-4 | Baja | No hay tiempo límite para las escrituras en el almacén. El margen de 30 minutos del criterio 33 (DT-27) supone que ninguna escritura dura más de 15 minutos: si una se alarga, puede terminar después de que la tarea haya borrado y anotado la fila, y dejar un archivo sin fila que lo nombre. | Deuda en la nota de la 014 del backlog, para la 014b, que cambia `AlmacenArchivos` (DR-1). No abre ronda (D-31). |

- **Sin fallas críticas ni altas** en ninguna de las áreas atacadas; la única falla de la ronda es F-4.
