# 040 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma`, una migración, `seed.ts`; `backend/carga/sembrar.ts`.
- `backend/src/modulos/caja/`: `cajas.service.ts` (`cerrar`), `dominio/esperado.ts`, `dominio/resumen-del-dia.ts`, `lectura.ts`,
  `historial.service.ts`, `resumen-del-dia.service.ts`, `lecturas-por-rango.ts`, `movimientos.ts`, `pdf/cierre-pdf.ts`, `index.ts`.
- `backend/src/modulos/reportes/`: `dominio/cajas.ts`, `exportacion/documentos.ts`, `exportacion/formato.ts`.
- `packages/contratos/src/`: `denominaciones.ts` (nuevo), `dinero.ts`, `caja.ts`, `reportes.ts`, `pagos-entrenadores.ts`, `index.ts`.
- `frontend/src/modulos/caja/`: `DialogoCierre.tsx`, `ConteoDeEfectivo.tsx` (nuevo), `montos.ts`, `ResultadoDelCierre.tsx`,
  `CierresDeLaCaja.tsx`, `PaginaHistorialCajas.tsx`, `PaginaCajasDelDia.tsx`, `FormularioApertura.tsx`, `DialogoEgreso.tsx`,
  `DialogoAjuste.tsx`; el formulario del pago a entrenador; `reportes/ResultadoCierres.tsx`.

## Diseño

### 1. Cálculo

- `denominaciones.ts` es la única lista: la usan el esquema, la suma, el diálogo, el PDF y las columnas de la consulta.
- `sumarDesglose` trabaja con `bigint` en céntimos, como `restarMontos`. La API hace `aDecimal(sumarDesglose(datos.desglose))`.
- `calcularDiferencias({ efectivo, yape, transferencia }, esperado)` en `dominio/esperado.ts` llama a `calcularDiferencia` por método y
  decide el resultado. Una función `cierreDeMontos(fila)` arma la parte común del cierre (declarados, diferencias y resultado) para
  las cuatro lecturas: hoy cada una llama a `calcularDiferencia` con el efectivo, y esa es la forma más fácil de que una pantalla
  siga diciendo «Cuadra».

### 2. `cerrar`

El orden y los bloqueos no cambian: actor, caja con `FOR UPDATE`, clave, estado, `leerResumen`, último movimiento. Después:

1. suma el desglose y calcula las diferencias contra el esperado de los tres métodos, leído con la caja bloqueada;
2. si alguna no es cero y no hay observación, 400;
3. inserta el cierre, pasa la caja a `CERRADA` y audita.

En la rama de la clave repetida se leen las once cantidades, los dos declarados y el nombre, y se comparan con los del cuerpo.

La aprobación de un Yape ya bloquea la caja de quien aprueba en `registrarIngresoEnCaja`: la carrera del criterio 10 queda cubierta sin
código nuevo; solo le falta su prueba.

### 3. Dónde pueden aparecer céntimos (revisado en el código)

| Entrada | Hoy | Queda |
| --- | --- | --- |
| Inscripción y mensualidad (con o sin ajuste o código) | Sol entero (`calcularTotal`) | Igual |
| Clase particular | Sol entero (`precioClaseParticularSchema`) | Igual |
| Monto inicial | `montoNoNegativoSchema`, dos decimales | `montoInicialSchema` |
| Egreso menor y ajuste de caja | `montoSchema` | `montoEnEfectivoSchema` |
| Pago a entrenador | `montoSchema` en los dos orígenes | `montoEnEfectivoSchema` solo en `DESDE_CAJA` |

El múltiplo se comprueba sobre el texto (sin segundo decimal, o cero), sin `number`. En `movimientos.ts`, `validarMonto` recibe si es de
efectivo contable; `registrarIngresoEnCaja` no lo exige: sus montos los decide el cobro.

### 4. PDF y R3

- `textoDeDiferencia(diferencia, resultado)` recibía el resultado del cierre. Pasa a decidir la palabra por el signo de cada
  diferencia: con el resultado global diría «Sobra y falta» en una línea del efectivo.
- Las tablas nuevas son cortas (3 y 11 filas); si no caben, pasan enteras a la página siguiente. Se mantienen los tramos, la señal y
  el orden fijo de las llamadas, para que los bytes sean deterministas.
- «Número de cobros»: los `INGRESO` de ese método entre los movimientos hasta `movimientosHasta`; el ajuste de ingreso cuenta en
  efectivo, así «Entró» es siempre la suma de lo contado.

### 5. Web

- `ConteoDeEfectivo` recibe las cantidades y avisa cada cambio; muestra subtotal y total con `sumarDesglose`. Con una cantidad inválida no
  inventa un total: el campo muestra su error y la diferencia del efectivo no se calcula.
