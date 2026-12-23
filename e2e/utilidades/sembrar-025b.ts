// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from './sembrar-multimedia';
import { hoyEnLima } from './sembrar-panel';
import { diaDeClase, SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Sembrador de la E2E de la vista por clase y la asistencia de hoy del entrenador (historia 025b, criterio 39). Parte del escenario de la multimedia
// (`sembrar-multimedia.ts`: academia propia con nombre único, administrador, secretaria, el entrenador Ernesto con su clase de hoy de 18:00 a 19:00 con
// Valentina y Diego pagados, todo por SQL y con datos inventados) y le suma:
//   - una clase más de Ernesto (otro día, de 17:00 a 18:00), para que una inscripción de 2 veces por semana tenga dos días distintos sin depender del día en que corre;
//   - una inscripción nueva con el comprobante de Yape subido, escrita por SQL con lo mismo que deja la API (la API pública limita a 10 envíos por hora por
//     conexión y una corrida completa lo gasta): queda en verificación (el pago pendiente, la matrícula `RESERVADA` sin vencimiento) en la clase de hoy y esa otra, y
//     la persona sigue siendo un cliente, sin carnet (RN-05);
//   - la asistencia de hoy de Valentina, escrita por SQL como si la hubiera registrado la secretaria: la API de las E2E no fija el reloj y solo se puede
//     marcar con la clase en curso (como en la E2E de la 020), así que la hora de llegada es fija (18:04) y no depende de cuándo corre la prueba.
// Cada escritura corre con `app.academia_id` de la academia; lo que se lee filtra por `academia_id`.

/** El alfabeto de los códigos de solicitud (Crockford sin I, L, O ni U): el CHECK de `solicitudes_inscripcion` lo exige. */
const ALFABETO_DE_CODIGOS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const NOMBRES_DE_LA_SOLICITANTE = { nombres: 'Mía Fernanda', apellidos: 'Salas Pinto' };

export interface DatosDeLaVistaPorClase extends DatosDeLasFotos {
  /** La clase de hoy de 18:00 a 19:00 de Ernesto. */
  claseId: string;
  /** El nombre del día de esa clase (hoy en Lima; el sábado si hoy es domingo), en minúsculas («lunes») y con mayúscula («Lunes»). */
  nombreDelDia: string;
  nombreDelDiaCapitalizado: string;
  /** Los dos meses de la vista: el de hoy en Lima y el siguiente, como los escribe la cabecera («Noviembre de 2026»). */
  mesEnCurso: string;
  mesSiguiente: string;
  /** La inscripción nueva con el Yape en verificación: ya es un cliente con el cupo reservado en la clase. */
  cliente: { nombres: string; apellidos: string; dni: string; codigo: string };
  /** La hora a la que llegó Valentina cuando la secretaria registra su asistencia de hoy. */
  horaDeLlegada: string;
}

const NOMBRES_DE_LOS_DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

function nombreDelMes(anio: number, mes: number): string {
  const texto = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(anio, mes - 1, 1)),
  );
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Siembra el escenario. */
export async function sembrarListaPorClase(): Promise<DatosDeLaVistaPorClase> {
  const datos = await sembrarMultimedia();
  const hoy = hoyEnLima();
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  const diaDeHoy = ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1;
  const diaDeLaClaseDeHoy = diaDeClase(diaDeHoy);
  const otroDia = ((diaDeLaClaseDeHoy + 1) % 6) + 1;

  const { claseId, otraClaseId } = await conLaAcademia(datos.academiaId, async (cliente) => {
    const delEntrenador = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
      [datos.academiaId, datos.entrenador.dni],
    );
    const entrenadorId = delEntrenador.rows[0]?.id;
    const deHoy = await cliente.query<{ id: string }>(
      `SELECT id::text AS id FROM clases
        WHERE academia_id = $1::uuid AND entrenador_id = $2::uuid AND dia_semana = $3 AND hora_inicio = '18:00'::time`,
      [datos.academiaId, entrenadorId, diaDeLaClaseDeHoy],
    );
    const id = deHoy.rows[0]?.id;
    if (!entrenadorId || !id) throw new Error('la semilla no trae la clase de hoy de 18:00 a 19:00 del entrenador');
    const otra = await cliente.query<{ id: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       VALUES ($1::uuid, 'BASICO', $2, '17:00'::time, '18:00'::time, $3::uuid) RETURNING id::text AS id`,
      [datos.academiaId, otroDia, entrenadorId],
    );
    const otraId = otra.rows[0]?.id;
    if (!otraId) throw new Error('no se pudo crear la otra clase de la inscripción');
    // Las cuentas entran con su DNI como clave, sin el cambio obligatorio (como la E2E de la lista).
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      datos.academiaId,
    ]);
    return { claseId: id, otraClaseId: otraId };
  });

  // La inscripción nueva con el Yape en verificación, escrita por SQL con lo mismo que deja la API (el formulario público tiene un límite de 10 envíos por hora por
  // conexión y una corrida completa de las E2E ya lo gasta): el cliente con su ficha, su solicitud, sus consentimientos, la matrícula `RESERVADA` en las dos
  // clases y sin vencimiento (RN-28) y el pago de Yape `PENDIENTE_VERIFICACION` con su comprobante. Datos inventados.
  const dni = dniInventado();
  const codigo = `AQ-${Array.from({ length: 6 }, () => ALFABETO_DE_CODIGOS[randomInt(ALFABETO_DE_CODIGOS.length)]).join('')}`;
  const dos = (n: number) => String(n).padStart(2, '0');
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  await conLaAcademia(datos.academiaId, async (cliente) => {
    const plan = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM planes WHERE academia_id = $1::uuid LIMIT 1',
      [datos.academiaId],
    );
    const planId = plan.rows[0]?.id;
    if (!planId) throw new Error('la semilla no trae un plan');
    const alumno = await cliente.query<{ id: string }>(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, $3, $4, '1994-06-15'::date, '987000111', 'BASICO', 'CLIENTE') RETURNING id::text AS id`,
      [datos.academiaId, dni, NOMBRES_DE_LA_SOLICITANTE.nombres, NOMBRES_DE_LA_SOLICITANTE.apellidos],
    );
    const alumnoId = alumno.rows[0]?.id;
    await cliente.query(
      `INSERT INTO fichas_medicas (academia_id, alumno_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono)
       VALUES ($1::uuid, $2::uuid, 'O_POSITIVO'::tipo_sangre, 'Marta Huamán Rojas', '988777666')`,
      [datos.academiaId, alumnoId],
    );
    const solicitud = await cliente.query<{ id: string }>(
      `INSERT INTO solicitudes_inscripcion (academia_id, alumno_id, codigo, token_hash, clave_idempotencia, estado)
       VALUES ($1::uuid, $2::uuid, $3, decode($4, 'hex'), $5::uuid, 'PENDIENTE_PAGO'::estado_solicitud) RETURNING id::text AS id`,
      [datos.academiaId, alumnoId, codigo, randomBytes(32).toString('hex'), randomUUID()],
    );
    const solicitudId = solicitud.rows[0]?.id;
    await cliente.query(
      `INSERT INTO consentimientos (academia_id, alumno_id, solicitud_id, tipo, version, aceptado_en, otorgado_por, aceptado)
       SELECT $1::uuid, $2::uuid, $3::uuid, t::tipo_consentimiento, '1.0', now(), 'TITULAR'::otorgante_consentimiento, true
         FROM unnest(ARRAY['DATOS_PERSONALES', 'DESLINDE']) AS t`,
      [datos.academiaId, alumnoId, solicitudId],
    );
    const matricula = await cliente.query<{ id: string }>(
      `INSERT INTO matriculas (academia_id, alumno_id, plan_id, solicitud_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                               es_proporcional, precio_plan, clases_por_mes_plan, monto_calculado, estado, reserva_vence_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::date, $8::date, 8, 0, false, 80.00, 8, 80.00,
               'RESERVADA'::estado_matricula, NULL) RETURNING id::text AS id`,
      [
        datos.academiaId,
        alumnoId,
        planId,
        solicitudId,
        anio,
        mes,
        `${anio}-${dos(mes)}-01`,
        `${anio}-${dos(mes)}-${dos(ultimoDia)}`,
      ],
    );
    const matriculaId = matricula.rows[0]?.id;
    for (const id of [claseId, otraClaseId]) {
      await cliente.query(SQL_HORARIO_DE_LA_CLASE, [datos.academiaId, matriculaId, id]);
    }
    await cliente.query(
      `INSERT INTO pagos (academia_id, alumno_id, matricula_id, concepto, metodo, estado, monto, numero_operacion, numero_operacion_normalizado,
                          fecha_operacion, comprobante_clave, registrado_en, clave_idempotencia)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'INSCRIPCION'::concepto_movimiento_caja, 'YAPE'::metodo_pago, 'PENDIENTE_VERIFICACION'::estado_pago, 80.00,
               $4, $4, $5::date, $6, now(), $7::uuid)`,
      [
        datos.academiaId,
        alumnoId,
        matriculaId,
        `LC${randomUUID().slice(0, 6).toUpperCase()}`,
        hoy,
        `comprobantes/${datos.academiaId}/${randomUUID()}.jpg`,
        randomUUID(),
      ],
    );
  });

  return {
    ...datos,
    claseId,
    nombreDelDia: NOMBRES_DE_LOS_DIAS[diaDeLaClaseDeHoy - 1] ?? 'lunes',
    nombreDelDiaCapitalizado: (NOMBRES_DE_LOS_DIAS[diaDeLaClaseDeHoy - 1] ?? 'lunes').replace(/^./, (letra) =>
      letra.toUpperCase(),
    ),
    mesEnCurso: nombreDelMes(anio, mes),
    mesSiguiente: nombreDelMes(mes === 12 ? anio + 1 : anio, mes === 12 ? 1 : mes + 1),
    cliente: { ...NOMBRES_DE_LA_SOLICITANTE, dni, codigo },
    horaDeLlegada: '18:04',
  };
}

