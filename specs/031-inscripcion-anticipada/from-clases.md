# 031a · Lugares donde el backend lee o escribe `clases`

Lista para el revisor (T1 y T13 de `tasks.md`). Para cada lugar, el revisor comprueba que **filtra por vigencia** (con
`claseVigenteEnMesSql` o `leerVigenciaDeClases`, DT-3 y DT-6 del plan) o que **no lo necesita** y por qué. Esta lista no
decide: solo evita que un lugar que ofrece clases se olvide (riesgo «Muchos llamadores de clases» del plan).

Generada con:

```
grep -rnE "(FROM|JOIN|UPDATE|INTO)\s+(public\.)?clases\b" backend/src --include=*.ts
```

(no hay `FROM` o `JOIN` con `clases` partido en dos líneas; `backend/src/generated/` es Prisma generado y no cuenta).

Sugerencia de clasificación del test-writer, sin autoridad (la decide el plan y el revisor):

- **Debe filtrar o comprobar la vigencia** (ofertas y escrituras que eligen o aceptan una clase para un mes o un día):
  `inscripciones/lectura.ts`, `mensualidades/nucleo.ts` (vía `validarSeleccion`), `renovacion*.service.ts` y
  `horario.service.ts` (vía `bloquearClasesParaCupo` más `leerVigenciaDeClases`), `pagos/cupo.ts`,
  `recuperables/lectura-agenda.ts` (oferta y registro de la agenda), `asistencia/lectura-autorizacion.ts` (la lista de
  clases y la autorización) y `clases/clases.service.ts` (crear, lote, `PATCH`, lista).
- **No filtra, por diseño del plan:** la lista de clases del administrador, la ocupación (`contarInscritos`), las
  clases particulares y la ocupación.
- **Por decidir por el revisor:** el resto (cierres, asistencia del día, faltas, carnet, listas del entrenador y del
  alumno, panel de solicitudes, seguimiento). Leen la clase de una matrícula ya existente, no ofrecen clases. La
  asistencia de hoy usa la mensualidad (RN-14, RN-15), no la vigencia de la clase.

## Coincidencias

