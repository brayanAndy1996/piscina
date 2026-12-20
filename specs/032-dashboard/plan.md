# 032 · Plan técnico

## Módulos afectados

- `packages/contratos/src/dashboard.ts` (nuevo) y su exportación en el índice del paquete: `consultaDashboardSchema` y
  `respuestaDashboardSchema`.
- `backend/src/modulos/dashboard/` (nuevo):
  - `dashboard.controller.ts`: `GET /api/dashboard`;
  - `dashboard.service.ts`: la lectura;
  - `dominio/indicadores.ts`: cálculos puros (activos, por vencer, inicio de «por vencer», libres, totales);
  - `dashboard.module.ts`, registrado en el módulo de la aplicación.
- `backend/src/modulos/caja/`: `ingresos.ts` (nuevo) con `sumarIngresosPorMetodo`, exportado en `index.ts`;
  `PREFIJOS_SIN_HEAD` suma `/dashboard`.
- `backend/src/modulos/mensualidades/index.ts`, `matriculas/index.ts` y `clases/index.ts`: exportan, sin cambiarlas, las
  funciones que se reutilizan (si todavía no lo hacen).
- `frontend/src/modulos/dashboard/` (nuevo): `api.ts`, `hooks.ts` (`useDashboard`) e `IndicadoresDeLaAcademia.tsx`.
- `frontend/src/modulos/panel/PaginaPanel.tsx`: muestra la sección al alcance `TODO` de `VER_REPORTES_FINANCIEROS`.
- `frontend/src/modulos/mensualidades/PaginaMensualidades.tsx`: filtro inicial `?estado=`.
- `docs/arquitectura.md`: sección de la 032 (documentador).

## Diseño

### Ruta y permisos (criterios 1 a 3)

`DashboardController` con `@Get()` en `@Controller('dashboard')` y `@Permiso('VER_REPORTES_FINANCIEROS')`. El
middleware y el guard de siempre deciden sesión, academia activa, cambio obligatorio y permiso. Después, antes de leer la
dirección, el controlador exige `alcanceDeCajas(sesion.usuario.rol) === 'TODO'` y si no lanza `sinPermiso()` (403
`SIN_PERMISO`). Recién entonces valida la consulta con `consultaDashboardSchema` (objeto vacío estricto, con
`consultaCruda(solicitud)` como el listado de mensualidades): cualquier parámetro es 400. La respuesta lleva
`Cache-Control: no-store`. `/dashboard` va en `PREFIJOS_SIN_HEAD` para que `HEAD` responda 404.

### Lectura (criterios 4 a 15)

`DashboardService.leer(sesion)`:

1. `ahora = reloj.ahora()`, `hoy = hoyEnLima(ahora)`, `M = mesDeTexto(hoy.slice(0, 7))`, `dia1 = primerDiaDelMes(M)`.
2. Una sola `conAcademia(sesion.usuario.academiaId, …, { aislamiento: 'RepeatableRead' })`, sin `bloquearActorVigente`,
   sin `FOR UPDATE`/`FOR SHARE` y sin auditoría. Dentro, en este orden:
   - **Configuración:** `leerConfiguracion(tx, …)` → `diasPorVencer`.
   - **Ingresos:** `sumarIngresosPorMetodo(tx, hoy, hoy)` y `sumarIngresosPorMetodo(tx, dia1, hoy)`. La función nueva de
     `caja/ingresos.ts`:

     ```sql
     SELECT m.metodo::text AS metodo, coalesce(sum(m.monto), 0)::text AS monto
       FROM cajas c
       JOIN movimientos_caja m ON m.academia_id = c.academia_id AND m.caja_id = c.id
      WHERE c.academia_id = ${tx.academiaId}::uuid AND m.academia_id = ${tx.academiaId}::uuid
        AND c.fecha >= ${desde}::date AND c.fecha <= ${hasta}::date
        AND m.tipo = 'INGRESO'::tipo_movimiento_caja
      GROUP BY m.metodo
     ```

     Devuelve `{ efectivo, yape, transferencia }` como `Decimal` (cero el método que no aparece). Es la misma regla que la
     subconsulta de `ResumenDelDiaService` (todos los `INGRESO` de las cajas de esas fechas, sin alcance porque el
     dashboard es solo del alcance `TODO`); la prueba del criterio 8 compara las dos respuestas.
   - **Pagos por verificar:**

     ```sql
     SELECT count(*)::int AS cantidad, coalesce(sum(monto), 0)::text AS monto, min(registrado_en) AS mas_antiguo_en
       FROM pagos
      WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE_VERIFICACION'::estado_pago
     ```

   - **Mensualidades:** `leerMensualidadesParaEstado(tx, [M−1, M, M+1], null)` y `agruparPorMes` (la misma lectura del
     listado de la 010b y del panel del alumno). Por cada alumno, `elegirMensualidades({ hoy, mes: M, diasPorVencer,
     meses })`. Activo si `meses.get(M)?.pagada === true`; por vencer si `estado === 'POR_VENCER'`. Así `porVencer` no
     puede separarse de `totales.POR_VENCER` del listado (criterio 13).
   - **Clases:**

     ```sql
     SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
            to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
            c.aforo::int AS aforo, u.nombres, u.apellidos
       FROM clases c
       JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
      WHERE c.academia_id = ${tx.academiaId}::uuid AND ${claseVigenteEnMesSql('c', M)}
     ```

     y `contarOcupacion(tx, ids, M, ahora)` (sin bloquear; aquí no se decide cupo, solo se informa).
