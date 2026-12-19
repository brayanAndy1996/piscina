# 030 · Plan técnico

Plan de la [spec](spec.md) (borrador del 18/12/2026). Lo marcado **[030b]** va en el segundo PR.

## Módulos afectados

**030a**

- `backend/prisma/migrations/<marca>_concepto_ajuste/` y `<marca>_caja_por_turnos/`; `backend/prisma/schema.prisma`
  (columna `cajaCorregidaId` y la relación, índices nuevos, sin `@@unique([academiaId, fecha])`).
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs` (sin `UPDATE` de reapertura).
- `packages/contratos/src/caja.ts` (`AJUSTE`, `CONCEPTOS_COBRO`, `registrarAjusteSchema`, `cajaCorregida`, sin
  `reabrirCajaSchema`), `permisos.ts` (`AJUSTAR_CAJA`), `index.ts`.
- `backend/src/modulos/caja/`:
  - `movimientos.ts`: `bloquearCajaAbierta(tx, usuarioId)`, `bloquearCaja` con dueño, `registrarIngresoEnCaja`,
    `registrarEgresoEnCaja`, `registrarEgresoEnCajaAbierta`, `leerCajaAbierta(tx, usuarioId, ahora)` y
    `registrarAjusteEnCaja` (nueva, interna del módulo);
  - `cajas.service.ts`: apertura por persona, `actual` propia, cierre (dueña o admin), ajuste; se quita `reabrir`;
  - `cajas.controller.ts`: ruta `POST :id/ajustes`; se quita `POST :id/reapertura`;
  - `historial.service.ts`: `condicionDeAlcance` (criterio 30);
  - `lectura.ts`: `cajaCorregida` en los movimientos `AJUSTE`;
  - `errores.ts`: `cajaCorregidaNoValida`; mensaje de `cajaCerrada`; se quitan `cajaDelDiaCerrada` y
    `hayOtraCajaAbierta`;
  - `pdf/cierre-pdf.ts`: la fila del ajuste ("Ajuste", motivo y caja que corrige).
- `backend/src/modulos/pagos/confirmacion.ts`: bloqueo consultivo del ticket (criterio 20).
- `backend/src/modulos/auditoria/` (si las acciones están listadas): `CAJA_AJUSTE_REGISTRADO`.
- `backend/prisma/seed.ts` (criterio 38).
- `frontend/src/modulos/caja/`: `PaginaCaja.tsx`, `DialogoAjuste.tsx` (nuevo), `DetalleCaja.tsx`, `ListaMovimientos.tsx`,
  `mensajes.ts`, `api.ts`, `hooks.ts`; se quita `DialogoReapertura.tsx`.
- Textos "tu caja": `frontend/src/modulos/panel/InicioDeRecepcion.tsx`, `pagos/mensajes.ts`, `solicitudes/mensajes.ts`,
  `mensualidades/mensajes.ts`, `clases-particulares/mensajes.ts`, `pagos-entrenadores/mensajes.ts`.
- `e2e/pruebas/caja.spec.ts`, `e2e/pruebas/caja-historial.spec.ts` y las siembras E2E que cobran con un usuario distinto
  del que abrió la caja.
- `backend/carga/` (k6): la siembra abre una caja por cada usuario que cobra en los escenarios.

**[030b]**

- `packages/contratos/src/caja.ts`: esquemas del resumen del día.
- `backend/src/modulos/caja/resumen-del-dia.service.ts` (nuevo) y la ruta `GET resumen-del-dia` en `CajasController`,
  antes de `:id`.
- `frontend/src/modulos/caja/PaginaCajasDelDia.tsx` (nuevo), `PaginaHistorialCajas.tsx` (columna y filtro), ruta
  `/panel/cajas/dia` y la opción del menú.

## Diseño

### 1. Orden de bloqueos

Igual que en la 006, con dos cambios:

1. `bloquearActorVigente` (primera sentencia).
2. Solo la apertura: `pg_advisory_xact_lock(hashtextextended('caja:' || academia_id || ':' || usuario_id, 0))`. Ya no
   hay un bloqueo de toda la academia: dos personas abren a la vez sin esperarse.
3. Filas del cliente, `pagos`, solicitudes, matrículas y clases (las del cobro).
4. La caja, con `FOR UPDATE`:
   - ingreso y pago desde caja: `… WHERE academia_id = $a AND estado = 'ABIERTA' AND abierta_por = $usuario FOR UPDATE`
     (en `ReadCommitted`, si el cierre confirma mientras espera, la condición se reevalúa y no hay caja: el criterio 33 c
     de 006 sigue);
   - egreso, ajuste y cierre: `… WHERE academia_id = $a AND id = $id FOR UPDATE`, y después se compara `abierta_por` con
     el actor (404 si no es suya, salvo el cierre del `ADMIN`, P1).
5. Solo las confirmaciones de pago: `pg_advisory_xact_lock(hashtextextended('ticket:' || academia_id, 0))`, y recién
   entonces `max(numero_ticket) + 1`.
6. Inserciones y auditoría.

Por qué no hay interbloqueo con el ticket: quien toma el bloqueo del ticket ya tiene su caja y después solo inserta; nadie
toma el del ticket y luego espera una caja. Dos confirmaciones de cajas distintas se ordenan solo en el paso 5, unos
milisegundos. La reintención de `cobros.service.ts` ante `pagos_academia_id_numero_ticket_key` se queda como respaldo.

La caja corregida del ajuste se lee sin bloqueo: está `CERRADA` y la base impide que vuelva a abrirse (criterio 4), así que
no puede cambiar entre la lectura y el `INSERT`; el trigger la vuelve a mirar.

### 2. Apertura (`POST /api/cajas`)

```
conAcademia(A):
  bloquearActorVigente
  advisory('caja:' || A || ':' || yo)
  clave repetida → mismo dueño y monto igual → 200; si no → 409 CLAVE_YA_USADA
  mía ABIERTA → fecha = hoy → 409 CAJA_YA_ABIERTA; si no → 409 CAJA_PENDIENTE_DE_CIERRE
  INSERT cajas (fecha = hoy, abierta_por = yo, …); auditoría CAJA_ABIERTA; 201
