# Rondas adversariales: 042 · Edición de los datos del alumno

Registro según D-31. Como máximo 3 rondas. Las fallas críticas o altas se convierten en criterios de `spec.md`; las medias o bajas
no abren otra ronda.

## Ronda 1 (23/12/2026): sin críticas ni altas

Se atacaron los accesos (roles, ids de otra academia, de un `CLIENTE` y mal formados), las carreras por un DNI (20 rondas de seis
operaciones a la vez), la cuenta y las sesiones (editar, restablecer, ingresar y cambiar la clave a la vez), los consentimientos
mientras el alumno pasa a menor, las entradas raras, los bordes de Lima, el rol de la aplicación contra los triggers y el historial, y
la web.

- **F1 (media, corregida):** si se perdía la respuesta al cambiar el DNI y se repetía «Guardar cambios», desaparecían los avisos del
  usuario nuevo, de la contraseña inicial y del carnet. Ahora salen de comparar lo guardado con lo que se leyó al abrir.
- **F2 (baja, corregida):** «Cerrar sesión» con cambios sin guardar no pedía confirmar.
- **F3 (baja, corregida):** con la página abierta desde antes de medianoche, la web no mostraba la casilla del apoderado que la API
  pedía.

Además, una prueba protegida (`privacidad.test.ts`) fallaba siempre por un defecto propio: no capturaba el registro técnico. Se
corrigió en su propio commit; la regla que comprueba no cambia.

No se abre la ronda 2 y no queda deuda del ataque.
