// spec: 039-cobro (pruebas protegidas)
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import {
  type CobroSembrado,
  type Mes,
  mesMas,
  type OpcionesDeCobro,
  sembrarCobro,
  textoDeMes,
  totalDeMeses,
} from '../../utilidades/cobros';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import {
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  pedirOferta,
  renovarConComprobante,
  renovarEnEfectivo,
  type SeleccionDeRenovacion,
} from '../../utilidades/escenario-renovacion';
import {
  cuerpoInscripcion,
  llenarClase,
  type Objeto,
  type RespuestaApi,
  rutaPublica,
} from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type ColumnasPlan,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import { irA, prepararEscenario039b, type Escenario039b } from '../cobro-039b/escenario';

/**
 * El escenario de la 039c (criterios 28 a 48) sobre el de la 039b: academias A y B, plan de S/ 100 de una vez por semana (lunes o martes a las 07:00,
 * BASICO) y las clases del lunes y del martes a las 07:00 con cupo 20. «Ahora» de la mayoría de los casos es el 22/12/2026, así que M es diciembre.
 * Solo SQL, HTTP y contratos públicos.
 */

export { irA };

export const HOY = '2026-12-22';
export const M = '2026-12';
export const DIC: Mes = { anio: 2026, mes: 12 };
export const ENE: Mes = { anio: 2027, mes: 1 };
export const FEB: Mes = { anio: 2027, mes: 2 };
export const MAR: Mes = { anio: 2027, mes: 3 };
export const ABR: Mes = { anio: 2027, mes: 4 };

export type Escenario039c = Escenario039b;

export const prepararEscenario039c = (ctx: AppCarnet): Promise<Escenario039c> => prepararEscenario039b(ctx);

export const mesDe = (texto: string): Mes => ({ anio: Number(texto.slice(0, 4)), mes: Number(texto.slice(5, 7)) });

/** Los `cantidad` meses `AAAA-MM` seguidos desde `desde` (criterio «racha»). */
export const racha = (desde: string, cantidad: number): string[] =>
  Array.from({ length: cantidad }, (_, i) => textoDeMes(mesMas(mesDe(desde), i)));

export async function planDe(academiaId: string, sobre: Partial<ColumnasPlan> = {}): Promise<PlanDePrueba> {
  return crearPlanDePrueba(academiaId, {
    veces_por_semana: 1,
    clases_por_mes: 4,
    precio: '100.00',
    dias_permitidos: [1, 2],
    franjas_permitidas: ['07:00', '08:00'],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    ...sobre,
  });
}

/** Una clase con su propio entrenador (nadie dicta dos a la vez), con cupo 20 en su hora. */
export async function claseDe(academiaId: string, dia: number, hora: string, nivel = 'BASICO'): Promise<ClaseDePrueba> {
  const entrenador = await crearEntrenadorDePrueba(academiaId);
  return crearClaseDePrueba(academiaId, entrenador.id, { dia_semana: dia, hora_inicio: hora, nivel }, { cupo: 20 });
}

export const fijarCupo = ponerCupo;

/** Rellena con `cantidad` matrículas `VIGENTE` de personas `CLIENTE` (nunca titulares) la clase en ese mes. */
export const llenar = (
  esc: Escenario039c,
  mes: Mes,
  cantidad: number,
  clase: ClaseDePrueba = esc.lunes07,
): Promise<void> => llenarClase(esc.e.A.id, clase.id, esc.plan100.id, cantidad, { mes });

export interface OpcionesDeTitular {
  /** Los meses pagados (`VIGENTE`), cualquiera; cada racha seguida es un cobro. */
  pagados: readonly string[];
  clases?: readonly ClaseDePrueba[];
  plan?: PlanDePrueba;
  estadoAlumno?: string;
  alumnoId?: string;
  academiaId?: string;
  dni?: string;
}

export interface Titular {
  alumnoId: string;
  dni: string;
  cobros: CobroSembrado[];
  matriculaIds: string[];
}

