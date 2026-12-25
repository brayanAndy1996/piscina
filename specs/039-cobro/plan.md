# 039 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, tres migraciones, `seed.ts`; `backend/carga/`.
- `backend/src/modulos/`: `descuentos` (se borra), `inscripciones` (y `inscripciones/aperturas`, que se borra), `matriculas`,
  `mensualidades`, `pagos`, `caja` (`lecturas-por-rango.ts`), `reportes`, `auditoria` (`lectura-reportes.ts`), `asistencia`
  (`faltas.service.ts`, `lectura.ts`), `alumnos` (`dominio/matricula-del-carnet.ts`), `panel-alumno`, `evaluaciones`, `cierres`,
  `recuperables`, `planes`, `configuracion`.
- `packages/contratos/src/`: `descuentos` (se borra), `inscripcion`, `mensualidades`, `pagos`, `solicitudes`, `reportes`,
  `reportes-asistencia`, `permisos`, `configuracion`, `panel-alumno`, y `periodo` (nuevo).
- `frontend/src/modulos/`: `descuentos` (se borra), `inscripcion`, `solicitudes`, `mensualidades`, `pagos`, `seguimiento`, `clases`,
  `configuracion`, `reportes`, `panel`, `panel-alumno`, `alumnos`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.

## 1. El dinero (039a)

`matriculas/dominio/cobro.ts` queda con `diasDelMes`, `clasesRestantes` (informativa y para `SIN_CLASES_EN_EL_MES`) y
`totalDelCobro`. El cálculo es `precioPlan.times(meses).ceil()` con `Decimal`: sin división ya no hacen falta las fracciones de
`bigint`. `pagos/dominio/total.ts` desaparece: el panel, el seguimiento, el ticket, la bandeja y el cobro llaman a la misma función
con lo guardado.

El ajuste al renovar viaja en el mismo pedido y no en una ruta aparte, porque una renovación nace ya pagada o con su comprobante: no
hay un momento en que esté registrada y sin pagar para ajustarla después. El servicio comprueba `puede(rol, 'AJUSTAR_MONTO_COBRO')`
si viene `ajuste`, antes de abrir la transacción. `DATOS_RENOVACION_LARGO_MAXIMO` pasa de 2048 a 4096: un motivo de 200 caracteres
con tildes escapadas ocupa hasta 1200 bytes.

R9 lee `movimientos_caja → pagos → matriculas` (en la 039b, `cobros`) con `monto_ajustado` no nulo; R1 usa el mismo fragmento, así
que no pueden divergir. R13 sigue leyendo la auditoría `MATRICULA_MONTO_AJUSTADO`: la renovación la escribe también.

## 2. El cobro de varios meses (039b, DT-2)

Hoy un pago apunta a una matrícula y el monto vive en ella. Se compararon tres formas de que un pago cubra N meses:

| | A. Tabla puente `pago_matriculas` | **B. Tabla `cobros` (elegida)** | C. Una matrícula de varios meses |
| --- | --- | --- | --- |
| Dónde está el monto y el ajuste | Repartido entre N matrículas, o repetido | Una vez, en el cobro | En la matrícula |
| «Un pago abierto» | Un índice sobre la tabla puente no puede ver el estado del pago | Índice único parcial en `pagos (cobro_id)` | Como hoy |
| Reintentar tras un rechazo | Hay que volver a unir las N y no olvidar ninguna | El mismo cobro; un `UPDATE … WHERE cobro_id` | Como hoy |
| Asistencia, faltas, cupo, cierre de mes | Sin cambios | Sin cambios: siguen por matrícula y mes | Todo cambia: clases y cierre son mensuales (RN-23) |
| Riesgo | Un estado a medias | Migrar los que leen `pagos.matricula_id` | Reescribir 009, 010, 017, 018 y 038 |

B gana porque «todo junto» deja de depender del código: las N matrículas cambian con una sentencia por `cobro_id`.

- **Se borran** `pagos.matricula_id` y `matriculas.solicitud_id` en vez de conservarlas (DT-3). Una consulta que las siga usando falla
  al ejecutarse; si se conservaran con la primera matrícula, los meses 2 a N quedarían sin faltas ni verificación en silencio.