- El `Modal` pasa a `ancho="amplio"`. Dos columnas desde `sm` (monedas y billetes) y una en el celular, con etiqueta, cantidad y subtotal
  en la misma fila. Los campos son `text` con `inputMode="numeric"`: la rueda del ratón no cambia la cantidad.
- `alCerrar` del `Modal` (Escape y fondo) no hace nada si hay algo escrito; «Volver» llama a su propia función.
- `describirCierre(cierre)` en `montos.ts` da el texto de las listas: «Cuadra» o «Efectivo: faltante de S/ 80.00 · Yape: sobrante de
  S/ 80.00». La usan el historial, «Cajas del día» y R3.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Once columnas `smallint` | Tabla hija por denominación | Un `CHECK` de la misma fila garantiza la suma. La hija pide un trigger diferido, otra RLS y permite un desglose a medias |
| DT-1 | Una columna `jsonb` | El `CHECK` tendría que leer claves y tipos dentro del JSON; un dato raro pasa más fácil. Las denominaciones no cambian casi nunca: una nueva es una migración corta |
| DT-2. Conservar `montoDeclarado` y `diferencia` | `declarado: { efectivo, … }` y `diferencias: { … }` | Se lee mejor, pero cambia unas 25 pruebas protegidas sin ganar nada: cada cambio es una ocasión de debilitar una |
| DT-3. Una función de suma compartida | Una en la API con `Decimal` y otra en la web | Dos listas de denominaciones se pueden desviar. La base es la segunda comprobación |
| DT-4. `MIXTO` | `CUADRA` si el total es cero, o un booleano `cuadra` aparte | Lo primero es lo que D-43 prohíbe; lo segundo deja dos campos que pueden contradecirse |
| DT-6. Hoja «Cierres» en R3 | Siete columnas más en «Cajas» | A4 horizontal ya usa letra de 6 puntos con 19 columnas |
| DT-7. 0.10 en contratos e interfaces | `CHECK` en `cajas` y `movimientos_caja` | Bloquearía movimientos de una caja ya abierta con céntimos y obligaría a cambiar los montos sembrados de R1 y R2, que prueban la suma exacta |
| DT-8. El nombre cuenta para la clave | Ignorarlo, como la observación | Si se perdió la respuesta y la persona corrige el nombre, un 200 le haría creer que se cambió |
| DT-9. Completar los cierres de ejemplo | Borrarlos o `CHECK … NOT VALID` | Borrarlos dejaría cajas cerradas sin cierre; `NOT VALID` deja filas que no cumplen para siempre |

## Migraciones

`<marca>_cierre_por_metodo`, en una transacción, sin editar las aplicadas:

1. comprueba el rol de la app, como las demás;
2. agrega las columnas con un valor por defecto temporal y quita los `CHECK` que se amplían;
3. con `NO FORCE ROW LEVEL SECURITY` en `cierres_caja` solo alrededor del `UPDATE` (precedente: `20261207130000`, 017b), completa las
   filas. En décimos de sol, `d = trunc(monto_declarado * 10)::bigint`:

   ```sql
   billete_200 = d / 2000,        billete_100 = (d % 2000) / 1000,       billete_50 = (d % 1000) / 500,
   billete_20  = (d % 500) / 200, billete_10  = ((d % 500) % 200) / 100, moneda_5   = (d % 100) / 50,
   moneda_2    = (d % 50) / 20,   moneda_1    = ((d % 50) % 20) / 10,    moneda_050 = (d % 10) / 5,
   moneda_020  = (d % 5) / 2,     moneda_010  = (d % 5) % 2
   ```

   Si `monto_declarado` no es múltiplo de 0.10, se baja, se recalcula `diferencia` y la observación nula queda en «Ajustado al
   actualizar el sistema». `FORCE` se vuelve a activar en la misma transacción y la prueba lo comprueba;
4. quita los valores por defecto y crea los `CHECK`, ya validados.

Es reversible a mano: quitar las columnas y volver a los tres `CHECK` de la 006. La fecha del nombre va después de la última migración
que esté en `main` al empezar; si la 038 se une antes, no chocan (no tocan las mismas tablas).

## Riesgos

- **Una lectura olvidada.** Si una sigue calculando el resultado solo con el efectivo, un `MIXTO` sale como «Cuadra». Mitigación: la
  función común y la prueba que compara detalle, historial, resumen, PDF y R3 sobre la misma caja.
- **Muchas pruebas usan el cierre.** Cerca de 45 archivos pasan por las utilidades. Primero se cambian solo las utilidades y se corre la
  carpeta: lo que siga en rojo es lo que de verdad depende del cambio.
- **Caja abierta con céntimos al actualizar.** Cierra con una diferencia de céntimos explicada (criterio 16). La guía ya pide cerrar las
  cajas antes de actualizar.
- **Cruce con la 039** en `lecturas-por-rango.ts` y `documentos.ts`: funciones distintas (R3 frente a R1 y R9). La segunda en unirse
  actualiza su rama y corre `reportes/`.
