# Rondas adversariales: 045 · Clases extra y varias por día

Registro según D-31. Como máximo 3 rondas por entrega.

## 045a · Ronda 1 (27/12/2026, servidor, sobre cca0983f): una alta

- **F1 (alta, se corrige; criterio 16):** el plan se completa y el sistema quita la extra del viernes a las 19:00; la secretaria agenda una clase recuperable en esa misma
  clase y fecha (201). El viernes, la lectura y el registro posterior responden `SIN_CLASES_RESTANTES` y además se crea la falta: la extra quitada se miraba antes que la
  recuperable.
- **F2 (baja, se corrige con F1; criterio 16):** una extra quitada seguía contando como próxima clase del día: volver a leer a las 19:30 decía `SIN_CLASES_RESTANTES` y no
  `ASISTENCIA_YA_REGISTRADA`. Solo cambiaba el mensaje.
- **F3 (baja, deuda):** con la hora llena justo por una extra suya de hoy que ya terminó, cambiar su horario a esa hora responde `SIN_CUPO`. Al día siguiente se puede. El
  cupo se cuenta por día completo desde antes.

Resistió: 40 rondas de carreras mezcladas (asignar, mover, marcar, otro horario, recuperable, cambio de horario y de nivel, cierre, faltas, renovación, aprobación doble,
cupos) sin pasar del plan ni del cupo y sin errores 500; cuatro sesiones distintas en un día, leídas en sus bordes; fin de mes; claves cruzadas; permisos, academias y
otros alumnos; la migración sobre datos anteriores; protegidas en UTC y Asia/Tokyo. Sin atacar: una clase particular a la misma hora (solo revisada en el código), dos
procesos de la API a la vez y las cifras de los reportes.
