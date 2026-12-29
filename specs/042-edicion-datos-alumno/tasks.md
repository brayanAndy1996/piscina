# 042 · Tareas

Cada tarea indica su rol y los criterios que cubre. Empieza con la spec aprobada y las respuestas a P-1 y P-2. No espera a la 038, la 039, la 040 ni
la 041; conviene empezar con la 037a en `main` (ver «Impacto»).

## Pruebas primero

- [x] T1 · test-writer · Protegidas que cambian, según la tabla de `spec.md`, con su motivo en la cabecera. Commit propio (criterios 1 a 3)
- [x] T2 · test-writer · Nuevas en rojo: modelo, triggers, tabla del historial y sus permisos (criterios 1 a 3)
- [x] T3 · test-writer · Nuevas en rojo: permisos, lectura, a quién se edita, dos academias, cuerpo, todo o nada, sin cambios y dos personas a la vez
  (criterios 4 a 11, 30)
- [x] T4 · test-writer · Nuevas en rojo: DNI, sesiones, contraseña inicial, bloqueo, unicidad y carreras deterministas; restablecer, pagos y seguimiento
  (criterios 12 a 20)
- [x] T5 · test-writer · Nuevas en rojo: menores, confirmación del apoderado, bordes de Lima, auditoría, historial y que no se filtre (criterios 21 a 28)
- [x] T6 · tester · Confirma que las nuevas fallan por la razón esperada

## Implementación

- [x] T7 · backend · Contratos: `datos-alumno.ts` con los campos compartidos de `inscripcion.ts`, y OpenAPI (criterios 5, 8)
- [x] T8 · backend · Migración, `schema.prisma`, `PRIVILEGIOS_APP` y `rol-app.mjs` (criterios 1 a 3)
- [x] T9 · backend · Dominio puro (comparar, huella, reglas de hoy) con unitarias; `bloquearDnis` y sus cuatro usos (criterios 10, 11, 17, 21 a 24)
- [x] T10 · backend · Lectura y edición con su transacción, consentimientos, auditoría e historial (criterios 4 a 16, 21 a 28, 30)
- [x] T11 · backend · `restablecer` y `bloquearFilas` con un DNI que cambia (criterios 18, 19)
- [x] T12 · backend · Pruebas de los datos nuevos en listas, carnet, reportes y panel (criterio 29)
- [x] T13 · frontend · Página de edición, avisos y errores, con pruebas de componentes (criterios 31 a 33)
- [x] T14 · frontend · E2E en tamaño de celular y capturas (criterio 34)

## Cierre

- [x] T15 · adversarial · `rondas.md`, máximo 3. Atacar:
  - valores del historial en cualquier respuesta, error o registro;
  - DNI repetido o desalineado con la cuenta en carreras de tres: editar, inscribir y crear personal;
  - sesión o contraseña de V que sobrevive; restablecer durante el cambio; desbloqueo por la puerta de atrás;
  - borrar un dato por omisión; pisar la edición de otra persona;
  - menor sin apoderado, contacto o confirmación en el borde del día;
  - ids de B, de un `CLIENTE` y sesión de entrenador o alumno
- [ ] T16 · revisor y tester a la vez, con la suite completa, el lint y los tipos
- [ ] T17 · documentador · Criterio 35 y cierre, cuando `docs/`, `README.md` y `specs/backlog.md` estén libres

## Solo ruta crítica

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] `git diff`: ningún commit de implementación toca pruebas protegidas
- [ ] Pruebas en verde tras la implementación
- [x] Ataque adversarial sin fallas abiertas