3. Fuera de la transacción, el dominio puro arma la respuesta: totales con `Decimal` y `aTextoMonto`, `libres = max(0,
   aforo − ocupados)`, `porVencerDesde = max(1, último − diasPorVencer + 1)` (la misma cuenta que `estaPorVencer`; se
   agrega una función hermana en `mensualidades/dominio/ventana.ts` o en el dominio del dashboard, probada con los
   mismos casos), orden con `ordenDeClases`. Se valida con `respuestaDashboardSchema.parse` antes de responder, como
   `ClasesDeLaListaService`.

### Web (criterios 16 a 19)

- `useDashboard()` con TanStack Query, clave `['dashboard']`, `staleTime: 0`, sin `refetchInterval`. La sección usa
  `useRecienPedida` (como el inicio de recepción) para no mostrar cifras de una visita anterior. Se limpia con la caché al
  cerrar sesión, como las demás.
- `PaginaPanel`: `const verIndicadores = alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS') === 'TODO'`; si es así,
  `<IndicadoresDeLaAcademia />` antes de `<InicioDeRecepcion />`. Para S, E y AL el componente no se monta y no hay
  petición.
- Componentes propios de `frontend/src/componentes/ui.tsx` (`BarraDeProgreso`, `Insignia`, `MontoAnimado`, `Cargando`) y
  utilidades de `lib/dinero` (`sumarMontos`, `formatearSoles`, `parteDelTotal`). El total que trae la API se muestra tal
  cual; la web no suma montos con `number`.
- `PaginaMensualidades`: el estado inicial de `filtros.estado` sale de `useSearchParams().get('estado')`, validado con
  `estadoMensualidadSchema.safeParse`; un valor inválido se ignora. Los cambios de filtro posteriores no tienen que
  escribirse en la dirección.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Permiso: `VER_REPORTES_FINANCIEROS` con alcance `TODO` (`alcanceDeCajas`), comprobado antes de leer. | Una fila nueva `VER_DASHBOARD: { ADMIN: 'TODO' }` en la matriz. | El dashboard muestra los ingresos de todas las cajas, que es exactamente lo que el alcance `TODO` de ese permiso protege, y el administrador es el único con ese alcance. Una fila nueva obligaría a cambiar varias pruebas protegidas que fijan la matriz completa o sus 28 filas (por ejemplo, `packages/contratos/src/permisos.test.ts` y `backend/test/integracion/planes-clases/permisos.test.ts`), y la tabla 2.1 no tiene una fila de dashboard. Si algún día la secretaria tuviera `TODO` en reportes financieros, también vería el dashboard, lo que es coherente. |
