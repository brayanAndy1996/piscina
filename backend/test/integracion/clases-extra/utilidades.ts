// spec: 045-clases-extra (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { type CobroSembrado, type Mes, sembrarCobro, sembrarPagoConfirmado } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { prepararEscenarioDe018b } from '../../utilidades/escenario-agenda';
import { en, filaAsistenciaValida, insertarAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { ponerCupos } from '../../utilidades/cupos-por-hora';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { type ClaseDePrueba, crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { ejecutarTransaccion } from '../../utilidades/pagos';
import {
  CLAVE_COMUN,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  dniInventado,
  rutasRegistradas,
} from '../../utilidades/usuarios';

/**
 * Utilidades de las pruebas protegidas de la 045a (clases extra y varias por día). Solo usan SQL, HTTP y los contratos públicos de `specs/045-clases-extra/spec.md` y `plan.md`: no importan nada de la implementación.
 * Reutilizan el escenario de la 018b (A y B con sus usuarios, el plan, las clases, la caja y la tarea de faltas).
 *
 * Fechas: marzo de 2027 empieza en lunes; el «ahora» por defecto es el lunes 22/03 a las 10:00 de Lima. Las matrículas, las extras y las asistencias se siembran como dueño de las tablas; toda lectura como dueño filtra por academia.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Fechas y rutas
// ---------------------------------------------------------------------------------------------------------------------

export const SAB13 = '2027-03-13';
export const LUN15 = '2027-03-15';
export const SAB20 = '2027-03-20';
export const LUN22 = '2027-03-22';
export const MAR23 = '2027-03-23';
export const MIE24 = '2027-03-24';
export const JUE25 = '2027-03-25';
export const VIE26 = '2027-03-26';
export const SAB27 = '2027-03-27';
export const LUN29 = '2027-03-29';
export const MAR30 = '2027-03-30';
export const MIE31 = '2027-03-31';
export const JUE1_ABR = '2027-04-01';
export const MARZO: Mes = { anio: 2027, mes: 3 };
export const ABRIL: Mes = { anio: 2027, mes: 4 };

export const AHORA = enLima(LUN22, '10:00');

export const rutaClasesExtra = (alumnoId: string): string => `/api/alumnos/${alumnoId}/clases-extra`;
export const rutaOfertaExtra = (alumnoId: string): string => `${rutaClasesExtra(alumnoId)}/oferta`;

export const ACCION_ASIGNADAS = 'CLASES_EXTRA_ASIGNADAS';
export const ACCION_QUITADAS = 'CLASES_EXTRA_QUITADAS';
export const CAUSA_PLAN_COMPLETO = 'Completó las clases del plan';

// ---------------------------------------------------------------------------------------------------------------------
// Las guardias («falta la funcionalidad») y el escenario
// ---------------------------------------------------------------------------------------------------------------------

/** Falla con un mensaje claro si la migración de la 045a no agregó `recuperaciones_agendadas.matricula_id`. */
export async function exigirColumnaDeExtras(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'recuperaciones_agendadas' AND column_name = 'matricula_id'`,
  );
  if ((rows[0] as { n: number }).n === 0) {
    throw new Error(
      'Falta la funcionalidad de la 045a: la migración de clases extra no está aplicada (falta la columna `recuperaciones_agendadas.matricula_id`).',
    );
  }
}

const RUTAS_DE_LA_045A: readonly RegExp[] = [
  /^GET \/api\/alumnos\/:\w+\/clases-extra$/,
  /^GET \/api\/alumnos\/:\w+\/clases-extra\/oferta$/,
  /^POST \/api\/alumnos\/:\w+\/clases-extra$/,
];

/** Falla con un mensaje claro si alguna de las tres rutas de clases extra no existe (sin ella, el 401 del guardia global o el 404 darían falsos positivos). */
export function exigirRutasDe045(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_045A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 045a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

export interface Escenario045 extends EscenarioMesSiguiente {
  /** BASICO de A: jueves 18:00 (otro entrenador), viernes 19:00, sábado 18:00, miércoles 20:00 y martes 19:00. */
  jueves18: ClaseDePrueba;
  viernes19: ClaseDePrueba;
  sabado18: ClaseDePrueba;
  miercoles20: ClaseDePrueba;
  martes19: ClaseDePrueba;
  /** INTERMEDIO de A, jueves 18:00 (misma hora que `jueves18`) y lunes 19:00 (misma hora que `lunes19`). */
  interJueves18: ClaseDePrueba;
  interLunes19: ClaseDePrueba;
  /** BASICO de B, jueves 18:00. */
  jueves18B: ClaseDePrueba;
}

/**
 * El escenario de la 018b con las clases que piden las pruebas de las extras y el cupo 20 en sus horas. Primero exige la columna (salvo `columna: false`) y las tres rutas de la 045a (salvo `rutas: false`, para las pruebas que solo usan el marcado).
 */
export async function prepararEscenarioDe045(
  ctx: AppCarnet,
  opciones: { rutas?: boolean; columna?: boolean } = {},
): Promise<Escenario045> {
  if (opciones.columna !== false) await exigirColumnaDeExtras();
  if (opciones.rutas !== false) exigirRutasDe045(ctx.app);
  const esc = await prepararEscenarioDe018b(ctx);
  const { e } = esc;
  const otro = async (academiaId: string) => (await crearEntrenadorDePrueba(academiaId)).id;
  const clase = (academiaId: string, entrenadorId: string, dia: number, hora: string, nivel = 'BASICO') =>
    crearClaseDePrueba(academiaId, entrenadorId, { nivel, dia_semana: dia, hora_inicio: hora }, { cupo: 20 });
  const inter = await otro(e.A.id);
  const clases = {
    jueves18: await clase(e.A.id, await otro(e.A.id), 4, '18:00'),
    viernes19: await clase(e.A.id, e.entrenadorA.id, 5, '19:00'),
    sabado18: await clase(e.A.id, e.entrenadorA.id, 6, '18:00'),
    miercoles20: await clase(e.A.id, e.entrenadorA.id, 3, '20:00'),
    martes19: await clase(e.A.id, e.entrenadorA.id, 2, '19:00'),
    interJueves18: await clase(e.A.id, inter, 4, '18:00', 'INTERMEDIO'),
    interLunes19: await clase(e.A.id, inter, 1, '19:00', 'INTERMEDIO'),
    jueves18B: await clase(e.B.id, e.lunesB.entrenador_id, 4, '18:00'),
  };
  const cupos = { '08:00': 20, '10:00': 20, '17:00': 20, '18:00': 20, '19:00': 20, '20:00': 20 };
  await ponerCupos(e.A.id, cupos);
  await ponerCupos(e.B.id, cupos);
  return { ...esc, ...clases };
}

/** Fija el reloj en `instante` y devuelve las sesiones de A y de B firmadas para ese instante. */
export const sesiones = (ctx: AppCarnet, esc: Escenario045, instante: Date) => en(ctx, esc, instante);

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos con su matrícula de marzo de 2027
// ---------------------------------------------------------------------------------------------------------------------

export interface AlumnoExtra {
  academiaId: string;
  alumnoId: string;
  matriculaId: string;
  usuarioId: string;
  dni: string;
  token: string;
  contenido: string;
  cobro: CobroSembrado;
}

export interface OpcionesDeAlumnoExtra {
  academia?: 'A' | 'B';
  /** Por defecto, lunes, miércoles y viernes a las 18:00 de su academia. */
  claseIds?: readonly string[];
  planId?: string;
  /** `clases_usadas` (0) y `clases_totales` (12). */
  usadas?: number;
  totales?: number;
  /** `creado_en` de la matrícula (por defecto, el 25/02 a las 10:00: el horario está incluido todo marzo). */
  creadaEn?: Date;
  /** `fecha_inicio` (por defecto, el 1/03). */
  fechaInicio?: string;
  nivel?: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
  dni?: string;
  nombres?: string;
  apellidos?: string;
  /** Con un pago `CONFIRMADO` (lo exige la tarea de faltas). */
  pagado?: boolean;
  /** Los meses pagados desde marzo (1). */
  meses?: number;
}

/** Un alumno `ALUMNO_ACTIVO` con cuenta, QR y su matrícula `VIGENTE` de marzo de 2027, sembrado como dueño. */
export async function alumnoDeMarzo(esc: Escenario045, o: OpcionesDeAlumnoExtra = {}): Promise<AlumnoExtra> {
  const esB = o.academia === 'B';
  const { e } = esc;
  const academiaId = esB ? e.B.id : e.A.id;
  const dni = o.dni ?? dniInventado();
  const creadaEn = o.creadaEn ?? enLima('2027-02-25', '10:00');
  const cobro = await sembrarCobro({
    academiaId,
    planId: o.planId ?? (esB ? e.planB.id : e.plan.id),
    claseIds: o.claseIds ?? (esB ? [e.lunesB.id, e.miercolesB.id, e.viernesB.id] : lmv(esc)),
    desde: MARZO,
    meses: o.meses ?? 1,
    conSolicitud: false,
    estado: 'VIGENTE',
    estadoAlumno: 'ALUMNO_ACTIVO',
    clasesTotales: o.totales ?? 12,
    precioPlan: '120.00',
    creadoEn: creadaEn,
    dni,
    nombres: o.nombres ?? 'Luis',
    apellidos: o.apellidos ?? 'Quispe Rojas',
  });
  const matriculaId = cobro.matriculaIds[0] as string;
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET clases_usadas = $3::smallint, fecha_inicio = $4::date WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, matriculaId, o.usadas ?? 0, o.fechaInicio ?? '2027-03-01'],
    { academiaId },
  );
  const usuario = await crearUsuarioDePrueba({ academiaId, rol: 'ALUMNO', dni, clave: CLAVE_COMUN });
  const token = randomBytes(32).toString('base64url');
  await ejecutarComo(
    'propietario',
    `UPDATE alumnos SET usuario_id = $3::uuid, nivel = $4::nivel_natacion WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, cobro.alumnoId, usuario.id, o.nivel ?? 'BASICO'],
    { academiaId },
  );
  await fijarQr(academiaId, cobro.alumnoId, { token });
  if (o.pagado) {
    await sembrarPagoConfirmado(cobro, {
      cajaId: esc.cajaA,
      usuarioId: e.secretariaA.id,
      registradoEn: creadaEn,
    });
  }
  return {
    academiaId,
    alumnoId: cobro.alumnoId,
    matriculaId,
    usuarioId: usuario.id,
    dni,
    token,
    contenido: `AQ1:${token}`,
    cobro,
  };
}

