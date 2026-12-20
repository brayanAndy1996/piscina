import { afterEach, describe, expect, it } from 'vitest';
import { Decimal } from '../../../infraestructura/prisma';
import {
  armarClases,
  contarAlumnos,
  cuposLibres,
  inicioDePorVencer,
  ingresosParaLaRespuesta,
  type ClaseLeida,
} from './indicadores';

// Criterios 10, 12, 13 y 14 de la 032: activos y por vencer desde las mensualidades agrupadas, el inicio de «por vencer», los libres y los totales con `Decimal`,
// también con `TZ=Asia/Tokyo` (nada depende de la zona del proceso).

const TZ_ORIGINAL = process.env['TZ'];
afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

type Meses = Map<string, { pagada: boolean; fila: null }>;
const pagada = (): { pagada: boolean; fila: null } => ({ pagada: true, fila: null });
const enVerificacion = (): { pagada: boolean; fila: null } => ({ pagada: false, fila: null });
const alumno = (meses: Record<string, 'P' | 'V'>): Meses =>
  new Map(Object.entries(meses).map(([mes, tipo]) => [mes, tipo === 'P' ? pagada() : enVerificacion()]));

const contar = (hoy: string, porAlumno: Record<string, Meses>, diasPorVencer = 5) =>
  contarAlumnos({
    hoy,
    mes: hoy.slice(0, 7),
    diasPorVencer,
    porAlumno: new Map(Object.entries(porAlumno)),
  });

describe('contarAlumnos: activos (criterio 12)', () => {
  const hoy = '2026-12-15';
  const casos: [string, Record<string, 'P' | 'V'>, number][] = [
    ['a) con M pagada: activo', { '2026-12': 'P' }, 1],
    ['b) con solo M en verificación: no activo', { '2026-12': 'V' }, 0],
    ['c) con M pagada y M+1 en verificación: activo', { '2026-12': 'P', '2027-01': 'V' }, 1],
    ['d) con solo M+1 pagada: no activo', { '2027-01': 'P' }, 0],
    ['d) con solo M+1 en verificación: no activo', { '2027-01': 'V' }, 0],
    ['e) con solo M−1 pagada (vencido): no activo', { '2026-11': 'P' }, 0],
  ];
  it.each(casos)('%s', (_nombre, meses, esperado) => {
    expect(contar(hoy, { a: alumno(meses) }).activos).toBe(esperado);
  });

  it('cuenta una vez por alumno aunque tenga varios meses y suma a los distintos', () => {
    const resultado = contar(hoy, {
      a: alumno({ '2026-11': 'P', '2026-12': 'P' }),
      b: alumno({ '2026-12': 'P' }),
      c: alumno({ '2026-12': 'V' }),
    });
    expect(resultado.activos).toBe(2);
  });

  it('sin alumnos, todo en cero', () => {
    expect(contar(hoy, {})).toEqual({ activos: 0, porVencer: 0 });
  });
});

describe('contarAlumnos: por vencer (criterio 13)', () => {
  it('antes del inicio de «por vencer» nadie lo está (26/12, con 5 días)', () => {
    expect(contar('2026-12-26', { a: alumno({ '2026-12': 'P' }) }).porVencer).toBe(0);
  });

  it('desde el 27/12 cuenta a quien tiene diciembre pagado y enero ni pagado ni en verificación', () => {
    expect(contar('2026-12-27', { a: alumno({ '2026-12': 'P' }) })).toEqual({ activos: 1, porVencer: 1 });
  });

  it('no cuenta a quien ya pagó enero ni a quien lo tiene en verificación, pero sigue siendo activo', () => {
    const resultado = contar('2026-12-27', {
      pagado: alumno({ '2026-12': 'P', '2027-01': 'P' }),
      enVerificacion: alumno({ '2026-12': 'P', '2027-01': 'V' }),
    });
    expect(resultado).toEqual({ activos: 2, porVencer: 0 });
  });

  it('con diasPorVencer = 10 empieza el 22/12', () => {
    expect(contar('2026-12-21', { a: alumno({ '2026-12': 'P' }) }, 10).porVencer).toBe(0);
    expect(contar('2026-12-22', { a: alumno({ '2026-12': 'P' }) }, 10).porVencer).toBe(1);
  });

  it('todo alumno por vencer es también activo', () => {
    const resultado = contar('2026-12-31', {
      a: alumno({ '2026-12': 'P' }),
      b: alumno({ '2026-12': 'P', '2027-01': 'P' }),
      c: alumno({ '2026-12': 'V' }),
      d: alumno({ '2026-11': 'P' }),
    });
    expect(resultado.porVencer).toBeLessThanOrEqual(resultado.activos);
    expect(resultado).toEqual({ activos: 2, porVencer: 1 });
  });

  it('el cambio de año: el 01/01/2027 los activos son los que tienen enero pagado', () => {
    const resultado = contar('2027-01-01', {
      renovo: alumno({ '2026-12': 'P', '2027-01': 'P' }),
      noRenovo: alumno({ '2026-12': 'P' }),
    });
    expect(resultado.activos).toBe(1);
  });
});

