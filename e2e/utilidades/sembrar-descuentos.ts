// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases se siembran sin aforo y la academia recibe el cupo de sus horas.
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { sembrarCupos } from './sembrar-cupos';

// Sembrador de la E2E de los códigos de descuento (historia 015, criterio 37). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la
// de desarrollo) y no depende de la semilla: una academia propia con nombre único por corrida, un administrador, una secretaria (ambos con clave inicial
// igual al DNI y cambio obligatorio), un entrenador, un plan semanal de S/ 400.00 al mes (1 vez por semana, 4 clases) y una clase de nivel básico cada día
// de la semana, de 18:00 a 19:00 y con cupo 20 en esa hora. El plan de S/ 400.00 con 4 clases hace que cada clase valga S/ 100.00: el monto de una inscripción a
// mitad de mes es un múltiplo entero de 100 y un 10 % se calcula sin redondeo. Cada escritura corre con `app.academia_id` de la academia, y lo que se lee de
// vuelta filtra siempre por `academia_id` (en la CI el dueño de la base es superusuario y no pasa por la seguridad a nivel de fila).

export interface DatosDeLosDescuentos {
  nombreCorto: string;
  nombreAcademia: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  plan: { id: string; nombre: string; precio: string };
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarDescuentos(): Promise<DatosDeLosDescuentos> {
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
  const administrador = { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' };
  const secretaria = { dni: dniUnico(), nombres: 'Rosa', apellidos: 'Quispe Mamani' };
  const entrenador = { dni: dniUnico(), nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
  };

  // La academia es de la plataforma; el resto es de la academia.
  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  let academiaId: string;
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'INSERT INTO academias (nombre, nombre_corto) VALUES ($1, $2) RETURNING id::text AS id',
      [nombreAcademia, nombreCorto],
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

  const plan = await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR',
      claveHash: string,
    ) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true) RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash],
        )
      ).rows[0]?.id as string;
    await usuario(administrador, 'ADMIN', hashes.administrador);
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador);

    await sembrarCupos(tx, academiaId, ['18:00']);
    const nombre = 'Plan E2E semanal';
    const creado = await tx.query<{ id: string }>(
      `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
       VALUES ($1::uuid, $2, 1, 4, 400.00, ARRAY[1,2,3,4,5,6]::smallint[], ARRAY['18:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
       RETURNING id::text AS id`,
      [academiaId, nombre],
    );
    for (let dia = 1; dia <= 6; dia += 1) {
      await tx.query(
        `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
         VALUES ($1::uuid, 'BASICO', $2, '18:00'::time, '19:00'::time, $3::uuid)`,
        [academiaId, dia, entrenadorId],
      );
    }
    return { id: creado.rows[0]?.id as string, nombre, precio: '400.00' };
  });

  return { nombreCorto, nombreAcademia, academiaId, administrador, secretaria, plan };
}

export interface EstadoDelDescuento {
  /** Las matrículas de la academia con un código aplicado: el tipo y el valor que quedaron guardados, y el estado. */
  matriculas: { descuento_tipo: string; descuento_valor: string; estado: string }[];
  /** Los pagos de la academia: método, estado y monto. */
  pagos: { metodo: string; estado: string; monto: string }[];
  /** Las acciones de auditoría de los códigos de la academia, en orden. */
  auditoria: string[];
}

/** Lo que quedó en la base para la academia de la corrida. Todas las consultas filtran por `academia_id`. */
export async function leerEstadoDelDescuento(academiaId: string): Promise<EstadoDelDescuento> {
  return conLaAcademia(academiaId, async (cliente) => {
    const matriculas = await cliente.query<EstadoDelDescuento['matriculas'][number]>(
      `SELECT descuento_tipo::text AS descuento_tipo, descuento_valor::text AS descuento_valor, estado::text AS estado
         FROM matriculas WHERE academia_id = $1::uuid AND descuento_id IS NOT NULL ORDER BY creado_en`,
      [academiaId],
    );
    const pagos = await cliente.query<EstadoDelDescuento['pagos'][number]>(
      `SELECT metodo::text AS metodo, estado::text AS estado, monto::text AS monto
         FROM pagos WHERE academia_id = $1::uuid ORDER BY registrado_en`,
      [academiaId],
    );
    const auditoria = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'DESCUENTO%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return {
      matriculas: matriculas.rows,
      pagos: pagos.rows,
      auditoria: auditoria.rows.map((entrada) => entrada.accion),
    };
  });
}
