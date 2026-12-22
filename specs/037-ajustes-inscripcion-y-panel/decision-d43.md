# D-43 final (aprobada)

> **Aprobada por Bryan el 22/12/2026**, con el orden de las entregas y las propuestas P1 a P13. Cuando Bryan confirme que
> la 034b está en `main`, el texto desde «## D-43» pasa a `docs/decisiones.md`, con su fila en la tabla, y este archivo se
> borra.

## D-43. Cambios del 21 y 22/12/2026: ingreso, inscripción, cupo por hora, cobro, caja, entrenador y pagos pendientes

**Fecha:** 22/12/2026. Cada especificación que implemente estos cambios cita este punto en lugar de volver a preguntar.
El sistema todavía no se ha lanzado: no hay datos reales que migrar ni que conservar.

### Reglas anteriores que cambian

| Regla anterior | Cómo queda | Punto | Entrega |
| --- | --- | --- | --- |
| Cobro proporcional a mitad de mes (RN-25, HU-34, RN-27, D-03 pasos 2 y 4) | Se elimina: precio fijo. Siguen el IGV incluido, el ajuste con motivo y el redondeo hacia arriba al sol entero, una vez y al final | 10 | 039 |
| Códigos de descuento (RN-12, HU-10, historia 015, permiso `CREAR_CODIGOS_DESCUENTO`) | Se eliminan | 11 | 039 |
| Reporte R9, uso de códigos (033b) | Lista los ajustes de monto | 13 | 039 |
| Ajuste de monto solo del administrador (RN-25, `AJUSTAR_MONTO_COBRO`) | Administrador y secretaria | 13 | 039 |
| Aforo de 20 a 50 por clase (RN-11, HU-02, HU-17, 004, 005; la parte del aforo de D-36) | Cupo por hora de la piscina. RN-10 sigue: varios niveles a la vez, cada clase con su entrenador | 9 | 038 |
| Horario de 08:00 a 20:00 (RN-09) | Según P3 | 9 | 038 |
| «Abrir hoy / Abrir desde…» e inscripción de un solo mes (D-40, puntos 1 y 2) | Se eliminan: cualquier plan futuro y varios meses. Los puntos 4 y 5 (vigencia de las clases) siguen | 6 | 039 |
| Prioridad al renovar, solo el mes siguiente (D-06; D-40, punto 3) | Vale también para meses lejanos | 6 | 039 |
| Contacto de emergencia opcional para todos (D-41, punto 4) | Obligatorio para menores | 4 | 037 |
| Tipo de sangre obligatorio (005) | Opcional | 4 | 037 |
| Una asistencia por día (**RN-16**, D-33) | Varias por día | 15 | Más adelante |
| Rechazo con la mensualidad vencida (**RN-15**) | Sigue, salvo los alumnos que autorice la secretaria, con tope | 19 | 043 |
| Clases no usadas se pierden y solo el administrador las recupera (RN-23, HU-35) | La secretaria o el administrador las pasan al mes siguiente | 15 | Más adelante |
| Solo cuadra el efectivo (HU-27; D-39, puntos 4 y 6; spec 030) | Cuadran efectivo, Yape y transferencia. Los demás puntos de D-39 siguen | 17 | 040 |
| El entrenador ve solo a sus alumnos, con ficha médica y teléfonos de emergencia (RN-18, RN-21, 012, 013, 014) | Ve a todos con datos limitados; lo que propone lo aprueba la secretaria | 16 | 041 |
| La secretaria no ve fotos (RN-19, matriz 2.1) | Las ve, para aprobarlas | 16 | 041 |

**No cambian:** el IGV incluido (D-03), el panel del alumno en solo lectura (D-14; descargar sus fotos es lectura), que una
caja cerrada no se reabra (D-39), cada asistencia descuenta una clase (RN-14) y el QR (RN-06). El borrador citaba RN-14
y RN-06 para «una asistencia por día» y «rechazo por vencida»; las reglas correctas son RN-16 y RN-15.

### Parte 1: ingreso e inscripción

1. **Ingreso de la academia:** un botón «Inscripción» abajo, a la altura de «¿Olvidaste tu contraseña?…», que lleva al
   formulario de inscripción de esa academia. Los textos de ayuda no cambian. El ingreso del Superadmin no lo lleva.
