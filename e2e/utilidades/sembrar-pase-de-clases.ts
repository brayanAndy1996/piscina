import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { ahoraEnLima, type AhoraEnLima } from './sembrar-asistencia-sin-pago';
import { sqlMatriculaConCobro } from './cobros';
import { sembrarCupos } from './sembrar-cupos';
import { conLaAcademia } from './sembrar-evaluaciones';
import { SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Siembra de la E2E del pase de clases y los avisos (historia 045b, criterio 34). Academia propia por corrida, datos inventados, por SQL y como dueño de las
// tablas en la base de pruebas. No depende del día ni de la hora: hay una clase BASICO de cada hora, de 06:00 a 20:00, de lunes a sábado, y todo se calcula
// con el «ahora» de Lima.
//   - Alumna P (con QR): su matrícula del mes anterior `FINALIZADA` (4 clases, 1 usada: 3 sin usar) y nada del mes en curso. Sale en «Del mes pasado».
//   - Alumna F (con cuenta): 20 clases este mes sin usar y un horario de un solo día a las 12:00, así que le faltan programar. Sale en «Este mes».

const dos = (n: number) => String(n).padStart(2, '0');
export const PRIMERA_HORA = 6;
export const ULTIMA_HORA = 20;
const HORAS = Array.from({ length: ULTIMA_HORA - PRIMERA_HORA + 1 }, (_, i) => `${dos(PRIMERA_HORA + i)}:00`);
const MESES = [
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

export interface Persona {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface Hora {
  /** `AAAA-MM-DD` de Lima. */
  fecha: string;
  hora: number;
}

export interface DatosDelPase {
  nombreCorto: string;
  academiaId: string;
  secretaria: { dni: string; nombres: string; apellidos: string };
  alumnaP: Persona & { contenidoQr: string };
  alumnaF: Persona;
  /** Nombres de los meses en minúscula: el de las clases que sobraron y el en curso. */
  mesAnterior: string;
  mesEnCurso: string;
  /** El último día del mes en curso: `AAAA-MM-DD`, `DD/MM/AAAA` y su número. */
  finDelMes: { fecha: string; texto: string; dia: number };
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

const fechaDe = (anio: number, mes: number, dia: number) => `${anio}-${dos(mes)}-${dos(dia)}`;
/** 1 lunes a 7 domingo. */
const diaIso = (fecha: string) => ((new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const ultimoDiaDe = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** La primera clase de lo que queda del mes que empieza con margen para agendarla antes, o `null` (el último día, ya de noche). */
export function proximaClase(ahora: AhoraEnLima = ahoraEnLima()): Hora | null {
  const ultimo = ultimoDiaDe(ahora.anio, ahora.mes);
  for (let dia = ahora.dia; dia <= ultimo; dia += 1) {
    const fecha = fechaDe(ahora.anio, ahora.mes, dia);
    if (diaIso(fecha) === 7) continue;
    // Hoy, la hora que empieza después de la siguiente media hora como mínimo.
    const desde = dia === ahora.dia ? Math.max(PRIMERA_HORA, ahora.hora + (ahora.minuto < 30 ? 1 : 2)) : 10;
    if (desde <= ULTIMA_HORA) return { fecha, hora: desde };
  }
  return null;
}

/** La hora de la clase en curso (con margen para escanear dentro de ella), o `null`: domingo, de noche o en los últimos minutos de la hora. */
export function claseEnCurso(ahora: AhoraEnLima = ahoraEnLima()): Hora | null {
  const fecha = fechaDe(ahora.anio, ahora.mes, ahora.dia);
  if (diaIso(fecha) === 7 || ahora.hora < PRIMERA_HORA || ahora.hora > ULTIMA_HORA || ahora.minuto >= 58) return null;
  return { fecha, hora: ahora.hora };
}

/** La última clase de este mes que ya terminó, o `null` (el primer día, antes de que termine la primera). */
export function ultimaClaseTerminada(ahora: AhoraEnLima = ahoraEnLima()): Hora | null {
  for (let dia = ahora.dia; dia >= 1; dia -= 1) {
    const fecha = fechaDe(ahora.anio, ahora.mes, dia);
    if (diaIso(fecha) === 7) continue;
    const hora = dia === ahora.dia ? Math.min(ULTIMA_HORA, ahora.hora - 1) : ULTIMA_HORA;
    if (hora >= PRIMERA_HORA) return { fecha, hora };
  }
  return null;
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarPaseDeClases(): Promise<DatosDelPase> {
  const nombreCorto = `e2e-${randomBytes(4).toString('hex')}`;
  const ahora = ahoraEnLima();
  const [anioAnterior, mesAnterior] = ahora.mes === 1 ? [ahora.anio - 1, 12] : [ahora.anio, ahora.mes - 1];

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
  const token = randomBytes(32).toString('base64url');
  const alumnaP = {
    id: randomUUID(),
    dni: dniUnico(),
    nombres: 'Daniela',
    apellidos: 'Vargas Paredes',
    contenidoQr: `AQ1:${token}`,
  };
  const alumnaF = { id: randomUUID(), dni: dniUnico(), nombres: 'Valeria', apellidos: 'Chávez Ríos' };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
    alumnaF: await hash(alumnaF.dni),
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

  // El horario de F es un solo día a las 12:00, que no es hoy.
  const diaDelHorario = diaIso(fechaDe(ahora.anio, ahora.mes, ahora.dia)) === 1 ? 2 : 1;

  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO',
      claveHash: string,
    ) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, $7) RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash, rol !== 'ENTRENADOR'],
        )
      ).rows[0]?.id as string;
    await usuario(administrador, 'ADMIN', hashes.administrador);
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador);
    const cuentaF = await usuario(alumnaF, 'ALUMNO', hashes.alumnaF);

    await sembrarCupos(tx, academiaId, HORAS);
    await tx.query(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       SELECT $1::uuid, 'BASICO', d, h::time, h::time + INTERVAL '1 hour', $3::uuid
         FROM generate_series(1, 6) AS d, unnest($2::text[]) AS h`,
      [academiaId, HORAS, entrenadorId],
    );
    const planId = (
      await tx.query<{ id: string }>(
        `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
         VALUES ($1::uuid, 'Plan E2E del pase', 1, 20, 200.00, ARRAY[1,2,3,4,5,6]::smallint[], $2::time(0)[], ARRAY['BASICO']::nivel_natacion[])
         RETURNING id::text AS id`,
        [academiaId, HORAS],
      )
    ).rows[0]?.id as string;

    const alumna = async (persona: Persona, qr: string | null, usuarioId: string | null) => {
      await tx.query(
        `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1995-03-20'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $6::uuid, $7,
                 CASE WHEN $7::text IS NULL THEN NULL ELSE now() END)`,
        [persona.id, academiaId, persona.dni, persona.nombres, persona.apellidos, usuarioId, qr],
      );
    };
    const matricula = async (alumnoId: string, anio: number, mes: number, total: number, usadas: number) => {
      const id = (
        await tx.query<{ id: string }>(
          sqlMatriculaConCobro({
            academia: '$1',
            alumno: '$2',
            plan: '$3',
            anio: '$4',
            mes: '$5',
            inicio: '$6',
            fin: '$7',
            clasesTotales: '$8',
            clasesUsadas: '$9',
            monto: '200',
            estado: "'VIGENTE'",
          }),
          [
            academiaId,
            alumnoId,
            planId,
            anio,
            mes,
            fechaDe(anio, mes, 1),
            fechaDe(anio, mes, ultimoDiaDe(anio, mes)),
            total,
            usadas,
          ],
        )
      ).rows[0]?.id as string;
      return id;
    };

    await alumna(alumnaP, token, null);
    const anterior = await matricula(alumnaP.id, anioAnterior, mesAnterior, 4, 1);
    const claseDeOrigen = (
      await tx.query<{ id: string }>(
        `SELECT id::text AS id FROM clases WHERE academia_id = $1::uuid AND dia_semana = 1 AND hora_inicio = '12:00'::time`,
        [academiaId],
      )
    ).rows[0]?.id as string;
    await tx.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, anterior, claseDeOrigen]);
    await tx.query("UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid", [
      academiaId,
      anterior,
    ]);

    await alumna(alumnaF, null, cuentaF);
    const enCurso = await matricula(alumnaF.id, ahora.anio, ahora.mes, 20, 0);
    await tx.query(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       VALUES ($1::uuid, $2::uuid, $3, '12:00'::time, 'BASICO'::nivel_natacion)`,
      [academiaId, enCurso, diaDelHorario],
    );
  });

  const fin = fechaDe(ahora.anio, ahora.mes, ultimoDiaDe(ahora.anio, ahora.mes));
  return {
    nombreCorto,
    academiaId,
    secretaria,
    alumnaP,
    alumnaF,
    mesAnterior: MESES[mesAnterior - 1] as string,
    mesEnCurso: MESES[ahora.mes - 1] as string,
    finDelMes: { fecha: fin, texto: fin.split('-').reverse().join('/'), dia: ultimoDiaDe(ahora.anio, ahora.mes) },
  };
}

