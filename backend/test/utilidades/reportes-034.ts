// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 punto 10): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento).
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 36; D-43 punto 9, aprobada por Bryan el 22/12/2026): R4 pierde el aforo y el porcentaje de sesiones y clases, suma `porHora` (null con filtro de clase, nivel o entrenador y en SUS_CLASES) y el porcentaje total sale de las horas abiertas.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type ExcelJS from 'exceljs';
import { expect } from 'vitest';
import { ponerCupoSiHayTabla } from './cupos-por-hora';
import { ejecutarComo } from './base-datos';
import { sqlCobroDeMatricula, sqlMatriculasConCobro } from './cobros-sql';
import { enLima, type Objeto } from './caja';
import { leerAsistencias } from './escenario-asistencia';
import { cambiarAlumno } from './escenario-carnet';
import { leerInasistencias } from './escenario-faltas';
import { sembrarAgendadaAsistida } from './escenario-agenda';
import { NOVIEMBRE, OCTUBRE, DICIEMBRE, sembrarAlumno, type MesDeCierre } from './escenario-cierre';
import { sembrarCierre } from './escenario-cierres';
import { sembrarClase } from './escenario-clases-particulares';
import { abrirCajaDeHoy, type EscenarioPagos, instantaneaDeLaAcademia } from './escenario-pagos';
import { sembrarHabilitacion } from './escenario-recuperables';
import { sembrarRecuperacion } from './escenario-recuperaciones';
import { filaValida, insertarFila } from './inscripciones';
import { filaPagoValida, insertarPago } from './pagos';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from './planes-clases';
import {
  AHORA_033,
  contieneNumeros,
  esFilaDeTotal,
  fechasDeLaFila,
  filaDeTotal,
  filasDe,
  hojaDe,
  type FilaLeida,
  textoDeLaFila,
} from './reportes';
import { mesEnPalabras } from './reportes-033b';
import { comprobarHojas, sinTildes } from './reportes-comprobaciones';
import { rutasRegistradas, type UsuarioDePrueba } from './usuarios';
import { sqlHoraDeSesion, sqlNivelDeSesion } from './horarios';

/**
 * Utilidades de las pruebas protegidas de la 034a (spec 034-reportes-asistencia, criterios 1 a 9, 17, 20, 22, 32 a 34 de R4 «Asistencia general», R5 «Asistencia por alumno», R7 «Mensualidades» y las opciones):
 * las direcciones, el sembrado de A y B (asistencias de los cuatro tipos, faltas cubiertas y sin cubrir, una recuperación de cierre, una recuperación agendada, una clase particular), un modelo de referencia escrito aparte
 * a partir de lo sembrado y de las definiciones de la spec, y las comprobaciones del JSON y del Excel contra ese modelo.
 *
 * Solo usan SQL, HTTP y los contratos públicos de la sección «Contrato» de `spec.md` (el esquema nuevo de `packages/contratos` todavía no existe: la forma se fija aquí). «Ahora» es el miércoles 11/11/2026 a las 10:00 de
 * Lima: hoy es `2026-11-11` y el mes de hoy, `2026-11`.
 *
 * Suposiciones (no están fijadas en `spec.md` ni en `plan.md`): (1) `deOtroHorario` y `recuperando` cuentan dentro de `asistentes` (son asistencias de clase marcadas aparte, criterio 17 a) y `asistentes` = `puntuales` + `tardes`
 * sobre todas las asistencias de la sesión; (2) `diaSemana` viaja como en `clases.dia_semana` (1 = lunes); (3) las horas de llegada y de la clase son texto `HH:MM` en las celdas del Excel; (4) los estados de R7 van en
 * palabras en el Excel («al día», «por vencer», «vencido», «verificación»); (5) el orden de las sesiones es fecha, hora de inicio de la sesión, nivel e id de la clase; (6) un `filtros` ausente puede ser `null` o un objeto.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Direcciones y formas
// ---------------------------------------------------------------------------------------------------------------------

export const AHORA_034: Date = AHORA_033;
export const HOY_034 = '2026-11-11';
export const MES_034 = '2026-11';
/** El rango de días de R4: de octubre a hoy. */
export const RANGO_034 = 'desde=2026-10-01&hasta=2026-11-11';
/** El rango de meses de R5: octubre y noviembre. */
export const RANGO_DE_MESES_034 = 'desde=2026-10&hasta=2026-11';

export const R4 = 'asistencia-general';
export const R5 = 'asistencia-alumno';
export const R7 = 'mensualidades';
export const OPCIONES_034 = 'opciones-asistencia';
export const REPORTES_034A = [R4, R5, R7] as const;
export type ReporteDe034a = (typeof REPORTES_034A)[number];

export const NOMBRE_DE_REPORTE_034: Readonly<Record<ReporteDe034a, string>> = {
  [R4]: 'ASISTENCIA_GENERAL',
  [R5]: 'ASISTENCIA_ALUMNO',
  [R7]: 'MENSUALIDADES',
};

/** Las hojas del Excel de cada reporte (criterio 32), en orden. */
export const HOJAS_034A: Readonly<Record<ReporteDe034a, readonly string[]>> = {
  [R4]: ['Por clase', 'Sesiones'],
  [R5]: ['Resumen', 'Registros'],
  [R7]: ['Alumnos', 'Totales'],
};

export const rutaDe034 = (reporte: string, formato?: 'xlsx' | 'pdf', consulta?: string): string => {
  const base = `/api/reportes/${reporte}${formato ? `/${formato}` : ''}`;
  return consulta ? `${base}?${consulta}` : base;
};

/** La consulta válida de cada reporte (R5 necesita al alumno). */
export const consultaDe034 = (reporte: ReporteDe034a, alumnoId?: string): string => {
  if (reporte === R4) return RANGO_034;
  if (reporte === R5) return `alumnoId=${alumnoId ?? randomUUID()}&${RANGO_DE_MESES_034}`;
  return `mes=${MES_034}`;
};

/** Falla con un mensaje claro si las rutas de la 034a no están registradas: ninguna prueba pasa por casualidad con el 404 de una ruta que no existe. */
export function exigirRutasDe034a(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan: string[] = [];
  for (const reporte of REPORTES_034A) {
    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const ruta = `GET /api/reportes/${reporte}${formato ? `/${formato}` : ''}`;
      if (!registradas.includes(ruta)) faltan.push(ruta);
    }
  }
  if (!registradas.includes(`GET /api/reportes/${OPCIONES_034}`)) faltan.push(`GET /api/reportes/${OPCIONES_034}`);
  if (faltan.length > 0) {
    throw new Error(`Falta la funcionalidad de la 034a: ninguna ruta registrada coincide con ${faltan.join(', ')}.`);
  }
}

export const CLAVES_DE_CABECERA_034 = ['alcance', 'desde', 'filtros', 'generadoEn', 'hasta', 'reporte'];
export const CLAVES_R4 = [...CLAVES_DE_CABECERA_034, 'porClase', 'porHora', 'sesiones', 'totales'].sort();
/** 038b (criterio 36): el bloque por día y hora de R4. */
export const CLAVES_DE_POR_HORA = [
  'asistentes',
  'cupo',
  'diaSemana',
  'fechas',
  'horaInicio',
  'porcentajeOcupacion',
  'promedioPorFecha',
];
export const CLAVES_R5 = [...CLAVES_DE_CABECERA_034, 'alumno', 'meses', 'totales'].sort();
export const CLAVES_R7 = [...CLAVES_DE_CABECERA_034, 'alumnos', 'totales'].sort();
export const CLAVES_OPCIONES_034 = ['clases', 'entrenadores', 'planes', 'reportes'];
export const CLAVES_DE_CLASE_034 = ['diaSemana', 'horaFin', 'horaInicio', 'id', 'nivel'];
export const CLAVES_DE_PERSONA_034 = ['apellidos', 'nombres'];
export const CLAVES_DE_SESION = [
  'asistentes',
  'clase',
  'deOtroHorario',
  'entrenador',
  'faltas',
  'fecha',
  'horaFin',
  'horaInicio',
  'puntuales',
  'recuperando',
  'tardes',
  'tipo',
];
export const CLAVES_DE_POR_CLASE = [
  'asistentes',
  'clase',
  'deOtroHorario',
  'entrenador',
  'faltas',
  'promedioPorSesion',
  'puntuales',
  'recuperando',
  'sesiones',
  'tardes',
];
export const CLAVES_DE_TOTALES_R4 = [
  'asistentes',
  'deOtroHorario',
  'faltas',
  'porcentajeOcupacion',
  'promedioPorSesion',
  'puntuales',
  'recuperando',
  'sesiones',
  'tardes',
];
export const CLAVES_DE_ALUMNO_R5 = ['apellidos', 'estado', 'nivel', 'nombres'];
export const CLAVES_DE_MES_R5 = ['matricula', 'mes', 'registros', 'totales'];
export const CLAVES_DE_TOTALES_R5 = ['asistencias', 'faltas', 'manuales', 'puntuales', 'qr', 'tardes'];
export const CLAVES_DE_ALUMNO_R7 = [
  'alumnoId',
  'apellidos',
  'estado',
  'mensualidad',
  'mesPagado',
  'nivel',
  'nombres',
  'siguiente',
];
export const CLAVES_DE_MENSUALIDAD_R7 = ['clases', 'clasesTotales', 'clasesUsadas', 'mes', 'plan'];
export const CLAVES_DE_TOTALES_R7 = [
  'AL_DIA',
  'conMesPagado',
  'PENDIENTE_VERIFICACION',
  'POR_VENCER',
  'VENCIDO',
].sort();
export const ESTADOS_034 = ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION'] as const;
export type EstadoDeMensualidad034 = (typeof ESTADOS_034)[number];

export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Las claves de un objeto, ordenadas. */
export const clavesDe = (valor: unknown): string[] =>
  valor !== null && typeof valor === 'object' ? Object.keys(valor).sort() : [];

// ---------------------------------------------------------------------------------------------------------------------
// El modelo de referencia (lo sembrado, con sus nombres de clave)
// ---------------------------------------------------------------------------------------------------------------------

export interface PersonaModelo {
  nombres: string;
  apellidos: string;
}

export interface ClaseModelo {
  clave: string;
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  entrenadorId: string;
  entrenador: PersonaModelo;
}

export interface AlumnoModelo extends PersonaModelo {
  clave: string;
  id: string;
  dni: string;
  /** Las matrículas sembradas por mes `AAAA-MM`. */
  matriculas: Record<string, string>;
  nivel: string;
  estado: string;
}

export interface EventoDeAsistencia {
  alumno: string;
  clase: string;
  fecha: string;
  /** `HH:MM` de Lima. */
  hora: string;
  tipo: 'NORMAL' | 'FUERA_HORARIO' | 'RECUPERACION';
  estado: 'PUNTUAL' | 'TARDE';
  metodo: 'QR' | 'MANUAL';
  /** Un registro posterior que cubrió una falta (D-16). */
  posterior: boolean;
}

