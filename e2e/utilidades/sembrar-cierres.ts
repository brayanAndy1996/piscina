// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración. No cambia lo que comprueban las pruebas.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases se siembran sin aforo y la academia recibe el cupo de sus horas.
import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { sembrarCupos } from './sembrar-cupos';
import { hoyEnLima } from './sembrar-panel';
import { sqlMatriculaConCobro } from './cobros';
import { SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Sembrador de la E2E de los días de cierre (historia 017a, criterio 21). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de desarrollo)
// y no depende de la semilla ni de la hora a la que corre: una academia propia con nombre único por corrida, un administrador y una secretaria (clave inicial igual
// al DNI y cambio obligatorio), un entrenador, un plan, una clase de las 18:00 a las 19:00 y dos alumnos con la matrícula `VIGENTE` del mes de la fecha del cierre.
// La fecha del cierre es siempre futura (los cierres solo se registran hacia adelante, DR-3): hoy + 40 días de Lima, o el día siguiente si cae en domingo (no hay
// clases los domingos), y la clase y el plan son de ese día de la semana, así que la prueba no depende del día en que corre. No crea ninguna caja ni ningún cierre:
// es el administrador quien lo registra desde la web. Cada escritura corre con `app.academia_id` de la academia, y lo que se lee de vuelta filtra siempre por
// `academia_id` (en la CI el dueño de la base es superusuario y no pasa por la seguridad a nivel de fila).

export interface DatosDeLosCierres {
  nombreCorto: string;
  nombreAcademia: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  entrenador: { dni: string; nombres: string; apellidos: string };
  alumnos: { dni: string; nombres: string; apellidos: string }[];
  /** La fecha del cierre: `AAAA-MM-DD` de Lima, futura y de lunes a sábado. */
  fecha: string;
  /** La misma fecha como la muestra la web: `DD/MM/AAAA`. */
  fechaTexto: string;
  /** La hora de la clase como la muestra la web. */
  claseTexto: string;
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

const dos = (n: number) => String(n).padStart(2, '0');

/** La fecha futura del cierre: hoy + 40 días de Lima (o un día más si cae en domingo) y su día ISO de la semana (1 lunes … 6 sábado). */
export function fechaFuturaDelCierre(hoy: string = hoyEnLima()): { fecha: string; diaIso: number } {
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  let instante = new Date(Date.UTC(anio, mes - 1, dia + 40));
  if (instante.getUTCDay() === 0) instante = new Date(instante.getTime() + 24 * 60 * 60 * 1000);
  const fecha = `${instante.getUTCFullYear()}-${dos(instante.getUTCMonth() + 1)}-${dos(instante.getUTCDate())}`;
  return { fecha, diaIso: instante.getUTCDay() };
}

const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarCierres(hoy: string = hoyEnLima()): Promise<DatosDeLosCierres> {
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  const nombreAcademia = `Academia E2E ${nombreCorto}`;
  const { fecha, diaIso } = fechaFuturaDelCierre(hoy);
  const [anio = 0, mes = 1] = fecha.split('-').map(Number);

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
  const alumnos = [
    { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Herrera Campos' },
    { dni: dniUnico(), nombres: 'Mateo', apellidos: 'Zevallos Rojas' },
  ];
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
    alumnos: await Promise.all(alumnos.map((alumno) => hash(alumno.dni))),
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
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria, true);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador, false);

    await sembrarCupos(tx, academiaId, ['18:00']);
    const plan = await tx.query<{ id: string }>(
      `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
       VALUES ($1::uuid, 'Plan E2E de cierres', 1, 4, 40.00, $2::smallint[], ARRAY['18:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
       RETURNING id::text AS id`,
      [academiaId, [diaIso]],
    );
    const planId = plan.rows[0]?.id as string;
    const clase = await tx.query<{ id: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       VALUES ($1::uuid, 'BASICO', $2, '18:00', '19:00', $3::uuid) RETURNING id::text AS id`,
      [academiaId, diaIso, entrenadorId],
    );
    const claseId = clase.rows[0]?.id as string;

    for (const [indice, alumno] of alumnos.entries()) {
      const usuarioId = await usuario(alumno, 'ALUMNO', hashes.alumnos[indice] as string, true);
      const alumnoId = (
        await tx.query<{ id: string }>(
          `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id)
           VALUES ($1::uuid, $2, $3, $4, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $5::uuid) RETURNING id::text AS id`,
          [academiaId, alumno.dni, alumno.nombres, alumno.apellidos, usuarioId],
        )
      ).rows[0]?.id as string;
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
            clasesUsadas: '0',
            monto: '40.00',
            estado: "'VIGENTE'",
          })}`,
          [
            academiaId,
            alumnoId,
            planId,
            anio,
            mes,
            `${anio}-${dos(mes)}-01`,
            `${anio}-${dos(mes)}-${dos(ultimoDia(anio, mes))}`,
          ],
        )
      ).rows[0]?.id as string;
      await tx.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, matriculaId, claseId]);
    }
  });

  return {
    nombreCorto,
    nombreAcademia,
    academiaId,
    administrador,
    secretaria,
    entrenador,
    alumnos,
    fecha,
    fechaTexto: fecha.split('-').reverse().join('/'),
    claseTexto: '18:00 a 19:00',
  };
}

export interface EstadoDeLosCierres {
  cierres: {
    fecha: string;
    todo_el_dia: boolean;
    motivo: string;
    detalle: string | null;
    estado: string;
    motivo_anulacion: string | null;
  }[];
  /** Las acciones de la auditoría de los cierres, en orden. */
  auditoria: string[];
  /** Cuántas asistencias, faltas y matrículas hay: registrar o anular un cierre no las toca. */
  asistencias: number;
  faltas: number;
  matriculas: number;
}

/** Lo que la prueba comprueba en la base después de registrar y anular el cierre. Todo filtrado por `academia_id`. */
export async function leerEstadoDeLosCierres(academiaId: string): Promise<EstadoDeLosCierres> {
  return conLaAcademia(academiaId, async (tx) => {
    const cierres = await tx.query<EstadoDeLosCierres['cierres'][number]>(
      `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, motivo::text AS motivo, detalle, estado::text AS estado, motivo_anulacion
         FROM cierres WHERE academia_id = $1::uuid ORDER BY registrado_en, id`,
      [academiaId],
    );
    const auditoria = await tx.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'CIERRE_%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    const cuenta = async (tabla: string) =>
      (
        await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabla} WHERE academia_id = $1::uuid`, [
          academiaId,
        ])
      ).rows[0]?.n ?? 0;
    return {
      cierres: cierres.rows,
      auditoria: auditoria.rows.map((fila) => fila.accion),
      asistencias: await cuenta('asistencias'),
      faltas: await cuenta('inasistencias'),
      matriculas: await cuenta('matriculas'),
    };
  });
}
