// spec: 016-clases-particulares (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';

// Sembrador de la E2E de las clases particulares (historia 016, criterio 42). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de
// desarrollo) y no depende de la semilla: una academia propia con nombre único por corrida, un administrador y una secretaria (ambos con clave inicial igual
// al DNI y cambio obligatorio), un entrenador activo y una persona ya registrada como CLIENTE (DR-1: la clase particular no registra a nadie; una persona que
// llenó el formulario y nunca pagó una mensualidad también puede tomarla). No crea ninguna caja: la academia nace sin cajas viejas y es la secretaria quien abre
// la de hoy. Cada escritura corre con `app.academia_id` de la academia, y lo que se lee de vuelta filtra siempre por `academia_id` (en la CI el dueño de la base
// es superusuario y no pasa por la seguridad a nivel de fila).

export interface DatosDeLasClasesParticulares {
  nombreCorto: string;
  nombreAcademia: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  entrenador: { dni: string; nombres: string; apellidos: string };
  persona: { dni: string; nombres: string; apellidos: string };
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarClasesParticulares(): Promise<DatosDeLasClasesParticulares> {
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
  const persona = { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Herrera Campos' };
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

  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR',
      claveHash: string,
    ) =>
      tx.query(
        `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
         VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true)`,
        [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash],
      );
    await usuario(administrador, 'ADMIN', hashes.administrador);
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria);
    await usuario(entrenador, 'ENTRENADOR', hashes.entrenador);

    // La persona de la clase: un cliente (llenó el formulario, nunca pagó una mensualidad). Mayor de edad, sin usuario ni carnet.
    await tx.query(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, $3, $4, '1995-05-15'::date, '987654321', 'BASICO', 'CLIENTE')`,
      [academiaId, persona.dni, persona.nombres, persona.apellidos],
    );
  });

  return { nombreCorto, nombreAcademia, academiaId, administrador, secretaria, entrenador, persona };
}

export interface EstadoDeLasClasesParticulares {
  /** Las clases particulares de la academia: estado, precio y horario. */
  clases: { estado: string; precio: string; fecha: string; hora_inicio: string; duracion_minutos: number }[];
  /** Los pagos de la academia ligados a una clase particular: concepto, método, estado y monto. */
  pagos: { concepto: string; metodo: string; estado: string; monto: string }[];
  /** Los movimientos de caja de la academia: tipo, concepto, método y monto. */
  movimientos: { tipo: string; concepto: string; metodo: string; monto: string }[];
  /** Las acciones de auditoría de la academia que nombran una clase particular, en orden. */
  auditoria: string[];
}

/** Lo que quedó en la base para la academia de la corrida. Todas las consultas filtran por `academia_id`. */
export async function leerEstadoDeLasClasesParticulares(academiaId: string): Promise<EstadoDeLasClasesParticulares> {
  return conLaAcademia(academiaId, async (cliente) => {
    const clases = await cliente.query<EstadoDeLasClasesParticulares['clases'][number]>(
      `SELECT estado::text AS estado, precio::text AS precio, fecha::text AS fecha, hora_inicio::text AS hora_inicio, duracion_minutos
         FROM clases_particulares WHERE academia_id = $1::uuid ORDER BY creado_en`,
      [academiaId],
    );
    const pagos = await cliente.query<EstadoDeLasClasesParticulares['pagos'][number]>(
      `SELECT concepto::text AS concepto, metodo::text AS metodo, estado::text AS estado, monto::text AS monto
         FROM pagos WHERE academia_id = $1::uuid AND clase_particular_id IS NOT NULL ORDER BY registrado_en`,
      [academiaId],
    );
    const movimientos = await cliente.query<EstadoDeLasClasesParticulares['movimientos'][number]>(
      `SELECT tipo::text AS tipo, concepto::text AS concepto, metodo::text AS metodo, monto::text AS monto
         FROM movimientos_caja WHERE academia_id = $1::uuid ORDER BY registrado_en`,
      [academiaId],
    );
    const auditoria = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'CLASE_PARTICULAR%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return {
      clases: clases.rows,
      pagos: pagos.rows,
      movimientos: movimientos.rows,
      auditoria: auditoria.rows.map((entrada) => entrada.accion),
    };
  });
}