export interface EventoDeFalta {
  alumno: string;
  clase: string;
  fecha: string;
}

export interface RecuperacionDeCierre {
  clase: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
}

export interface Academia034 {
  academiaId: string;
  nombreCorto: string;
  clases: Record<string, ClaseModelo>;
  alumnos: Record<string, AlumnoModelo>;
  eventos: EventoDeAsistencia[];
  /** Solo las faltas sin cubrir. */
  faltas: EventoDeFalta[];
  recuperacionesDeCierre: RecuperacionDeCierre[];
  /** 038b: el cupo de cada hora con sesiones (`null` = cerrada). */
  cupos: Record<string, number | null>;
  /** Todo lo que identifica a la academia: no debe aparecer en ninguna respuesta de la otra. */
  huellas: string[];
  /** Los textos que ninguna respuesta puede llevar (datos personales, motivos, tokens). */
  secretos: string[];
}

export interface Sembrado034 {
  A: Academia034;
  B: Academia034;
  /** E2, el entrenador de c3 (E1 es `e.entrenadorA`). */
  entrenador2: UsuarioDePrueba;
}

export const MOTIVO_POSTERIOR_A = 'MOTIVO-POSTERIOR-RESERVADO-A1';
export const MOTIVO_POSTERIOR_B = 'MOTIVO-POSTERIOR-RESERVADO-B1';

export async function renombrarUsuario(
  academiaId: string,
  id: string,
  nombres: string,
  apellidos: string,
): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE usuarios SET nombres = $3, apellidos = $4 WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, id, nombres, apellidos],
    { academiaId },
  );
}

interface AsistenciaAInsertar {
  academiaId: string;
  alumnoId: string;
  matriculaId: string;
  claseId: string;
  fecha: string;
  hora: string;
  estado: 'PUNTUAL' | 'TARDE';
  metodo: 'QR' | 'MANUAL';
  tipo: 'NORMAL' | 'FUERA_HORARIO' | 'RECUPERACION';
  registradoPor: string;
  posterior?: { motivo: string; registradoEn: Date };
}

/** Inserta una asistencia de clase como dueño y devuelve su id (la fecha es la de Lima de la llegada, como exige la base). */
export async function insertarAsistencia034(a: AsistenciaAInsertar): Promise<string> {
  const id = randomUUID();
  const llegada = enLima(a.fecha, a.hora);
  const registrado = a.posterior?.registradoEn ?? llegada;
  await ejecutarComo(
    'propietario',
    `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por, registro_posterior, motivo, clave_idempotencia, nivel, hora_inicio)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, $7::timestamptz, $8::timestamptz, $9::metodo_asistencia, $10::tipo_asistencia, $11::estado_llegada, $12::uuid, $13::boolean, $14::text, $15::uuid,
             ${sqlNivelDeSesion('$5')}, ${sqlHoraDeSesion('$5', '$6')})`,
    [
      id,
      a.academiaId,
      a.alumnoId,
      a.matriculaId,
      a.claseId,
      a.fecha,
      llegada.toISOString(),
      registrado.toISOString(),
      a.metodo,
      a.tipo,
      a.estado,
      a.registradoPor,
      a.posterior !== undefined,
      a.posterior?.motivo ?? null,
      randomUUID(),
    ],
    { academiaId: a.academiaId },
  );
  return id;
}

/** Inserta una falta sin cubrir (registrada cinco minutos después de terminar la clase) y devuelve su id. */
export async function insertarFalta034(f: {
  academiaId: string;
  alumnoId: string;
  matriculaId: string;
  claseId: string;
  fecha: string;
  horaFin: string;
}): Promise<string> {
  const id = randomUUID();
  const registrada = new Date(enLima(f.fecha, f.horaFin).getTime() + 5 * 60_000);
  await ejecutarComo(
    'propietario',
    `INSERT INTO inasistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, registrada_en, asistencia_id, cubierta_en, nivel, hora_inicio)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, $7::timestamptz, NULL, NULL, ${sqlNivelDeSesion('$5')}, ${sqlHoraDeSesion('$5', '$6')})`,
    [id, f.academiaId, f.alumnoId, f.matriculaId, f.claseId, f.fecha, registrada.toISOString()],
    { academiaId: f.academiaId },
  );
  return id;
}

export async function cubrirFalta034(
  academiaId: string,
  faltaId: string,
  asistenciaId: string,
  cubiertaEn: Date,
): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE inasistencias SET asistencia_id = $3::uuid, cubierta_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, faltaId, asistenciaId, cubiertaEn.toISOString()],
    { academiaId },
  );
}

interface FilaDeEvento {
  alumno: string;
  clase: string;
  /** El mes de la matrícula del alumno (`AAAA-MM`). */
  mes: string;
  fecha: string;
  hora: string;
  estado?: 'PUNTUAL' | 'TARDE';
  metodo?: 'QR' | 'MANUAL';
  tipo?: 'NORMAL' | 'FUERA_HORARIO' | 'RECUPERACION';
}

/** Un sembrador de eventos para una academia: guarda en el modelo lo que inserta. */
function sembradorDeEventos(academia: Academia034, registradoPor: string) {
  const asistir = async (f: FilaDeEvento): Promise<string> => {
    const alumno = academia.alumnos[f.alumno] as AlumnoModelo;
    const clase = academia.clases[f.clase] as ClaseModelo;
    const tipo = f.tipo ?? 'NORMAL';
    const id = await insertarAsistencia034({
      academiaId: academia.academiaId,
      alumnoId: alumno.id,
      matriculaId: alumno.matriculas[f.mes] as string,
      claseId: clase.id,
      fecha: f.fecha,
      hora: f.hora,
      estado: f.estado ?? 'PUNTUAL',
      metodo: f.metodo ?? 'QR',
      tipo,
      registradoPor,
    });
    academia.eventos.push({
      alumno: f.alumno,
      clase: f.clase,
      fecha: f.fecha,
      hora: f.hora,
      tipo,
      estado: f.estado ?? 'PUNTUAL',
      metodo: f.metodo ?? 'QR',
      posterior: false,
    });
    return id;
  };
  const faltar = async (alumno: string, clase: string, mes: string, fecha: string): Promise<string> => {
    const a = academia.alumnos[alumno] as AlumnoModelo;
    const c = academia.clases[clase] as ClaseModelo;
    const id = await insertarFalta034({
      academiaId: academia.academiaId,
      alumnoId: a.id,
      matriculaId: a.matriculas[mes] as string,
      claseId: c.id,
      fecha,
      horaFin: c.horaFin,
    });
    academia.faltas.push({ alumno, clase, fecha });
    return id;
  };
  /** Una falta que se cubre con un registro posterior (D-16): queda como una asistencia manual, tarde, con su motivo. */
  const faltarYCubrir = async (f: FilaDeEvento & { motivo: string; registradoEn: Date }): Promise<void> => {
    const a = academia.alumnos[f.alumno] as AlumnoModelo;
    const c = academia.clases[f.clase] as ClaseModelo;
    const matriculaId = a.matriculas[f.mes] as string;
    const faltaId = await insertarFalta034({
      academiaId: academia.academiaId,
      alumnoId: a.id,
      matriculaId,
      claseId: c.id,
      fecha: f.fecha,
      horaFin: c.horaFin,
    });
    const asistenciaId = await insertarAsistencia034({
      academiaId: academia.academiaId,
      alumnoId: a.id,
      matriculaId,
      claseId: c.id,
      fecha: f.fecha,
      hora: f.hora,
      estado: f.estado ?? 'TARDE',
      metodo: 'MANUAL',
      tipo: 'NORMAL',
      registradoPor,
      posterior: { motivo: f.motivo, registradoEn: f.registradoEn },
    });
    await cubrirFalta034(academia.academiaId, faltaId, asistenciaId, f.registradoEn);
    academia.eventos.push({
      alumno: f.alumno,
      clase: f.clase,
      fecha: f.fecha,
      hora: f.hora,
      tipo: 'NORMAL',
      estado: f.estado ?? 'TARDE',
      metodo: 'MANUAL',
      posterior: true,
    });
  };
  return { asistir, faltar, faltarYCubrir };
}

const claveDeMes = (m: MesDeCierre): string => `${m.anio}-${String(m.mes).padStart(2, '0')}`;

function claseModelo(
  clave: string,
  c: { id: string; nivel: string; dia_semana: number; hora_inicio: string; hora_fin: string },
  entrenadorId: string,
  entrenador: PersonaModelo,
): ClaseModelo {
  return {
    clave,
    id: c.id,
    nivel: c.nivel,
    diaSemana: c.dia_semana,
    horaInicio: c.hora_inicio.slice(0, 5),
    horaFin: c.hora_fin.slice(0, 5),
    entrenadorId,
    entrenador,
  };
}

type MatriculaPedida = { mes: MesDeCierre; estado: 'VIGENTE' | 'FINALIZADA'; clasesUsadas?: number };

async function alumnoDe(
  e: EscenarioPagos,
  academia: 'A' | 'B',
  clave: string,
  nombres: string,
  apellidos: string,
  estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO',
  matriculas: MatriculaPedida[],
  claseIds?: readonly string[],
): Promise<AlumnoModelo> {
  const sembrado = await sembrarAlumno(
    { e },
    { academia, estado, nombres, apellidos, matriculas, ...(claseIds ? { claseIds } : {}) },
  );
  const porMes: Record<string, string> = {};
  for (const [i, matricula] of matriculas.entries())
    porMes[claveDeMes(matricula.mes)] = sembrado.matriculaIds[i] as string;
  return {
    clave,
    id: sembrado.alumnoId,
    dni: sembrado.dni,
    nombres,
    apellidos,
    matriculas: porMes,
    nivel: 'BASICO',
    estado,
  };
}

/**
 * Siembra A y B de modo que cada cifra de B sea distinta de cero y de la de A (criterio 5). «Hoy» es el 11/11/2026.
 *
 * A: c1 (lunes 18:00, BASICO, cupo 20, E1 Mario Castro), c2 (miércoles 18:00, BASICO, cupo 20, E1) y c3 (lunes 19:00, INTERMEDIO, cupo 25, E2 Teodoro Ugarte). Ocho alumnos con sus matrículas de octubre y noviembre.
 *   - c1: 26/10 (AL1 puntual); 02/11 (AL1 puntual, AL2 tarde, AL4 en otro horario, falta de AL3); 09/11 (AL1 puntual, AL2 cubre su falta con un registro posterior, falta de AL3).
 *   - c4 (martes 18:00, BASICO, cupo 20, E1): 07/11, recuperación del cierre del 03/11, de 10:00 a 11:00 (AL1 puntual, falta de AL3).
 *   - c2: 21/10 (falta de AL1); 28/10 (AL1 puntual, AL2 tarde); 04/11 (AL1 puntual, AL4 tarde, AL8 recuperando de una agendada).
 *   - c3: 02/11 (AL5 puntual, AL6 puntual, AL7 tarde); 09/11 (falta de AL5).
 *   - una clase particular realizada de AL1 el 05/11 (no entra en R4 ni en R5).
 * B: b1 (lunes 18:00, BASICO, cupo 20, Bernardo Zavaleta Ponce) con cinco alumnos: 26/10 (BL1 puntual); 02/11 (BL1 puntual, BL2 tarde, BL3 en otro horario, falta de BL4); 09/11 (BL1 puntual, BL2 con su falta
 *   cubierta por un registro posterior, BL5 en otro horario: así B tiene 2 asistencias de otro horario y A solo 1). b2 (miércoles 18:00): 07/11 recuperación del cierre del 04/11 (BL1 puntual).
 */