2. **Orden de los pasos:** primero el apoderado (si el alumno es menor; normalmente inscribe el papá), luego los datos
   del alumno, la ficha médica, el plan y horario, la foto y el resumen. Desaparece el paso «¿Desde cuándo?».
3. **Título del paso de datos:** «Datos personales del alumno». La ficha del panel del personal no cambia.
4. **Ficha médica:** todo es opcional y el paso se puede saltar; el tipo de sangre queda vacío si no se elige. El
   contacto de emergencia es obligatorio solo para menores de edad y puede ser el mismo apoderado; si un menor salta
   el paso, queda el apoderado. Cambia D-41 punto 4.
5. **Planes en la inscripción:** se muestran todos los planes creados y vigentes, aunque no tengan clases; los
   vencidos y los desactivados no se muestran. Un plan se crea con sus días, sus horas y su monto, y con eso se puede
   elegir y pagar. No se borran las clases ni los horarios que ya existen. Se guarda el día y la hora del
   alumno, y la clase con su entrenador se une sola si existe o cuando se cree **(P4)**.
6. **Inscripción por adelantado y por varios meses:** se puede inscribir en cualquier plan futuro (en enero, a un plan
   de marzo) y pagar uno, varios meses o el año completo en una sola inscripción. Desaparece el botón «Abrir hoy /
   Abrir desde…» del administrador. Los lugares de los alumnos que renuevan se apartan primero, también para meses
   lejanos (D-06) **(P5)**. Cambia D-40 puntos 1 y 2. Los meses son seguidos y como máximo 12; hay un solo
   pago por todos, y se reserva, se confirma o se libera todo junto. Si en uno de los meses no hay cupo, no se
   inscribe en ninguno.
7. **Mes en curso desde el día 15:** desde el 15 (hora de Lima) el mes en curso ya no se puede elegir en línea; solo
   queda comunicarse con la secretaria, con el teléfono de la academia. Del 15 al 21 el mensaje dice «faltan dos
   semanas» y del 22 a fin de mes, «falta una semana». En recepción sí se puede inscribir, al precio completo (punto
   10).
8. **Días y hora:** en el formulario público se eligen primero los días (tantos como las veces por semana del plan) y
   después una sola hora para todos ellos. Una hora llena en cualquiera de los días elegidos se muestra desactivada.
   La secretaria y el administrador, en recepción y en el cambio de horario, sí pueden poner horas distintas por día.
9. **Cupo por hora:** el cupo es de la piscina por hora (por ejemplo, 50 a las 7:00), compartido por todos los niveles
   y todos los planes, igual de lunes a sábado. Lo edita el administrador en una tabla «Cupos por hora» de la
   configuración de la academia. Reemplaza el aforo de cada clase (RN-09 a RN-11). Si se baja por debajo de los
   inscritos, nadie pierde su lugar y no entran nuevos hasta que se libere cupo (como DR-5 de 004). Sigue siendo ruta
   crítica: nunca más inscritos que el cupo, aunque dos personas tomen el último a la vez. Las recuperaciones
   y las asistencias en otro horario ocupan cupo de esa hora, y las clases particulares no: igual que hoy. El
   dashboard y los reportes R4 (034a) y R11 (034b) pasan a medir la ocupación por hora.
10. **Precio fijo:** el precio del plan es el mismo para todos, aunque falten dos días para terminar el mes.
    Desaparece el cobro proporcional (RN-25, HU-34). El precio sigue incluyendo IGV (D-03).
11. **Sin códigos de descuento:** se quitan de todo el sistema (formulario, renovación y pantalla de códigos, historia
    015, también en renovaciones y clases particulares). En el formulario va un comentario: si quieren descuento por
    hermanos, que se comuniquen al número de la academia o se acerquen a ella; ese descuento se arregla en persona y
    el sistema no hace nada más.
12. **Pantalla «Tu solicitud quedó registrada» y seguimiento,** en este orden: un solo botón de WhatsApp arriba (abre
    el chat con el número que configura el administrador, para consultas y para enviar el voucher, como alternativa a
    subirlo en el seguimiento); Yape con su QR y su número; la cuenta bancaria; el monto; la reserva; el código; el
    enlace. El QR de Yape es nuevo: lo sube el administrador en la configuración y también se muestra en recepción.
    Sin WhatsApp configurado, ver P2.

### Parte 2: otras áreas

