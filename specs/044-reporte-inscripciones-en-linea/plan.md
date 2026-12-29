# 044 · Plan técnico

## Módulos afectados

- `packages/contratos/src/reportes.ts` e `index.ts`: consulta, respuesta, nombre `INSCRIPCIONES_EN_LINEA` y tope.
- `backend/src/modulos/`:
  - `caja/lecturas-por-rango.ts` e `index.ts`: contar por día y leer las inscripciones en línea pagadas;
  - `reportes/`: `inscripciones-en-linea.service.ts` (nuevo), `dominio/inscripciones-en-linea.ts` (nuevo, puro), dos rutas en `inscripciones-en-linea.controller.ts` (nuevo),
    `opciones.service.ts`, `errores.ts`, `reportes.module.ts`;
  - `reportes/exportacion/`: `documento.ts`, `excel.ts`, `pdf.ts` (solo el tipo de celda), `definicion.ts`, `exportacion.service.ts`, `cola.ts`,
    `documentos-inscripciones.ts` (nuevo).
- `frontend/src/modulos/reportes/`: `catalogo.ts`, `consulta.ts`, `api.ts`, `visor.tsx`, `mensajes.ts` y `ResultadoInscripcionesEnLinea.tsx` (nuevo).
- Sin cambios en `backend/prisma/`, `permisos.ts` ni `privilegios-app.ts`.

## Diseño

### 1. La lectura

Parte de la caja, como R9: `cajas` (por fecha) → `movimientos_caja` (`INGRESO`, `INSCRIPCION`, método distinto de efectivo) → `pagos` (`CONFIRMADO`) → `cobros` → `solicitudes_inscripcion` con
`registrada_por IS NULL`, y los `JOIN` de alumno, apoderado (`LEFT`), plan y quien verificó. Cada tabla con `academia_id = tx.academiaId`. El pago y el cobro se buscan con `LATERAL … OFFSET 0`,
como `cobrosAjustadosDesde`: sin estadísticas, el planificador cruzaba todos los pagos con todos los movimientos. Un solo fragmento decide qué entra y lo usan el conteo por día y el detalle.

La fila trae `comprobante_clave` y `foto_clave`, que se quedan en el servicio: la respuesta se arma campo por campo y pasa por el esquema estricto.

### 2. Partes

`partirPorFechas({ porDia, desde, hasta, tope })`, pura: recorre los días con filas y abre una parte cuando el día siguiente no cabe. Cada parte termina el día anterior al primero de la que
sigue; la primera empieza en `desde` y la última termina en `hasta`. Un día que solo ya pasa del tope queda en su propia parte.

### 3. El archivo

El reporte tiene su propio servicio y su `DefinicionDeReporte`; no entra en la unión `ReporteDeDinero`, así que los seis de hoy no se tocan. `DefinicionDeReporte` gana dos pasos opcionales, que los demás no
tienen (sin ellos, `ExportacionService` hace las mismas esperas de hoy):

| Paso | Cuándo | Aquí |
| --- | --- | --- |
| `preparar(lectura, academiaId, senal)` | Después de la transacción, antes del documento | Lee y reduce las imágenes, una fila a la vez, mirando la señal entre una y otra |
| `antesDeEntregar(vigente, lectura, ip)` | Con el archivo armado y la conexión viva | Escribe la auditoría en su propia transacción (P-3) |

Orden: acceso → turno → sesión otra vez → contar (422) → leer → cerrar la transacción → imágenes → documento → Excel → auditoría → envío.

Las imágenes usan `almacen.leer(academiaId, clave)` y `reducirJpeg` (014). Un fallo de lectura o de `sharp` es `null` con un `warn` que solo lleva la academia y el tipo del error, como
`leerFotoComoData`.

`documento.ts` suma el tipo de columna `imagen` y `imagenes`, una lista aparte; la celda guarda la posición en esa lista o el texto que la reemplaza («Sin foto», «No disponible»). El Excel usa
`addImage` con el `Buffer`, ajusta el alto de la fila y conserva la proporción. `exceljs` nombra los archivos `image1.jpeg`, sin claves ni ids.

### 4. La cola

`ColaDeExportacionConImagenes` (1, 4, 1, 2) y una segunda instancia de `ExportacionService` con ella, bajo su propio token, con los mismos generadores inyectables. Así no comparte turno ni orden
de arranque con los demás reportes: `ultimoArranque` hace que cada descarga espere a la anterior, y una lenta los frenaría a todos.

### 5. Web

