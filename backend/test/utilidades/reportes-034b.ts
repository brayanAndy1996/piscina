// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, plan, sección 2 y DT-4): la auditoría `MATRICULA_MONTO_AJUSTADO` es de la entidad `cobro` (el ajuste es del cobro entero).
// Actualizada por la 039a (spec 039-cobro, criterio 8; D-43 punto 13, aprobada por Bryan el 23/12/2026): R13 pide su propio permiso, `EXCEPCIONES_ADMINISTRADOR`.
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 punto 10): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 30 y 37; D-43 punto 9 y P-1, aprobada por Bryan el 22/12/2026): R11 es «Ocupación por hora» (filas por día y hora, sin clases ni entrenadores) y cuenta también como extras a los afectados de una recuperación de cierre.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type ExcelJS from 'exceljs';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { sqlCobroDeMatricula } from './cobros-sql';
import { cobroDeMatricula } from './cobros';
import { crearCajaDePrueba, enLima, type Objeto } from './caja';
import { leerAsistencias } from './escenario-asistencia';
import { sembrarAgendada } from './escenario-agenda';
import { DICIEMBRE, NOVIEMBRE, sembrarAlumno } from './escenario-cierre';
import { sembrarCierre } from './escenario-cierres';
import { sembrarClase, sembrarPagoDeClase, sembrarPersona } from './escenario-clases-particulares';
import type { EscenarioPagos } from './escenario-pagos';
import {
  OCTUBRE,
  leerHabilitaciones,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from './escenario-recuperables';
import { sembrarRecuperacion } from './escenario-recuperaciones';
import { filaValida, insertarFila, llenarClase, sembrarSolicitud } from './inscripciones';
import { filaPagoValida, insertarPago } from './pagos';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from './planes-clases';
import {
  contieneNumeros,
  esFilaDeTotal,
  esMonto,
  fechasDeLaFila,
  filaDeTotal,
  filasDe,
  hojaDe,
  type FilaLeida,
  montosDeLaFila,
  textoDeLaFila,
} from './reportes';
import {
  AHORA_034,
  type AlumnoModelo,
  CLAVES_DE_CABECERA_034,
  type PersonaModelo,
  porcentajeTexto,
  renombrarUsuario,
  type Sembrado034,
  sembrar034,
  clavesDe,
} from './reportes-034';
import { comprobarHojas, sinTildes } from './reportes-comprobaciones';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 034b (spec 034-reportes-asistencia, criterios 1 a 6, 9, 26, 32 y 33 de R10 «Clases particulares», R11 «Ocupación de aforo», R13 «Excepciones del administrador» y R15 «Cierres y
 * recuperaciones»): las direcciones, el sembrado de A y B encima del de la 034a (clases particulares en los cinco estados con su último pago, ocupación con reservas, extras y una clase por encima del aforo, las cuatro
 * excepciones, cierres vigentes y anulados con y sin recuperación), un modelo de referencia escrito aparte a partir de lo sembrado y de las definiciones de la spec, y las comprobaciones del JSON y del Excel contra ese modelo.
 *
 * Solo usan SQL, HTTP y los contratos públicos de la sección «Contrato» de `spec.md` (el esquema nuevo de `packages/contratos` para estos cuatro reportes todavía no existe: la forma se fija aquí). «Ahora» es el miércoles
 * 11/11/2026 a las 10:00 de Lima (`AHORA_034`): hoy es `2026-11-11` y el mes de hoy, `2026-11`.
 *
 * Suposiciones (no están fijadas en `spec.md` ni en `plan.md`): (1) `autorizadas` de R10 es, o bien las clases en estado `AUTORIZADA`, o bien las que llegaron a autorizarse (`AUTORIZADA`, `PAGADA` y `REALIZADA`): las pruebas aceptan
 * cualquiera de las dos lecturas; (2) `registradoPor` y `alumno` de R13 son `{ nombres, apellidos }`; (3) `horaInicio` y `horaFin` de un cierre de todo el día pueden ser `null` o texto: las pruebas solo las miran en las franjas; (4) en el
 * Excel, las horas son texto `HH:MM`, los tipos y estados van en palabras y los totales de R15 están en alguna de sus dos hojas; (5) `libres` y los porcentajes de R11 salen de `ocupados`, `aforo` y `Decimal` como en la spec.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Direcciones y formas
// ---------------------------------------------------------------------------------------------------------------------

export const R10 = 'clases-particulares';
export const R11 = 'ocupacion-aforo';
export const R13 = 'excepciones';
export const R15 = 'cierres-recuperaciones';
export const REPORTES_034B = [R10, R11, R13, R15] as const;
export type ReporteDe034b = (typeof REPORTES_034B)[number];

export const NOMBRE_DE_REPORTE_034B: Readonly<Record<ReporteDe034b, string>> = {
  [R10]: 'CLASES_PARTICULARES',
  [R11]: 'OCUPACION_AFORO',
  [R13]: 'EXCEPCIONES',
  [R15]: 'CIERRES_RECUPERACIONES',
};

/** El permiso del dato de cada reporte (tabla del criterio 1). */
export const PERMISO_DEL_DATO_034B: Readonly<Record<ReporteDe034b, string>> = {
  [R10]: 'AUTORIZAR_CLASES_PARTICULARES',
  [R11]: 'CONFIGURAR_PLANES_HORARIOS_AFORO',
  [R13]: 'EXCEPCIONES_ADMINISTRADOR',
  [R15]: 'REGISTRAR_DIAS_CIERRE',
};

/** Las hojas del Excel de cada reporte (criterio 32), en orden. */
export const HOJAS_034B: Readonly<Record<ReporteDe034b, readonly string[]>> = {
  [R10]: ['Clases', 'Por entrenador'],
  [R11]: [], // 038b: una sola hoja, sin nombre fijado (`comprobarExcelDeR11`).
  [R13]: ['Excepciones', 'Totales'],
  [R15]: ['Cierres', 'Clases afectadas'],
};

export const RANGO_R10 = 'desde=2026-11-01&hasta=2026-12-31';
export const RANGO_R13 = 'desde=2026-10-01&hasta=2026-11-11';
export const RANGO_R15 = 'desde=2026-11-01&hasta=2026-11-30';

/** La consulta válida de cada reporte (R11 no lleva periodo: siempre es el mes de hoy). */
export const consultaDe034b = (reporte: ReporteDe034b): string =>
  reporte === R10 ? RANGO_R10 : reporte === R13 ? RANGO_R13 : reporte === R15 ? RANGO_R15 : '';

export const rutaDe034b = (reporte: string, formato?: 'xlsx' | 'pdf', consulta?: string): string => {
  const base = `/api/reportes/${reporte}${formato ? `/${formato}` : ''}`;
  return consulta ? `${base}?${consulta}` : base;
};

/** Falla con un mensaje claro si las rutas de la 034b no están registradas: ninguna prueba pasa por casualidad con el 404 de una ruta que no existe. */
export function exigirRutasDe034b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan: string[] = [];
  for (const reporte of REPORTES_034B) {
    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const ruta = `GET /api/reportes/${reporte}${formato ? `/${formato}` : ''}`;
      if (!registradas.includes(ruta)) faltan.push(ruta);
    }
  }
  if (faltan.length > 0) {
    throw new Error(`Falta la funcionalidad de la 034b: ninguna ruta registrada coincide con ${faltan.join(', ')}.`);
  }
}

export const CLAVES_R10 = [...CLAVES_DE_CABECERA_034, 'clases', 'porEntrenador', 'totales'].sort();
export const CLAVES_R11 = [...CLAVES_DE_CABECERA_034, 'horas', 'totales'].sort();
export const CLAVES_R13 = [...CLAVES_DE_CABECERA_034, 'excepciones', 'totales'].sort();
export const CLAVES_R15 = [...CLAVES_DE_CABECERA_034, 'cierres', 'totales'].sort();
export const CLAVES_DE_FILA_R10 = [
  'alumno',
  'duracionMinutos',
  'entrenador',
  'estado',
  'fecha',
  'horaFin',
  'horaInicio',
  'pago',
  'precio',
];
export const CLAVES_DE_PAGO_R10 = ['estado', 'metodo', 'monto'];
export const CLAVES_DE_ENTRENADOR_R10 = [
  'autorizadas',
  'canceladas',
  'cobradas',
  'entrenador',
  'generadas',
  'montoCobrado',
  'realizadas',
];
export const CLAVES_DE_TOTALES_R10 = [
  'autorizadas',
  'canceladas',
  'cobradas',
  'generadas',
  'montoCobrado',
  'realizadas',
];
export const CLAVES_DE_FILA_R11 = [
  'cupo',
  'diaSemana',
  'extras',
  'horaFin',
  'horaInicio',
  'libres',
  'ocupados',
  'pagados',
  'porcentajeOcupacion',
  'reservados',
];
export const CLAVES_DE_TOTALES_R11 = ['cupo', 'horas', 'libres', 'ocupados', 'porcentajeOcupacion'];
export const CLAVES_DE_FILA_R13 = ['alumno', 'detalle', 'fecha', 'hora', 'motivo', 'registradoPor', 'tipo'];
export const CLAVES_DE_TOTALES_R13 = ['AJUSTE_MONTO', 'FUERA_HORARIO', 'RECUPERABLE', 'RECUPERACION'];
export const CLAVES_DE_CIERRE_R15 = [
  'anulacion',
  'clases',
  'detalle',
  'estado',
  'fecha',
  'horaFin',
  'horaInicio',
  'motivo',
  'todoElDia',
];
export const CLAVES_DE_CLASE_AFECTADA_R15 = ['alumnosAfectados', 'clase', 'entrenador', 'recuperacion'];
export const CLAVES_DE_RECUPERACION_R15 = ['fecha', 'horaFin', 'horaInicio'];
export const CLAVES_DE_TOTALES_R15 = ['anulados', 'cierres', 'clasesAfectadas', 'conRecuperacion', 'sinRecuperacion'];

// ---------------------------------------------------------------------------------------------------------------------
// El modelo de referencia (lo sembrado, con sus nombres de clave)
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoDeParticular = 'CREADA' | 'AUTORIZADA' | 'PAGADA' | 'REALIZADA' | 'CANCELADA';

export interface ParticularModelo {
  clave: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  alumno: PersonaModelo;
  entrenador: PersonaModelo;
  estado: EstadoDeParticular;
  /** Con dos decimales: `"50.00"`. */
  precio: string;
  pago: { metodo: string; estado: string; monto: string } | null;
}

export interface ExcepcionModelo {
  clave: string;
  fecha: string;
  hora: string;
  tipo: 'RECUPERABLE' | 'RECUPERACION' | 'FUERA_HORARIO' | 'AJUSTE_MONTO';
  alumno: PersonaModelo;
  registradoPor: PersonaModelo;
  /** Solo donde la siembra lo fija (habilitaciones, ajustes y otro horario). */
  motivo?: string;
  /** Lo que el `detalle` debe traer como mínimo (comparado con `toMatchObject`). */
  detalle?: Objeto;
}

