# 047 · Plan técnico

Dos entregas: la 047a empieza con el lote 046 en `main`; la 047b, con la 047a en `main`. No depende de la 049; la segunda de las dos que entre ajusta las listas exactas (catálogo de auditoría, privilegios) y la
fecha de su migración.

## Módulos afectados

### 047a

- `packages/contratos/src/`: `permisos.ts` (fila `MI_CARNET_DE_ENTRENADOR`), `carnets.ts` (nuevo), `index.ts`.
- `backend/prisma/schema.prisma` (`FotoEntrenador`) y `backend/prisma/migrations/<marca>_fotos_entrenadores/`.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`: las mismas líneas en las dos listas.
- `backend/src/modulos/carnets/` (nuevo): `carnets.module.ts`, `mi-carnet-entrenador.controller.ts`, `carnets-de-entrenadores.controller.ts`, `carnet-entrenador.service.ts`, `foto-entrenador.service.ts`, `errores.ts`,
  `index.ts`; se registra en el módulo raíz.
- `backend/src/modulos/alumnos/pdf/`: `tarjeta.ts` (nuevo: frente y dorso en una posición), `carnet-pdf.ts` (la hoja individual), `simbolo-mybra-tech.ts` (nuevo, **[LOGO]**), `responder-pdf.ts` (sin cambios).
- `backend/src/modulos/inscripciones/`: `reemplazo-de-foto.ts` (nuevo, la parte común) y `foto-del-alumno.ts` (se apoya en ella).
- `backend/src/comun/http/cuerpo-imagen.ts`: las dos rutas de foto nuevas y su permiso. `backend/src/modulos/caja/head-sin-ruta.ts`: dos prefijos.
- `backend/src/modulos/consulta-auditoria/dominio/catalogo.ts`: `ENTRENADOR_FOTO_ACTUALIZADA`.
- `frontend/src/modulos/carnet/` (piezas comunes de la tarjeta, `VistaCarnetEntrenador.tsx`, `PaginaMiCarnetEntrenador.tsx`, `PaginaCarnetsDeEntrenadores.tsx`, `api.ts`, `hooks.ts`), `foto/` (`DialogoFoto.tsx`,
  `api.ts`), `panel-entrenador/MiQr.tsx`, `alumnos/PaginaAlumnos.tsx` y las rutas de la aplicación.

### 047b

- `packages/contratos/src/carnets.ts`: resumen, `parte` y el tope.
- `backend/src/modulos/carnets/`: `descarga-de-carnets.controller.ts`, `descarga-de-carnets.service.ts`, `lectura-del-lote.ts`, `cola-de-carnets.ts`, `dominio/partes.ts`, `dominio/hojas.ts`, `pdf/carnets-lote-pdf.ts`.
- `backend/src/modulos/reportes/index.ts`: reexporta `conPlazo`, `LecturaSinRespuesta` y `PLAZO_DE_LECTURA_MS`.
- `backend/src/modulos/consulta-auditoria/dominio/catalogo.ts`: `CARNETS_DESCARGADOS`.
- `frontend/src/modulos/carnet/DialogoDescargarCarnets.tsx`, `alumnos/PaginaAlumnos.tsx`.

## Diseño

### Permisos

- Rutas propias del entrenador: `@Permiso('MI_CARNET_DE_ENTRENADOR')`. Solo `ENTRENADOR` tiene celda, así que el guard basta: ni el personal ni el alumno pasan, y el lector binario tampoco lee su cuerpo.
- Rutas del personal: `@Permiso('VER_CARNET')` más `exigirAlcanceDelCarnet(sesion, 'TODO')` antes de mirar el id. La foto, `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')`, como `PUT /api/alumnos/{id}/foto`.
- `GET /api/carnets/entrenadores` va declarada antes que `:id`.

### Migración (047a)

`fotos_entrenadores` con los nombres `fotos_entrenadores_pkey`, `…_academia_id_fkey`, `…_entrenador_fkey`, `…_actualizado_por_fkey` y `CHECK fotos_entrenadores_clave`:

```sql
clave = 'academias/' || academia_id || '/entrenadores/' || entrenador_id || '/foto-' || version || '.jpg'
```

Sin fila es «sin foto», así que todas las columnas son `NOT NULL`. Política única de la forma de `qr_entrenadores_academia` (`USING` y `WITH CHECK`). `GRANT SELECT, INSERT` y `UPDATE` de cuatro columnas. La clave cumple
`PATRON_SEGMENTO` del almacén.

### Leer el carnet del entrenador

