# 020 · Plan técnico

## Módulos afectados

- **`packages/contratos/src/asistencia-fuera-de-horario.ts` (nuevo) y `index.ts`:** contiene
  `autorizarAsistenciaSchema`, `clasesParaAutorizarSchema`, `CODIGOS_AUTORIZACION` y `MOTIVOS_CLASE_NO_EN_CURSO`.
- **`packages/contratos/src/asistencia.ts`:** `fueraDeHorario?` en `resultadoAsistenciaSchema` y en
  `registroDeAsistenciaSchema`.
- **`backend/src/modulos/asistencia/` (nuevos):**
  - `autorizacion.controller.ts`, con las dos rutas, registrado en `asistencia.module.ts`;
  - `autorizacion.service.ts`, con el caso de uso y la consulta;
  - `dominio/autorizacion.ts`, con `decidirAutorizacion` puro (criterio 4) y `cuposLibres`;
  - `lectura-autorizacion.ts`, con las clases en curso, la falta a cubrir y la clase normal pendiente;
  - `errores-autorizacion.ts`, con `enSuHorario` y `claseNoEnCurso`.
- **`backend/src/modulos/asistencia/` (cambios):**
  - `marcado.service.ts`: `repetir` (criterio 24);
  - `consulta.service.ts`: `fueraDeHorario` en `leerDelMes` (criterio 28).
- **`backend/src/modulos/matriculas/ocupacion.ts` e `index.ts`:**
  - el conteo por fecha suma las autorizadas (criterio 22);
  - nueva `contarOcupacionDelDia(tx, claseIds, fecha, ahora)`.
- **`frontend/src/modulos/asistencia/fuera-de-horario/` (nuevo):** ver la sección «Archivos existentes del frontend que
  toca la 020» de `spec.md`.
- **Frontend existente:** `PaginaAsistencia.tsx`, `ResultadoAsistencia.tsx`, `ListaDeAsistencia.tsx` y `api.ts`, con
  el cambio mínimo de `spec.md`.
- **Pruebas nuevas:**
  - `backend/test/integracion/fuera-de-horario/`, protegidas;
  - `backend/src/modulos/asistencia/dominio/autorizacion.test.ts`;
  - `frontend/src/modulos/asistencia/fuera-de-horario/FueraDeHorario.test.tsx`;
  - `e2e/pruebas/asistencia-otro-horario.spec.ts`.
- **Sin cambios:** `backend/prisma/schema.prisma` y las migraciones, que no se tocan.

## Diseño

### `POST /api/asistencias/fuera-de-horario`

Una transacción de la academia (`READ COMMITTED`, como el marcado), con hasta dos reintentos ante choques de unicidad.
Los pasos son estos:

1. **`bloquearActorVigente(tx, actor, …)`.**
2. **`bloquearCierresCompartido(tx)`.**
3. **El alumno:** `bloquearAlumnoPorToken` o `bloquearAlumnoPorId`, con `FOR SHARE`, que reutilizan las de `lectura.ts`.
   Sin fila, 404 (`qrNoReconocido()` o `NO_ENCONTRADO`).
4. **La clave:** `leerAsistenciaPorClave(tx, clave)`. Si existe:
   - con el mismo alumno, `tipo = FUERA_HORARIO`, `clase_id = claseId` y `registro_posterior = false`, se responde
     repetida, que lee la fila, la matrícula, la clase y al usuario de `registrado_por`;
   - si no, `claveYaUsada()`.
5. **La matrícula del día:** `diaProvisional = hoyEnLima(reloj.ahora())` y `bloquearMatriculaDelDia(tx, alumno.id,
   diaProvisional)` (`FOR UPDATE`).
6. **La clave otra vez,** como en el paso 4.
7. **La clase:** `bloquearClasesParaCupo(tx, [claseId])`. Si no devuelve nada, 404 `NO_ENCONTRADO`.
8. **Las faltas:** `bloquearFaltasDelDia(tx, alumno.id, diaProvisional)`.
9. **`ahora = reloj.ahora()` y `hoy = hoyEnLima(ahora)`.** `matricula = bloqueada && cubreElDia(bloqueada, hoy) ?
   bloqueada : null`.