/** Una fila de R11 (038b, criterio 37): un día y una hora, con el cupo de la hora (`null` = cerrada, solo sale con gente). */
export interface OcupacionModelo {
  clave: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  cupo: number | null;
  pagados: number;
  reservados: number;
  extras: number;
}

export interface CierreModelo {
  clave: string;
  fecha: string;
  todoElDia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
  motivo: string;
  detalle: string | null;
  estado: 'VIGENTE' | 'ANULADO';
  /** Clases afectadas (solo un cierre vigente tiene) y cuántas tienen recuperación. */
  afectadas: number;
  conRecuperacion: number;
}

export interface Academia034b {
  academiaId: string;
  particulares: ParticularModelo[];
  excepciones: ExcepcionModelo[];
  /** Las clases de la grilla de M, con lo que cuenta cada una (ya en el orden de la grilla). */
  ocupacion: OcupacionModelo[];
  cierres: CierreModelo[];
  /** Los textos de esta academia que no deben aparecer en ninguna respuesta de la otra. */
  huellas: string[];
  /** Los textos que ninguna respuesta puede llevar (datos personales, comprobantes, motivos que no son parte del reporte). */
  secretos: string[];
}

export interface Sembrado034b {
  base: Sembrado034;
  A: Academia034b;
  B: Academia034b;
}

export const MOTIVO_DE_CANCELACION_A = 'MOTIVO-CANCELACION-PARTICULAR-A1';
export const MOTIVO_DE_CANCELACION_B = 'MOTIVO-CANCELACION-PARTICULAR-B1';

const dinero = (texto: string): string => `${texto}.00`;
const persona = (u: { nombres: string; apellidos: string }): PersonaModelo => ({
  nombres: u.nombres,
  apellidos: u.apellidos,
});

const sumarHora = (hora: string, minutos: number): string => {
  const [h, m] = hora.split(':').map(Number) as [number, number];
  const total = h * 60 + m + minutos;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Suma de montos como texto con dos decimales, en céntimos enteros (sin coma flotante). */
export function sumarMontos034(montos: readonly string[]): string {
  let centimos = 0n;
  for (const monto of montos) {
    const [enteros = '0', decimales = ''] = monto.split('.');
    centimos += BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2));
  }
  const texto = centimos.toString().padStart(3, '0');
  return `${texto.slice(0, -2)}.${texto.slice(-2)}`;
}

/** Una fila de `auditoria` escrita como dueño (la tabla solo admite inserciones de la aplicación). */
export async function insertarAuditoria034(a: {
  academiaId: string;
  accion: string;
  entidad: string;
  entidadId: string;
  actorId: string;
  fechaHora: Date;
  motivo: string | null;
  datosAntes?: Objeto | null;
  datosDespues?: Objeto | null;
}): Promise<void> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_antes, datos_despues, motivo, ip)
     VALUES ($1::uuid, $2::uuid, $3::timestamptz, 'USUARIO', $4::uuid, $5, $6, $7, $8::jsonb, $9::jsonb, $10, NULL)`,
    [
      randomUUID(),
      a.academiaId,
      a.fechaHora.toISOString(),
      a.actorId,
      a.accion,
      a.entidad,
      a.entidadId,
      a.datosAntes === undefined || a.datosAntes === null ? null : JSON.stringify(a.datosAntes),
      a.datosDespues === undefined || a.datosDespues === null ? null : JSON.stringify(a.datosDespues),
      a.motivo,
    ],
    { academiaId: a.academiaId },
  );
}

async function matriculaEnVerificacion(academiaId: string, alumnoId: string, matriculaId: string): Promise<void> {
  const fila = filaPagoValida(academiaId, { alumnoId, matriculaId }, { metodo: 'YAPE', monto: '120.00' });
  await insertarPago('propietario', academiaId, fila);
}

/** Ordena las clases como la grilla: día, hora de inicio, nivel e id. */
/** Las filas de R11: cada hora abierta los seis días, más las cerradas con gente, por día y hora. */
function horasDeR11(
  cupos: Readonly<Record<string, number | null>>,
  gente: readonly { dia: number; hora: string; pagados?: number; reservados?: number; extras?: number }[],
): OcupacionModelo[] {
  const filas = new Map<string, OcupacionModelo>();
  const fila = (dia: number, hora: string): OcupacionModelo => {
    const clave = `${dia}@${hora}`;
    const horaFin = `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;
    const actual = filas.get(clave) ?? {
      clave,
      diaSemana: dia,
      horaInicio: hora,
      horaFin,
      cupo: cupos[hora] ?? null,
      pagados: 0,
      reservados: 0,
      extras: 0,
    };
    filas.set(clave, actual);
    return actual;
  };
  for (const [hora, cupo] of Object.entries(cupos)) {
    if (cupo !== null) for (let dia = 1; dia <= 6; dia++) fila(dia, hora);
  }
  for (const g of gente) {
    const f = fila(g.dia, g.hora);
    f.pagados += g.pagados ?? 0;
    f.reservados += g.reservados ?? 0;
    f.extras += g.extras ?? 0;
  }
  return [...filas.values()].sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio));
}

/**
 * Siembra A y B de modo que cada cifra de R10, R11, R13 y R15 de B sea distinta de cero y de la de A (criterio 5), encima de lo de la 034a (`sembrar034`: «ahora» es el 11/11/2026 a las 10:00 de Lima).
 *
 * R10 · A: seis clases (una realizada, una pagada, una autorizada con su Yape en verificación, una autorizada sin pago, una creada y una cancelada) de dos entrenadores; B: diez (dos realizadas, dos pagadas, tres autorizadas, una
 * creada y dos canceladas) de otros dos.
 * R11 · A: nueve clases de la grilla de noviembre (c1 con 4 pagados, 2 reservados y sin extras; c2 con 5 pagados y 2 extras de un mismo día; c3 con 3; el viernes con 4; una clase de los jueves con 22 pagados, por encima del aforo; las demás
 * vacías), con una matrícula de diciembre en c1 que no cuenta; B: tres clases (b1 con 3 pagados y 1 extra, b2 con 5 pagados y 1 reservado, el viernes con 3).
 * R13 · A: 4 habilitaciones (vigente, anulada, vigente con una recuperación cancelada y vencida), 4 recuperaciones agendadas, 1 asistencia en otro horario y 2 ajustes de monto de la misma matrícula; B: 2, 1, 2 y 3.
 * R15 · A: 5 cierres (2 anulados; 7 clases afectadas, 2 con recuperación); B: 4 cierres (1 anulado; 3 clases afectadas, 1 con recuperación).
 */