13. **Descuento manual:** lo aplican en recepción la secretaria o el administrador con un ajuste del monto, con motivo
    y auditoría (`AJUSTAR_MONTO_COBRO` pasa a ADMIN y SECRETARIA). El reporte R9 pasa a listar esos ajustes en vez de
    los usos de códigos. También vale al renovar: hoy el ajuste solo existe para las inscripciones, y sin
    códigos una renovación se quedaría sin descuento. El reporte R13 (034b) sigue siendo solo del
    administrador (D-42): hoy usa ese mismo permiso, así que pasa a tener el suyo.
14. **Edición de datos del alumno:** solo la secretaria y el administrador, de todos los datos (DNI, nombres, fecha de
    nacimiento, contacto, ficha médica, apoderado), con auditoría del valor anterior y el nuevo. El alumno no edita:
    su panel sigue en solo lectura (D-14). Cambiar el DNI cambia también su usuario de ingreso y cierra sus
    sesiones; la contraseña no cambia. Si con la nueva fecha de nacimiento pasa a ser menor, se exigen el apoderado y
    el contacto.
15. **Clases del plan:** el alumno va a su horario; si le faltan clases para completar las del mes, la secretaria le
    asigna clases extra en otros días u horarios (por ejemplo, seguido de lunes a sábado la última semana). Puede
    hacer más de una clase por día. Las que no haga se pierden al terminar el mes, salvo que la secretaria o el
    administrador las pasen al mes siguiente, con auditoría **(P11)**.
16. **Entrenador:** de cualquier alumno ve solo nombre, edad, nivel, enfermedades, alergias, medicamentos, el nombre
    del apoderado y sus fotos y videos aprobados. No ve DNI, celulares, tipo de sangre, dirección, correo ni otros
    datos. Puede proponer cambio de nivel, escribir comentarios y subir fotos y videos de cualquier alumno; todo queda
    pendiente hasta que la secretaria lo confirme, sea su alumno o no **(P6, P7)**. El administrador también
    puede confirmar. Sigue sin poder subirse la foto de un alumno sin autorización de imagen (014). Los videos todavía
    no existen (014b espera al hosting): por ahora, solo fotos.
17. **Cierre de caja:** se declaran el efectivo, el Yape y la transferencia; la caja cuadra solo si cuadran los tres.
    El efectivo se cuenta por denominación (monedas de S/ 0.10, 0.20, 0.50, 1, 2 y 5; billetes de S/ 10, 20, 50, 100 y
    200) y la suma llena el efectivo contado. Se cuenta todo el efectivo, se entrega y se registra el nombre de quien
    lo recibió **(P8)**. Si algo no cuadra, se puede cerrar igual con la diferencia y una observación, como
    hoy. Cada cierre lleva un reporte de lo que entró por Yape, transferencia y efectivo. El monto inicial de la
    siguiente caja lo escribe la secretaria con lo que le entrega el dueño o el administrador.
18. **Eliminar planes:** solo un plan sin alumnos inscritos (creado por error), con confirmación y auditoría. Uno con
    alumnos solo se desactiva, por ejemplo al terminar una promoción.
19. **Asistencia sin pago:** solo para los alumnos que active la secretaria, con un tope que ella pone; el escáner
    deja pasar, la asistencia se cuenta y queda un pendiente para que la secretaria avise a los padres. Qué se cobra
    por esas clases lo decide el dueño fuera del sistema **(P9)**. Para todos los demás sigue el rechazo.
20. **Bloqueo por falta de pago:** desde el día siguiente al último pagado (periodo 01/01–31/01 → desde el 01/02), el
    perfil del alumno muestra «Renueva tu plan o tu cuenta será bloqueada». En los últimos 3 días: «Tu cuenta se
    bloqueará en 3 días. Por favor, cancela tu pago o acércate a la academia». A los 15 días sin pagar, la cuenta se
    bloquea: solo se ve el mensaje para pagar y se puede cambiar la contraseña. Después del pago, la secretaria pulsa
    «Reactivar cuenta», con auditoría. Un alumno con el permiso del punto 19 no se bloquea mientras dure su tope. Los
    avisos salen en el propio perfil (no hay WhatsApp, D-08, ni correo, D-37). Con enero pagado, el conteo va
    del 1 al 15 de febrero, el aviso final sale el 13, 14 y 15 («en 3 días», «en 2 días», «mañana») y la cuenta se
    bloquea el 16 a las 00:00 de Lima. Quien pagó un mes futuro no se bloquea mientras espera a que empiece.
