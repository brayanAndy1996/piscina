// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { sembrarCupos } from './sembrar-cupos';
import { conLaAcademia } from './sembrar-evaluaciones';

// Sembrador de la E2E del criterio 51 (038c). Una academia propia por corrida, en la base de pruebas, con un administrador, una secretaria y un
// entrenador (clave inicial igual al DNI), dos planes de nivel básico (3 y 2 veces por semana) con todas las horas de 06:00 a 20:00 y cupo en cada una.
// No tiene NINGUNA clase: el horario que se elija queda «sin entrenador asignado» hasta que el administrador cree la suya.

const HORAS = Array.from({ length: 15 }, (_, i) => `${String(6 + i).padStart(2, '0')}:00`);

export interface Cuenta {
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDe038c {
  nombreCorto: string;
  academiaId: string;
  administrador: Cuenta;
  secretaria: Cuenta;
  entrenador: Cuenta;
  planDeTres: string;
  planDeDos: string;
}

export async function sembrarInscripcion038c(): Promise<DatosDe038c> {
  const nombreCorto = `e2e-${randomBytes(4).toString('hex')}`;
  const dnis = new Set<string>();
  const cuenta = (nombres: string, apellidos: string): Cuenta => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return { dni, nombres, apellidos };
  };
  const administrador = cuenta('Ana', 'Castillo Vega');
  const secretaria = cuenta('Rosa', 'Quispe Mamani');
  const entrenador = cuenta('Ernesto', 'Valdivia Soto');

  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  const cliente = new pg.Client({ connectionString: url });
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

  const planDeTres = 'Plan E2E tres veces';
  const planDeDos = 'Plan E2E dos veces';
  await conLaAcademia(academiaId, async (tx) => {
    for (const [datos, rol] of [
      [administrador, 'ADMIN'],
      [secretaria, 'SECRETARIA'],
      [entrenador, 'ENTRENADOR'],
    ] as const) {
      await tx.query(
        `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
         VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true)`,
        [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, await hash(datos.dni)],
      );
    }
    await sembrarCupos(tx, academiaId, HORAS);
    for (const [nombre, veces] of [
      [planDeTres, 3],
      [planDeDos, 2],
    ] as const) {
      await tx.query(
        `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
         VALUES ($1::uuid, $2, $3, $4, 120.00, ARRAY[1,2,3,4,5,6]::smallint[], $5::time(0)[], ARRAY['BASICO']::nivel_natacion[])`,
        [academiaId, nombre, veces, veces * 4, HORAS],
      );
    }
  });

  return { nombreCorto, academiaId, administrador, secretaria, entrenador, planDeTres, planDeDos };
}
