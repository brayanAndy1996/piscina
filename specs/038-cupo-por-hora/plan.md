# 038 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, dos migraciones, `seed.ts`; `backend/carga/`.
- `backend/src/modulos/`: `clases`, `matriculas`, `inscripciones`, `mensualidades`, `pagos`, `evaluaciones`, `asistencia`,
  `cierres`, `recuperables`, `clases-particulares`, `alumnos`, `panel-entrenador`, `dashboard`, `reportes`, `configuracion`.
- `packages/contratos/src/`: `horario`, `planes`, `clases`, `inscripcion`, `mensualidades`, `solicitudes`, `asistencia`,
  `cierres`, `clases-particulares`, `recuperables`, `lista-alumnos`, `dashboard`, `reportes-asistencia` y `cupos-por-hora` (nuevo).
- `frontend/src/modulos/`: `configuracion`, `planes`, `clases`, `inscripcion`, `mensualidades`, `alumnos`, `asistencia`,
  `cierres`, `clases-particulares`, `recuperables`, `dashboard`, `reportes`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.

## 1. El modelo del horario (DT-2)

Hoy `matricula_clases` guarda el id de la clase y de ahí salen el cupo, la asistencia, las faltas y el entrenador. Se
compararon tres formas de que el alumno tenga un horario sin clase:

| | A. `clase_id` nulo y guardado | **B. Se calcula (elegida)** | C. Clase provisional sin entrenador |
| --- | --- | --- | --- |
| Qué se guarda | Día, hora y el id de la clase cuando existe | Día, hora y nivel | Igual que hoy: el id de una clase, con `entrenador_id` nulo |
| Cuando se crea la clase | Hay que actualizar todas las matrículas de ese bloque, con bloqueos y carreras con inscripciones a la vez | Nada: la lectura siguiente la encuentra | Hay que «convertir» la provisional |
| Vigencia por mes (D-40) | Cambiarla obliga a unir o soltar meses | La condición lleva el mes de la matrícula | El índice único del bloque impide la provisional de diciembre junto a la clase de enero |
| Entrada pública | Solo escribe su matrícula | Solo escribe su matrícula | Un anónimo crea filas en `clases` |
| Consumidores | Cambian los que asumen clase | Cambian los que asumen clase, en una sola vista | Casi ninguno, pero todos deben saber que una clase puede no ser una clase |
| Riesgo | Un camino que olvide unir deja al alumno sin entrenador para siempre | Un mes pasado puede mostrar otra clase (aceptado) | Reglas de 004 y 031 con excepciones |

B gana porque «se une sola» deja de ser un proceso: no hay nada que sincronizar, así que no hay carrera ni olvido posible. El
índice `clases_nivel_bloque_activo_key` ya garantiza como mucho una clase activa por nivel, día y hora. El nivel va en la fila,
y no se lee de `alumnos.nivel`, porque aprobar un cambio de nivel no mueve al alumno de su clase (013, criterio 20).

```sql
CREATE VIEW horarios_con_clase WITH (security_invoker = true) AS
SELECT mh.academia_id, mh.matricula_id, mh.dia_semana, mh.hora_inicio, (mh.hora_inicio + interval '1 hour')::time(0) AS hora_fin,
       mh.nivel, mh.agregada_en, c.id AS clase_id, c.entrenador_id
  FROM matricula_horarios mh
  JOIN matriculas m ON m.academia_id = mh.academia_id AND m.id = mh.matricula_id
  LEFT JOIN clases c ON c.academia_id = mh.academia_id AND c.activo AND c.nivel = mh.nivel
   AND c.dia_semana = mh.dia_semana AND c.hora_inicio = mh.hora_inicio
   AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= make_date(m.anio, m.mes, 1))
   AND (c.vigencia_fin    IS NULL OR c.vigencia_fin    >= make_date(m.anio, m.mes, 1));
```