- **Llave compuesta** `matriculas (academia_id, cobro_id, alumno_id, plan_id) → cobros`. Único `(academia_id, cobro_id, anio, mes)`.
- **Trigger diferido `cobros_completos`**, en `cobros` y `matriculas` (inserción y cambio de `cobro_id`): cuenta y mes seguido. También
  exige que solo un cobro con solicitud tenga matrículas con vencimiento; reemplaza a `matriculas_renovacion_sin_vencimiento`.
  `SECURITY INVOKER`, con `search_path` fijo (criterio 124 de 001).
- **CHECK** `cobros_monto_calculado`: `monto_calculado = ceil(precio_plan * meses)`.

### Quién lee `pagos.matricula_id` o `matriculas.solicitud_id` hoy

| Consumidor | Queda |
| --- | --- |
| `pagos/bloqueos.ts` (cobro, aprobación, rechazo, ajuste) | Bloquea el cobro y después **todas** sus matrículas, por id. `FilasDelCobro` trae `cobro` y `matriculas[]` |
| `pagos/confirmacion.ts` | `cobroId`; activa las N; `ALUMNO_VENCIDO → ACTIVO` si alguna es de M |
| `pagos/cupo.ts`, `cobros.service`, `comprobante.service`, `comprobante-recepcion.service` | Cupo de todos los meses del cobro |
| `pagos/verificacion.service`, `ticket.service`, `avisos`, `lectura-por-rango` | `periodo` |
| `inscripciones/estado-visible.ts` (`unirUltimoPago`, `estadoVisible`) | Une por cobro; el mes que decide es el primero |
| `inscripciones/panel-solicitudes`, `seguimiento.service`, `solicitudes.service` | Una fila por solicitud; el horario, el del primer mes |
| `inscripciones.service` (`reservasActivasDeLaConexion`, `comprobarPersona`) | `count(DISTINCT s.id)`; una reserva activa por cobro |
| `mensualidades/lectura`, `lectura-de-estado`, `nucleo` | Clave del pago por cobro; estado de cada mes por el pago de su cobro |
| `asistencia/faltas.service` (dos consultas), `asistencia/lectura` (`hayPagoEnVerificacion`) | `JOIN pagos` por `cobro_id` |
| `caja/lecturas-por-rango` (R1, R2, R9) | `JOIN cobros`: un ingreso, una fila |
| `matriculas/lectura-reportes`, `auditoria/lectura-reportes` (R13) | La entidad de la auditoría pasa a `cobro`; el nombre de la acción se conserva |
| `alumnos/dominio/matricula-del-carnet` | Hoy → próxima → última pasada |
| `cierre-de-mes.service` | «M o M+1» pasa a «algún mes desde M» |
| `planes.service` (eliminar) | También la llave `cobros → planes`; sigue siendo `RESTRICT` |

La 039b se prueba sembrando cobros de 2, 3 y 12 meses con una utilidad nueva; las de hoy siembran un cobro de 1 mes por matrícula y
conservan su firma, así que casi ninguna prueba cambia de cuerpo.

## 3. Cupo y prioridad en todos los meses (039c)

`leerLugares` ya lee matrículas, reservas y extras en una sentencia, para un mes. Pasa a recibir la **lista de meses** y a devolver
cada cuenta por mes:

- las matrículas ya se agrupan por mes;
- las reservas salen de `unnest(meses) AS x` con `CROSS JOIN LATERAL` a la base de cada alumno (última `VIGENTE` entre M y x, con M
  `VIGENTE`), la condición del plan (x = M+1 o plan activo y vigente el día 1 de x) y `NOT EXISTS` una matrícula de x que ocupe;
- los extras llevan su fecha, y la segunda rama de «afectados» usa los titulares **del mes del cierre**, no solo de M+1.

`esTitularSinRenovarSql(mesEnCurso, ahora)` se reemplaza por `titularesDelMesSql(x)`, la única definición (DT-6). La usan
`leerOcupacionDeUnMes`, `leerOcupacionDelDia`, `cuposParaInscripcionNueva`, `cuposDelHorario`, `extrasSql`, la agenda y la
recuperación de cierre. `cupoLibre` cambia `esMesSiguiente` por `esMesFuturo`; la fórmula es la misma. `horarioDeLaTitularidad` recibe
la lista de meses.

