// spec: 049-limite-alumnos (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import { VERSION_CONSENTIMIENTOS } from './consentimientos';
import { respuestaFormularioInscripcionSchema } from './inscripcion';

// Criterios 17 y 18 (críticos): la respuesta del formulario público suma `recibeInscripciones`, un booleano obligatorio, y sigue siendo estricta: ninguna cifra del
// límite viaja en ella.

const textos = { DATOS_PERSONALES: 'a', DESLINDE: 'b', IMAGEN: 'c' };
const base = {
  academia: { nombre: 'Los Delfines', telefono: null },
  mes: '2026-11',
  hoy: '2026-11-11',
  mesEnCurso: { mes: '2026-11', enLinea: true, aviso: null },
  planes: [],
  horas: [],
  consentimientos: { version: VERSION_CONSENTIMIENTOS, textos, textosMenor: textos },
};

const acepta = (cuerpo: unknown): boolean => respuestaFormularioInscripcionSchema.safeParse(cuerpo).success;

describe('`recibeInscripciones` en la respuesta del formulario', () => {
  it.each([true, false])('acepta `recibeInscripciones: %s`', (valor) => {
    expect(acepta({ ...base, recibeInscripciones: valor })).toBe(true);
  });

  it.each<[string, unknown]>([
    ['sin el campo', undefined],
    ['en null', null],
    ['como texto', 'false'],
    ['como número', 0],
  ])('rechaza la respuesta %s', (_nombre, valor) => {
    // Control: con el booleano se acepta, así que el rechazo es por el valor.
    expect(acepta({ ...base, recibeInscripciones: true })).toBe(true);
    expect(acepta({ ...base, recibeInscripciones: valor })).toBe(false);
  });

  it.each(['limite', 'activos', 'tomados', 'aviso', 'lugaresDisponibles'])(
    'rechaza `%s`: el formulario no lleva cifras',
    (clave) => {
      expect(acepta({ ...base, recibeInscripciones: false })).toBe(true);
      expect(acepta({ ...base, recibeInscripciones: false, [clave]: 1 })).toBe(false);
    },
  );
});
