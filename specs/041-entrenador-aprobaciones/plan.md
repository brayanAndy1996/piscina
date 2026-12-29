# 041 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma` y tres migraciones (una en la 041a, dos en la 041b).
- `backend/src/modulos/`:
  - `aprobaciones/` (nuevo): `aprobaciones.controller.ts`, `bandeja.service.ts`, `resolucion.ts` (el orden común), `errores.ts`;
  - `comentarios/` (nuevo): servicio, `lectura.ts` y controladores en `mis-alumnos`, `alumnos` y `mi-panel`;
  - `alumnos/`: `alumno-visible.ts` (nuevo), `busqueda-del-entrenador.service.ts` (nuevo), `ficha.ts` (dos lecturas recortadas);
  - `panel-entrenador/`: `ficha-del-entrenador.service.ts`, `mis-alumnos.controller.ts`, `alcance.ts`, `mis-propuestas`;
  - `evaluaciones/`: `evaluacion.service.ts`, `recomendacion.service.ts`, `progreso.service.ts`, `lectura.ts`, los controladores;
  - `multimedia/` (041b): `subida`, `lectura`, `borrado`, `consentimiento`, `limpieza`, `archivos-en-dos-pasos.ts`, `dominio/`;
  - `caja/head-sin-ruta.ts` (dos prefijos).
- `backend/src/infraestructura/prisma/privilegios-app.ts`, `scripts/lib/rol-app.mjs`, `backend/carga/sembrar.ts`.
- `packages/contratos/src/`: `permisos.ts`, `panel-entrenador.ts`, `evaluaciones.ts`, `multimedia.ts`, `aprobaciones.ts`,
  `comentarios.ts`, `index.ts`.
- `frontend/src/modulos/`: `panel-entrenador/`, `evaluaciones/`, `aprobaciones/` (nuevo), `comentarios/` (nuevo), `multimedia/`,
  `alumnos/PaginaCarnetAlumno.tsx`, `panel-alumno/`, `panel/opciones.ts`; `rutas/Rutas.tsx`.

## Diseño

### 1. Dos preguntas distintas sobre un alumno

| Función | Responde | La usan |
| --- | --- | --- |
| `leerAlumnoVisible(tx, alumnoId)` (nueva) | ¿Es de la academia y no es `CLIENTE` ni `INACTIVO`? Si no, el 404 de la 008 | Ficha, evaluaciones, recomendación, comentarios; fotos en la 041b |
| `leerAlumnoDelEntrenador` / `leerAlumnosDelEntrenador` (012, sin cambios) | ¿Está en una de sus clases en M? | Horario, asistencia, `clases` de la ficha, P-2 |

Las clases de la ficha salen de `leerAlumnosDelEntrenador` filtrado por alumno: una lista vacía es «no es de sus clases», no un error.
Nadie usa `esAlumnoDelEntrenador` después de la 041b.

La ficha no recorta un objeto grande: `leerDatosMedicosDelEntrenador` pide tres columnas y `leerNombreDelApoderado`, dos. El esquema
estricto es la segunda comprobación. `leerFichaMedica` y `leerApoderado` quedan para el personal.

### 2. Buscador

En la transacción de la academia lee `id`, `nombres`, `apellidos`, `fecha_nacimiento` y `nivel` de los visibles y filtra con
`palabrasDelTexto`, `coincidePorNombre` y `ordenarAlumnos` (025). Con 2 000 alumnos es la misma lectura que hoy hace la lista de
recepción. El límite usa `ThrottlerStorage.increment` con la clave `buscar-alumnos:{usuarioId}`, después del permiso y antes de la base.
La regla «al menos una palabra de 3 caracteres» va en el esquema: sin ella, `"a e i"` devolvería casi a todos.

### 3. Evaluación

`PUT`, en una transacción: `bloquearActorVigente` → alumno `FOR UPDATE` → «ahora» y M → `leerAlumnoVisible` → `MES_CAMBIO` → la pendiente
y la confirmada → si el contenido ya está, devolverla → pendiente a `REEMPLAZADA` → `INSERT`. Pasa de `FOR SHARE` a `FOR UPDATE`, como la
recomendación: ahora hay dos escrituras que ordenar. Los demás caminos del alumno ya empiezan por esa fila; la prueba de concurrencia de la 013
(marcado, horario y cierre en los dos órdenes) tiene que seguir en verde. El único parcial es la red: su 23505 se reintenta una vez.

Confirmar copia con el `INSERT … ON CONFLICT` de hoy, con `actualizado_en = propuesta.creado_en`: `nivelesPorEstilo` desempata por cuándo se
evaluó, no por cuándo S abrió la bandeja.

### 4. Resolución común

`resolver(tx, actor, tabla, id, trabajo)`: actor vigente → la propuesta sin bloqueo, para conocer su alumno (404) → alumno `FOR UPDATE` →
propuesta `FOR UPDATE` → «ahora» → estado → `trabajo` → auditoría. Es el orden de la 013 y la 014, así que no se forman ciclos. La tabla
sale de la ruta, nunca del cliente: un id de comentario en `/evaluaciones/` no existe.

La respuesta es `{ id, estado }`: la web vuelve a pedir la bandeja y no hace falta devolver contenido.

### 5. Bandeja

Una transacción `REPEATABLE READ` lee hasta 201 de cada tipo por su índice parcial de pendientes y el total de cada uno; se mezclan en
memoria por `(creadaEn, id)` y se cortan en 200. Más simple que un `UNION` de cuatro formas y con la misma foto de la base. Para las
evaluaciones trae también la confirmada de cada una, en una sola consulta por las llaves.

### 6. Fotos (041b)