`security_invoker` hace que la RLS de las tres tablas valga para quien consulta; el criterio 124 de 001 ya exige esa opción en
toda vista. Descartada: una vista llamada `matricula_clases` con la forma vieja y `JOIN`, que ocultaría en silencio los horarios
sin clase en cada consumidor que nadie revisara.

### Consumidores (038a)

| Consumidor | Hoy | Queda |
| --- | --- | --- |
| Ocupación y prioridad (`matriculas/ocupacion.ts`) | `matricula_clases.clase_id` | (a) la vista, por `clase_id`; (b) `matricula_horarios` por día y hora |
| Inscripción, renovación, horario, nivel (escriben) | Insertan ids | (a) traducen los ids a día, hora y nivel; (b) reciben `horario` |
| Marcado (`asistencia/lectura.ts`) | Sesión = clase | Sesión = fila del horario, con `clase_id` o nulo; se identifica por la hora. `FOR KEY SHARE` solo sobre las clases que existan |
| Otro horario (`lectura-autorizacion.ts`) | «No es su clase» por id | Por el id de las clases unidas a su horario con la vista (030); un horario suyo sin clase lo rechaza el `POST` con `EN_SU_HORARIO`; la clase pedida sigue siendo obligatoria (P-2) |
| Faltas (`faltas.service.ts`) | `JOIN clases … activo` | La vista con `LEFT JOIN`; conflicto por alumno, fecha y hora; las comparaciones de hora usan `asistencias.hora_inicio` |
| Consulta del mes, R5 | `JOIN clases` | `hora_inicio` de la fila |
| Cierres (`cierres/lectura.ts`) | Clases y sus alumnos | La vista; los sin clase, en `horariosSinClase` |
| Recuperación de cierre, agenda | Sobre una clase | Igual; los alumnos salen de la vista |
| Entrenador (`alumnos-del-entrenador.ts`: horario, ficha, evaluaciones, fotos) | `clases JOIN matricula_clases` | `horarios_con_clase` con `entrenador_id`; única fuente, como hoy |
| Asistencia de hoy, R4 (`lectura-por-rango.ts`) | (clase, fecha) | (clase o nivel, fecha, hora) |
| Carnet, seguimiento, bandeja, ticket, panel, mensualidades, R7 | `JOIN clases` por hora | La vista, con `id` nulo |
| Lista por clase (025b), dashboard | Por clase | (a) la vista; (b) por hora |
| Particulares (`disponibilidad.ts`) | Clases del entrenador | Sin cambios: no mira matrículas |

### Asistencias y faltas

`nivel` y `hora_inicio` se copian al registrar. Con eso los triggers de cierre dejan de leer `clases`, y una sesión sin clase
queda igual de protegida. `asistencias_particular_coherente` pasa a: particular ⇒ matrícula, clase, nivel y hora nulos; grupo ⇒
matrícula, nivel y hora no nulos, y clase no nula si es `RECUPERACION` o `FUERA_HORARIO`. Los únicos «una por día», «una por
recuperación» y «una por agendada» no cambian.

## 2. El cupo y su bloqueo (DT-3)

El cupo es el mismo de lunes a sábado, así que hay una fila por academia y hora. Esa fila es a la vez el dato y el bloqueo,
como lo era la fila de la clase (D5 de 004).

| Alternativa | Por qué no |
| --- | --- |
| Consultivo por academia, día y hora (hasta 6 por operación) | No se ve en la tabla; tomarlos uno por uno pide un orden a mano; editar el cupo tendría que tomar 6 por hora |
| Una fila por día y hora (90) | Repite el dato seis veces y puede desigualarse; solo evita la espera entre días |
| Un consultivo por academia | Serializa toda la academia, también horas sin relación |
| Contador de ocupados en la fila | Se desincroniza con reservas que vencen solas (D5 de 004) |

Ventajas de la fila por hora: una inscripción pública toca **una** fila (una sola hora para todos sus días) y, en la 039, una de
doce meses también. La fila que no existe significa «cerrada»: nadie puede entrar, así que no hay nada que ordenar; la primera
escritura la crea el `PUT`, que se ordena con el consultivo `cupos-por-hora:{academia}`.