21. **Reporte de inscripciones en línea:** un reporte propio de pagos, solo de las inscripciones en línea pagadas por
    Yape o transferencia, con sus datos, el voucher y la foto, en Excel; solo lo descarga el administrador; por rango
    de fechas si pesa mucho **(P10)**. Sin la ficha médica.
22. **Fotos en el panel del alumno:** el alumno puede descargar cada una de sus fotos y todas de golpe.

### Orden de las entregas

| Entrega | Puntos | Ruta crítica | Notas |
| --- | --- | --- | --- |
| 037 · Lote de ajustes | 1, 3, 4, 11 (comentario), 12, 18, 22 | En parte | [`ajustes.md`](ajustes.md), en dos PR: 037a (1, 3, 4, 11, 18 y 22) y 037b (12). El apoderado pasa antes de la ficha, porque el punto 4 lo necesita |
| 038 · Cupo por hora y planes en la inscripción | 2, 5, 8, 9 | Sí (aforo) | Al quitar «¿Desde cuándo?», el mes se elige en el paso del plan, con los meses de hoy, hasta la 039. Rehace la ocupación del dashboard, R4 y R11 |
| 039 · Cobro | 6, 7, 10, 11 (quitar códigos), 13 | Sí | Después de la 038: varios meses necesitan el cupo por hora. Rehace R9 y separa el permiso de R13 |
| 040 · Cierre de caja | 17 | Sí | Independiente |
| 041 · Entrenador y aprobaciones | 16 | Sí (permisos y datos sensibles) | Independiente |
| 042 · Edición de datos del alumno | 14 | Sí (datos sensibles, acceso) | Independiente |
| 043 · Pagos pendientes y bloqueo | 19, 20 | Sí (asistencia, autenticación) | Después de la 039: necesita los meses pagados por adelantado |
| 044 · Reporte de inscripciones en línea | 21 | Sí (datos de menores) | Después de la 039: un pago puede ser de varios meses |
| Antes del lanzamiento | 15 y sus avisos | Sí (asistencia) | P11 |

La 038 y la 039 son grandes y pueden partirse en entregas a y b al especificarlas. 040, 041 y 042 se pueden especificar en
paralelo. Las pruebas protegidas que dejan de valer se retiran o reescriben en commits propios «Pruebas protegidas (NNN): …».

### Respuestas de Bryan (22/12/2026)

- **P1.** El botón «Inscripción» es secundario, bajo «¿Todavía no eres alumno?», y el formulario empieza con «¿A quién
  inscribes?».
- **P2.** Sin WhatsApp configurado se usa el teléfono de la academia solo si es un celular; si es un fijo, se muestra el
  teléfono, sin botón.
- **P3.** La piscina puede abrir de 6:00 a 21:00, de lunes a sábado. Una hora sin cupo escrito está cerrada.
- **P4.** Un horario sin clase creada se puede elegir: el alumno asiste normal y sale como «Sin entrenador asignado» hasta que
  el administrador cree la clase de ese nivel, día y hora; entonces queda unido a ella.
- **P5.** Cada alumno con el mes en curso pagado conserva su hora en los meses siguientes en que su plan siga vigente. Si no
  renueva, el día 1 se liberan todos.
- **P6.** La evaluación mensual sigue la misma regla que las fotos: de cualquier alumno y pendiente hasta que se confirme.
- **P7.** Los comentarios confirmados del entrenador los ven el alumno y su apoderado, en su panel, y el personal.
- **P8.** El nombre de quien recibe el dinero es obligatorio para cerrar la caja, también si cierra el administrador.
- **P9.** Las clases a las que asistió sin pagar se descuentan de las clases del mes, si después paga ese mes.
- **P10.** Las imágenes van dentro del Excel, partido por fechas.
- **P11.** Desde la 039, quien se inscribe a fin de mes recibe todas las clases del plan. Las que falten las recupera el
  administrador con las «clases recuperables» que ya existen, y el punto 15 se hace antes del lanzamiento.
- **P12.** Las historias 035 y 036 van después de la 044.
- **P13.** El botón es «Escribir por WhatsApp al {número}» y el mensaje, «Hola, les escribo por la solicitud {código} de
  {nombre}, por {monto}.», con los mismos datos de D-34.
