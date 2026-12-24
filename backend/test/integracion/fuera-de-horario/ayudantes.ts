// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración (y un ajuste sembrado lleva quién y cuándo). No cambia lo que comprueban las pruebas.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo, urlAppPruebas } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  cambiarMatricula,
  CLAVES_DE_LA_ASISTENCIA,
  CLAVES_DE_LA_CLASE,
  CLAVES_DE_LAS_CLASES,
  CLAVES_DEL_ALUMNO,
  type EscenarioDeAsistencia,
  insertarAsistencia,
  filaAsistenciaValida,
  type OpcionesAlumnoDeAsistencia,
  type ResultadoApi,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { enviarPublico } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import {
  abrirCajaPara,
  cotizarRenovacion,
  crearAlumnoVencido,
  cuerpoCotizacionRenovacion,
  MES_DICIEMBRE,
  registrarRenovacion,
} from '../../utilidades/escenario-renovacion';
import {
  INSTANTES_DEL_14,
  LUNES_14_DIC,
  ocupacionDelDia,
  prepararEscenarioDe018b,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { crearAlumnoDeDiciembreConOrigen } from '../../utilidades/escenario-recuperables';
import {
  cuerpoInscripcion,
  insertarFila,
  llenarClase,
  type Objeto,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import { filaPagoValida, insertarPago } from '../../utilidades/pagos';
import { abrirRetenedor, type ClaseDePrueba, crearClaseDePrueba, type Retenedor } from '../../utilidades/planes-clases';
import { urlConOpciones } from '../../utilidades/ronda3';
import { crearUsuarioDePrueba, rutasRegistradas, type UsuarioDePrueba } from '../../utilidades/usuarios';
import { insertarHorariosDeClases } from '../../utilidades/horarios';

/**
 * Ayudantes de las pruebas protegidas de la 020 (asistencia autorizada en otro horario). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación de la 020, que no existe cuando se escriben.
 *
 * Fechas de las pruebas: el lunes 14/12/2026 es «hoy». La clase C es el lunes de 19:00 a 20:00 de A (`esc.lunes19`, hora con cupo 20: los «aforo 3» de la spec se prueban con 20 y 17 o 19 lugares ya ocupados). El alumno de las pruebas tiene su
 * matrícula de diciembre `VIGENTE` con la clase de los lunes de 18:00 a 19:00 (`esc.e.lunes`): a las 19:30 su clase ya terminó y C está en curso. Todo lo que cambia el estado de las filas se siembra como dueño de las tablas, como en la 018.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y tiempo
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_AUTORIZAR = '/api/asistencias/fuera-de-horario';
export const RUTA_CLASES_EN_CURSO = '/api/asistencias/fuera-de-horario/clases';
export const ACCION_AUTORIZADA = 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA';
export const MOTIVO_020 = 'Llegó a otra hora y pidió entrar a esta clase';

export const LUNES_14 = LUNES_14_DIC;
/** El lunes 14/12/2026 a las 19:30 de Lima: la clase de las 18:00 ya terminó y la de las 19:00 está en curso. */
export const AHORA_020 = enLima(LUNES_14, '19:30');
export { INSTANTES_DEL_14 };

/** Cómo se identifica al alumno: leyendo su QR (`contenido`) o buscándolo (`alumnoId`). */
export type Via = 'QR' | 'MANUAL';

// ---------------------------------------------------------------------------------------------------------------------
// La guardia («falta la ruta») y el escenario
// ---------------------------------------------------------------------------------------------------------------------

/** Falla con «falta la ruta …» si la funcionalidad de la 020 no está registrada: ninguna prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global). */
export function exigirRutasDe020(app: NestExpressApplication, opciones: { clases?: boolean } = {}): void {
  const registradas = new Set(rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`));
  const necesarias = ['POST /api/asistencias/fuera-de-horario'];
  if (opciones.clases !== false) necesarias.push('GET /api/asistencias/fuera-de-horario/clases');
  for (const ruta of necesarias) {
    if (!registradas.has(ruta)) {
      throw new Error(
        `Falta la ruta ${ruta}: la funcionalidad de la 020 (asistencia autorizada en otro horario) no existe todavía.`,
      );
    }
  }
}

export interface Escenario020 extends EscenarioMesSiguiente {
  /** Los entrenadores de las dos clases de las 19:00 de los lunes de más (la base no admite dos clases activas del mismo nivel ni del mismo entrenador en un bloque). */
  entrenador2: UsuarioDePrueba;
  entrenador3: UsuarioDePrueba;
  /** Otra clase de A de los lunes de 19:00 a 20:00, AVANZADO (para «otra clase D» y para dos clases en curso a la vez). */
  lunes19b: ClaseDePrueba;
  /** Una clase INTERMEDIO de A de los lunes de 19:00 a 20:00 (otro nivel que el del alumno). */
  lunes19Intermedio: ClaseDePrueba;
}

/**
 * La guardia de las rutas de la 020, el escenario de la 018b (A y B con sus usuarios, los planes, las clases —entre ellas el lunes BASICO de 19:00 a 20:00 de A y de B— y la tarea de faltas) y dos clases más del lunes a las 19:00 de A (AVANZADO e INTERMEDIO, con otros entrenadores). La guardia va primero:
 * sin la funcionalidad, la prueba falla enseguida con «falta la ruta».
 */
export async function prepararEscenarioDe020(
  ctx: AppCarnet,
  opciones: { clases?: boolean } = {},
): Promise<Escenario020> {
  exigirRutasDe020(ctx.app, opciones);
  const esc = await prepararEscenarioDe018b(ctx);
  const { e } = esc;
  const entrenador2 = await crearUsuarioDePrueba({
    academiaId: e.A.id,
    rol: 'ENTRENADOR',
    nombres: 'Rita',
    apellidos: 'Segundo Turno',
  });
  const entrenador3 = await crearUsuarioDePrueba({
    academiaId: e.A.id,
    rol: 'ENTRENADOR',
    nombres: 'Omar',
    apellidos: 'Tercer Turno',
  });
  return {
    ...esc,
    entrenador2,
    entrenador3,
    lunes19b: await crearClaseDePrueba(
      e.A.id,
      entrenador2.id,
      {
        nivel: 'AVANZADO',
        dia_semana: 1,
        hora_inicio: '19:00',
      },
      { cupo: 20 },
    ),
    lunes19Intermedio: await crearClaseDePrueba(
      e.A.id,
      entrenador3.id,
      {
        nivel: 'INTERMEDIO',
        dia_semana: 1,
        hora_inicio: '19:00',
      },
      { cupo: 20 },
    ),
  };
}

/**
 * La aplicación de pruebas con el reloj fijo cuya conexión a la base (`DATABASE_URL_APP`) trae la zona horaria de la sesión de PostgreSQL pedida: sirve para comprobar que la ventana y la fecha de la autorización no dependen de la zona de la base. Restaura la variable al terminar de crear la aplicación (las conexiones ya llevan la zona).
 */
export async function crearAppCarnetConZonaDeLaBase(zona: string): Promise<AppCarnet> {
  const original = process.env['DATABASE_URL_APP'];
  const urlOriginal = urlAppPruebas();
  process.env['DATABASE_URL_APP'] = urlConOpciones(urlOriginal, `-c TimeZone=${zona}`);
  try {
    return await crearAppCarnet();
  } finally {
    if (original === undefined) delete process.env['DATABASE_URL_APP'];
    else process.env['DATABASE_URL_APP'] = original;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesAlumno020 extends OpcionesAlumnoDeAsistencia {
  /** El nivel del alumno (`BASICO` por defecto). */
  nivel?: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
}

/**
 * Un alumno creado como lo hace el sistema (con usuario y QR) con su matrícula de diciembre de 2026 `VIGENTE` (del 1 al 31/12, 12 clases, ninguna usada y la clase de los lunes de 18:00 por defecto). Con `academia: 'B'`, el de B.
 */
export async function crearAlumno020(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  opciones: OpcionesAlumno020 = {},
): Promise<AlumnoDeAsistencia> {
  const { nivel, ...resto } = opciones;
  const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc, { ...resto, origen: false });
  if (nivel !== undefined) await cambiarAlumno(alumno.academiaId, alumno.alumnoId, { nivel });
  return alumno;
}

/**
 * Deja al alumno sin matrícula del día y con un pago de Yape en verificación (la renovación de diciembre por Yape antes de que la secretaria la apruebe): su matrícula de diciembre pasa a `FINALIZADA` y nace otra `RESERVADA` con el pago `PENDIENTE_VERIFICACION`. Es la de la 009
 * (`ponerPagoEnVerificacion`) con las fechas de diciembre, para que valga el 14/12.
 */
export async function ponerPagoEnVerificacionDeDiciembre(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  alumno: Pick<AlumnoDeAsistencia, 'academiaId' | 'alumnoId' | 'matriculaId' | 'claseId'>,
): Promise<{ matriculaId: string; pagoId: string }> {
  await cambiarMatricula(alumno.academiaId, alumno.matriculaId, { estado: 'FINALIZADA' });
  const matriculaId = randomUUID();
  await insertarFila('propietario', 'matriculas', alumno.academiaId, {
    id: matriculaId,
    alumno_id: alumno.alumnoId,
    plan_id: esc.e.plan.id,
    anio: 2026,
    mes: 12,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-31',
    clases_totales: 12,
    clases_usadas: 0,
    precio_plan: '120.00',
    monto_calculado: '120.00',
    estado: 'RESERVADA',
    reserva_vence_en: null,
    creado_en: new Date('2026-11-11T15:00:00.000Z'),
    actualizado_en: new Date('2026-11-11T15:00:00.000Z'),
  });
  await insertarHorariosDeClases(alumno.academiaId, matriculaId, [alumno.claseId]);
  const pago = filaPagoValida(alumno.academiaId, { alumnoId: alumno.alumnoId, matriculaId }, { monto: '120.00' });
  await insertarPago('propietario', alumno.academiaId, pago);
  return { matriculaId, pagoId: pago['id'] as string };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

function quitarIndefinidos(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/**
 * Un cuerpo válido de `autorizarAsistenciaSchema`: por QR (`contenido`) o manual (`alumnoId`), la clase, el motivo y una clave nueva. `sobre` cambia o agrega campos (`undefined` quita el campo).
 */
export function cuerpoAutorizar(
  alumno: Pick<AlumnoDeAsistencia, 'alumnoId' | 'contenido'>,
  claseId: string,
  via: Via = 'QR',
  sobre: Objeto = {},
): Objeto {
  const identidad: Objeto = via === 'QR' ? { contenido: alumno.contenido } : { alumnoId: alumno.alumnoId };
  return quitarIndefinidos({ ...identidad, claseId, motivo: MOTIVO_020, claveIdempotencia: randomUUID(), ...sobre });
}

type Cliente = Pick<AppCarnet, 'http'>;

/** `POST /api/asistencias/fuera-de-horario` con el cuerpo dado tal cual. */
export const autorizarCrudo = (ctx: Cliente, cookie: string | undefined, cuerpo: unknown): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_AUTORIZAR, cuerpo, { cookie });

/** `POST /api/asistencias/fuera-de-horario` con un cuerpo válido para ese alumno y esa clase. */
export const autorizar = (
  ctx: Cliente,
  cookie: string | undefined,
  alumno: Pick<AlumnoDeAsistencia, 'alumnoId' | 'contenido'>,
  claseId: string,
  via: Via = 'QR',
  sobre: Objeto = {},
): Promise<RespuestaApi> => autorizarCrudo(ctx, cookie, cuerpoAutorizar(alumno, claseId, via, sobre));

/** `GET /api/asistencias/fuera-de-horario/clases` con la consulta tal cual (por ejemplo, `?alumnoId=…`). */
export const clasesEnCursoCrudo = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_CLASES_EN_CURSO}${consulta}`, { cookie });

/** `GET /api/asistencias/fuera-de-horario/clases?alumnoId=…`. */
export const clasesEnCurso = (ctx: Cliente, cookie: string | undefined, alumnoId: string): Promise<RespuestaApi> =>
  clasesEnCursoCrudo(ctx, cookie, `?alumnoId=${alumnoId}`);

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelve la API
// ---------------------------------------------------------------------------------------------------------------------

export const CLAVES_DEL_RESULTADO_020 = ['alumno', 'asistencia', 'clase', 'clases', 'fueraDeHorario', 'repetida'];
export const CLAVES_DE_LA_MARCA = ['autorizadoPor', 'nivelDistinto'];
export const CLAVES_DEL_AUTORIZADOR = ['apellidos', 'nombres'];
export const CLAVES_DE_LA_CONSULTA_020 = ['alumno', 'claseNormalPendiente', 'clases', 'hoy'];
export const CLAVES_DE_UNA_CLASE_EN_CURSO = [
  'cuposLibres',
  'entrenador',
  'horaFin',
  'horaInicio',
  'id',
  'nivel',
  'nivelDistinto',
];
export { CLAVES_DE_LA_ASISTENCIA, CLAVES_DE_LA_CLASE, CLAVES_DE_LAS_CLASES, CLAVES_DEL_ALUMNO };

export interface ResultadoFueraDeHorario extends ResultadoApi {
  fueraDeHorario: { autorizadoPor: { nombres: string; apellidos: string }; nivelDistinto: boolean };
}

/** El resultado (`resultadoAsistenciaSchema` con `fueraDeHorario`) de una respuesta 201 (o 200 si `repetida`); si no lo es, falla con el estado y el cuerpo recibidos. */
export function resultadoDe020(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 201,
): ResultadoFueraDeHorario {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as ResultadoFueraDeHorario;
}

export interface ClaseEnCursoApi {
  id: string;
  nivel: string;
  horaInicio: string;
  horaFin: string;
  entrenador: { nombres: string; apellidos: string };
  cuposLibres: number;
  nivelDistinto: boolean;
}

export interface ConsultaEnCursoApi {
  hoy: string;
  alumno: { nivel: string };
  claseNormalPendiente: { horaInicio: string; horaFin: string } | null;
  clases: ClaseEnCursoApi[];
}

/** El cuerpo de la consulta de las clases en curso (200); si no lo es, falla con el estado y el cuerpo recibidos. */
export function consultaEnCursoDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): ConsultaEnCursoApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as ConsultaEnCursoApi;
}

// ---------------------------------------------------------------------------------------------------------------------
// Filas de `asistencias` autorizadas (leídas y sembradas como dueño)
// ---------------------------------------------------------------------------------------------------------------------

/** Las asistencias autorizadas (`FUERA_HORARIO`) de un alumno, de la más antigua a la más nueva. */
export async function autorizadasDe(academiaId: string, alumnoId: string) {
  return (await asistenciasDe(academiaId, alumnoId)).filter((fila) => fila.tipo === 'FUERA_HORARIO');
}

export interface OpcionesDeAutorizadaSembrada {
  academia?: 'A' | 'B';
  alumnoId: string;
  matriculaId: string;
  claseId: string;
  /** `AAAA-MM-DD` (por defecto, hoy: el lunes 14/12/2026). */
  fecha?: string;
  /** Por defecto, hoy a las 19:30 de Lima. */
  llegadaEn?: Date;
  registradoPor?: string;
  claveIdempotencia?: string;
}

/**
 * Siembra, como dueño de las tablas, una asistencia autorizada (`FUERA_HORARIO`, `QR`, `PUNTUAL`) como las que insertan a mano las pruebas protegidas de la 009: la base no exige la coherencia (DT-2), solo `asistencias_un_dia_key`. No suma `clases_usadas` ni cubre faltas.
 */
export async function sembrarAutorizada(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeAutorizadaSembrada,
): Promise<{ id: string }> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const llegada = opciones.llegadaEn ?? AHORA_020;
  const fila = filaAsistenciaValida(
    {
      alumnoId: opciones.alumnoId,
      matriculaId: opciones.matriculaId,
      claseId: opciones.claseId,
      usuarioId: opciones.registradoPor ?? (esB ? e.secretariaB.id : e.secretariaA.id),
    },
    {
      tipo: 'FUERA_HORARIO',
      fecha: opciones.fecha ?? LUNES_14,
      llegada_en: llegada,
      registrado_en: llegada,
      estado_llegada: 'PUNTUAL',
      ...(opciones.claveIdempotencia === undefined ? {} : { clave_idempotencia: opciones.claveIdempotencia }),
    },
  );
  await insertarAsistencia('propietario', academiaId, fila);
  return { id: fila['id'] as string };
}