10. **Lecturas sin bloqueo:**
    - `leerConfiguracion` (tolerancia);
    - `leerAsistenciasDelDia`;
    - `hayPagoEnVerificacion`, solo sin matrícula;
    - `leerSesionesDelDia`;
    - `leerCierresVigentesDelDia(tx, hoy)`;
    - `contarOcupacionDelDia(tx, [C], hoy, ahora)`.
11. **`decidirAutorizacion(...)`** (puro), con el resultado del criterio 4.
12. **Si registra:**
    - `INSERT` en `asistencias` (criterio 7);
    - `UPDATE matriculas SET clases_usadas = clases_usadas + 1`;
    - `UPDATE inasistencias … RETURNING id` (criterio 9);
    - `auditoria.registrarEnAcademia(tx, …)`.
13. **Después de confirmar,** `responder` firma la foto, como el marcado.

Los rechazos a–e arman `rechazoAsistenciaSchema` con las mismas funciones del marcado (`elegirSesion`,
`asistenciaDeLaSesionElegida` y `clases`). El servicio puede compartir con `MarcadoService` un ayudante interno, pero
**no cambia** `decidirMarcado` ni el orden de validación del marcado.

**Por qué no hay ciclo de bloqueos.** El orden es usuario → consultivo → alumno → matrícula → clase → faltas, como el
registro posterior de 009 (que usa clases `FOR KEY SHARE` en lugar de `FOR UPDATE`) y como DT-8 de 018:

- un marcado de otro alumno de C toma su matrícula y luego C con `FOR KEY SHARE`;
- la tarea de faltas toma alumnos, luego matrículas y luego inserta, con un `KEY SHARE` implícito sobre la clase;
- la inscripción, la renovación y el cambio de horario toman las matrículas antes que las clases.

Nadie toma una matrícula después de una clase.

### Falta a cubrir (criterio 9)

```sql
UPDATE inasistencias i
   SET asistencia_id = $autorizada, cubierta_en = $ahora
  FROM clases c
 WHERE i.academia_id = $academia AND i.alumno_id = $alumno AND i.fecha = $hoy::date AND i.asistencia_id IS NULL
   AND i.matricula_id = $matricula
   AND c.academia_id = i.academia_id AND c.id = i.clase_id AND c.dia_semana = $diaIso
   AND EXISTS (SELECT 1 FROM matricula_clases mc
                WHERE mc.academia_id = i.academia_id AND mc.matricula_id = i.matricula_id AND mc.clase_id = i.clase_id)
   AND NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r
                    WHERE r.academia_id = i.academia_id AND r.clase_id = i.clase_id AND r.fecha = i.fecha AND r.vigente)
   AND NOT EXISTS (SELECT 1 FROM recuperaciones_agendadas ra
                    WHERE ra.academia_id = i.academia_id AND ra.alumno_id = i.alumno_id AND ra.clase_id = i.clase_id
                      AND ra.fecha = i.fecha)
RETURNING i.id::text AS id
```

Las filas ya están bloqueadas desde el paso 8. El trigger `inasistencias_se_cubre_una_vez` permite este `UPDATE`, y la
llave `(academia, asistencia, alumno, fecha)` se cumple porque la autorizada es del mismo alumno y de la misma fecha.

### Ocupación (criterio 22)

`contarAgendadasPorFecha` (interna) pasa a contar por `(clase_id, fecha)` la unión de las dos fuentes:

