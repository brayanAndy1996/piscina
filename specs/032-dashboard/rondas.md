# Rondas adversariales: 032 · Dashboard del administrador

Registro de los ataques a la ruta crítica de esta historia (D-31): permisos y aislamiento entre academias, criterios 1
a 6 de `spec.md`. Lo leen el especificador y el adversarial; el resto de los subagentes trabaja con `spec.md`. Como
máximo 3 rondas. Las fallas críticas o altas se convierten en criterios de `spec.md`; las medias o bajas quedan como
deuda en las notas de la historia en `specs/backlog.md`.

## Ronda 1 (20/12/2026): sin fallas

Atacó el backend del dashboard (`git diff 7111a53..dfc045e -- backend packages`) y cómo se conecta con caja, pagos,
mensualidades, clases y autenticación. **Sin fallas críticas, altas, medias ni bajas reproducibles**; no abre otra ronda.

- **Rol, sesión y alcance (1 y 2):** token con la versión vieja, administrador desactivado o pasado a secretaria en la
  base, tokens cruzados entre academias, vencidos o de plataforma: 401 o 403, siempre antes del 400; `no-store` también en
  los errores.
- **Métodos y rutas:** unas 27 variantes de ruta y consulta (barras, codificación, mayúsculas, `__proto__`, claves
  largas): `HEAD` y `OPTIONS` 404, todo parámetro real 400, sin `ETag` ni 304.
- **Aislamiento y RLS (3 a 5):** cada consulta y cada `JOIN` filtran `academia_id`; todo corre en `conAcademia` con
  `REPEATABLE READ`, sin `$queryRawUnsafe` ni el cliente del dueño.
- **Cifras (8 a 14):** en 9 instantes (bordes de día, de mes y de «por vencer») cuadran con el resumen del día, el listado
  de mensualidades, la bandeja de pagos y los cupos de cada clase. Las pruebas de cifras pasan con `TZ` en UTC+14 y UTC−11.
- **Rendimiento:** unas 9 consultas por lectura, sin N+1; con 2.000 alumnos y 20.340 movimientos, cada lectura tarda
  milisegundos.
- **Observación sin falla:** `DashboardService.leer` toma «ahora» un instante antes de abrir la transacción; a medianoche
  exacta, en teoría, un Yape aprobado en esos milisegundos no saldría en ninguna cifra. No se reprodujo; el listado de
  mensualidades usa el mismo patrón. Queda como observación (se cierra calculando «ahora» dentro de `conAcademia`).
