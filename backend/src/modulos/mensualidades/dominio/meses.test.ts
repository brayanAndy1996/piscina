import { describe, expect, it } from 'vitest';
import { coberturaPagada, estaEnElRango, mesEnCursoEnLinea, mesesElegibles, rachaDeMeses, sumarMeses } from './meses';
import { textoDelMes } from './ventana';

// Spec 039, criterios 28, 30 y 46: las funciones puras, con todos los valores de la especificación y el proceso en otra zona horaria.

const lima = (dia: string, hora = '10:00'): Date => new Date(`${dia}T${hora}:00-05:00`);
const AHORA = lima('2026-12-22');

const plan = (sobre: Partial<Parameters<typeof mesesElegibles>[0]> = {}) => ({
  activo: true,
  vigenciaInicio: null,
  vigenciaFin: null,
  ...sobre,
});

const meses = (desde: string, cantidad: number) => rachaDeMeses(desde, cantidad).map(textoDelMes);

describe.each(['UTC', 'Asia/Tokyo'])('039c, meses (TZ=%s)', (zona) => {
  const anterior = process.env['TZ'];
  const conZona = <T>(accion: () => T): T => {
    process.env['TZ'] = zona;
    try {
      return accion();
    } finally {
      process.env['TZ'] = anterior;
    }
  };

  describe('criterio 28: los meses elegibles de un plan, el 22/12/2026', () => {
    it.each([
      ['un plan sin fechas', plan(), meses('2026-12', 13)],
      [
        'uno del 01/03/2027 al 31/05/2027',
        plan({ vigenciaInicio: '2027-03-01', vigenciaFin: '2027-05-31' }),
        ['2027-03', '2027-04', '2027-05'],
      ],
      ['uno que empieza el 15/01/2027: desde febrero', plan({ vigenciaInicio: '2027-01-15' }), meses('2027-02', 11)],
      ['uno que venció el 21/12', plan({ vigenciaFin: '2026-12-21' }), []],
      ['uno desactivado', plan({ activo: false }), []],
    ])('%s', (_nombre, datos, esperados) => {
      expect(conZona(() => mesesElegibles(datos, AHORA))).toEqual(esperados);
    });

    it('en M decide hoy: un plan que vence hoy todavía entra y uno que empieza mañana no tiene diciembre', () => {
      expect(conZona(() => mesesElegibles(plan({ vigenciaFin: '2026-12-22' }), AHORA))).toEqual(['2026-12']);
      expect(conZona(() => mesesElegibles(plan({ vigenciaInicio: '2026-12-23' }), AHORA))).toEqual(
        meses('2027-01', 12),
      );
    });

    it('el día y el mes son los de Lima en el borde de la medianoche', () => {
      const ahora = lima('2026-12-31', '23:59');
      expect(conZona(() => mesesElegibles(plan(), ahora))).toEqual(meses('2026-12', 13));
      const siguiente = lima('2027-01-01', '00:00');
      expect(conZona(() => mesesElegibles(plan(), siguiente))).toEqual(meses('2027-01', 13));
    });
  });

  it('el rango es de M a M+12 y la racha se cuenta por meses de calendario', () => {
    conZona(() => {
      expect(['2026-11', '2026-12', '2027-12', '2028-01'].map((mes) => estaEnElRango(mes, AHORA))).toEqual([
        false,
        true,
        true,
        false,
      ]);
      expect(meses('2026-12', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
      expect(textoDelMes(sumarMeses({ anio: 2027, mes: 1 }, -1))).toBe('2026-12');
    });
  });

  it.each([
    ['2026-12-01', '00:00', '2026-12', true, null],
    ['2026-12-14', '23:59', '2026-12', true, null],
    ['2026-12-15', '00:00', '2026-12', false, 'DOS_SEMANAS'],
    ['2026-12-21', '23:59', '2026-12', false, 'DOS_SEMANAS'],
    ['2026-12-22', '00:00', '2026-12', false, 'UNA_SEMANA'],
    ['2026-12-31', '23:59', '2026-12', false, 'UNA_SEMANA'],
    ['2027-01-01', '00:00', '2027-01', true, null],
    ['2027-02-14', '23:59', '2027-02', true, null],
    ['2027-02-15', '00:00', '2027-02', false, 'DOS_SEMANAS'],
    ['2027-02-28', '23:59', '2027-02', false, 'UNA_SEMANA'],
  ])('criterio 30: el %s a las %s el mes en curso es %s, en línea %s, aviso %s', (dia, hora, mes, enLinea, aviso) => {
    expect(conZona(() => mesEnCursoEnLinea(lima(dia, hora)))).toEqual({ mes, enLinea, aviso });
  });

  describe('criterio 46: pagado hasta, con hoy 10/01/2027', () => {
    it.each([
      ['enero a marzo pagados', ['2027-01', '2027-02', '2027-03'], '2027-03-31', null],
      ['enero y marzo', ['2027-01', '2027-03'], '2027-01-31', '2027-03-01'],
      ['solo marzo', ['2027-03'], null, '2027-03-01'],
      ['solo diciembre', ['2026-12'], '2026-12-31', null],
      ['nada', [], null, null],
      ['diciembre y enero a febrero', ['2026-12', '2027-01', '2027-02'], '2027-02-28', null],
      ['diciembre y marzo', ['2027-03', '2026-12'], '2026-12-31', '2027-03-01'],
      ['un año bisiesto: hasta el 29 de febrero', ['2028-02', '2027-01'], '2027-01-31', '2028-02-01'],
    ])('%s', (_nombre, pagados, hasta, proximo) => {
      expect(coberturaPagada(pagados, '2027-01-10')).toEqual({ pagadoHasta: hasta, proximoInicio: proximo });
    });

    it('la racha termina en el último día de su mes, también de un febrero bisiesto', () => {
      expect(coberturaPagada(['2028-01', '2028-02'], '2028-01-15').pagadoHasta).toBe('2028-02-29');
    });
  });
});
