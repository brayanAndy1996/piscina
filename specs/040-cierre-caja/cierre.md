# 040 · Textos de cierre para los documentos compartidos

Esta historia no edita `specs/backlog.md`, `docs/arquitectura.md`, `docs/decisiones.md`, `CLAUDE.md` ni `README.md`: los mantiene
la otra conversación. Aquí van los textos listos para pegar, con el estilo de las entradas de la 034b y la 037. Los nombres de
funciones y de archivos son los del código.

## 1. `specs/backlog.md`

**Dónde va:** en «### Notas», después de la entrada de la 037 y antes de «Antes del lanzamiento». En la tabla, la fila de la 040
pasa de ⬜ a ✅ al unir el PR.

```markdown
- **040 · Cierre de caja por método y por denominación** (D-43, punto 17 y P8; [`040-cierre-caja/spec.md`](040-cierre-caja/spec.md)).
  Entrega única. Ruta crítica: sí (el cierre, los montos en efectivo y las lecturas). Estado: en PR, pendiente de unirse a `main`;
  se marca ✅ al unirla. Ronda 1 del ataque (23/12/2026, sin fallas críticas ni altas; el detalle está en
  [`rondas.md`](040-cierre-caja/rondas.md)): tres bajas, que quedan como deuda.
  - **Decisión, no deuda:** el «N° de cobros» del PDF incluye los ajustes de ingreso (sección 4 de `plan.md`), así «Entró» es siempre
    la suma de lo contado.
  - **Deuda de la 040** (no abre ronda, D-31):
    - **(a) Diálogo que desaparece sin aviso.** Si otra persona cierra la caja mientras se cuenta, el diálogo de cierre se cierra sin
      decir nada.
    - **(b) Error de la observación que sigue visible.** «Explica la diferencia (sobrante o faltante)» sigue a la vista al volver a
      cuadrar, hasta enviar.
    - **(c) Nombres fuera de Latin-1 en el PDF.** Un nombre con caracteres fuera de Latin-1 sale con «?». Es el límite ya conocido
      de la 006b.
```

## 2. `docs/arquitectura.md`

**Dónde va:** después de «## Lo que construye la historia 037b (lote de ajustes, segunda entrega)» y antes de «## Estructura de carpetas».

