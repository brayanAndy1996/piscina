// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { dniInventado } from '../ayudas-caja';
import type { Recepcion } from './sembrar-recepcion';
import { conLaAcademia } from './sembrar-evaluaciones';
import { SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Siembra de la E2E de la 021c (`pruebas/diseno.spec.ts`, criterios 108 y 112 a 115 y 120). Parte de la academia de recepción (`sembrar-recepcion.ts`, que es la de las
// capturas: ya trae la alumna con su mensualidad, su evaluación, sus fotos y la asistencia autorizada del mes anterior, el entrenador con su clase de hoy y los pagos del
// entrenador) y le suma, por SQL, dos alumnos propios para los resultados de la asistencia de recepción, que no registran ninguna asistencia:
//   - uno activo y sin ninguna mensualidad: al marcarlo, el resultado es el rojo «No puede ingresar»;
//   - uno con mensualidad cuya única clase cae en otro día de la semana que hoy en Lima: al marcarlo, el resultado es el amarillo `FUERA_DE_HORARIO` con «Autorizar».
// Son propios de esta E2E (y no los de las capturas) porque la 021b renueva al alumno sin mensualidad de las capturas, que dejaría de dar el rojo. Datos inventados.

const dosDigitos = (n: number) => String(n).padStart(2, '0');

/** La fecha de hoy en Lima y su día de la semana ISO (1 lunes … 7 domingo), sin depender de la zona del servidor. */
function hoyEnLima(): { anio: number; mes: number; dia: number; diaIso: number } {
  const [anio = 0, mes = 1, dia = 1] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })
    .format(new Date())
    .split('-')
    .map(Number);
  return { anio, mes, dia, diaIso: ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1 };
}

export interface AlumnosDeLaAsistencia {
  /** DNI del alumno activo sin ninguna mensualidad (resultado rojo). */
  dniSinMensualidad: string;
  /** DNI del alumno con mensualidad y su clase en otro día que hoy (resultado amarillo con «Autorizar»). */
  dniEnOtroDia: string;
}

/**
 * Lo que la E2E de la 021c exige del sembrado de las capturas: sin esos datos las comprobaciones sobre el inicio del alumno, «Mi asistencia», «Mi horario» y «Mis pagos» no
 * serían sobre las pantallas con contenido. Si falta algo falla con el motivo, en vez de revisar pantallas vacías. Los registros del mes en curso (tarde y falta) no se
 * exigen: dependen de que hayan pasado dos días de clase del mes y no es lo que se comprueba aquí.
 */
export function exigirDatosDeLa021c(recepcion: Recepcion): void {
  const delSembrado = [
    'mensualidad del mes anterior',
    'asistencia autorizada fuera de horario',
    'evaluación de la alumna',
    'pagos al entrenador',
    'uso de imagen',
    'foto 1',
  ];
  const faltan = [
    recepcion.datos.mesDeLaAutorizada ? null : 'el mes de la asistencia autorizada',
    ...recepcion.avisos.filter((aviso) => delSembrado.some((parte) => aviso.startsWith(parte))),
  ].filter((falta) => falta !== null);
  if (faltan.length > 0) throw new Error(`No se pudo sembrar lo de la 021c: ${faltan.join(' | ')}`);
}

/**
 * El carnet de la alumna sembrada todavía no tiene QR (las capturas lo dejan sin generar): lo genera el administrador por la API, como en la ficha, para que el inicio del alumno
 * y «Mi carnet» se midan con el QR dibujado.
 */
export async function generarElQrDeLaAlumna(admin: APIRequestContext, recepcion: Recepcion): Promise<void> {
  const respuesta = await admin.post(`/api/alumnos/${recepcion.datos.alumnoId}/carnet/qr`, {
    data: { claveIdempotencia: randomUUID(), motivo: 'Carnet nuevo para la E2E del diseño' },
  });
  if (!respuesta.ok()) {
    throw new Error(
      `No se pudo generar el QR de la alumna: ${respuesta.status()} ${(await respuesta.text()).slice(0, 200)}`,
    );
  }
}

/** Siembra los dos alumnos propios de la asistencia de recepción. */
export async function sembrarAlumnosDeLaAsistencia(recepcion: Recepcion): Promise<AlumnosDeLaAsistencia> {
  const academiaId = recepcion.base.academiaId;
  const { anio, mes, diaIso } = hoyEnLima();
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const dniSinMensualidad = dniInventado();
  const dniEnOtroDia = dniInventado();
  await conLaAcademia(academiaId, async (cliente) => {
    await cliente.query(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, 'Renzo Gabriel', 'Sin Mensualidad', '1998-03-12'::date, '999000444', 'BASICO', 'ALUMNO_ACTIVO')`,
      [academiaId, dniSinMensualidad],
    );
    const origen = await cliente.query<{ plan_id: string }>(
      'SELECT plan_id::text AS plan_id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4',
      [academiaId, recepcion.base.alumnoSinAviso.id, anio, mes],
    );
    const planId = origen.rows[0]?.plan_id;
    if (!planId) throw new Error('el escenario no trae el plan de la mensualidad de este mes');
    const entrenador = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
      [academiaId, recepcion.base.entrenador.dni],
    );
    const entrenadorId = entrenador.rows[0]?.id;
    if (!entrenadorId) throw new Error('no se encontró al entrenador sembrado');
    const alumno = await cliente.query<{ id: string }>(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, 'Mateo Andrés', 'En Otro Día', '1996-08-02'::date, '999000555', 'BASICO', 'ALUMNO_ACTIVO') RETURNING id::text AS id`,
      [academiaId, dniEnOtroDia],
    );
    const clase = await cliente.query<{ id: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       VALUES ($1::uuid, 'BASICO', $2, '15:00', '16:00', $3::uuid) RETURNING id::text AS id`,
      [academiaId, (diaIso % 6) + 1, entrenadorId],
    );
    const matricula = await cliente.query<{ id: string }>(
      `INSERT INTO matriculas (academia_id, alumno_id, plan_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                               es_proporcional, precio_plan, clases_por_mes_plan, monto_calculado, estado)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::date, $7::date, 8, 0, false, 80.00, 8, 80.00, 'VIGENTE') RETURNING id::text AS id`,
      [
        academiaId,
        alumno.rows[0]?.id,
        planId,
        anio,
        mes,
        `${anio}-${dosDigitos(mes)}-01`,
        `${anio}-${dosDigitos(mes)}-${dosDigitos(ultimoDia)}`,
      ],
    );
    await cliente.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, matricula.rows[0]?.id, clase.rows[0]?.id]);
  });
  return { dniSinMensualidad, dniEnOtroDia };
}