```sql
SELECT clase_id::text AS clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, count(*)::int AS agendadas
  FROM (SELECT clase_id, fecha FROM recuperaciones_agendadas
         WHERE academia_id = $a AND clase_id = ANY($ids) AND estado = 'AGENDADA'
           AND fecha >= $desde AND ($hasta IS NULL OR fecha < $hasta)
        UNION ALL
        SELECT clase_id, fecha FROM asistencias
         WHERE academia_id = $a AND clase_id = ANY($ids) AND tipo = 'FUERA_HORARIO'
           AND fecha >= $desde AND ($hasta IS NULL OR fecha < $hasta)) AS t
 GROUP BY clase_id, fecha
```

Su nombre pasa a `contarExcepcionesPorFecha` y su comentario dice las dos fuentes. Con eso, `contarOcupacion` y
`contarInscritos` no cambian de firma ni de lógica.

`contarOcupacionDelDia(tx, ids, fecha, ahora)` (nueva y exportada) devuelve `contarMatriculasQueOcupan` del mes de
`fecha` más las agendadas y las autorizadas de esa fecha. `contarAgendadasDelDia` y la agenda de 018 no cambian (DT-6).

### `GET /api/asistencias/fuera-de-horario/clases`

Una transacción `RepeatableRead`, sin bloqueos. Los pasos son estos:

1. Se lee «ahora» y el alumno por id: un `CLIENTE` o uno que no existe da 404.
2. Se lee la matrícula del día sin bloquear.
3. Se leen las clases activas con `dia_semana` de hoy, con la ventana que contiene «ahora», sin cierre (con
   `ocurrenciaCerrada`) y fuera de la matrícula del día, junto con su entrenador.
4. Con `contarOcupacionDelDia` se calculan `cuposLibres = max(0, aforo − ocupación)` y `nivelDistinto`.
5. Se calcula la clase normal pendiente (definiciones).

### Consulta del mes y `repetir`

- **`leerDelMes`:** suma `s.tipo::text AS tipo` y, si es `FUERA_HORARIO`, `fueraDeHorario: true`.
- **`repetir` del marcado:** antes de comparar el alumno, `if (previa.tipo === 'FUERA_HORARIO') throw claveYaUsada()`.
  `leerAsistenciaPorClave` ya trae `tipo`; si no lo trae, se agrega a su `SELECT`.

### Web

- **`AutorizacionFueraDeHorario`:** decide si mostrar el botón, con `respuesta.tipo === 'RECHAZADA'`, `codigo ===
  'FUERA_DE_HORARIO'` y `puede(rol, …)`. Gestiona el diálogo abierto.
- **`DialogoAutorizar`:** usa React Hook Form con `zodResolver`, sobre un esquema local (clase elegida y motivo).
- **`hooks.ts`:**
  - `useClasesParaAutorizar(alumnoId, abierto)` con `enabled: abierto` y `gcTime: 0`;
  - `useAutorizarAsistencia()`, que en caso de éxito invalida las consultas de asistencia del mes, como el marcado.
