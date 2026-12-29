// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sembrarCobro, textoDeMes } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  enLimaDe,
  type Escenario039c,
  fijarCupo,
  formulario,
  horasDe,
  inscribir,
  irA,
  mesDe,
  oferta,
  planDe,
  prepararEscenario039c,
  racha,
} from './escenario';

// Spec 039, criterios 31 a 34 y 37 (críticos): el servidor contra un modelo independiente de la definición de la spec, en estados al azar con semilla fija.
// El modelo (`modeloDe`) solo usa las «Definiciones»: ocupación, titular de (d, h) en X, reservas de X y cupo libre. «Ahora» es el 22/12/2026 (M = diciembre).

const M = '2026-12';
const MESES = racha(M, 13);
type Plan = 'ABIERTO' | 'HASTA_DICIEMBRE' | 'HASTA_MARZO';
type Estado = 'VIGENTE' | 'EN_VERIFICACION' | 'RESERVA_VIGENTE' | 'RESERVA_VENCIDA' | 'CANCELADA';

interface Matricula {
  mes: string;
  plan: Plan;
  estado: Estado;
  horas: string[]; // `día@HH:MM`
}
interface Alumno {
  estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'CLIENTE';
  matriculas: Matricula[];
}

const ocupa = (m: Matricula) =>
  m.estado === 'VIGENTE' || m.estado === 'EN_VERIFICACION' || m.estado === 'RESERVA_VIGENTE';

/** El primer día de cada mes en que el plan sigue elegible: `ABIERTO` siempre; los otros, si el día 1 no pasó su fin. */
const FIN: Record<Plan, string | null> = { ABIERTO: null, HASTA_DICIEMBRE: '2026-12-31', HASTA_MARZO: '2027-03-31' };
const planElegible = (plan: Plan, mes: string) => FIN[plan] === null || `${mes}-01` <= FIN[plan];

const siguienteDe = (mes: string) => textoDeMes(mesDe(racha(mes, 2)[1] as string));

/** La base de la prioridad para X > M: la última matrícula VIGENTE anterior a X, si además tiene M VIGENTE (P-2). */
function baseDe(alumno: Alumno, x: string): Matricula | undefined {
  if (x <= M) return undefined;
  const vigentes = alumno.matriculas.filter((m) => m.estado === 'VIGENTE' && m.mes >= M && m.mes < x);
  if (!vigentes.some((m) => m.mes === M)) return undefined;
  return vigentes.sort((a, b) => a.mes.localeCompare(b.mes)).at(-1);
}

/** ¿Titular de (d, h) en X? Para X = M+1 el plan no se mira (P-1). */
function esTitular(alumno: Alumno, hora: string, x: string): boolean {
  if (alumno.estado === 'CLIENTE') return false;
  const base = baseDe(alumno, x);
  if (!base || !base.horas.includes(hora)) return false;
  return x === siguienteDe(M) || planElegible(base.plan, x);
}

function modeloDe(alumnos: readonly Alumno[], cupo: number) {
  const ocupacion = (hora: string, x: string) =>
    alumnos.filter((a) => a.matriculas.some((m) => m.mes === x && ocupa(m) && m.horas.includes(hora))).length;
  const reservas = (hora: string, x: string) =>
    alumnos.filter((a) => esTitular(a, hora, x) && !a.matriculas.some((m) => m.mes === x && ocupa(m))).length;
  return {
    /** El cupo libre para una persona nueva. */
    libre: (hora: string, x: string) => Math.max(0, cupo - ocupacion(hora, x) - (x > M ? reservas(hora, x) : 0)),
    /** El cupo libre para `alumno` (un titular no resta las reservas en los meses en que lo es). */
    libreDe: (alumno: Alumno, hora: string, x: string) =>
      Math.max(0, cupo - ocupacion(hora, x) - (x > M && !esTitular(alumno, hora, x) ? reservas(hora, x) : 0)),
  };
}

