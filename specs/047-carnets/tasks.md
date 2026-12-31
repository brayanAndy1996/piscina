# 047 · Tareas

Cada tarea indica su rol, los criterios que cubre y los archivos que toca. T es `backend/test/integracion`; M es `backend/src/modulos`; W es `frontend/src/modulos`.

**Antes de empezar:** el lote 046 en `main` (la spec ya está aprobada, 30/12/2026). El dibujo sigue [`carnet-aprobado.webp`](carnet-aprobado.webp). El logo de Mybra Tech ya está en `main` (`frontend/src/assets/mybratech-simbolo.png`): el criterio 23 ya no espera nada.

## 047a · Carnet del entrenador y carnet impreso

- [x] T1 · test-writer · Protegidas existentes que cambian en la «a», según la tabla de `spec.md`, con la decisión en la cabecera. Commit propio (criterios 1, 2, 9, 14).
      `packages/contratos/src/permisos.test.ts`, `caja-turnos-protegido.test.ts`; `T/caja/permisos`, `T/caja/historial-permisos`, `T/caja-turnos/permisos-aislamiento-turnos`, `T/planes-clases/permisos`,
      `T/reportes-inscripciones-en-linea/acceso`, `T/panel-entrenador/inventario-de-escrituras`; `privilegios-app.test.ts`, `rol-app-ronda3.test.mjs`, `backend/test/utilidades/sembradores.ts`;
      `T/auditoria-consulta/catalogo-de-la-spec.ts` y `catalogo.test.ts`
- [x] T2 · test-writer · Nuevas en rojo: tabla, `CHECK`, privilegios y RLS, como app y como dueño (criterios 1, 6). `T/carnet-entrenador/tabla.test.ts` y sus utilidades
- [x] T3 · test-writer · Nuevas en rojo: acceso por rol, 404 iguales, dos academias, claves exactas y token fuera de sitio (criterios 2 a 8). `T/carnet-entrenador/`: `permisos`, `aislamiento`, `contenido`,
      `token-fuera-de-sitio`
- [x] T4 · test-writer · Nuevas en rojo: la foto (criterios 9 a 14). `T/carnet-entrenador/`: `foto-rutas`, `foto-orden`, `foto-imagen` (EXIF y GPS), `foto-carreras`, `foto-confirmacion-incierta`, `foto-quien-la-ve`
- [x] T5 · test-writer · Nuevas en rojo: PDF del entrenador y, para los dos, metadatos y token (criterios 15, 16). `T/carnet-entrenador/pdf.test.ts`
- [x] T6 · tester · Confirma que fallan por la razón esperada, y que las de `T/carnet/` siguen en verde
- [x] T7 · backend · `reemplazarFoto` común, en su propio commit y sin cambiar nada visible (criterio 12). `M/inscripciones/reemplazo-de-foto.ts`, `foto-del-alumno.ts`. Pasan sin tocarlas las de la 005b y la 008b
- [x] T8 · backend · Contratos, permiso, migración, esquema y privilegios (criterios 1, 2). `packages/contratos/src/permisos.ts`, `carnets.ts`, `index.ts`; `backend/prisma/`; `privilegios-app.ts`; `scripts/lib/rol-app.mjs`;
      `scripts/test/integracion/migraciones.test.mjs`
- [x] T9 · backend · Módulo `carnets`: lecturas (criterios 3 a 8). `M/carnets/`, módulo raíz, `M/caja/head-sin-ruta.ts`, `M/alumnos/foto-como-data.ts`
- [x] T10 · backend · Las dos rutas de foto y su auditoría (criterios 9 a 14). `M/carnets/foto-entrenador.service.ts`, `backend/src/comun/http/cuerpo-imagen.ts` y su unitaria, `M/consulta-auditoria/dominio/catalogo.ts`
- [x] T11 · backend · La tarjeta y la hoja según la imagen aprobada y las medidas de `plan.md`, para el alumno y el entrenador, con sus unitarias (criterios 15 a 24). `M/alumnos/carnet.service.ts` (sin
      `fechaDatos`), `M/alumnos/pdf/tarjeta.ts`, `carnet-pdf.ts`, `carnet-pdf.test.ts`; `simbolo-mybra-tech.ts`
      **[LOGO]**. Entrega dos PDF de ejemplo, con y sin logo, para que Bryan los imprima. Los datos son inventados y los PDF no se suben al repositorio
- [x] T12 · frontend · «Mi carnet» del entrenador, «Carnets de entrenadores» y el diálogo de la foto, con pruebas de componentes (criterios 25 a 27). `W/carnet/`, `W/foto/`, `W/panel-entrenador/MiQr.tsx`,
      `W/alumnos/PaginaAlumnos.tsx`, rutas de la aplicación