export async function sembrar034b(e: EscenarioPagos): Promise<Sembrado034b> {
  const esc = { e };
  const base = await sembrar034(e);
  const { A: baseA, B: baseB } = base;
  await crearCajaDePrueba(e.B.id, e.secretariaB.id, { monto_inicial: '100.00' });

  const E1 = persona(e.entrenadorA);
  const E2: PersonaModelo = { nombres: 'Teodoro', apellidos: 'Ugarte Salas' };
  const TERESA: PersonaModelo = { nombres: 'Teresa', apellidos: 'Uribe Paredes' };
  await renombrarUsuario(e.A.id, e.intermedioLunes.entrenador_id, TERESA.nombres, TERESA.apellidos);
  const BERNARDO: PersonaModelo = { nombres: 'Bernardo', apellidos: 'Zavaleta Ponce' };
  const sonia = await crearEntrenadorDePrueba(e.B.id, { nombres: 'Sonia', apellidos: 'Quevedo Landa' });
  const SONIA = persona(sonia);
  const adminA = persona(e.adminA);
  const secretariaA = persona(e.secretariaA);
  const adminB = persona(e.adminB);
  const secretariaB = persona(e.secretariaB);

  // ------------------------------------------------------------------------------------------------ R10
  const personaDe = async (academia: 'A' | 'B', nombres: string, apellidos: string) =>
    sembrarPersona(academia === 'A' ? e.A.id : e.B.id, { nombres, apellidos });
  const particularesA: ParticularModelo[] = [
    {
      clave: 'p1',
      fecha: '2026-11-05',
      horaInicio: '10:00',
      horaFin: '11:00',
      duracionMinutos: 60,
      alumno: persona(baseA.alumnos['AL1'] as AlumnoModelo),
      entrenador: E1,
      estado: 'REALIZADA',
      precio: dinero('50'),
      pago: { metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: dinero('50') },
    },
  ];
  const secretosA: string[] = [MOTIVO_DE_CANCELACION_A];
  const secretosB: string[] = [MOTIVO_DE_CANCELACION_B];
  const sembrarParticular = async (
    academia: 'A' | 'B',
    lista: ParticularModelo[],
    entrenadorId: string,
    d: {
      clave: string;
      nombres: string;
      apellidos: string;
      fecha: string;
      horaInicio: string;
      precio: string;
      estado: EstadoDeParticular;
      metodo?: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
      pendiente?: boolean;
      entrenador: PersonaModelo;
    },
  ): Promise<void> => {
    const alumno = await personaDe(academia, d.nombres, d.apellidos);
    const academiaId = academia === 'A' ? e.A.id : e.B.id;
    const clase = await sembrarClase(esc, {
      academia,
      alumnoId: alumno.id,
      entrenadorId,
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      precio: d.precio,
      estado: d.estado,
      ...(d.metodo ? { metodo: d.metodo } : {}),
      ...(d.estado === 'CANCELADA'
        ? { motivoCancelacion: academia === 'A' ? MOTIVO_DE_CANCELACION_A : MOTIVO_DE_CANCELACION_B }
        : {}),
    });
    let pago: ParticularModelo['pago'] = null;
    if (d.estado === 'PAGADA' || d.estado === 'REALIZADA') {
      pago = { metodo: d.metodo ?? 'EFECTIVO', estado: 'CONFIRMADO', monto: dinero(d.precio) };
    } else if (d.pendiente) {
      const sembrado = await sembrarPagoDeClase(esc, clase, { metodo: 'YAPE' });
      pago = { metodo: 'YAPE', estado: 'PENDIENTE_VERIFICACION', monto: dinero(d.precio) };
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT comprobante_clave FROM pagos WHERE academia_id = $1::uuid AND id = $2::uuid',
        [academiaId, sembrado.id],
        { academiaId },
      );
      const textos = [
        sembrado.numeroOperacion,
        (rows[0] as { comprobante_clave: string | null } | undefined)?.comprobante_clave,
      ];
      (academia === 'A' ? secretosA : secretosB).push(...textos.filter((t): t is string => typeof t === 'string'));
    }
    secretos(academia).push(alumno.dni);
    lista.push({
      clave: d.clave,
      fecha: d.fecha,
      horaInicio: d.horaInicio,
      horaFin: sumarHora(d.horaInicio, 60),
      duracionMinutos: 60,
      alumno: { nombres: d.nombres, apellidos: d.apellidos },
      entrenador: d.entrenador,
      estado: d.estado,
      precio: dinero(d.precio),
      pago,
    });
  };
  const secretos = (academia: 'A' | 'B'): string[] => (academia === 'A' ? secretosA : secretosB);
  const idE1 = e.entrenadorA.id;
  const idE2 = base.entrenador2.id;
  await sembrarParticular('A', particularesA, idE2, {
    clave: 'p2',
    nombres: 'Paola',
    apellidos: 'Quispe Rojas',
    fecha: '2026-11-14',
    horaInicio: '11:00',
    precio: '80',
    estado: 'PAGADA',
    metodo: 'YAPE',
    entrenador: E2,
  });
  await sembrarParticular('A', particularesA, idE1, {
    clave: 'p3',
    nombres: 'Ricardo',
    apellidos: 'Salas Medina',
    fecha: '2026-11-18',
    horaInicio: '10:00',
    precio: '60',
    estado: 'AUTORIZADA',
    pendiente: true,
    entrenador: E1,
  });
  await sembrarParticular('A', particularesA, idE2, {
    clave: 'p4',
    nombres: 'Sofia',
    apellidos: 'Tello Barrios',
    fecha: '2026-11-25',
    horaInicio: '09:00',
    precio: '45',
    estado: 'AUTORIZADA',
    entrenador: E2,
  });
  await sembrarParticular('A', particularesA, idE1, {
    clave: 'p5',
    nombres: 'Tomas',
    apellidos: 'Uribe Lazo',
    fecha: '2026-11-20',
    horaInicio: '16:00',
    precio: '40',
    estado: 'CREADA',
    entrenador: E1,
  });
  await sembrarParticular('A', particularesA, idE2, {
    clave: 'p6',
    nombres: 'Ursula',
    apellidos: 'Vera Campos',
    fecha: '2026-11-12',
    horaInicio: '15:00',
    precio: '70',
    estado: 'CANCELADA',
    entrenador: E2,
  });
  const particularesB: ParticularModelo[] = [];
  const idBernardo = e.lunesB.entrenador_id;
  const idSonia = sonia.id;
  const deB = (
    clave: string,
    nombres: string,
    apellidos: string,
    fecha: string,
    horaInicio: string,
    precio: string,
    estado: EstadoDeParticular,
    quien: 'BERNARDO' | 'SONIA',
    extra: { metodo?: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA'; pendiente?: boolean } = {},
  ) =>
    sembrarParticular('B', particularesB, quien === 'BERNARDO' ? idBernardo : idSonia, {
      clave,
      nombres,
      apellidos,
      fecha,
      horaInicio,
      precio,
      estado,
      entrenador: quien === 'BERNARDO' ? BERNARDO : SONIA,
      ...extra,
    });
  await deB('q1', 'Wendy', 'Ximenez Pino', '2026-11-03', '10:00', '90', 'REALIZADA', 'BERNARDO');
  await deB('q2', 'Yolanda', 'Zevallos Rey', '2026-11-06', '12:00', '55', 'REALIZADA', 'SONIA', {
    metodo: 'TRANSFERENCIA',
  });
  await deB('q3', 'Abel', 'Benavides Cruz', '2026-11-13', '10:00', '65', 'PAGADA', 'SONIA');
  await deB('q4', 'Bruno', 'Cabrera Luna', '2026-11-16', '10:00', '75', 'PAGADA', 'BERNARDO', { metodo: 'YAPE' });
  await deB('q5', 'Carmen', 'Duenas Ruiz', '2026-11-19', '10:00', '35', 'AUTORIZADA', 'BERNARDO', { pendiente: true });
  await deB('q6', 'Dario', 'Espinal Vega', '2026-11-24', '10:00', '45', 'AUTORIZADA', 'SONIA');
  await deB('q7', 'Elsa', 'Fuentes Mora', '2026-11-26', '10:00', '50', 'AUTORIZADA', 'BERNARDO');
  await deB('q8', 'Fidel', 'Gamboa Neyra', '2026-12-02', '10:00', '30', 'CREADA', 'SONIA');
  await deB('q9', 'Gisela', 'Huerta Pozo', '2026-11-21', '10:00', '40', 'CANCELADA', 'BERNARDO');
  await deB('q10', 'Hector', 'Ibanez Soto', '2026-11-17', '10:00', '40', 'CANCELADA', 'SONIA');
  const ordenDeParticulares = (x: ParticularModelo, y: ParticularModelo): number =>
    x.fecha.localeCompare(y.fecha) || x.horaInicio.localeCompare(y.horaInicio);
  particularesA.sort(ordenDeParticulares);
  particularesB.sort(ordenDeParticulares);

  // ------------------------------------------------------------------------------------------------ R11
  // A: una clase de los jueves con 22 pagados (por encima del aforo), 2 reservas en c1, una matrícula de diciembre en c1 y 2 recuperaciones agendadas el mismo día en c2.
  const c5 = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
    nivel: 'BASICO',
    dia_semana: 4,
    hora_inicio: '18:00',
  });
  await llenarClase(e.A.id, c5.id, e.plan.id, 22, { ahora: AHORA_034 });
  const enVerificacionA = await sembrarAlumno(esc, {
    estado: 'CLIENTE',
    nombres: 'Irene',
    apellidos: 'Jara Ponce',
    claseIds: [e.lunes.id],
    matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
  });
  await matriculaEnVerificacion(e.A.id, enVerificacionA.alumnoId, enVerificacionA.matriculaIds[0] as string);
  await sembrarSolicitud(e.A.id, {
    planId: e.plan.id,
    claseIds: [e.lunes.id],
    estado: 'PENDIENTE_PAGO',
    ahora: AHORA_034,
    mes: NOVIEMBRE,
    nombres: 'Julio',
    apellidos: 'Kong Lazo',
  });
  await sembrarAlumno(esc, {
    estado: 'ALUMNO_ACTIVO',
    nombres: 'Karina',
    apellidos: 'Lujan Ortiz',
    claseIds: [e.lunes.id],
    matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
  });
  // B: una reserva en verificación en b2 y una matrícula de diciembre en b1.
  const enVerificacionB = await sembrarAlumno(esc, {
    academia: 'B',
    estado: 'CLIENTE',
    nombres: 'Lorena',
    apellidos: 'Mejia Tapia',
    claseIds: [e.miercolesB.id],
    matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
  });
  await matriculaEnVerificacion(e.B.id, enVerificacionB.alumnoId, enVerificacionB.matriculaIds[0] as string);
  await sembrarAlumno(esc, {
    academia: 'B',
    estado: 'ALUMNO_ACTIVO',
    nombres: 'Mauro',
    apellidos: 'Neira Salcedo',
    claseIds: [e.lunesB.id],
    matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
  });

  // ------------------------------------------------------------------------------------------------ R13
  const excepcionesA: ExcepcionModelo[] = [];
  const excepcionesB: ExcepcionModelo[] = [];
  const al = (clave: string): AlumnoModelo => baseA.alumnos[clave] as AlumnoModelo;
  const bl = (clave: string): AlumnoModelo => baseB.alumnos[clave] as AlumnoModelo;

  // A · habilitaciones: la de AL8 ya existe (la 034a: 01/11 10:00, 2 clases con 1 usada).
  const delAl8 = (await leerHabilitaciones(e.A.id)).find((h) => h.alumno_id === al('AL8').id);
  if (!delAl8) throw new Error('Falta la habilitación de AL8 que siembra la 034a.');
  excepcionesA.push({
    clave: 'h-al8',
    fecha: '2026-11-01',
    hora: '10:00',
    tipo: 'RECUPERABLE',
    alumno: persona(al('AL8')),
    registradoPor: adminA,
    motivo: 'Enfermedad certificada por el médico',
    detalle: { cantidad: 2, usadas: 1, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
  });
  await sembrarHabilitacion(esc, {
    alumnoId: al('AL1').id,
    matriculaOrigenId: al('AL1').matriculas['2026-10'] as string,
    cantidad: 1,
    fechaLimite: '2026-12-31',
    motivo: 'Viaje familiar avisado con tiempo A1',
    autorizadoEn: enLima('2026-11-05', '09:15'),
    estado: 'ANULADA',
    anuladoEn: enLima('2026-11-05', '16:00'),
    motivoAnulacion: 'MOTIVO-ANULACION-HABILITACION-A1',
  });
  excepcionesA.push({
    clave: 'h-al1',
    fecha: '2026-11-05',
    hora: '09:15',
    tipo: 'RECUPERABLE',
    alumno: persona(al('AL1')),
    registradoPor: adminA,
    motivo: 'Viaje familiar avisado con tiempo A1',
    detalle: { cantidad: 1, usadas: 0, fechaLimite: '2026-12-31', estado: 'ANULADA' },
  });
  const habilitacionDeAl2 = await sembrarHabilitacion(esc, {
    alumnoId: al('AL2').id,
    matriculaOrigenId: al('AL2').matriculas['2026-10'] as string,
    cantidad: 2,
    fechaLimite: '2026-12-31',
    motivo: 'Lesion con certificado medico A2',
    autorizadoEn: enLima('2026-11-03', '14:30'),
  });
  excepcionesA.push({
    clave: 'h-al2',
    fecha: '2026-11-03',
    hora: '14:30',
    tipo: 'RECUPERABLE',
    alumno: persona(al('AL2')),
    registradoPor: adminA,
    motivo: 'Lesion con certificado medico A2',
    detalle: { cantidad: 2, usadas: 0, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
  });
  const vencidaA = await sembrarAlumnoDeRecuperables(esc, {
    mes: OCTUBRE,
    nombres: 'Ximena',
    apellidos: 'Aguirre Lopez',
  });
  await sembrarHabilitacion(esc, {
    alumnoId: vencidaA.alumnoId,
    matriculaOrigenId: vencidaA.matriculaId,
    cantidad: 2,
    fechaLimite: '2026-11-05',
    motivo: 'Paro de transporte A3',
    autorizadoEn: enLima('2026-11-02', '16:45'),
  });
  excepcionesA.push({
    clave: 'h-vencida',
    fecha: '2026-11-02',
    hora: '16:45',
    tipo: 'RECUPERABLE',
    alumno: { nombres: 'Ximena', apellidos: 'Aguirre Lopez' },
    registradoPor: adminA,
    motivo: 'Paro de transporte A3',
    detalle: { cantidad: 2, usadas: 0, fechaLimite: '2026-11-05', estado: 'VENCIDA' },
  });

  // A · recuperaciones agendadas: la de AL8 (04/11, asistida) ya existe (agendada el 02/11 a las 11:00). Se suman una pendiente de AL8, una pendiente de AL2 y una cancelada de AL2.
  excepcionesA.push({
    clave: 'r-al8-asistida',
    fecha: '2026-11-02',
    hora: '11:00',
    tipo: 'RECUPERACION',
    alumno: persona(al('AL8')),
    registradoPor: secretariaA,
  });
  await sembrarAgendada(esc, {
    habilitacionId: habilitacionDeAl2.id,
    alumnoId: al('AL2').id,
    claseId: baseA.clases['c1']!.id,
    fecha: '2026-11-16',
    agendadaEn: enLima('2026-11-04', '10:00'),
    estado: 'CANCELADA',
    canceladaEn: enLima('2026-11-04', '12:00'),
    motivoCancelacion: 'MOTIVO-CANCELACION-AGENDADA-A1',
  });
  excepcionesA.push({
    clave: 'r-al2-cancelada',
    fecha: '2026-11-04',
    hora: '10:00',
    tipo: 'RECUPERACION',
    alumno: persona(al('AL2')),
    registradoPor: secretariaA,
  });
  await sembrarAgendada(esc, {
    habilitacionId: habilitacionDeAl2.id,
    alumnoId: al('AL2').id,
    claseId: baseA.clases['c2']!.id,
    fecha: '2026-11-18',
    agendadaEn: enLima('2026-11-05', '11:00'),
  });
  excepcionesA.push({
    clave: 'r-al2-pendiente',
    fecha: '2026-11-05',
    hora: '11:00',
    tipo: 'RECUPERACION',
    alumno: persona(al('AL2')),
    registradoPor: secretariaA,
  });
  await sembrarAgendada(esc, {
    habilitacionId: delAl8.id,
    alumnoId: al('AL8').id,
    claseId: baseA.clases['c2']!.id,
    fecha: '2026-11-18',
    agendadaEn: enLima('2026-11-06', '12:00'),
  });
  excepcionesA.push({
    clave: 'r-al8-pendiente',
    fecha: '2026-11-06',
    hora: '12:00',
    tipo: 'RECUPERACION',
    alumno: persona(al('AL8')),
    registradoPor: secretariaA,
  });

  // A y B · las asistencias en otro horario de la 034a, con su auditoría (el motivo del otro horario vive ahí).
  const deOtroHorario = async (
    academia: 'A' | 'B',
    m: typeof baseA,
    lista: ExcepcionModelo[],
    quien: PersonaModelo,
    actorId: string,
  ) => {
    const academiaId = academia === 'A' ? e.A.id : e.B.id;
    const filas = (await leerAsistencias(academiaId)).filter((f) => f.tipo === 'FUERA_HORARIO');
    for (const fila of filas) {
      const evento = m.eventos.find(
        (v) => v.tipo === 'FUERA_HORARIO' && v.fecha === fila.fecha && m.alumnos[v.alumno]?.id === fila.alumno_id,
      );
      if (!evento) throw new Error(`Una asistencia en otro horario sembrada no está en el modelo (${fila.fecha}).`);
      const motivo = `Cambio de horario autorizado ${academia}-${evento.alumno}`;
      await insertarAuditoria034({
        academiaId,
        accion: 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA',
        entidad: 'asistencia',
        entidadId: fila.id,
        actorId,
        fechaHora: enLima(fila.fecha, evento.hora),
        motivo,
        datosDespues: {
          alumnoId: fila.alumno_id,
          claseId: fila.clase_id,
          fecha: fila.fecha,
          horaLlegada: evento.hora,
          estadoLlegada: fila.estado_llegada,
          metodo: fila.metodo,
          nivelDistinto: false,
          motivo,
          faltasCubiertas: 0,
        },
      });
      lista.push({
        clave: `fh-${evento.alumno}`,
        fecha: fila.fecha,
        hora: evento.hora,
        tipo: 'FUERA_HORARIO',
        alumno: persona(m.alumnos[evento.alumno] as AlumnoModelo),
        registradoPor: quien,
        motivo,
      });
    }
  };
  await deOtroHorario('A', baseA, excepcionesA, secretariaA, e.secretariaA.id);
  await deOtroHorario('B', baseB, excepcionesB, secretariaB, e.secretariaB.id);

  // A y B · ajustes de monto (la auditoría guarda cada vez que se hizo; la matrícula guarda el último).
  const ajustar = async (a: {
    academiaId: string;
    matriculaId: string;
    alumno: AlumnoModelo;
    actor: { id: string };
    quien: PersonaModelo;
    cuando: [string, string];
    antes: string | null;
    despues: string;
    motivo: string;
    lista: ExcepcionModelo[];
    clave: string;
  }): Promise<void> => {
    await insertarAuditoria034({
      academiaId: a.academiaId,
      accion: 'MATRICULA_MONTO_AJUSTADO',
      entidad: 'cobro',
      entidadId: await cobroDeMatricula(a.academiaId, a.matriculaId),
      actorId: a.actor.id,
      fechaHora: enLima(a.cuando[0], a.cuando[1]),
      motivo: a.motivo,
      datosAntes: { montoAjustado: a.antes, total: a.antes ?? '120.00' },
      datosDespues: { montoAjustado: a.despues, total: a.despues },
    });
    await ejecutarComo(
      'propietario',
      `UPDATE cobros SET monto_ajustado = $3::numeric, motivo_ajuste = $4, ajustado_por = $5::uuid, ajustado_en = now()
        WHERE academia_id = $1::uuid AND id = ${sqlCobroDeMatricula('$1', '$2')}`,
      [a.academiaId, a.matriculaId, a.despues, a.motivo, a.actor.id],
      { academiaId: a.academiaId },
    );
    a.lista.push({
      clave: a.clave,
      fecha: a.cuando[0],
      hora: a.cuando[1],
      tipo: 'AJUSTE_MONTO',
      alumno: persona(a.alumno),
      registradoPor: a.quien,
      motivo: a.motivo,
      detalle: { montoCalculado: '120.00', montoAnterior: a.antes, montoAjustado: a.despues },
    });
  };
  const nov = (m: AlumnoModelo): string => m.matriculas['2026-11'] as string;
  await ajustar({
    academiaId: e.A.id,
    matriculaId: nov(al('AL3')),
    alumno: al('AL3'),
    actor: e.adminA,
    quien: adminA,
    cuando: ['2026-11-03', '10:00'],
    antes: null,
    despues: '100.00',
    motivo: 'Descuento por hermanos autorizado A1',
    lista: excepcionesA,
    clave: 'aj-1',
  });
  await ajustar({
    academiaId: e.A.id,
    matriculaId: nov(al('AL3')),
    alumno: al('AL3'),
    actor: e.secretariaA,
    quien: secretariaA,
    cuando: ['2026-11-05', '09:00'],
    antes: '100.00',
    despues: '90.00',
    motivo: 'Segundo ajuste por convenio A2',
    lista: excepcionesA,
    clave: 'aj-2',
  });

  // B · habilitaciones, una recuperación agendada y tres ajustes.
  const alumnoB1 = await sembrarAlumnoDeRecuperables(esc, {
    academia: 'B',
    mes: OCTUBRE,
    nombres: 'Yesenia',
    apellidos: 'Bautista Meza',
  });
  const habilitacionB1 = await sembrarHabilitacion(esc, {
    academia: 'B',
    alumnoId: alumnoB1.alumnoId,
    matriculaOrigenId: alumnoB1.matriculaId,
    cantidad: 2,
    fechaLimite: '2026-12-31',
    motivo: 'Operacion programada B1',
    autorizadoEn: enLima('2026-11-03', '10:00'),
  });
  excepcionesB.push({
    clave: 'h-b1',
    fecha: '2026-11-03',
    hora: '10:00',
    tipo: 'RECUPERABLE',
    alumno: { nombres: 'Yesenia', apellidos: 'Bautista Meza' },
    registradoPor: adminB,
    motivo: 'Operacion programada B1',
    detalle: { cantidad: 2, usadas: 0, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
  });
  const alumnoB2 = await sembrarAlumnoDeRecuperables(esc, {
    academia: 'B',
    mes: OCTUBRE,
    nombres: 'Zoila',
    apellidos: 'Carrasco Pena',
  });
  await sembrarHabilitacion(esc, {
    academia: 'B',
    alumnoId: alumnoB2.alumnoId,
    matriculaOrigenId: alumnoB2.matriculaId,
    cantidad: 3,
    fechaLimite: '2026-12-15',
    motivo: 'Cierre del colegio B2',
    autorizadoEn: enLima('2026-11-04', '08:20'),
    estado: 'ANULADA',
    anuladoEn: enLima('2026-11-04', '09:00'),
  });
  excepcionesB.push({
    clave: 'h-b2',
    fecha: '2026-11-04',
    hora: '08:20',
    tipo: 'RECUPERABLE',
    alumno: { nombres: 'Zoila', apellidos: 'Carrasco Pena' },
    registradoPor: adminB,
    motivo: 'Cierre del colegio B2',
    detalle: { cantidad: 3, usadas: 0, fechaLimite: '2026-12-15', estado: 'ANULADA' },
  });
  await sembrarAgendada(esc, {
    academia: 'B',
    habilitacionId: habilitacionB1.id,
    alumnoId: alumnoB1.alumnoId,
    claseId: baseB.clases['b1']!.id,
    fecha: '2026-11-16',
    agendadaEn: enLima('2026-11-07', '10:00'),
  });
  excepcionesB.push({
    clave: 'r-b1',
    fecha: '2026-11-07',
    hora: '10:00',
    tipo: 'RECUPERACION',
    alumno: { nombres: 'Yesenia', apellidos: 'Bautista Meza' },
    registradoPor: secretariaB,
  });
  await ajustar({
    academiaId: e.B.id,
    matriculaId: nov(bl('BL1')),
    alumno: bl('BL1'),
    actor: e.adminB,
    quien: adminB,
    cuando: ['2026-11-02', '08:30'],
    antes: null,
    despues: '110.00',
    motivo: 'Ajuste por promocion B1',
    lista: excepcionesB,
    clave: 'aj-b1',
  });
  await ajustar({
    academiaId: e.B.id,
    matriculaId: nov(bl('BL2')),
    alumno: bl('BL2'),
    actor: e.secretariaB,
    quien: secretariaB,
    cuando: ['2026-11-04', '17:45'],
    antes: null,
    despues: '80.00',
    motivo: 'Ajuste por beca B2',
    lista: excepcionesB,
    clave: 'aj-b2',
  });
  await ajustar({
    academiaId: e.B.id,
    matriculaId: nov(bl('BL4')),
    alumno: bl('BL4'),
    actor: e.adminB,
    quien: adminB,
    cuando: ['2026-11-09', '20:10'],
    antes: null,
    despues: '60.00',
    motivo: 'Ajuste por convenio B3',
    lista: excepcionesB,
    clave: 'aj-b3',
  });
  const ordenDeExcepciones = (x: ExcepcionModelo, y: ExcepcionModelo): number =>
    x.fecha.localeCompare(y.fecha) || x.hora.localeCompare(y.hora);
  excepcionesA.sort(ordenDeExcepciones);
  excepcionesB.sort(ordenDeExcepciones);

  // ------------------------------------------------------------------------------------------------ R15
  const cierresA: CierreModelo[] = [
    {
      clave: 'ca1',
      fecha: '2026-11-03',
      todoElDia: false,
      horaInicio: '18:00',
      horaFin: '19:00',
      motivo: 'FERIADO',
      detalle: null,
      estado: 'VIGENTE',
      afectadas: 1,
      conRecuperacion: 1,
    },
  ];
  const cierresB: CierreModelo[] = [
    {
      clave: 'cb1',
      fecha: '2026-11-04',
      todoElDia: false,
      horaInicio: '18:00',
      horaFin: '19:00',
      motivo: 'FERIADO',
      detalle: null,
      estado: 'VIGENTE',
      afectadas: 1,
      conRecuperacion: 1,
    },
  ];
  const cierre2A = await sembrarCierre(esc, {
    fecha: '2026-11-16',
    todoElDia: true,
    motivo: 'FERIADO',
    detalle: 'Feriado local de prueba A',
    registradoEn: enLima('2026-11-06', '10:00'),
  });
  await sembrarRecuperacion(esc, {
    cierreId: cierre2A.id,
    claseId: baseA.clases['c1']!.id,
    fecha: '2026-11-21',
    horaInicio: '10:00',
    asignadaEn: enLima('2026-11-07', '10:00'),
  });
  cierresA.push({
    clave: 'ca2',
    fecha: '2026-11-16',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: 'Feriado local de prueba A',
    estado: 'VIGENTE',
    afectadas: 5,
    conRecuperacion: 1,
  });
  await sembrarCierre(esc, {
    fecha: '2026-11-19',
    horaInicio: '12:00',
    horaFin: '13:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Reparacion de la bomba A',
    estado: 'ANULADO',
    registradoEn: enLima('2026-11-08', '10:00'),
  });
  cierresA.push({
    clave: 'ca3',
    fecha: '2026-11-19',
    todoElDia: false,
    horaInicio: '12:00',
    horaFin: '13:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Reparacion de la bomba A',
    estado: 'ANULADO',
    afectadas: 0,
    conRecuperacion: 0,
  });
  await sembrarCierre(esc, {
    fecha: '2026-11-26',
    todoElDia: true,
    motivo: 'OTRO',
    detalle: 'Evento anulado A',
    estado: 'ANULADO',
    registradoEn: enLima('2026-11-08', '11:00'),
  });
  cierresA.push({
    clave: 'ca4',
    fecha: '2026-11-26',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'OTRO',
    detalle: 'Evento anulado A',
    estado: 'ANULADO',
    afectadas: 0,
    conRecuperacion: 0,
  });
  await sembrarCierre(esc, {
    fecha: '2026-11-27',
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Limpieza del vaso A',
    registradoEn: enLima('2026-11-09', '10:00'),
  });
  cierresA.push({
    clave: 'ca5',
    fecha: '2026-11-27',
    todoElDia: false,
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Limpieza del vaso A',
    estado: 'VIGENTE',
    afectadas: 1,
    conRecuperacion: 0,
  });
  await sembrarCierre(esc, {
    academia: 'B',
    fecha: '2026-11-23',
    todoElDia: true,
    motivo: 'FERIADO',
    detalle: 'Feriado local de prueba B',
    registradoEn: enLima('2026-11-06', '10:00'),
  });
  cierresB.push({
    clave: 'cb2',
    fecha: '2026-11-23',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: 'Feriado local de prueba B',
    estado: 'VIGENTE',
    afectadas: 1,
    conRecuperacion: 0,
  });
  await sembrarCierre(esc, {
    academia: 'B',
    fecha: '2026-11-25',
    todoElDia: true,
    motivo: 'OTRO',
    detalle: 'Evento anulado B',
    estado: 'ANULADO',
    registradoEn: enLima('2026-11-08', '10:00'),
  });
  cierresB.push({
    clave: 'cb3',
    fecha: '2026-11-25',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'OTRO',
    detalle: 'Evento anulado B',
    estado: 'ANULADO',
    afectadas: 0,
    conRecuperacion: 0,
  });
  await sembrarCierre(esc, {
    academia: 'B',
    fecha: '2026-11-27',
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Limpieza del vaso B',
    registradoEn: enLima('2026-11-09', '10:00'),
  });
  cierresB.push({
    clave: 'cb4',
    fecha: '2026-11-27',
    todoElDia: false,
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Limpieza del vaso B',
    estado: 'VIGENTE',
    afectadas: 1,
    conRecuperacion: 0,
  });
  const ordenDeCierres = (x: CierreModelo, y: CierreModelo): number =>
    x.fecha.localeCompare(y.fecha) || (x.horaInicio ?? '').localeCompare(y.horaInicio ?? '');
  cierresA.sort(ordenDeCierres);
  cierresB.sort(ordenDeCierres);

  // ------------------------------------------------------------------------------------------------ Las horas de M (R11)
  // 038b: por día y hora. A (cupo 20 a las 08:00, 17:00 y 18:00; 25 a las 19:00; 10:00 cerrada): c1 (lunes 18:00) con 4 pagados y 2
  // reservados; c3 (lunes 19:00) con 3; c2 (miércoles 18:00) con 5 pagados y 2 extras de un mismo día; los jueves a las 18:00, 22
  // pagados (por encima del cupo); el viernes a las 18:00 con 4; y el sábado a las 10:00, cerrada, los 6 afectados de c1 que
  // recuperan el 21/11 el cierre del 16/11 (P-1: la recuperación de un cierre ocupa cupo).
  // Las 08:00 y las 17:00 las abre el escenario (sus clases del lunes), además de los cupos que escribe la 034a.
  const ocupacionA = horasDeR11({ ...baseA.cupos, '08:00': 20, '17:00': 20 }, [
    { dia: 1, hora: '18:00', pagados: 4, reservados: 2 },
    { dia: 1, hora: '19:00', pagados: 3 },
    { dia: 3, hora: '18:00', pagados: 5, extras: 2 },
    { dia: 4, hora: '18:00', pagados: 22 },
    { dia: 5, hora: '18:00', pagados: 4 },
    { dia: 6, hora: '10:00', extras: 6 },
  ]);
  const ocupacionB = horasDeR11(baseB.cupos, [
    { dia: 1, hora: '18:00', pagados: 3, extras: 1 },
    { dia: 3, hora: '18:00', pagados: 5, reservados: 1 },
    { dia: 5, hora: '18:00', pagados: 3 },
  ]);

  // ------------------------------------------------------------------------------------------------ Huellas y secretos
  const huellasDe = (
    academiaId: string,
    particulares: ParticularModelo[],
    excepciones: ExcepcionModelo[],
    cierres: CierreModelo[],
    m: typeof baseA,
    extras: string[],
  ): string[] => {
    const huellas = new Set<string>([academiaId, ...m.huellas, ...extras]);
    for (const p of particulares) huellas.add(p.alumno.apellidos);
    for (const x of excepciones) {
      huellas.add(x.alumno.apellidos);
      if (x.motivo) huellas.add(x.motivo);
    }
    for (const c of cierres) if (c.detalle) huellas.add(c.detalle);
    return [...huellas];
  };
  const A: Academia034b = {
    academiaId: e.A.id,
    particulares: particularesA,
    excepciones: excepcionesA,
    ocupacion: ocupacionA,
    cierres: cierresA,
    huellas: huellasDe(e.A.id, particularesA, excepcionesA, cierresA, baseA, [
      TERESA.apellidos,
      e.adminA.apellidos,
      e.secretariaA.apellidos,
    ]),
    secretos: [...secretosA, ...baseA.secretos, e.adminA2.dni, e.secretariaA2.dni],
  };
  const B: Academia034b = {
    academiaId: e.B.id,
    particulares: particularesB,
    excepciones: excepcionesB,
    ocupacion: ocupacionB,
    cierres: cierresB,
    huellas: huellasDe(e.B.id, particularesB, excepcionesB, cierresB, baseB, [
      SONIA.apellidos,
      e.adminB.apellidos,
      e.secretariaB.apellidos,
    ]),
    secretos: [...secretosB, ...baseB.secretos, sonia.dni],
  };
  return { base, A, B };
}

/**
 * Llena, como dueño, todo lo que ningún reporte puede mostrar (RNF-05, Ley 29733) de las personas que aparecen en los reportes de la 034b (los alumnos de las excepciones y las personas de las clases particulares): el
 * teléfono, el correo, la dirección y la foto, su apoderado y su ficha médica con el contacto de emergencia. Devuelve los textos únicos para buscarlos en las respuestas y en los archivos (los de A en `a`, los de B en `b`).
 */
export async function sembrarSensibles034b(e: EscenarioPagos, s: Sembrado034b): Promise<{ a: string[]; b: string[] }> {
  const sembrar = async (academiaId: string, alumnoId: string, n: number): Promise<string[]> => {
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
    };
    await ejecutarComo(
      'propietario',
      'UPDATE alumnos SET telefono = $3, correo = $4, direccion = $5, foto_clave = $6 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [academiaId, alumnoId, textos.telefono, textos.correo, textos.direccion, textos.foto],
      { academiaId },
    );
    await insertarFila('propietario', 'apoderados', academiaId, {
      ...(await filaValida('apoderados', { alumnoId })),
      nombres: textos.apoderadoNombres,
      apellidos: textos.apoderadoApellidos,
      dni: textos.apoderadoDni,
      telefono: textos.apoderadoTelefono,
    });
    await insertarFila('propietario', 'fichas_medicas', academiaId, await filaValida('fichas_medicas', { alumnoId }));
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET enfermedades = $3, alergias = $4, medicamentos = $5, seguro = $6,
              contacto_emergencia_nombre = $7, contacto_emergencia_telefono = $8
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [
        academiaId,
        alumnoId,
        textos.enfermedades,
        textos.alergias,
        textos.medicamentos,
        textos.seguro,
        textos.contactoNombre,
        textos.contactoTelefono,
      ],
      { academiaId },
    );
    return Object.values(textos);
  };
  const idsDeA = (await personasDe(e.A.id, s.A)).slice(0, 6);
  const idsDeB = (await personasDe(e.B.id, s.B)).slice(0, 4);
  const a: string[] = [];
  const b: string[] = [];
  let n = 1;
  for (const id of idsDeA) a.push(...(await sembrar(e.A.id, id, n++)));
  for (const id of idsDeB) b.push(...(await sembrar(e.B.id, id, n++)));
  s.A.secretos.push(...a);
  s.B.secretos.push(...b);
  return { a, b };
}

