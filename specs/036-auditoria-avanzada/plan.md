# 036 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma` y dos migraciones, una por entrega. La semilla no cambia.
- `backend/src/modulos/consulta-auditoria/` (nuevo):
  - `consulta-auditoria.controller.ts`, `lista.service.ts`, `detalle.service.ts`, `opciones.service.ts`; en la 036b, `datos-anteriores.service.ts` y `exportacion.ts`;
  - `lectura.ts` (la consulta por tramos), `objetos-del-alumno.ts` (criterio 10), `referencias.ts` (nombres de lo referido, por lotes);
  - `dominio/`, puro: `catalogo.ts`, `formato.ts`, `descripcion.ts` (de un registro y sus nombres, a las palabras).
- `backend/src/modulos/reportes/`: `ReportesModule` exporta `ExportacionService`. Nada más cambia.
- `backend/src/modulos/caja/head-sin-ruta.ts`: suma `/auditoria`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs` (036b).
- `packages/contratos/src/`: `auditoria.ts` (nuevo: consulta, respuestas y tipos con su nombre) y `permisos.ts`.
- `frontend/src/modulos/auditoria/` (nuevo) y `panel/opciones.ts`. `ElegirAlumno` sale de `reportes/FiltrosDeAsistencia.tsx` a un archivo propio, sin cambiarlo.
- `backend/carga/`: un generador de registros para la medición. `e2e/`: una prueba y su siembra.
- **Sin cambios** en `modulos/auditoria/` (insertar y las dos lecturas de R13) ni en ningún servicio que registra.

## Diseño

### 1. El catálogo: solo sale lo que está escrito

`CATALOGO` es un objeto por `accion`: `{ nombre, tipo, motivo: 'SI' | 'PANTALLA' | 'NO', datos: [...], ocultos: [...] }`. Cada dato dice su clave, su etiqueta, su formato (`monto`, `fecha`, `mes`, `horario`, `estado`, `persona`, `clase`…) y si
viene de `datos_antes`, `datos_despues` o los dos.

`describir(registro, nombres)` recorre **el catálogo, no el JSON guardado**: una clave que nadie nombró no tiene por dónde salir. Después compara las claves guardadas con `datos` y `ocultos`; si sobra alguna, `hayOtrosDatos` y un `warn` con la
acción y la clave. Cada formato valida su valor: si no tiene la forma esperada, «No se puede mostrar», sin lanzar.

La lista, el detalle y el Excel usan la misma función, así que no pueden decir cosas distintas. La respuesta ya sale en palabras: la web no traduce códigos.

`accion` sigue siendo `string` en `EntradaAuditoria`. La prueba del criterio 15 lee los archivos de `backend/src/modulos`, junta las operaciones que se registran (literales, constantes `ACCION_*` y condicionales) y exige que estén en `CATALOGO`; las de
`academias.service.ts` van a la otra tabla y se excluyen por su función, no por su nombre.

### 2. La lista

`leerPagina(tx, { inicio, finExclusivo, tipo, quien, alumnoId, despuesDe, limite })`:

- El rango va en instantes (`instantesDelRangoEnLima`), nunca con `AT TIME ZONE` sobre la columna, para poder usar el índice.
- La posición es `(fecha_hora, id) < (fecha_hora, id del último)`, leída de A por su id. Se piden 51 para saber si `hayMas`.
- Cada filtro se convierte en **tramos**, y cada tramo es un `LATERAL (SELECT … WHERE igualdad exacta ORDER BY fecha_hora DESC, id DESC LIMIT 51)`; al final se juntan y se queda con los 51 primeros:

  | Filtro | Tramos | Índice |
  | --- | --- | --- |
  | Ninguno | Uno | `(academia_id, fecha_hora, id)` |
  | `quien` | Uno | `(academia_id, actor_tipo, actor_id, fecha_hora, id)` |
  | `tipo` | Uno por operación del tipo | `(academia_id, accion, fecha_hora, id)` |
  | `alumnoId` | Uno por objeto del alumno | `(academia_id, entidad, entidad_id, fecha_hora, id)` |

  Con varios filtros manda el más estrecho (alumno, quién, tipo) y los demás se aplican dentro del tramo. «Otras» es el índice por fecha con `accion <> ALL(catálogo)`.

Con `ORDER BY … LIMIT` sobre un índice que ya tiene ese orden no hace falta que la base estime cuántas filas hay: por eso aguanta sin estadísticas (lección de la F1 de la 043b y la F5 de la 045b).

### 3. Los objetos de un alumno

`objetosDelAlumno` da pares `(entidad, id)` con un `UNION ALL`, cada rama por su índice: `alumno`; su cuenta (`usuario`); `solicitud_inscripcion`, `cobro` y `matricula`; `pago` por cobro y por clase particular; `movimiento_caja` por pago;
`asistencia`; `clase_particular`; `clase_recuperable`; `solicitud_cambio_nivel`; `propuesta_evaluacion`; `comentario_alumno`; `multimedia` y `consentimientos`. `pagos` no tiene índice por alumno, por eso se llega desde el cobro.

Las descargas filtradas por un alumno (`AUDITORIA_DESCARGADA`) no son un registro sobre él.

### 4. Nombres de lo referido

`referencias.ts` junta los ids de la página y hace una consulta por tabla con `= ANY`, siempre con `academia_id`. De cada persona, solo nombres, apellidos, rol y estado. En el Excel se hace por lotes de 500.

El Superadmin se nombra por `actor_tipo`: la RLS no deja leer `superadmins` desde una academia, y no hace falta.

### 5. Excel (036b)

Una `DefinicionDeReporte` más, con `antesDeEntregar` (044): cola, orden, nueva comprobación de la sesión y nombre del archivo ya existen. La lectura es la misma de la lista, con `limite` 5 001. El rango y los filtros se resuelven otra vez al tocar el
turno. `antesDeEntregar` empieza con `bloquearActorVigente`.

### 6. Datos anteriores (036b)

Las columnas `valores_antes_visibles` y `valores_despues_visibles` son `GENERATED ALWAYS AS (CASE WHEN jsonb_typeof(valores_…) = 'object' THEN valores_… - ARRAY[los cinco campos de salud] END) STORED`. El `CASE` hace
falta: quitar claves de un texto o un número da otro error (22023), y una prueba protegida de la 042 exige 23514; lo mismo en el CHECK. La app recibe `SELECT` solo de esas dos. `valores_antes` y `valores_despues` siguen cerradas: un
error en la API no puede leer una alergia porque la base no se la da.

Quitar por nombre dejaría pasar un campo de salud **nuevo**. Lo evita el CHECK: los valores solo pueden tener los 21 campos conocidos hoy. Quien agregue uno tiene que cambiar esa lista y decidir.

Que un dato de salud cambió se sabe por `datosDespues.campos` del registro, que solo guarda nombres.

La consulta escribe: actor vigente → bloqueo consultivo por persona, edición y día (como `registrarConsultaDeFicha`) → registro si hoy no lo hay → lectura. Es un `GET` que registra, igual que la ficha de la 041.

### 7. Si Bryan responde otra cosa

- **P-1, B:** sin columnas nuevas ni CHECK; `SELECT` de las dos columnas originales, y cambia una prueba protegida más: los casos 42501 de `modelo.test.ts`. El criterio 23 pierde `reservado`.
- **P-2, todos en pantalla:** cambia la columna «Motivo» del catálogo y el criterio 13.
- **P-3, no:** desaparecen el criterio 24, la mitad del 28 y dos operaciones del catálogo.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** `VER_AUDITORIA` | Reutilizar `EXCEPCIONES_ADMINISTRADOR` o `GESTIONAR_USUARIOS` | D-43 punto 13 ya tuvo que separar R13 de un permiso compartido. Cuesta tocar siete pruebas que cuentan filas |
| **DT-2.** Lista de lo que sí se ve | Lista de lo que se oculta | Con lo segundo, olvidar un nombre muestra un dato; con lo primero, solo falta un renglón |
| DT-2 | Traducir en la web | Los códigos y los valores sin filtrar llegarían al navegador |
| **DT-3.** Objetos del alumno al leer | Columna `alumno_id` en `auditoria` | Habría que rellenar los registros viejos, y el criterio 1 prohíbe cambiarlos; además tocaría todos los servicios que registran |
| **DT-4.** Por posición, con «Ver más» | Número de página y total | Contar 100 000 filas en cada clic es lento, y un registro nuevo movería las páginas |
| **DT-5.** Disparador por fila | Solo los privilegios de hoy | El dueño, que usan las migraciones y las tareas a mano, todavía podría cambiar una fila |
| DT-5 | Bloquear también `TRUNCATE` | `limpiarBase` vacía todas las tablas antes de cada prueba |
| **DT-6.** Columnas calculadas por la base | Filtrar en la API | Es lo que la 042 quiso evitar: bastaría olvidar un filtro |
| DT-6 | Vista o función con permisos del dueño | Los criterios 124 y siguientes de la 001 las prohíben |
| **DT-7.** Prueba que lee el código | Que `accion` sea un tipo cerrado | Decenas de pruebas protegidas insertan operaciones inventadas |
| **DT-8.** IP solo del personal | La IP de todos | La de quien se inscribe es un dato suyo y la 044 tampoco lo muestra |
| **DT-9.** No registrar la consulta | Registrar cada lista | El registro se llenaría de lecturas de sí mismo |
| **DT-10.** Módulo `consulta-auditoria` | Dentro de `auditoria/` o de `reportes/` | `reportes` ya importa `auditoria`: habría un ciclo. No es un reporte: tiene otro permiso y otra pantalla |

## Migraciones

Con fecha posterior a la de la 035a (`20261229120000_asistencia_entrenadores`).

1. `<marca>_auditoria_inalterable` (036a):
   - función `public.registro_inalterable()` (`SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`), que lanza 23514 sin datos en el mensaje, y un disparador `BEFORE UPDATE OR DELETE … FOR EACH ROW` en las tres tablas;
   - los cuatro índices de `auditoria`, después quitar `auditoria_academia_id_fecha_hora_idx`; e índice de `clases_particulares (academia_id, alumno_id)`.
2. `<marca>_datos_anteriores_visibles` (036b): las dos columnas calculadas, el CHECK `cambios_datos_alumno_campos_conocidos` sobre las dos columnas originales, y los `GRANT SELECT` por columna.

Ninguna cambia filas a mano ni exige recrear las bases. No hay paquetes ni variables nuevas.

## Riesgos

- **Una prueba protegida que cambie o borre registros como dueño.** No se encontró ninguna que falle: `rls-todas-las-tablas` intenta borrar uno y, si no puede, sigue por su otro camino. No se ejecutaron.
- **Prisma y las columnas calculadas:** `schema.prisma` no las conoce como tales. Se declaran opcionales y nunca se usa el delegado del modelo (ya está prohibido en la 042). Se comprueba que `prisma generate` y las migraciones no propongan quitarlas.
- **Cuatro índices más en una tabla que se escribe en cada operación.** Se mide (criterio 20). Si pesan, el de `quien` es el primero que se puede quitar.
- **Un alumno de años puede tener cientos de objetos** (cada asistencia registrada es uno). Se mide con 1 000.
- **Filtros que casi no encuentran nada:** `quien` con un tipo que esa persona nunca hizo recorre todos sus registros del periodo. Acotado por los 12 meses; se mide con 100 000 de una sola persona. Si no cumple, se parte también por operación.
- **«Otras» en 12 meses sin resultados** recorre el índice por fecha entero. Es el peor caso de la medición.
- **El Excel de 5 000 filas frena el proceso cerca de medio segundo** (deuda (a) de la 033a). Está dentro del límite del criterio 29.
- **Cruce con la 035:** la 036a empieza con la 035a en `main`; la 035b no registra operaciones nuevas.

## Medición (criterios 20 y 29)

### 036a (criterio 20), 28/12/2026

Carga de la 026 (5 academias, 12 meses) y, encima, `backend/carga/registros-auditoria.ts`: 500 000 registros al azar en cinco años en cada una de las dos primeras academias, más 100 000 de una sola persona en
los últimos 12 meses y un alumno con 1 000 objetos (unas 610 000 filas por academia). PostgreSQL 16 en el contenedor de la nube (4 núcleos), API compilada, `backend/carga/medir-auditoria.ts`: lista de 12 meses,
7 peticiones por caso, «mediana / peor» en ms. «Sin estadísticas»: autovacuum apagado en `auditoria`, sus estadísticas borradas y `reltuples = -1`.

| Caso (primera página; la lejana no es más lenta) | Sin estadísticas | Con `ANALYZE` |
| --- | --- | --- |
| Sin filtros | 104 / 158 | 18 / 39 |
| Tipo frecuente / poco frecuente | 11 / 15 · 7 / 9 | 11 / 15 · 8 / 10 |
| «Otras», sin resultados (el peor de tipo) | 89 / 90 | 90 / 105 |
| Persona con 100 000 en el año | 9 / 11 | 11 / 13 |
| Web / AquaGestión / Sistema | 88 / 90 · 86 / 89 · 77 / 84 | 15 / 16 · 66 / 77 · 23 / 25 |
| Persona que no existe | 6 / 7 | 6 / 8 |
| Alumno con 1 000 objetos / inexistente | 16 / 20 · 7 / 10 | 18 / 21 · 7 / 10 |
| Persona + tipo poco frecuente / + «Otras» sin resultados | 23 / 26 · 60 / 64 | 23 / 26 · 34 / 37 |
| Los tres filtros, con y sin resultados | 15 / 22 · 14 / 15 | 16 / 17 · 15 / 17 |
| Detalle / opciones | 5 / 8 · 5 / 6 | 6 / 9 · 5 / 8 |

**Registrar una operación** (2 000 inserciones seguidas, ms cada una): con el índice de antes, 0,23 a 0,27; con los nuevos, 0,22 a 0,24. La diferencia es ruido, muy lejos de los 5 ms.

La prueba del plan es `backend/test/integracion/consulta-auditoria/plan.test.ts` (120 000 filas de una sola academia).

### 036b (criterio 29), 28/12/2026

La misma base de carga (500 000 registros por academia en cinco años, más los casos pesados), sin estadísticas de `auditoria` ni de `cambios_datos_alumno`, con la API compilada y `backend/carga/medir-auditoria-excel.ts`. Las 5 000 filas
son copias de registros al azar, de todas las clases y con sus objetos de verdad, en un mes sin otra cosa. Mientras se arma cada archivo, otra academia pide su lista sin parar. 5 peticiones por caso, en ms.

| Caso | Mediana / peor | Lo que más esperó la otra academia |
| --- | --- | --- |
| Excel de 5 000 filas (197 KB) | 631 / 849 | 277 |
| Dos a la vez de 5 000 filas | 998 y 1 004 | 250 |
| Más de 5 000, sin filtros (422) | 161 / 192 | 68 |
| Más de 5 000, un tipo (422) | 65 / 77 | 55 |

**Datos anteriores** (100 000 ediciones en una academia): la primera vez, que registra, 8 / 16; otra vez el mismo día, 5 / 9; 50 pedidos a la vez de una misma edición o de 50 distintas, todos 200, el peor 303, y la otra academia, 326.

## Precisiones de las pruebas protegidas (28/12/2026)

- **Operaciones que solo guardan el «antes»** (permiso retirado, llegada anulada, plan eliminado): el detalle muestra el dato una sola vez, como valor, sin `antes`.
- **`cambios_datos_alumno` y el dueño:** sin política de `UPDATE` ni `DELETE`, un dueño que no es superusuario toca 0 filas y el disparador no llega a dispararse; nada cambia. Con superusuario, 23514. Las dos cumplen el criterio 1.
- **Cada operación nueva** se suma al catálogo de la spec y a `catalogo-de-la-spec.ts`, que es protegido. La 036b suma dos.

## Precisiones de la implementación (036a)

- **Índice de «quién» sin `actor_tipo`:** `(academia_id, actor_id, fecha_hora, id)`. Con la seguridad por fila, la igualdad de un tipo enumerado no es «a prueba de fugas» y PostgreSQL no puede usarla como
  condición de índice: el de `(actor_tipo, actor_id)` no habría servido. La web, AquaGestión y el sistema van por el índice por fecha, con el actor como filtro (acotado a 12 meses: tabla de arriba).
- **Un índice más, `multimedia (academia_id, alumno_id)`:** el que había solo cubre las fotos no borradas, y el filtro por alumno también trae las borradas.
- **Tramos de un alumno:** el rango y la posición van como filtro, no como condición del índice. Un objeto tiene pocos registros y así, sin estadísticas, el índice por fecha no puede ganar al suyo.
- **Sin estadísticas y con pocas filas** (menos de unas 40 000), el planificador puede elegir el índice por fecha para los filtros de persona y tipo: sigue siendo un índice acotado por el rango.
- **«Recuperación o extra»** se arma de `recuperacion`, `recuperacionAgendada` y `claseExtra`: con `claseExtra`, «Clase extra».
- **«Sobre qué fue»** de un ingreso o egreso: «Movimiento de la caja del …», sin el número (la lista no lleva valores).
- **`tieneDatosAnteriores`** ya es verdadero cuando la edición guardó valores; la ruta que los lee llega en la 036b.

## Precisiones de la implementación (036b)

- **Migración `20261231120000_datos_anteriores_visibles`.** Las columnas generadas tienen una guarda más que el plan: si la fila guardara un campo que no está entre los 21, su columna visible queda `{}` (quitar por nombre no bastaría).
  El CHECK se crea `NOT VALID` y se valida en el mismo paso; si hubiera una fila con un campo desconocido, la migración avisa y sigue: el CHECK rige para lo nuevo y de esa fila no se entrega nada. El código de la 042 nunca escribió otro campo.
- **`schema.prisma`** repite la expresión de las dos columnas en `dbgenerated`, tal como la devuelve `prisma db pull`: sin eso, `migrate dev` propondría quitarla.
- **Excel.** Primero se leen solo los ids, con `LIMIT` 5 001 en cada tramo y en el total (el 422 no lee ninguna fila entera); luego, por lotes de 500, con la misma función que arma el detalle, cediendo el proceso entre lotes.
  Un texto de más de 32 767 caracteres (lo que admite una celda) se corta con «…».
- **Motivo de una operación sin columna de motivo («—»).** Si un registro trajera uno, el detalle devuelve `motivo: null` (antes, «no se muestra»), para que el Excel diga lo mismo (criterios 26 y 27).
- **«Celular del apoderado»** en el detalle y en los datos anteriores, como en el formulario.
- **Datos anteriores.** La respuesta recorre los 21 campos conocidos. Con la entrada del día ya escrita no se toma el bloqueo consultivo.
- **Registro de la descarga:** entidad `auditoria`, «sobre qué fue» «Auditoría»; los filtros se guardan con su código o su id y el detalle los dice en palabras. El de los datos anteriores es un registro sobre el alumno.
