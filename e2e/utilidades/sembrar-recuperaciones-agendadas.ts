// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración. No cambia lo que comprueban las pruebas.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases se siembran sin aforo y la academia recibe el cupo de sus horas.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 21; D-43 punto 20): F solo tiene pagado el mes anterior y desde el día 16 su cuenta se bloquearía: se le suma un mes futuro pagado (nunca el de mañana). No cambia lo que comprueban las pruebas.
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { sembrarCupos } from './sembrar-cupos';
import { hoyEnLima } from './sembrar-panel';
import { sqlMatriculaConCobro } from './cobros';
import { pagarUnMesFuturo } from './mes-futuro';
import { fueraDeDomingo, SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Sembrador de la E2E de las recuperaciones agendadas (historia 018b, criterio 40). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de desarrollo) y no depende de la semilla ni de la hora a la que corre: una academia propia con nombre único por
// corrida, todo calculado con el día de hoy de Lima (el reloj del sistema es el de la API: las E2E no fijan la hora). Datos inventados.
//   - Un administrador y una secretaria (clave inicial igual al DNI y cambio obligatorio) y un entrenador.
//   - Una clase base del martes de las 08:00 (BASICO) a la que están ligadas las matrículas de origen de los dos alumnos (solo para que existan: nadie las usa) y un plan que las admite.
//   - Escenario 1, agendar: la clase de MAÑANA (el día de la semana de mañana, a las 17:00 de 17:00 a 18:00, BASICO, cupo 20 en su hora) y el alumno F con su matrícula del MES ANTERIOR `FINALIZADA` (4 clases, 1 usada) y una habilitación `VIGENTE` de 2 clases hasta el último día
//     del mes de mañana (sembrada a mano, sin auditoría). F no tiene matrícula del mes de mañana (su único mes pagado además del anterior es el de dentro de dos meses, 043a): es `ALUMNO_VENCIDO` (DR-8), tiene su cuenta de `ALUMNO` (clave inicial igual al DNI) y la secretaria le agenda la clase de mañana con la oferta.
//   - Escenario 2, registro posterior: la clase de AYER (el día de la semana de ayer, de 10:00 a 11:00, BASICO, cupo 20 en su hora) y el alumno G, con su matrícula del mes anterior `FINALIZADA`, una habilitación `VIGENTE` de 2 clases hasta el último día del mes en curso y una agendada
//     `AGENDADA` de ayer en esa clase, sembrada el primer día del mes, ya terminada y sin asistencia. El día 1 de cada mes ayer es del mes anterior y el registro posterior solo vale en el mes en curso: ese día no hay escenario 2 (`ayer` es `null`).
// Cada escritura corre con `app.academia_id` de la academia y lo que se lee de vuelta filtra por `academia_id`.

