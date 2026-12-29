import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { type AlumnoSembrado, type DatosDelPanelDelEntrenador, sembrarPanelDelEntrenador } from './sembrar-entrenador';

// Sembrador de la E2E de las evaluaciones y el cambio de nivel (historia 013, criterio 30; DT-19). Escribe por SQL, como dueño de las tablas, en la
// base de pruebas (nunca la de desarrollo). Parte del escenario del panel del entrenador (`sembrar-entrenador.ts`, 012): una academia propia con
// nombre único por corrida, el entrenador Ernesto con sus clases (c1 hoy de 18:00 a 19:00 y c2), Valentina (alumna de nivel Básico con matrícula
// `VIGENTE` del mes en curso de Lima en las clases de Ernesto), Diego, y Camilo, alumno de otro entrenador (Beatriz). A eso le suma:
//   - una secretaria con su cuenta (clave inicial igual al DNI y cambio obligatorio), que resuelve los cambios de nivel;
//   - la cuenta `ALUMNO` de Valentina (clave inicial igual al DNI y cambio obligatorio), que es la que ve «Mi progreso».
// No depende de la semilla, del orden de las pruebas ni de la hora a la que corre. Cada escritura corre con `app.academia_id` de la academia, y lo
// que se lee de vuelta filtra por `academia_id` (en la CI el dueño de la base es superusuario y no pasa por la seguridad a nivel de fila).

export interface DatosDeLasEvaluaciones extends DatosDelPanelDelEntrenador {
  secretaria: { dni: string; nombres: string; apellidos: string };
  /** El id de la academia, para filtrar las consultas de verificación. */
  academiaId: string;
  /** El último día del mes en curso de Lima (`DD/MM/AAAA`, como lo muestra la web): hasta cuándo se puede corregir la evaluación. */
  ultimoDiaDelMesTexto: string;
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

/** Una conexión del dueño con la academia fijada, que se cierra al terminar `trabajo`. */
export async function conLaAcademia<T>(academiaId: string, trabajo: (cliente: pg.Client) => Promise<T>): Promise<T> {
  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await cliente.end().catch(() => undefined);
  }
}

/** El id de la academia por su nombre corto (la tabla `academias` es de la plataforma). */
async function idDeLaAcademia(nombreCorto: string): Promise<string> {
  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM academias WHERE nombre_corto = $1',
      [nombreCorto],
    );
    await cliente.query('COMMIT');
    const id = academia.rows[0]?.id;
    if (!id) throw new Error('No se sembró la academia de la E2E.');
    return id;
  } finally {
    await cliente.end().catch(() => undefined);
  }
}

/** Siembra el escenario del entrenador y le suma la secretaria y la cuenta de la alumna. */
export async function sembrarEvaluaciones(hoy?: string): Promise<DatosDeLasEvaluaciones> {
  const base = await sembrarPanelDelEntrenador(hoy);
  const academiaId = await idDeLaAcademia(base.nombreCorto);

  const usados = new Set<string>([
    base.entrenador.dni,
    base.alumnoConAlergia.dni,
    base.alumnoSinAviso.dni,
    base.alumnoAjeno.dni,
    base.apoderado.dni,
  ]);
  let dniSecretaria = dniInventado();
  while (usados.has(dniSecretaria)) dniSecretaria = dniInventado();
  const secretaria = { dni: dniSecretaria, nombres: 'Rosa', apellidos: 'Quispe Mamani' };

  const hashes = { secretaria: await hash(secretaria.dni), alumna: await hash(base.alumnoConAlergia.dni) };
  await conLaAcademia(academiaId, async (cliente) => {
    await cliente.query(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'SECRETARIA'::rol_usuario, $5, true)`,
      [academiaId, secretaria.dni, secretaria.nombres, secretaria.apellidos, hashes.secretaria],
    );
    // La cuenta de la alumna: la misma persona que el alumno de la ficha; el apoderado entra con ella (D-13).
    const cuenta = await cliente.query<{ id: string }>(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ALUMNO'::rol_usuario, $5, true) RETURNING id::text AS id`,
      [
        academiaId,
        base.alumnoConAlergia.dni,
        base.alumnoConAlergia.nombres,
        base.alumnoConAlergia.apellidos,
        hashes.alumna,
      ],
    );
    const usuarioId = cuenta.rows[0]?.id;
    if (!usuarioId) throw new Error('No se pudo crear la cuenta de la alumna.');
    const vinculada = await cliente.query(
      'UPDATE alumnos SET usuario_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [academiaId, base.alumnoConAlergia.id, usuarioId],
    );
    if (vinculada.rowCount !== 1) throw new Error('No se pudo vincular la cuenta con la alumna.');
  });

  const [anio = 0, mes = 1] = base.mesEnCurso.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const dos = (n: number) => String(n).padStart(2, '0');
  return { ...base, secretaria, academiaId, ultimoDiaDelMesTexto: `${dos(ultimoDia)}/${dos(mes)}/${anio}` };
}