export async function sembrar034(e: EscenarioPagos): Promise<Sembrado034> {
  const esc = { e };
  await abrirCajaDeHoy(e);
  // ------------------------------------------------------------------------------------------------ A
  const entrenador2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Teodoro', apellidos: 'Ugarte Salas' });
  const c3 = await crearClaseDePrueba(e.A.id, entrenador2.id, {
    nivel: 'INTERMEDIO',
    dia_semana: 1,
    hora_inicio: '19:00',
  });
  // 038b: los cupos con los que R4 mide la ocupación por hora. Las 10:00 (la recuperación del cierre) quedan cerradas.
  const CUPOS_A = { '10:00': null, '18:00': 20, '19:00': 25 };
  const CUPOS_B = { '10:00': null, '18:00': 20 };
  for (const [hora, cupo] of Object.entries(CUPOS_A)) await ponerCupoSiHayTabla(e.A.id, hora, cupo);
  for (const [hora, cupo] of Object.entries(CUPOS_B)) await ponerCupoSiHayTabla(e.B.id, hora, cupo);
  const E1: PersonaModelo = { nombres: e.entrenadorA.nombres, apellidos: e.entrenadorA.apellidos };
  const E2: PersonaModelo = { nombres: 'Teodoro', apellidos: 'Ugarte Salas' };
  const A: Academia034 = {
    academiaId: e.A.id,
    nombreCorto: 'academia-a',
    clases: {
      c1: claseModelo('c1', e.lunes, e.entrenadorA.id, E1),
      c2: claseModelo('c2', e.miercoles, e.entrenadorA.id, E1),
      c3: claseModelo('c3', c3, entrenador2.id, E2),
      c4: claseModelo('c4', e.martes, e.entrenadorA.id, E1),
    },
    alumnos: {},
    eventos: [],
    faltas: [],
    recuperacionesDeCierre: [],
    cupos: CUPOS_A,
    huellas: [e.A.id],
    secretos: [],
  };
  const mes = (m: MesDeCierre, estado: 'VIGENTE' | 'FINALIZADA', clasesUsadas: number): MatriculaPedida => ({
    mes: m,
    estado,
    clasesUsadas,
  });
  const nuevo = async (
    clave: string,
    nombres: string,
    apellidos: string,
    matriculas: MatriculaPedida[],
    claseIds?: readonly string[],
  ) => {
    A.alumnos[clave] = await alumnoDe(e, 'A', clave, nombres, apellidos, 'ALUMNO_ACTIVO', matriculas, claseIds);
  };
  // `clases_usadas` de cada matrícula es el número de asistencias que descuentan (RN-14): las de la recuperación agendada de AL8 salen de las recuperables.
  await nuevo('AL1', 'Ana Lucia', 'Zapata Quiroz', [mes(OCTUBRE, 'FINALIZADA', 2), mes(NOVIEMBRE, 'VIGENTE', 4)]);
  await nuevo('AL2', 'Beto Raul', 'Apaza Huaman', [mes(OCTUBRE, 'FINALIZADA', 1), mes(NOVIEMBRE, 'VIGENTE', 2)]);
  await nuevo('AL3', 'Carla Rosa', 'Mamani Poma', [mes(NOVIEMBRE, 'VIGENTE', 0)]);
  await nuevo('AL4', 'Dante Omar', 'Quintanilla Rios', [mes(NOVIEMBRE, 'VIGENTE', 2)], [e.miercoles.id]);
  await nuevo('AL5', 'Elena Sofia', 'Soto Vega', [mes(NOVIEMBRE, 'VIGENTE', 1)], [c3.id]);
  await nuevo('AL6', 'Fabio Luis', 'Paredes Lara', [mes(NOVIEMBRE, 'VIGENTE', 1)], [c3.id]);
  await nuevo('AL7', 'Gloria Ines', 'Cano Valdez', [mes(NOVIEMBRE, 'VIGENTE', 1)], [c3.id]);
  await nuevo('AL8', 'Hugo Cesar', 'Tello Cruz', [mes(OCTUBRE, 'FINALIZADA', 8), mes(NOVIEMBRE, 'VIGENTE', 0)]);
  const al8 = A.alumnos['AL8'] as AlumnoModelo;
  // La cuenta del alumno de A (Diego Delgado) es la de AL1: así `GET /api/mi-panel/asistencias` lee su asistencia.
  await cambiarAlumno(e.A.id, (A.alumnos['AL1'] as AlumnoModelo).id, { usuario_id: e.alumnoA.id });

  const a = sembradorDeEventos(A, e.secretariaA.id);
  // c1
  await a.asistir({ alumno: 'AL1', clase: 'c1', mes: '2026-10', fecha: '2026-10-26', hora: '18:02' });
  await a.asistir({ alumno: 'AL1', clase: 'c1', mes: '2026-11', fecha: '2026-11-02', hora: '18:04' });
  await a.asistir({ alumno: 'AL2', clase: 'c1', mes: '2026-11', fecha: '2026-11-02', hora: '18:20', estado: 'TARDE' });
  await a.asistir({
    alumno: 'AL4',
    clase: 'c1',
    mes: '2026-11',
    fecha: '2026-11-02',
    hora: '18:06',
    tipo: 'FUERA_HORARIO',
    metodo: 'MANUAL',
  });
  await a.faltar('AL3', 'c1', '2026-11', '2026-11-02');
  await a.asistir({ alumno: 'AL1', clase: 'c1', mes: '2026-11', fecha: '2026-11-09', hora: '18:01' });
  await a.faltarYCubrir({
    alumno: 'AL2',
    clase: 'c1',
    mes: '2026-11',
    fecha: '2026-11-09',
    hora: '18:30',
    motivo: MOTIVO_POSTERIOR_A,
    registradoEn: enLima('2026-11-10', '09:00'),
  });
  await a.faltar('AL3', 'c1', '2026-11', '2026-11-09');
  // La recuperación del cierre del martes 03/11 (de 18:00 a 19:00) de c4: el sábado 07/11 de 10:00 a 11:00 (la recuperación cae en el mismo mes que el cierre).
  const cierreA = await sembrarCierre(esc, {
    fecha: '2026-11-03',
    horaInicio: '18:00',
    horaFin: '19:00',
    registradoEn: enLima('2026-10-30', '10:00'),
  });
  await sembrarRecuperacion(esc, {
    cierreId: cierreA.id,
    claseId: A.clases['c4']!.id,
    fecha: '2026-11-07',
    horaInicio: '10:00',
    asignadaEn: enLima('2026-10-30', '11:00'),
  });
  A.recuperacionesDeCierre.push({ clase: 'c4', fecha: '2026-11-07', horaInicio: '10:00', horaFin: '11:00' });
  await a.asistir({
    alumno: 'AL1',
    clase: 'c4',
    mes: '2026-11',
    fecha: '2026-11-07',
    hora: '10:05',
    tipo: 'RECUPERACION',
  });
  await a.faltar('AL3', 'c4', '2026-11', '2026-11-07');
  // c2
  await a.faltar('AL1', 'c2', '2026-10', '2026-10-21');
  await a.asistir({ alumno: 'AL1', clase: 'c2', mes: '2026-10', fecha: '2026-10-28', hora: '18:03' });
  await a.asistir({ alumno: 'AL2', clase: 'c2', mes: '2026-10', fecha: '2026-10-28', hora: '18:25', estado: 'TARDE' });
  await a.asistir({ alumno: 'AL1', clase: 'c2', mes: '2026-11', fecha: '2026-11-04', hora: '18:02' });
  await a.asistir({ alumno: 'AL4', clase: 'c2', mes: '2026-11', fecha: '2026-11-04', hora: '18:15', estado: 'TARDE' });
  // La recuperación agendada de AL8 en c2 el 04/11 (se descuenta de las recuperables, no de la matrícula).
  const habilitacion = await sembrarHabilitacion(esc, {
    alumnoId: al8.id,
    matriculaOrigenId: al8.matriculas['2026-10'] as string,
    cantidad: 2,
    autorizadoEn: enLima('2026-11-01', '10:00'),
    fechaLimite: '2026-12-31',
  });
  await sembrarAgendadaAsistida(esc, {
    habilitacionId: habilitacion.id,
    alumnoId: al8.id,
    claseId: A.clases['c2']!.id,
    fecha: '2026-11-04',
    matriculaOrigenId: al8.matriculas['2026-10'] as string,
    llegadaEn: enLima('2026-11-04', '18:08'),
    agendadaEn: enLima('2026-11-02', '11:00'),
    usuarioId: e.secretariaA.id,
  });
  A.eventos.push({
    alumno: 'AL8',
    clase: 'c2',
    fecha: '2026-11-04',
    hora: '18:08',
    tipo: 'RECUPERACION',
    estado: 'PUNTUAL',
    metodo: 'QR',
    posterior: false,
  });
  // c3
  await a.asistir({ alumno: 'AL5', clase: 'c3', mes: '2026-11', fecha: '2026-11-02', hora: '19:03' });
  await a.asistir({ alumno: 'AL6', clase: 'c3', mes: '2026-11', fecha: '2026-11-02', hora: '19:05' });
  await a.asistir({ alumno: 'AL7', clase: 'c3', mes: '2026-11', fecha: '2026-11-02', hora: '19:20', estado: 'TARDE' });
  await a.faltar('AL5', 'c3', '2026-11', '2026-11-09');
  // Una clase particular realizada de AL1 el jueves 05/11: su asistencia es `PARTICULAR` y no entra en R4 ni en R5.
  await sembrarClase(esc, {
    academia: 'A',
    alumnoId: (A.alumnos['AL1'] as AlumnoModelo).id,
    entrenadorId: e.entrenadorA.id,
    fecha: '2026-11-05',
    horaInicio: '10:00',
    estado: 'REALIZADA',
  });

  // ------------------------------------------------------------------------------------------------ B
  await renombrarUsuario(e.B.id, e.lunesB.entrenador_id, 'Bernardo', 'Zavaleta Ponce');
  const B: Academia034 = {
    academiaId: e.B.id,
    nombreCorto: 'academia-b',
    clases: {
      b1: claseModelo('b1', e.lunesB, e.lunesB.entrenador_id, { nombres: 'Bernardo', apellidos: 'Zavaleta Ponce' }),
      b2: claseModelo('b2', e.miercolesB, e.lunesB.entrenador_id, { nombres: 'Bernardo', apellidos: 'Zavaleta Ponce' }),
    },
    alumnos: {},
    eventos: [],
    faltas: [],
    recuperacionesDeCierre: [],
    cupos: CUPOS_B,
    huellas: [e.B.id],
    secretos: [],
  };
  const nuevoB = async (
    clave: string,
    nombres: string,
    apellidos: string,
    matriculas: MatriculaPedida[],
    claseIds?: readonly string[],
  ) => {
    B.alumnos[clave] = await alumnoDe(e, 'B', clave, nombres, apellidos, 'ALUMNO_ACTIVO', matriculas, claseIds);
  };
  await nuevoB('BL1', 'Bruno Elias', 'Zegarra Ibarra', [mes(OCTUBRE, 'FINALIZADA', 1), mes(NOVIEMBRE, 'VIGENTE', 4)]);
  await nuevoB('BL2', 'Camila Ines', 'Yupanqui Ortega', [mes(NOVIEMBRE, 'VIGENTE', 3)]);
  await nuevoB('BL3', 'Daniel Juan', 'Xavier Montoya', [mes(NOVIEMBRE, 'VIGENTE', 1)], [e.miercolesB.id]);
  await nuevoB('BL4', 'Estela Rosa', 'Wong Pinedo', [mes(NOVIEMBRE, 'VIGENTE', 0)]);
  // BL5: otro alumno de B que viene a b1 desde otro horario (el de b2), para que B tenga 2 asistencias de otro horario y A solo 1 (la premisa del criterio 5).
  await nuevoB('BL5', 'Fernando Ivan', 'Vargas Nieto', [mes(NOVIEMBRE, 'VIGENTE', 1)], [e.miercolesB.id]);
  const b = sembradorDeEventos(B, e.secretariaB.id);
  await b.asistir({ alumno: 'BL1', clase: 'b1', mes: '2026-10', fecha: '2026-10-26', hora: '18:02' });
  await b.asistir({ alumno: 'BL1', clase: 'b1', mes: '2026-11', fecha: '2026-11-02', hora: '18:03' });
  await b.asistir({ alumno: 'BL2', clase: 'b1', mes: '2026-11', fecha: '2026-11-02', hora: '18:25', estado: 'TARDE' });
  await b.asistir({
    alumno: 'BL3',
    clase: 'b1',
    mes: '2026-11',
    fecha: '2026-11-02',
    hora: '18:07',
    tipo: 'FUERA_HORARIO',
    metodo: 'MANUAL',
  });
  await b.faltar('BL4', 'b1', '2026-11', '2026-11-02');
  await b.asistir({ alumno: 'BL1', clase: 'b1', mes: '2026-11', fecha: '2026-11-09', hora: '18:01' });
  await b.faltarYCubrir({
    alumno: 'BL2',
    clase: 'b1',
    mes: '2026-11',
    fecha: '2026-11-09',
    hora: '18:35',
    motivo: MOTIVO_POSTERIOR_B,
    registradoEn: enLima('2026-11-10', '09:30'),
  });
  await b.asistir({
    alumno: 'BL5',
    clase: 'b1',
    mes: '2026-11',
    fecha: '2026-11-09',
    hora: '18:12',
    tipo: 'FUERA_HORARIO',
    metodo: 'MANUAL',
  });
  const cierreB = await sembrarCierre(esc, {
    academia: 'B',
    fecha: '2026-11-04',
    horaInicio: '18:00',
    horaFin: '19:00',
    registradoEn: enLima('2026-10-30', '10:00'),
  });
  await sembrarRecuperacion(esc, {
    academia: 'B',
    cierreId: cierreB.id,
    claseId: B.clases['b2']!.id,
    fecha: '2026-11-07',
    horaInicio: '10:00',
    asignadaEn: enLima('2026-10-30', '11:00'),
  });
  B.recuperacionesDeCierre.push({ clase: 'b2', fecha: '2026-11-07', horaInicio: '10:00', horaFin: '11:00' });
  await b.asistir({
    alumno: 'BL1',
    clase: 'b2',
    mes: '2026-11',
    fecha: '2026-11-07',
    hora: '10:04',
    tipo: 'RECUPERACION',
  });

  for (const academia of [A, B]) {
    for (const alumno of Object.values(academia.alumnos)) {
      academia.huellas.push(alumno.id, ...Object.values(alumno.matriculas), alumno.nombres, alumno.apellidos);
      academia.secretos.push(alumno.dni);
    }
    for (const clase of Object.values(academia.clases)) {
      academia.huellas.push(clase.id, clase.entrenador.nombres, clase.entrenador.apellidos);
    }
  }
  A.secretos.push(
    MOTIVO_POSTERIOR_A,
    e.adminA.dni,
    e.secretariaA.dni,
    e.entrenadorA.dni,
    entrenador2.dni,
    e.alumnoA.dni,
  );
  B.secretos.push(MOTIVO_POSTERIOR_B, e.adminB.dni, e.secretariaB.dni);
  return { A, B, entrenador2 };
}

