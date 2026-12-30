# 046 · Lote de ajustes del 29/12/2026: marca Mybra Tech, contacto, enlaces y datos de pago

- **Método:** lote de ajustes (D-38). Sin `spec.md`, `plan.md` ni `tasks.md`.
- **Fuente:** D-44, puntos 1, 3, 5, 8 y 11. El sistema no está lanzado: no hay datos que migrar.
- **Estado:** **aprobado por Bryan el 29/12/2026** (D-45). El logo llegó el 30/12/2026 y el cambio 5 está hecho: las pruebas protegidas, en `4987807`, y el código, en `92b9938`.

## Cambios

| # | Cambio (punto D-44) | Nivel | Criterio (resumen; detalle abajo) | Afecta |
| --- | --- | --- | --- | --- |
| 1 | Marca «Mybra Tech» (1) | B | Reemplaza a «AquaGestión» en lo visible y en la documentación; los nombres internos no cambian | 021, 033, 034, 036 |
| 2 | «Contáctanos:» (3) | A | En lugar de «Teléfono:» en las pantallas y en el ticket | 003, 005, 007 |
| 3 | Enlaces de la academia (5) | B | El Superadmin ve y comparte los enlaces de ingreso e inscripción | 001 |
| 4 | Datos de pago más grandes (8) | A | Etiquetas a 18 px, valores a 20 px, números a 24 px con «Copiar» | 005, 007b, 023 |
| 5 | Logo de Mybra Tech (11) | B | Por defecto en el cuadro del encabezado; con logo propio, «Mybra Tech» bajo el nombre y al pie | 021, 022 |

**Niveles:** ninguno es C. El cambio 3 solo arma en la web direcciones que ya son públicas, a partir del nombre corto que
el Superadmin ya ve: sin rutas ni permisos nuevos (D-29). El cambio 5 usa un archivo del propio sistema, sin subida ni
ruta nueva. Si al implementar alguno necesita una ruta, un permiso o una lectura nueva, sube a C.

## Criterios

### Cambio 1 · Marca (B)

1.1. Dicen «Mybra Tech»: el título de la pestaña, la marca de los encabezados, la página de inicio, el ingreso y el
     encabezado del Superadmin, el ingreso de una academia inexistente o suspendida, el título del seguimiento, las
     propiedades de los Excel y el nombre del actor de la auditoría que ve el Superadmin.
1.2. No cambian `@aquagestion/*`, las claves `aquagestion:*`, el valor `AQUAGESTION` de la auditoría, la base de datos,
     las carpetas ni el prefijo del QR.
     «mybratech» queda reservado como nombre corto, junto con «aquagestion».
1.3. CLAUDE.md, README.md y `docs/` usan «Mybra Tech» (el PDF de requerimientos y `requerimientos.md` no cambian, D-45).

### Cambio 2 · «Contáctanos:» (A)

2.1. `Telefono.tsx`, `PaginaCuentaBloqueada.tsx` y `PaginaTicket.tsx` dicen «Contáctanos:». Las etiquetas de los campos
     de formulario siguen diciendo «Teléfono».

### Cambio 3 · Enlaces (B)

3.1. Cada fila de la lista de academias tiene «Enlaces», y al crear una academia se abren solos: ingreso
     (`/a/{nombre corto}/ingresar`) e inscripción (`/a/{nombre corto}/inscripcion`), completos, con el dominio actual.
3.2. Cada uno tiene «Copiar» y «Enviar por WhatsApp», que abre WhatsApp con el mensaje escrito y sin número de destino.
3.3. El mensaje no contiene ningún DNI. Son dos mensajes: el de ingreso explica que el usuario y la primera contraseña del administrador son su DNI y que se le pedirá cambiarla; el de inscripción no dice nada de contraseñas. Antes de crear el administrador, el diálogo recuerda crearlo.

### Cambio 4 · Datos de pago (A)

4.1. En «Tu solicitud quedó registrada» y en el seguimiento: etiquetas a 18 px, valores a 20 px en negrita, y el número de
     Yape, la cuenta y el CCI a 24 px, cada uno con «Copiar» (copia solo el número y avisa si no se pudo).
4.2. La inscripción hecha en recepción se ve como hoy.

### Cambio 5 · Logo (B)

5.1. Sin logo de la academia, el cuadro del encabezado, del ingreso, del panel y del carnet en pantalla muestra el símbolo
     de Mybra Tech sobre blanco, en lugar de las olas.
5.2. Con logo de la academia se ve el suyo, y «Mybra Tech» aparece bajo el nombre de la academia y al pie de la página.
     El carnet no lleva Mybra Tech. El ticket no cambia.
5.3. Las pantallas del Superadmin, la página de inicio y el ícono de la pestaña llevan siempre Mybra Tech.
5.4. El PDF del carnet cambia en la 047, no aquí.

## Decisiones técnicas

- **DT-1:** `BotonCopiar` sale de `ConfirmacionInscripcion.tsx` a `frontend/src/componentes/`.
- **DT-2:** las pruebas protegidas de la 022 (`e2e/pruebas/logo.spec.ts`, líneas 149 y 156) exigen ninguna imagen donde
  no hay logo. Si el símbolo es un `img`, pasan a exigir ninguna imagen **del logo de una academia**, en un commit propio
  «Pruebas protegidas (046): …».
- **DT-3:** las pruebas que buscan «AquaGestión» (7 archivos protegidos en `backend/test/integracion/`, 14 sin proteger) se
  actualizan; las protegidas, en su propio commit.

## Tareas

- [x] Pruebas protegidas con la marca nueva (`test-writer`).
- [x] Cambio 1 en el servidor (orquestador).
- [x] Cambios 1 a 4 en la web (`frontend`).
- [x] Cambio 5 (`frontend`), con el logo que llegó el 30/12/2026 (`92b9938`).
- [x] Documentación con la marca nueva (`documentador`).
- [x] Revisión y suite completa (`revisor`, `tester`); se repite lo tocado al llegar el cambio 5.
