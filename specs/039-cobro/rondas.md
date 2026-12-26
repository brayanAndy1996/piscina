# 039 · Rondas del ataque adversarial

## 039a · Ronda 1 (24/12/2026): sin críticas ni altas

Atacó el dinero, el ajuste (también al renovar), los permisos, las clases completas, el aislamiento, R9 contra R1 y la migración.
Cuatro bajas, que no abren otra ronda (D-31):

- **B-1 (baja, deuda):** si el precio del plan cambia entre cotizar una renovación con ajuste y cobrarla, se cobra el monto confirmado,
  pero el ajuste se guarda contra el precio nuevo: quien vio «Rebaja S/ 120» puede dejar un recargo de S/ 30 en R9.
- **B-2 (baja, se documenta):** tras el primer fallo de la migración sobre una base con matrículas, los intentos siguientes muestran
  el P3009 de Prisma y no el aviso en español. La guía de Windows explica cómo recrear las dos bases.
- **B-3 (baja, anterior a la 039):** un plan de S/ 99999.01 a 99999.99 no se puede renovar por Yape ni transferencia, porque el total
  redondeado es S/ 100000.
- **B-4 (baja, se precisa el criterio 13):** `ajustadores` trae a quien hizo el último ajuste de cada cobro, que es a quien R9 le
  atribuye algo; R13 conserva todos.

Resistió: carreras del ajuste contra el cobro, el comprobante, la aprobación, el rechazo, la cancelación y otro ajuste; cuatro
renovaciones a la vez con la misma clave; motivos con fórmulas, HTML y caracteres raros; permisos de los cinco roles en JSON, Excel y
PDF; aislamiento y llaves; el cuadre de R9 con R1 y la caja; los bordes de hora, mes y año de Lima; las rutas de códigos y la
migración con y sin datos.

## 039b · Ronda 1 (24/12/2026): sin críticas ni altas

Atacó los estados a medias, el cupo en los meses siguientes, los interbloqueos, el pago único, la asistencia, el trigger, la
migración y el rendimiento.

- **F1 (media, corregida):** `cobros_completos` daba por bueno un cobro incompleto si el contexto de la academia cambiaba antes de
  confirmar, porque la RLS se lo escondía. Ninguna ruta de la API lo hace. Ahora responde 23514 (criterio 16; el mismo caso que el
  criterio 58 de 007).
- **F2 (media, corregida):** sin estadísticas en la base (justo después de restaurarla o de cargar muchos datos), «Solicitudes» tardaba
  49 segundos con 1 000 solicitudes. Ahora tarda medio segundo. El trigger tampoco reutiliza un plan viejo: cargar 5 000 cobros a la vez
  pasa de 5 a 2 segundos. **Deuda (baja):** en ese mismo caso, el dashboard tarda 11 segundos
  por la ocupación de la semana (038b), que la 039c reescribe; se normaliza cuando PostgreSQL recoge sus estadísticas.
- **F3 (baja, deuda):** el dueño de las tablas puede descuadrar un cobro cambiando `cobros.meses` o `matriculas.mes`; la aplicación no
  tiene ese privilegio.

Resistió: 11 vueltas de operaciones a la vez con cobros de 1 a 12 meses (0 errores 500, 0 interbloqueos, 0 meses en estados
distintos, 0 sobrecupos y un movimiento por pago); el cupo del tercer mes con recuperaciones; el número de operación repetido; la
asistencia y el cierre con cambio de año; los privilegios y las llaves entre academias; y la migración con y sin datos.

## 039c · Ronda 1 (25/12/2026): sin críticas ni altas

Atacó el servidor (`504a760`); la web aún no estaba.

- **F1 (media, corregida):** un monto que no es un número («abc», «1,000») respondía 500 y no 400 en la inscripción pública y en la
  renovación. No escribía nada (criterios 4 y 29).
- **F2 (baja, deuda):** quien solo tiene pagados meses futuros no sale en el listado de mensualidades, porque no tiene ninguno de los
  cuatro estados de la 010b. Inventar uno es una regla del responsable: se pregunta con la 043, que necesita distinguir a quien espera
  su próximo inicio. Su ficha, la renovación y su panel sí lo muestran.
- **F3 (baja, deuda):** el panel del alumno solo muestra los cierres de M y M+1 (017b), aunque tenga más meses pagados.
- **F4 (baja, corregida; era anterior a la 039):** con estadísticas viejas o vacías en la base, justo después de restaurarla o de cargar
  muchos datos, el formulario público tardaba más de 20 segundos y fallaba, y el reporte de asistencia con 5 000 alumnos daba a veces 500.
  Las dos consultas unen ahora por hash y no dependen de las estadísticas (`511275f`, `9f81047`): menos de medio segundo en lo medido.
  Queda como deuda: con recuperaciones de un cierre y estadísticas viejas, la rama de alumnos afectados no se midió; y, con 1 500 alumnos
  y dos años de historia, contar los lugares de 12 meses sube de 130 a 430 ms.
- **F5 (baja, deuda):** la app puede escribir `liberada_en` al insertar una matrícula. Ninguna ruta lo hace.
- **Se precisa el criterio 45:** la prioridad se pierde desde el primer mes que de verdad se liberó. Con diciembre y abril pagados,
  liberar «desde enero» suelta abril; enero a marzo siguen apartados mientras diciembre sea M.

Resistió: unas 28 corridas al azar de operaciones a la vez (inscribir, renovar, aprobar, rechazar, cancelar, cambiar hora y nivel,
liberar y cambiar el cupo), sin sobrecupos, errores 500, interbloqueos ni cobros a medias, y con pagos, caja y tickets iguales; el cupo
mostrado contra un modelo propio; el día 15 con cada tipo de sesión y otra zona horaria; los topes; la idempotencia; y los permisos.
