// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 3 y 4; D-43, punto 16): la ficha del entrenador pierde `esMenor`, el tipo de sangre, el seguro, el contacto de emergencia y el parentesco y teléfono del apoderado, que pasan a lo prohibido; las claves de la ficha del personal no cambian).
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { enLima } from './caja';
import { type AlumnoDeAsistencia, cambiarMatricula, en, type EscenarioDeAsistencia } from './escenario-asistencia';
import { type AppCarnet, cambiarAlumno, fijarQr } from './escenario-carnet';
import { prepararEscenarioDe009b } from './escenario-faltas';
import { type DatosSembrados, type RespuestaCruda } from './escenario-panel';
import { crearAlumnoDeNoviembre } from './escenario-renovacion';
import { filaValida, insertarFila, sembrarSolicitud, type SolicitudSembrada } from './inscripciones';
import { filaPagoValida, insertarPago } from './pagos';
import { type ClaseDePrueba, crearClaseDePrueba, crearPlanDePrueba, type PlanDePrueba } from './planes-clases';
import { cookieDeUsuario, crearUsuarioDePrueba, rutasRegistradas, type UsuarioDePrueba } from './usuarios';
import { insertarHorariosDeClases } from './horarios';

/**
 * Utilidades de las pruebas protegidas de la 012 (panel del entrenador y ficha del alumno). Solo usan SQL, HTTP y los contratos públicos: no importan nada
 * de la implementación nueva. Reutilizan el escenario de la 009b (A y B con sus usuarios, el plan, las clases, la caja de hoy y la tabla de faltas) y le suman
 * lo que la 012 necesita: dos entrenadores con clases propias (E1 con c1 y c1b, E2 con c2 y c2b), un tercero sin clases y dos planes de una y de dos clases por
 * semana (para probar el cambio de horario de la 010c). Lo que todavía no existe (las cuatro rutas nuevas) se exige con un mensaje claro: ninguna prueba pasa
 * por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_MI_HORARIO = '/api/mi-horario';
export const rutaMiAlumno = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}`;
export const rutaMiAsistencia = (alumnoId: string, mes?: string): string =>
  `/api/mis-alumnos/${alumnoId}/asistencias${mes === undefined ? '' : `?mes=${mes}`}`;
export const rutaFichaDelPersonal = (alumnoId: string): string => `/api/alumnos/${alumnoId}/ficha`;

/** Las tres rutas del entrenador, con el permiso que las protege (DT-2). `ruta(id)` arma la dirección con el id de un alumno. */
export const RUTAS_DEL_ENTRENADOR = [
  { nombre: 'GET /api/mi-horario', ruta: (): string => RUTA_MI_HORARIO, permiso: 'VER_FICHA_ALUMNO' },
  { nombre: 'GET /api/mis-alumnos/{id}', ruta: rutaMiAlumno, permiso: 'VER_FICHA_ALUMNO' },
  {
    nombre: 'GET /api/mis-alumnos/{id}/asistencias',
    ruta: (alumnoId: string): string => rutaMiAsistencia(alumnoId),
    permiso: 'VER_REPORTES_ASISTENCIA',
  },
] as const;

const RUTAS_DE_LA_012: readonly RegExp[] = [
  /^GET \/api\/mi-horario$/,
  /^GET \/api\/mis-alumnos\/:\w+$/,
  /^GET \/api\/mis-alumnos\/:\w+\/asistencias$/,
  /^GET \/api\/alumnos\/:\w+\/ficha$/,
];

/** Falla con un mensaje claro si las cuatro rutas de la 012 no están registradas (la funcionalidad no existe todavía). */
export function exigirRutasDe012(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_012) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 012: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

/** Domingo 15/11/2026 a las 10:00 de Lima: el día 7 de la semana, en medio de noviembre (M = 2026-11, M−1 = 2026-10). */
export const AHORA_012 = enLima('2026-11-15', '10:00:00.000');
export const HOY_012 = '2026-11-15';
export const MES_012 = '2026-11';
export const MES_ANTERIOR_012 = '2026-10';
export const NOVIEMBRE_012 = { anio: 2026, mes: 11 } as const;
export const OCTUBRE_012 = { anio: 2026, mes: 10 } as const;
export const DICIEMBRE_012 = { anio: 2026, mes: 12 } as const;