1. Transacción corta de solo lectura: `usuarios` (`rol = 'ENTRENADOR'`, `estado = 'ACTIVO'`) con `LEFT JOIN` a `qr_entrenadores` y `fotos_entrenadores`, y el nombre de la academia; para el PDF, también `logos_academia`.
   Cada tabla con `academia_id = tx.academiaId`. Un id que no es UUID no se consulta.
2. Con la transacción cerrada: la foto (`leerFotoComoData`, con un parámetro para el texto del aviso, que hoy dice «del alumno») y, en el PDF, el logo (`leerLogoParaCarnet`).
3. `carnetDeEntrenadorSchema.parse`: si sobrara un campo, falla en lugar de filtrarlo.

La lista lee las filas una vez y, ya sin transacción, cada foto de una en una, reducida a 160 píxeles (`reducirJpeg`, `rapido`). Ordena con `Intl.Collator('es')`, como la 025.

### Guardar la foto

`reemplazarFotoDelAlumno` ya hace lo difícil (recodificar, guardar primero, confirmar, borrar después y la confirmación incierta), pero escribe y relee `alumnos.foto_clave` a mano. Se extrae `reemplazarFoto(deps, pedido)`, que
recibe la clave nueva, `confirmar(tx)`, `escribir(tx, ahora)` y `leerClaveGuardada(tx)`. La función de los alumnos queda como una envoltura con la misma firma y los mismos mensajes: **las pruebas protegidas de la 005b y
la 008b tienen que pasar sin tocarlas**.

Para el entrenador:

- `confirmar`: `bloquearActorVigente` con `objetivoId` = el entrenador, también cuando es él mismo (así toma `FOR UPDATE` y no `FOR SHARE`). La fila de `usuarios` es el bloqueo: la de la foto puede no existir todavía.
  Si el objetivo no es un `ENTRENADOR` `ACTIVO`, 404. Luego lee la clave anterior y «ahora».
- `escribir`: `INSERT … ON CONFLICT (academia_id, entrenador_id) DO UPDATE`.
- `leerClaveGuardada` (confirmación incierta): **primero** `usuarios … FOR SHARE` del entrenador y después la fila. Un `FOR SHARE` sobre `fotos_entrenadores` no esperaría a una primera foto sin confirmar, porque esa
  fila todavía no se ve, y se borraría un archivo que sí quedó.
- La auditoría va en la misma transacción, con `accion` como texto literal: `codigo.test.ts` (036) lee el código y falla si no lo puede resolver.

### La tarjeta (PDF)

- `tarjeta.ts` expone `dibujarFrente(doc, x, y, tarjeta, recursos)` y `dibujarDorso(doc, x, y, academia, recursos)`. `tarjeta` es una unión: `{ tipo: 'ALUMNO', carnet, contenidoQr }` o `{ tipo: 'ENTRENADOR', carnet,
  contenidoQr }`. `recursos` lleva el logo ya abierto (`doc.openImage`, una sola vez por documento), el símbolo y los colores.
- `DatosPdfCarnet` conserva `carnet`, `contenidoQr`, `generadoEn` y `logo` (las pruebas de integración `carnet-pdf.test.ts` y `carnet-pdf-logo.test.ts` leen `contenidoQr` y `logo`), pierde `fechaDatos` (DT-9) y suma
  `colores`, opcional, con el valor de hoy por omisión. El del entrenador usa su propio token, `GENERADOR_PDF_CARNET_ENTRENADOR`, para no cambiar la forma que esperan esas pruebas.
- Medidas, en milímetros, tomadas de [`carnet-aprobado.webp`](carnet-aprobado.webp) (9,4 píxeles por milímetro en la parte ampliada). Son aproximadas y van juntas en un solo lugar:

  | Pieza | Medida |
  | --- | --- |
  | Tarjeta y línea de corte | 54 × 86, esquinas de radio 3; corte de 58 × 90, a 2 de la tarjeta |
  | Hoja | instrucción centrada a 20 del borde; líneas de corte desde 28; 6 entre ellas; 44 a cada lado (sin dorso, 76) |
  | Encabezado | 12 de alto; cuadro blanco del logo de 7,5 |
  | Foto o silueta | 15 × 18, a 3 del borde; nombre 9 pt, DNI y nivel 7 pt a su derecha |
  | Plan, horario y vigencia | tres líneas de 3,3 a 6 o 6,5 pt; separador punteado debajo |
  | QR | imagen de 25,2 en un cuadro blanco con borde de 29; al pie, dos líneas de 5,5 pt |
  | Dorso | cuadro blanco de 26 con el logo dentro, su centro 3,4 por encima del de la tarjeta; nombre en 8,5 pt a 5 del cuadro |

  El QR tiene 41 módulos con su margen (versión 4, nivel M): 0,61 mm por módulo.
