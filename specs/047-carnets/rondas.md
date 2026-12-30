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