/** Los ids de las personas de la academia que aparecen por su nombre en alguno de sus reportes (alumnos de las excepciones y personas de las clases particulares). */
async function personasDe(academiaId: string, m: Academia034b): Promise<string[]> {
  const apellidos = new Set<string>([
    ...m.particulares.map((p) => p.alumno.apellidos),
    ...m.excepciones.map((x) => x.alumno.apellidos),
  ]);
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT id::text AS id, apellidos FROM alumnos WHERE academia_id = $1::uuid AND apellidos = ANY($2::text[]) ORDER BY apellidos',
    [academiaId, [...apellidos]],
    { academiaId },
  );
  return (rows as { id: string }[]).map((fila) => fila.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo esperado de cada reporte (calculado aparte de lo sembrado, con enteros y sin coma flotante)
// ---------------------------------------------------------------------------------------------------------------------

const esCobrada = (p: ParticularModelo): boolean => p.estado === 'PAGADA' || p.estado === 'REALIZADA';

export interface CifrasDeR10 {
  generadas: number;
  /** Las dos lecturas aceptadas de `autorizadas` (ver las suposiciones). */
  autorizadasPosibles: [number, number];
  cobradas: number;
  realizadas: number;
  canceladas: number;
  montoCobrado: string;
}

export function cifrasDeR10(lista: readonly ParticularModelo[]): CifrasDeR10 {
  const enEstado = (estado: EstadoDeParticular) => lista.filter((p) => p.estado === estado).length;
  return {
    generadas: lista.length,
    autorizadasPosibles: [enEstado('AUTORIZADA'), enEstado('AUTORIZADA') + enEstado('PAGADA') + enEstado('REALIZADA')],
    cobradas: lista.filter(esCobrada).length,
    realizadas: enEstado('REALIZADA'),
    canceladas: enEstado('CANCELADA'),
    montoCobrado: sumarMontos034(lista.filter(esCobrada).map((p) => p.pago?.monto ?? '0.00')),
  };
}

export function filaDeR10Json(p: ParticularModelo) {
  return {
    fecha: p.fecha,
    horaInicio: p.horaInicio,
    horaFin: p.horaFin,
    duracionMinutos: p.duracionMinutos,
    alumno: p.alumno,
    entrenador: p.entrenador,
    estado: p.estado,
    precio: p.precio,
    pago: p.pago,
  };
}

/** R10 contra el modelo: forma exacta, cada clase, cada entrenador (por apellidos) y los totales. */
export function comprobarR10(
  cuerpo: Objeto,
  m: Academia034b,
  f: { desde: string; hasta: string },
  contexto = 'R10',
  lista: readonly ParticularModelo[] = m.particulares,
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R10);
  expect(cuerpo['reporte'], contexto).toBe('CLASES_PARTICULARES');
  expect(cuerpo['desde'], contexto).toBe(f.desde);
  expect(cuerpo['hasta'], contexto).toBe(f.hasta);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  expect(typeof cuerpo['generadoEn'], contexto).toBe('string');
  const clases = cuerpo['clases'] as Objeto[];
  for (const fila of clases) {
    expect(clavesDe(fila), `${contexto}: claves de una clase`).toEqual(CLAVES_DE_FILA_R10);
    expect(clavesDe(fila['alumno']), `${contexto}: claves del alumno`).toEqual(['apellidos', 'nombres']);
    expect(clavesDe(fila['entrenador']), `${contexto}: claves del entrenador`).toEqual(['apellidos', 'nombres']);
    if (fila['pago'] !== null)
      expect(clavesDe(fila['pago']), `${contexto}: claves del pago`).toEqual(CLAVES_DE_PAGO_R10);
  }
  expect(clases, `${contexto}: clases`).toEqual(lista.map(filaDeR10Json));
  const comprobarCifras = (bloque: Objeto, cifras: CifrasDeR10, donde: string) => {
    expect(bloque['generadas'], `${donde}: generadas`).toBe(cifras.generadas);
    expect(cifras.autorizadasPosibles, `${donde}: autorizadas (${String(bloque['autorizadas'])})`).toContain(
      bloque['autorizadas'],
    );
    expect(bloque['cobradas'], `${donde}: cobradas`).toBe(cifras.cobradas);
    expect(bloque['realizadas'], `${donde}: realizadas`).toBe(cifras.realizadas);
    expect(bloque['canceladas'], `${donde}: canceladas`).toBe(cifras.canceladas);
    expect(bloque['montoCobrado'], `${donde}: montoCobrado`).toBe(cifras.montoCobrado);
  };
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R10);
  comprobarCifras(cuerpo['totales'] as Objeto, cifrasDeR10(lista), `${contexto}: totales`);
  const porEntrenador = cuerpo['porEntrenador'] as Objeto[];
  const entrenadores = new Map<string, ParticularModelo[]>();
  for (const p of lista) {
    const clave = `${p.entrenador.apellidos}|${p.entrenador.nombres}`;
    entrenadores.set(clave, [...(entrenadores.get(clave) ?? []), p]);
  }
  const esperados = [...entrenadores.entries()].sort(([x], [y]) => x.localeCompare(y));
  expect(
    porEntrenador.map(
      (fila) =>
        `${String((fila['entrenador'] as Objeto)['apellidos'])}|${String((fila['entrenador'] as Objeto)['nombres'])}`,
    ),
    `${contexto}: los entrenadores, por apellidos`,
  ).toEqual(esperados.map(([clave]) => clave));
  for (const [i, [clave, propias]] of esperados.entries()) {
    const fila = porEntrenador[i] as Objeto;
    expect(clavesDe(fila), `${contexto}: claves de ${clave}`).toEqual(CLAVES_DE_ENTRENADOR_R10);
    comprobarCifras(fila, cifrasDeR10(propias), `${contexto}: ${clave}`);
  }
}