export interface EscenarioDelEntrenador extends EscenarioDeAsistencia {
  /** El entrenador E1 (clases c1 y c1b), el E2 (c2 y c2b) y un tercero sin clases, todos de A y con la contraseña ya cambiada. */
  E1: UsuarioDePrueba;
  E2: UsuarioDePrueba;
  E3: UsuarioDePrueba;
  /** Plan de A de una clase por semana (4 al mes) y de dos por semana (8 al mes); lunes a viernes, franjas de 17:00, 18:00 y 19:00. */
  planUno: PlanDePrueba;
  planDos: PlanDePrueba;
  /**
   * E1: lunes AVANZADO de 18:00 a 19:00 (c1) y miércoles AVANZADO de 18:00 a 19:00 (c1b). Las clases son AVANZADO porque en una academia no puede haber dos clases activas del
   * mismo nivel en el mismo bloque y las del escenario de la 009b ya ocupan los bloques BASICO; los alumnos de la 012 son AVANZADO por defecto.
   */
  c1: ClaseDePrueba;
  c1b: ClaseDePrueba;
  /** E2: martes AVANZADO de 17:00 a 18:00 (c2) y jueves AVANZADO de 19:00 a 20:00 (c2b). */
  c2: ClaseDePrueba;
  c2b: ClaseDePrueba;
}

/**
 * El escenario de la 009b (A y B con sus usuarios, el plan, las clases, la caja de hoy y la tarea de faltas), la comprobación de que las rutas de la 012
 * existen, los entrenadores E1, E2 y E3 con sus clases y los dos planes. El reloj queda en `AHORA_012`.
 */