// ---------------------------------------------------------------------------------------------------------------------
// R4 contra el modelo
// ---------------------------------------------------------------------------------------------------------------------

export interface FiltroDeR4 {
  desde: string;
  hasta: string;
  /** Las claves de las clases que el lector puede ver (E1: c1 y c2); sin él, todas. */
  visibles?: readonly string[];
  claseId?: string;
  nivel?: string;
  horaInicio?: string;
  entrenadorId?: string;
}

export interface SesionEsperada {
  fecha: string;
  tipo: 'NORMAL' | 'RECUPERACION_CIERRE';
  clase: ClaseModelo;
  horaInicio: string;
  horaFin: string;
  asistentes: number;
  puntuales: number;
  tardes: number;
  deOtroHorario: number;
  recuperando: number;
  faltas: number;
}

/** `n × 100 ÷ d` con un decimal, mitad hacia arriba, como texto (`"45.0"`), con enteros: nada de coma flotante. */
export function porcentajeTexto(n: number, d: number): string {
  if (d === 0) return '0.0';
  const decimas = Math.floor((n * 2000 + d) / (2 * d));
  return `${Math.floor(decimas / 10)}.${decimas % 10}`;
}

/** `n ÷ d` con un decimal, mitad hacia arriba, como texto. */
export function promedioTexto(n: number, d: number): string {
  if (d === 0) return '0.0';
  const decimas = Math.floor((n * 20 + d) / (2 * d));
  return `${Math.floor(decimas / 10)}.${decimas % 10}`;
}

/** Las sesiones del rango (definición de la spec): un par (clase, fecha) con al menos una asistencia de clase o una falta sin cubrir. */
export function sesionesEsperadas(m: Academia034, f: FiltroDeR4): SesionEsperada[] {
  const pasa = (clase: ClaseModelo): boolean =>
    (f.visibles === undefined || f.visibles.includes(clase.clave)) &&
    (f.claseId === undefined || clase.id === f.claseId) &&
    (f.nivel === undefined || clase.nivel === f.nivel) &&
    (f.entrenadorId === undefined || clase.entrenadorId === f.entrenadorId);
  const sesiones = new Map<string, SesionEsperada>();
  const sesionDe = (clase: ClaseModelo, fecha: string): SesionEsperada => {
    const clave = `${clase.clave}|${fecha}`;
    let sesion = sesiones.get(clave);
    if (!sesion) {
      const recuperacion = m.recuperacionesDeCierre.find((r) => r.clase === clase.clave && r.fecha === fecha);
      sesion = {
        fecha,
        tipo: recuperacion ? 'RECUPERACION_CIERRE' : 'NORMAL',
        clase,
        horaInicio: recuperacion ? recuperacion.horaInicio : clase.horaInicio,
        horaFin: recuperacion ? recuperacion.horaFin : clase.horaFin,
        asistentes: 0,
        puntuales: 0,
        tardes: 0,
        deOtroHorario: 0,
        recuperando: 0,
        faltas: 0,
      };
      sesiones.set(clave, sesion);
    }
    return sesion;
  };
  for (const evento of m.eventos) {
    const clase = m.clases[evento.clase] as ClaseModelo;
    if (!pasa(clase) || evento.fecha < f.desde || evento.fecha > f.hasta) continue;
    const sesion = sesionDe(clase, evento.fecha);
    // En una sesión de recuperación de cierre solo cuentan las `RECUPERACION` (P4).
    if (sesion.tipo === 'RECUPERACION_CIERRE' && evento.tipo !== 'RECUPERACION') continue;
    sesion.asistentes += 1;
    if (evento.estado === 'PUNTUAL') sesion.puntuales += 1;
    else sesion.tardes += 1;
    if (evento.tipo === 'FUERA_HORARIO') sesion.deOtroHorario += 1;
    if (evento.tipo === 'RECUPERACION') sesion.recuperando += 1;
  }
  for (const falta of m.faltas) {
    const clase = m.clases[falta.clase] as ClaseModelo;
    if (!pasa(clase) || falta.fecha < f.desde || falta.fecha > f.hasta) continue;
    sesionDe(clase, falta.fecha).faltas += 1;
  }
  // El filtro por hora es el de la hora de la sesión, no el de la clase de origen (038b, criterio 36): una recuperación de cierre
  // cuenta en la hora a la que se movió.
  const delFiltro = [...sesiones.values()].filter((s) => f.horaInicio === undefined || s.horaInicio === f.horaInicio);
  return delFiltro.sort(
    (x, y) =>
      x.fecha.localeCompare(y.fecha) ||
      x.horaInicio.localeCompare(y.horaInicio) ||
      x.clase.nivel.localeCompare(y.clase.nivel) ||
      x.clase.id.localeCompare(y.clase.id),
  );
}

const claseDeJson = (c: ClaseModelo) => ({
  id: c.id,
  nivel: c.nivel,
  diaSemana: c.diaSemana,
  horaInicio: c.horaInicio,
  horaFin: c.horaFin,
});

export function sesionDeJson(s: SesionEsperada) {
  return {
    fecha: s.fecha,
    tipo: s.tipo,
    clase: claseDeJson(s.clase),
    horaInicio: s.horaInicio,
    horaFin: s.horaFin,
    entrenador: s.clase.entrenador,
    asistentes: s.asistentes,
    puntuales: s.puntuales,
    tardes: s.tardes,
    deOtroHorario: s.deOtroHorario,
    recuperando: s.recuperando,
    faltas: s.faltas,
  };
}

export interface PorClaseEsperado {
  clase: ClaseModelo;
  sesiones: number;
  asistentes: number;
  puntuales: number;
  tardes: number;
  deOtroHorario: number;
  recuperando: number;
  faltas: number;
}