/**
 * La asistencia de hoy de Valentina en la clase de las 18:00, como si la secretaria la hubiera registrado (`registrado_por` es la secretaria): una fila
 * `NORMAL`, `PUNTUAL` y de método `MANUAL` con su hora de llegada en Lima, y la clase descontada de su mensualidad.
 */
export async function registrarLaAsistenciaDeHoy(datos: DatosDeLaVistaPorClase): Promise<void> {
  const hoy = hoyEnLima();
  await conLaAcademia(datos.academiaId, async (cliente) => {
    const secretaria = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
      [datos.academiaId, datos.secretaria.dni],
    );
    const matricula = await cliente.query<{ id: string }>(
      `SELECT m.id::text AS id FROM matriculas m
         JOIN horarios_con_clase mc ON mc.academia_id = m.academia_id AND mc.matricula_id = m.id
        WHERE m.academia_id = $1::uuid AND m.alumno_id = $2::uuid AND mc.clase_id = $3::uuid AND m.estado = 'VIGENTE'
        ORDER BY m.anio DESC, m.mes DESC LIMIT 1`,
      [datos.academiaId, datos.alumnoConAlergia.id, datos.claseId],
    );
    const secretariaId = secretaria.rows[0]?.id;
    const matriculaId = matricula.rows[0]?.id;
    if (!secretariaId || !matriculaId) throw new Error('no se encontró a la secretaria o la mensualidad de Valentina');
    await cliente.query(
      `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                registrado_por, clave_idempotencia, nivel, hora_inicio)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, (($5::date + $6::time) AT TIME ZONE 'America/Lima'),
               (($5::date + $6::time) AT TIME ZONE 'America/Lima'), 'MANUAL', 'PUNTUAL', $7::uuid, $8::uuid,
               (SELECT nivel FROM clases WHERE id = $4::uuid), (SELECT hora_inicio FROM clases WHERE id = $4::uuid))`,
      [
        datos.academiaId,
        datos.alumnoConAlergia.id,
        matriculaId,
        datos.claseId,
        hoy,
        datos.horaDeLlegada,
        secretariaId,
        randomUUID(),
      ],
    );
    await cliente.query(
      'UPDATE matriculas SET clases_usadas = clases_usadas + 1 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [datos.academiaId, matriculaId],
    );
  });
}
