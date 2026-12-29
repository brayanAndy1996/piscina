// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración. No cambia lo que comprueban las pruebas.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases se siembran sin aforo y la academia recibe el cupo de sus horas.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 21; D-43 punto 20): B solo tiene pagado el mes anterior y desde el día 16 su cuenta se bloquearía: se le suma un mes futuro pagado (nunca el mes en curso ni el siguiente). No cambia lo que comprueban las pruebas.
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { sembrarCupos } from './sembrar-cupos';
import { hoyEnLima } from './sembrar-panel';
import { sqlMatriculaConCobro } from './cobros';
import { pagarUnMesFuturo } from './mes-futuro';
import { SQL_HORARIO_DE_LA_CLASE } from './horarios';

// Sembrador de la E2E de las clases recuperables (historia 018a, criterio 16). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de desarrollo)
// y no depende de la semilla ni de la hora a la que corre: una academia propia con nombre único por corrida, todo calculado con el día de hoy de Lima (el reloj del
// sistema es el de la API: las E2E no fijan la hora, así que las fechas se eligen para valer cualquier día del mes). Datos inventados.
//   - Un administrador y una secretaria (clave inicial igual al DNI y cambio obligatorio).
//   - El alumno A: su matrícula del MES ANTERIOR `FINALIZADA`, con 4 clases y 1 usada (3 no usadas), y ninguna habilitación. El administrador le habilita dos clases por la web.
//   - El alumno B: su matrícula del mes anterior `FINALIZADA` (4 clases, 2 usadas, 2 no usadas), una habilitación `VIGENTE` de 2 clases hasta el último día del mes en
//     curso (sembrada a mano, sin auditoría), un QR con su token y la cuenta `ALUMNO` (clave inicial igual al DNI). No tiene matrícula del mes en curso: al escanearlo se
//     rechaza (`MENSUALIDAD_NO_VIGENTE`) a cualquier hora y cualquier día, y el rechazo lleva «Recuperables: 2, vencen el D/M».
// Cada escritura corre con `app.academia_id` de la academia y lo que se lee de vuelta filtra por `academia_id`.