export function porClaseEsperado(sesiones: readonly SesionEsperada[]): PorClaseEsperado[] {
  const porClase = new Map<string, PorClaseEsperado>();
  for (const s of sesiones) {
    let fila = porClase.get(s.clase.clave);
    if (!fila) {
      fila = {
        clase: s.clase,
        sesiones: 0,
        asistentes: 0,
        puntuales: 0,
        tardes: 0,
        deOtroHorario: 0,
        recuperando: 0,
        faltas: 0,
      };
      porClase.set(s.clase.clave, fila);
    }
    fila.sesiones += 1;
    fila.asistentes += s.asistentes;
    fila.puntuales += s.puntuales;
    fila.tardes += s.tardes;
    fila.deOtroHorario += s.deOtroHorario;
    fila.recuperando += s.recuperando;
    fila.faltas += s.faltas;
  }
  return [...porClase.values()].sort(
    (x, y) =>
      x.clase.diaSemana - y.clase.diaSemana ||
      x.clase.horaInicio.localeCompare(y.clase.horaInicio) ||
      x.clase.nivel.localeCompare(y.clase.nivel) ||
      x.clase.id.localeCompare(y.clase.id),
  );
}

export function porClaseDeJson(f: PorClaseEsperado) {
  return {
    clase: claseDeJson(f.clase),
    entrenador: f.clase.entrenador,
    sesiones: f.sesiones,
    asistentes: f.asistentes,
    puntuales: f.puntuales,
    tardes: f.tardes,
    deOtroHorario: f.deOtroHorario,
    recuperando: f.recuperando,
    faltas: f.faltas,
    promedioPorSesion: promedioTexto(f.asistentes, f.sesiones),
  };
}

export interface PorHoraEsperado {
  diaSemana: number;
  horaInicio: string;
  fechas: number;
  cupo: number | null;
  asistentes: number;
  promedioPorFecha: string;
  porcentajeOcupacion: string | null;
}

/** El bloque `porHora` (038b, criterio 36): por día y hora con sesiones, cuántos días hubo y sus asistentes contra el cupo de ahora. */
export function porHoraEsperado(
  sesiones: readonly SesionEsperada[],
  cupos: Readonly<Record<string, number | null>>,
): PorHoraEsperado[] {
  const horas = new Map<string, { diaSemana: number; horaInicio: string; fechas: Set<string>; asistentes: number }>();
  for (const s of sesiones) {
    const diaSemana = ((new Date(`${s.fecha}T00:00:00.000Z`).getUTCDay() + 6) % 7) + 1;
    const clave = `${diaSemana}@${s.horaInicio}`;
    const fila = horas.get(clave) ?? { diaSemana, horaInicio: s.horaInicio, fechas: new Set<string>(), asistentes: 0 };
    fila.fechas.add(s.fecha);
    fila.asistentes += s.asistentes;
    horas.set(clave, fila);
  }
  return [...horas.values()]
    .sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio))
    .map((f) => {
      const cupo = cupos[f.horaInicio] ?? null;
      return {
        diaSemana: f.diaSemana,
        horaInicio: f.horaInicio,
        fechas: f.fechas.size,
        cupo,
        asistentes: f.asistentes,
        promedioPorFecha: promedioTexto(f.asistentes, f.fechas.size),
        porcentajeOcupacion: cupo === null ? null : porcentajeTexto(f.asistentes, cupo * f.fechas.size),
      };
    });
}

/** `porHora` es `null` (y el porcentaje total también) cuando mediría una parte contra el cupo de todos. */
export function totalesDeR4(sesiones: readonly SesionEsperada[], porHora: readonly PorHoraEsperado[] | null) {
  const suma = (campo: 'asistentes' | 'puntuales' | 'tardes' | 'deOtroHorario' | 'recuperando' | 'faltas') =>
    sesiones.reduce((total, s) => total + s[campo], 0);
  const asistentes = suma('asistentes');
  // La suma de las horas abiertas: sus asistentes contra cupo × días.
  const abiertas = (porHora ?? []).filter((h) => h.cupo !== null);
  const lugares = abiertas.reduce((total, h) => total + (h.cupo as number) * h.fechas, 0);
  const enAbiertas = abiertas.reduce((total, h) => total + h.asistentes, 0);
  return {
    sesiones: sesiones.length,
    asistentes,
    puntuales: suma('puntuales'),
    tardes: suma('tardes'),
    deOtroHorario: suma('deOtroHorario'),
    recuperando: suma('recuperando'),
    faltas: suma('faltas'),
    promedioPorSesion: promedioTexto(asistentes, sesiones.length),
    porcentajeOcupacion: lugares === 0 ? null : porcentajeTexto(enAbiertas, lugares),
  };
}

/** R4 contra el modelo: forma exacta, cada sesión, cada clase y los totales. */
export function comprobarR4(
  cuerpo: Objeto,
  m: Academia034,
  f: FiltroDeR4,
  alcance: 'TODO' | 'SUS_CLASES',
  contexto = 'R4',
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R4);
  expect(cuerpo['reporte'], contexto).toBe('ASISTENCIA_GENERAL');
  expect(cuerpo['desde'], contexto).toBe(f.desde);
  expect(cuerpo['hasta'], contexto).toBe(f.hasta);
  expect(cuerpo['alcance'], contexto).toBe(alcance);
  expect(typeof cuerpo['generadoEn'], contexto).toBe('string');
  const sesiones = sesionesEsperadas(m, f);
  const delJson = cuerpo['sesiones'] as Objeto[];
  for (const sesion of delJson) {
    expect(clavesDe(sesion), `${contexto}: claves de una sesión`).toEqual(CLAVES_DE_SESION);
    expect(clavesDe(sesion['clase']), `${contexto}: claves de la clase`).toEqual(CLAVES_DE_CLASE_034);
    expect(clavesDe(sesion['entrenador']), `${contexto}: claves del entrenador`).toEqual(CLAVES_DE_PERSONA_034);
  }
  expect(delJson, `${contexto}: sesiones`).toEqual(sesiones.map(sesionDeJson));
  const porClase = cuerpo['porClase'] as Objeto[];
  for (const fila of porClase) expect(clavesDe(fila), `${contexto}: claves de porClase`).toEqual(CLAVES_DE_POR_CLASE);
  expect(porClase, `${contexto}: porClase`).toEqual(porClaseEsperado(sesiones).map(porClaseDeJson));
  const parcial =
    alcance === 'SUS_CLASES' || f.claseId !== undefined || f.nivel !== undefined || f.entrenadorId !== undefined;
  const porHora = parcial ? null : porHoraEsperado(sesiones, m.cupos);
  for (const fila of (cuerpo['porHora'] ?? []) as Objeto[])
    expect(clavesDe(fila), `${contexto}: claves de porHora`).toEqual(CLAVES_DE_POR_HORA);
  expect(cuerpo['porHora'], `${contexto}: porHora`).toEqual(porHora);
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R4);
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual(totalesDeR4(sesiones, porHora));
}

/** R4 de un rango sin nada (o con un filtro que no coincide con ninguna clase): todo en cero, sin sesiones ni clases. */
export function comprobarR4EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, `${contexto}: debe ser un objeto`).not.toBeNull();
  const c = cuerpo as Objeto;
  expect(c['sesiones'], `${contexto}: sesiones`).toEqual([]);
  expect(c['porClase'], `${contexto}: porClase`).toEqual([]);
  const t = c['totales'] as Objeto;
  for (const clave of ['sesiones', 'asistentes', 'puntuales', 'tardes', 'deOtroHorario', 'recuperando', 'faltas'])
    expect(t[clave], `${contexto}: totales.${clave}`).toBe(0);
  expect(Number(t['promedioPorSesion']), `${contexto}: totales.promedioPorSesion`).toBe(0);
  // Sin sesiones no hay horas con las que medir: `porHora` vacío (o `null` con un filtro) y sin porcentaje.
  expect([null, []], `${contexto}: porHora`).toContainEqual(c['porHora']);
  expect(t['porcentajeOcupacion'], `${contexto}: totales.porcentajeOcupacion`).toBeNull();
}

// ---------------------------------------------------------------------------------------------------------------------
// R5 contra el modelo
// ---------------------------------------------------------------------------------------------------------------------

export interface TotalesDeR5 {
  asistencias: number;
  puntuales: number;
  tardes: number;
  faltas: number;
  qr: number;
  manuales: number;
}

/** Los totales de un alumno en un conjunto de meses `AAAA-MM` calculados del modelo. */
export function totalesDeR5(m: Academia034, alumno: string, meses: readonly string[]): TotalesDeR5 {
  const eventos = m.eventos.filter((v) => v.alumno === alumno && meses.includes(v.fecha.slice(0, 7)));
  return {
    asistencias: eventos.length,
    puntuales: eventos.filter((v) => v.estado === 'PUNTUAL').length,
    tardes: eventos.filter((v) => v.estado === 'TARDE').length,
    faltas: m.faltas.filter((v) => v.alumno === alumno && meses.includes(v.fecha.slice(0, 7))).length,
    qr: eventos.filter((v) => v.metodo === 'QR').length,
    manuales: eventos.filter((v) => v.metodo === 'MANUAL').length,
  };
}

/** Los meses `AAAA-MM` de `desde` a `hasta`, los dos incluidos. */
export function mesesDe034(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  let [anio, mes] = [Number(desde.slice(0, 4)), Number(desde.slice(5, 7))];
  while (`${anio}-${String(mes).padStart(2, '0')}` <= hasta) {
    meses.push(`${anio}-${String(mes).padStart(2, '0')}`);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
  return meses;
}

/** R5 contra el modelo: forma exacta, el alumno, un bloque por mes y los totales (los registros se comparan aparte con la 009b). */
export function comprobarR5(
  cuerpo: Objeto,
  m: Academia034,
  alumno: string,
  desde: string,
  hasta: string,
  contexto = 'R5',
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R5);
  expect(cuerpo['reporte'], contexto).toBe('ASISTENCIA_ALUMNO');
  expect(cuerpo['desde'], contexto).toBe(desde);
  expect(cuerpo['hasta'], contexto).toBe(hasta);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  const persona = m.alumnos[alumno] as AlumnoModelo;
  expect(clavesDe(cuerpo['alumno']), `${contexto}: claves del alumno`).toEqual(CLAVES_DE_ALUMNO_R5);
  expect(cuerpo['alumno'], `${contexto}: el alumno`).toEqual({
    nombres: persona.nombres,
    apellidos: persona.apellidos,
    nivel: persona.nivel,
    estado: persona.estado,
  });
  const meses = mesesDe034(desde, hasta);
  const delJson = cuerpo['meses'] as Objeto[];
  expect(
    delJson.map((v) => v['mes']),
    `${contexto}: un bloque por mes, en orden`,
  ).toEqual(meses);
  for (const bloque of delJson) {
    expect(clavesDe(bloque), `${contexto}: claves de un mes`).toEqual(CLAVES_DE_MES_R5);
    expect(bloque['totales'], `${contexto}: totales de ${String(bloque['mes'])}`).toEqual(
      totalesDeR5(m, alumno, [String(bloque['mes'])]),
    );
  }
  expect(cuerpo['totales'], `${contexto}: totales del periodo`).toEqual(totalesDeR5(m, alumno, meses));
}