| DT-2. Un solo endpoint agregado `GET /api/dashboard` en un módulo nuevo, con una sola transacción `REPEATABLE READ`. | Armar el dashboard en la web con `resumen-del-dia`, `pagos/pendientes`, `mensualidades` y `clases/ocupacion`. | Esas rutas tienen topes (200 y 500 filas), devuelven datos personales que el dashboard no necesita, no hay ninguna que dé los ingresos del mes, y cuatro lecturas separadas no son una misma foto. |
| DT-3. Ingresos con una función nueva de caja, `sumarIngresosPorMetodo(tx, desde, hasta)`, y una prueba que compara con el resumen del día. | Llamar a `ResumenDelDiaService` día por día, o cambiarlo para que use la función nueva. | Llamarlo día por día haría hasta 31 consultas y aplicaría el alcance por rol, que aquí sobra. Cambiar el servicio de la 030b tocaría código con pruebas protegidas sin necesidad. |
| DT-4. Activos y por vencer con `leerMensualidadesParaEstado`, `agruparPorMes` y `elegirMensualidades`. | Contar con `alumnos.estado = 'ALUMNO_ACTIVO'`, o con una consulta propia de matrículas `VIGENTE` de M. | `alumnos.estado` lo cambia una tarea programada y puede ir atrasado. Una consulta propia podría separarse del listado de mensualidades. Con la misma lectura, la cifra cuadra con Mensualidades y con el panel del alumno. |
| DT-5. «Por vencer» con `diasPorVencer` (HU-11), no con `diasPrioridadRenovacion`. | Usar la ventana de renovación. | Son dos configuraciones distintas (DR-3 de 003). El estado «Por vencer» del listado usa `diasPorVencer`, y el dashboard debe dar la misma cifra. La ventana de renovación decide cuándo se puede renovar, no quién está por vencer. |
| DT-6. Sin actualización automática: se pide al entrar y con «Actualizar». | Pedir otra vez cada N segundos. | Cada lectura recorre varias tablas, y el administrador no necesita tiempo real. Se evita además cargar la base mientras la pestaña está abierta. |
| DT-7. Ocupación con `contarOcupacion` de M y solo las clases vigentes en M. | El `total` de la 025b (solo matrículas) o los `inscritos` de la 004 (el mayor entre M y los meses siguientes). | Es la cuenta con la que se decide el aforo, y sus libres son los `cuposRestantes` de la grilla de clases. Los `inscritos` mezclan M+1, que es la P3. |
| DT-8. La respuesta lleva solo agregados y la clase con su entrenador; los nombres de los alumnos quedan en las pantallas enlazadas. | Incluir las listas de alumnos por vencer o de pagos. | Se reduce la superficie de datos personales (Ley 29733), y esas listas ya existen con sus filtros y permisos. |
| DT-9. Sin E2E de Playwright. | Un flujo E2E del dashboard. | No es un flujo crítico. Bastan las pruebas de integración contra PostgreSQL real y las pruebas de componentes. |
| DT-10. Mensualidades lee `?estado=` solo como filtro inicial. | Llevar todos los filtros de Mensualidades a la dirección. | Basta para el enlace del dashboard y no cambia el comportamiento de la pantalla. |

## Migraciones

- Ninguna.

## Riesgos

- **Que las cifras dejen de cuadrar si cambia una regla en su pantalla de origen.** Mitigación: el dashboard reutiliza las
  mismas funciones (lectura de mensualidades, `contarOcupacion`, `claseVigenteEnMesSql`, `alcanceDeCajas`). Para la única
  consulta nueva, la de ingresos, las pruebas comparan la cifra con el resumen del día.
- **Importaciones entre módulos.** El dashboard depende de caja, mensualidades, matrículas, clases y configuración. Se
  importa siempre desde el `index.ts` de cada módulo, nunca desde archivos internos, y sin ciclos: ninguno de esos
  módulos importa al dashboard.
- **Pruebas de la web que cuentan peticiones del inicio.** Si alguna prueba de `InicioDeRecepcion` o del marco del panel
  cuenta las peticiones del administrador, hay que ajustarla en el commit de la web. No es protegida: ninguna prueba
  protegida del panel renderiza `PaginaPanel`.
- **Rendimiento con muchos datos.** Se acepta (ver `spec.md`). Si hiciera falta, se agrega una caché corta sin cambiar el
  contrato.
