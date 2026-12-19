import type { Clase } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { formatearMesCorto } from '../../lib/fechas';
import {
  aCamposClase,
  cambiosDeClase,
  mensajeVigenciaConInscritos,
  sonIgualesClases,
  textosDeVigencia,
  validarCambiosDeClase,
  validarClasesNuevas,
} from './campos';

// Spec 031a, criterios 3, 4, 11 y 12: la vigencia de las clases en los campos del formulario, los textos de la grilla y el 409 nuevo.

const ENTRENADOR = {
  id: 'e1111111-1111-4111-8111-111111111111',
  nombres: 'Mario',
  apellidos: 'Castro Vega',
  activo: true,
};

function clase(extra: Partial<Clase> = {}): Clase {
  return {
    id: 'c1111111-1111-4111-8111-111111111111',
    nivel: 'BASICO',
    diaSemana: 1,
    horaInicio: '18:00',
    horaFin: '19:00',
    aforo: 30,
    activo: true,
    vigenciaInicio: null,
    vigenciaFin: null,
    entrenador: ENTRENADOR,
    ...extra,
  };
}

const NUEVA = {
  ...aCamposClase(null),
  nivel: 'BASICO',
  diasSemana: [1, 3],
  horaInicio: '18:00',
  entrenadorId: ENTRENADOR.id,
  aforo: '30',
};

describe('formatearMesCorto', () => {
  it('abrevia el mes con su año y deja tal cual lo que no es un mes', () => {
    expect(formatearMesCorto('2027-01')).toBe('ene. 2027');
    expect(formatearMesCorto('2026-12')).toBe('dic. 2026');
    expect(formatearMesCorto('2026-11')).toBe('nov. 2026');
    expect(formatearMesCorto('2026-09')).toBe('set. 2026');
    expect(formatearMesCorto('2026-13')).toBe('2026-13');
  });
});