/** Un alumno (`ALUMNO_ACTIVO` por defecto) con esos meses pagados, cada racha seguida como una renovación. */
export async function alumnoCon(esc: Escenario039c, opciones: OpcionesDeTitular): Promise<Titular> {
  const academiaId = opciones.academiaId ?? esc.e.A.id;
  const rachas: string[][] = [];
  for (const mes of [...opciones.pagados].sort()) {
    const actual = rachas.at(-1);
    if (actual && textoDeMes(mesMas(mesDe(actual.at(-1) as string), 1)) === mes) actual.push(mes);
    else rachas.push([mes]);
  }
  const cobros: CobroSembrado[] = [];
  let alumnoId = opciones.alumnoId;
  let dni = opciones.dni;
  for (const meses of rachas) {
    const sembrado = await sembrarCobro({
      academiaId,
      planId: (opciones.plan ?? esc.plan100).id,
      claseIds: (opciones.clases ?? [esc.lunes07]).map((c) => c.id),
      desde: mesDe(meses[0] as string),
      meses: meses.length,
      conSolicitud: false,
      estado: 'VIGENTE',
      estadoAlumno: opciones.estadoAlumno ?? 'ALUMNO_ACTIVO',
      ...(alumnoId ? { alumnoId } : {}),
      ...(dni ? { dni } : {}),
    });
    alumnoId = sembrado.alumnoId;
    dni = sembrado.dni;
    cobros.push(sembrado);
  }
  return {
    alumnoId: alumnoId as string,
    dni: dni as string,
    cobros,
    matriculaIds: cobros.flatMap((c) => c.matriculaIds),
  };
}

export const sembrar = (
  esc: Escenario039c,
  sobre: Partial<OpcionesDeCobro> & Pick<OpcionesDeCobro, 'desde' | 'meses'>,
) => sembrarCobro({ academiaId: esc.e.A.id, planId: esc.plan100.id, claseIds: [esc.lunes07.id], ...sobre });