export async function prepararEscenarioDelEntrenador(ctx: AppCarnet): Promise<EscenarioDelEntrenador> {
  const base = await prepararEscenarioDe009b(ctx);
  exigirRutasDe012(ctx.app);
  const { e } = base;
  const entrenador = (nombres: string, apellidos: string) =>
    crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ENTRENADOR', nombres, apellidos });
  const E1 = await entrenador('Elena', 'EntrenadoraUnoZq');
  const E2 = await entrenador('Zulema', 'EntrenadoraDosZq');
  const E3 = await entrenador('Tomas', 'EntrenadorTresZq');
  const plan = (nombre: string, vecesPorSemana: number) =>
    crearPlanDePrueba(e.A.id, {
      nombre,
      veces_por_semana: vecesPorSemana,
      clases_por_mes: vecesPorSemana * 4,
      precio: vecesPorSemana === 1 ? '40.00' : '80.00',
      dias_permitidos: [1, 2, 3, 4, 5],
      franjas_permitidas: ['17:00', '18:00', '19:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
  const clase = (entrenadorId: string, dia: number, hora: string) =>
    crearClaseDePrueba(e.A.id, entrenadorId, { nivel: 'AVANZADO', dia_semana: dia, hora_inicio: hora }, { cupo: 20 });
  const escenario: EscenarioDelEntrenador = {
    ...base,
    E1,
    E2,
    E3,
    planUno: await plan('Plan de una clase por semana (012)', 1),
    planDos: await plan('Plan de dos clases por semana (012)', 2),
    c1: await clase(E1.id, 1, '18:00'),
    c1b: await clase(E1.id, 3, '18:00'),
    c2: await clase(E2.id, 2, '17:00'),
    c2b: await clase(E2.id, 4, '19:00'),
  };
  ctx.reloj.fijar(AHORA_012);
  return escenario;
}

/** Fija el reloj en `instante` y devuelve las sesiones del personal de A y de B (como `en`) más las de E1, E2 y E3, firmadas para ese instante. */
export function sesionesDe012(ctx: Pick<AppCarnet, 'reloj'>, esc: EscenarioDelEntrenador, instante: Date = AHORA_012) {
  return {
    ...en(ctx, esc, instante),
    e1: cookieDeUsuario(esc.E1, instante),
    e2: cookieDeUsuario(esc.E2, instante),
    e3: cookieDeUsuario(esc.E3, instante),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos
// ---------------------------------------------------------------------------------------------------------------------

export type MatriculaSembrada = 'VIGENTE' | 'FINALIZADA' | 'CANCELADA' | 'EN_VERIFICACION';

export interface OpcionesAlumnoDe012 {
  /** Las clases de su matrícula. */
  claseIds: readonly string[];
  nombres?: string;
  apellidos?: string;
  dni?: string;
  /** El nivel del alumno (por defecto AVANZADO, el de las clases de E1 y E2). */
  nivel?: string;
  fechaNacimiento?: string;
  /** Con apoderado (la persona es menor de edad): se siembra su fila. */
  conApoderado?: boolean;
  /** El mes de la matrícula (por defecto, noviembre de 2026). */
  mes?: { anio: number; mes: number };
  /** Cómo está la matrícula: `VIGENTE` (por defecto), `FINALIZADA`, `CANCELADA` o `EN_VERIFICACION` (`RESERVADA` sin vencimiento y con un Yape pendiente). */
  matricula?: MatriculaSembrada;
  /** El estado del alumno (por defecto `ALUMNO_ACTIVO`). `CLIENTE` es un estado inconsistente con una matrícula `VIGENTE`, a propósito. */
  estadoDelAlumno?: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO' | 'CLIENTE';
  /** El plan de la matrícula (por defecto, el de A de tres veces por semana). */
  plan?: { id: string };
  /** La academia del alumno (por defecto, A). */
  academia?: 'A' | 'B';
  clasesTotales?: number;
  clasesUsadas?: number;
}

/**
 * Un alumno sembrado como dueño de las tablas (solicitud `CONFIRMADA`, matrícula `VIGENTE` de noviembre sin vencimiento, cuenta de `ALUMNO` con la clave ya cambiada y
 * QR) y, si se pide, con otro estado de matrícula, de alumno o de mes. Sin llamar a la API ni a la caja.
 */
export async function crearAlumnoDe012(
  esc: EscenarioDelEntrenador,
  opciones: OpcionesAlumnoDe012,
): Promise<AlumnoDeAsistencia> {
  const { matricula = 'VIGENTE', estadoDelAlumno = 'ALUMNO_ACTIVO', plan, ...resto } = opciones;
  const alumno = await crearAlumnoDeNoviembre(undefined, esc, {
    nivel: 'AVANZADO',
    ...resto,
    ...(plan ? { planId: plan.id } : {}),
  });
  const { academiaId, alumnoId, matriculaId } = alumno;
  if (matricula === 'FINALIZADA' || matricula === 'CANCELADA') {
    await cambiarMatricula(academiaId, matriculaId, { estado: matricula });
  }
  if (matricula === 'EN_VERIFICACION') {
    await cambiarMatricula(academiaId, matriculaId, { estado: 'RESERVADA', reserva_vence_en: null });
    await insertarPago(
      'propietario',
      academiaId,
      filaPagoValida(
        academiaId,
        { alumnoId, matriculaId },
        { metodo: 'YAPE', estado: 'PENDIENTE_VERIFICACION', monto: '120.00' },
      ),
    );
  }
  // Un `CLIENTE` no puede tener QR (`alumnos_cliente_sin_qr`).
  if (estadoDelAlumno === 'CLIENTE') await fijarQr(academiaId, alumnoId, { token: null });
  if (estadoDelAlumno !== 'ALUMNO_ACTIVO') await cambiarAlumno(academiaId, alumnoId, { estado: estadoDelAlumno });
  return alumno;
}

/** Una solicitud de A con la reserva de 24 horas vigente (`RESERVADA` con vencimiento y con solicitud), de un `CLIENTE` o, si se pide, de un alumno vencido. */
export function crearReservaDe24Horas(
  esc: EscenarioDelEntrenador,
  opciones: { claseIds: readonly string[]; nombres?: string; apellidos?: string; estadoAlumno?: string },
): Promise<SolicitudSembrada> {
  return sembrarSolicitud(esc.e.A.id, {
    planId: esc.e.plan.id,
    claseIds: opciones.claseIds,
    ahora: AHORA_012,
    nombres: opciones.nombres,
    apellidos: opciones.apellidos,
    estadoAlumno: opciones.estadoAlumno,
    nivel: 'AVANZADO',
  });
}

/** Un alumno de A con la matrícula `VIGENTE` de noviembre en las clases dadas y sin ninguna fila en `fichas_medicas` (insertado como dueño de las tablas). */
export async function crearAlumnoSinFicha(
  esc: EscenarioDelEntrenador,
  opciones: { claseIds: readonly string[]; nombres: string; apellidos: string },
): Promise<{ alumnoId: string; matriculaId: string }> {
  const academiaId = esc.e.A.id;
  const alumnoId = randomUUID();
  const matriculaId = randomUUID();
  await insertarFila('propietario', 'alumnos', academiaId, {
    ...(await filaValida('alumnos', {})),
    id: alumnoId,
    nombres: opciones.nombres,
    apellidos: opciones.apellidos,
    fecha_nacimiento: '1990-02-03',
    nivel: 'AVANZADO',
    estado: 'ALUMNO_ACTIVO',
  });
  await insertarFila('propietario', 'matriculas', academiaId, {
    ...(await filaValida('matriculas', { alumnoId, planId: esc.e.plan.id })),
    id: matriculaId,
    estado: 'VIGENTE',
  });
  for (const claseId of opciones.claseIds) {
    await insertarHorariosDeClases(academiaId, matriculaId, [claseId]);
  }
  return { alumnoId, matriculaId };
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelven las rutas (claves exactas del contrato, criterios 11, 14 y 21)
// ---------------------------------------------------------------------------------------------------------------------

const ordenadas = (claves: readonly string[]): string[] => [...new Set(claves)].sort();

export const CLAVES_DEL_HORARIO = ordenadas(['hoy', 'diaSemanaHoy', 'mes', 'clases']);
export const CLAVES_DE_LA_CLASE_DEL_HORARIO = ordenadas([
  'id',
  'nivel',
  'diaSemana',
  'horaInicio',
  'horaFin',
  'inscritos',
  'alumnos',
]);
export const CLAVES_DEL_ALUMNO_DE_LA_CLASE = ordenadas(['id', 'nombres', 'apellidos', 'edad', 'nivel', 'avisoMedico']);

export const CLAVES_DE_LA_FICHA_DEL_ENTRENADOR = ordenadas([
  'hoy',
  'mesesDeAsistencia',
  'alumno',
  'fichaMedica',
  'apoderado',
  'clases',
]);
export const CLAVES_DEL_ALUMNO_DE_LA_FICHA = ordenadas(['id', 'nombres', 'apellidos', 'edad', 'nivel', 'foto']);
/** Historia 041a: de la ficha médica, al entrenador solo le llegan estos tres datos. */
export const CLAVES_DE_LA_FICHA_MEDICA_DEL_ENTRENADOR = ordenadas(['alergias', 'enfermedades', 'medicamentos']);
export const CLAVES_DE_LA_FICHA_MEDICA = ordenadas([
  'tipoSangre',
  'alergias',
  'enfermedades',
  'medicamentos',
  'seguro',
  'contactoEmergencia',
]);
export const CLAVES_DEL_CONTACTO_DE_EMERGENCIA = ordenadas(['nombre', 'telefono']);
export const CLAVES_DEL_APODERADO_DEL_ENTRENADOR = ordenadas(['nombres', 'apellidos']);
export const CLAVES_DE_LA_CLASE_DE_LA_FICHA = ordenadas(['id', 'nivel', 'diaSemana', 'horaInicio', 'horaFin']);

export const CLAVES_DE_LA_FICHA_DEL_PERSONAL = ordenadas(['alumno', 'fichaMedica', 'apoderado']);
export const CLAVES_DEL_ALUMNO_DEL_PERSONAL = ordenadas([
  'id',
  'dni',
  'nombres',
  'apellidos',
  'fechaNacimiento',
  'edad',
  'esMenor',
  'telefono',
  'correo',
  'direccion',
  'gradoColegio',
  'nivel',
  'estado',
]);
export const CLAVES_DEL_APODERADO_DEL_PERSONAL = ordenadas([
  'nombres',
  'apellidos',
  'dni',
  'parentesco',
  'telefono',
  'correo',
]);

export interface AlumnoDeMiClaseApi {
  id: string;
  nombres: string;
  apellidos: string;
  edad: number;
  nivel: string;
  avisoMedico: boolean;
}

export interface ClaseDeMiHorarioApi {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  inscritos: number;
  alumnos: AlumnoDeMiClaseApi[];
}

export interface MiHorarioApi {
  hoy: string;
  diaSemanaHoy: number;
  mes: string;
  clases: ClaseDeMiHorarioApi[];
}

export interface FichaMedicaVisibleApi {
  tipoSangre: string;
  alergias: string | null;
  enfermedades: string | null;
  medicamentos: string | null;
  seguro: string | null;
  contactoEmergencia: { nombre: string; telefono: string };
}

export interface FichaDelEntrenadorApi {
  hoy: string;
  mesesDeAsistencia: string[];
  alumno: {
    id: string;
    nombres: string;
    apellidos: string;
    edad: number;
    nivel: string;
    foto: string | null;
  };
  fichaMedica: Pick<FichaMedicaVisibleApi, 'alergias' | 'enfermedades' | 'medicamentos'> | null;
  apoderado: { nombres: string; apellidos: string } | null;
  clases: { id: string; nivel: string; diaSemana: number; horaInicio: string; horaFin: string }[];
}

export interface FichaDelPersonalApi {
  alumno: {
    id: string;
    dni: string;
    nombres: string;
    apellidos: string;
    fechaNacimiento: string;
    edad: number;
    esMenor: boolean;
    telefono: string;
    correo: string | null;
    direccion: string | null;
    gradoColegio: string | null;
    nivel: string;
    estado: string;
  };
  fichaMedica: FichaMedicaVisibleApi | null;
  apoderado: {
    nombres: string;
    apellidos: string;
    dni: string;
    parentesco: string;
    telefono: string;
    correo: string | null;
  } | null;
}

type RespuestaConCuerpo = Pick<RespuestaCruda, 'status' | 'body' | 'texto'>;

/** El cuerpo de una respuesta 200 como el tipo pedido; si no es un 200 con un objeto JSON, falla con el estado y el cuerpo recibidos. */
function cuerpo200<T>(respuesta: RespuestaConCuerpo): T {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as T;
}

export const horarioDe = (respuesta: RespuestaConCuerpo): MiHorarioApi => cuerpo200<MiHorarioApi>(respuesta);
export const fichaDelEntrenadorDe = (respuesta: RespuestaConCuerpo): FichaDelEntrenadorApi =>
  cuerpo200<FichaDelEntrenadorApi>(respuesta);
export const fichaDelPersonalDe = (respuesta: RespuestaConCuerpo): FichaDelPersonalApi =>
  cuerpo200<FichaDelPersonalApi>(respuesta);

/** Los ids de los alumnos de una clase del horario, ordenados; `undefined` si la clase no sale en el horario. */
export function idsDeLaClase(horario: MiHorarioApi, claseId: string): string[] | undefined {
  const clase = horario.clases.find((una) => una.id === claseId);
  return clase === undefined ? undefined : clase.alumnos.map((alumno) => alumno.id).sort();
}

/** Todos los ids de alumnos que salen en un horario, sin repetir y ordenados. */
export function idsDeAlumnosDelHorario(horario: MiHorarioApi): string[] {
  return [...new Set(horario.clases.flatMap((clase) => clase.alumnos.map((alumno) => alumno.id)))].sort();
}

/** Los valores sin repetir y ordenados (ids o claves). */
export const ordenar = (valores: readonly string[]): string[] => [...new Set(valores)].sort();

/** Agrega un parámetro a la consulta de una dirección. */
export function conParametro(ruta: string, parametro: string): string {
  return `${ruta}${ruta.includes('?') ? '&' : '?'}${parametro}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Datos sensibles sembrados: lo que cada respuesta no puede traer (criterios 11, 15 y 21)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Los textos únicos que `sembrarDatosSensibles` pone en la ficha médica y en el apoderado y que la ficha del entrenador sí muestra (041a: solo alergias,
 * enfermedades, medicamentos y el nombre del apoderado; el seguro, el contacto de emergencia y los teléfonos pasaron a lo prohibido).
 */
const VISIBLES_PARA_EL_ENTRENADOR = /^(ENFERMEDAD-UNICA|ALERGIA-UNICA|MEDICAMENTO-UNICO|ApodNombre|ApodApellido)/;

/** Lo que la ficha de recepción sí muestra además: el teléfono, el correo y la dirección del alumno y el DNI y el correo del apoderado. */
const VISIBLES_PARA_RECEPCION =
  /^(ENFERMEDAD-UNICA|ALERGIA-UNICA|MEDICAMENTO-UNICO|SEGURO-UNICO|CONTACTO-EMERGENCIA-UNICO|TEL-EMERGENCIA-UNICO|ApodNombre|ApodApellido|TEL-APODERADO-UNICO|TEL-ALUMNO-UNICO|alumno\.unico|Jr\. Direccion Unica|apoderado\.unico|30\d{6}$)/;

/** Los textos y los identificadores sembrados que no pueden salir en la lista de la clase: todos (la lista no lleva ni la ficha médica). */
export function prohibidosEnLaLista(
  datos: DatosSembrados,
  alumno: AlumnoDeAsistencia,
  propios: readonly string[] = [],
) {
  return {
    textos: [...datos.textos, alumno.dni],
    identificadores: datos.identificadores.filter(
      (id) => id !== alumno.alumnoId && id !== alumno.claseId && !propios.includes(id),
    ),
  };
}

/** Los textos y los identificadores que no pueden salir en la ficha del entrenador: todo menos los tres datos médicos y el nombre del apoderado. */
export function prohibidosEnLaFichaDelEntrenador(
  datos: DatosSembrados,
  alumno: AlumnoDeAsistencia,
  propios: readonly string[] = [],
) {
  return {
    textos: [...datos.textos.filter((texto) => !VISIBLES_PARA_EL_ENTRENADOR.test(texto)), alumno.dni],
    identificadores: datos.identificadores.filter(
      (id) => id !== alumno.alumnoId && id !== alumno.claseId && !propios.includes(id),
    ),
  };
}

/** Los textos y los identificadores que no pueden salir en la ficha de recepción: pagos, consentimientos, QR, foto, seguimiento y motivos. */
export function prohibidosEnLaFichaDelPersonal(
  datos: DatosSembrados,
  alumno: AlumnoDeAsistencia,
  propios: readonly string[] = [],
) {
  return {
    textos: datos.textos.filter((texto) => !VISIBLES_PARA_RECEPCION.test(texto)),
    identificadores: datos.identificadores.filter((id) => id !== alumno.alumnoId && !propios.includes(id)),
  };
}

/** Falla si el texto contiene alguno de los valores, con el nombre de la respuesta y el valor que apareció. */
export function sinNinguno(texto: string, valores: readonly string[], contexto: string): void {
  for (const valor of valores) expect(texto, `${contexto}: no puede aparecer «${valor}»`).not.toContain(valor);
}

/** La respuesta o un error claro si tarda más de 5 segundos (una lectura no debe esperar los bloqueos de otras operaciones). */
export async function conLimiteCorto<T>(peticion: Promise<T>): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const vencida = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(
      () => rechazar(new Error('La lectura esperó una fila retenida: no debe bloquear.')),
      5000,
    );
  });
  try {
    return await Promise.race([peticion, vencida]);
  } finally {
    clearTimeout(temporizador);
  }
}