- [x] T13 · frontend · E2E y capturas (criterio 27). `e2e/pruebas/carnet-entrenador.spec.ts`, `e2e/capturas/pantallas.ts`
- [x] T14 · adversarial · `rondas.md`, máximo 3 rondas. Atacar:
  - el carnet, el PDF o la foto de otro entrenador o de B cambiando el id, un parámetro o una cabecera; la misma persona en A y en B;
  - el entrenador en las rutas de alumnos y en las del personal, también con su propio id; el alumno y el personal en las del entrenador;
  - el token en la lista, los errores, el registro técnico, la auditoría o como texto del PDF; el QR viejo después de regenerar;
  - la foto: políglotas, imágenes cortadas o enormes, EXIF con GPS, cuerpo sin permiso, dos primeras fotos a la vez, desactivar mientras sube, `COMMIT` incierto en la primera foto, el almacén que falla al guardar o al borrar;
  - la foto del entrenador en una respuesta donde no toca; que la refactorización no cambie nada de la foto del alumno
- [x] T15 · revisor y tester a la vez, con la suite completa, el lint y los tipos. El revisor mide la tarjeta y el QR en el PDF y lo compara con la imagen aprobada (criterios 17 a 21)
- [x] T16 · documentador · Criterio 28 y cierre. `docs/arquitectura.md`, guías (la de Windows todavía describe la tarjeta de 85,6 × 54 mm y «Datos al»), `specs/backlog.md` (con el orquestador)

## 047b · Descargar todos los carnets

- [x] T17 · test-writer · Protegidas que cambian: el catálogo de la auditoría. Commit propio (criterio 35). `T/auditoria-consulta/catalogo-de-la-spec.ts` y `catalogo.test.ts`
- [x] T18 · test-writer · Nuevas en rojo: quién entra, con la tabla del criterio 29, y los bordes del mes en dos zonas horarias (criterios 29 a 31). `T/descarga-carnets/`: `quien-entra`, `mes-de-lima`
- [x] T19 · test-writer · Nuevas en rojo: permisos, dos academias y cada carnet el de su persona (criterios 32 a 34). `T/descarga-carnets/`: `permisos`, `aislamiento`, `contenido`
- [x] T20 · test-writer · Nuevas en rojo: auditoría antes de entregar, partes, cola, sesión que cambia en la espera y abandono (criterios 35 a 37). `T/descarga-carnets/`: `auditoria`, `partes`, `cola`, `sesion-y-abandono`
- [x] T21 · tester · Confirma el rojo
- [x] T22 · backend · Lectura común del carnet para uno o varios, quién entra, resumen y dominio puro con unitarias (criterios 29 a 34, 36, 39). `M/alumnos/carnet.service.ts`, `M/carnets/lectura-del-lote.ts`,
      `M/carnets/dominio/`, `packages/contratos/src/carnets.ts`
- [x] T23 · backend · Cola, descarga, PDF del lote y auditoría (criterios 32 a 40). `M/carnets/descarga-de-carnets.*`, `cola-de-carnets.ts`, `pdf/carnets-lote-pdf.ts`; `M/reportes/index.ts`; `M/consulta-auditoria/dominio/catalogo.ts`
- [x] T24 · frontend · «Descargar carnets», con pruebas de componentes, y el E2E (criterios 41, 43). `W/carnet/DialogoDescargarCarnets.tsx`, `W/alumnos/PaginaAlumnos.tsx`, `e2e/pruebas/descargar-carnets.spec.ts`
- [x] T25 · backend · Medición con 180 fotos de 800 píxeles, anotada en la spec (criterio 42)
- [x] T26 · adversarial · Máximo 3 rondas. Atacar:
  - el QR, la foto o el DNI de una persona en la tarjeta de otra; datos de B; una clave de foto que apunta a otra carpeta;
  - quien no debería salir (reserva, permiso sin pago, mes liberado, solo el mes siguiente) y quien falta; medianoche del último día del mes, también con la descarga esperando su turno;
  - un archivo sin auditoría o una auditoría sin archivo: fallo al auditar, corte del cliente en cada paso, sesión cerrada o academia suspendida durante la espera;
  - agotar la cola o la memoria: muchas personas y academias a la vez, un almacén que no responde, un cliente que no recibe;
  - los tokens como texto en el archivo, en el registro técnico o en el nombre
- [x] T27 · revisor y tester a la vez, con la suite completa, el lint y los tipos. El revisor comprueba que cada dorso cae detrás de su frente (criterio 39)
- [x] T28 · documentador · Criterio 43 y cierre

## Solo ruta crítica (en cada entrega)

- [x] Pruebas escritas por test-writer y confirmadas en rojo
- [x] `git diff`: ningún commit de implementación toca pruebas protegidas
- [x] Pruebas en verde tras la implementación (suite completa antes de traer `main`: 1 falla intermitente de la 034, ajena a la 047b; ver `specs/backlog.md`)
- [x] Ataque adversarial sin fallas abiertas (sin críticas ni altas abiertas; las medias y bajas quedan como deuda en `specs/backlog.md`, D-31)