- **`api.ts`:** reutiliza el cliente de `lib/` y `comoRechazo` de `../api.ts`.
- **`mensajes.ts`:** los textos literales de `spec.md` (criterios 30 a 33).
- **Estilo:** solo componentes de `frontend/src/componentes/` y tokens de `estilos.css`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. La autorizada es una fila de `asistencias` con `tipo = FUERA_HORARIO`; sin tabla nueva. | Una tabla `autorizaciones_fuera_de_horario`. | El tipo ya existe (009, D-07) y «una por día», RLS, privilegios y faltas ya lo contemplan. Una tabla obligaría a tocar las listas protegidas (privilegios, rol de la app, sembradores). |
| DT-2. Sin trigger ni CHECK nuevos sobre `FUERA_HORARIO`; la API exige la coherencia. | Un trigger que exija clase en curso, fuera de la matrícula y con cupo. | Tres pruebas protegidas insertan filas `FUERA_HORARIO` con fixtures arbitrarias (`tabla-checks-unicos`, `ronda1-una-por-dia-base` y `modelo-asistencia-filas`). El cupo, además, no se puede comprobar bien en un trigger sin el bloqueo de la clase. |
| DT-3. «Ahora» se lee después de todos los bloqueos (también la clase y las faltas). | Leerlo antes del bloqueo de la clase. | Evita la deuda R1-2 de 019. Una espera que cruza el fin de la clase da `YA_TERMINO`, no una asistencia fuera de la ventana. |
| DT-4. Ruta y servicio propios, sin cambiar `decidirMarcado`. | Un campo `claseId` opcional en `/qr` y `/manual`. | No mueve el orden de validación del marcado ni sus pruebas protegidas, y el permiso es otro. |
| DT-5. `EN_SU_HORARIO` y `CLASE_NO_EN_CURSO` son códigos propios; se reutilizan `HORARIO_CERRADO` y `SIN_CUPO`. `CODIGOS_RECHAZO_ASISTENCIA` no cambia. | Agregarlos a `CODIGOS_RECHAZO_ASISTENCIA`. | Obligaría a cambiar `asistencia.test.ts`, el `Record` de `MOTIVO_DE_RECHAZO` y la tarjeta del escaneo. Esos códigos son del diálogo, no de la tarjeta. |
| DT-6. La agenda de 018 no cuenta las autorizadas. | Sumarlas también en `ocupacionesDelDia`. | Una agendada es solo para una clase que no empezó y una autorizada solo existe con la clase empezada; nunca coinciden en la decisión. Menos superficie tocada en 018. |
| DT-7. Las autorizadas se suman en el mismo conteo por fecha que las agendadas (el «día con más» suma las dos del mismo día). | Sumar por separado el máximo de agendadas y el de autorizadas. | Separado sobrecontaría (máximos de días distintos); junto es exacto por día. |
| DT-8. El `POST` identifica al alumno igual que el marcado (`contenido` o `alumnoId`), y el método sale de la forma. | `alumnoId` más un `metodo` declarado por el cliente. | Un `QR` en la fila prueba que se leyó el QR; el cliente no puede declararlo. |
| DT-9. La E2E solo muestra la etiqueta, con una fila sembrada por SQL; el flujo en vivo va en integración y componentes. | Una E2E en vivo que se salte fuera de 08:00 a 19:59 de Lima. | La API de E2E no fija el reloj: sería una prueba que depende de la hora de la CI. |
| DT-10. Las clases en curso salen de un `GET` aparte, pedido al abrir el diálogo. | Incluirlas en los `detalles` de `FUERA_DE_HORARIO`. | `rechazoAsistenciaSchema` es estricto y lo usan pruebas existentes; además se calcularía en cada escaneo fuera de horario. |
| DT-11. La clave es nueva al abrir el diálogo y después de un 4xx, y la misma en un reintento por error de red. | Una clave por clic. | Un doble clic o un reintento no duplica nada, y una respuesta de negocio no bloquea el intento siguiente. |
| DT-12. El motivo solo va en la auditoría. | Guardarlo en `asistencias.motivo`. | El CHECK `asistencias_posterior_coherente` exige `motivo` nulo si no es posterior; cambiarlo es una migración y una prueba protegida de 009. |
| DT-13. La web: `alRegistrar` recibe la salida completa del marcado (registrada o rechazada). | Pasar solo el resultado registrado. | El criterio 32 pide que los rechazos `ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA` y `SIN_CLASES_RESTANTES` cierren el diálogo y muestren su tarjeta en la zona de resultado. |
| DT-14. La web: el diálogo ofrece «Cancelar» junto a «Reintentar» cuando falla la carga de las clases, y su texto de carga para lectores de pantalla es «Cargando las clases en curso…». | Solo «Reintentar». | En el celular no hay tecla Escape. |
| DT-15. La web: el diálogo está ligado a la respuesta que lo abrió y se cierra si llega otro escaneo; tras `SIN_CUPO` o `CLASE_NO_EN_CURSO` se quita la clase elegida y se vuelve a pedir la lista. | Mantenerlo abierto con datos de otro alumno. | Evita autorizar a un alumno con el diálogo de otro. |
| DT-16. La web: «Autorizar» es un botón con `ESTILO_BOTON.primario` en la zona de resultado, no en `BarraDeAcciones`; los niveles se escriben con `NOMBRE_NIVEL`. | La barra de acciones del celular. | Cambio mínimo en `/panel/asistencia`, que rediseña la 021c. |
| DT-17. La E2E del criterio 36 siembra la fila `FUERA_HORARIO` el día 14 del mes anterior, no en un día pasado del mes en curso. | Convertir la asistencia que ya trae el escenario. | `asistencias` no admite UPDATE ni DELETE y el escenario ya ocupa «ayer»; así la prueba da lo mismo cualquier día en que corra. |

