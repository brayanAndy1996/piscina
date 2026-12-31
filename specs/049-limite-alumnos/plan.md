# 049 · Plan técnico

Una sola entrega. No depende de la 046, la 047 ni la 048.

## Módulos afectados

- `backend/prisma/schema.prisma` y una migración nueva: tabla `limites_alumnos`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: las mismas líneas en las dos listas.
- `backend/src/modulos/limite-alumnos/` (nuevo): `dominio/aviso.ts`, `conteo.ts`, `bloqueo.ts`, `limite-alumnos.service.ts`,
  `limite-alumnos.controller.ts` (academia), `limite-plataforma.controller.ts` (Superadmin), módulo e índice.
- `backend/src/modulos/inscripciones/inscripciones.service.ts` (`leerFormulario`, `enviarEnTransaccion`) y `errores.ts`.
- `backend/src/modulos/consulta-auditoria/dominio/catalogo.ts`: la operación nueva.
- `packages/contratos/src/limite-alumnos.ts` (nuevo), `inscripcion.ts` e `index.ts`.
- `frontend/src/modulos/limite-alumnos/` (nuevo): consulta y componente del consumo.
- `frontend/src/modulos/inscripcion/PaginaInscripcion.tsx`, `panel/PaginaPanel.tsx`, `alumnos/PaginaAlumnos.tsx`,
  `plataforma/PaginaAcademias.tsx` y un `DialogoLimiteAlumnos.tsx`.

**No se tocan** `pagos/cobros.service.ts`, `pagos/comprobante.service.ts`, `pagos/comprobante-recepcion.service.ts`,
`pagos/verificacion.service.ts`, `pagos/confirmacion.ts` ni `mensualidades/`: así se cumple el criterio 14. El revisor lo
comprueba con `git diff`.

## Diseño

### Conteo (`conteo.ts`)

`contarParaElLimite(tx, ahora): Promise<{ activos: number; tomados: number }>`, sin Nest y sin bloquear. Una sola sentencia
sobre `matriculas m` unida a `alumnos a` por `(academia_id, alumno_id)`:

- Filtro común: `m.academia_id = tx.academiaId`, `a.estado <> 'INACTIVO'` y mes de la matrícula ≥ M. El mes se compara como
  `anio * 12 + mes - 1`, como en `cierre-de-mes.service.ts`, con M de `anioYMesEnLima(ahora)`.
- `activos`: `count(DISTINCT m.alumno_id)` con `m.estado = 'VIGENTE'` y mes ≤ M+1.
- `tomados`: `count(DISTINCT m.alumno_id)` con `m.estado = 'VIGENTE'` (cualquier mes ≥ M, D-47.1), o `a.estado = 'CLIENTE'` y la
  reserva sin vencer. Para lo último se reutiliza `ocupaCupo(ahora)` de `matriculas/ocupacion.ts`.

El índice `matriculas_academia_id_anio_mes_estado_idx` ya sirve: no hace falta otro. Al sumar por persona y no por
matrícula, quien tiene varios meses o pasa de reserva a pagado nunca cuenta dos veces.

`leerLimite(tx): Promise<number | null>` lee la fila; sin fila, `null`.

`academiaLlena(tx, ahora): Promise<boolean>` es la única regla de «llena». La usan el formulario y el envío, para que nunca
digan cosas distintas. Sin límite no cuenta.

### Envío (`enviarEnTransaccion`)

1. Actor, si es recepción (sin cambios).
2. Consultivo de la conexión y consultivo del DNI (sin cambios).
3. **Nuevo:** `bloquearLimiteDeAlumnos(tx)`. Lee el límite; si es `null`, no bloquea. Si no, toma
   `pg_advisory_xact_lock(hashtextextended('limite-alumnos:' || academia, 0))` con `$executeRaw`.
4. Idempotencia, textos, mes, plan y `comprobarPersona` (sin cambios).
5. **Nuevo:** si `academiaLlena(tx, ahora)`, lanza `inscripcionesCerradas(actor !== null)`. Vuelve a leer el límite y cuenta
   en sentencias posteriores al bloqueo: en `READ COMMITTED` ven lo que confirmó quien lo tenía antes.
6. Límite por conexión, horas, cupo, monto y escrituras (sin cambios).

**Orden de bloqueos.** Queda `usuarios` → conexión → DNI → **límite** → `alumnos` → `solicitudes_inscripcion` → `cobros` →
`matriculas` → `cupos_por_hora`. Solo lo toman el envío y el `PUT` del límite. Quien lo tiene solo espera filas de su propio
DNI y las horas, y nadie que tenga esas filas espera este bloqueo, así que no hay ciclos. Es por academia: no frena a otra.