describe('textosDeVigencia (la grilla)', () => {
  const hoy = '2026-12';

  it('una clase sin vigencia no dice nada', () => {
    expect(textosDeVigencia(clase(), hoy)).toEqual([]);
  });

  it.each([
    [{ vigenciaInicio: '2027-01' }, ['Desde ene. 2027']],
    [{ vigenciaFin: '2026-12' }, ['Hasta dic. 2026']],
    [{ vigenciaFin: '2027-03' }, ['Hasta mar. 2027']],
    [{ vigenciaFin: '2026-11' }, ['Terminó en nov. 2026']],
    [{ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' }, ['Desde ene. 2027', 'Hasta mar. 2027']],
    [{ vigenciaInicio: '2026-01', vigenciaFin: '2026-11' }, ['Desde ene. 2026', 'Terminó en nov. 2026']],
  ])('%j dice %j', (vigencia, esperado) => {
    expect(textosDeVigencia(clase(vigencia), hoy)).toEqual(esperado);
  });

  it('cambia de «Hasta» a «Terminó en» con el cambio de mes, también entre años', () => {
    const fin = clase({ vigenciaFin: '2026-12' });
    expect(textosDeVigencia(fin, '2026-12')).toEqual(['Hasta dic. 2026']);
    expect(textosDeVigencia(fin, '2027-01')).toEqual(['Terminó en dic. 2026']);
  });
});

describe('mensajeVigenciaConInscritos (el 409 VIGENCIA_CON_INSCRITOS)', () => {
  it('dice el mes con alumnos', () => {
    expect(mensajeVigenciaConInscritos({ meses: ['2026-12'] })).toBe(
      'Tiene alumnos en diciembre de 2026: muévelos antes de cambiar la vigencia.',
    );
  });

  it('une varios meses con coma y «y»', () => {
    expect(mensajeVigenciaConInscritos({ meses: ['2026-12', '2027-01'] })).toBe(
      'Tiene alumnos en diciembre de 2026 y enero de 2027: muévelos antes de cambiar la vigencia.',
    );
    expect(mensajeVigenciaConInscritos({ meses: ['2026-12', '2027-01', '2027-02'] })).toBe(
      'Tiene alumnos en diciembre de 2026, enero de 2027 y febrero de 2027: muévelos antes de cambiar la vigencia.',
    );
  });

  it.each([undefined, {}, { meses: [] }, { meses: ['enero'] }, { meses: ['2026-12'], otro: 1 }])(
    'con detalles que no cumplen el contrato (%j) lo dice sin inventar meses',
    (detalles) => {
      expect(mensajeVigenciaConInscritos(detalles)).toBe(
        'Tiene alumnos en meses que la vigencia deja fuera: muévelos antes de cambiar la vigencia.',
      );
    },
  );
});

describe('los campos de la vigencia', () => {
  it('una clase nueva y una sin vigencia dejan los meses vacíos; una con vigencia los llena', () => {
    expect(aCamposClase(null)).toMatchObject({ vigenciaInicio: '', vigenciaFin: '' });
    expect(aCamposClase(clase())).toMatchObject({ vigenciaInicio: '', vigenciaFin: '' });
    expect(aCamposClase(clase({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' }))).toMatchObject({
      vigenciaInicio: '2027-01',
      vigenciaFin: '2027-03',
    });
  });

  it('dos clases que solo difieren en la vigencia no son iguales', () => {
    expect(sonIgualesClases(clase(), clase({ vigenciaFin: '2027-03' }))).toBe(false);
    expect(sonIgualesClases(clase(), clase({ vigenciaInicio: '2027-01' }))).toBe(false);
    expect(sonIgualesClases(clase({ vigenciaFin: '2027-03' }), clase({ vigenciaFin: '2027-03' }))).toBe(true);
  });

  describe('cambiosDeClase', () => {
    it('sin tocar los meses no manda la vigencia', () => {
      const base = clase({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
      expect(cambiosDeClase(aCamposClase(base), base)).toEqual({});
    });

    it('un mes nuevo se manda y vaciar el campo lo manda como null', () => {
      const base = clase({ vigenciaInicio: '2027-01' });
      const campos = { ...aCamposClase(base), vigenciaInicio: '', vigenciaFin: '2027-03' };
      expect(cambiosDeClase(campos, base)).toEqual({ vigenciaInicio: null, vigenciaFin: '2027-03' });
    });
  });
});

describe('validarClasesNuevas con la vigencia', () => {
  it('sin meses no manda la vigencia: la clase se dicta todos los meses', () => {
    const validado = validarClasesNuevas(NUEVA);
    expect(validado.correcto).toBe(true);
    if (validado.correcto) {
      expect(Object.keys(validado.datos)).not.toContain('vigenciaInicio');
      expect(Object.keys(validado.datos)).not.toContain('vigenciaFin');
    }
  });

  it('manda los meses que se eligieron', () => {
    const validado = validarClasesNuevas({ ...NUEVA, vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
    expect(validado).toMatchObject({
      correcto: true,
      datos: { vigenciaInicio: '2027-01', vigenciaFin: '2027-03' },
    });
  });

  it('un solo extremo es válido', () => {
    expect(validarClasesNuevas({ ...NUEVA, vigenciaInicio: '2027-01' }).correcto).toBe(true);
    expect(validarClasesNuevas({ ...NUEVA, vigenciaFin: '2027-03' }).correcto).toBe(true);
  });

  it('un fin anterior al inicio se dice en «Hasta» y no valida', () => {
    const validado = validarClasesNuevas({ ...NUEVA, vigenciaInicio: '2027-03', vigenciaFin: '2027-01' });
    expect(validado).toEqual({
      correcto: false,
      errores: { vigenciaFin: 'El mes de fin no puede ser anterior al de inicio.' },
    });
  });

  it('un mes con otro formato se dice en su campo', () => {
    const validado = validarClasesNuevas({ ...NUEVA, vigenciaInicio: '01/2027' });
    expect(validado).toEqual({ correcto: false, errores: { vigenciaInicio: 'El mes debe tener el formato AAAA-MM.' } });
  });
});

describe('validarCambiosDeClase con la vigencia', () => {
  it('manda solo los meses que cambiaron', () => {
    const base = clase({ vigenciaInicio: '2027-01' });
    const validado = validarCambiosDeClase({ ...aCamposClase(base), vigenciaFin: '2027-03' }, base);
    expect(validado).toEqual({ correcto: true, datos: { vigenciaFin: '2027-03' } });
  });

  it('quitar un mes manda null', () => {
    const base = clase({ vigenciaFin: '2027-03' });
    const validado = validarCambiosDeClase({ ...aCamposClase(base), vigenciaFin: '' }, base);
    expect(validado).toEqual({ correcto: true, datos: { vigenciaFin: null } });
  });

  it('un fin anterior al inicio de la clase se dice en el campo que se tocó, aunque el otro no cambió', () => {
    const base = clase({ vigenciaInicio: '2027-01' });
    expect(validarCambiosDeClase({ ...aCamposClase(base), vigenciaFin: '2026-12' }, base)).toEqual({
      correcto: false,
      errores: { vigenciaFin: 'El mes de fin no puede ser anterior al de inicio.' },
    });
    const conFin = clase({ vigenciaFin: '2027-03' });
    expect(validarCambiosDeClase({ ...aCamposClase(conFin), vigenciaInicio: '2027-04' }, conFin)).toEqual({
      correcto: false,
      errores: { vigenciaInicio: 'El mes de fin no puede ser anterior al de inicio.' },
    });
  });

  it('inicio y fin en el mismo mes valen', () => {
    const base = clase();
    const campos = { ...aCamposClase(base), vigenciaInicio: '2027-01', vigenciaFin: '2027-01' };
    expect(validarCambiosDeClase(campos, base).correcto).toBe(true);
  });
});
