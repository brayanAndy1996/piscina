# 033 · Tareas

Cada tarea indica su rol y los criterios de aceptación que cubre. Las pruebas protegidas llevan al inicio
`// spec: 033-reportes-dinero (pruebas protegidas)`, y su commit es «Pruebas protegidas (033a): … (en rojo)» o
«Pruebas protegidas (033b): … (en rojo)».

## Entrega 033a: base común, exportación, R1, R2 y R3

- [x] T1 · test-writer · Pruebas protegidas de integración, desde `spec.md` y el contrato, sin mirar la implementación:
      quién ve cada reporte y el orden de las comprobaciones en `ingresos`, `ingresos-diarios`, `cierres-caja`, `opciones`
      y sus `/xlsx` y `/pdf` (AD, S, E, AL, sin sesión, cookie del Superadmin, academia suspendida, cambio obligatorio,
      `HEAD` y otros métodos, `no-store`); parámetros estrictos y `academiaId`; A y B sembradas; la prueba de la RLS con el
      `academiaId` cambiado; la secretaria con cajas de S, S2 y AD y `personaId` ajeno; sin datos sensibles en el JSON.
      (criterios 1 a 7, 9 y 40)
- [x] T2 · test-writer · Pruebas protegidas del cuadre y de los archivos: R1, R2 y R3 contra el resumen del día y el
      historial en el mismo instante (también céntimos y 5 000 ingresos de `0.01`); el Excel leído con `exceljs` igual al
      JSON; nada sensible ni ids en el Excel y en las propiedades; sin archivos en el directorio temporal ni llamadas al
      almacén; la cola (429, por academia, liberación) y la sesión que se vuelve a comprobar con el turno.
      (21, 23, 25, 34 a 38)
- [x] T3 · tester · Confirmar que T1 y T2 fallan por la razón esperada (las rutas no existen). (1 a 7, 9, 21, 23, 25, 34 a
      38, 40)
- [x] T4 · backend · Contratos en `packages/contratos/src/reportes.ts`: nombres, rango de días y de meses con sus mensajes
      y el tope de 12 meses, filtros estrictos de R1, R2, R3 y de las opciones, respuestas, `TOPE_DE_FILAS_DE_REPORTE`.
      Pruebas unitarias del esquema (bordes de 12 meses, fechas que no existen, repetidos, código normalizado). (4, 10, 15,
      22)
- [x] T5 · backend · Caja: `lecturas-por-rango.ts` (ingresos agregados y con detalle, egresos, cajas del rango con su
      cierre vigente), exportaciones en `index.ts` (también `condicionDeAlcance` y `textoParaPdf`), `/reportes` en
      `PREFIJOS_SIN_HEAD`. (2, 16, 20, 23, 25)
- [x] T6 · backend · Dominio de reportes: días, semanas (lunes a domingo, recortadas) y meses; sumas con `Decimal`;
      descuentos con `totalACobrar` y `montoDescontado`; egresos y neto con `null` cuando no aplican. Unitarias con los
      ejemplos del 17, del 19 y con `TZ=Asia/Tokyo`. (11, 13, 17 a 20)
- [x] T7 · backend · `ReportesController`, acceso común, servicios de R1, R2, R3 y opciones, en una `conAcademia`
      `REPEATABLE READ` sin bloqueos ni auditoría, con «ahora» dentro de la transacción y el conteo previo del tope.
      Hacer pasar T1 y la parte JSON de T2. (1 a 7, 9 a 26, 40)
- [x] T8 · backend · Base de exportación: `exceljs` en `backend/package.json`; `DocumentoDeReporte`; generadores de Excel y
      PDF con sus tokens; `ColaDeGeneracion` genérica con `ColaPdfCierre` igual que antes y la instancia de exportación;
      `ExportacionService` (turno, re-verificación, lectura, documento, generación, nombre del archivo); las funciones de
      documento de R1, R2 y R3. Unitarias de los generadores (formatos de celda, fechas en Lima, textos que empiezan con
      `=`, pie de página, PDF sin comprimir). Hacer pasar T2. Correr las pruebas protegidas de la 006b sobre la cola.
      (12, 13, 32 a 39)
- [x] T9 · backend · Pruebas de integración obligatorias contra PostgreSQL real: rango y fechas en los bordes, tope de 5 000
      y 5 001, rango vacío, filtros combinados, cajas de varios turnos, lectura que no espera a una caja bloqueada, PDF que no
      frena otra petición. (10 a 20, 22, 24, 26, 39)
- [x] T10 · frontend · `frontend/src/modulos/reportes/`: opción «Reportes» y ruta; selector, filtros y resultados de R1, R2 y
      R3; descargas con sus errores; aviso de la secretaria; 360 px. Pruebas de componentes con la red simulada.
      (41 a 44)