**Conteo (después de bloquear):** `contarOcupacionPorHora(tx, horas, mes, ahora)` y `contarOcupacionDeLaHoraElDia(tx, hora, fecha,
ahora)` comparten el fragmento «matrícula que ocupa» de 025b; `extrasPorFechaYHora` une agendadas, autorizadas y afectados de
las recuperaciones de cierre. `contarReservasDePrioridad` agrupa por día y hora. `cupoLibre` (puro) no cambia de fórmula.
`cuposParaInscripcionNueva` recibe `{ horario, meses }` como listas, aunque hoy sea un mes, para que la 039 no la cambie.

### Quién bloquea

| Operación | Hoy | Queda | Horas |
| --- | --- | --- | --- |
| Envío público y de recepción | `bloquearClasesParaCupo(claseIds)` | `bloquearHorasParaCupo` | Las elegidas |
| Cancelar una solicitud | Las clases de la matrícula | Igual, por hora | Las de la matrícula |
| Renovación (efectivo y comprobante) | Las elegidas | Igual | Las elegidas |
| Cambio de horario y de nivel | Las que salen y entran | Igual | Las que salen y entran |
| Cobro, comprobante (recepción y seguimiento), aprobar y rechazar | Las de la matrícula | Igual | Las de la matrícula |
| Agenda y autorización | La clase | Hora y después la clase (`bloquearClase`, `FOR UPDATE`) | La de la clase, leída antes: no cambia nunca |
| `PATCH` de una clase | La clase | Hora y después la clase | La de la clase |
| Recuperación de cierre | Nada | Hora destino (y la anterior si cambia) | Después del consultivo de cierres |
| `PUT` de cupos | — | Consultivo propio y las horas | Las pedidas |
| Marcado normal, faltas, crear una clase | Nada de cupo | Nada: no mueven cupo | — |

**Sin ciclos:** `cupos_por_hora` va siempre después de `clases_recuperables` y antes de `clases`; cada operación la toma en una
sola sentencia ordenada por hora; nadie toma después una fila anterior del orden (criterio 33). El marcado conserva su `FOR KEY
SHARE` de clases, que solo espera al `PATCH`, la agenda y la autorización.

## 3. Entregas y estado intermedio

- **038a:** los servicios siguen recibiendo `claseIds` y comprobando el aforo por clase. El horario sin clase no se puede crear
  por la API todavía; las pruebas lo siembran. `main` queda igual para el usuario, salvo las horas de P3.
- **038b:** contratos, bloqueo y pantallas cambian a la vez, porque una vía que siga contando por clase rompería el cupo de
  todas. El paso del plan ya pide días y hora; el orden de los pasos y «¿Desde cuándo?» siguen como en la 037 hasta la 038c.
- **038c:** formulario y `planes[].meses`.

## 4. Formulario

- `horas` trae el cupo por día; la web calcula el menor de los días elegidos (función pura `horasParaDias`, con pruebas). El
  servidor no confía en eso: decide con las filas bloqueadas.
- La señal de recepción es la de hoy (`useSesionAcademia` en la web, la cookie en la API); no hay un campo «soy recepción».
- `quien` es un campo del formulario y del borrador. `construirEnvio` manda al apoderado solo si la fecha es de un menor.
- Al pedir otro mes, la clave de la consulta lleva el mes; los planes no dependen de él.

## 5. Reportes

