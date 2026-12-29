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
  - **Resuelta (Bryan, 27/12/2026):** usa la recuperable y el alumno entra. Criterio 14; se entrega con la 035a.

Resistió: dos quitadas a la misma hora, el registro posterior en todos los bordes, el horario cambiado después y otra matrícula; una clase particular a la misma hora; dos
procesos de la API en zonas distintas, en diez carreras, sin duplicar ni pasarse; R4, R5, R11 y el dashboard con extras asistidas, faltadas y canceladas; quitar y volver a
asignar, cierres anulados y faltas ya registradas. Sin atacar: la web y el contenido de los Excel y PDF.

## 045b · Ronda 1 (27/12/2026, servidor, sobre 49f4e5fb): sin críticas ni altas

- **F5 (media, rendimiento, se corrige en esta entrega; criterio 31):** con una sola academia, `ANALYZE` hecho, unos 600 alumnos y un cierre de día completo recuperado, «Clases por completar» tardaba
  de 5 a 10 s. Doce pedidos a la vez agotaban las 10 conexiones y la API respondía 500 durante unos 26 s, también en la ficha. Causa: en la rama de recuperaciones de cierre de `leerClasesDelMes`, el
  plan evaluaba `recuperacionEsDelAlumnoSql` antes de filtrar por la clase.
  - **Decisión del orquestador:** por ser media quedaría como deuda, pero se corrige ahora porque afecta a toda la API. Lleva una prueba propia del backend, no protegida; no agrega un criterio ni abre
    otra ronda.

Resistió: 46 777 filas al azar, iguales a la versión de e86b0696 y a una referencia hecha desde el criterio 4; 16 escenarios por la API sin pasar nunca del plan; 28 rondas de unas 60 operaciones
simultáneas; reuso de clases pasadas, entradas raras y claves repetidas; el permiso nuevo de la secretaria, que solo abre pasar y anular; los accesos de las dos lecturas; la zona Asia/Tokyo y una base sin
estadísticas. Sin comprobar: la cuenta bloqueada, el permiso sin pago a la misma hora y la otra academia en las listas (solo los cubren las protegidas); el cambio de horario con F por la API; la semilla; la
web; dos procesos de la API y k6.

## O1 · Ataque corto (27/12/2026, servidor, sobre a1cf149b): sin críticas ni altas

- **O2 (media, anterior al cambio, pregunta para el responsable):** con el plan completo, si un cambio de horario pone la clase normal del alumno a la hora de una recuperable ya agendada, la clase normal va primero y
  la lectura responde `SIN_CLASES_RESTANTES`. No pierde la recuperable: puede agendarla otra vez mientras no venza.
  - **Resuelta (Bryan, 27/12/2026):** también usa la recuperable y entra. Criterio 14.
- **O3 (baja, deuda):** con el plan completo y las dos sesiones a la misma hora, si el alumno no va, la recuperable se ve como «Falta» en su detalle, pero la tarea no guarda la falta. La clase vuelve a quedar disponible.

Resistió: ninguna entrada sin descontar ni con doble descuento; varias recuperaciones a la vez; habilitación cancelada, vencida o sin unidades; carreras entre lecturas, cancelación, registro posterior y anulación del
cierre; bordes de hora en UTC y Asia/Tokyo; lo que muestran después la ficha y el panel. Sin atacar: la web.