/** Siembra, como dueño de las tablas, una asistencia `NORMAL` (o de otro tipo) del alumno en su clase, por defecto hoy a las 18:05 de Lima. */
export async function sembrarAsistenciaDeHoy(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: {
    alumnoId: string;
    matriculaId: string;
    claseId: string;
    tipo?: 'NORMAL' | 'FUERA_HORARIO';
    fecha?: string;
    llegadaEn?: Date;
    claveIdempotencia?: string;
  },
): Promise<{ id: string }> {
  const llegada = opciones.llegadaEn ?? enLima(LUNES_14, '18:05');
  const fila = filaAsistenciaValida(
    {
      alumnoId: opciones.alumnoId,
      matriculaId: opciones.matriculaId,
      claseId: opciones.claseId,
      usuarioId: esc.e.secretariaA.id,
    },
    {
      tipo: opciones.tipo ?? 'NORMAL',
      fecha: opciones.fecha ?? LUNES_14,
      llegada_en: llegada,
      registrado_en: llegada,
      estado_llegada: 'PUNTUAL',
      ...(opciones.claveIdempotencia === undefined ? {} : { clave_idempotencia: opciones.claveIdempotencia }),
    },
  );
  await insertarAsistencia('propietario', esc.e.A.id, fila);
  return { id: fila['id'] as string };
}