- Colores de la pantalla (`estilos.css`), como constantes del dibujo: encabezado y dorso `#0b7a7e`; textos `#0f2a43` y `#4a5d73`; pastillas de estado con los de `Insignia`; hueco de la foto `#e7ecf2` con la silueta en un gris más
  oscuro; fondo de la tarjeta, casi blanco.
- La silueta es vectorial (un círculo y medio óvalo recortados al recuadro), con «Foto pendiente» encima, en la parte baja.
- **Letra (DT-13).** Comprobado en `node_modules/pdfkit/js/pdfkit.js`: con una fuente incrustada (`EmbeddedFont`, `Identity-H`) el texto se escribe como números de glifo. `extraerTextoPdf` y `apareceEnPdf` leen bytes WinAnsi, así que no
  verían ni el DNI ni un token escrito por error. Usar la letra de la pantalla pediría enseñar a esas utilidades protegidas (006 y 008) a leer `ToUnicode`, y sumar la fuente al servidor: hoy solo está en la web, en WOFF2 variable.
- La foto llena el recuadro con `cover` y recorte, como `object-cover` en la pantalla. Hoy usa `fit`.
- El nombre va tal como está escrito, sin pasarlo a mayúsculas, y el DNI en un solo tramo de texto: `se-ve-en-todas-partes.test.ts` los busca en el PDF.
- El dibujo es puro: recibe bytes y textos. Se prueba leyendo las operaciones del PDF (`extraerTextoPdf`, `contarPaginasPdf` y los rectángulos), sin comparar imágenes.
- **Símbolo de Mybra Tech [LOGO]:** un PNG de 256 píxeles en base64 dentro de `simbolo-mybra-tech.ts`, generado con `sharp` desde el archivo que suba la 046. `nest build` no copia archivos que no son código.

### Descarga de todos (047b)

`ExportacionService` está atado a tablas de Excel y PDF; se sigue su orden sin reutilizar la clase. Sí se reutilizan `ColaDeGeneracion`, `atenderDescarga`, `conPlazo` y `volverAVerificar`.

1. Alcance y `parte` (403 antes que 400), sin leer la base.
2. Turno en `ColaDeCarnets` (`{ simultaneos: 1, enEspera: 4, porPersona: 1, porAcademia: 2 }`), sin transacción abierta.
3. `volverAVerificar(solicitud, 'VER_CARNET')` y otra vez el alcance.
4. «Ahora», hoy y M. Una transacción `REPEATABLE READ`, sin bloqueos: los ids de todos en el orden fijo, los de la parte y, solo de esos, los datos. Los alumnos: `EXISTS (matriculas VIGENTE con anio y mes de M)`, sin
   mirar `alumnos.estado` (spec, «Definiciones»). Las matrículas de la parte se leen en **una** consulta y se eligen con `elegirMatriculaDelCarnet`, para que cada tarjeta sea igual a la individual.
5. Cerrada la transacción, el logo y las fotos, de una en una, con plazo y con la señal del cliente, reducidas a 300 píxeles.
6. El generador (`GENERADOR_PDF_CARNETS`, reemplazable en pruebas). Entre tarjeta y tarjeta cede el turno al bucle de eventos (el QR ya se genera con `await`) y mira la señal.
7. La auditoría, en su propia transacción que empieza por `bloquearActorVigente`. Solo después se envía el archivo.

Para no tener dos lecturas del carnet que se puedan separar, `carnet.service.ts` saca su consulta y su armado a una función que recibe uno o varios ids, y la usan los dos caminos. La prueba del criterio 34 compara el lote con
el PDF individual, persona por persona.

El resumen usa la misma función de «quién entra» y no lee archivos: `sinFoto` cuenta a quien no tiene clave guardada y `conDorso` mira la fila del logo.

**Hojas:** 3 × 3 rectángulos de corte de 58 × 90 mm, pegados, ocupan 174 × 270 mm; quedan 18 mm a los lados y 13,5 mm arriba y abajo, donde va el texto. Entre dos tarjetas vecinas hay 4 mm blancos con la línea en medio. El dorso de la columna `c` va en la columna `2 − c` de la misma fila. `dominio/hojas.ts`
es puro y devuelve qué tarjeta va en qué posición; se prueba con 1, 9, 10 y 180.

### Web