/**
 * El reloj de la E2E es el del sistema y la agenda solo admite clases que no empezaron: para marcarla hoy mismo, la agendada de `alumnoId` se traslada a
 * `destino` (la clase en curso o una ya terminada), como si hubiera llegado su hora. Si no hay ninguna agendada (no quedaba clase por delante en el mes),
 * se siembra una. Una agendada no cambia de clase ni de fecha (la base lo impide): como haría recepción, se cancela y se agenda otra, como dueño.
 */
export async function trasladarLaAgendada(academiaId: string, alumnoId: string, destino: Hora): Promise<void> {
  await conLaAcademia(academiaId, async (tx) => {
    await tx.query(
      `UPDATE recuperaciones_agendadas
          SET estado = 'CANCELADA', cancelada_por = agendada_por, cancelada_en = agendada_en, motivo_cancelacion = 'Se cambió de hora', actualizado_en = now()
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND estado = 'AGENDADA'`,
      [academiaId, alumnoId],
    );
    const sembrada = await tx.query<{ id: string }>(
      `INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en,
                                             clave_idempotencia, actualizado_en)
       SELECT gen_random_uuid(), h.academia_id, h.id, h.alumno_id, c.id, $3::date, 'AGENDADA', h.autorizado_por, h.autorizado_en, gen_random_uuid(), now()
         FROM clases_recuperables h
         JOIN clases c ON c.academia_id = h.academia_id AND c.dia_semana = $4 AND c.hora_inicio = $5::time
        WHERE h.academia_id = $1::uuid AND h.alumno_id = $2::uuid AND h.estado = 'VIGENTE'
       RETURNING id::text AS id`,
      [academiaId, alumnoId, destino.fecha, diaIso(destino.fecha), `${dos(destino.hora)}:00`],
    );
    if (sembrada.rows.length !== 1) throw new Error(`No se pudo agendar el ${destino.fecha} a las ${destino.hora}.`);
  });
}