`comprobarPersona` ya descarta a los alumnos y a quien tiene una solicitud activa. Quien pasa es una persona nueva sin reservas
vigentes, así que su propia persona no está en `tomados` y no hay que restarla (criterio 12).

### Formulario (`leerFormulario`)

`recibeInscripciones: !(await academiaLlena(tx, ahora))`, dentro de la misma transacción y sin bloqueos. Es informativo: quien
decide es el envío.

### Superadmin

`limite-plataforma.controller.ts`, con `SesionPlataformaGuard`. El prefijo `/api/plataforma` ya exige la sesión y pone
`no-store` para cualquier método (`proteccion-de-prefijos.ts`).

- `GET`: `conAcademia(id, …)` con `leerLimite` y `contarParaElLimite`; responde solo `{ limite, activos }`, armado campo a
  campo.
- `PUT`: `conAcademia(id, …)`, en este orden: el consultivo del límite (siempre), leer el valor anterior, salir sin escribir si
  es igual, `INSERT … ON CONFLICT (academia_id) DO UPDATE`, auditar con `registrarEnAcademia` y actor `SUPERADMIN`, y contar.

`conAcademia` ya da el 404 y el 403 de la academia.

### Panel de la academia

`GET /api/limite-alumnos` con `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')` y la academia de la sesión. `dominio/aviso.ts` es una
función pura: recibe `limite`, `activos` y `tomados`, y devuelve el aviso con aritmética entera.

### Web

- `ConsumoDeAlumnos` va en el inicio, antes de los indicadores, y en la lista de alumnos. No pide nada si el rol no tiene el
  permiso. Los avisos usan los componentes que ya existen (`Aviso`).
- `PaginaInscripcion` decide con la oferta base: si `recibeInscripciones` es `false`, muestra `InscripcionesCerradas` en lugar
  del asistente. Reutiliza `TelefonoAcademia` («Contáctanos:») y `useEsRecepcion`. El 409 dentro del asistente muestra el
  mismo componente sin borrar el borrador ni cambiar la clave de envío.
- En la lista de academias, cada fila activa pide su propio conteo: un fallo no rompe la lista y `AcademiaResumen` no cambia.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| Bloqueo consultivo por academia | Contar sin bloquear y aceptar uno de más | Dos envíos con otra hora y otro DNI no comparten ningún bloqueo hoy: el criterio 13 fallaría |
| Bloqueo consultivo por academia | `FOR UPDATE` de la fila de `limites_alumnos` | La regla del proyecto pone los consultivos antes que las filas; además ordena la primera escritura, cuando aún no hay fila |
| Tomarlo junto a los otros consultivos | Tomarlo justo antes de contar | Respeta el orden documentado; lo que se adelanta son unas pocas lecturas |
| Tabla propia con RLS de academia | Columna en `academias` | La auditoría de la academia y el cambio deben ir en la misma transacción (DR-1) |
| `conAcademia` para el conteo del Superadmin | Función SQL `SECURITY DEFINER`, o `SECURITY INVOKER` que cambie el contexto | Menos superficie en la base; la primera está prohibida por la 001 (DR-2) |
| Un `GET` por academia | Una lista con todos los conteos | Una transacción por academia es la regla de `BaseDatos`; hay pocas academias |
| Contar al leer | Guardar un contador | Un contador se desfasa el día 1, con las reservas que vencen y con las liberaciones |

## Migraciones

- `AAAAMMDDHHMMSS_limite_alumnos`, con fecha posterior a la última que haya en `main` al implementar (hoy,
  `20261231120000_datos_anteriores_visibles`). Comprueba el rol de la API, crea la tabla con su `CHECK` y su llave foránea,
  activa y fuerza la RLS con tres políticas y concede los privilegios. Sin datos. Se revierte quitando la tabla.

## Riesgos

- **Orden de bloqueos.** Es el punto a atacar: envíos simultáneos con cobro, aprobación, cancelación, cierre de mes y cambio
  de DNI (042), que también toma el consultivo del DNI.
- **`ahora` se lee antes de esperar los bloqueos,** como hoy en `enviar`. Con una espera, una reserva recién vencida todavía
  cuenta: el error es siempre hacia no pasarse del límite. En el cambio de mes pasa lo mismo.
- **Pruebas que fijan claves o listas exactas** (formulario, catálogo de auditoría y privilegios): se actualizan en su
  propio commit antes de implementar.
- **Conflicto con otras conversaciones:** la 048 también tocará la pantalla de academias y agregará tablas a las dos listas
  de privilegios. Se integra la que llegue segunda.
