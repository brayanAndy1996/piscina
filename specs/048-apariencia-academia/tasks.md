# 048 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. `spec.md` aprobada el 30/12/2026 (D-48): se implementa en paralelo con la 047
desde el 30/12; solo lo del carnet (criterios 16 y 17) espera a que la 047 esté en `main`, y la 048 se une después de ella.

## 048a · Colores (después de unir la 047)

- [x] T0 · especificador · Comparar los criterios 16 y 17 con la 047 ya unida y ajustarlos si hace falta

### Pruebas primero

- [x] T1 · test-writer · Actualizar las pruebas con listas exactas: tablas, privilegios del rol y catálogo de auditoría (una
      operación más), en un commit propio «Pruebas protegidas (048a): …» (criterios 7, 9, 20)
- [x] T2 · test-writer · Pruebas protegidas de los contratos: formato, contraste en los bordes y textos peligrosos (criterios 1
      a 3)
- [x] T3 · test-writer · Pruebas protegidas del Superadmin: consultar, guardar, permisos por rol, academia inexistente y
      suspendida, auditoría, cambios simultáneos, RLS, privilegios y `CHECK` (criterios 5 a 9)
- [x] T4 · test-writer · Pruebas protegidas de lo que recibe la web, con dos academias: ruta pública, las tres respuestas de la
      sesión y lo que no cambia (criterios 10 a 12)
- [x] T5 · tester · Confirmar que T2 a T4 fallan por la razón esperada

### Implementación

- [x] T6 · backend · Contratos: `apariencia.ts`, `academias.ts`, `sesion.ts` y exportaciones, con las unitarias de los tonos
      (criterios 1 a 4)
- [x] T7 · backend · Migración, `schema.prisma` y las dos listas de privilegios (criterio 9)
- [x] T8 · backend · Módulo `apariencia`, rutas del Superadmin, auditoría y catálogo (criterios 5 a 8, 20)
- [x] T9 · backend · `apariencia` en la ruta pública y en la sesión (criterios 10 a 12)
- [x] T10 · backend · Color en el PDF del carnet (criterio 17)
- [x] T11 · frontend · Tokens, `useAparienciaDeAcademia` y franja en el panel y las páginas públicas (criterios 13 a 15)
- [x] T12 · frontend · Encabezado del carnet en pantalla (criterio 16)
- [x] T13 · frontend · Botón y diálogo «Apariencia» con los colores (criterio 18)
- [x] T14 · frontend · E2E de los colores y `axe` con los colores del borde (criterios 19 y 40, parte de colores)

T11 a T13 pueden ir a la vez que T7 a T10 una vez terminada T6.

## 048b · Imágenes de fondo (después de unir la 048a)

### Pruebas primero

- [ ] T15 · test-writer · Actualizar las listas exactas: tablas, privilegios y catálogo (dos operaciones más), en un commit
      propio «Pruebas protegidas (048b): …» (criterios 21, 28)
- [ ] T16 · test-writer · Pruebas protegidas de la subida: tabla, permisos, orden, imágenes inválidas y bordes, recodificación
      (EXIF con GPS, orientación, animada, bytes pegados), almacén que falla, simultáneas, auditoría y quitar (criterios 21 a 29)
- [ ] T17 · test-writer · Pruebas protegidas de la entrega: academia y forma, recorridos, cabeceras, 304, suspensión, límite con
      y sin cookie de recepción, archivo ilegible y `apariencia.fondos` (criterios 30 a 34)
- [ ] T18 · tester · Confirmar que T16 y T17 fallan por la razón esperada

### Implementación

- [ ] T19 · backend · Contratos: formas, medidas y `fondos` (criterios 22, 34)
- [ ] T20 · backend · Migración, `schema.prisma` y las dos listas de privilegios (criterio 21)
- [ ] T21 · backend · Lector binario, `recodificarFondo` e `ImagenDeAcademia` con otro actor y JPEG, sin tocar las pruebas del
      logo ni del QR de Yape (criterios 23 a 27)
- [ ] T22 · backend · Subir, quitar, auditoría y catálogo (criterios 22, 26 a 29)
- [ ] T23 · backend · Dirección pública, límite `fondo`, registro técnico y `apariencia.fondos` (criterios 30 a 34)
- [ ] T24 · frontend · `FondoDeAcademia` y el panel opaco en las páginas públicas (criterios 35 a 38)
- [ ] T25 · frontend · Las dos imágenes en el diálogo «Apariencia» (criterio 39)
- [ ] T26 · frontend · E2E completa (criterio 40)

T24 y T25 pueden ir a la vez que T20 a T23 una vez terminada T19.

## Solo ruta crítica, en cada entrega

- [ ] Pruebas escritas por test-writer y confirmadas en rojo
- [ ] Pruebas en verde tras la implementación
- [ ] Ataque adversarial sin fallas críticas ni altas abiertas (como máximo 3 rondas, en `rondas.md`). Prioridades de la 048a:
      escribir en otra academia, un color que lleve otro texto a las páginas y colores de A en la sesión de B. De la 048b:
      subir sin sesión de plataforma, servir un archivo ajeno, metadatos que queden, y subidas y borrados simultáneos

## Cierre de cada entrega

- [ ] revisor y tester · A la vez: revisión contra `spec.md`, y suite completa, lint y tipos
- [ ] documentador · `docs/arquitectura.md` (tablas, rutas y tokens de color), guía de usuario si la hay, tareas marcadas y
      `specs/backlog.md`
