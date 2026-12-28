import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';

// Sembrado de la E2E de la asistencia de los entrenadores (spec 035b, criterio 30): una academia propia con nombre único, una secretaria, dos
// entrenadores con su QR y dos clases seguidas de un lunes (cada una de un entrenador). Escribe por SQL, como dueño, en la base de pruebas; nunca la de
// desarrollo. Las clases quedan creadas «ahora», antes del lunes futuro con el que corre la prueba.

export interface PersonaSembrada {
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDeLaAsistenciaDeEntrenadores {
  nombreCorto: string;
  secretaria: PersonaSembrada;
  /** Dicta de 17:00 a 18:00; reemplaza a Lucía de 18:00 a 19:00. */
  mario: PersonaSembrada & { contenidoQr: string };
  /** Dicta de 18:00 a 19:00 y no llega. */
  lucia: PersonaSembrada;
}

const urlDelDueno = (): string => {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
};

export async function sembrarAsistenciaDeEntrenadores(): Promise<DatosDeLaAsistenciaDeEntrenadores> {
  const nombreCorto = `e2e-${randomBytes(4).toString('hex')}`;
  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const secretaria = { dni: dniUnico(), nombres: 'Rosa', apellidos: 'Quispe Mamani' };
  const mario = { dni: dniUnico(), nombres: 'Mario', apellidos: 'Castro Vega' };
  const lucia = { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Ríos Paz' };
  const token = randomBytes(32).toString('base64url');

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
    academiaId = academia.rows[0]?.id as string;
    await cliente.query('COMMIT');
  } finally {
    await cliente.end().catch(() => undefined);
  }

  const claves = new Map(
    await Promise.all([secretaria, mario, lucia].map(async ({ dni }) => [dni, await hash(dni)] as const)),
  );
  await conLaAcademia(academiaId, async (conexion) => {
    const usuario = async (persona: PersonaSembrada, rol: 'SECRETARIA' | 'ENTRENADOR') => {
      const { rows } = await conexion.query<{ id: string }>(
        `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
         VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, false) RETURNING id::text AS id`,
        [academiaId, persona.dni, persona.nombres, persona.apellidos, rol, claves.get(persona.dni)],
      );
      return rows[0]?.id as string;
    };
    await usuario(secretaria, 'SECRETARIA');
    const marioId = await usuario(mario, 'ENTRENADOR');
    const luciaId = await usuario(lucia, 'ENTRENADOR');
    await conexion.query(
      `INSERT INTO qr_entrenadores (academia_id, entrenador_id, token, generado_en) VALUES ($1::uuid, $2::uuid, $3, now())`,
      [academiaId, marioId, token],
    );
    for (const [inicio, fin, entrenador] of [
      ['17:00', '18:00', marioId],
      ['18:00', '19:00', luciaId],
    ]) {
      await conexion.query(
        `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
         VALUES ($1::uuid, 'BASICO', 1, $2::time, $3::time, $4::uuid)`,
        [academiaId, inicio, fin, entrenador],
      );
    }
  });

  return { nombreCorto, secretaria, mario: { ...mario, contenidoQr: `AQE1:${token}` }, lucia };
}
