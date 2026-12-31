# 047 · Rondas adversariales

## 047a · Ronda 1 (30/12/2026)

**Sin fallas críticas ni altas** en los criterios 1 a 16: no se abre otra ronda. Quedan como deuda (D-31):

| Severidad | Falla | Arreglo propuesto |
| --- | --- | --- |
| Media | Un logo **dañado en el almacén** (PNG con la cabecera sana y los datos alterados) termina el proceso de la API al dibujar el PDF. La subida siempre recodifica, así que hace falta que el archivo se corrompa en disco. Ya pasaba antes de la 047 (criterios 15 y 22) | Decodificar el logo con `sharp` en `logo-para-carnet.ts` y, si falla, dibujar sin logo |
| Baja | Mientras se reemplaza una foto, una lectura puede salir con «Foto pendiente» (se lee la clave y el archivo se borra antes de abrirlo) | Si la lectura falla, releer la clave una vez |
| Baja | Con un `COMMIT` incierto y otra subida en medio puede quedar un archivo huérfano (criterio 13). La lógica es la de la foto del alumno | Si la clave releída no es la nueva ni la anterior, borrar también la anterior |
| Baja | Un `{id}` mal codificado (`%`) responde 400 y no el 404 del criterio 5, igual que en las rutas de alumnos. No revela nada | Aceptarlo en la spec |

Atacado sin éxito: ids, rutas y métodos; permisos de cada rol; dos academias con la misma persona; el token en registro, PDF, respuestas y auditoría; imágenes hostiles; fotos a la vez y desactivación durante la
subida; fallas del almacén; RLS, `CHECK` y privilegios; datos extremos en el PDF, y la foto del alumno tras la refactorización.

## 047b, ronda 1 (31/12/2026)

Sin fallas críticas ni altas. No hay segunda ronda (D-31).

Corregidas al cerrar, por baratas:

- **B-1 (media):** un PNG de logo con un trozo de longitud imposible pasaba la comprobación y dejaba la API en un bucle sin fin (solo escribiendo a mano en el almacén). Ahora se revisan los trozos del PNG.
- **B-5 (baja):** un `AbortError` propio del almacén daba 500 en vez de «Foto pendiente».

Quedan como deuda:

- **B-2 (media):** un almacén lento, por debajo de los 15 s por foto, retiene el único turno de la descarga sin un plazo total.
- **B-3 (baja):** si el cliente corta justo mientras se escribe la auditoría, queda la auditoría sin archivo (nunca al revés).
- **B-4 (baja):** quien recibe a goteo retiene archivos en memoria, sin tope de envíos por persona (heredado de la 044).
- **B-6 (baja):** `GET /api/carnets/resumen` ignora un parámetro que no espera en vez de responder 400.