/** La cuenta `ALUMNO` de un alumno ya sembrado (clave inicial igual al DNI y cambio obligatorio): con ella entra la familia (D-13). */
export async function darCuentaAlAlumno(academiaId: string, alumno: AlumnoSembrado): Promise<void> {
  const claveHash = await hash(alumno.dni);
  await conLaAcademia(academiaId, async (cliente) => {
    const cuenta = await cliente.query<{ id: string }>(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ALUMNO'::rol_usuario, $5, true) RETURNING id::text AS id`,
      [academiaId, alumno.dni, alumno.nombres, alumno.apellidos, claveHash],
    );
    const vinculada = await cliente.query(
      'UPDATE alumnos SET usuario_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [academiaId, alumno.id, cuenta.rows[0]?.id],
    );
    if (vinculada.rowCount !== 1) throw new Error('No se pudo vincular la cuenta con el alumno.');
  });
}

export interface EstadoDelCambioDeNivel {
  /** `alumnos.nivel` del alumno. */
  nivel: string;
  /** Las evaluaciones del alumno: el nivel de crol, la resistencia, los tiempos y quién las hizo. */
  evaluaciones: {
    nivel_crol: string | null;
    resistencia: string | null;
    tiempo_25m_cs: number | null;
    tiempo_50m_cs: number | null;
    entrenador_id: string;
  }[];
  solicitudes: { estado: string; nivel_actual: string; nivel_propuesto: string; resuelta_por: string | null }[];
  /** Las entradas `NIVEL_CAMBIADO` de la auditoría de la academia para ese alumno, en orden. */
  auditoria: string[];
}

/** Lo que quedó en la base para un alumno de la corrida. Todas las consultas filtran por `academia_id`. */
export async function leerEstadoDelCambioDeNivel(
  academiaId: string,
  alumno: AlumnoSembrado,
): Promise<EstadoDelCambioDeNivel> {
  return conLaAcademia(academiaId, async (cliente) => {
    const nivel = await cliente.query<{ nivel: string }>(
      'SELECT nivel::text AS nivel FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid',
      [academiaId, alumno.id],
    );
    const evaluaciones = await cliente.query<EstadoDelCambioDeNivel['evaluaciones'][number]>(
      `SELECT nivel_crol::text AS nivel_crol, resistencia::text AS resistencia, tiempo_25m_cs, tiempo_50m_cs, entrenador_id::text AS entrenador_id
         FROM evaluaciones WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY creado_en`,
      [academiaId, alumno.id],
    );
    const solicitudes = await cliente.query<EstadoDelCambioDeNivel['solicitudes'][number]>(
      `SELECT estado::text AS estado, nivel_actual::text AS nivel_actual, nivel_propuesto::text AS nivel_propuesto, resuelta_por::text AS resuelta_por
         FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY creado_en`,
      [academiaId, alumno.id],
    );
    const auditoria = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria
        WHERE academia_id = $1::uuid AND accion = 'NIVEL_CAMBIADO' AND entidad = 'alumno' AND entidad_id = $2
        ORDER BY fecha_hora`,
      [academiaId, alumno.id],
    );
    const [fila] = nivel.rows;
    if (!fila) throw new Error('No se encontró al alumno de la E2E.');
    return {
      nivel: fila.nivel,
      evaluaciones: evaluaciones.rows,
      solicitudes: solicitudes.rows,
      auditoria: auditoria.rows.map((a) => a.accion),
    };
  });
}