```markdown
## Lo que construye la historia 040 (cierre de caja por método y por denominación)

Sale de `specs/040-cierre-caja/spec.md` (criterios 1 a 28; D-43, punto 17 y P8; P-1 a P-3) y de `plan.md` (DT-1 a DT-9). Tiene una
migración nueva, `20261223051812_cierre_por_metodo`. La ruta crítica está en el cierre (qué se guarda, quién cierra y la clave de
idempotencia), en los montos en efectivo y en las lecturas: un resultado `MIXTO` no puede salir como «Cuadra».

- **Columnas de `cierres_caja` (criterio 1, DT-1 y DT-2).** Once columnas `smallint` para el desglose (`moneda_010`, `moneda_020`,
  `moneda_050`, `moneda_1`, `moneda_2`, `moneda_5`, `billete_10`, `billete_20`, `billete_50`, `billete_100` y `billete_200`), cuatro
  `numeric(12,2)` (`declarado_yape`, `declarado_transferencia`, `diferencia_yape` y `diferencia_transferencia`) y `recibido_por`
  (`text`), todas `NOT NULL`. `monto_declarado` y `diferencia` siguen siendo el efectivo. La diferencia total y el resultado no se
  guardan: se calculan de las tres.
- **`CHECK` de la base (criterio 2, P8).** Nuevos: `cierres_caja_desglose_valido` (cada cantidad, de 0 a 9 999),
  `cierres_caja_desglose_cuadra` (`monto_declarado` es la suma del desglose), `cierres_caja_diferencia_yape_cuadra` y
  `cierres_caja_diferencia_transferencia_cuadra` (la diferencia es el declarado menos el esperado de su método) y
  `cierres_caja_recibido_por_valido` (de 3 a 120 caracteres y no solo espacios). Se amplían, con el mismo nombre,
  `cierres_caja_montos_finitos`, `cierres_caja_montos_no_negativos` y `cierres_caja_diferencia_con_observacion`: si una de las tres
  diferencias no es cero, hace falta `observacion`.
- **Privilegios (criterio 3).** RLS, índices, llaves, triggers y `PRIVILEGIOS_APP` no cambian. `aquagestion_app` conserva `SELECT` e
  `INSERT` sobre `cierres_caja`: un `UPDATE` de cualquiera de las columnas nuevas falla con `42501`.
- **Una sola suma (criterio 4, DT-3).** `sumarDesglose(desglose)` (`packages/contratos/src/denominaciones.ts`) suma en céntimos
  enteros (`bigint`) y devuelve un texto con dos decimales. `DENOMINACIONES` es la única lista de las once denominaciones: la usan el
  esquema, la suma y la web. La API convierte el resultado con `aDecimal` (`cajas.service.ts`) y nunca lee un total del cliente.
- **Diferencias y resultado en un solo lugar (criterio 5, DT-4).** `calcularDiferencias(declarado, esperado)`
  (`backend/src/modulos/caja/dominio/esperado.ts`) da la diferencia de cada método, la total y el resultado: `CUADRA`, `SOBRANTE`,
  `FALTANTE` o `MIXTO` («Sobra y falta», con sobrante y faltante aunque la total sea cero). `diferenciasDelCierre` y
  `montosDelCierre` (`backend/src/modulos/caja/dominio/cierre.ts`) arman la parte común del cierre para el detalle, «Tu caja», el
  historial, el resumen del día y R3, así que ninguna lectura calcula el resultado mirando solo el efectivo. La total se muestra,
  pero nunca decide si la caja cuadra. La especificación llama `cierreDeMontos` a esa función; el código la llama `montosDelCierre`.
- **Montos de diez en diez céntimos (criterio 15, P-1 y DT-7).** En los contratos y las interfaces, no en la base.
  `montoEnEfectivoSchema` (`packages/contratos/src/dinero.ts`) lo usan el egreso menor, el ajuste y el pago `DESDE_CAJA`;
  `montoInicialSchema`, la apertura. En el dominio, `validarMonto` con `enEfectivo` (`backend/src/modulos/caja/movimientos.ts`)
  rechaza lo que no es múltiplo de 0.10 antes de tocar la base. `cajas` y `movimientos_caja` no tienen `CHECK` nuevo: el cobro sigue
  siendo siempre sol entero.
- **Cierre (criterios 6 a 11, DT-8).** `cerrar` (`cajas.service.ts`) mantiene el orden y los bloqueos de siempre: actor, caja con
  `FOR UPDATE`, clave, estado, resumen y último movimiento visto. Después suma el desglose, calcula las diferencias contra el esperado
  de los tres métodos leído con la caja bloqueada, exige observación si alguna no cuadra, inserta el cierre, pasa la caja a
  `CERRADA` y audita. Un reintento con la misma clave compara las once cantidades, los dos declarados (`"88"` y `"88.00"` son iguales)
  y el nombre recortado; la observación y `ultimoMovimientoVisto` no cuentan. La aprobación de un Yape bloquea la caja de quien
  aprueba (`registrarIngresoEnCaja`), así que el `CAJA_CAMBIO` cubre también los Yape.
- **Auditoría (criterio 14, RN-22).** `CAJA_CERRADA` guarda el desglose, los tres declarados, las tres diferencias, la total y
  `recibidoPor`, con los montos como texto y con quien cerró como actor. El nombre de quien recibe no aparece en el registro técnico,
  ni en un 400 ni en un 500.
- **Lecturas (criterios 17 a 21).** `GET /api/cajas/{id}`, `/actual` y las respuestas de cierre, egreso y ajuste dan el desglose, los
  tres declarados, las diferencias, el resultado y `recibidoPor`. Las listas (`historial.service.ts`) y el resumen del día
  (`resumen-del-dia.service.ts`) llevan, por caja, los declarados y las diferencias de Yape y transferencia, la total y
  `recibidoPor`; el desglose solo sale en el detalle, «Tu caja» y el PDF. Los totales del día suman lo declarado, las diferencias y
  `cajasConDiferencia` (solo las cerradas). El PDF del cierre (`pdf/cierre-pdf.ts`) suma «Lo que entró por método», la diferencia total
  con el resultado, «Efectivo contado» y «Efectivo recibido por»; el nombre pasa por `textoParaPdf`. R3
  (`reportes/exportacion/documentos.ts`) conserva la hoja «Cajas» y suma la hoja «Cierres», con su fila «Total»: su pantalla no muestra
  quién recibió el efectivo, y el Excel y el PDF sí. R1, R2, R8, R14 y el dashboard no cambian: siguen sumando lo registrado, no lo
  declarado.
- **Web (criterios 22 a 27).** `ConteoDeEfectivo.tsx` cuenta por monedas y billetes con su subtotal, y «Efectivo contado» se suma
  solo. `DialogoCierre.tsx` muestra el esperado de los tres métodos antes de contar, pide los declarados y quién recibe, exige la
  observación si algo no cuadra y, ante `CAJA_CAMBIO`, conserva las cantidades escritas. `montos.ts` da el texto de cada diferencia
  (`describirCierre`) para el historial, «Cajas del día» y R3. `ResultadoDelCierre.tsx` y `CierresDeLaCaja.tsx` comparten
  `DatosDelCierre`, que muestran «Tu caja» y el detalle.
- **Semilla (criterio 28).** `backend/prisma/seed.ts` y `backend/carga/sembrar.ts` crean cierres con desglose, los tres declarados y
  quién recibió (nombres inventados). `delfines` conserva su sobrante de S/ 0.50.
```