`CATALOGO` suma la entrada con `soloExcel: true`. `visor.tsx` muestra el botón de PDF solo sin esa marca y, si la respuesta trae `archivos`, un botón por parte que descarga el mismo reporte con las
fechas de la parte. `useDescargarReporte` ya permite una descarga a la vez; además dice qué se está descargando y no suelta la que sigue en camino al volver a ver un reporte.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Fecha de la caja | La de aprobación (`verificado_en`) | Casi siempre es el mismo día, pero usar la de la caja cuadra con R1 y R2 por construcción, también justo a la medianoche |
| DT-1 | La de envío o la de operación | Un pago del 31 aprobado el 1 estaría en otro mes que su dinero |
| **DT-2.** `VER_REPORTES_FINANCIEROS` con `TODO` | Un permiso nuevo | La misma regla que R9 y R14; un permiso más cambia las pruebas que cuentan 29 filas |
| **DT-3.** Solo Excel | Excel y PDF, como los demás | D-43 lo pide en Excel; el PDF con 400 imágenes sería otra pieza que mantener |
| **DT-4.** Partes que calcula la API | Solo un 422 y que el administrador pruebe fechas | P10 dice «partido por fechas»; probar a mano es adivinar |
| DT-4 | Partes numeradas (`?parte=2`) | Si entra un pago entre una y otra, una fila puede repetirse o faltar |
| **DT-5.** Reducir al armar | Guardar miniaturas al subir | Más archivos con datos de menores que cuidar, para un reporte que se baja pocas veces |
| **DT-6.** Segunda instancia con cola propia | La misma cola | Dos descargas con imágenes dejarían sin reportes a todas las academias |
| **DT-7.** Sin imágenes en la respuesta | Enlaces a la foto y al voucher | Abriría otra vía a archivos de menores que ya tienen la suya |
| **DT-9.** Servicio propio | Un séptimo caso en `ReportesService` | Los seis comparten Excel y PDF; este no tiene PDF y sí imágenes, partes y auditoría |

## Migraciones

Ninguna.

## Riesgos

- **Memoria:** 200 filas pesan unos 20 MB en imágenes y `exceljs` guarda varias copias mientras arma. Se mide con vouchers de 2 000 píxeles (criterio 17); si pasa de unos 400 MB o de 60 s, se baja
  `TOPE_DE_INSCRIPCIONES_POR_ARCHIVO`, que es una constante del contrato.
- **Tiempo de espera del proxy:** la respuesta no manda nada hasta tener el archivo. El documentador lo anota en `guia-despliegue-proxy.md` si la medición pasa de 30 s.
- **Los pasos opcionales tocan `ExportacionService`,** con pruebas protegidas de orden y de cola (033). Sin `preparar` no puede haber un `await` de más; el revisor lo mira.
- **Cruce con la 043b:** solo si toca `reportes/`; la segunda en unirse actualiza su rama.
- **Respuestas de Bryan:** con P-1 B, el fragmento suma `p.registrado_por IS NULL` y desaparece `comprobantePor`. Con P-2 B, cambian la lectura, el esquema y la tabla del criterio 10. Con P-3 en no,
  desaparecen `antesDeEntregar` y el criterio 14.

## Medición (T8, criterio 17)

26/12/2026, en el contenedor de la nube (4 CPU). Una descarga de 200 inscripciones, cada una con un voucher de 1125 × 2000 píxeles y una foto de 600 × 800, generadas
con ruido para que no se compriman de más. Mientras se armaba, otra academia pedía sin parar la pantalla de este reporte y la de R1. La memoria es la del proceso entero
de la prueba (API y Vitest), con el aumento sobre lo que había antes de descargar.

| Caso | Voucher guardado | Tiempo | Memoria máxima | Archivo | Otra petición, la más lenta |
| --- | --- | --- | --- | --- | --- |
| Realista (como una captura o una foto nítida) | 233 KB | 8,2 s | 549 MB (+118) | 10 MB | 43 ms |
| Estrés (ruido fuerte) | 987 KB | 16,8 s | 727 MB (+295) | 48 MB | 57 ms |

Cumple (menos de 60 s y de 1 s de espera, y el aumento no llega a 400 MB): **el tope sigue en 200** y no hace falta tocar la guía del proxy (no llega a 30 s).

Para llegar ahí hubo dos cambios, solo en este reporte. La primera medición del estrés dio 55 s y +590 MB:

- Las imágenes se reducen sin `mozjpeg` (calidad 80): tardaba de 2,5 a 4 veces más por un peso parecido y era casi todo el tiempo.
- El zip del `.xlsx` no comprime: los JPEG no se achican y comprimirlos gastaba unos 3 s y cientos de MB.