## Migraciones

- Ninguna.

## Plan de pruebas

**Protegidas de integración,** en `backend/test/integracion/fuera-de-horario/`, con PostgreSQL real. Llevan el encabezado
`// spec: 020-asistencia-otro-horario (pruebas protegidas)` y la guarda «falta la ruta» (si `rutasRegistradas()` no
tiene `POST /api/asistencias/fuera-de-horario` o el `GET`, fallan con ese mensaje y no por otra razón). Los archivos son
estos:

- `permisos-entrada.test.ts`: criterios 1 a 3, 17 y 21.
- `orden-validacion.test.ts`: criterio 4, un caso por paso.
- `ventana-lima.test.ts`: criterios 5 y 18, con `RELOJ` fijo y `TZ=Asia/Tokyo`, `UTC` y `America/Lima`, el lunes
  14/12/2026 de 19:00 a 20:00 y el lunes 30/11/2026 a las 19:30.
- `registro-descuento.test.ts`: criterios 7, 8, 9, 14, 15 y 19.
- `cupo-del-dia.test.ts`: criterios 6, 22 y 23.
- `idempotencia.test.ts`: criterios 10 y 24.
- `concurrencia-cupo.test.ts`: criterio 12, determinista con `pg_locks`, como el criterio 22 de 018.
- `concurrencia-alumno.test.ts`: criterios 11 y 13, con la espera que cruza el fin de la clase y la tarea de faltas.
- `existente.test.ts`: criterios 25 a 27.
- `aislamiento.test.ts`: criterios 16, 20 y 21. Las pruebas «como app» siempre; las de «como propietario», con
  `esSuperusuario()`.
- `consulta-mes.test.ts`: criterio 28.

Los sembradores respetan las restricciones de la base: clases entre 08:00 y 19:00 y pagos `CONFIRMADO` para la
`VIGENTE`.

**Otras pruebas:**

- **Unitarias de dominio:** `decidirAutorizacion` (cada paso y el orden), `cuposLibres` y `estadoDeLlegada` contra el
  inicio de C.
- **Componentes (Vitest con Testing Library):** criterios 29 a 34, con la API simulada, la clave nueva al abrir y la
  misma en el reintento.
- **E2E (no protegida):** criterio 36.

## Riesgos

- **El cambio en `ocupacion.ts` toca seis flujos de cupo.** Mitiga: no cambia ninguna firma; las pruebas del criterio
  21 de 018 siguen pasando, y las del 22 de esta spec prueban los dos sentidos.
- **El bloqueo `FOR UPDATE` de C frena unos milisegundos los marcados de los inscritos de C.** Mitiga: la transacción es
  corta y sin efectos secundarios. Es el mismo bloqueo que usan todas las operaciones de cupo.
- **021c rediseña `/panel/asistencia` en paralelo.** Mitiga: archivos nuevos propios y cambios de una línea en los
  existentes. Quien una segundo resuelve el conflicto conservando las dos cosas.
- **La consulta y el envío pueden no coincidir (la lista es de un instante).** Mitiga: el `POST` decide con bloqueos, y
  la web vuelve a pedir la lista ante `SIN_CUPO` o `CLASE_NO_EN_CURSO`.