## 3. `README.md`

**Dónde va:** después del párrafo de la 037a y la 037b, y antes de «## Cómo levantarlo en Windows».

```markdown
**040 · Cierre de caja por método y por denominación** está construida y pendiente de unirse a `main` (la 040 se marca ✅ al unirla).
Trae:

- **Cierre por tres métodos:** quien cierra cuenta el efectivo por monedas y billetes (de S/ 0.10 a S/ 200), declara el Yape y la
  transferencia que entraron a su caja y escribe quién recibe el efectivo. La caja cuadra solo si cuadran los tres métodos. Si no
  cuadra, se cierra con una observación. El resultado puede ser «Cuadra», «Sobrante», «Faltante» o «Sobra y falta».
- **Montos de diez en diez céntimos:** la apertura, los egresos, los ajustes y los pagos a entrenador desde caja aceptan solo
  múltiplos de S/ 0.10. Los cobros siguen siendo soles enteros.
- **Lecturas:** el detalle, «Tu caja», el historial, «Cajas del día», R3 y el PDF del cierre muestran los tres métodos y quién
  recibió el efectivo. R3 suma la hoja «Cierres» en el Excel y en el PDF.
- **Auditoría:** `CAJA_CERRADA` guarda el desglose, los tres declarados, las diferencias y quién recibió.
- **Una migración nueva,** `20261223051812_cierre_por_metodo`. Hace falta `npm ci` (el esquema de Prisma cambió) y
  `npm run db:preparar`. Sin paquetes ni variables nuevas.
- **Lo que todavía no trae:** la deuda está en la nota de la 040 en `specs/backlog.md`: el diálogo que desaparece si otra persona
  cierra la caja, el error de la observación que sigue visible y los nombres fuera de Latin-1 en el PDF.
- **Cómo verlo en tu PC:** la guía de uso lo explica en «Tu caja», «Historial de cajas» y «Cajas del día», y la guía local en
  «Después de traer la historia 040».
```
