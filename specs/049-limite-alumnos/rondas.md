# 049 · Rondas adversariales

## 049, ronda 1 (31/12/2026): sin fallas críticas ni altas

No se abre otra ronda. Quedan como deuda (pasar a las notas de la 049 en `specs/backlog.md` al cerrar):

- **F1 (media):** los envíos en cola de una academia con límite esperan el bloqueo `limite-alumnos:` sin `lock_timeout`:
  el envío (`inscripciones/inscripciones.service.ts`, `enviarEnTransaccion`) no fija `esperaMaximaDeBloqueoMs`. Con un
  bloqueo provocado, pueden agotar las conexiones y dar 500 en otra academia.
- **F2 (media):** si se pierde la respuesta del envío que tomó el último lugar, al recargar el formulario se ven las
  inscripciones cerradas, aunque la solicitud existe. Cumple el criterio 22. Bryan decidió el 31/12/2026 dejarlo como está.
- **F3 (baja):** un `PUT` del límite o un envío en espera se confirma después de suspender la academia.
  `limite-alumnos.service.ts` no usa `exigirAcademiaActivaHastaConfirmar` (`academias/bloqueo-de-estado.ts`), que sí usan
  las imágenes de fondo (048b).