- [x] T11 · adversarial · Ataque a los criterios críticos de 033a: rol y alcance (también al cambiar de rol durante una
      descarga), `personaId`, parámetros, otra academia y RLS, cuadre con la caja en bordes de día y mes, contenido y
      metadatos de los archivos, fórmulas en textos, archivos en disco, cola y descargas abandonadas. Hasta 3 rondas;
      registro en `rondas.md`. (1 a 7, 9, 21, 23, 25, 34 a 38, 40)
- [x] T11 b · test-writer · Prueba protegida en rojo del criterio 7 e (ataque ronda 1 de 033a, F1 y F2): S con una caja
      de S2 cerrada por S y una caja propia; R1, R2 y R3 en JSON, Excel y PDF con `personaId` propio en minúsculas, en
      MAYÚSCULAS y mezclado, iguales a la lectura sin filtro salvo `filtros.personaId`; R1 de cada día con `personaId=S`
      igual a `totales.ingresos` del resumen del día de S. Commit «Pruebas protegidas (033a): … (en rojo)». (7 e, 21 a)
- [x] T11 c · backend · Corrección de F1 y F2: con `SU_CAJA` y `personaId` igual al `usuarioId` de la sesión (sin distinguir
      mayúsculas, o normalizado a minúsculas en el contrato), el filtro por persona no se aplica a las lecturas
      (`alcanceYPersona` en `lecturas-por-rango.ts` y `exigirPersonaPropia`); `filtros.personaId` se sigue devolviendo. Hacer
      pasar T11 b sin tocar las pruebas protegidas. (7 b, 7 c, 7 e)
- [x] T12 · revisor y tester, a la vez · El revisor compara con `spec.md` y las convenciones (una lectura por reporte,
      reutilización sin copias, montos con `Decimal`, nada en disco) y revisa con `git diff` que ningún commit de
      implementación tocó pruebas protegidas, tampoco las de la cola de la 006b. El tester corre la suite completa, el lint
      y los tipos. (todos los de 033a)
- [x] T13 · documentador · `docs/arquitectura.md` (sección de la 033 y la base de exportación), guía de uso de R1 a R3,
      notas en `specs/backlog.md` y tareas marcadas. (45)

## Entrega 033b: R8, R9 y R14

- [x] T14 · test-writer · Pruebas protegidas: quién ve `pagos-yape-transferencia`, `descuentos` y `pagos-entrenadores` y sus
      archivos (S en R9 y R14, 403); R8 de la secretaria (pendientes de todos, rechazados solo suyos); A y B con el mismo
      texto de código; RLS con el `academiaId` cambiado; sin datos sensibles (DNI, comprobante, IP) en el JSON y en el Excel.
      (1, 2, 5, 6, 8, 9, 34, 35)
- [x] T15 · tester · Confirmar que T14 falla por la razón esperada. (1, 2, 5, 6, 8, 9, 34, 35)
- [x] T16 · backend · Contratos, servicios y funciones de documento de R8, R9 y R14; exportaciones desde `pagos`,
      `descuentos` y `pagos-entrenadores`. Hacer pasar T14. (8, 27 a 31, 34)
- [x] T17 · backend · Pruebas de integración obligatorias: bordes de Lima en el envío, 201 pendientes contra la bandeja y el
      dashboard, R9 contra R1 y contra `GET /api/descuentos`, R14 contra `GET /api/pagos-entrenadores` y sin anulados, rango
      de meses. (10, 27 a 31)
- [x] T18 · frontend · Filtros y resultados de R8, R9 y R14 en la misma pantalla; S no ve R9 ni R14. (41 a 44)
- [x] T19 · adversarial · Ataque a los criterios críticos de 033b: rechazados de otra persona para la secretaria, R9 y R14
      para quien no es administrador, códigos con el mismo texto en dos academias, datos del comprobante en los archivos.
      Hasta 3 rondas; registro en `rondas.md`. (1, 2, 5, 6, 8, 9, 34, 35)
- [x] T20 · revisor y tester, a la vez · Revisión y suite completa, lint y tipos. (todos los de 033b)
- [x] T21 · documentador · Guía de uso de R8, R9 y R14, notas en `specs/backlog.md` y tareas marcadas. (45)

## Solo ruta crítica

- [x] 033a: pruebas escritas por test-writer y confirmadas en rojo
- [x] 033a: pruebas en verde tras la implementación
- [x] 033a: ataque adversarial sin fallas abiertas
- [x] 033b: pruebas escritas por test-writer y confirmadas en rojo
- [x] 033b: pruebas en verde tras la implementación
- [x] 033b: ataque adversarial sin fallas abiertas
