// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { hoyEnLima } from './sembrar-panel';

// Sembrador de la E2E de los pagos a entrenadores (historia 019, criterio 26). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de desarrollo)
// y no depende de la semilla ni de la hora a la que corre: una academia propia con nombre único por corrida (sin ninguna caja, así que la caja que se abre en la
// prueba es la única de la academia), todo calculado con el día de hoy de Lima (las E2E no fijan el reloj). Datos inventados.
//   - Un administrador (clave inicial igual al DNI y cambio obligatorio).
//   - Dos entrenadores activos, Mario Castro Vega y Lucía Paredes Rojas (clave inicial igual al DNI y cambio obligatorio). No tienen clases ni alumnos: el pago es
//     a la persona, no depende de nada más (D-02). Ningún pago sembrado: los registra el administrador por la web.
// Cada escritura corre con `app.academia_id` de la academia y lo que se lee de vuelta filtra por `academia_id`.

export interface PersonaDeLosPagos {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface MesDeLosPagos {
  /** `AAAA-MM`. */
  mes: string;
  /** `MM/AAAA`, como lo dice la descripción del egreso. */
  mmAaaa: string;
  /** Como lo dice la web: «noviembre 2026». */
  texto: string;
}

export interface DatosDeLosPagosEntrenadores {
  nombreCorto: string;
  academiaId: string;
  administrador: PersonaDeLosPagos;
  /** Mario Castro Vega. */
  entrenadorUno: PersonaDeLosPagos;
  /** Lucía Paredes Rojas. */
  entrenadorDos: PersonaDeLosPagos;
  /** El día de hoy de Lima: `AAAA-MM-DD`, `DD/MM/AAAA` y `DD/MM`. */
  hoy: { fecha: string; texto: string; diaMes: string };
  /** El mes en curso de Lima (el periodo por omisión del formulario) y el anterior (el que la prueba escribe a mano). */
  mesEnCurso: MesDeLosPagos;
  mesAnterior: MesDeLosPagos;
}

const dos = (n: number) => String(n).padStart(2, '0');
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

function mesDe(anio: number, mes: number): MesDeLosPagos {
  return {
    mes: `${anio}-${dos(mes)}`,
    mmAaaa: `${dos(mes)}/${anio}`,
    texto: `${NOMBRES_DE_LOS_MESES[mes - 1]} ${anio}`,
  };
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. `hoy` (`AAAA-MM-DD` de Lima) solo se cambia para probar el sembrador en un borde del mes. */
export async function sembrarPagosEntrenadores(hoy: string = hoyEnLima()): Promise<DatosDeLosPagosEntrenadores> {
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  const instanteAnterior = new Date(Date.UTC(anio, mes - 2, 1));
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const personas = {
    administrador: { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' },
    entrenadorUno: { dni: dniUnico(), nombres: 'Mario', apellidos: 'Castro Vega' },
    entrenadorDos: { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Paredes Rojas' },
  };
  const hashes = {
    administrador: await hash(personas.administrador.dni),
    entrenadorUno: await hash(personas.entrenadorUno.dni),
    entrenadorDos: await hash(personas.entrenadorDos.dni),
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

  const ids = await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      persona: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'ENTRENADOR',
      claveHash: string,
    ) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true) RETURNING id::text AS id`,
          [academiaId, persona.dni, persona.nombres, persona.apellidos, rol, claveHash],
        )
      ).rows[0]?.id as string;
    return {
      administrador: await usuario(personas.administrador, 'ADMIN', hashes.administrador),
      entrenadorUno: await usuario(personas.entrenadorUno, 'ENTRENADOR', hashes.entrenadorUno),
      entrenadorDos: await usuario(personas.entrenadorDos, 'ENTRENADOR', hashes.entrenadorDos),
    };
  });

  return {
    nombreCorto,
    academiaId,
    administrador: { id: ids.administrador, ...personas.administrador },
    entrenadorUno: { id: ids.entrenadorUno, ...personas.entrenadorUno },
    entrenadorDos: { id: ids.entrenadorDos, ...personas.entrenadorDos },
    hoy: { fecha: hoy, texto: `${dos(dia)}/${dos(mes)}/${anio}`, diaMes: `${dos(dia)}/${dos(mes)}` },
    mesEnCurso: mesDe(anio, mes),
    mesAnterior: mesDe(instanteAnterior.getUTCFullYear(), instanteAnterior.getUTCMonth() + 1),
  };
}

export interface EstadoDeLosPagosEntrenadores {
  /** Los pagos de la academia, en el orden en que se registraron. */
  pagos: {
    entrenador_dni: string;
    periodo: string;
    monto: string;
    concepto: string;
    origen: string;
    estado: string;
    tiene_egreso: boolean;
    motivo_anulacion: string | null;
  }[];
  /** Los movimientos de la caja de la academia, en orden de numeración. */
  movimientos: { tipo: string; concepto: string; metodo: string; monto: string; descripcion: string | null }[];
  /** Cuántas cajas tiene la academia. */
  cajas: number;
  /** Las acciones de auditoría de los pagos y de los egresos de la caja, en orden. */
  auditoria: string[];
}

/** Lo que la prueba comprueba en la base. Todo filtrado por `academia_id`. */
export async function leerEstadoDeLosPagosEntrenadores(academiaId: string): Promise<EstadoDeLosPagosEntrenadores> {
  return conLaAcademia(academiaId, async (tx) => {
    const pagos = await tx.query<EstadoDeLosPagosEntrenadores['pagos'][number]>(
      `SELECT u.dni AS entrenador_dni, to_char(p.periodo, 'YYYY-MM') AS periodo, p.monto::text AS monto, p.concepto, p.origen::text AS origen,
              p.estado::text AS estado, (p.movimiento_caja_id IS NOT NULL) AS tiene_egreso, p.motivo_anulacion
         FROM pagos_entrenadores p
         JOIN usuarios u ON u.academia_id = p.academia_id AND u.id = p.entrenador_id
        WHERE p.academia_id = $1::uuid
        ORDER BY p.registrado_en, p.id`,
      [academiaId],
    );
    const movimientos = await tx.query<EstadoDeLosPagosEntrenadores['movimientos'][number]>(
      `SELECT tipo::text AS tipo, concepto::text AS concepto, metodo::text AS metodo, monto::text AS monto, descripcion
         FROM movimientos_caja WHERE academia_id = $1::uuid ORDER BY numero, id`,
      [academiaId],
    );
    const cajas = await tx.query<{ n: string }>('SELECT count(*)::text AS n FROM cajas WHERE academia_id = $1::uuid', [
      academiaId,
    ]);
    const auditoria = await tx.query<{ accion: string }>(
      `SELECT accion FROM auditoria
        WHERE academia_id = $1::uuid AND (accion LIKE 'PAGO_ENTRENADOR_%' OR accion = 'CAJA_EGRESO_REGISTRADO')
        ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return {
      pagos: pagos.rows,
      movimientos: movimientos.rows,
      cajas: Number(cajas.rows[0]?.n),
      auditoria: auditoria.rows.map((fila) => fila.accion),
    };
  });
}