// ---------------------------------------------------------------------------------------------------------------------
// R7: el sembrado de mensualidades de A y B (con sus estados) y lo esperado
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaEsperadaR7 {
  clave: string;
  alumnoId: string;
  nombres: string;
  apellidos: string;
  estado: EstadoDeMensualidad034;
  mesPagado: boolean;
  /** El mes de la mensualidad que muestra (el de octubre para un vencido). */
  mesDeLaMensualidad: string;
  clasesUsadas: number;
  clasesTotales: number;
  siguiente: { mes: string; estado: 'PAGADA' | 'EN_VERIFICACION' } | null;
  /** Si pertenece a «alumno activo» (D-42 punto 3): tiene la mensualidad de M pagada. */
  activo: boolean;
}

export interface MensualidadesSembradas {
  A: { academiaId: string; filas: FilaEsperadaR7[]; ausentes: string[]; secretos: string[] };
  B: { academiaId: string; filas: FilaEsperadaR7[]; ausentes: string[]; secretos: string[] };
}

const PLAN_DE_PRUEBA = 'Plan 3 por semana';

async function matriculaEnVerificacion(academiaId: string, alumnoId: string, matriculaId: string): Promise<void> {
  const fila = filaPagoValida(academiaId, { alumnoId, matriculaId }, { metodo: 'YAPE', monto: '120.00' });
  await insertarPago('propietario', academiaId, fila);
}

/**
 * Siembra las mensualidades de A y B para «ahora» el viernes 27/11/2026 a las 10:00 de Lima (M = 2026-11; «por vencer» desde el 26/11 con 5 días).
 *
 * A: Zapata (Nov `VIGENTE`, 3 usadas: por vencer), Apaza (Nov y Dic `VIGENTE`: al día), Mamani (vencida: Oct `FINALIZADA`), Quintana (Nov `VIGENTE` con las 12 usadas: por vencer y activa), Rojas (Nov en verificación: pendiente,
 * sin mes pagado), Soto (Nov `VIGENTE` y Dic en verificación: pendiente con mes pagado) y, fuera del reporte, Tapia (solo Dic `VIGENTE`), Uribe (`INACTIVO`), Vega (`CLIENTE`) y Yaranga (vencida desde septiembre).
 * B: Zegarra (Nov: por vencer), Yupanqui (Nov y Dic: al día), Xavier (vencida: Oct), cada cifra distinta de la de A.
 */
export async function sembrarMensualidades034(e: EscenarioPagos): Promise<MensualidadesSembradas> {
  const SEPTIEMBRE: MesDeCierre = { anio: 2026, mes: 9 };
  interface Spec {
    clave: string;
    nombres: string;
    apellidos: string;
    estado: 'CLIENTE' | 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
    matriculas: { mes: MesDeCierre; estado: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA'; clasesUsadas?: number }[];
    enVerificacion?: string[];
    esperado?: Omit<FilaEsperadaR7, 'clave' | 'alumnoId' | 'nombres' | 'apellidos'>;
  }
  const sembrar = async (academia: 'A' | 'B', specs: Spec[]) => {
    const academiaId = academia === 'A' ? e.A.id : e.B.id;
    const filas: FilaEsperadaR7[] = [];
    const ausentes: string[] = [];
    const secretos: string[] = [];
    for (const spec of specs) {
      const sembrado = await sembrarAlumno(
        { e },
        {
          academia,
          estado: spec.estado,
          nombres: spec.nombres,
          apellidos: spec.apellidos,
          matriculas: spec.matriculas,
        },
      );
      secretos.push(sembrado.dni);
      for (const [i, matricula] of spec.matriculas.entries()) {
        if (matricula.estado === 'RESERVADA' && spec.enVerificacion?.includes(claveDeMes(matricula.mes)))
          await matriculaEnVerificacion(academiaId, sembrado.alumnoId, sembrado.matriculaIds[i] as string);
      }
      if (spec.esperado)
        filas.push({
          clave: spec.clave,
          alumnoId: sembrado.alumnoId,
          nombres: spec.nombres,
          apellidos: spec.apellidos,
          ...spec.esperado,
        });
      else ausentes.push(sembrado.alumnoId, spec.nombres, spec.apellidos);
    }
    filas.sort(
      (x, y) =>
        (x.apellidos < y.apellidos ? -1 : x.apellidos > y.apellidos ? 1 : 0) ||
        (x.nombres < y.nombres ? -1 : x.nombres > y.nombres ? 1 : 0) ||
        (x.alumnoId < y.alumnoId ? -1 : 1),
    );
    return { academiaId, filas, ausentes, secretos };
  };
  const A = await sembrar('A', [
    {
      clave: 'zapata',
      nombres: 'Ana',
      apellidos: 'Zapata',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 3 }],
      esperado: {
        estado: 'POR_VENCER',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 3,
        clasesTotales: 12,
        siguiente: null,
        activo: true,
      },
    },
    {
      clave: 'apaza',
      nombres: 'Beto',
      apellidos: 'Apaza',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE' },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
      esperado: {
        estado: 'AL_DIA',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 0,
        clasesTotales: 12,
        siguiente: { mes: '2026-12', estado: 'PAGADA' },
        activo: true,
      },
    },
    {
      clave: 'mamani',
      nombres: 'Carla',
      apellidos: 'Mamani',
      estado: 'ALUMNO_VENCIDO',
      matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA', clasesUsadas: 12 }],
      esperado: {
        estado: 'VENCIDO',
        mesPagado: false,
        mesDeLaMensualidad: '2026-10',
        clasesUsadas: 12,
        clasesTotales: 12,
        siguiente: null,
        activo: false,
      },
    },
    {
      clave: 'quintana',
      nombres: 'Dante',
      apellidos: 'Quintana',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 12 }],
      esperado: {
        estado: 'POR_VENCER',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 12,
        clasesTotales: 12,
        siguiente: null,
        activo: true,
      },
    },
    {
      clave: 'rojas',
      nombres: 'Elisa',
      apellidos: 'Rojas',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
      enVerificacion: ['2026-11'],
      esperado: {
        estado: 'PENDIENTE_VERIFICACION',
        mesPagado: false,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 0,
        clasesTotales: 12,
        siguiente: null,
        activo: false,
      },
    },
    {
      clave: 'soto',
      nombres: 'Fabio',
      apellidos: 'Soto',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 5 },
        { mes: DICIEMBRE, estado: 'RESERVADA' },
      ],
      enVerificacion: ['2026-12'],
      esperado: {
        estado: 'PENDIENTE_VERIFICACION',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 5,
        clasesTotales: 12,
        siguiente: { mes: '2026-12', estado: 'EN_VERIFICACION' },
        activo: true,
      },
    },
    {
      clave: 'tapia',
      nombres: 'Gina',
      apellidos: 'Tapia',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
    },
    {
      clave: 'uribe',
      nombres: 'Hugo',
      apellidos: 'Uribe',
      estado: 'INACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
    },
    {
      clave: 'vega',
      nombres: 'Iris',
      apellidos: 'Vega',
      estado: 'CLIENTE',
      matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
    },
    {
      clave: 'yaranga',
      nombres: 'Julia',
      apellidos: 'Yaranga',
      estado: 'ALUMNO_VENCIDO',
      matriculas: [{ mes: SEPTIEMBRE, estado: 'FINALIZADA' }],
    },
  ]);
  const B = await sembrar('B', [
    {
      clave: 'zegarra',
      nombres: 'Bruno',
      apellidos: 'Zegarra',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 7 }],
      esperado: {
        estado: 'POR_VENCER',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 7,
        clasesTotales: 12,
        siguiente: null,
        activo: true,
      },
    },
    {
      clave: 'yupanqui',
      nombres: 'Camila',
      apellidos: 'Yupanqui',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 2 },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
      esperado: {
        estado: 'AL_DIA',
        mesPagado: true,
        mesDeLaMensualidad: '2026-11',
        clasesUsadas: 2,
        clasesTotales: 12,
        siguiente: { mes: '2026-12', estado: 'PAGADA' },
        activo: true,
      },
    },
    {
      clave: 'xavier',
      nombres: 'Daniel',
      apellidos: 'Xavier',
      estado: 'ALUMNO_VENCIDO',
      matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA', clasesUsadas: 9 }],
      esperado: {
        estado: 'VENCIDO',
        mesPagado: false,
        mesDeLaMensualidad: '2026-10',
        clasesUsadas: 9,
        clasesTotales: 12,
        siguiente: null,
        activo: false,
      },
    },
  ]);
  return { A, B };
}

/** Siembra `cantidad` alumnos de la academia con la mensualidad de noviembre `VIGENTE` (como dueño, en dos sentencias), con apellidos «Masivo0001»… y las clases dadas. */
export async function sembrarAlumnosEnMasa034(
  academiaId: string,
  planId: string,
  claseIds: readonly string[],
  cantidad: number,
): Promise<void> {
  const conCobro = sqlMatriculasConCobro(
    `SELECT ('00000000-0000-4000-9000-' || lpad(n.g::text, 12, '0'))::uuid AS id, $1::uuid AS academia_id,
            ('00000000-0000-4000-8000-' || lpad(n.g::text, 12, '0'))::uuid AS alumno_id, $2::uuid AS plan_id, NULL::uuid AS solicitud_id,
            2026 AS anio, 11 AS mes, DATE '2026-11-01' AS fecha_inicio, DATE '2026-11-30' AS fecha_fin, 12 AS clases_totales,
            0 AS clases_usadas, 120.00::numeric AS precio_plan, 120.00::numeric AS monto_calculado, 'VIGENTE'::estado_matricula AS estado,
            NULL::timestamptz AS reserva_vence_en, now() AS creado_en, now() AS actualizado_en
       FROM n`,
  );
  await ejecutarComo(
    'propietario',
    `WITH n AS (SELECT g FROM generate_series(1, $3::int) AS g),
          nuevos AS (
            INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
            SELECT ('00000000-0000-4000-8000-' || lpad(n.g::text, 12, '0'))::uuid, $1::uuid, '9' || lpad(n.g::text, 7, '0'), 'Masivo', 'Masivo' || lpad(n.g::text, 4, '0'),
                   DATE '2000-01-15', '987654321', 'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, now(), now()
              FROM n
            RETURNING id
          ),
          ${conCobro.ctes}
     ${conCobro.insertar}`,
    [academiaId, planId, cantidad],
    { academiaId },
  );
  await ejecutarComo(
    'propietario',
    `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
     SELECT $1::uuid, ('00000000-0000-4000-9000-' || lpad(g::text, 12, '0'))::uuid, c.dia_semana, c.hora_inicio, c.nivel
       FROM generate_series(1, $3::int) AS g CROSS JOIN unnest($2::uuid[]) AS x(clase)
       JOIN clases c ON c.academia_id = $1::uuid AND c.id = x.clase`,
    [academiaId, [...claseIds], cantidad],
    { academiaId },
  );
}