export interface PersonaDeLaAgenda {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDeLasRecuperacionesAgendadas {
  nombreCorto: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  entrenador: { dni: string; nombres: string; apellidos: string };
  /** El alumno del escenario 1: la secretaria le agenda la clase de mañana y él la ve en su panel. */
  alumnoF: PersonaDeLaAgenda;
  /** La clase de mañana, como la dice la web. */
  agenda: {
    /** `AAAA-MM-DD` de mañana. */
    fecha: string;
    nombreDelDia: string;
    /** `D/M` sin ceros. */
    diaMes: string;
    horaInicio: string;
    horaFin: string;
    /** `<día> D/M de 17:00 a 18:00`: lo que muestran la ficha y el panel. */
    texto: string;
    /** Los cupos de la clase ese día antes de agendar. */
    cupos: number;
  };
  /** El mes de origen de la habilitación de F: `noviembre de 2026`. */
  mesDeOrigen: string;
  /** El escenario 2; `null` si ayer fue del mes anterior. */
  ayer: {
    alumnoG: PersonaDeLaAgenda;
    /** `AAAA-MM-DD` de ayer. */
    fecha: string;
    horaDeLlegada: string;
    horaInicio: string;
    horaFin: string;
  } | null;
}

const dos = (n: number) => String(n).padStart(2, '0');
const NOMBRES_DE_LOS_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const;
const NOMBRES_DE_LOS_MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

const partes = (fecha: string): [number, number, number] => {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return [anio, mes, dia];
};
const aTexto = (anio: number, mes: number, dia: number): string => `${anio}-${dos(mes)}-${dos(dia)}`;
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
/** Suma `dias` a una fecha de calendario `AAAA-MM-DD`. */
export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = partes(fecha);
  const instante = new Date(Date.UTC(anio, mes - 1, dia + dias));
  return aTexto(instante.getUTCFullYear(), instante.getUTCMonth() + 1, instante.getUTCDate());
}
/** Día de la semana de 1 (lunes) a 7 (domingo). */
export function diaIso(fecha: string): number {
  const [anio, mes, dia] = partes(fecha);
  const js = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return js === 0 ? 7 : js;
}
const nombreDelDia = (fecha: string): string => NOMBRES_DE_LOS_DIAS[diaIso(fecha) % 7] as string;
const diaMes = (fecha: string): string => {
  const [, mes, dia] = partes(fecha);
  return `${dia}/${mes}`;
};
const mesDe = (fecha: string): string => fecha.slice(0, 7);
/** El mes anterior a `fecha`: año y número de mes. */
function mesAnteriorA(fecha: string): [number, number] {
  const [anio, mes] = partes(fecha);
  const instante = new Date(Date.UTC(anio, mes - 2, 1));
  return [instante.getUTCFullYear(), instante.getUTCMonth() + 1];
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. `hoy` (`AAAA-MM-DD` de Lima) solo se cambia para probar el sembrador en un borde del mes. */
export async function sembrarRecuperacionesAgendadas(
  hoy: string = hoyEnLima(),
): Promise<DatosDeLasRecuperacionesAgendadas> {
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  // Sin domingos (038a, criterio 14): «mañana» y «ayer» se corren un día si caen en domingo.
  const manana = fueraDeDomingo(sumarDias(hoy, 1), 1);
  const ayer = fueraDeDomingo(sumarDias(hoy, -1), -1);
  const hayAyer = mesDe(ayer) === mesDe(hoy);
  const [anioDeManana = 0, mesDeManana = 1] = partes(manana);
  const [anioDeHoy = 0, mesDeHoy = 1] = partes(hoy);
  const limiteDeF = aTexto(anioDeManana, mesDeManana, ultimoDia(anioDeManana, mesDeManana));
  const limiteDeG = aTexto(anioDeHoy, mesDeHoy, ultimoDia(anioDeHoy, mesDeHoy));
  const [anioDeOrigen, mesDeOrigen] = mesAnteriorA(hoy);
  const primeroDelMes = new Date(Date.UTC(anioDeHoy, mesDeHoy - 1, 1, 5)).toISOString();

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const administrador = { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' };
  const secretaria = { dni: dniUnico(), nombres: 'Rocío', apellidos: 'Mendoza Paredes' };
  const entrenador = { dni: dniUnico(), nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
  const alumnoF = { dni: dniUnico(), nombres: 'Fernanda', apellidos: 'Ccori Huamán' };
  const alumnoG = { dni: dniUnico(), nombres: 'Mateo', apellidos: 'Zevallos Rojas' };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
    alumnoF: await hash(alumnoF.dni),
    alumnoG: await hash(alumnoG.dni),
  };

  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  let academiaId: string;
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'INSERT INTO academias (nombre, nombre_corto) VALUES ($1, $2) RETURNING id::text AS id',
      [`Academia E2E ${nombreCorto}`, nombreCorto],
    );
    const id = academia.rows[0]?.id;
    if (!id) throw new Error('No se pudo crear la academia de la E2E.');
    academiaId = id;
    await cliente.query('COMMIT');
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await cliente.end().catch(() => undefined);
  }

  const alumnoFId = randomUUID();
  const alumnoGId = randomUUID();
  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO',
      claveHash: string,
      debeCambiar: boolean,
    ) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, $7) RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash, debeCambiar],
        )
      ).rows[0]?.id as string;
    await usuario(administrador, 'ADMIN', hashes.administrador, true);
    const secretariaId = await usuario(secretaria, 'SECRETARIA', hashes.secretaria, true);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador, false);

    await sembrarCupos(tx, academiaId, ['08:00', '10:00', '17:00']);
    const planId = (
      await tx.query<{ id: string }>(
        `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
         VALUES ($1::uuid, 'Plan E2E de recuperaciones agendadas', 1, 4, 40.00, ARRAY[2]::smallint[], ARRAY['08:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
         RETURNING id::text AS id`,
        [academiaId],
      )
    ).rows[0]?.id as string;
    const clase = async (dia: number, horaInicio: string, horaFin: string) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'BASICO', $2, $3::time(0), $4::time(0), $5::uuid) RETURNING id::text AS id`,
          [academiaId, dia, horaInicio, horaFin, entrenadorId],
        )
      ).rows[0]?.id as string;
    const claseBaseId = await clase(2, '08:00', '09:00');
    await clase(diaIso(manana), '17:00', '18:00');

    const alumno = async (
      id: string,
      datos: { dni: string; nombres: string; apellidos: string },
      claveHash: string,
      usadas: number,
    ) => {
      const usuarioId = await usuario(datos, 'ALUMNO', claveHash, true);
      await tx.query(
        `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_VENCIDO', $6::uuid)`,
        [id, academiaId, datos.dni, datos.nombres, datos.apellidos, usuarioId],
      );
      // La matrícula del mes anterior se crea abierta, con su clase, y se finaliza (las clases solo cambian mientras está abierta).
      const matriculaId = (
        await tx.query<{ id: string }>(
          `${sqlMatriculaConCobro({
            academia: '$1',
            alumno: '$2',
            plan: '$3',
            anio: '$4',
            mes: '$5',
            inicio: '$6',
            fin: '$7',
            clasesTotales: '4',
            clasesUsadas: '$8',
            monto: '40.00',
            estado: "'VIGENTE'",
          })}`,
          [
            academiaId,
            id,
            planId,
            anioDeOrigen,
            mesDeOrigen,
            aTexto(anioDeOrigen, mesDeOrigen, 1),
            aTexto(anioDeOrigen, mesDeOrigen, ultimoDia(anioDeOrigen, mesDeOrigen)),
            usadas,
          ],
        )
      ).rows[0]?.id as string;
      await tx.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, matriculaId, claseBaseId]);
      await tx.query("UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid", [
        academiaId,
        matriculaId,
      ]);
      return matriculaId;
    };
    const habilitacion = async (alumnoId: string, matriculaId: string, fechaLimite: string, autorizadoEn: string) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO clases_recuperables (academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado,
                                            autorizado_por, autorizado_en, clave_idempotencia, actualizado_en)
           VALUES ($1::uuid, $2::uuid, $3::uuid, 2, 0, $4::date, 'Cierre de la piscina por mantenimiento', 'VIGENTE',
                   (SELECT id FROM usuarios WHERE academia_id = $1::uuid AND rol = 'ADMIN'::rol_usuario LIMIT 1), $5::timestamptz, gen_random_uuid(), $5::timestamptz)
           RETURNING id::text AS id`,
          [academiaId, alumnoId, matriculaId, fechaLimite, autorizadoEn],
        )
      ).rows[0]?.id as string;

    // Escenario 1: F con su habilitación y la clase de mañana; la agenda la hace la secretaria por la web.
    const matriculaDeF = await alumno(alumnoFId, alumnoF, hashes.alumnoF, 1);
    await habilitacion(alumnoFId, matriculaDeF, limiteDeF, new Date().toISOString());

    // Escenario 2: G con su habilitación y su agendada de ayer, ya terminada y sin asistencia.
    if (hayAyer) {
      const claseDeAyerId = await clase(diaIso(ayer), '10:00', '11:00');
      const matriculaDeG = await alumno(alumnoGId, alumnoG, hashes.alumnoG, 2);
      const habilitacionDeG = await habilitacion(alumnoGId, matriculaDeG, limiteDeG, primeroDelMes);
      await tx.query(
        `INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, asistencia_id, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, 'AGENDADA'::estado_recuperacion_agendada, NULL, $6::uuid, $7::timestamptz, gen_random_uuid(), $7::timestamptz)`,
        [academiaId, habilitacionDeG, alumnoGId, claseDeAyerId, ayer, secretariaId, primeroDelMes],
      );
    }
  });
  // F entra a su panel: con solo el mes anterior pagado quedaría bloqueada desde el día 16 (043a).
  await pagarUnMesFuturo(academiaId, alumnoFId);

  return {
    nombreCorto,
    academiaId,
    administrador,
    secretaria,
    entrenador,
    alumnoF: { id: alumnoFId, ...alumnoF },
    agenda: {
      fecha: manana,
      nombreDelDia: nombreDelDia(manana),
      diaMes: diaMes(manana),
      horaInicio: '17:00',
      horaFin: '18:00',
      texto: `${nombreDelDia(manana)} ${diaMes(manana)} de 17:00 a 18:00`,
      cupos: 20,
    },
    mesDeOrigen: `${NOMBRES_DE_LOS_MESES[mesDeOrigen - 1]} de ${anioDeOrigen}`,
    ayer: hayAyer
      ? {
          alumnoG: { id: alumnoGId, ...alumnoG },
          fecha: ayer,
          horaDeLlegada: '10:05',
          horaInicio: '10:00',
          horaFin: '11:00',
        }
      : null,
  };
}

export interface EstadoDeLasRecuperacionesAgendadas {
  /** Las agendadas de la academia, por fecha: la fecha, las horas de su clase, su estado y si ya tiene su asistencia. */
  agendadas: {
    alumno_id: string;
    fecha: string;
    hora_inicio: string;
    hora_fin: string;
    estado: string;
    con_asistencia: boolean;
  }[];
  /** Las habilitaciones por alumno: `cantidad` y `usadas`. */
  habilitaciones: { alumno_id: string; cantidad: number; usadas: number }[];
  /** Las acciones de auditoría de la agenda y del registro posterior, en orden. */
  auditoria: string[];
  asistencias: { tipo: string; fecha: string; registro_posterior: boolean; motivo: string | null; alumno_id: string }[];
}

/** Lo que la prueba comprueba en la base. Todo filtrado por `academia_id`. */
export async function leerEstadoDeLasRecuperacionesAgendadas(
  academiaId: string,
): Promise<EstadoDeLasRecuperacionesAgendadas> {
  return conLaAcademia(academiaId, async (tx) => {
    const agendadas = await tx.query<EstadoDeLasRecuperacionesAgendadas['agendadas'][number]>(
      `SELECT r.alumno_id::text AS alumno_id, to_char(r.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
              to_char(c.hora_fin, 'HH24:MI') AS hora_fin, r.estado::text AS estado, (r.asistencia_id IS NOT NULL) AS con_asistencia
         FROM recuperaciones_agendadas r JOIN clases c ON c.id = r.clase_id AND c.academia_id = r.academia_id
        WHERE r.academia_id = $1::uuid ORDER BY r.fecha, c.hora_inicio`,
      [academiaId],
    );
    const habilitaciones = await tx.query<EstadoDeLasRecuperacionesAgendadas['habilitaciones'][number]>(
      `SELECT alumno_id::text AS alumno_id, cantidad::int AS cantidad, usadas::int AS usadas
         FROM clases_recuperables WHERE academia_id = $1::uuid ORDER BY autorizado_en, id`,
      [academiaId],
    );
    const auditoria = await tx.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND (accion LIKE 'RECUPERACION_AGENDADA%' OR accion = 'ASISTENCIA_POSTERIOR_REGISTRADA') ORDER BY fecha_hora, id`,
      [academiaId],
    );
    const asistencias = await tx.query<EstadoDeLasRecuperacionesAgendadas['asistencias'][number]>(
      `SELECT tipo::text AS tipo, to_char(fecha, 'YYYY-MM-DD') AS fecha, registro_posterior, motivo, alumno_id::text AS alumno_id
         FROM asistencias WHERE academia_id = $1::uuid ORDER BY fecha, registrado_en`,
      [academiaId],
    );
    return {
      agendadas: agendadas.rows,
      habilitaciones: habilitaciones.rows,
      auditoria: auditoria.rows.map((fila) => fila.accion),
      asistencias: asistencias.rows,
    };
  });
}