**Bloqueo:** el de la 038. Una fila por hora vale para todos los meses, así que una racha de doce toma las mismas filas que una de
uno y no hay un orden de meses que respetar. El costo es que dos rachas que no comparten mes se esperan unos milisegundos.

**Rendimiento:** la oferta pública con 12 meses es una sentencia, no doce. Índice nuevo `matriculas (academia_id, alumno_id, anio, mes)
WHERE estado = 'VIGENTE'`. Se mide con la siembra de la 026 antes de cerrar la entrega (T29).

**Carreras que deben probarse:** dos rachas que se cruzan en un mes; una racha y el rechazo de otra; un titular que renueva mientras
otra persona toma el último lugar libre; la aprobación de M (que crea reservas en todos los meses) contra una inscripción lejana; y
liberar meses contra una inscripción. La aprobación ya toma las horas de la matrícula (038, criterio 20).

### Quién bloquea lo nuevo

| Operación | Horas |
| --- | --- |
| Inscripción y renovación de una racha | Las elegidas, una vez |
| Cobro, comprobante, aprobar, rechazar, cancelar | Las del horario de **todas** las matrículas del cobro: pueden diferir si se cambió un mes |
| Cambio de horario «en adelante» | Las que salen y entran en todas las matrículas que cambian |
| Cambio de nivel (con o sin horario) | Las del horario de las matrículas posteriores a M, y las que entran: cambia quién es afectado de un cierre |
| Liberar meses | Las del horario de las matrículas que se liberan |

**Orden:** actor → consultivo de cierres → consultivos de la conexión y del DNI → `alumnos` → `solicitudes_inscripcion` → `cobros` →
`matriculas` → `pagos` → `clases_recuperables` → `cupos_por_hora` → `clases` → `inasistencias` → caja → ticket. La aprobación de una
recomendación (013) toma ahora las matrículas del alumno después de su fila.

## 4. Formulario y oferta

- El servidor manda los meses elegibles por plan; la web solo arma la racha con meses seguidos de esa lista. No usa el reloj del
  navegador: `mesEnCurso` trae el aviso ya decidido.
- La señal de recepción es la de hoy (la cookie en la API, `useSesionAcademia` en la web). El `GET` es el mismo para todos; el que
  decide es el envío (DT-8).
- La clave de la consulta lleva `mes` y `meses`. `horasParaDias` no cambia: recibe el menor cupo ya calculado.

## 5. Preparación de la 043 y la 044

- **043:** `coberturaPagada` da desde cuándo cuentan los 15 días y quién espera un mes futuro. Cada matrícula nace con las clases
  completas, así que descontar lo asistido sin pagar (P9) será subir `clases_usadas` al confirmar. No se crea ninguna columna de
  bloqueo, permiso ni aviso.
- **044:** `pagos → cobros → solicitudes_inscripcion`, una fila por pago, con `registrada_por` y `registrado_por` nulos si fue en línea.
  No se crea la ruta ni el reporte.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Tres entregas: reglas del monto, modelo, meses | Dos (a y todo lo demás) | b y c juntas cambian a la vez el modelo de pagos y la regla del cupo: no cabe en 3 rondas |