/** R10 de un rango sin nada o con un filtro que no coincide con ninguna clase: sin clases, sin entrenadores y todo en cero. */
export function comprobarR10EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, `${contexto}: debe ser un objeto`).not.toBeNull();
  const c = cuerpo as Objeto;
  expect(c['clases'], `${contexto}: clases`).toEqual([]);
  expect(c['porEntrenador'], `${contexto}: porEntrenador`).toEqual([]);
  const t = c['totales'] as Objeto;
  for (const clave of ['generadas', 'autorizadas', 'cobradas', 'realizadas', 'canceladas'])
    expect(t[clave], `${contexto}: totales.${clave}`).toBe(0);
  expect(t['montoCobrado'], `${contexto}: totales.montoCobrado`).toBe('0.00');
}

export function filaDeR11Json(o: OcupacionModelo) {
  const ocupados = o.pagados + o.reservados + o.extras;
  return {
    diaSemana: o.diaSemana,
    horaInicio: o.horaInicio,
    horaFin: o.horaFin,
    cupo: o.cupo,
    pagados: o.pagados,
    reservados: o.reservados,
    extras: o.extras,
    ocupados,
    libres: o.cupo === null ? 0 : Math.max(0, o.cupo - ocupados),
    porcentajeOcupacion: o.cupo === null ? null : porcentajeTexto(ocupados, o.cupo),
  };
}

