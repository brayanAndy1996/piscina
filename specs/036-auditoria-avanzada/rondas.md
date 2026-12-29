# 036 · Rondas adversariales

## 036a · Ronda 1 (28/12/2026, servidor, sobre 009ef902): sin críticas ni altas

- **F1 (media, corregida en esta entrega):** «Faltas cubiertas», de una asistencia autorizada en otro horario, siempre decía «No se puede mostrar»: la API guarda la lista de ids y el catálogo esperaba un número. Ahora dice cuántas
  son. La muestra protegida pasó a la forma real.
- **F2 (baja, deuda):** una ráfaga muy grande de un solo administrador (300 pedidos de 12 meses a la vez) hace esperar a las demás academias hasta 8 s, sin errores. Un tope de lecturas simultáneas por academia lo evitaría.
- **F3 (baja, solo de las herramientas de carga):** con los registros inventados de `backend/carga/registros-auditoria.ts`, el reporte de excepciones responde 500, porque el generador guarda ajustes de monto sin datos. La API nunca lo hace.

Resistió: unos 3 000 registros creados por la API real, con las 74 operaciones, sin ningún DNI, celular, correo, QR, código, id ni dato de salud; 1 500 registros deformes sin romper la lista; el filtro por alumno; `UPDATE`,
`DELETE`, `MERGE` y `ON CONFLICT` como app, dueño y superusuario; 1 000 registros en el mismo instante entre páginas; permisos y academias, también con el rol o la cuenta cambiando a mitad. Sin atacar: la pantalla y dos
procesos de la API.

## 036a · Revisión (28/12/2026, servidor): aprobada, sin bloqueantes ni importantes

Comparó las 74 operaciones con lo que guarda de verdad cada servicio. Corregidos: «(inactivo)» en el nombre de la caja, los horarios guardados antes de la 038b y un mapa repetido. Deuda, baja: **V1**, editar solo el precio de un
plan que después se eliminó sale como «Ya no existe» (el nombre está en su registro de eliminación).

## 036b · Ronda 1 (28/12/2026, servidor, sobre d8784159): sin críticas ni altas

- **B4 (baja, anterior a la 036b, corregida en esta entrega):** la semilla fallaba si antes se había cambiado el DNI de la alumna de ejemplo de la clase recuperable. Con su prueba.
- **B1 (baja, deuda):** si la descarga se corta justo mientras espera un bloqueo del usuario, queda anotada aunque no salió ningún dato.
- **B2 (baja, deuda):** escribiendo a mano en la dirección la cuenta de un alumno como «quién», el encabezado del Excel dice «Ya no existe», pero trae sus filas. La pantalla no lo ofrece.
- **B3 (baja, deuda, de todos los reportes):** un texto con la forma `_x0041_` se lee distinto en el Excel, por un escape propio del formato.

Resistió: como app, ninguna forma de leer los datos de salud en la base; unas 230 ediciones reales de los 21 campos, iguales a lo que había y a lo que quedó; 160 pedidos a la vez sin registros dobles y la medianoche de Lima;
la descarga con la sesión, el rol, la cuenta o la academia cambiando durante la espera; unas 7 500 filas del Excel comparadas con la lista y el detalle; la migración con ediciones anteriores, también deformes. Sin atacar: la
pantalla, dos procesos y el archivo abierto en Excel real.

## 036b · Revisión (28/12/2026, servidor): aprobada, sin bloqueantes ni importantes

Corregidos: el texto de la migración (lo que no se entrega es el lado con el campo desconocido) y una prueba que ata los 21 campos con los que guarda la 042.