- La confirmación de la subida elige `PENDIENTE` o `VISIBLE` por la audiencia (`ENTRENADOR` o `ADMINISTRADOR`), dentro de su transacción.
- `leerFotoVisible` pasa a `leerFotoConfirmada`: en el reintento y en la relectura incierta valen `VISIBLE` y `PENDIENTE`.
- `leerArchivoVisible` es el único lugar que decide quién ve un archivo. Conserva `estado = 'VISIBLE'` como regla base; `PENDIENTE` se
  agrega solo para la audiencia del personal y para el autor. La consulta del alumno no nombra ningún otro estado.
- `contarDelMes` y los dos índices parciales suman `PENDIENTE`; la cola de limpieza y `borrarYAnotar`, `RECHAZADA`. Un archivo de una
  `PENDIENTE` ya terminó de escribirse, así que al rechazarla se borra y se anota sin el margen de las `DESCARTADA`.

### 7. Web

- «Alumnos» es la cuarta opción del entrenador: cabe en el menú corto (`LIMITE_MENU_CORTO = 4`). «Mis propuestas» va dentro de esa página.
- `EstadoDePropuesta` (insignia y motivo) es un componente único para evaluación, comentario, nivel y foto.
- La clave de TanStack Query de la bandeja se invalida al resolver y al recibir cualquier 409.
- El texto de búsqueda no va en la dirección ni en `sessionStorage`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Tabla `propuestas_evaluacion` | Una columna `estado` en `evaluaciones` | Con la columna, cada lectura tendría que acordarse de filtrar, y una fila única por mes no puede guardar a la vez lo confirmado y su corrección |
| DT-1 | Guardar la corrección en un `jsonb` de la fila | Repite las validaciones de la base dentro de un JSON |
| DT-2. Una fila por versión | `UPDATE` de la pendiente y un número de versión en la aprobación | Olvidar el número confirmaría algo no leído; el id no se puede olvidar |
| DT-3. Función nueva | Ampliar `leerAlumnoDelEntrenador` | La asistencia y el horario siguen siendo de sus clases, y la 038 está cambiando esa función |
| DT-4. `APROBAR_PROPUESTAS` | Reutilizar `MODIFICAR_HORARIO_ALUMNO` | El nombre de hoy ya engaña para una foto o un comentario; la 036 y la matriz lo mostrarán |
| DT-4. Dejar `/cambios-de-nivel` | Moverlo a `/aprobaciones/niveles` | Reescribiría las pruebas protegidas de la 013 para no cambiar nada |
| DT-5. `POST` y filtro en memoria | `ILIKE` como la 008, o `GET ?texto=` | `ILIKE` no ignora tildes («Pérez») y el texto en la dirección queda en registros e historial |
| DT-6. Lo pendiente de otro no se ve | Mostrarlo con su autor | Una propuesta puede estar equivocada; solo hace falta saber que ya hay un cambio de nivel en camino |
| DT-9. Lote desde la web | `POST /aprobaciones/lote` | Habría que decidir qué pasa si una de veinte falla; aquí cada foto dice lo suyo |
| Dos alcances nuevos por verbo | `TODO` para el entrenador | `TODO` le abriría `/api/alumnos/{id}/ficha` y la bandeja de fotos del administrador |

## Migraciones

1. **041a · `<marca>_propuestas_del_entrenador`:** rol, tipo, dos tablas, llaves, `CHECK`, índices, un trigger por tabla (`SECURITY INVOKER`,
   `search_path` fijo, `REVOKE ALL … FROM PUBLIC`; también en `INSERT`), RLS forzada y `GRANT` por columna.
2. **041b · `<marca>_estados_de_foto`:** solo `ALTER TYPE … ADD VALUE` (un valor nuevo no se puede usar en la transacción que lo crea;
   precedente: `20261219120000_concepto_ajuste`).
3. **041b · `<marca>_fotos_con_aprobacion`:** columnas, llave compuesta de `resuelta_por`, función del trigger, `CHECK`, índices parciales y
   `GRANT`. Las `VISIBLE` que ya existen reciben `resuelta_por = subido_por` y `resuelta_en = creado_en`, con `NO FORCE ROW LEVEL SECURITY` y el
   trigger desactivado solo alrededor de ese `UPDATE` (precedente: `20261207130000`).

Reversibles a mano, salvo los valores del enumerado. La fecha del nombre va después de la última migración en `main` al empezar. No tocan tablas
de la 037, la 038 ni la 040.

## Riesgos

- **Un alcance que se queda con el nombre viejo.** La web compara con `SUS_ALUMNOS` en siete archivos (`PaginaPanel`, `opciones`,
  `PaginaMiHorario`…). Al sacarlo de `ALCANCES`, TypeScript los marca; en la 041a todavía existe para las fotos, así que hay que buscarlo a
  mano. La prueba del inicio del entrenador lo cubre.
- **Una lectura de fotos que olvida un estado.** Hoy todas dicen `= 'VISIBLE'`; ninguna debe pasar a `<> 'ELIMINADA'`. El revisor lo busca.
- **La ficha escribe (P-2).** Un `GET` que audita rompe la idea de «solo lectura» de la 012: la escritura queda en una función aparte, con su
  prueba, y no ocurre con los alumnos de sus clases.
- **Muchas pruebas pasan de 404 a 200.** Es donde más fácil se debilita una: cada caso retirado necesita su reemplazo (`CLIENTE`, `INACTIVO`, B)
  y el revisor compara el número de casos.
- **Cruce con la 038a** en `panel-entrenador/` y `multimedia/`: la segunda en unirse actualiza su rama y corre esas carpetas.
