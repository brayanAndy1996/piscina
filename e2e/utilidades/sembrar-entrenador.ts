// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { hoyEnLima } from './sembrar-panel';
import { diaDeClase, SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Sembrador de la E2E del panel del entrenador (historia 012, criterio 27; DT-19). Como `sembrar-panel.ts` (011), escribe por SQL, como dueño de las
// tablas, en la base de pruebas (nunca la de desarrollo): una academia propia con nombre único por corrida, dos entrenadores con su cuenta (clave
// inicial igual al DNI y cambio obligatorio), tres clases, tres alumnos con matrícula `VIGENTE` del mes en curso de Lima y una asistencia con su hora.
//   - Ernesto (entrenador de la prueba): c1 hoy de 18:00 a 19:00 y c2 otro día de 19:00 a 20:00.
//   - Beatriz (otro entrenador): c3 hoy de 17:00 a 18:00.
//   - Valentina (menor, con alergia y apoderado): en c1 y c2, con una asistencia en c2.
//   - Diego (adulto, sin alergias): solo en c1.
//   - Camilo (con otra alergia): solo en c3, de Beatriz; no debe verse por ningún lado desde la cuenta de Ernesto.
// Con esto c1 queda con «2 alumnos» y c2 con «1 alumno». No depende de la semilla, del orden de las pruebas ni de la hora a la que corre. Las filas
// respetan las restricciones y la seguridad a nivel de fila: cada escritura corre con `app.academia_id` de la academia nueva, y lo que se lee de
// vuelta filtra por `academia_id` (en la CI el dueño de la base es superusuario y no pasa por RLS).

export interface AlumnoSembrado {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDelPanelDelEntrenador {
  nombreCorto: string;
  nombreAcademia: string;
  entrenador: { dni: string; nombres: string; apellidos: string };
  /** Beatriz, la otra entrenadora (clave inicial igual al DNI, sin cambio obligatorio): tiene a Camilo y no a Valentina. */
  otroEntrenador: { dni: string; nombres: string; apellidos: string };
  /** Valentina: menor, con alergia y apoderado, en c1 y c2, con una asistencia en c2. */
  alumnoConAlergia: AlumnoSembrado;
  /** Su alergia y sus medicamentos, textos únicos de la corrida. */
  alergia: string;
  medicamentos: string;
  contactoDeEmergencia: { nombre: string; telefono: string };
  apoderado: { nombres: string; apellidos: string; telefono: string; dni: string };
  /** Diego: adulto, sin alergias ni enfermedades ni medicamentos, solo en c1. */
  alumnoSinAviso: AlumnoSembrado;
  /** Camilo: alumno de Beatriz. */
  alumnoAjeno: AlumnoSembrado;
  alergiaDelAjeno: string;
  /** Las horas de las clases, como las muestra la web («18:00 a 19:00»). */
  horaDeHoy: string;
  horaDeLaAsistencia: string;
  horaDeLaClaseAjena: string;
  /** El mes de la asistencia sembrada (`AAAA-MM`): el mes en curso, salvo el día 1, que no tiene un día pasado en el mes y usa el anterior. */
  mesEnCurso: string;
  mesDeLaAsistencia: string;
  /** La fecha de la asistencia sembrada (`DD/MM/AAAA`, como la muestra la web) y la hora a la que llegó el alumno. */
  fechaDeLaAsistenciaTexto: string;
  horaDeLlegada: string;
}

const FORMATO_DOS = (n: number) => String(n).padStart(2, '0');
const fechaTexto = (anio: number, mes: number, dia: number) => `${anio}-${FORMATO_DOS(mes)}-${FORMATO_DOS(dia)}`;
const aDiaMesAnio = (fecha: string) => fecha.split('-').reverse().join('/');
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
/** Día de la semana de 1 (lunes) a 7 (domingo) de una fecha de calendario. */
function diaIso(anio: number, mes: number, dia: number): number {
  const js = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return js === 0 ? 7 : js;
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

/**
 * Siembra el escenario y devuelve lo que la prueba necesita. `hoy` (`AAAA-MM-DD` de Lima) solo se cambia para probar el sembrador en un borde del
 * mes; la E2E usa el de hoy.
 */
export async function sembrarPanelDelEntrenador(hoy: string = hoyEnLima()): Promise<DatosDelPanelDelEntrenador> {
  const [anio = 0, mes = 1, diaDeHoy = 1] = hoy.split('-').map(Number);
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  const nombreAcademia = `Academia E2E ${nombreCorto}`;

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const entrenador = { dni: dniUnico(), nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
  const otroEntrenador = { dni: dniUnico(), nombres: 'Beatriz', apellidos: 'Montoya Ríos' };
  const valentina = { dni: dniUnico(), nombres: 'Valentina', apellidos: 'Rojas Medina' };
  const diego = { dni: dniUnico(), nombres: 'Diego', apellidos: 'Paredes Salas' };
  const camilo = { dni: dniUnico(), nombres: 'Camilo', apellidos: 'Zavala Ibáñez' };
  const alergia = `Alergia a la penicilina ${sufijo}`;
  const medicamentos = `Salbutamol ${sufijo}`;
  const alergiaDelAjeno = `Alergia al látex ${sufijo}`;
  const contactoDeEmergencia = { nombre: 'Marta Rojas', telefono: '987654321' };
  const apoderado = { nombres: 'Marta', apellidos: 'Rojas Vega', telefono: '912345678', dni: dniUnico() };

  // Sin un día pasado con clases dentro del mes en curso (el día 1, o el 2 si el 1 fue domingo), la asistencia va en el mes anterior
  // (con su matrícula `FINALIZADA`). La asistencia nunca es de un domingo (038a, criterio 14).
  const diaPasado = diaIso(anio, mes, diaDeHoy - 1) === 7 ? diaDeHoy - 2 : diaDeHoy - 1;
  const asistenciaEnElMesAnterior = diaPasado < 1;
  const [anioAsistencia, mesAsistencia] = asistenciaEnElMesAnterior
    ? mes === 1
      ? [anio - 1, 12]
      : [anio, mes - 1]
    : [anio, mes];
  const quince = diaIso(anioAsistencia, mesAsistencia, 15) === 7 ? 14 : 15;
  const diaAsistencia = asistenciaEnElMesAnterior ? quince : diaPasado;
  const fechaAsistencia = fechaTexto(anioAsistencia, mesAsistencia, diaAsistencia);
  const diaDeHoyIso = diaDeClase(diaIso(anio, mes, diaDeHoy));
  const diaDeLaAsistenciaIso = diaIso(anioAsistencia, mesAsistencia, diaAsistencia);
  const horaDeLlegada = '19:05';

  const hashes = {
    entrenador: await hash(entrenador.dni),
    otroEntrenador: await hash(otroEntrenador.dni),
  };

  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  const ids: Record<'valentina' | 'diego' | 'camilo', string> = { valentina: '', diego: '', camilo: '' };
  try {
    await cliente.query('BEGIN');
    // El dueño de las tablas también pasa por la seguridad a nivel de fila: crear la academia es de la plataforma y el resto es de la academia.
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'INSERT INTO academias (nombre, nombre_corto) VALUES ($1, $2) RETURNING id::text AS id',
      [nombreAcademia, nombreCorto],
    );
    const academiaId = academia.rows[0]?.id;
    if (!academiaId) throw new Error('No se pudo crear la academia de la E2E.');
    await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);

    const usuario = async (datos: typeof entrenador, claveHash: string, debeCambiar: boolean) =>
      (
        await cliente.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, 'ENTRENADOR'::rol_usuario, $5, $6) RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, claveHash, debeCambiar],
        )
      ).rows[0]?.id as string;
    const entrenadorId = await usuario(entrenador, hashes.entrenador, true);
    const otroEntrenadorId = await usuario(otroEntrenador, hashes.otroEntrenador, false);

    const plan = await cliente.query<{ id: string }>(
      `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
       VALUES ($1::uuid, 'Plan E2E 2 veces', 2, 8, 80.00, ARRAY[1,2,3,4,5,6]::smallint[],
               ARRAY['17:00','18:00','19:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
       RETURNING id::text AS id`,
      [academiaId],
    );
    const planId = plan.rows[0]?.id as string;

    const crearClase = async (dia: number, inicio: string, fin: string, entrenadorDeLaClase: string) =>
      (
        await cliente.query<{ id: string }>(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'BASICO', $2, $3::time, $4::time, $5::uuid) RETURNING id::text AS id`,
          [academiaId, dia, inicio, fin, entrenadorDeLaClase],
        )
      ).rows[0]?.id as string;
    const c1 = await crearClase(diaDeHoyIso, '18:00', '19:00', entrenadorId);
    const c2 = await crearClase(diaDeLaAsistenciaIso, '19:00', '20:00', entrenadorId);
    const c3 = await crearClase(diaDeHoyIso, '17:00', '18:00', otroEntrenadorId);

    async function matricular(
      alumnoId: string,
      a: number,
      m: number,
      clases: string[],
      estado: 'VIGENTE' | 'FINALIZADA',
      usadas: number,
    ) {
      const id = (
        await cliente.query<{ id: string }>(
          `INSERT INTO matriculas (academia_id, alumno_id, plan_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                                   es_proporcional, precio_plan, clases_por_mes_plan, monto_calculado, estado)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::date, $7::date, 8, $8, false, 80.00, 8, 80.00, 'VIGENTE')
           RETURNING id::text AS id`,
          [academiaId, alumnoId, planId, a, m, fechaTexto(a, m, 1), fechaTexto(a, m, ultimoDia(a, m)), usadas],
        )
      ).rows[0]?.id as string;
      // Las clases de una matrícula solo cambian mientras está abierta: se agregan antes de finalizarla.
      for (const claseId of clases) {
        await cliente.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, id, claseId]);
      }
      if (estado === 'FINALIZADA') {
        await cliente.query(
          "UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid",
          [academiaId, id],
        );
      }
      return id;
    }

    async function crearAlumno(
      datos: { dni: string; nombres: string; apellidos: string },
      nacimiento: string,
      ficha: { alergias: string | null; medicamentos: string | null },
    ) {
      const alumnoId = (
        await cliente.query<{ id: string }>(
          `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
           VALUES ($1::uuid, $2, $3, $4, $5::date, '999000111', 'BASICO', 'ALUMNO_ACTIVO') RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, nacimiento],
        )
      ).rows[0]?.id as string;
      await cliente.query(
        `INSERT INTO fichas_medicas (academia_id, alumno_id, tipo_sangre, alergias, medicamentos, contacto_emergencia_nombre,
                                     contacto_emergencia_telefono)
         VALUES ($1::uuid, $2::uuid, 'O_POSITIVO'::tipo_sangre, $3, $4, $5, $6)`,
        [
          academiaId,
          alumnoId,
          ficha.alergias,
          ficha.medicamentos,
          contactoDeEmergencia.nombre,
          contactoDeEmergencia.telefono,
        ],
      );
      return alumnoId;
    }

    // Valentina: menor, con alergia y apoderado; en c1 y c2, con una asistencia en c2.
    ids.valentina = await crearAlumno(valentina, '2015-04-10', { alergias: alergia, medicamentos });
    await cliente.query(
      `INSERT INTO apoderados (academia_id, alumno_id, nombres, apellidos, dni, telefono, parentesco)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, 'MADRE')`,
      [academiaId, ids.valentina, apoderado.nombres, apoderado.apellidos, apoderado.dni, apoderado.telefono],
    );
    const matriculaDeValentinaAsistida = asistenciaEnElMesAnterior
      ? await matricular(ids.valentina, anioAsistencia, mesAsistencia, [c2], 'FINALIZADA', 1)
      : null;
    const matriculaDeValentina = await matricular(
      ids.valentina,
      anio,
      mes,
      [c1, c2],
      'VIGENTE',
      asistenciaEnElMesAnterior ? 0 : 1,
    );
    await cliente.query(
      `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                registrado_por, clave_idempotencia, nivel, hora_inicio)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, (($5::date + $6::time) AT TIME ZONE 'America/Lima'),
               (($5::date + $6::time) AT TIME ZONE 'America/Lima'), 'QR', 'PUNTUAL', $7::uuid, $8::uuid,
               (SELECT nivel FROM clases WHERE id = $4::uuid), (SELECT hora_inicio FROM clases WHERE id = $4::uuid))`,
      [
        academiaId,
        ids.valentina,
        matriculaDeValentinaAsistida ?? matriculaDeValentina,
        c2,
        fechaAsistencia,
        horaDeLlegada,
        entrenadorId,
        randomUUID(),
      ],
    );

    // Diego: adulto, sin alergias, enfermedades ni medicamentos (solo tipo de sangre y contacto de emergencia): sin «Aviso médico».
    ids.diego = await crearAlumno(diego, '2000-09-20', { alergias: null, medicamentos: null });
    await matricular(ids.diego, anio, mes, [c1], 'VIGENTE', 0);

    // Camilo: alumno de Beatriz, con su propia alergia.
    ids.camilo = await crearAlumno(camilo, '2012-01-05', { alergias: alergiaDelAjeno, medicamentos: null });
    await matricular(ids.camilo, anio, mes, [c3], 'VIGENTE', 0);

    await cliente.query('COMMIT');
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await cliente.end().catch(() => undefined);
  }

  return {
    nombreCorto,
    nombreAcademia,
    entrenador,
    otroEntrenador,
    alumnoConAlergia: { id: ids.valentina, ...valentina },
    alergia,
    medicamentos,
    contactoDeEmergencia,
    apoderado,
    alumnoSinAviso: { id: ids.diego, ...diego },
    alumnoAjeno: { id: ids.camilo, ...camilo },
    alergiaDelAjeno,
    horaDeHoy: '18:00 a 19:00',
    horaDeLaAsistencia: '19:00 a 20:00',
    horaDeLaClaseAjena: '17:00 a 18:00',
    mesEnCurso: `${anio}-${FORMATO_DOS(mes)}`,
    mesDeLaAsistencia: `${anioAsistencia}-${FORMATO_DOS(mesAsistencia)}`,
    fechaDeLaAsistenciaTexto: aDiaMesAnio(fechaAsistencia),
    horaDeLlegada,
  };
}
