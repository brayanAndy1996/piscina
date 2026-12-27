import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { ahoraEnLima, type AhoraEnLima } from './sembrar-asistencia-sin-pago';
import { sqlMatriculaConCobro } from './cobros';
import { sembrarCupos } from './sembrar-cupos';
import { conLaAcademia } from './sembrar-evaluaciones';

// Siembra de la E2E de las clases extra (historia 045a, criterio 24). Academia propia por corrida, datos inventados, por SQL y como dueño de las tablas en la base
// de pruebas. No depende del día ni de la hora: hay una clase BASICO de cada hora, de 06:00 a 21:00, de lunes a sábado, y todo se calcula con el «ahora» de Lima.
//   - Alumna A (con cuenta): 20 clases este mes, sin usar; su horario es un solo día a las 12:00. La secretaria le asigna extras desde la web.
//   - Alumna B (con QR): 20 clases este mes, sin usar, y dos clases extra sembradas en horas en curso o ya terminadas, para marcarlas. `marcas` es `null` si el mes aún no tiene dos horas terminadas
//     (el día 1 antes de las 08:00, o si es domingo y el día 2 antes de las 08:00): no habría nada que marcar.

const dos = (n: number) => String(n).padStart(2, '0');
const PRIMERA_HORA = 6;
const ULTIMA_HORA = 20;
const HORAS = Array.from({ length: ULTIMA_HORA - PRIMERA_HORA + 1 }, (_, i) => `${dos(PRIMERA_HORA + i)}:00`);
export const CLASES_DEL_PLAN = 20;

export interface PersonaDeLasExtras {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface Marca {
  /** `AAAA-MM-DD` de Lima. */
  fecha: string;
  hora: number;
}

export interface DatosDeLasClasesExtra {
  nombreCorto: string;
  academiaId: string;
  secretaria: { dni: string; nombres: string; apellidos: string };
  alumnaA: PersonaDeLasExtras;
  alumnaB: PersonaDeLasExtras & { contenidoQr: string };
  /** Las dos extras sembradas de B; la primera puede estar en curso. */
  marcas: readonly [Marca, Marca] | null;
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

const fechaDe = (anio: number, mes: number, dia: number) => `${anio}-${dos(mes)}-${dos(dia)}`;
/** 1 lunes a 7 domingo. */
const diaIso = (anio: number, mes: number, dia: number) =>
  ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1;
const ultimoDiaDe = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** La hora de la clase en curso con margen para escanear dentro de ella, o `null`. */
export function horaEnCurso(ahora: AhoraEnLima): number | null {
  return ahora.diaSemana !== 7 && ahora.hora >= PRIMERA_HORA && ahora.hora <= ULTIMA_HORA && ahora.minuto < 50
    ? ahora.hora
    : null;
}

/** Las horas de hoy cuya clase ya terminó, de la primera a la última. */
function horasTerminadasHoy(ahora: AhoraEnLima): number[] {
  if (ahora.diaSemana === 7) return [];
  const horas: number[] = [];
  for (let hora = PRIMERA_HORA; hora <= ULTIMA_HORA && hora < ahora.hora; hora += 1) horas.push(hora);
  return horas;
}

/** El último día de este mes anterior a hoy con clases (no domingo), o `null`. */
function diaPasado(ahora: AhoraEnLima): string | null {
  for (let dia = ahora.dia - 1; dia >= 1; dia -= 1) {
    if (diaIso(ahora.anio, ahora.mes, dia) !== 7) return fechaDe(ahora.anio, ahora.mes, dia);
  }
  return null;
}

function elegirMarcas(ahora: AhoraEnLima): readonly [Marca, Marca] | null {
  const hoy = fechaDe(ahora.anio, ahora.mes, ahora.dia);
  const terminadas = horasTerminadasHoy(ahora);
  const enCurso = horaEnCurso(ahora);
  const [penultima, ultima] = [terminadas.at(-2), terminadas.at(-1)];
  if (enCurso !== null && ultima !== undefined) {
    return [
      { fecha: hoy, hora: enCurso },
      { fecha: hoy, hora: ultima },
    ];
  }
  if (penultima !== undefined && ultima !== undefined) {
    return [
      { fecha: hoy, hora: penultima },
      { fecha: hoy, hora: ultima },
    ];
  }
  const pasado = diaPasado(ahora);
  return pasado === null
    ? null
    : [
        { fecha: pasado, hora: 10 },
        { fecha: pasado, hora: 11 },
      ];
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarClasesExtra(): Promise<DatosDeLasClasesExtra> {
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  const ahora = ahoraEnLima();
  const marcas = elegirMarcas(ahora);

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
  const alumnaA = { id: randomUUID(), dni: dniUnico(), nombres: 'Valeria', apellidos: 'Chávez Ríos' };
  const token = randomBytes(32).toString('base64url');
  const alumnaB = {
    id: randomUUID(),
    dni: dniUnico(),
    nombres: 'Camila',
    apellidos: 'Torres Lazo',
    contenidoQr: `AQ1:${token}`,
  };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
    alumnaA: await hash(alumnaA.dni),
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

  // El horario de cada una es un día que no es hoy ni el de las marcas, a las 12:00.
  const ocupados = new Set([
    ahora.diaSemana,
    ...(marcas ?? []).map(({ fecha }) => {
      const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
      return diaIso(anio, mes, dia);
    }),
  ]);
  const diaDelHorario = [1, 2, 3, 4, 5, 6].find((dia) => !ocupados.has(dia)) ?? 1;
  const inicioDelMes = fechaDe(ahora.anio, ahora.mes, 1);
  const finDelMes = fechaDe(ahora.anio, ahora.mes, ultimoDiaDe(ahora.anio, ahora.mes));
  const creadaEn = `${inicioDelMes}T00:00:00-05:00`;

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
    const secretariaId = await usuario(secretaria, 'SECRETARIA', hashes.secretaria);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador);
    const cuentaA = await usuario(alumnaA, 'ALUMNO', hashes.alumnaA);

    await sembrarCupos(tx, academiaId, HORAS);
    const clases = await tx.query<{ id: string; dia: number; hora: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       SELECT $1::uuid, 'BASICO', d, h::time, h::time + INTERVAL '1 hour', $3::uuid
         FROM generate_series(1, 6) AS d, unnest($2::text[]) AS h
       RETURNING id::text AS id, dia_semana::int AS dia, to_char(hora_inicio, 'HH24:MI') AS hora`,
      [academiaId, HORAS, entrenadorId],
    );
    const plan = await tx.query<{ id: string }>(
      `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
       VALUES ($1::uuid, 'Plan E2E de ${CLASES_DEL_PLAN} clases', 1, ${CLASES_DEL_PLAN}, 400.00, ARRAY[1,2,3,4,5,6]::smallint[], $2::time(0)[],
               ARRAY['BASICO']::nivel_natacion[])
       RETURNING id::text AS id`,
      [academiaId, HORAS],
    );

    const alumna = async (persona: PersonaDeLasExtras, qr: string | null, usuarioId: string | null) => {
      await tx.query(
        `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1995-03-20'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $6::uuid, $7, $8::timestamptz)`,
        [
          persona.id,
          academiaId,
          persona.dni,
          persona.nombres,
          persona.apellidos,
          usuarioId,
          qr,
          qr === null ? null : creadaEn,
        ],
      );
      const matricula = await tx.query<{ id: string }>(
        sqlMatriculaConCobro({
          academia: '$1',
          alumno: '$2',
          plan: '$3',
          anio: '$4',
          mes: '$5',
          inicio: '$6',
          fin: '$7',
          clasesTotales: String(CLASES_DEL_PLAN),
          clasesUsadas: '0',
          monto: '400',
          estado: "'VIGENTE'",
          creadaEn: '$8',
        }),
        [academiaId, persona.id, plan.rows[0]?.id, ahora.anio, ahora.mes, inicioDelMes, finDelMes, creadaEn],
      );
      const matriculaId = matricula.rows[0]?.id as string;
      await tx.query(
        `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
         VALUES ($1::uuid, $2::uuid, $3, '12:00'::time, 'BASICO'::nivel_natacion)`,
        [academiaId, matriculaId, diaDelHorario],
      );
      return matriculaId;
    };
    await alumna(alumnaA, null, cuentaA);
    const matriculaB = await alumna(alumnaB, token, null);

