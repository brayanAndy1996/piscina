// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración. No cambia lo que comprueban las pruebas.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases se siembran sin aforo y la academia recibe el cupo de sus horas.
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';
import { sembrarCupos } from './sembrar-cupos';
import { hoyEnLima } from './sembrar-panel';
import { sqlMatriculaConCobro } from './cobros';
import { fueraDeDomingo, SQL_HORARIO_DE_LA_CLASE_AGREGADA } from './horarios';

// Sembrador de la E2E de las recuperaciones (historia 017b, criterio 39). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de desarrollo) y
// no depende de la semilla ni de la hora a la que corre: una academia propia con nombre único por corrida, un administrador (clave inicial igual al DNI y cambio
// obligatorio), un entrenador y dos escenarios:
//   1. Asignar: un cierre FERIADO de todo el día en el MES SIGUIENTE al de hoy (el día 10, o el 11 si cae en domingo; la clase es de ese día de la semana, a las 18:00), sin
//      recuperación, con una alumna con la matrícula `VIGENTE` de ese mes que entra a la web (clave inicial igual al DNI). La recuperación que asigna el administrador va el
//      día siguiente al cierre (o dos días después si cae en domingo) a las 10:00: el mes siguiente es siempre futuro y está dentro del mes y del alcance del panel del alumno
//      (mes en curso o siguiente), así que la prueba no depende del día en que corre.
//   2. Registro posterior: un cierre de todo el día en el MES EN CURSO, en otro día de la semana que ayer, con la recuperación de la clase de las 17:00 ayer a las 10:00, ya
//      terminada, y un alumno con la matrícula `VIGENTE` del mes en curso creada y agregada a la clase el primer día del mes (la ocurrencia cerrada está incluida en su
//      mensualidad). El día 1 de cada mes ayer es del mes anterior y el registro posterior solo vale en el mes en curso: ese día no hay escenario 2 (`ayer` es `null`).
// Cada escritura corre con `app.academia_id` de la academia y lo que se lee de vuelta filtra por `academia_id`.

export interface PersonaSembrada {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
}

export interface DatosDeLasRecuperaciones {
  nombreCorto: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  entrenador: { dni: string; nombres: string; apellidos: string };
  /** La alumna del escenario 1: entra a la web y mira su panel. */
  alumna: PersonaSembrada;
  cierre: {
    /** `AAAA-MM-DD`. */
    fecha: string;
    /** `DD/MM/AAAA`, como la muestra el administrador. */
    fechaTexto: string;
    /** `D/M` sin ceros, como la muestra el panel del alumno («Cerrado el 10/1 (feriado)»). */
    diaMes: string;
  };
  recuperacion: {
    fecha: string;
    /** `AAAA-MM-DD`. */
    nombreDelDia: string;
    /** `D/M` sin ceros. */
    diaMes: string;
    horaInicio: '10:00';
    horaFin: '11:00';
  };
  /** El escenario 2, o `null` el día 1 del mes. */
  ayer: {
    alumno: PersonaSembrada;
    /** `AAAA-MM-DD`. */
    fecha: string;
    horaDeLlegada: '10:05';
    horaInicio: '10:00';
    horaFin: '11:00';
  } | null;
}

const dos = (n: number) => String(n).padStart(2, '0');
const NOMBRES_DE_LOS_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const;

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

const partes = (fecha: string): [number, number, number] => {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return [anio, mes, dia];
};
const aTexto = (anio: number, mes: number, dia: number): string => `${anio}-${dos(mes)}-${dos(dia)}`;
/** Suma `dias` a una fecha de calendario `AAAA-MM-DD`. */
function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = partes(fecha);
  const instante = new Date(Date.UTC(anio, mes - 1, dia + dias));
  return aTexto(instante.getUTCFullYear(), instante.getUTCMonth() + 1, instante.getUTCDate());
}
/** Día de la semana de 1 (lunes) a 7 (domingo). */
function diaIso(fecha: string): number {
  const [anio, mes, dia] = partes(fecha);
  const js = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return js === 0 ? 7 : js;
}
const nombreDelDia = (fecha: string): string => NOMBRES_DE_LOS_DIAS[diaIso(fecha) % 7] as string;
const diaMes = (fecha: string): string => {
  const [, mes, dia] = partes(fecha);
  return `${dia}/${mes}`;
};
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
const mesDe = (fecha: string): string => fecha.slice(0, 7);

/** El día 10 del mes siguiente a `hoy` (o el 11 si es domingo): el cierre del escenario 1. */
export function fechaDelCierreSiguiente(hoy: string): string {
  const [anio, mes] = partes(hoy);
  const siguiente = mes === 12 ? aTexto(anio + 1, 1, 10) : aTexto(anio, mes + 1, 10);
  return diaIso(siguiente) === 7 ? sumarDias(siguiente, 1) : siguiente;
}

