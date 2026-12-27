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

## 045a · Ronda 2 (27/12/2026, servidor, sobre 36fe97f9): sin críticas ni altas

F1 y F2 corregidas y vueltas a atacar: resisten. No hace falta una tercera ronda.

- **F4 (baja, deuda):** si la recuperación de un cierre cae a la hora de una extra y el alumno va, la ficha y su panel muestran la extra como «Falta». R5 lo dice bien; no
  descuenta, no crea falta y no cambia el cupo. Pasa en `estadoVisibleDeLaAgendada`, que no mira si hubo otra asistencia a esa hora.
- **O1 (baja, anterior a la 045, pregunta para el responsable):** con el plan completo, si a la hora de una clase recuperable se asigna después la recuperación de un cierre, la
  lectura responde `SIN_CLASES_RESTANTES` y no usa la recuperable. Es el orden escrito (P-1 de la 018b).

Resistió: dos quitadas a la misma hora, el registro posterior en todos los bordes, el horario cambiado después y otra matrícula; una clase particular a la misma hora; dos
procesos de la API en zonas distintas, en diez carreras, sin duplicar ni pasarse; R4, R5, R11 y el dashboard con extras asistidas, faltadas y canceladas; quitar y volver a
asignar, cierres anulados y faltas ya registradas. Sin atacar: la web y el contenido de los Excel y PDF.