```

Un 23505 de `cajas_una_abierta_por_usuario` que llegue igual se traduce a `CAJA_YA_ABIERTA` o
`CAJA_PENDIENTE_DE_CIERRE` releyendo la caja abierta de esa persona (regla «El 409 de un choque» de 004). Se quitan las
ramas de `cajas_academia_id_fecha_key` y de la reapertura en `traducirChoque`.

### 3. `GET /api/cajas/actual`

```sql
SELECT id FROM cajas
 WHERE academia_id = $a AND abierta_por = $yo AND (estado = 'ABIERTA' OR fecha = $hoy)
 ORDER BY (estado = 'ABIERTA') DESC, abierta_en DESC
 LIMIT 1
```

`CajasService.actual` recibe la sesión (hoy recibe solo la academia).

### 4. Cierre

Como 2.6 de la 006, con la comprobación del dueño después de bloquear la fila: si `abierta_por <> yo` y
`MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS[rol]` no es `TODO` (quien ve todas las cajas puede cerrar cualquiera: hoy, solo
el `ADMIN`, P1), responde el mismo 404 que una caja inexistente. Se decide con la matriz y no con el nombre del rol, como
`condicionDeAlcance`. La clave del cierre se sigue mirando antes que el estado.

### 5. Ajuste (`POST /api/cajas/{id}/ajustes`)

```
conAcademia(A):
  bloquearActorVigente
  caja = bloquearCaja(id) FOR UPDATE; no existe o abierta_por <> yo → 404
  previo por clave → mismo tipo, monto, motivo, cajaCorregidaId y caja → 200; si no → 409 CLAVE_YA_USADA
  caja CERRADA → 409 CAJA_CERRADA; esDeOtroDia → 409 CAJA_DE_OTRO_DIA
  corregida = SELECT estado FROM cajas WHERE academia_id = A AND id = $k   (sin bloqueo)
  no existe, no CERRADA o = caja → 409 CAJA_CORREGIDA_NO_VALIDA
  EGRESO y monto > esperado.efectivo → 409 EFECTIVO_INSUFICIENTE
  INSERT movimientos_caja (tipo, 'AJUSTE', 'EFECTIVO', monto, descripcion = motivo, clave, caja_corregida_id, …)
  auditoría CAJA_AJUSTE_REGISTRADO (motivo, datosDespues)
  201 { movimiento, caja }