/** Las clases de los lunes, miércoles y viernes a las 18:00 de A. */
export const lmv = (esc: Escenario045): string[] => [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id];

/** La cookie del panel del alumno, firmada en `instante`. */
export const cookieDelAlumno = (a: AlumnoExtra, instante: Date): string =>
  cookieDeUsuario({ id: a.usuarioId, academiaId: a.academiaId, rol: 'ALUMNO' }, instante);

export async function usadasDe(a: Pick<AlumnoExtra, 'academiaId' | 'matriculaId'>): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT clases_usadas::int AS n FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [a.academiaId, a.matriculaId],
    { academiaId: a.academiaId },
  );
  return (rows[0] as { n: number }).n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Extras sembradas y leídas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaExtra {
  id: string;
  alumno_id: string;
  matricula_id: string;
  clase_recuperable_id: string | null;
  clase_id: string;
  fecha: string;
  estado: 'AGENDADA' | 'CANCELADA';
  asistencia_id: string | null;
  agendada_por: string;
  motivo_cancelacion: string | null;
  clave_idempotencia: string;
}

/** Siembra una extra `AGENDADA` del alumno (o `CANCELADA`) en esa clase y fecha; devuelve su id. */
export async function sembrarExtra(
  esc: Escenario045,
  a: Pick<AlumnoExtra, 'academiaId' | 'alumnoId' | 'matriculaId'>,
  claseId: string,
  fecha: string,
  opciones: { cancelada?: boolean } = {},
): Promise<string> {
  const id = randomUUID();
  const secretaria = a.academiaId === esc.e.B.id ? esc.e.secretariaB.id : esc.e.secretariaA.id;
  const pasos: { sql: string; valores?: unknown[] }[] = [
    {
      sql: `INSERT INTO recuperaciones_agendadas (id, academia_id, matricula_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, 'AGENDADA'::estado_recuperacion_agendada, $7::uuid, $8::timestamptz, $9::uuid, $8::timestamptz)`,
      valores: [
        id,
        a.academiaId,
        a.matriculaId,
        a.alumnoId,
        claseId,
        fecha,
        secretaria,
        enLima('2027-03-01', '09:00').toISOString(),
        randomUUID(),
      ],
    },
  ];
  if (opciones.cancelada) {
    pasos.push({
      sql: `UPDATE recuperaciones_agendadas SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = $3::uuid, cancelada_en = $4::timestamptz,
              motivo_cancelacion = 'Se quitó para la prueba', actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [a.academiaId, id, secretaria, enLima('2027-03-02', '09:00').toISOString()],
    });
  }
  await ejecutarTransaccion('propietario', { academiaId: a.academiaId }, pasos);
  return id;
}

/** Las extras (las agendadas con `matricula_id`) de un alumno, por fecha y hora de su clase. */
export async function extrasDe(a: Pick<AlumnoExtra, 'academiaId' | 'alumnoId'>): Promise<FilaExtra[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT r.id, r.alumno_id, r.matricula_id, r.clase_recuperable_id, r.clase_id, to_char(r.fecha, 'YYYY-MM-DD') AS fecha, r.estado::text AS estado,
            r.asistencia_id, r.agendada_por, r.motivo_cancelacion, r.clave_idempotencia
       FROM recuperaciones_agendadas r JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
      WHERE r.academia_id = $1::uuid AND r.alumno_id = $2::uuid AND r.matricula_id IS NOT NULL
      ORDER BY r.fecha, c.hora_inicio, r.id`,
    [a.academiaId, a.alumnoId],
    { academiaId: a.academiaId },
  );
  return rows as FilaExtra[];
}

/** Las extras `AGENDADA` de un alumno. */
export async function extrasVigentesDe(a: Pick<AlumnoExtra, 'academiaId' | 'alumnoId'>): Promise<FilaExtra[]> {
  return (await extrasDe(a)).filter((fila) => fila.estado === 'AGENDADA');
}

/** Asistencia de la extra sembrada como dueño (tipo `RECUPERACION`, matrícula de M) y enlazada a ella; suma 1 a `clases_usadas`. */
export async function sembrarAsistenciaDeExtra(
  esc: Escenario045,
  a: AlumnoExtra,
  extraId: string,
  claseId: string,
  llegada: Date,
  fecha: string,
): Promise<string> {
  const fila = filaAsistenciaValida(
    { alumnoId: a.alumnoId, matriculaId: a.matriculaId, claseId, usuarioId: esc.e.secretariaA.id },
    { tipo: 'RECUPERACION', fecha, llegada_en: llegada, registrado_en: llegada },
  );
  await insertarAsistencia('propietario', a.academiaId, fila);
  await ejecutarTransaccion('propietario', { academiaId: a.academiaId }, [
    {
      sql: `UPDATE recuperaciones_agendadas SET asistencia_id = $3::uuid, actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [a.academiaId, extraId, fila['id'], llegada.toISOString()],
    },
    {
      sql: `UPDATE matriculas SET clases_usadas = clases_usadas + 1 WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [a.academiaId, a.matriculaId],
    },
  ]);
  return fila['id'] as string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones y respuestas
// ---------------------------------------------------------------------------------------------------------------------

type Cliente = Pick<AppCarnet, 'http'>;

export interface Pedida {
  claseId: string;
  fecha: string;
  claveIdempotencia: string;
}

export const pedir = (claseId: string, fecha: string, claveIdempotencia: string = randomUUID()): Pedida => ({
  claseId,
  fecha,
  claveIdempotencia,
});

export function cambiarExtras(
  ctx: Cliente,
  cookie: string | undefined,
  alumnoId: string,
  cuerpo: { asignar?: readonly unknown[]; quitar?: readonly unknown[] } & Objeto,
  consulta = '',
): Promise<RespuestaApi> {
  return ctx.http.post(`${rutaClasesExtra(alumnoId)}${consulta}`, { asignar: [], quitar: [], ...cuerpo }, { cookie });
}

export const verExtras = (
  ctx: Cliente,
  cookie: string | undefined,
  alumnoId: string,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${rutaClasesExtra(alumnoId)}${consulta}`, { cookie });

export const verOferta = (
  ctx: Cliente,
  cookie: string | undefined,
  alumnoId: string,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${rutaOfertaExtra(alumnoId)}${consulta}`, { cookie });

export interface MesDeExtras {
  clasesTotales: number;
  clasesUsadas: number;
  restantes: number;
  enSuHorario: number;
  extras: number;
  porAsignar: number;
  hasta: string;
}

export interface ExtraApi {
  id: string;
  fecha: string;
  horaInicio: string;
  estadoVisible: string;
}

export interface CuerpoDeExtras {
  hoy: string;
  mes: MesDeExtras | null;
  clasesExtra: ExtraApi[];
}

export const CLAVES_DEL_MES = [
  'clasesTotales',
  'clasesUsadas',
  'enSuHorario',
  'extras',
  'hasta',
  'porAsignar',
  'restantes',
];

/** El cuerpo `{ hoy, mes, clasesExtra }` de un 200 (o del estado dado). */
export function extrasApi(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 200): CuerpoDeExtras {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as CuerpoDeExtras;
}

/** El mes de la respuesta, que no puede ser nulo. */
export function mesDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 200): MesDeExtras {
  const { mes } = extrasApi(respuesta, estado);
  expect(mes, `la respuesta debe traer el mes: ${respuesta.texto.slice(0, 300)}`).toBeTruthy();
  return mes as MesDeExtras;
}

export const codigoDe = (respuesta: Pick<RespuestaApi, 'body'>): string | undefined => {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
};

export const resumen = (respuesta: Pick<RespuestaApi, 'status' | 'body'>): [number, string | undefined] => [
  respuesta.status,
  codigoDe(respuesta),
];

export function detallesDe(respuesta: Pick<RespuestaApi, 'body'>): Objeto {
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Objeto) : {};
}

/** Las horas sin lugar de un `SIN_CUPO` de clases extra: `{ fecha, horaInicio }`, ordenadas. */
export function sinLugar(respuesta: Pick<RespuestaApi, 'body'>): { fecha: string; horaInicio: string }[] {
  const horas = detallesDe(respuesta)['horas'];
  expect(Array.isArray(horas), 'SIN_CUPO debe traer `detalles.horas`').toBe(true);
  return (horas as { fecha: string; horaInicio: string }[])
    .map(({ fecha, horaInicio }) => ({ fecha, horaInicio }))
    .sort((a, b) => `${a.fecha} ${a.horaInicio}`.localeCompare(`${b.fecha} ${b.horaInicio}`));
}

export const auditoriasDe = (academiaId: string, accion?: string) => leerAuditoriaDeAcademia(academiaId, accion);

/** Un instante de Lima de una fecha y una hora. */
export { enLima };
