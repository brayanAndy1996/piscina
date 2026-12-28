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
