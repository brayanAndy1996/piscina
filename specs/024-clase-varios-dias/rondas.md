# Rondas adversariales: 024 · Crear una clase en varios días

Registro de los ataques a la ruta crítica de esta historia (D-31). Lo leen el especificador y el adversarial; el resto
de los subagentes trabaja con `spec.md`. Como máximo 3 rondas por entrega. Las fallas críticas o altas se convierten
en criterios de `spec.md`; las medias o bajas quedan como deuda en las notas de la historia en `specs/backlog.md`.

Criterios de ruta crítica que se atacan: 4, 5, 6, 7, 9, 12, 13 y 15.

## Ronda 1 (11/12/2026)

**Atacado y sin falla:** contrato (esquema estricto, días repetidos, fuera de 1 a 7, orden del cuerpo), aislamiento (cuerpo
y `?academiaId=` de otra academia, entrenador de otra academia), P1 (varios días que chocan con el cuerpo desordenado: se
nombra el primero de lunes a domingo), bordes de horario (la clase de 19:00 a 20:00 y el domingo), estrés de unas 140
peticiones concurrentes sobre el mismo bloque (sin 500 ni `40P01`) y lotes incompletos o auditoría sin su clase (ninguno).

**Resultado:** sin fallas críticas ni altas; no se abre otra ronda (D-31). Una falla baja, corregida en la entrega:

- **R1-1 (baja, corregida en `3316c72`).** Dos envíos en el mismo ciclo de render mandaban dos `POST /api/clases/lote`, y el
  criterio 19 pide que un doble clic envíe una sola petición. Arreglo: una guarda síncrona (`useRef`) en
  `useCrearClasesEnLote`, porque el `isPending` que ve el formulario es el del render anterior.

**Nota sobre una prueba protegida (no es falla del ataque).** `backend/test/integracion/clases-lote/todo-o-nada.test.ts`
(criterio 9, lote de 7 días con el choque en el domingo) esperaba 3 clases tras revertir el lote. El `beforeEach` crea una
clase previa en A y `crearChoque` otra, así que quedan 2. La cifra se corrigió en `a5097a8` («Pruebas protegidas (024):
corrige el conteo de clases del lote de siete días»), después de `454d64b` y antes del ataque. Solo cambió esa cifra: la
prueba sigue exigiendo el conteo exacto (si quedara algún día del lote, serían 8). Queda anotado para que el revisor lo vea
en el historial.