/** Ocupa `cantidad` lugares de la clase en el mes de «ahora» con matrículas `VIGENTE` de alumnos inventados (la hora tiene cupo 20). */
export function ocuparClase(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  claseId: string,
  cantidad: number,
  opciones: { ahora?: Date; estado?: 'VIGENTE' | 'RESERVADA'; reservaVenceEn?: Date | null } = {},
): Promise<void> {
  return llenarClase(esc.e.A.id, claseId, esc.e.plan.id, cantidad, { ahora: AHORA_020, ...opciones });
}

/** Cuántas autorizadas (`FUERA_HORARIO`) de la clase con esa fecha hay en la academia. */
export async function contarAutorizadasEn(academiaId: string, claseId: string, fecha: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM asistencias WHERE academia_id = $1::uuid AND clase_id = $2::uuid AND fecha = $3::date AND tipo = 'FUERA_HORARIO'::tipo_asistencia`,
    [academiaId, claseId, fecha],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

/**
 * La ocupación de la clase ese día según la spec, calculada con SQL independiente de la implementación: las matrículas que ocupan cupo en el mes del día (`VIGENTE`, o `RESERVADA` sin vencer en `ahora`) que incluyen la clase, más las agendadas `AGENDADA` de la clase ese día, más las
 * autorizadas de la clase ese día.
 */
export async function ocupacionDe020(academiaId: string, claseId: string, fecha: string, ahora: Date): Promise<number> {
  return (
    (await ocupacionDelDia(academiaId, claseId, fecha, ahora)) + (await contarAutorizadasEn(academiaId, claseId, fecha))
  );
}

/** `clases_usadas` de una matrícula, leído como dueño. */
export async function usadasDe(academiaId: string, matriculaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT clases_usadas::int AS n FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, matriculaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Retenciones para las carreras deterministas (se usan con `conRetencion`)
// ---------------------------------------------------------------------------------------------------------------------

/** Retiene con `SELECT … FOR UPDATE` la matrícula: quien la pida bloqueada (la autorización, el marcado, el registro posterior, la tarea de faltas…) queda esperando. */
export function retenerMatricula(academiaId: string, matriculaId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar('SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
      academiaId,
      matriculaId,
    ]);
  };
}

/** Retiene con `SELECT … FOR UPDATE` las faltas del alumno (las que toma `bloquearFaltasDelDia`). */
export function retenerFaltasDe(academiaId: string, alumnoId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar(
      'SELECT id FROM inasistencias WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
      [academiaId, alumnoId],
    );
  };
}

/** Ninguna respuesta es un 5xx ni menciona un interbloqueo, y el registro técnico tampoco. */
export const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

/** La «hora de Lima» (`HH:MM`) de un instante, para comparar con `horaLlegada` sin depender de la zona del proceso. */
export const horaDeLima = (instante: Date): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(instante);

// ---------------------------------------------------------------------------------------------------------------------
// Qué filas cambió una petición, y una falla forzada después de la auditoría
// ---------------------------------------------------------------------------------------------------------------------

/** Todas las tablas del negocio de A y de B (filas como texto JSON), para comparar antes y después de una petición. */
export const fotoDeLasTablas = (esc: Pick<EscenarioDeAsistencia, 'e'>): Promise<Record<string, string[]>> =>
  instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

export interface DiferenciaDeTabla {
  /** Ids de las filas que no estaban antes. */
  agregadas: string[];
  /** Ids de las filas que ya no están. */
  quitadas: string[];
  /** Ids de las filas que siguen pero con otro contenido. */
  cambiadas: string[];
}

/**
 * Las tablas que cambiaron entre dos fotos, con los ids de las filas agregadas, quitadas y cambiadas. Una tabla sin `id` (por ejemplo `matricula_clases`) usa el texto completo de la fila como identidad: solo puede tener filas agregadas o quitadas.
 */
export function diferenciasDe(
  antes: Record<string, string[]>,
  despues: Record<string, string[]>,
): Record<string, DiferenciaDeTabla> {
  const resultado: Record<string, DiferenciaDeTabla> = {};
  for (const tabla of new Set([...Object.keys(antes), ...Object.keys(despues)])) {
    const clave = (fila: string): string => {
      const id = (JSON.parse(fila) as { id?: unknown }).id;
      return typeof id === 'string' ? id : fila;
    };
    const filasAntes = new Map((antes[tabla] ?? []).map((fila) => [clave(fila), fila]));
    const filasDespues = new Map((despues[tabla] ?? []).map((fila) => [clave(fila), fila]));
    const diferencia: DiferenciaDeTabla = { agregadas: [], quitadas: [], cambiadas: [] };
    for (const [id, fila] of filasDespues) {
      const previa = filasAntes.get(id);
      if (previa === undefined) diferencia.agregadas.push(id);
      else if (previa !== fila) diferencia.cambiadas.push(id);
    }
    for (const id of filasAntes.keys()) if (!filasDespues.has(id)) diferencia.quitadas.push(id);
    if (diferencia.agregadas.length + diferencia.quitadas.length + diferencia.cambiadas.length > 0) {
      resultado[tabla] = diferencia;
    }
  }
  return resultado;
}

/**
 * Hace fallar (`P0001`) todo `INSERT` en `auditoria` de la acción de la 020 en la academia indicada, con un disparador temporal que se crea y se borra aquí con el dueño de las tablas: la auditoría es lo último que se escribe, así que una falla ahí deshace todo lo demás. Devuelve la función que lo quita
 * (la prueba la llama siempre, también si falla).
 */
export async function forzarFallaDeLaAuditoriaEn(academiaId: string): Promise<() => Promise<void>> {
  const sufijo = academiaId.replaceAll('-', '').slice(0, 12);
  const funcion = `zz_falla_auditoria_020_${sufijo}`;
  await ejecutarComo(
    'propietario',
    `CREATE FUNCTION public.${funcion}() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
     AS $$ BEGIN RAISE EXCEPTION 'Falla forzada por la prueba' USING ERRCODE = 'P0001'; END $$`,
  );
  await ejecutarComo('propietario', `REVOKE ALL ON FUNCTION public.${funcion}() FROM PUBLIC`);
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER ${funcion} AFTER INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.academia_id = '${academiaId}'::uuid AND NEW.accion = '${ACCION_AUTORIZADA}') EXECUTE FUNCTION public.${funcion}()`,
  );
  return async () => {
    await ejecutarComo('propietario', `DROP TRIGGER IF EXISTS ${funcion} ON public.auditoria`);
    await ejecutarComo('propietario', `DROP FUNCTION IF EXISTS public.${funcion}()`);
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Las demás operaciones que piden cupo en C hoy (criterios 12 y 22)
// ---------------------------------------------------------------------------------------------------------------------

export interface OperacionDeCupo {
  nombre: string;
  /** Estado HTTP con el que responde cuando gana el último lugar. */
  estadoSiGana: number;
  /** Arma lo que la operación necesita (alumno, solicitud, caja) y devuelve el envío, sin enviar todavía. */
  preparar: () => Promise<() => Promise<RespuestaApi>>;
}

/**
 * Las operaciones de cupo que compiten con la autorización por el último lugar de la clase C (el lunes de 19:00 a 20:00) el lunes 14/12/2026 a las 19:30: el envío de la inscripción pública de diciembre, la renovación en efectivo de diciembre (renovación tardía de un alumno vencido), el cambio de
 * horario que agrega C y el cobro tras un rechazo de una matrícula de diciembre que incluye C. Todas con el plan de una clase por semana de A. El `PUT` que baja el cupo se prueba aparte (otra forma de responder).
 */
export function operacionesDeCupo(
  ctx: AppCarnet,
  esc: Escenario020,
  cookies: { secretaria: string },
): OperacionDeCupo[] {
  const C = esc.lunes19.id;
  return [
    {
      nombre: 'el envío de la inscripción pública',
      estadoSiGana: 201,
      preparar: async () => {
        const cuerpo = await cuerpoInscripcion(esc.e, { plan: esc.planUnDia, clases: [esc.lunes19], ahora: AHORA_020 });
        return () => enviarPublico(ctx, cuerpo);
      },
    },
    {
      nombre: 'la renovación en efectivo de diciembre',
      estadoSiGana: 201,
      preparar: async () => {
        await abrirCajaPara(esc, AHORA_020);
        const alumno = await crearAlumnoVencido(ctx, esc);
        const seleccion = { mes: MES_DICIEMBRE, planId: esc.planUnDia.id, claseIds: [C] };
        const cotizacion = await cotizarRenovacion(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          cuerpoCotizacionRenovacion(seleccion),
        );
        expect(cotizacion.status, `la cotización de la renovación: ${cotizacion.texto.slice(0, 300)}`).toBe(200);
        const total = String((cotizacion.body?.['cotizacion'] as { monto?: string } | undefined)?.monto);
        return async () =>
          (
            await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
              total,
              seleccion: { planId: esc.planUnDia.id, claseIds: [C] },
            })
          ).respuesta;
      },
    },
    {
      nombre: 'el cambio de horario que agrega C',
      estadoSiGana: 200,
      preparar: async () => {
        const alumno = await crearAlumno020(ctx, esc, { claseIds: [esc.sabado17.id] });
        await cambiarMatricula(alumno.academiaId, alumno.matriculaId, { plan_id: esc.planUnDia.id });
        return () => cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [C]);
      },
    },
    {
      nombre: 'el cobro tras un rechazo',
      estadoSiGana: 201,
      preparar: async () => {
        await abrirCajaPara(esc, AHORA_020);
        const rechazada = await sembrarRechazada(esc.e, {
          planId: esc.planUnDia.id,
          claseIds: [C],
          ahora: AHORA_020,
        });
        return () =>
          ctx.http.post(rutaCobro(rechazada.solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria });
      },
    },
  ];
}