describe('inicioDePorVencer (criterio 13)', () => {
  it.each([
    ['2026-12', 5, '2026-12-27'],
    ['2026-12', 10, '2026-12-22'],
    ['2027-02', 15, '2027-02-14'],
    ['2028-02', 15, '2028-02-15'],
    ['2026-11', 5, '2026-11-26'],
    ['2026-11', 30, '2026-11-01'],
    ['2027-02', 40, '2027-02-01'],
  ])('%s con %i días empieza el %s', (mes, dias, esperado) => {
    expect(inicioDePorVencer(mes, dias)).toBe(esperado);
  });

  it('no depende de la zona del proceso', () => {
    process.env['TZ'] = 'Asia/Tokyo';
    expect(inicioDePorVencer('2026-12', 5)).toBe('2026-12-27');
    expect(inicioDePorVencer('2027-02', 15)).toBe('2027-02-14');
    expect(contar('2026-12-27', { a: alumno({ '2026-12': 'P' }) }).porVencer).toBe(1);
    expect(contar('2026-12-26', { a: alumno({ '2026-12': 'P' }) }).porVencer).toBe(0);
  });
});

describe('ingresosParaLaRespuesta (criterio 8 f)', () => {
  it('suma céntimos exactos sin coma flotante: 0.10 + 0.20 = 0.30', () => {
    const resultado = ingresosParaLaRespuesta({
      efectivo: new Decimal('0.10'),
      yape: new Decimal('0.20'),
      transferencia: new Decimal('0'),
    });
    expect(resultado).toEqual({ efectivo: '0.10', yape: '0.20', transferencia: '0.00', total: '0.30' });
  });

  it('sin ingresos, los cuatro valen 0.00', () => {
    const cero = new Decimal(0);
    expect(ingresosParaLaRespuesta({ efectivo: cero, yape: cero, transferencia: cero })).toEqual({
      efectivo: '0.00',
      yape: '0.00',
      transferencia: '0.00',
      total: '0.00',
    });
  });

  it('el total de los tres métodos', () => {
    const resultado = ingresosParaLaRespuesta({
      efectivo: new Decimal('115.15'),
      yape: new Decimal('60.20'),
      transferencia: new Decimal('37.30'),
    });
    expect(resultado.total).toBe('212.65');
  });
});

describe('cupos libres y clases (criterio 14)', () => {
  it('libres es aforo − ocupados y nunca negativo', () => {
    expect(cuposLibres(20, 6)).toBe(14);
    expect(cuposLibres(20, 20)).toBe(0);
    expect(cuposLibres(20, 23)).toBe(0);
  });

  const clase = (id: string, diaSemana: number, horaInicio: string, nivel: ClaseLeida['nivel']): ClaseLeida => ({
    id,
    nivel,
    diaSemana,
    horaInicio,
    horaFin: '20:00',
    aforo: 20,
    nombres: 'Mario',
    apellidos: 'Castro',
  });

  it('las ordena por día, hora de inicio, nivel e id, con ocupados 0 y libres igual al aforo si nadie ocupa', () => {
    const lista = armarClases(
      [
        clase('d', 3, '18:00', 'BASICO'),
        clase('c', 1, '18:00', 'INTERMEDIO'),
        clase('b', 1, '18:00', 'BASICO'),
        clase('a', 1, '08:00', 'AVANZADO'),
      ],
      new Map([['b', 6]]),
    );
    expect(lista.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(lista.find((c) => c.id === 'a')).toMatchObject({ ocupados: 0, libres: 20 });
    expect(lista.find((c) => c.id === 'b')).toMatchObject({ ocupados: 6, libres: 14 });
  });

  it('una ocupación mayor que el aforo se muestra tal cual y libres es 0', () => {
    const [una] = armarClases([clase('a', 1, '18:00', 'BASICO')], new Map([['a', 23]]));
    expect(una).toMatchObject({ ocupados: 23, libres: 0 });
  });

  it('el entrenador lleva solo nombres y apellidos', () => {
    const [una] = armarClases([clase('a', 1, '18:00', 'BASICO')], new Map());
    expect(una?.entrenador).toEqual({ nombres: 'Mario', apellidos: 'Castro' });
  });

  it('sin clases, la lista está vacía', () => {
    expect(armarClases([], new Map())).toEqual([]);
  });
});