| Archivo (en `backend/src/`) | Líneas | Sentencia |
| --- | --- | --- |
| `modulos/alumnos/alumnos-del-entrenador.ts` | 79 | `FROM clases c` |
| `modulos/alumnos/alumnos-del-entrenador.ts` | 100 | `FROM clases c` |
| `modulos/alumnos/carnet.service.ts` | 190 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/alumnos/clases-de-la-lista.service.ts` | 40 | `FROM clases` |
| `modulos/alumnos/lista.service.ts` | 87 | `FROM clases` |
| `modulos/asistencia/consulta.service.ts` | 154 | `JOIN clases c ON c.academia_id = s.academia_id AND c.id = s.clase_id` |
| `modulos/asistencia/consulta.service.ts` | 171 | `JOIN clases c ON c.academia_id = i.academia_id AND c.id = i.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 156 | `JOIN clases c` |
| `modulos/asistencia/faltas.service.ts` | 175 | `JOIN clases cas ON cas.academia_id = ras.academia_id AND cas.id = ras.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 209 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo` |
| `modulos/asistencia/faltas.service.ts` | 222 | `JOIN clases cs ON cs.academia_id = s.academia_id AND cs.id = s.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 233 | `JOIN clases cas ON cas.academia_id = ras.academia_id AND cas.id = ras.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 238 | `JOIN clases cn` |
| `modulos/asistencia/faltas.service.ts` | 246 | `JOIN clases co ON co.academia_id = mo.academia_id AND co.id = mo.clase_id AND co.activo AND co.id <> c.id` |
| `modulos/asistencia/faltas.service.ts` | 276 | `JOIN clases c ON c.academia_id = ra.academia_id AND c.id = ra.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 283 | `JOIN clases cs ON cs.academia_id = s.academia_id AND cs.id = s.clase_id` |
| `modulos/asistencia/faltas.service.ts` | 294 | `JOIN clases cn` |
| `modulos/asistencia/faltas.service.ts` | 311 | `AND ((zo.fecha + (SELECT cz.hora_inicio FROM clases cz WHERE cz.academia_id = ro.academia_id AND cz.id = ro...` |
| `modulos/asistencia/faltas.service.ts` | 312 | `AND (cmo.agregada_en IS NULL OR ((zo.fecha + (SELECT cz.hora_inicio FROM clases cz WHERE cz.academia_id = r...` |
| `modulos/asistencia/lectura-autorizacion.ts` | 50 | `FROM clases c` |
| `modulos/asistencia/lectura-autorizacion.ts` | 115 | `FROM clases c` |
| `modulos/asistencia/lectura.ts` | 270 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/asistencia/lectura.ts` | 309 | `JOIN clases c ON c.academia_id = ra.academia_id AND c.id = ra.clase_id` |
| `modulos/asistencia/lectura.ts` | 359 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo` |
| `modulos/asistencia/lectura.ts` | 417 | `FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid`;` |
| `modulos/asistencia/lectura.ts` | 445 | `FROM clases` |
| `modulos/cierres/lectura.ts` | 143 | `(SELECT count(*)::int FROM clases c` |
| `modulos/cierres/lectura.ts` | 147 | `(SELECT count(*)::int FROM clases c` |
| `modulos/cierres/lectura.ts` | 249 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/cierres/lectura.ts` | 273 | `FROM clases c` |
| `modulos/cierres/lectura.ts` | 394 | `SELECT entrenador_id::text AS entrenador_id FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id =...` |
| `modulos/cierres/lectura.ts` | 417 | `FROM clases c` |
| `modulos/cierres/lectura.ts` | 506 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/cierres/lectura.ts` | 561 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo` |
| `modulos/cierres/lectura.ts` | 640 | `JOIN clases c` |
| `modulos/clases-particulares/disponibilidad.ts` | 35 | `FROM clases` |
| `modulos/clases-particulares/disponibilidad.ts` | 43 | `JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id` |
| `modulos/clases/clases.service.ts` | 176 | `FROM clases c` |
| `modulos/clases/clases.service.ts` | 194 | `SELECT id::text AS id, aforo::int AS aforo FROM clases` |
| `modulos/clases/clases.service.ts` | 248 | `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, aforo, activo...` |
| `modulos/clases/clases.service.ts` | 313 | `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, aforo, activo...` |
| `modulos/clases/clases.service.ts` | 429 | `SELECT EXISTS (SELECT 1 FROM clases` |
| `modulos/clases/clases.service.ts` | 507 | `UPDATE clases` |
| `modulos/clases/clases.service.ts` | 555 | `SELECT EXISTS (SELECT 1 FROM clases` |
| `modulos/clases/clases.service.ts` | 559 | `EXISTS (SELECT 1 FROM clases` |
| `modulos/clases/clases.service.ts` | 576 | `FROM clases c` |
| `modulos/clases/clases.service.ts` | 591 | `FROM clases c` |
| `modulos/clases/cupo.ts` | 53 | `FROM clases` |
| `modulos/inscripciones/lectura.ts` | 116 | `FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND activo`;` |
| `modulos/inscripciones/lectura.ts` | 130 | `FROM clases WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${ids}::uuid[])`;` |
| `modulos/inscripciones/panel-solicitudes.ts` | 125 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/inscripciones/seguimiento.service.ts` | 146 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/mensualidades/lectura-de-estado.ts` | 59 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/mensualidades/lectura.ts` | 221 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/pagos/cupo.ts` | 18 | `SELECT id::text AS id, aforo::int AS aforo FROM clases` |
| `modulos/recuperables/cancelar-por-cierre.ts` | 57 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id` |
| `modulos/recuperables/cancelar-por-cierre.ts` | 76 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id` |
| `modulos/recuperables/lectura-agenda.ts` | 35 | `const DESDE_LA_AGENDADA = sql`FROM recuperaciones_agendadas a JOIN clases c ON c.academia_id = a.academia_i...` |
| `modulos/recuperables/lectura-agenda.ts` | 211 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id` |
| `modulos/recuperables/lectura-agenda.ts` | 218 | `JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo` |
| `modulos/recuperables/lectura-agenda.ts` | 228 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id` |
| `modulos/recuperables/lectura-agenda.ts` | 267 | `FROM clases c` |
| `modulos/recuperables/lectura-agenda.ts` | 314 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id` |
| `modulos/recuperables/lectura-agenda.ts` | 353 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id AND c.entrenador_id = ${entrenadorId}:...` |
| `modulos/recuperables/lectura.ts` | 43 | `JOIN clases c ON c.academia_id = a.academia_id AND c.id = a.clase_id` |