/**
 * Detiene la escritura de la autorizada justo después de que decidió: crea un disparador temporal que, antes de cada `INSERT` de una `FUERA_HORARIO` de la academia, pide un bloqueo consultivo de la transacción que esta prueba ya retiene. La autorización que llega a escribir queda esperando
 * (con la matrícula del alumno todavía bloqueada) y ya leyó «ahora»: así la prueba puede mover el reloj antes de dejar pasar a la operación que espera detrás. El bloqueo se suelta con `retenedor.liberar(…)` y el disparador se quita con `quitar()` (la prueba lo llama siempre, también si falla).
 */
export async function detenerLaEscrituraDeAutorizadas(
  academiaId: string,
): Promise<{ retenedor: Retenedor; quitar: () => Promise<void> }> {
  const sufijo = academiaId.replaceAll('-', '').slice(0, 12);
  const funcion = `zz_detiene_020_${sufijo}`;
  await ejecutarComo(
    'propietario',
    `CREATE FUNCTION public.${funcion}() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
     AS $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('detiene-020:' || NEW.academia_id::text)); RETURN NEW; END $$`,
  );
  await ejecutarComo('propietario', `REVOKE ALL ON FUNCTION public.${funcion}() FROM PUBLIC`);
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER ${funcion} BEFORE INSERT ON public.asistencias FOR EACH ROW
       WHEN (NEW.academia_id = '${academiaId}'::uuid AND NEW.tipo = 'FUERA_HORARIO'::tipo_asistencia) EXECUTE FUNCTION public.${funcion}()`,
  );
  const retenedor = await abrirRetenedor(academiaId);
  await retenedor.consultar('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1::text))', [
    `detiene-020:${academiaId}`,
  ]);
  return {
    retenedor,
    quitar: async () => {
      await ejecutarComo('propietario', `DROP TRIGGER IF EXISTS ${funcion} ON public.asistencias`);
      await ejecutarComo('propietario', `DROP FUNCTION IF EXISTS public.${funcion}()`);
    },
  };
}