- `VistaCarnet` se separa en piezas (`EncabezadoDelCarnet`, `FotoDelCarnet`, `SeccionDelQr`) que usan el del alumno y el del entrenador. El DOM del alumno no cambia: lo fijan `Carnet.test.tsx`, `LogoEnCarnet.test.tsx` y las E2E.
- El DNI, el token y el contenido del QR nunca van en una dirección ni en `localStorage`. Las claves de las consultas llevan la identidad de la sesión, como hoy.
- `/panel/mi-carnet-de-entrenador` y `/panel/carnets-de-entrenadores` no suman opciones al menú: el del entrenador se queda en cuatro (035b, criterio 29).
- El resumen se pide al abrir el diálogo y otra vez después de cada parte.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. Tabla `fotos_entrenadores` | Columna `foto_clave` en `usuarios` | `usuarios` se lee en cada petición y tiene un `UPDATE` por columnas muy medido; el `CHECK` ata la clave a su dueño. Como el QR (DT-1 de la 035) |
| DT-2. Fila `MI_CARNET_DE_ENTRENADOR`, solo del entrenador | Celda `ENTRENADOR` en `VER_CARNET` | Abriría el guard de las rutas del carnet y del panel del alumno (`/api/mi-panel…` usa ese permiso), le mostraría en la web el inicio del alumno (`PaginaPanel` mira `VER_CARNET`) y rompería `carnet-permisos` |
| | Reutilizar `VER_REPORTES_ASISTENCIA`, como «Mi QR» | Sirve para leer, pero una escritura con ese permiso también dejaría pasar al alumno y leería su cuerpo |
| | Una fila con las tres celdas | El entrenador pasaría el guard de la foto que pone el personal, y el personal, el de las rutas propias |
| DT-3. Prefijos `/mi-carnet-entrenador` y `/carnets` | `/mi-horario/carnet` y `/alumnos/carnets` | Un entrenador no es un alumno, y no se toca el inventario de la 041 |
| DT-4. Módulo `carnets` y una sola tarjeta | Todo en `alumnos` | Junta alumnos, entrenadores y descargas; metido en `alumnos`, que importan muchos módulos, haría que todos dependan de `reportes` y de la asistencia de entrenadores |
| DT-5. Miniaturas de 160 y fotos de 300 píxeles | La foto guardada en todas partes | 20 entrenadores serían 3 MB de JSON; 300 píxeles son más de 300 puntos por pulgada a 18 mm |
| DT-6. Solo entrenadores activos | Todos | Un carnet impreso de quien ya no trabaja no sirve y expone su DNI |
| DT-7. 180 por archivo, en partes | Un tope con error; un `.zip`; generarlo en segundo plano | 180 son 20 hojas justas; un tope sin partes dejaría a una academia grande sin carnets; lo demás guarda en disco un archivo muy sensible |
| DT-8. 54 × 86 mm | 54 × 85,6 mm (tabla de D-44) | Es la medida escrita en la imagen aprobada |
| DT-9. Sin «Datos al …» | Dejarlo en la hoja, fuera de la tarjeta | La hoja aprobada no lo lleva |
| DT-10. Logo en cuadro blanco, también en el dorso | Directo sobre el color | Un logo aqua o blanco con transparencia no se vería |
| DT-11. `GET` para la descarga | `POST` | Como la 044; no lleva datos personales en la dirección y la cookie `SameSite` ya la protege |
| DT-12. Símbolo como PNG dentro del código **[LOGO]** | Archivo aparte copiado al compilar | Funciona igual en Windows y en la nube, sin configurar la compilación |
| DT-13. Helvetica en el PDF | Incrustar Plus Jakarta Sans, la letra de la imagen | Dejaría ciegas las pruebas protegidas del token y haría fallar la de la 042 |
| | Incrustarla solo en los títulos y Helvetica en los datos | Dos letras mezcladas en una tarjeta de 5 cm se ven peor que una |
| DT-14. Líneas de corte compartidas en el lote | 6 mm entre ellas, como en la hoja individual | Ocuparían 186 × 282 mm: quedarían 7,5 mm arriba y abajo, sin sitio para el texto y con riesgo de que la impresora corte |

## Migraciones

- **047a:** `<marca>_fotos_entrenadores`, posterior a la última de `main` al implementar. No recrea la base. Hace falta `npm run db:preparar` (cambia `rol-app.mjs`) y `prisma generate`.
- **047b:** ninguna.

## Riesgos

- **El PDF no se parece lo bastante a la imagen** (letra, proporciones). Las medidas van juntas en un solo lugar y Bryan ve los PDF de ejemplo de T11 antes de unir.
- **La refactorización de la foto rompe la confirmación incierta.** Se hace primero y en su propio commit, con las pruebas de la 005b y la 008b en verde antes de seguir.
- **El lote y el individual se separan con el tiempo.** Una sola lectura, una sola tarjeta y la prueba del criterio 34.
- **Memoria:** 180 fotos de unos 25 KB, 180 QR y el PDF, de uno en uno: unos 15 MB en el peor momento.
- **Cruce con la 046, la 048 y la 049** en `PaginaAlumnos.tsx`, `VistaCarnet.tsx` y el catálogo de auditoría. Por eso la 046 va antes.