/** Generador pseudoaleatorio determinista (mulberry32). */
function azar(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HORAS = ['1@07:00', '2@07:00', '1@08:00'];

function generar(semilla: number): { alumnos: Alumno[]; cupo: number } {
  const r = azar(semilla);
  const elegir = <T>(lista: readonly T[]): T => lista[Math.floor(r() * lista.length)] as T;
  const cupo = 2 + Math.floor(r() * 4);
  const cantidad = 5 + Math.floor(r() * 7);
  const alumnos: Alumno[] = [];
  for (let i = 0; i < cantidad; i += 1) {
    const matriculas: Matricula[] = [];
    const plan = elegir<Plan>(['ABIERTO', 'ABIERTO', 'HASTA_DICIEMBRE', 'HASTA_MARZO']);
    const hora = elegir(HORAS);
    // Diciembre casi siempre pagado; el resto, con huecos, otra hora y otros estados.
    if (r() < 0.85) {
      matriculas.push({
        mes: M,
        plan,
        horas: [hora],
        estado: r() < 0.75 ? 'VIGENTE' : elegir(['EN_VERIFICACION', 'RESERVA_VIGENTE', 'RESERVA_VENCIDA', 'CANCELADA']),
      });
    }
    for (const mes of MESES.slice(1, 7)) {
      if (r() >= 0.18) continue;
      matriculas.push({
        mes,
        plan: elegir<Plan>([plan, 'ABIERTO']),
        horas: r() < 0.6 ? [hora] : [elegir(HORAS)],
        estado: r() < 0.6 ? 'VIGENTE' : elegir(['EN_VERIFICACION', 'RESERVA_VIGENTE', 'RESERVA_VENCIDA', 'CANCELADA']),
      });
    }
    // Una persona tiene como mucho una solicitud pendiente: las demás reservas quedan en verificación.
    let conVencimiento = 0;
    for (const m of matriculas) {
      if (m.estado === 'RESERVA_VIGENTE' || m.estado === 'RESERVA_VENCIDA') {
        conVencimiento += 1;
        if (conVencimiento > 1) m.estado = 'EN_VERIFICACION';
      }
    }
    alumnos.push({
      estado: elegir(['ALUMNO_ACTIVO', 'ALUMNO_ACTIVO', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'CLIENTE']),
      matriculas,
    });
  }
  return { alumnos, cupo };
}

const SEMILLAS = [11, 29, 47, 83, 131, 197, 263, 331];
const CONSULTAS: [string, number][] = [
  [M, 1],
  [M, 3],
  ['2027-01', 1],
  ['2027-01', 12],
  ['2027-02', 3],
  ['2027-03', 2],
  ['2027-04', 1],
  ['2027-06', 6],
  ['2027-12', 1],
];

describe('039c, el cupo y la prioridad contra el modelo de la spec', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function sembrarEstado(esc: Escenario039c, semilla: number) {
    const { alumnos, cupo } = generar(semilla);
    const A = esc.e.A.id;
    const lunes08 = esc.e.lunes08;
    const clases: Record<string, ClaseDePrueba> = {
      '1@07:00': esc.lunes07,
      '2@07:00': esc.martes07,
      '1@08:00': lunes08,
    };
    const planes: Record<Plan, PlanDePrueba> = {
      ABIERTO: await planDe(A, { nombre: 'Abierto' }),
      HASTA_DICIEMBRE: await planDe(A, { nombre: 'Hasta diciembre', vigencia_fin: '2026-12-31' }),
      HASTA_MARZO: await planDe(A, { nombre: 'Hasta marzo', vigencia_fin: '2027-03-31' }),
    };
    await fijarCupo(A, '07:00', cupo);
    await fijarCupo(A, '08:00', cupo);
    const ids: string[] = [];
    for (const [i, alumno] of alumnos.entries()) {
      let alumnoId: string | undefined;
      for (const m of alumno.matriculas) {
        const sembrado = await sembrarCobro({
          academiaId: A,
          planId: planes[m.plan].id,
          claseIds: m.horas.map((hora) => clases[hora]!.id),
          desde: mesDe(m.mes),
          meses: 1,
          // Solo una reserva con vencimiento nace de una solicitud; lo demás, como una renovación.
          conSolicitud: m.estado === 'RESERVA_VIGENTE' || m.estado === 'RESERVA_VENCIDA',
          estado: m.estado === 'VIGENTE' ? 'VIGENTE' : m.estado === 'CANCELADA' ? 'CANCELADA' : 'RESERVADA',
          reservaVenceEn:
            m.estado === 'EN_VERIFICACION'
              ? null
              : m.estado === 'RESERVA_VENCIDA'
                ? enLimaDe('2026-12-21')
                : enLimaDe('2026-12-23'),
          estadoAlumno: alumno.estado,
          ...(alumnoId ? { alumnoId } : { dni: `7${String(semilla).padStart(3, '0')}${String(i).padStart(4, '0')}` }),
        });
        alumnoId = sembrado.alumnoId;
      }
      if (alumnoId === undefined) {
        const solo = await sembrarCobro({
          academiaId: A,
          planId: planes.ABIERTO.id,
          claseIds: [esc.lunes07.id],
          desde: mesDe('2026-11'),
          meses: 1,
          conSolicitud: false,
          estado: 'VIGENTE',
          estadoAlumno: alumno.estado,
        });
        alumnoId = solo.alumnoId;
      }
      ids.push(alumnoId);
    }
    return { alumnos, cupo, ids, planes, clases };
  }

  const filtrar = (horas: { diaSemana: number; horaInicio: string }[]) =>
    horas.filter((h) => HORAS.includes(`${h.diaSemana}@${h.horaInicio}`));

  it.each(SEMILLAS)('semilla %i: el formulario coincide con el modelo en todas las consultas', async (semilla) => {
    const esc = await prepararEscenario039c(ctx);
    await irA(ctx, esc, '2026-12-22');
    const { alumnos, cupo } = await sembrarEstado(esc, semilla);
    const modelo = modeloDe(alumnos, cupo);

    for (const [mes, meses] of CONSULTAS) {
      const respuesta = await formulario(ctx, `?mes=${mes}&meses=${meses}`);
      const periodo = racha(mes, meses).filter((x) => x <= (MESES.at(-1) as string));
      const horas = horasDe(respuesta);
      if (periodo.length < meses) {
        expect(horas, `?mes=${mes}&meses=${meses}: rango fuera de lo elegible`).toEqual([]);
        continue;
      }
      expect(filtrar(horas), respuesta.texto.slice(0, 300)).toHaveLength(HORAS.length);
      for (const hora of HORAS) {
        const [dia, inicio] = hora.split('@') as [string, string];
        const libres = periodo.map((x) => modelo.libre(hora, x));
        expect(
          horas.find((h) => h.diaSemana === Number(dia) && h.horaInicio === inicio),
          `semilla ${semilla}, ?mes=${mes}&meses=${meses}, ${hora}`,
        ).toMatchObject({
          cuposRestantes: Math.min(...libres),
          mesesSinCupo: periodo.filter((_x, i) => libres[i] === 0),
        });
      }
    }
  });

  it.each(SEMILLAS)(
    'semilla %i: la oferta de la renovación coincide con el modelo para cada alumno',
    async (semilla) => {
      const esc = await prepararEscenario039c(ctx);
      const cookies = await irA(ctx, esc, '2026-12-22');
      const { alumnos, cupo, ids } = await sembrarEstado(esc, semilla);
      const modelo = modeloDe(alumnos, cupo);

      for (const [i, alumno] of alumnos.entries()) {
        if (alumno.estado === 'CLIENTE') continue;
        for (const [mes, meses] of [
          ['2027-01', 3],
          ['2027-07', 1],
        ] as const) {
          const periodo = racha(mes, meses);
          // La spec no fija qué muestra la oferta cuando el propio alumno ya ocupa un mes pedido; se salta.
          if (alumno.matriculas.some((m) => periodo.includes(m.mes) && ocupa(m))) continue;
          const respuesta = await oferta(ctx, cookies.secretaria, ids[i] as string, `mes=${mes}&meses=${meses}`);
          const horas = horasDe(respuesta).filter((h) =>
            ['1@07:00', '2@07:00'].includes(`${h.diaSemana}@${h.horaInicio}`),
          );
          for (const h of horas) {
            const clave = `${h.diaSemana}@${h.horaInicio}`;
            const libres = periodo.map((x) => modelo.libreDe(alumno, clave, x));
            expect(h, `semilla ${semilla}, alumno ${i}, ?mes=${mes}&meses=${meses}, ${clave}`).toMatchObject({
              cuposRestantes: Math.min(...libres),
              mesesSinCupo: periodo.filter((_x, j) => libres[j] === 0),
            });
          }
          expect(horas.length, respuesta.texto.slice(0, 300)).toBeGreaterThan(0);
        }
      }
    },
  );

  it.each(SEMILLAS)(
    'semilla %i: la decisión del envío coincide con el modelo y nunca se pasa del cupo',
    async (semilla) => {
      const esc = await prepararEscenario039c(ctx);
      const cookies = await irA(ctx, esc, '2026-12-22');
      const { alumnos, cupo, clases, planes } = await sembrarEstado(esc, semilla);
      const estado = [...alumnos];
      const r = azar(semilla * 7 + 1);

      for (let i = 0; i < 10; i += 1) {
        const hora = HORAS[Math.floor(r() * HORAS.length)] as string;
        const mes = MESES[Math.floor(r() * 7)] as string;
        const meses = 1 + Math.floor(r() * 4);
        const periodo = racha(mes, meses);
        const modelo = modeloDe(estado, cupo);
        const sinCupo = periodo.filter((x) => modelo.libre(hora, x) === 0);

        const respuesta = await inscribir(ctx, esc, {
          mes,
          meses,
          plan: planes.ABIERTO,
          clases: [clases[hora]!],
          cookie: cookies.secretaria,
        });

        const caso = `semilla ${semilla}, paso ${i}: ${hora} desde ${mes} por ${meses}`;
        if (sinCupo.length === 0) {
          expect(respuesta.status, `${caso}: ${respuesta.texto.slice(0, 300)}`).toBe(201);
          estado.push({
            estado: 'CLIENTE',
            matriculas: periodo.map((x) => ({ mes: x, plan: 'ABIERTO', horas: [hora], estado: 'RESERVA_VIGENTE' })),
          });
        } else {
          expect([respuesta.status, respuesta.body?.['codigo']], `${caso}: ${respuesta.texto.slice(0, 300)}`).toEqual([
            409,
            'SIN_CUPO',
          ]);
          if (meses > 1) {
            expect((respuesta.body?.['detalles'] as { horas: { meses: string[] }[] }).horas[0]?.meses, caso).toEqual(
              sinCupo,
            );
          }
        }
      }

      // Lo nuevo nunca pasó del cupo: en los meses donde el modelo decía que había lugar, se vendió solo ese lugar.
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT count(*)::int AS n FROM matricula_horarios h
         JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
         JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
        WHERE h.academia_id = $1::uuid AND a.nombres = 'Camila' AND m.estado = 'RESERVADA'
        GROUP BY m.anio, m.mes, h.dia_semana, h.hora_inicio HAVING count(*) > $2::int`,
        [esc.e.A.id, cupo],
        { academiaId: esc.e.A.id },
      );
      expect(rows).toHaveLength(0);
    },
  );

  it('el modelo mismo: la tabla de la spec (control de la función de referencia)', () => {
    const conDiciembre = (plan: Plan, hora = '1@07:00'): Alumno => ({
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: M, plan, horas: [hora], estado: 'VIGENTE' }],
    });
    const alumnos = [
      ...Array.from({ length: 8 }, () => conDiciembre('ABIERTO')),
      ...Array.from({ length: 10 }, () => conDiciembre('HASTA_MARZO')),
    ];
    const modelo = modeloDe(alumnos, 20);

    // Criterio 32: 18 titulares; desde abril solo los 8 sin fecha de fin.
    expect([
      modelo.libre('1@07:00', M),
      modelo.libre('1@07:00', '2027-03'),
      modelo.libre('1@07:00', '2027-06'),
    ]).toEqual([2, 2, 12]);
    // Criterio 33 a: el plan que vence el 31/12 aparta enero y no febrero.
    const deDiciembre = modeloDe([conDiciembre('HASTA_DICIEMBRE')], 1);
    expect([deDiciembre.libre('1@07:00', '2027-01'), deDiciembre.libre('1@07:00', '2027-02')]).toEqual([0, 1]);
  });
});