```

Se implementa como una función sin Nest en `movimientos.ts` (`registrarAjusteEnCaja`), que reutiliza la validación del
monto y el cálculo del efectivo disponible del egreso. No se exporta en `caja/index.ts`: solo la usa la ruta.

### 6. Trigger de `movimientos_caja`

```sql
CREATE OR REPLACE FUNCTION public.movimientos_caja_solo_caja_abierta() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE v_estado public.estado_caja; v_abierta_por uuid; v_corregida public.estado_caja;
BEGIN
  SELECT c.estado, c.abierta_por INTO v_estado, v_abierta_por FROM public.cajas c
   WHERE c.academia_id = NEW.academia_id AND c.id = NEW.caja_id FOR SHARE;
  IF v_estado IS NOT NULL THEN
    IF v_estado <> 'ABIERTA' THEN RAISE … CONSTRAINT = 'movimientos_caja_solo_caja_abierta'; END IF;
    IF NEW.registrado_por IS DISTINCT FROM v_abierta_por THEN RAISE … CONSTRAINT = 'movimientos_caja_de_quien_abrio'; END IF;
  END IF;
  IF NEW.concepto = 'AJUSTE' AND NEW.caja_corregida_id IS NOT NULL THEN
    SELECT c.estado INTO v_corregida FROM public.cajas c
     WHERE c.academia_id = NEW.academia_id AND c.id = NEW.caja_corregida_id;
    IF v_corregida IS NOT NULL AND v_corregida <> 'CERRADA' THEN
      RAISE … CONSTRAINT = 'movimientos_caja_ajuste_de_caja_cerrada';
    END IF;
  END IF;
  RETURN NEW;
END $$;
```

Si la caja corregida no se ve, decide la llave compuesta (`23503`), como PP1. El `REVOKE ALL … FROM PUBLIC` de la función
se repite después del `CREATE OR REPLACE`.

`cajas_cerrada_no_se_reabre`: función `SECURITY INVOKER` con `IF OLD.estado = 'CERRADA' AND NEW.estado IS DISTINCT FROM
'CERRADA' THEN RAISE … check_violation`, `BEFORE UPDATE ON cajas FOR EACH ROW`, y su `REVOKE ALL … FROM PUBLIC`.

### 7. Alcance de lectura (030a) y resumen del día (030b)

`condicionDeAlcance` con `SU_CAJA` queda:

```sql
AND (c.abierta_por = $yo
     OR EXISTS (SELECT 1 FROM cierres_caja k
                 WHERE k.academia_id = c.academia_id AND k.caja_id = c.id AND k.cerrado_por = $yo))