`leerSesionesPorRango` agrupa por (fecha, hora de sesión, clase o nivel). `porHora` se arma en el dominio con las sesiones **sin**
filtro de clase, nivel ni entrenador y el cupo de ahora. R11 usa la misma función que el dashboard y que `GET
/api/clases/ocupacion`: una sola lectura, `leerOcupacionDeLaSemana(tx, mes, ahora)`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tres entregas: modelo, cupo, formulario | Dos (cupo con modelo; formulario) | La 038a se prueba con las reglas y pruebas de hoy; juntas, la entrega pasa de lo revisable en 3 rondas |
| **DT-2.** La clase unida se calcula con nivel, día, hora y mes | Guardar el id nulo; clase provisional | Sección 1 |
| **DT-3.** Bloqueo con la fila de la hora | Consultivos; 90 filas; contador | Sección 2 |
| **DT-4.** Vista con `security_invoker` como única definición | Repetir el `JOIN` en 25 consultas o un fragmento por módulo | Una sola regla que probar; el catálogo de 001 ya la vigila |
| **DT-5.** Lo registrado no cambia al crear la clase | Rellenar `clase_id` de lo pasado | La app no tiene `UPDATE` de asistencias; ese día no hubo entrenador asignado |
| **DT-6.** Hora cerrada = cupo 0, `SIN_CUPO` | Un código `HORA_CERRADA` | Una regla y un camino; la web no la ofrece |
| **DT-7.** Cupo de 1 a 500; cerrar es dejarlo vacío | 20 a 50 (RN-11, reemplazada); aceptar 0 | D-43 no fija límites; 500 solo evita errores de tecleo; un único modo de cerrar |
| **DT-8.** Una clase con alumnos sigue sin desactivarse | Dejarla y que queden sin entrenador | DR-5 de 004 no está entre las reglas que D-43 cambia; se cambia el entrenador o se mueve a los alumnos |
| **DT-9.** R11 conserva `ocupacion-aforo` y `OCUPACION_AFORO`; en pantalla, «Ocupación por hora» | Renombrar | Evita tocar la base de la 034b sin ganar nada |
| **DT-10.** La migración copia lo que cabe y se detiene con domingos | Convertir o borrar domingos | No hay datos reales; mejor un mensaje que perder datos en silencio |
| **DT-11.** «¿A quién inscribes?» no viaja a la API | Enviarla y compararla | La edad sale de la fecha; un dato más que validar y que puede contradecirla |
| **DT-12.** Los planes de otro nivel se ven desactivados | Ocultarlos, como hoy | D-43 punto 5 pide mostrar todos; así se entiende por qué no se pueden elegir |

## Migraciones

1. `<marca>_horario_de_matricula` (038a): comprueba el rol; se detiene si hay domingos («Recrea la base de desarrollo: hay
   clases, planes o particulares en domingo»); crea tabla, políticas, privilegios, trigger y vista; copia desde
   `matricula_clases` con `JOIN clases`; suma y rellena `nivel` y `hora_inicio`; cambia CHECK, único y triggers; borra
   `matricula_clases` y sus funciones.
2. `<marca>_cupos_por_hora` (038b): tabla, políticas y privilegios; quita `clases.aforo`. No inventa cupos.

Prisma no conoce la vista, los CHECK, las políticas ni los triggers: van a mano, como siempre.

## Riesgos

- **Una consulta que siga usando `JOIN clases`** esconde a los alumnos sin entrenador. Mitigación: la tabla se borra (compila o
  falla), la lista de consumidores de arriba y una prueba por consumidor con un alumno mixto (una fila con clase y otra sin).
- **Una vía que olvide el bloqueo de la hora.** Mitigación: criterio 32 por pares y una prueba que espera en `pg_locks` por cada
  fila de la tabla «Quién bloquea»; `bloquearClasesParaCupo` se borra.
- **La vista en consultas de toda la academia** (faltas, dashboard, R4): se apoya en el índice único parcial del bloque; se mide
  con la siembra de la 026 antes de cerrar cada entrega.
- **Utilidades de prueba que oculten un cambio:** la traducción de `claseIds` a `horario` vive en una sola función y se revisa
  aparte; los cupos por defecto de las siembras son 50 y cada prueba de cupo escribe el suyo.
- **Preparar la 039:** el horario es el mismo para todos los meses, el bloqueo no depende del mes, y `meses` ya es una lista por
  plan; no queda nada que deshacer.