/** R7 contra el modelo: forma exacta, cada alumno en su orden y los totales por estado. `incluir` filtra las filas esperadas (por ejemplo, por estado). */
export function comprobarR7(
  cuerpo: Objeto,
  esperadas: readonly FilaEsperadaR7[],
  mes: string,
  contexto = 'R7',
  totalesDelModelo?: readonly FilaEsperadaR7[],
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R7);
  expect(cuerpo['reporte'], contexto).toBe('MENSUALIDADES');
  expect(cuerpo['desde'], contexto).toBe(mes);
  expect(cuerpo['hasta'], contexto).toBe(mes);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  const alumnos = cuerpo['alumnos'] as Objeto[];
  expect(
    alumnos.map((v) => v['alumnoId']),
    `${contexto}: los alumnos, en orden de apellidos, nombres e id`,
  ).toEqual(esperadas.map((v) => v.alumnoId));
  for (const [i, fila] of alumnos.entries()) {
    const esperado = esperadas[i] as FilaEsperadaR7;
    expect(clavesDe(fila), `${contexto}: claves de ${esperado.apellidos}`).toEqual(CLAVES_DE_ALUMNO_R7);
    expect(clavesDe(fila['mensualidad']), `${contexto}: claves de la mensualidad de ${esperado.apellidos}`).toEqual(
      CLAVES_DE_MENSUALIDAD_R7,
    );
    expect(
      {
        nombres: fila['nombres'],
        apellidos: fila['apellidos'],
        nivel: fila['nivel'],
        estado: fila['estado'],
        mesPagado: fila['mesPagado'],
        siguiente: fila['siguiente'],
      },
      `${contexto}: ${esperado.apellidos}`,
    ).toEqual({
      nombres: esperado.nombres,
      apellidos: esperado.apellidos,
      nivel: 'BASICO',
      estado: esperado.estado,
      mesPagado: esperado.mesPagado,
      siguiente: esperado.siguiente,
    });
    const mensualidad = fila['mensualidad'] as Objeto;
    expect(
      {
        mes: mensualidad['mes'],
        plan: mensualidad['plan'],
        clasesUsadas: mensualidad['clasesUsadas'],
        clasesTotales: mensualidad['clasesTotales'],
      },
      `${contexto}: la mensualidad de ${esperado.apellidos}`,
    ).toEqual({
      mes: esperado.mesDeLaMensualidad,
      plan: { nombre: PLAN_DE_PRUEBA },
      clasesUsadas: esperado.clasesUsadas,
      clasesTotales: esperado.clasesTotales,
    });
    expect(Array.isArray(mensualidad['clases']), `${contexto}: clases`).toBe(true);
  }
  const base = totalesDelModelo ?? esperadas;
  const cuenta = (estado: EstadoDeMensualidad034) => base.filter((v) => v.estado === estado).length;
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R7);
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual({
    AL_DIA: cuenta('AL_DIA'),
    POR_VENCER: cuenta('POR_VENCER'),
    VENCIDO: cuenta('VENCIDO'),
    PENDIENTE_VERIFICACION: cuenta('PENDIENTE_VERIFICACION'),
    conMesPagado: base.filter((v) => v.mesPagado).length,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// El Excel contra su JSON
// ---------------------------------------------------------------------------------------------------------------------

export const FORMATO_DE_PORCENTAJE = '0.0"%"';

const numerosDe = (fila: FilaLeida): number[] =>
  fila.celdas.filter((c) => typeof c.valor === 'number').map((c) => c.valor as number);
/** Los números de la fila: los de las celdas numéricas y los de las de texto que son un número (un promedio escrito como `"12.0"`). */
const numerosYTextosNumericos = (fila: FilaLeida): number[] => [
  ...numerosDe(fila),
  ...fila.celdas
    .filter((c) => typeof c.valor === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(c.valor))
    .map((c) => Number(c.valor)),
];
const porcentajeDeLaFila = (fila: FilaLeida): number | undefined =>
  fila.celdas.find((c) => typeof c.valor === 'number' && c.formato === FORMATO_DE_PORCENTAJE)?.valor as
    number | undefined;
const sinCelda = (texto: string): string => sinTildes(texto);

function filaConTodo(fila: FilaLeida, textos: readonly (string | undefined)[], contexto: string): void {
  const texto = sinCelda(textoDeLaFila(fila));
  for (const parte of textos)
    if (parte !== undefined) expect(texto, `${contexto}: «${parte}»`).toContain(sinCelda(parte));
}

function sinCodigosCrudos034(fila: FilaLeida, contexto: string): void {
  for (const celda of fila.celdas) {
    if (typeof celda.valor === 'string')
      expect(celda.valor, `${contexto}: los tipos y estados van en palabras`).not.toMatch(
        /^(NORMAL|RECUPERACION_CIERRE|AL_DIA|POR_VENCER|VENCIDO|PENDIENTE_VERIFICACION|PUNTUAL|TARDE|QR|MANUAL)$/,
      );
  }
}

function sinFormulas(libro: ExcelJS.Workbook): void {
  for (const hoja of libro.worksheets)
    for (const fila of filasDe(hoja))
      for (const celda of fila.celdas)
        expect(
          celda.valor !== null && typeof celda.valor === 'object' && 'formula' in (celda.valor as object),
          `${hoja.name}: ninguna celda es una fórmula`,
        ).toBe(false);
}

function esNegrita(hoja: ExcelJS.Worksheet, fila: FilaLeida): boolean {
  let negrita = false;
  hoja.getRow(fila.numero).eachCell((celda) => {
    if (celda.font?.bold) negrita = true;
  });
  return negrita;
}

/** El Excel de R4 coincide con su JSON: «Por clase» (con su fila «Total»), «Sesiones» y, si hay `porHora`, «Por hora». */
export function comprobarExcelDeR4(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, json['porHora'] === null ? HOJAS_034A[R4] : [...HOJAS_034A[R4], 'Por hora']);
  sinFormulas(libro);
  if (json['porHora'] !== null) {
    const horas = json['porHora'] as Objeto[];
    const filasDeHoras = filasDe(hojaDe(libro, 'Por hora')).filter(
      (f) => numerosDe(f).length >= 2 && !esFilaDeTotal(f),
    );
    expect(filasDeHoras, 'Por hora: una fila por día y hora').toHaveLength(horas.length);
    for (const [i, hora] of horas.entries()) {
      const leida = filasDeHoras[i] as FilaLeida;
      const contexto = `Por hora, fila ${i + 1}`;
      const cifras = [Number(hora['fechas']), Number(hora['asistentes'])];
      if (hora['cupo'] !== null) cifras.push(Number(hora['cupo']));
      expect(contieneNumeros(numerosDe(leida), cifras).falta, `${contexto}: cifras`).toEqual([]);
      expect(porcentajeDeLaFila(leida), `${contexto}: el porcentaje`).toBe(
        hora['porcentajeOcupacion'] === null ? undefined : Number(hora['porcentajeOcupacion']),
      );
    }
  }
  const sesiones = json['sesiones'] as Objeto[];
  const hojaDeSesiones = hojaDe(libro, 'Sesiones');
  const filas = filasDe(hojaDeSesiones).filter((f) => numerosDe(f).length >= 6 && !esFilaDeTotal(f));
  expect(filas, 'Sesiones: una fila por sesión, sin filas de más ni de menos').toHaveLength(sesiones.length);
  for (const [i, sesion] of sesiones.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Sesiones, fila ${i + 1}`;
    const clase = sesion['clase'] as Objeto;
    const entrenador = sesion['entrenador'] as Objeto;
    expect(
      contieneNumeros(numerosDe(fila), [
        Number(sesion['asistentes']),
        Number(sesion['puntuales']),
        Number(sesion['tardes']),
        Number(sesion['deOtroHorario']),
        Number(sesion['recuperando']),
        Number(sesion['faltas']),
      ]).falta,
      `${contexto}: cifras que faltan en la fila`,
    ).toEqual([]);
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de la sesión`).toContain(String(sesion['fecha']));
    filaConTodo(
      fila,
      [
        String(sesion['horaInicio']),
        String(sesion['horaFin']),
        String(entrenador['nombres']),
        String(entrenador['apellidos']),
        String(clase['nivel']).toLowerCase(),
      ],
      contexto,
    );
    const texto = sinCelda(textoDeLaFila(fila));
    if (sesion['tipo'] === 'RECUPERACION_CIERRE') expect(texto, `${contexto}: tipo`).toContain('recuperacion');
    else expect(texto, `${contexto}: tipo`).not.toContain('recuperacion de cierre');
    sinCodigosCrudos034(fila, contexto);
  }
  const porClase = json['porClase'] as Objeto[];
  const hojaDeClases = hojaDe(libro, 'Por clase');
  const filasDeClases = filasDe(hojaDeClases).filter((f) => numerosDe(f).length >= 7 && !esFilaDeTotal(f));
  expect(filasDeClases, 'Por clase: una fila por clase, sin filas de más ni de menos').toHaveLength(porClase.length);
  for (const [i, fila] of porClase.entries()) {
    const leida = filasDeClases[i] as FilaLeida;
    const contexto = `Por clase, fila ${i + 1}`;
    const entrenador = fila['entrenador'] as Objeto;
    expect(
      contieneNumeros(numerosDe(leida), [
        Number(fila['sesiones']),
        Number(fila['asistentes']),
        Number(fila['puntuales']),
        Number(fila['tardes']),
        Number(fila['deOtroHorario']),
        Number(fila['recuperando']),
        Number(fila['faltas']),
      ]).falta,
      `${contexto}: cifras que faltan en la fila`,
    ).toEqual([]);
    expect(numerosYTextosNumericos(leida), `${contexto}: el promedio por sesión`).toContain(
      Number(fila['promedioPorSesion']),
    );
    filaConTodo(leida, [String(entrenador['nombres']), String(entrenador['apellidos'])], contexto);
  }
  const total = filaDeTotal(hojaDeClases);
  expect(total, 'la fila «Total» de Por clase').toBeDefined();
  const totales = json['totales'] as Objeto;
  expect(
    contieneNumeros(numerosDe(total as FilaLeida), [
      Number(totales['sesiones']),
      Number(totales['asistentes']),
      Number(totales['puntuales']),
      Number(totales['tardes']),
      Number(totales['deOtroHorario']),
      Number(totales['recuperando']),
      Number(totales['faltas']),
    ]).falta,
    'el total de Por clase',
  ).toEqual([]);
  expect(porcentajeDeLaFila(total as FilaLeida), 'el porcentaje del total, con el formato 0.0"%"').toBe(
    totales['porcentajeOcupacion'] === null ? undefined : Number(totales['porcentajeOcupacion']),
  );
  expect(esNegrita(hojaDeClases, total as FilaLeida), 'la fila «Total» va en negrita').toBe(true);
}