/** El día siguiente al cierre, o dos días después si cae en domingo: otro día de la semana que el de la clase, dentro del mismo mes. */
export function fechaDeLaRecuperacion(cierre: string): string {
  const siguiente = sumarDias(cierre, 1);
  return diaIso(siguiente) === 7 ? sumarDias(siguiente, 1) : siguiente;
}

/** Un día del mes de `ayer` que no es ayer, ni domingo, ni del mismo día de la semana que ayer: el cierre del escenario 2. */
export function fechaDelCierreDeAyer(ayer: string): string {
  const [anio, mes] = partes(ayer);
  for (let dia = 1; dia <= ultimoDia(anio, mes); dia += 1) {
    const fecha = aTexto(anio, mes, dia);
    if (fecha !== ayer && diaIso(fecha) !== 7 && diaIso(fecha) !== diaIso(ayer)) return fecha;
  }
  throw new Error('No hay un día para el cierre de ayer en el mes.');
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. `hoy` (`AAAA-MM-DD` de Lima) solo se cambia para probar el sembrador en un borde del mes. */
export async function sembrarRecuperaciones(hoy: string = hoyEnLima()): Promise<DatosDeLasRecuperaciones> {
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  const fechaDelCierre = fechaDelCierreSiguiente(hoy);
  const fechaDeLaRecup = fechaDeLaRecuperacion(fechaDelCierre);
  // Sin domingos (038a, criterio 14): si ayer fue domingo, la recuperación ya terminada es la del sábado.
  const ayer = fueraDeDomingo(sumarDias(hoy, -1), -1);
  const hayAyer = mesDe(ayer) === mesDe(hoy);
  const fechaDelCierreDeAyerOpcional = hayAyer ? fechaDelCierreDeAyer(ayer) : null;

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const administrador = { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' };
  const entrenador = { dni: dniUnico(), nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
  const alumna = { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Herrera Campos' };
  const delDeAyer = { dni: dniUnico(), nombres: 'Mateo', apellidos: 'Zevallos Rojas' };
  const hashes = {
    administrador: await hash(administrador.dni),
    entrenador: await hash(entrenador.dni),
    alumna: await hash(alumna.dni),
    delDeAyer: await hash(delDeAyer.dni),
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

  const alumnaId = randomUUID();
  const delDeAyerId = randomUUID();
  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'ENTRENADOR' | 'ALUMNO',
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
    const adminId = await usuario(administrador, 'ADMIN', hashes.administrador, true);
    const entrenadorId = await usuario(entrenador, 'ENTRENADOR', hashes.entrenador, false);

    await sembrarCupos(tx, academiaId, ['10:00', '17:00', '18:00']);
    const plan = async (dia: number) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO planes (academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos, franjas_permitidas, niveles_aplicables)
           VALUES ($1::uuid, $2, 1, 4, 40.00, $3::smallint[], ARRAY['17:00','18:00']::time(0)[], ARRAY['BASICO']::nivel_natacion[])
           RETURNING id::text AS id`,
          [academiaId, `Plan E2E de recuperaciones ${dia}`, [dia]],
        )
      ).rows[0]?.id as string;
    const clase = async (dia: number, horaInicio: string, horaFin: string) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'BASICO', $2, $3::time(0), $4::time(0), $5::uuid) RETURNING id::text AS id`,
          [academiaId, dia, horaInicio, horaFin, entrenadorId],
        )
      ).rows[0]?.id as string;
    const alumno = async (
      id: string,
      datos: { dni: string; nombres: string; apellidos: string },
      claveHash: string,
      planId: string,
      claseId: string,
      mes: string,
    ) => {
      const usuarioId = await usuario(datos, 'ALUMNO', claveHash, true);
      await tx.query(
        `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_ACTIVO', $6::uuid)`,
        [id, academiaId, datos.dni, datos.nombres, datos.apellidos, usuarioId],
      );
      const [anio, numeroDeMes] = partes(`${mes}-01`);
      const primero = `${mes}-01`;
      const creadoEn = new Date(Date.UTC(anio, numeroDeMes - 1, 1, 5)).toISOString();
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
            creadaEn: '$8',
          })}`,
          [
            academiaId,
            id,
            planId,
            anio,
            numeroDeMes,
            primero,
            aTexto(anio, numeroDeMes, ultimoDia(anio, numeroDeMes)),
            creadoEn,
          ],
        )
      ).rows[0]?.id as string;
      await tx.query(SQL_HORARIO_DE_LA_CLASE_AGREGADA, [academiaId, matriculaId, claseId, creadoEn]);
    };
    const cierre = async (fecha: string, registradoEn: string) =>
      (
        await tx.query<{ id: string }>(
          `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
           VALUES (gen_random_uuid(), $1::uuid, $2::date, true, NULL, NULL, 'FERIADO'::motivo_cierre, NULL, 'VIGENTE'::estado_cierre, $3::uuid, $4::timestamptz, gen_random_uuid(), $4::timestamptz)
           RETURNING id::text AS id`,
          [academiaId, fecha, adminId, registradoEn],
        )
      ).rows[0]?.id as string;

    // Escenario 1: el cierre del mes siguiente, la clase de las 18:00 de ese día de la semana y la alumna con la matrícula de ese mes.
    const dia1 = diaIso(fechaDelCierre);
    const clase1 = await clase(dia1, '18:00', '19:00');
    const plan1 = await plan(dia1);
    await cierre(fechaDelCierre, new Date().toISOString());
    await alumno(alumnaId, alumna, hashes.alumna, plan1, clase1, mesDe(fechaDelCierre));

    // Escenario 2: el cierre de otro día de este mes, la clase de las 17:00 de ese día y la recuperación de ayer a las 10:00, ya terminada.
    if (fechaDelCierreDeAyerOpcional !== null) {
      const dia2 = diaIso(fechaDelCierreDeAyerOpcional);
      const clase2 = await clase(dia2, '17:00', '18:00');
      const plan2 = await plan(dia2);
      const [anioDeHoy, mesDeHoy] = partes(hoy);
      const primeroDelMes = new Date(Date.UTC(anioDeHoy, mesDeHoy - 1, 1, 5)).toISOString();
      const cierre2 = await cierre(fechaDelCierreDeAyerOpcional, primeroDelMes);
      await tx.query(
        `INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::date, '10:00'::time(0), '11:00'::time(0), $5::uuid, $6::timestamptz, $5::uuid, $6::timestamptz)`,
        [academiaId, cierre2, clase2, ayer, adminId, primeroDelMes],
      );
      await alumno(delDeAyerId, delDeAyer, hashes.delDeAyer, plan2, clase2, mesDe(hoy));
    }
  });

  return {
    nombreCorto,
    academiaId,
    administrador,
    entrenador,
    alumna: { id: alumnaId, ...alumna },
    cierre: {
      fecha: fechaDelCierre,
      fechaTexto: fechaDelCierre.split('-').reverse().join('/'),
      diaMes: diaMes(fechaDelCierre),
    },
    recuperacion: {
      fecha: fechaDeLaRecup,
      nombreDelDia: nombreDelDia(fechaDeLaRecup),
      diaMes: diaMes(fechaDeLaRecup),
      horaInicio: '10:00',
      horaFin: '11:00',
    },
    ayer: hayAyer
      ? {
          alumno: { id: delDeAyerId, ...delDeAyer },
          fecha: ayer,
          horaDeLlegada: '10:05',
          horaInicio: '10:00',
          horaFin: '11:00',
        }
      : null,
  };
}

export interface EstadoDeLasRecuperaciones {
  /** Las recuperaciones de la academia, por fecha: `AAAA-MM-DD` y `HH:MM`. */
  recuperaciones: { fecha: string; hora_inicio: string; hora_fin: string; cierre_fecha: string }[];
  /** Las acciones de auditoría de las recuperaciones y del registro posterior, en orden. */
  auditoria: string[];
  asistencias: { tipo: string; fecha: string; registro_posterior: boolean; motivo: string | null; alumno_id: string }[];
}

/** Lo que la prueba comprueba en la base. Todo filtrado por `academia_id`. */
export async function leerEstadoDeLasRecuperaciones(academiaId: string): Promise<EstadoDeLasRecuperaciones> {
  return conLaAcademia(academiaId, async (tx) => {
    const recuperaciones = await tx.query<EstadoDeLasRecuperaciones['recuperaciones'][number]>(
      `SELECT to_char(r.fecha, 'YYYY-MM-DD') AS fecha, to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(r.hora_fin, 'HH24:MI') AS hora_fin,
              to_char(c.fecha, 'YYYY-MM-DD') AS cierre_fecha
         FROM recuperaciones_cierre r JOIN cierres c ON c.id = r.cierre_id AND c.academia_id = r.academia_id
        WHERE r.academia_id = $1::uuid ORDER BY r.fecha, r.hora_inicio`,
      [academiaId],
    );
    const auditoria = await tx.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND (accion LIKE 'RECUPERACION_%' OR accion = 'ASISTENCIA_POSTERIOR_REGISTRADA') ORDER BY fecha_hora, id`,
      [academiaId],
    );
    const asistencias = await tx.query<EstadoDeLasRecuperaciones['asistencias'][number]>(
      `SELECT tipo::text AS tipo, to_char(fecha, 'YYYY-MM-DD') AS fecha, registro_posterior, motivo, alumno_id::text AS alumno_id
         FROM asistencias WHERE academia_id = $1::uuid ORDER BY fecha, registrado_en`,
      [academiaId],
    );
    return {
      recuperaciones: recuperaciones.rows,
      auditoria: auditoria.rows.map((fila) => fila.accion),
      asistencias: asistencias.rows,
    };
  });
}