/** Los totales: todas las filas; el porcentaje, con las horas abiertas (sus ocupados sobre su cupo). */
export function totalesDeR11(lista: readonly OcupacionModelo[]) {
  const filas = lista.map(filaDeR11Json);
  const abiertas = filas.filter((f) => f.cupo !== null);
  const cupo = abiertas.reduce((suma, f) => suma + (f.cupo as number), 0);
  return {
    horas: filas.length,
    cupo,
    ocupados: filas.reduce((suma, f) => suma + f.ocupados, 0),
    libres: filas.reduce((suma, f) => suma + f.libres, 0),
    porcentajeOcupacion:
      cupo === 0
        ? null
        : porcentajeTexto(
            abiertas.reduce((suma, f) => suma + f.ocupados, 0),
            cupo,
          ),
  };
}

/** R11 contra el modelo: forma exacta, cada día y hora y los totales; `desde` y `hasta` son el mes de hoy. */
export function comprobarR11(cuerpo: Objeto, m: Academia034b, mes: string, contexto = 'R11'): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R11);
  expect(cuerpo['reporte'], contexto).toBe('OCUPACION_AFORO');
  expect(cuerpo['desde'], contexto).toBe(mes);
  expect(cuerpo['hasta'], contexto).toBe(mes);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  const horas = cuerpo['horas'] as Objeto[];
  for (const fila of horas) expect(clavesDe(fila), `${contexto}: claves de una hora`).toEqual(CLAVES_DE_FILA_R11);
  expect(horas, `${contexto}: horas`).toEqual(m.ocupacion.map(filaDeR11Json));
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R11);
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual(totalesDeR11(m.ocupacion));
}

/** R11 de una consulta que no coincide con ninguna hora: sin filas y con los totales en cero. */
export function comprobarR11EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, `${contexto}: debe ser un objeto`).not.toBeNull();
  const c = cuerpo as Objeto;
  expect(c['horas'], `${contexto}: horas`).toEqual([]);
  const t = c['totales'] as Objeto;
  for (const clave of ['horas', 'cupo', 'ocupados', 'libres'])
    expect(t[clave], `${contexto}: totales.${clave}`).toBe(0);
  expect(t['porcentajeOcupacion'], `${contexto}: totales.porcentajeOcupacion`).toBeNull();
}

export function totalesDeR13(lista: readonly ExcepcionModelo[]) {
  const cuenta = (tipo: ExcepcionModelo['tipo']) => lista.filter((x) => x.tipo === tipo).length;
  return {
    RECUPERABLE: cuenta('RECUPERABLE'),
    RECUPERACION: cuenta('RECUPERACION'),
    FUERA_HORARIO: cuenta('FUERA_HORARIO'),
    AJUSTE_MONTO: cuenta('AJUSTE_MONTO'),
  };
}

/** R13 contra el modelo: forma exacta, cada excepción (fecha, hora, tipo, alumno, quién y motivo), el detalle de cada tipo y los totales. */
export function comprobarR13(
  cuerpo: Objeto,
  m: Academia034b,
  f: { desde: string; hasta: string },
  contexto = 'R13',
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R13);
  expect(cuerpo['reporte'], contexto).toBe('EXCEPCIONES');
  expect(cuerpo['desde'], contexto).toBe(f.desde);
  expect(cuerpo['hasta'], contexto).toBe(f.hasta);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  const filas = cuerpo['excepciones'] as Objeto[];
  for (const fila of filas) {
    expect(clavesDe(fila), `${contexto}: claves de una excepción`).toEqual(CLAVES_DE_FILA_R13);
    expect(clavesDe(fila['alumno']), `${contexto}: claves del alumno`).toEqual(['apellidos', 'nombres']);
    expect(clavesDe(fila['registradoPor']), `${contexto}: claves de quien la hizo`).toEqual(['apellidos', 'nombres']);
  }
  expect(
    filas.map((fila) => ({
      fecha: fila['fecha'],
      hora: fila['hora'],
      tipo: fila['tipo'],
      alumno: fila['alumno'],
      registradoPor: fila['registradoPor'],
    })),
    `${contexto}: las excepciones`,
  ).toEqual(
    m.excepciones.map((x) => ({
      fecha: x.fecha,
      hora: x.hora,
      tipo: x.tipo,
      alumno: x.alumno,
      registradoPor: x.registradoPor,
    })),
  );
  for (const [i, x] of m.excepciones.entries()) {
    const fila = filas[i] as Objeto;
    if (x.motivo !== undefined) expect(fila['motivo'], `${contexto}: motivo de ${x.clave}`).toBe(x.motivo);
    if (x.detalle !== undefined) expect(fila['detalle'], `${contexto}: detalle de ${x.clave}`).toMatchObject(x.detalle);
  }
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R13);
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual(totalesDeR13(m.excepciones));
}

export function comprobarR13EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, `${contexto}: debe ser un objeto`).not.toBeNull();
  const c = cuerpo as Objeto;
  expect(c['excepciones'], `${contexto}: excepciones`).toEqual([]);
  expect(c['totales'], `${contexto}: totales`).toEqual({
    RECUPERABLE: 0,
    RECUPERACION: 0,
    FUERA_HORARIO: 0,
    AJUSTE_MONTO: 0,
  });
}