/** El Excel de R5 coincide con su JSON: «Resumen» (el alumno y los totales de cada mes) y «Registros» (todos los meses), sin filas de más ni de menos. */
export function comprobarExcelDeR5(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_034A[R5]);
  sinFormulas(libro);
  const alumno = json['alumno'] as Objeto;
  const resumen = hojaDe(libro, 'Resumen');
  const textoDelResumen = sinCelda(filasDe(resumen).map(textoDeLaFila).join('\n'));
  expect(textoDelResumen, 'Resumen: el alumno').toContain(sinCelda(String(alumno['nombres'])));
  expect(textoDelResumen, 'Resumen: el alumno').toContain(sinCelda(String(alumno['apellidos'])));
  for (const bloque of json['meses'] as Objeto[]) {
    const mes = String(bloque['mes']);
    const fila = filasDe(resumen).find((f) => mesEnPalabras(mes).test(sinCelda(textoDeLaFila(f))));
    expect(fila, `Resumen: la fila de ${mes}`).toBeDefined();
    const t = bloque['totales'] as Objeto;
    expect(
      contieneNumeros(numerosDe(fila as FilaLeida), [
        Number(t['asistencias']),
        Number(t['puntuales']),
        Number(t['tardes']),
        Number(t['faltas']),
        Number(t['qr']),
        Number(t['manuales']),
      ]).falta,
      `Resumen: los totales de ${mes}`,
    ).toEqual([]);
  }
  const registros = (json['meses'] as Objeto[]).flatMap((bloque) => bloque['registros'] as Objeto[]);
  const hoja = hojaDe(libro, 'Registros');
  const filas = filasDe(hoja).filter(
    (f) => fechasDeLaFila(f).length > 0 && !/generado/.test(sinCelda(textoDeLaFila(f))),
  );
  expect(filas, 'Registros: una fila por registro de todos los meses, sin filas de más ni de menos').toHaveLength(
    registros.length,
  );
  for (const [i, registro] of registros.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Registros, fila ${i + 1}`;
    expect(fechasDeLaFila(fila), `${contexto}: la fecha`).toContain(String(registro['fecha']));
    const clase = registro['clase'] as Objeto;
    filaConTodo(fila, [String(clase['horaInicio']), String(clase['horaFin'])], contexto);
    const texto = sinCelda(textoDeLaFila(fila));
    if (registro['tipo'] === 'FALTA') {
      expect(texto, `${contexto}: una falta`).toContain('falta');
    } else {
      filaConTodo(fila, [String(registro['horaLlegada'])], contexto);
      expect(texto, `${contexto}: puntual o tarde`).toContain(
        registro['estadoLlegada'] === 'PUNTUAL' ? 'puntual' : 'tarde',
      );
      expect(texto, `${contexto}: el método`).toContain(registro['metodo'] === 'QR' ? 'qr' : 'manual');
      if (registro['registroPosterior'] === true)
        expect(texto, `${contexto}: registro posterior`).toContain('posterior');
    }
    sinCodigosCrudos034(fila, contexto);
  }
}

const PALABRAS_DE_ESTADO: Readonly<Record<string, RegExp>> = {
  AL_DIA: /al dia/,
  POR_VENCER: /por vencer/,
  VENCIDO: /vencid/,
  PENDIENTE_VERIFICACION: /verific/,
};

/** El Excel de R7 coincide con su JSON: «Alumnos» (uno por fila, en orden) y «Totales», sin filas de más ni de menos. */
export function comprobarExcelDeR7(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_034A[R7]);
  sinFormulas(libro);
  const alumnos = json['alumnos'] as Objeto[];
  const hoja = hojaDe(libro, 'Alumnos');
  const filas = filasDe(hoja).filter((f) => numerosDe(f).length >= 2 && !esFilaDeTotal(f));
  expect(filas, 'Alumnos: una fila por alumno, sin filas de más ni de menos').toHaveLength(alumnos.length);
  for (const [i, alumno] of alumnos.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Alumnos, fila ${i + 1}`;
    const mensualidad = alumno['mensualidad'] as Objeto;
    const plan = mensualidad['plan'] as Objeto;
    filaConTodo(fila, [String(alumno['nombres']), String(alumno['apellidos']), String(plan['nombre'])], contexto);
    expect(sinCelda(textoDeLaFila(fila)), `${contexto}: el estado en palabras`).toMatch(
      PALABRAS_DE_ESTADO[String(alumno['estado'])] as RegExp,
    );
    expect(
      contieneNumeros(numerosDe(fila), [Number(mensualidad['clasesUsadas']), Number(mensualidad['clasesTotales'])])
        .falta,
      `${contexto}: clases usadas y totales`,
    ).toEqual([]);
    sinCodigosCrudos034(fila, contexto);
  }
  const t = json['totales'] as Objeto;
  const numeros = filasDe(hojaDe(libro, 'Totales')).flatMap(numerosDe);
  expect(
    contieneNumeros(numeros, [
      Number(t['AL_DIA']),
      Number(t['POR_VENCER']),
      Number(t['VENCIDO']),
      Number(t['PENDIENTE_VERIFICACION']),
      Number(t['conMesPagado']),
    ]).falta,
    'Totales: las cantidades por estado y los alumnos con el mes pagado',
  ).toEqual([]);
}

export function comprobarExcelDe034a(reporte: ReporteDe034a, libro: ExcelJS.Workbook, json: Objeto): void {
  if (reporte === R4) comprobarExcelDeR4(libro, json);
  if (reporte === R5) comprobarExcelDeR5(libro, json);
  if (reporte === R7) comprobarExcelDeR7(libro, json);
}

/** Todos los textos del JSON (claves incluidas) como una sola cadena, para buscar huellas. */
export const textoDeClaves = (valor: unknown): string => JSON.stringify(valor);

/** Todo lo que un reporte no puede cambiar: las dos academias (pagos, matrículas, caja, usuarios y auditoría) y sus asistencias y faltas. */
export async function instantanea034(e: Pick<EscenarioPagos, 'A' | 'B'>): Promise<string> {
  return JSON.stringify({
    a: await instantaneaDeLaAcademia(e.A.id),
    b: await instantaneaDeLaAcademia(e.B.id),
    asistenciasA: await leerAsistencias(e.A.id),
    asistenciasB: await leerAsistencias(e.B.id),
    faltasA: await leerInasistencias(e.A.id),
    faltasB: await leerInasistencias(e.B.id),
  });
}

/**
 * Llena, como dueño, todo lo que ningún reporte puede mostrar (RNF-05, Ley 29733): el teléfono, el correo, la dirección y la foto de un alumno de cada academia, su apoderado, su ficha médica con el contacto de emergencia
 * y el motivo de un ajuste de monto. Devuelve los textos únicos para buscarlos en las respuestas y en los archivos (los de A en `a`, los de B en `b`).
 */
export async function sembrarSensibles034(e: EscenarioPagos, s: Sembrado034): Promise<{ a: string[]; b: string[] }> {
  const sembrar = async (
    academiaId: string,
    alumno: AlumnoModelo,
    n: number,
    matriculaId: string,
  ): Promise<string[]> => {
    const textos = {
      telefono: `TEL-ALUMNO-UNICO-${n}`,
      correo: `alumno.unico${n}@ejemplo.invalid`,
      direccion: `Jr. Direccion Unica ${n} Zq`,
      foto: `academias/${academiaId}/alumnos/foto-unica-${n}.jpg`,
      apoderadoNombres: `ApodNombre${n}Zq`,
      apoderadoApellidos: `ApodApellido${n}Zq`,
      apoderadoDni: `30${String(n).padStart(2, '0')}${String(n).padStart(2, '0')}01`,
      apoderadoTelefono: `TEL-APODERADO-UNICO-${n}`,
      enfermedades: `ENFERMEDAD-UNICA-${n}`,
      alergias: `ALERGIA-UNICA-${n}`,
      medicamentos: `MEDICAMENTO-UNICO-${n}`,
      seguro: `SEGURO-UNICO-${n}`,
      contactoNombre: `CONTACTO-EMERGENCIA-UNICO-${n}`,
      contactoTelefono: `TEL-EMERGENCIA-UNICO-${n}`,
      ajuste: `MOTIVO-AJUSTE-UNICO-${n}`,
    };
    await ejecutarComo(
      'propietario',
      'UPDATE alumnos SET telefono = $3, correo = $4, direccion = $5, foto_clave = $6 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [academiaId, alumno.id, textos.telefono, textos.correo, textos.direccion, textos.foto],
      { academiaId },
    );
    await insertarFila('propietario', 'apoderados', academiaId, {
      ...(await filaValida('apoderados', { alumnoId: alumno.id })),
      nombres: textos.apoderadoNombres,
      apellidos: textos.apoderadoApellidos,
      dni: textos.apoderadoDni,
      telefono: textos.apoderadoTelefono,
    });
    await insertarFila(
      'propietario',
      'fichas_medicas',
      academiaId,
      await filaValida('fichas_medicas', { alumnoId: alumno.id }),
    );
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET enfermedades = $3, alergias = $4, medicamentos = $5, seguro = $6,
              contacto_emergencia_nombre = $7, contacto_emergencia_telefono = $8
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [
        academiaId,
        alumno.id,
        textos.enfermedades,
        textos.alergias,
        textos.medicamentos,
        textos.seguro,
        textos.contactoNombre,
        textos.contactoTelefono,
      ],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE cobros SET monto_ajustado = 88, motivo_ajuste = $3, ajustado_por = (SELECT id FROM usuarios WHERE academia_id = $1::uuid AND rol = 'ADMIN' ORDER BY creado_en, id LIMIT 1), ajustado_en = now() WHERE academia_id = $1::uuid AND id = ${sqlCobroDeMatricula('$1', '$2')}`,
      [academiaId, matriculaId, textos.ajuste],
      { academiaId },
    );
    return Object.values(textos);
  };
  const al1 = s.A.alumnos['AL1'] as AlumnoModelo;
  const al2 = s.A.alumnos['AL2'] as AlumnoModelo;
  const bl1 = s.B.alumnos['BL1'] as AlumnoModelo;
  const a = [
    ...(await sembrar(e.A.id, al1, 1, al1.matriculas['2026-11'] as string)),
    ...(await sembrar(e.A.id, al2, 2, al2.matriculas['2026-11'] as string)),
  ];
  const b = await sembrar(e.B.id, bl1, 3, bl1.matriculas['2026-11'] as string);
  s.A.secretos.push(...a);
  s.B.secretos.push(...b);
  return { a, b };
}

/** Una asistencia más en B (BL3 en b1 el 09/11 a las 18:10): sirve para ver que lo que pasa en B no cambia nada de lo de A entre dos lecturas. */
export async function agregarAsistenciaEnB(e: EscenarioPagos, s: Sembrado034): Promise<void> {
  const bl3 = s.B.alumnos['BL3'] as AlumnoModelo;
  await insertarAsistencia034({
    academiaId: e.B.id,
    alumnoId: bl3.id,
    matriculaId: bl3.matriculas['2026-11'] as string,
    claseId: (s.B.clases['b1'] as ClaseModelo).id,
    fecha: '2026-11-09',
    hora: '18:10',
    estado: 'PUNTUAL',
    metodo: 'QR',
    tipo: 'FUERA_HORARIO',
    registradoPor: e.secretariaB.id,
  });
  s.B.eventos.push({
    alumno: 'BL3',
    clase: 'b1',
    fecha: '2026-11-09',
    hora: '18:10',
    tipo: 'FUERA_HORARIO',
    estado: 'PUNTUAL',
    metodo: 'QR',
    posterior: false,
  });
}