/** Las matrículas que ocupan (d, h) en ese mes (la definición de la spec, sin extras). */
export async function ocupacion(
  esc: Escenario039c,
  mes: string,
  ahora: Date,
  dia = 1,
  hora = '07:00',
  academiaId = esc.e.A.id,
): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n
       FROM matricula_horarios h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      WHERE h.academia_id = $1::uuid AND h.dia_semana = $2::int AND h.hora_inicio = $3::time(0) AND m.anio = $4::int AND m.mes = $5::int
        AND (m.estado = 'VIGENTE' OR (m.estado = 'RESERVADA' AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > $6::timestamptz)))`,
    [academiaId, dia, hora, mesDe(mes).anio, mesDe(mes).mes, ahora],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

export const ocupacionDe = async (
  esc: Escenario039c,
  meses: readonly string[],
  ahora: Date,
  dia = 1,
  hora = '07:00',
): Promise<number[]> => {
  const salida: number[] = [];
  for (const mes of meses) salida.push(await ocupacion(esc, mes, ahora, dia, hora));
  return salida;
};

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

export interface Seleccion {
  mes: string;
  meses?: number;
  plan?: PlanDePrueba;
  clases?: readonly ClaseDePrueba[];
}

export interface OpcionesDeEnvio extends Seleccion {
  cookie?: string;
  /** Lo que se declara; por defecto, el precio del plan por los meses, redondeado al sol. */
  monto?: string;
  nombreCorto?: string;
  sobre?: Objeto;
}

export async function cuerpoDeEnvio(ctx: AppCarnet, esc: Escenario039c, opciones: OpcionesDeEnvio): Promise<Objeto> {
  const plan = opciones.plan ?? esc.plan100;
  const cantidad = opciones.meses ?? 1;
  return cuerpoInscripcion(esc.e, {
    plan,
    clases: opciones.clases ?? [esc.lunes07],
    ahora: ctx.reloj.ahora(),
    sobre: {
      inscripcion: {
        mes: opciones.mes,
        meses: cantidad,
        montoMostrado: opciones.monto ?? totalDeMeses(plan.precio, cantidad),
      },
      ...opciones.sobre,
    },
  });
}

export const enviar = (ctx: AppCarnet, cuerpo: unknown, cookie?: string, nombreCorto = 'academia-a') =>
  ctx.http.post(rutaPublica(nombreCorto, '/inscripcion'), cuerpo, cookie === undefined ? {} : { cookie });

export async function inscribir(ctx: AppCarnet, esc: Escenario039c, opciones: OpcionesDeEnvio): Promise<RespuestaApi> {
  return enviar(ctx, await cuerpoDeEnvio(ctx, esc, opciones), opciones.cookie, opciones.nombreCorto);
}

export const cotizar = (ctx: AppCarnet, esc: Escenario039c, sel: Seleccion, sobre: Objeto = {}) =>
  ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), {
    planId: (sel.plan ?? esc.plan100).id,
    nivel: 'BASICO',
    horario: (sel.clases ?? [esc.lunes07]).map((c) => ({ diaSemana: c.dia_semana, horaInicio: c.hora_inicio })),
    mes: sel.mes,
    meses: sel.meses ?? 1,
    ...sobre,
  });

export const formulario = (ctx: AppCarnet, consulta = '', nombreCorto = 'academia-a') =>
  ctx.http.get(rutaPublica(nombreCorto, `/inscripcion${consulta}`));

export interface HoraMostrada {
  diaSemana: number;
  horaInicio: string;
  cuposRestantes: number;
  mesesSinCupo: string[];
  conPrioridad?: boolean;
}

export function horasDe(respuesta: RespuestaApi): HoraMostrada[] {
  expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
  return respuesta.body?.['horas'] as HoraMostrada[];
}

/** La hora (día y hora) de una respuesta del formulario o de la oferta; falla si no viene. */
export function horaDe(respuesta: RespuestaApi, dia = 1, hora = '07:00'): HoraMostrada {
  const encontrada = horasDe(respuesta).find((h) => h.diaSemana === dia && h.horaInicio === hora);
  if (!encontrada)
    throw new Error(`La respuesta no trae el día ${dia} a las ${hora}: ${respuesta.texto.slice(0, 300)}`);
  return encontrada;
}

export const libresDe = async (ctx: AppCarnet, consulta: string, dia = 1, hora = '07:00') =>
  horaDe(await formulario(ctx, consulta), dia, hora).cuposRestantes;

export const seleccionDeRenovacion = (esc: Escenario039c, sel: Seleccion): SeleccionDeRenovacion => ({
  mes: sel.mes,
  meses: sel.meses ?? 1,
  planId: (sel.plan ?? esc.plan100).id,
  claseIds: (sel.clases ?? [esc.lunes07]).map((c) => c.id),
});

export interface OpcionesDeRenovacion extends Seleccion {
  via?: 'EFECTIVO' | 'YAPE';
  total?: string;
  fechaOperacion?: string;
  sobre?: Objeto;
}

/** Renueva por efectivo o con un Yape; la caja del día debe estar abierta para el efectivo (`irA` la abre). */
export function renovar(
  ctx: AppCarnet,
  esc: Escenario039c,
  cookie: string | undefined,
  alumnoId: string,
  opciones: OpcionesDeRenovacion,
): Promise<RespuestaApi> {
  const plan = opciones.plan ?? esc.plan100;
  const total = opciones.total ?? totalDeMeses(plan.precio, opciones.meses ?? 1);
  const sel = seleccionDeRenovacion(esc, opciones);
  if ((opciones.via ?? 'EFECTIVO') === 'EFECTIVO') {
    return renovarEnEfectivo(ctx, cookie, alumnoId, cuerpoEfectivoRenovacion(sel, total, opciones.sobre));
  }
  const fecha = opciones.fechaOperacion ?? diaDe(ctx.reloj.ahora());
  return renovarConComprobante(ctx, alumnoId, {
    cookie,
    datos: datosComprobanteRenovacion(sel, total, fecha, opciones.sobre),
  });
}

export const diaDe = (instante: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(instante);

export const oferta = (ctx: AppCarnet, cookie: string, alumnoId: string, consulta = '') => {
  const parametros = new URLSearchParams(consulta.replace(/^\?/, ''));
  if (parametros.size === 0) return pedirOferta(ctx, cookie, alumnoId);
  return ctx.http.get(`/api/alumnos/${alumnoId}/renovacion?${parametros.toString()}`, { cookie });
};

export const sinCupo = (respuesta: RespuestaApi): void =>
  expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto.slice(0, 400)).toEqual([409, 'SIN_CUPO']);

export interface HoraSinCupo {
  diaSemana: number;
  horaInicio: string;
  meses?: string[];
}

export function horasSinCupo(respuesta: RespuestaApi): HoraSinCupo[] {
  sinCupo(respuesta);
  return (respuesta.body?.['detalles'] as { horas: HoraSinCupo[] }).horas;
}

export const detalles = (respuesta: RespuestaApi): Objeto => respuesta.body?.['detalles'] as Objeto;
export const codigoDe = (respuesta: RespuestaApi): [number, unknown] => [respuesta.status, respuesta.body?.['codigo']];

export const enLimaDe = (dia: string, hora = '10:00'): Date => enLima(dia, hora);