```

Ya no recibe `hoy`. El resumen del día (030b) usa la misma función: una consulta con las sumas por caja (`FILTER`), el
cierre vigente con `LEFT JOIN … reabierto_en IS NULL`, montos como `::text`; los totales se suman con `Decimal` en el
servicio. Fecha por omisión con `RELOJ` en Lima.

### 8. Web

- `useCajaActual()` no cambia de clave (ya incluye `usuarioId`, criterio 28 de 003); su contenido pasa a ser "tu caja".
- `DialogoAjuste` pide las cajas cerradas con `GET /api/cajas` (últimos 31 días) y filtra `estado === 'CERRADA'`.
- El historial filtra por persona sobre la lista cargada (DT-11), con `abiertaPor.id`.

### 9. Pruebas protegidas existentes

El test-writer hace primero el commit "Pruebas protegidas (030): …" con la tabla de la spec. Pautas:

- Utilidades: `abrirCajaDeHoy(e)` y similares reciben quién abre; si una prueba cobra o aprueba con el administrador,
  abre también la caja del administrador. Las comprobaciones de "el movimiento entró a la caja X" pasan a la caja del
  actor.
- Las inserciones directas de movimientos (`crearIngresoDePrueba`, `crearEgresoDePrueba`) usan como `registrado_por` a
  quien abrió la caja.
- `reabrirCajaDePrueba` deja de hacer `UPDATE` de `CERRADA` a `ABIERTA`: siembra el cierre 1 ya con su reapertura
  mientras la caja sigue `ABIERTA`, y luego el cierre 2.
- Ninguna aserción vigente se quita; las de la reapertura se convierten en las del criterio 24.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1: índice único parcial `(academia_id, abierta_por)` y bloqueo consultivo por persona | Mantener el bloqueo de toda la academia | Dos turnos abren a la vez sin esperarse; la garantía sigue en el índice |
| DT-2: la base exige `registrado_por = abierta_por` | Solo la API | Defensa en profundidad, como el trigger de caja cerrada (DT-4 de 006); obliga a ajustar las siembras directas |
| DT-3: trigger contra reabrir y sin `UPDATE` de reapertura | Borrar las columnas de reapertura | Los cierres reabiertos de antes se siguen mostrando y su PDF no cambia |
| DT-4: bloqueo consultivo del ticket después de la caja | Una secuencia por academia | Una secuencia deja huecos al revertir, y el ticket hoy es 1, 2, 3… sin huecos (criterio 25 de 007) |
| DT-4 bis: el bloqueo va dentro de `confirmarPagoEnTransaccion` | En cada servicio que confirma | Un solo lugar para la 007, la 010 y la 016 |
| DT-5: `AJUSTAR_CAJA` reemplaza a `REABRIR_CAJA` | Conservar `REABRIR_CAJA` sin uso | La matriz no tiene permisos muertos; la web usa `puede` |
| DT-6: caja ajena → 404 | 409 `CAJA_DE_OTRO_USUARIO` | No revela cajas fuera del alcance (PQ1 de 006); la web nunca lo ofrece |
| DT-7: mensajes de `SIN_CAJA_ABIERTA` y `CAJA_DE_OTRO_DIA` sin cambios | "Abre tu caja…" en la API | La web ya los reemplaza con su texto; menos pruebas tocadas |
| DT-8: `leerCajaAbierta(tx, usuarioId, ahora)` | Un parámetro opcional | Sin `usuarioId` no hay respuesta correcta: obligatorio |
| DT-9: alcance de la secretaria = las que abrió o cerró | Solo las que abrió | No le quita los cierres que ya hizo en cajas de otras personas antes del cambio |
| DT-10: `cajaCorregida` opcional en la respuesta | Clave obligatoria `null` en todos los movimientos | No cambia las respuestas ni las simulaciones de los movimientos que no son ajuste |
| DT-11: filtro por persona en la web | `?usuarioId=` en `GET /api/cajas` | PQ3 de 006 fija que la lista ignora otros parámetros (prueba protegida); la lista ya trae `abiertaPor` |
| DT-12: ruta propia para el resumen del día | Sumar en la web desde el historial | La API decide los montos con `Decimal` y aplica el alcance en un solo lugar |
| DT-13: `AJUSTE` en su propia migración | En la misma que usa el valor | PostgreSQL no deja usar un valor de enum nuevo en la misma transacción (como DT-3 de 019) |
| DT-14: `actual` devuelve la caja propia | Una lista de las cajas abiertas | Cada pantalla de cobro necesita una sola caja: la de quien cobra |
| Ajuste solo en efectivo (P3) | Ajustes en Yape o transferencia | Solo el efectivo se cuenta al cerrar; Yape y transferencia salen de pagos verificados |
| Ajuste con caja corregida obligatoria (P3) | Referencia opcional | Un ajuste corrige siempre algo ya cerrado; sin referencia sería un ingreso o egreso libre |

## Migraciones

- `<marca>_concepto_ajuste`: solo `ALTER TYPE concepto_movimiento_caja ADD VALUE 'AJUSTE'`.
- `<marca>_caja_por_turnos` (en este orden): comprobación del rol; `DROP INDEX cajas_una_abierta_por_academia`;
  `ALTER TABLE cajas DROP CONSTRAINT cajas_academia_id_fecha_key`; `CREATE UNIQUE INDEX cajas_una_abierta_por_usuario`;
  `CREATE INDEX cajas_academia_id_fecha_idx`; columna y llave de `caja_corregida_id`; los tres `CHECK` del criterio 5;
  `CREATE OR REPLACE` de la función del trigger y su `REVOKE`; función y trigger `cajas_cerrada_no_se_reabre` y su
  `REVOKE`; `REVOKE UPDATE (reabierto_por, reabierto_en, motivo_reapertura) ON cierres_caja FROM aquagestion_app`.
- Sin cambios de datos. Reversible a mano (comentario al inicio de la migración, como en la 019).
- En la PC del responsable: `npm run db:migrar`. Antes, cerrar las cajas abiertas (guía).

## Riesgos

- **Muchas pruebas protegidas tocadas.** Mitigación: un solo commit de pruebas protegidas con la tabla de la spec; el
  orquestador revisa con `git diff` que solo cambien siembras, cajas de quien cobra y lo que D-39 cambia; el revisor lo
  vuelve a comprobar.
- **Un camino de confirmación que no pase por `confirmarPagoEnTransaccion`.** Hoy no hay otro (007a, 007b, 010, 016); el
  adversarial lo busca.
- **Interbloqueo nuevo con el ticket.** Mitigación: el orden del punto 1 y la prueba del criterio 21.
- **Siembras E2E y de carga** que cobran con un usuario distinto del que abrió la caja: fallarían con
  `SIN_CAJA_ABIERTA`. Se revisan en las tareas.
- **El cierre del administrador sobre la caja de otra persona** depende de P1; si Bryan dice que no, el criterio 23 y el
  32 pierden esa parte y el 404 vale para todos.