    for (const { fecha, hora } of marcas ?? []) {
      const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
      const clase = clases.rows.find((una) => una.dia === diaIso(anio, mes, dia) && una.hora === `${dos(hora)}:00`);
      if (!clase) throw new Error(`No hay clase sembrada el ${fecha} a las ${hora}.`);
      await tx.query(
        `INSERT INTO recuperaciones_agendadas (id, academia_id, matricula_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, 'AGENDADA', $6::uuid, $7::timestamptz, gen_random_uuid(), $7::timestamptz)`,
        [academiaId, matriculaB, alumnaB.id, clase.id, fecha, secretariaId, creadaEn],
      );
    }
  });

  return { nombreCorto, academiaId, secretaria, alumnaA, alumnaB, marcas };
}

/**
 * Sin dos horas por delante en lo que queda del mes (su último día, ya de noche) la web no puede asignar dos: se le siembran a A dos extras el último día con clases, a las 19:00 y a las 20:00, para que
 * su panel se pueda probar igual.
 */
export async function sembrarDosExtrasDeA(datos: DatosDeLasClasesExtra): Promise<void> {
  const ahora = ahoraEnLima();
  let dia = ultimoDiaDe(ahora.anio, ahora.mes);
  while (diaIso(ahora.anio, ahora.mes, dia) === 7) dia -= 1;
  const fecha = fechaDe(ahora.anio, ahora.mes, dia);
  await conLaAcademia(datos.academiaId, async (tx) => {
    await tx.query(
      `INSERT INTO recuperaciones_agendadas (id, academia_id, matricula_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
       SELECT gen_random_uuid(), m.academia_id, m.id, m.alumno_id, c.id, $3::date, 'AGENDADA', u.id, m.creado_en, gen_random_uuid(), m.creado_en
         FROM matriculas m
         JOIN clases c ON c.academia_id = m.academia_id AND c.dia_semana = $4 AND c.hora_inicio IN ('19:00'::time, '20:00'::time)
         JOIN usuarios u ON u.academia_id = m.academia_id AND u.dni = $5
        WHERE m.academia_id = $1::uuid AND m.alumno_id = $2::uuid`,
      [datos.academiaId, datos.alumnaA.id, fecha, diaIso(ahora.anio, ahora.mes, dia), datos.secretaria.dni],
    );
  });
}