export function totalesDeR15(lista: readonly CierreModelo[]) {
  return {
    cierres: lista.length,
    anulados: lista.filter((c) => c.estado === 'ANULADO').length,
    clasesAfectadas: lista.reduce((suma, c) => suma + c.afectadas, 0),
    conRecuperacion: lista.reduce((suma, c) => suma + c.conRecuperacion, 0),
    sinRecuperacion: lista.reduce((suma, c) => suma + c.afectadas - c.conRecuperacion, 0),
  };
}

/** R15 contra el modelo: forma exacta, cada cierre (fecha, franja, motivo, detalle, estado, anulación y cuántas clases afectadas y recuperadas) y los totales. */
export function comprobarR15(
  cuerpo: Objeto,
  m: Academia034b,
  f: { desde: string; hasta: string },
  contexto = 'R15',
): void {
  expect(clavesDe(cuerpo), `${contexto}: claves`).toEqual(CLAVES_R15);
  expect(cuerpo['reporte'], contexto).toBe('CIERRES_RECUPERACIONES');
  expect(cuerpo['desde'], contexto).toBe(f.desde);
  expect(cuerpo['hasta'], contexto).toBe(f.hasta);
  expect(cuerpo['alcance'], contexto).toBe('TODO');
  const cierres = cuerpo['cierres'] as Objeto[];
  for (const cierre of cierres) {
    expect(clavesDe(cierre), `${contexto}: claves de un cierre`).toEqual(CLAVES_DE_CIERRE_R15);
    for (const clase of cierre['clases'] as Objeto[]) {
      expect(clavesDe(clase), `${contexto}: claves de una clase afectada`).toEqual(CLAVES_DE_CLASE_AFECTADA_R15);
      expect(clavesDe(clase['clase']), `${contexto}: claves de la clase`).toEqual([
        'diaSemana',
        'horaFin',
        'horaInicio',
        'id',
        'nivel',
      ]);
      expect(clavesDe(clase['entrenador']), `${contexto}: claves del entrenador`).toEqual(['apellidos', 'nombres']);
      expect(typeof clase['alumnosAfectados'], `${contexto}: alumnosAfectados es una cantidad`).toBe('number');
      if (clase['recuperacion'] !== null)
        expect(clavesDe(clase['recuperacion']), `${contexto}: claves de la recuperación`).toEqual(
          CLAVES_DE_RECUPERACION_R15,
        );
    }
  }
  expect(
    cierres.map((c) => ({
      fecha: c['fecha'],
      todoElDia: c['todoElDia'],
      motivo: c['motivo'],
      detalle: c['detalle'],
      estado: c['estado'],
      afectadas: (c['clases'] as unknown[]).length,
      conRecuperacion: (c['clases'] as Objeto[]).filter((k) => k['recuperacion'] !== null).length,
      anulado: c['anulacion'] !== null,
    })),
    `${contexto}: los cierres`,
  ).toEqual(
    m.cierres.map((c) => ({
      fecha: c.fecha,
      todoElDia: c.todoElDia,
      motivo: c.motivo,
      detalle: c.detalle,
      estado: c.estado,
      afectadas: c.afectadas,
      conRecuperacion: c.conRecuperacion,
      anulado: c.estado === 'ANULADO',
    })),
  );
  for (const [i, c] of m.cierres.entries()) {
    if (!c.todoElDia)
      expect(
        { horaInicio: (cierres[i] as Objeto)['horaInicio'], horaFin: (cierres[i] as Objeto)['horaFin'] },
        `${contexto}: la franja de ${c.clave}`,
      ).toEqual({ horaInicio: c.horaInicio, horaFin: c.horaFin });
  }
  expect(clavesDe(cuerpo['totales']), `${contexto}: claves de totales`).toEqual(CLAVES_DE_TOTALES_R15);
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual(totalesDeR15(m.cierres));
}

export function comprobarR15EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, `${contexto}: debe ser un objeto`).not.toBeNull();
  const c = cuerpo as Objeto;
  expect(c['cierres'], `${contexto}: cierres`).toEqual([]);
  expect(c['totales'], `${contexto}: totales`).toEqual({
    cierres: 0,
    anulados: 0,
    clasesAfectadas: 0,
    conRecuperacion: 0,
    sinRecuperacion: 0,
  });
}

/** Comprueba la respuesta de un reporte de la 034b contra el modelo de la academia con su periodo. */
export function comprobarReporte034b(
  reporte: ReporteDe034b,
  cuerpo: Objeto,
  m: Academia034b,
  mes: string,
  contexto?: string,
): void {
  if (reporte === R10) comprobarR10(cuerpo, m, { desde: '2026-11-01', hasta: '2026-12-31' }, contexto);
  if (reporte === R11) comprobarR11(cuerpo, m, mes, contexto);
  if (reporte === R13) comprobarR13(cuerpo, m, { desde: '2026-10-01', hasta: '2026-11-11' }, contexto);
  if (reporte === R15) comprobarR15(cuerpo, m, { desde: '2026-11-01', hasta: '2026-11-30' }, contexto);
}

/** Un reporte de la 034b sin nada (un filtro de otra academia, una transacción torcida): todo en cero y sin filas. */
export function comprobarEnCero034b(reporte: ReporteDe034b, cuerpo: Objeto | null, contexto: string): void {
  if (reporte === R10) comprobarR10EnCero(cuerpo, contexto);
  if (reporte === R11) comprobarR11EnCero(cuerpo, contexto);
  if (reporte === R13) comprobarR13EnCero(cuerpo, contexto);
  if (reporte === R15) comprobarR15EnCero(cuerpo, contexto);
}

// ---------------------------------------------------------------------------------------------------------------------
// El Excel contra su JSON
// ---------------------------------------------------------------------------------------------------------------------

export const FORMATO_DE_PORCENTAJE_034B = '0.0"%"';

const numerosDe = (fila: FilaLeida): number[] =>
  fila.celdas.filter((c) => typeof c.valor === 'number').map((c) => c.valor as number);
const porcentajeDeLaFila = (fila: FilaLeida): number | undefined =>
  fila.celdas.find((c) => typeof c.valor === 'number' && c.formato === FORMATO_DE_PORCENTAJE_034B)?.valor as
    number | undefined;
const sinCelda = (texto: string): string => sinTildes(texto);

function filaConTodo(fila: FilaLeida, textos: readonly (string | undefined | null)[], contexto: string): void {
  const texto = sinCelda(textoDeLaFila(fila));
  for (const parte of textos)
    if (parte !== undefined && parte !== null) expect(texto, `${contexto}: «${parte}»`).toContain(sinCelda(parte));
}

