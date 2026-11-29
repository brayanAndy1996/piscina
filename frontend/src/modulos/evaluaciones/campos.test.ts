import { describe, expect, it } from 'vitest';
import { armarEvaluacion, CAMPOS_VACIOS, camposDesdeEvaluacion } from './campos';
import { tiempoParaEscribir } from './etiquetas';

// Spec 013, criterio 27: el formulario de la evaluación arma el cuerpo del `PUT` con el esquema compartido; los tiempos se separan con la función de
// contratos y las reglas (escala, rango, al menos un dato) las dicta el esquema.

const MES = '2026-11';

describe('armarEvaluacion', () => {
  it('arma el cuerpo con el mes, los niveles, los tiempos en centésimas y las observaciones recortadas', () => {
    const resultado = armarEvaluacion(
      {
        ...CAMPOS_VACIOS,
        crol: 'INTERMEDIO',
        mariposa: 'BASICO',
        resistencia: 'AVANZADO',
        tiempo25m: '18,45',
        tiempo50m: '1:05,30',
        observaciones: '  Mejoró la respiración.  ',
      },
      MES,
    );
    expect(resultado).toEqual({
      ok: true,
      datos: {
        mes: MES,
        crol: 'INTERMEDIO',
        espalda: null,
        pecho: null,
        mariposa: 'BASICO',
        resistencia: 'AVANZADO',
        respiracion: null,
        tiempo25m: 1845,
        tiempo50m: 6530,
        observaciones: 'Mejoró la respiración.',
      },
    });
  });

  it('un tiempo con una sola cifra de centésimas vale décimas: 18,4 son 18,40 s', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, tiempo25m: '18,4' }, MES);
    expect(resultado.ok && resultado.datos.tiempo25m).toBe(1840);
  });

  it('un tiempo que no se entiende da el error en su campo, sin enviar nada', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, crol: 'BASICO', tiempo50m: 'rápido' }, MES);
    expect(resultado.ok).toBe(false);
    expect(!resultado.ok && resultado.errores.map((e) => e.campo)).toEqual(['tiempo50m']);
  });

  it('un tiempo fuera del rango del esquema da el mensaje del esquema en su campo', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, tiempo25m: '0,50' }, MES);
    expect(resultado).toEqual({
      ok: false,
      errores: [{ campo: 'tiempo25m', mensaje: 'El tiempo debe ser de al menos 1,00 segundo.' }],
    });
  });

  it('una evaluación sin ningún dato no vale: el error es de la evaluación', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, observaciones: '   ' }, MES);
    expect(resultado).toEqual({
      ok: false,
      errores: [{ campo: 'evaluacion', mensaje: 'La evaluación necesita al menos un dato.' }],
    });
  });

  it('los saltos de línea de las observaciones se vuelven espacios, porque el contrato las pide en una línea', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, observaciones: 'Primera idea.\nSegunda idea.' }, MES);
    expect(resultado.ok && resultado.datos.observaciones).toBe('Primera idea. Segunda idea.');
  });

  it('unas observaciones de más de 1 000 caracteres dan el mensaje del esquema en su campo', () => {
    const resultado = armarEvaluacion({ ...CAMPOS_VACIOS, observaciones: 'a'.repeat(1001) }, MES);
    expect(!resultado.ok && resultado.errores.map((e) => e.campo)).toEqual(['observaciones']);
  });
});

describe('camposDesdeEvaluacion', () => {
  it('sin evaluación del mes, todo vacío («Sin evaluar»)', () => {
    expect(camposDesdeEvaluacion(null)).toEqual(CAMPOS_VACIOS);
  });

  it('con una evaluación guardada, los niveles, los tiempos como se escriben y las observaciones', () => {
    expect(
      camposDesdeEvaluacion({
        mes: MES,
        crol: 'AVANZADO',
        espalda: null,
        pecho: null,
        mariposa: null,
        resistencia: null,
        respiracion: 'BASICO',
        tiempo25m: 1845,
        tiempo50m: 6530,
        observaciones: 'Muy bien.',
        actualizadaEn: '2026-11-20T15:00:00.000Z',
      }),
    ).toEqual({
      crol: 'AVANZADO',
      espalda: '',
      pecho: '',
      mariposa: '',
      resistencia: '',
      respiracion: 'BASICO',
      tiempo25m: '18,45',
      tiempo50m: '1:05,30',
      observaciones: 'Muy bien.',
    });
  });

  it('un tiempo guardado vuelve a leerse igual al escribirlo', () => {
    expect(tiempoParaEscribir(1845)).toBe('18,45');
    expect(tiempoParaEscribir(6530)).toBe('1:05,30');
    expect(tiempoParaEscribir(100)).toBe('1,00');
  });
});