export interface AlumnoDeLasRecuperables {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDeLasClasesRecuperables {
  nombreCorto: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  /** Sin habilitaciones: el administrador le habilita dos clases. */
  alumnoA: AlumnoDeLasRecuperables;
  /** Con la habilitación sembrada y el QR. */
  alumnoB: AlumnoDeLasRecuperables & { contenidoQr: string };
  /** El mes anterior (`AAAA-MM`) y como lo dice la web: «noviembre de 2026». */
  mesAnterior: { mes: string; texto: string };
  /** La fecha límite sembrada para B (último día del mes en curso): `AAAA-MM-DD`, `DD/MM/AAAA` y `D/M` como la dice el escaneo. */
  limiteDeB: { fecha: string; texto: string; diaMes: string };
  /** La fecha límite que elige el administrador para A (último día del mes siguiente, el máximo permitido): `AAAA-MM-DD` y `DD/MM/AAAA`. */
  limiteDeA: { fecha: string; texto: string };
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

const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
const aTexto = (anio: number, mes: number, dia: number) => `${anio}-${dos(mes)}-${dos(dia)}`;
/** El mes `delta` meses después (o antes) de `anio`-`mes`. */
function desplazar(anio: number, mes: number, delta: number): [number, number] {
  const instante = new Date(Date.UTC(anio, mes - 1 + delta, 1));
  return [instante.getUTCFullYear(), instante.getUTCMonth() + 1];
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. `hoy` (`AAAA-MM-DD` de Lima) solo se cambia para probar el sembrador en un borde del mes. */
export async function sembrarClasesRecuperables(hoy: string = hoyEnLima()): Promise<DatosDeLasClasesRecuperables> {
  const [anioDeHoy = 0, mesDeHoy = 1] = hoy.split('-').map(Number);
  const [anioAnterior, mesAnterior] = desplazar(anioDeHoy, mesDeHoy, -1);
  const [anioSiguiente, mesSiguiente] = desplazar(anioDeHoy, mesDeHoy, 1);
  const limiteDeB = aTexto(anioDeHoy, mesDeHoy, ultimoDia(anioDeHoy, mesDeHoy));
  const limiteDeA = aTexto(anioSiguiente, mesSiguiente, ultimoDia(anioSiguiente, mesSiguiente));
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const administrador = { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' };
  const secretaria = { dni: dniUnico(), nombres: 'Rocío', apellidos: 'Mendoza Paredes' };
  const alumnoA = { dni: dniUnico(), nombres: 'Fernanda', apellidos: 'Ccori Huamán' };
  const alumnoB = { dni: dniUnico(), nombres: 'Mateo', apellidos: 'Zevallos Rojas' };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    alumnoA: await hash(alumnoA.dni),
    alumnoB: await hash(alumnoB.dni),
  };
  // El token del QR del carnet: 32 bytes en base64url (43 caracteres); el contenido del QR lleva el prefijo `AQ1:`.
  const tokenDeB = randomBytes(32).toString('base64url');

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

  const alumnoAId = randomUUID();
  const alumnoBId = randomUUID();
  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ALUMNO',
      claveHash: string,
    ) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true) RETURNING id::text AS id`,
          [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash],
        )
      ).rows[0]?.id as string;
    const adminId = await usuario(administrador, 'ADMIN', hashes.administrador);
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria);

    const entrenadorId = (
      await tx.query<{ id: string }>(
        `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
         VALUES ($1::uuid, $2, 'Ernesto', 'Valdivia Soto', 'ENTRENADOR'::rol_usuario, $3, false) RETURNING id::text AS id`,
        [academiaId, dniUnico(), await hash('Clave-del-entrenador-1')],
      )
    ).rows[0]?.id as string;
    await sembrarCupos(tx, academiaId, ['18:00']);
    const planId = (
      await tx.query<{ id: string }>(
        `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
         VALUES ($1::uuid, 'Plan E2E de recuperables', 1, 4, 40.00, ARRAY[2]::smallint[], ARRAY['18:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
         RETURNING id::text AS id`,
        [academiaId],
      )
    ).rows[0]?.id as string;
    const claseId = (
      await tx.query<{ id: string }>(
        `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
         VALUES ($1::uuid, 'BASICO', 2, '18:00'::time(0), '19:00'::time(0), $2::uuid) RETURNING id::text AS id`,
        [academiaId, entrenadorId],
      )
    ).rows[0]?.id as string;

    const alumno = async (
      id: string,
      datos: { dni: string; nombres: string; apellidos: string },
      claveHash: string,
      qrToken: string | null,
    ) => {
      const usuarioId = await usuario(datos, 'ALUMNO', claveHash);
      await tx.query(
        `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $6::uuid, $7,
                 CASE WHEN $7::text IS NULL THEN NULL ELSE now() END)`,
        [id, academiaId, datos.dni, datos.nombres, datos.apellidos, usuarioId, qrToken],
      );
    };
    /** La matrícula del mes anterior: se crea abierta, con su clase, y se finaliza (las clases solo cambian mientras está abierta). */
    const matriculaFinalizada = async (alumnoId: string, usadas: number) => {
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
            alumnoId,
            planId,
            anioAnterior,
            mesAnterior,
            aTexto(anioAnterior, mesAnterior, 1),
            aTexto(anioAnterior, mesAnterior, ultimoDia(anioAnterior, mesAnterior)),
            usadas,
          ],
        )
      ).rows[0]?.id as string;
      await tx.query(SQL_HORARIO_DE_LA_CLASE, [academiaId, matriculaId, claseId]);
      await tx.query("UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid", [
        academiaId,
        matriculaId,
      ]);
      return matriculaId;
    };

    await alumno(alumnoAId, alumnoA, hashes.alumnoA, null);
    await matriculaFinalizada(alumnoAId, 1);
    await alumno(alumnoBId, alumnoB, hashes.alumnoB, tokenDeB);
    const matriculaDeB = await matriculaFinalizada(alumnoBId, 2);
    await tx.query(
      `INSERT INTO clases_recuperables (academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado,
                                        autorizado_por, autorizado_en, clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 2, 0, $4::date, 'Lluvias de fin de mes: la academia cerró dos días', 'VIGENTE',
               $5::uuid, now(), gen_random_uuid(), now())`,
      [academiaId, alumnoBId, matriculaDeB, limiteDeB, adminId],
    );
  });
  // B entra a su panel: con solo el mes anterior pagado quedaría bloqueado desde el día 16 (043a). A no entra y queda como estaba.
  await pagarUnMesFuturo(academiaId, alumnoBId);

  const aTextoLargo = (fecha: string) => fecha.split('-').reverse().join('/');
  return {
    nombreCorto,
    academiaId,
    administrador,
    secretaria,
    alumnoA: { id: alumnoAId, ...alumnoA },
    alumnoB: { id: alumnoBId, ...alumnoB, contenidoQr: `AQ1:${tokenDeB}` },
    mesAnterior: {
      mes: `${anioAnterior}-${dos(mesAnterior)}`,
      texto: `${NOMBRES_DE_LOS_MESES[mesAnterior - 1]} de ${anioAnterior}`,
    },
    limiteDeB: {
      fecha: limiteDeB,
      texto: aTextoLargo(limiteDeB),
      diaMes: `${ultimoDia(anioDeHoy, mesDeHoy)}/${mesDeHoy}`,
    },
    limiteDeA: { fecha: limiteDeA, texto: aTextoLargo(limiteDeA) },
  };
}

export interface EstadoDeLasClasesRecuperables {
  /** Las habilitaciones de la academia, por alumno: lo que guarda la fila. */
  habilitaciones: {
    alumno_id: string;
    cantidad: number;
    usadas: number;
    fecha_limite: string;
    motivo: string;
    estado: string;
    motivo_anulacion: string | null;
  }[];
  /** Las acciones de auditoría de las clases recuperables, en orden. */
  auditoria: string[];
  /** Las matrículas de la academia: `[alumno_id, mes, clases_totales, clases_usadas, estado]`, para ver que habilitar no las toca. */
  matriculas: { alumno_id: string; mes: number; clases_totales: number; clases_usadas: number; estado: string }[];
  /** Asistencias, faltas y pagos de la academia: habilitar y anular no escriben ninguno. */
  asistencias: number;
  faltas: number;
  pagos: number;
}

/** Lo que la prueba comprueba en la base. Todo filtrado por `academia_id`. */
export async function leerEstadoDeLasClasesRecuperables(academiaId: string): Promise<EstadoDeLasClasesRecuperables> {
  return conLaAcademia(academiaId, async (tx) => {
    const habilitaciones = await tx.query<EstadoDeLasClasesRecuperables['habilitaciones'][number]>(
      `SELECT alumno_id::text AS alumno_id, cantidad::int AS cantidad, usadas::int AS usadas, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
              motivo, estado::text AS estado, motivo_anulacion
         FROM clases_recuperables WHERE academia_id = $1::uuid ORDER BY autorizado_en, id`,
      [academiaId],
    );
    const auditoria = await tx.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'CLASES_RECUPERABLES_%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    const matriculas = await tx.query<EstadoDeLasClasesRecuperables['matriculas'][number]>(
      `SELECT alumno_id::text AS alumno_id, mes::int AS mes, clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas, estado::text AS estado
         FROM matriculas WHERE academia_id = $1::uuid ORDER BY alumno_id, anio, mes`,
      [academiaId],
    );
    const cuenta = async (tabla: 'asistencias' | 'inasistencias' | 'pagos') =>
      Number(
        (
          await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${tabla} WHERE academia_id = $1::uuid`, [
            academiaId,
          ])
        ).rows[0]?.n,
      );
    return {
      habilitaciones: habilitaciones.rows,
      auditoria: auditoria.rows.map((fila) => fila.accion),
      matriculas: matriculas.rows,
      asistencias: await cuenta('asistencias'),
      faltas: await cuenta('inasistencias'),
      pagos: await cuenta('pagos'),
    };
  });
}