function sinCodigosCrudos034b(fila: FilaLeida, contexto: string): void {
  for (const celda of fila.celdas) {
    if (typeof celda.valor === 'string')
      expect(celda.valor, `${contexto}: los tipos y estados van en palabras`).not.toMatch(
        /^(CREADA|AUTORIZADA|PAGADA|REALIZADA|CANCELADA|EFECTIVO|YAPE|TRANSFERENCIA|CONFIRMADO|PENDIENTE_VERIFICACION|RECHAZADO|RECUPERABLE|RECUPERACION|FUERA_HORARIO|AJUSTE_MONTO|VIGENTE|ANULADO|ANULADA|VENCIDA|AGOTADA|FERIADO|MANTENIMIENTO|OTRO|BASICO|INTERMEDIO|AVANZADO)$/,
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

/** Las filas de datos de una hoja de lista con fechas: las que tienen una celda de fecha, sin el encabezado «Generado el…» ni la fila «Total». */
const filasConFecha = (hoja: ExcelJS.Worksheet): FilaLeida[] =>
  filasDe(hoja).filter(
    (f) => fechasDeLaFila(f).length > 0 && !/generado/.test(sinCelda(textoDeLaFila(f))) && !esFilaDeTotal(f),
  );

const numeroDeMonto = (texto: unknown): number => Number(String(texto));

/** El Excel de R10 coincide con su JSON: «Clases» (una fila por clase) y «Por entrenador» (una por entrenador y la fila «Total»). */
export function comprobarExcelDeR10(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_034B[R10]);
  sinFormulas(libro);
  const clases = json['clases'] as Objeto[];
  const hoja = hojaDe(libro, 'Clases');
  const filas = filasConFecha(hoja);
  expect(filas, 'Clases: una fila por clase, sin filas de más ni de menos').toHaveLength(clases.length);
  for (const [i, clase] of clases.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Clases, fila ${i + 1}`;
    const alumno = clase['alumno'] as Objeto;
    const entrenador = clase['entrenador'] as Objeto;
    const pago = clase['pago'] as Objeto | null;
    expect(fechasDeLaFila(fila), `${contexto}: la fecha`).toContain(String(clase['fecha']));
    filaConTodo(
      fila,
      [
        String(clase['horaInicio']),
        String(clase['horaFin']),
        String(alumno['nombres']),
        String(alumno['apellidos']),
        String(entrenador['nombres']),
        String(entrenador['apellidos']),
      ],
      contexto,
    );
    expect(
      contieneNumeros(montosDeLaFila(fila), [
        numeroDeMonto(clase['precio']),
        ...(pago ? [numeroDeMonto(pago['monto'])] : []),
      ]).falta,
      `${contexto}: el precio y el pago, como números con formato de soles`,
    ).toEqual([]);
    expect(
      contieneNumeros(numerosDe(fila), [Number(clase['duracionMinutos'])]).falta,
      `${contexto}: la duración`,
    ).toEqual([]);
    sinCodigosCrudos034b(fila, contexto);
  }
  const porEntrenador = json['porEntrenador'] as Objeto[];
  const hojaDeEntrenadores = hojaDe(libro, 'Por entrenador');
  const filasDeEntrenadores = filasDe(hojaDeEntrenadores).filter((f) => numerosDe(f).length >= 5 && !esFilaDeTotal(f));
  expect(filasDeEntrenadores, 'Por entrenador: una fila por entrenador, sin filas de más ni de menos').toHaveLength(
    porEntrenador.length,
  );
  for (const [i, fila] of porEntrenador.entries()) {
    const leida = filasDeEntrenadores[i] as FilaLeida;
    const contexto = `Por entrenador, fila ${i + 1}`;
    const entrenador = fila['entrenador'] as Objeto;
    filaConTodo(leida, [String(entrenador['nombres']), String(entrenador['apellidos'])], contexto);
    expect(
      contieneNumeros(numerosDe(leida), [
        Number(fila['generadas']),
        Number(fila['cobradas']),
        Number(fila['realizadas']),
        Number(fila['canceladas']),
        Number(fila['autorizadas']),
      ]).falta,
      `${contexto}: las cantidades`,
    ).toEqual([]);
    expect(
      contieneNumeros(montosDeLaFila(leida), [numeroDeMonto(fila['montoCobrado'])]).falta,
      `${contexto}: lo cobrado`,
    ).toEqual([]);
  }
  const total = filaDeTotal(hojaDeEntrenadores);
  expect(total, 'la fila «Total» de Por entrenador').toBeDefined();
  const totales = json['totales'] as Objeto;
  expect(
    contieneNumeros(numerosDe(total as FilaLeida), [
      Number(totales['generadas']),
      Number(totales['autorizadas']),
      Number(totales['cobradas']),
      Number(totales['realizadas']),
      Number(totales['canceladas']),
    ]).falta,
    'el total: las cantidades',
  ).toEqual([]);
  expect(
    contieneNumeros(montosDeLaFila(total as FilaLeida), [numeroDeMonto(totales['montoCobrado'])]).falta,
    'el total: lo cobrado',
  ).toEqual([]);
  expect(esNegrita(hojaDeEntrenadores, total as FilaLeida), 'la fila «Total» va en negrita').toBe(true);
}

/** El Excel de R11 coincide con su JSON: una hoja con una fila por día y hora y la fila «Total», con los porcentajes como número con formato `0.0"%"`. */
export function comprobarExcelDeR11(libro: ExcelJS.Workbook, json: Objeto): void {
  expect(libro.worksheets, 'R11 lleva una sola hoja').toHaveLength(1);
  sinFormulas(libro);
  const horas = json['horas'] as Objeto[];
  const hoja = libro.worksheets[0] as ExcelJS.Worksheet;
  const filas = filasDe(hoja).filter((f) => numerosDe(f).length >= 5 && !esFilaDeTotal(f));
  expect(filas, 'una fila por día y hora, sin filas de más ni de menos').toHaveLength(horas.length);
  for (const [i, fila] of horas.entries()) {
    const leida = filas[i] as FilaLeida;
    const contexto = `R11, fila ${i + 1}`;
    const cifras = ['pagados', 'reservados', 'extras', 'ocupados', 'libres'].map((clave) => Number(fila[clave]));
    if (fila['cupo'] !== null) cifras.push(Number(fila['cupo']));
    expect(contieneNumeros(numerosDe(leida), cifras).falta, `${contexto}: cifras que faltan en la fila`).toEqual([]);
    expect(porcentajeDeLaFila(leida), `${contexto}: el porcentaje, con el formato 0.0"%"`).toBe(
      fila['porcentajeOcupacion'] === null ? undefined : Number(fila['porcentajeOcupacion']),
    );
    filaConTodo(leida, [String(fila['horaInicio'])], contexto);
    sinCodigosCrudos034b(leida, contexto);
  }
  const total = filaDeTotal(hoja);
  expect(total, 'la fila «Total»').toBeDefined();
  const totales = json['totales'] as Objeto;
  expect(
    contieneNumeros(numerosDe(total as FilaLeida), [
      Number(totales['cupo']),
      Number(totales['ocupados']),
      Number(totales['libres']),
    ]).falta,
    'el total',
  ).toEqual([]);
  expect(porcentajeDeLaFila(total as FilaLeida), 'el porcentaje del total').toBe(
    totales['porcentajeOcupacion'] === null ? undefined : Number(totales['porcentajeOcupacion']),
  );
  expect(esNegrita(hoja, total as FilaLeida), 'la fila «Total» va en negrita').toBe(true);
}

/** El Excel de R13 coincide con su JSON: «Excepciones» (una fila por excepción) y «Totales» (las cantidades por tipo). */
export function comprobarExcelDeR13(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_034B[R13]);
  sinFormulas(libro);
  const excepciones = json['excepciones'] as Objeto[];
  const hoja = hojaDe(libro, 'Excepciones');
  const filas = filasConFecha(hoja);
  expect(filas, 'Excepciones: una fila por excepción, sin filas de más ni de menos').toHaveLength(excepciones.length);
  for (const [i, x] of excepciones.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Excepciones, fila ${i + 1}`;
    const alumno = x['alumno'] as Objeto;
    const quien = x['registradoPor'] as Objeto;
    expect(fechasDeLaFila(fila), `${contexto}: la fecha`).toContain(String(x['fecha']));
    filaConTodo(
      fila,
      [
        String(x['hora']),
        String(alumno['nombres']),
        String(alumno['apellidos']),
        String(quien['nombres']),
        String(quien['apellidos']),
        typeof x['motivo'] === 'string' ? x['motivo'] : undefined,
      ],
      contexto,
    );
    if (x['tipo'] === 'AJUSTE_MONTO') {
      const detalle = x['detalle'] as Objeto;
      const montos = [detalle['montoCalculado'], detalle['montoAjustado']].map(numeroDeMonto);
      if (detalle['montoAnterior'] !== null && detalle['montoAnterior'] !== undefined)
        montos.push(numeroDeMonto(detalle['montoAnterior']));
      expect(
        contieneNumeros(
          fila.celdas.filter(esMonto).map((c) => c.valor as number),
          montos,
        ).falta,
        `${contexto}: los montos del ajuste, como números con formato de soles`,
      ).toEqual([]);
    }
    sinCodigosCrudos034b(fila, contexto);
  }
  const totales = json['totales'] as Objeto;
  const numeros = filasDe(hojaDe(libro, 'Totales')).flatMap(numerosDe);
  expect(
    contieneNumeros(numeros, [
      Number(totales['RECUPERABLE']),
      Number(totales['RECUPERACION']),
      Number(totales['FUERA_HORARIO']),
      Number(totales['AJUSTE_MONTO']),
    ]).falta,
    'Totales: las cantidades por tipo',
  ).toEqual([]);
}

/** El Excel de R15 coincide con su JSON: «Cierres» (uno por fila) y «Clases afectadas» (una por clase afectada de cada cierre vigente, en el orden del JSON). */
export function comprobarExcelDeR15(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_034B[R15]);
  sinFormulas(libro);
  const cierres = json['cierres'] as Objeto[];
  const hoja = hojaDe(libro, 'Cierres');
  const filas = filasConFecha(hoja);
  expect(filas, 'Cierres: una fila por cierre, sin filas de más ni de menos').toHaveLength(cierres.length);
  for (const [i, cierre] of cierres.entries()) {
    const fila = filas[i] as FilaLeida;
    const contexto = `Cierres, fila ${i + 1}`;
    expect(fechasDeLaFila(fila), `${contexto}: la fecha`).toContain(String(cierre['fecha']));
    const texto = sinCelda(textoDeLaFila(fila));
    if (cierre['todoElDia'] === true) expect(texto, `${contexto}: todo el día`).toContain('todo el dia');
    else filaConTodo(fila, [String(cierre['horaInicio']), String(cierre['horaFin'])], contexto);
    if (typeof cierre['detalle'] === 'string') filaConTodo(fila, [cierre['detalle']], contexto);
    if (cierre['estado'] === 'ANULADO') expect(texto, `${contexto}: anulado`).toContain('anulad');
    else expect(texto, `${contexto}: vigente`).not.toContain('anulad');
    sinCodigosCrudos034b(fila, contexto);
  }
  const afectadas = cierres.flatMap((cierre) => (cierre['clases'] as Objeto[]).map((clase) => ({ cierre, clase })));
  const hojaDeClases = hojaDe(libro, 'Clases afectadas');
  const filasDeClases = filasConFecha(hojaDeClases);
  expect(filasDeClases, 'Clases afectadas: una fila por clase afectada, sin filas de más ni de menos').toHaveLength(
    afectadas.length,
  );
  for (const [i, { cierre, clase }] of afectadas.entries()) {
    const fila = filasDeClases[i] as FilaLeida;
    const contexto = `Clases afectadas, fila ${i + 1}`;
    const entrenador = clase['entrenador'] as Objeto;
    const recuperacion = clase['recuperacion'] as Objeto | null;
    expect(fechasDeLaFila(fila), `${contexto}: la fecha del cierre`).toContain(String(cierre['fecha']));
    filaConTodo(fila, [String(entrenador['nombres']), String(entrenador['apellidos'])], contexto);
    expect(
      contieneNumeros(numerosDe(fila), [Number(clase['alumnosAfectados'])]).falta,
      `${contexto}: los alumnos afectados (una cantidad, sin nombres)`,
    ).toEqual([]);
    if (recuperacion) {
      expect(fechasDeLaFila(fila), `${contexto}: la fecha de la recuperación`).toContain(String(recuperacion['fecha']));
      filaConTodo(fila, [String(recuperacion['horaInicio']), String(recuperacion['horaFin'])], contexto);
    }
    sinCodigosCrudos034b(fila, contexto);
  }
  const totales = json['totales'] as Objeto;
  const numeros = libro.worksheets.flatMap((h) => filasDe(h).flatMap(numerosDe));
  expect(
    contieneNumeros(numeros, [
      Number(totales['cierres']),
      Number(totales['anulados']),
      Number(totales['clasesAfectadas']),
      Number(totales['conRecuperacion']),
      Number(totales['sinRecuperacion']),
    ]).falta,
    'los totales de cierres, anulados, clases afectadas, con y sin recuperación',
  ).toEqual([]);
}

export function comprobarExcelDe034b(reporte: ReporteDe034b, libro: ExcelJS.Workbook, json: Objeto): void {
  if (reporte === R10) comprobarExcelDeR10(libro, json);
  if (reporte === R11) comprobarExcelDeR11(libro, json);
  if (reporte === R13) comprobarExcelDeR13(libro, json);
  if (reporte === R15) comprobarExcelDeR15(libro, json);
}

/**
 * Lo que alguien de B haría entre dos lecturas de los reportes de A: una clase particular nueva, una habilitación nueva, un cierre nuevo y un alumno nuevo en la clase b1. Nada de eso puede cambiar ninguna respuesta de A, y todo
 * cambia alguna de las de B.
 */
export async function agregarEnB034b(e: EscenarioPagos, s: Sembrado034b): Promise<void> {
  const esc = { e };
  const alumno = await sembrarPersona(e.B.id, { nombres: 'Ivan', apellidos: 'Jaramillo Ugaz' });
  await sembrarClase(esc, {
    academia: 'B',
    alumnoId: alumno.id,
    entrenadorId: e.lunesB.entrenador_id,
    fecha: '2026-11-30',
    horaInicio: '09:00',
    precio: '33',
    estado: 'CREADA',
  });
  const origen = await sembrarAlumnoDeRecuperables(esc, {
    academia: 'B',
    mes: OCTUBRE,
    nombres: 'Olga',
    apellidos: 'Pacheco Rios',
  });
  await sembrarHabilitacion(esc, {
    academia: 'B',
    alumnoId: origen.alumnoId,
    matriculaOrigenId: origen.matriculaId,
    cantidad: 1,
    fechaLimite: '2026-12-20',
    motivo: 'Habilitacion agregada en B',
    autorizadoEn: enLima('2026-11-10', '09:30'),
  });
  await sembrarCierre(esc, {
    academia: 'B',
    fecha: '2026-11-30',
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'MANTENIMIENTO',
    detalle: 'Cierre agregado en B',
    registradoEn: enLima('2026-11-10', '10:00'),
  });
  await sembrarAlumno(esc, {
    academia: 'B',
    estado: 'ALUMNO_ACTIVO',
    nombres: 'Pilar',
    apellidos: 'Quiroga Sedano',
    claseIds: [e.lunesB.id],
    matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
  });
  void s;
}