| **DT-2.** Tabla `cobros` | Tabla puente; matrícula de varios meses | Sección 2 |
| **DT-3.** Borrar las columnas viejas, sin una «matrícula principal» | Conservar `pagos.matricula_id` | Un olvido debe fallar, no callar |
| **DT-4.** El ajuste es del cobro entero | Un ajuste por mes | Se acuerda un total con la familia; repartirlo inventa céntimos |
| **DT-5.** R9 cambia de ruta y nombre (`ajustes-de-monto`, `AJUSTES_DE_MONTO`) | Conservar `descuentos`, como DT-9 de 038 | Ya no hay descuentos en el sistema; el nombre viejo confundiría a la 036 |
| **DT-6.** Las reservas se calculan en cada lectura, para todo mes futuro | Guardar una reserva por alumno y mes | Habría que crearlas y borrarlas al pagar, vencer, cambiar plan y cada día 1; P5 dice «se liberan todos» |
| **DT-7.** `EXCEPCIONES_ADMINISTRADOR` sirve para R13 y para liberar meses | Dos permisos | Las dos son excepciones del administrador, y la matriz sigue en 29 filas (siete pruebas la cuentan) |
| **DT-8.** El día 15 se decide en el envío, con `MES_SOLO_EN_RECEPCION`; la cotización y el `GET` no filtran | Quitar M de los meses según la sesión | El `GET` público sería distinto por cookie; es el mismo criterio que «una sola hora» (038, 25) |
| **DT-9.** Las migraciones a y b no convierten datos: se detienen si hay matrículas | Escribir la conversión | D-43: el sistema no está lanzado; una conversión que nadie usará es código sin probar |
| **DT-10.** `periodo: { desde, hasta, cantidad }` en lo que es de un cobro; `mes` en lo que es de un mes | `mes` más `meses` opcional | Quien solo mire `mes` mostraría enero en un pago de enero a marzo |
| **DT-11.** `diasPrioridadRenovacion` se elimina | Dejarla sin efecto | Un campo de configuración que no hace nada engaña |
| **DT-12.** El tope de un total de varios meses es S/ 99 999 | Subir los CHECK de pagos y caja | Es el máximo del ajuste y del comprobante; ningún plan real llega |
| **DT-13.** Liberar recibe `desde`, no una lista | Elegir meses sueltos | Quien se retira deja de venir desde un mes; menos formas de equivocarse |
| **DT-14.** El envío público lee «ahora» antes de bloquear, como DT-6 de 010d | Leerlo después | El mes y el día 15 se deciden con la hora de la petición; el cupo, con las filas bloqueadas |
| **DT-15.** `matriculas.liberada_en` distingue la cancelación por «Liberar meses»; `titularesDelMesSql` la mira para quitar la prioridad. La escribe un disparador en el paso `VIGENTE` a `CANCELADA`, con el reloj de la app: así la app no gana privilegios. Si coincide con la creación de la base, se pierde la prioridad | Deducirlo de la auditoría o de `CANCELADA` | Un rechazo también cancela y conserva la prioridad; la auditoría no es una fuente para el cupo |
| **DT-16.** `SIN_CUPO` de un solo mes no lleva `meses`; `mesesSinCupo` va siempre en la oferta, aunque vacío; repetir una liberación da 200 con `[]` y no haber tenido nada que liberar, 409 | Llevarlo siempre; omitirlo vacío | Conserva las respuestas de hoy; la web no distingue ausente de vacío |

## Migraciones

1. `<marca>_precio_fijo` (039a): comprueba el rol y que no haya matrículas; quita llaves, CHECK, columnas y `descuentos`; agrega
   `ajustado_por` y `ajustado_en` con su CHECK.
2. `<marca>_cobros` (039b): comprueba lo mismo; crea `cobros` con políticas, privilegios, CHECK y triggers; cambia `matriculas` y
   `pagos`, sus índices y su CHECK de «cobro o clase particular».
3. `<marca>_sin_aperturas` (039c): borra `aperturas_inscripcion` y la clave de configuración; crea el índice de la prioridad y `matriculas.liberada_en`. No exige
   recrear la base.

Prisma no conoce los CHECK, los triggers ni las políticas: van a mano, como siempre.

## Riesgos

- **Una vía que mire solo el primer mes** (cupo, rechazo, faltas). Mitigación: DT-3, la tabla de consumidores y una prueba por
  consumidor con un cobro de tres meses en que el mes que falla es el del medio.
- **Reservas de más o de menos en meses lejanos.** Mitigación: una sola definición (DT-6) y una prueba que compara el SQL con una
  función pura de referencia sobre una tabla de alumnos (con y sin M, plan vencido, hueco, hora distinta, en verificación).
- **Consulta pública más cara.** Mitigación: una sentencia, índice, límite de peticiones y la corrida de carga.
- **Interbloqueos por la tabla nueva.** Mitigación: `cobros` siempre entre la solicitud y las matrículas, y pruebas por pares sin
  `40P01`.
- **Cruce con otras ramas:** la 041b, la 043 y la 044 no deben empezar a tocar `pagos` ni `permisos.ts` hasta unir la 039b.
