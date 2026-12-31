# 048 · Rondas adversariales

## 048a, ronda 1 (30/12/2026): sin fallas críticas ni altas

No se abre otra ronda. Quedan como deuda (pasar a las notas de la 048 en `specs/backlog.md` al cerrar):

- **F1 (baja):** una suspensión confirmada mientras se guardan colores no detiene el `PUT` (200 y auditoría). Es el
  riesgo que ya aceptó la 002 (AR3-3). En la 048b hay que decidirlo antes de probar «se suspende mientras se sube».
- **F2 (baja):** si se cierra «Apariencia» con el guardado en curso, al reabrir puede mostrar colores viejos y pisar los
  de otro Superadmin (`plataforma/hooks.ts`, `DialogoApariencia.tsx`).

## 048b, ronda 1 (31/12/2026): sin fallas críticas ni altas

No se abre otra ronda. Quedan como deuda (pasar a las notas de la 048 en `specs/backlog.md` al cerrar):

- **R1-1 (media):** si la sesión de plataforma se cierra mientras se recibe o guarda la imagen, el `PUT` responde 200 y
  cambia y audita. Causa: `apariencia/fondos.service.ts`, `actorSuperadmin`, no relee `version_token` (ni antes de recibir
  la imagen ni al escribir). El `PUT` de colores de la 048a se comporta igual.
- **R1-2 (baja):** un `GET` público entre leer la fila y leer el archivo, durante un cambio, puede dar 404 pasajero. Es la
  misma deuda R1-2 de la 022.
