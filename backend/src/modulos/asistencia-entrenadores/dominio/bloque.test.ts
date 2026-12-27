import { describe, expect, it } from 'vitest';
import { analizarBloques, continuaHasta } from './bloque';
import { a, LUNES, marca, particular, sesion } from './datos-de-prueba';
import { claveDeSesion, type ParticularDelDia, type SesionDeEntrenador } from './tipos';

const tres = (primera: Partial<SesionDeEntrenador> = {}) => [
  sesion('17:00', primera),
  sesion('18:00'),
  sesion('19:00'),
];

function resumen(sesiones: SesionDeEntrenador[], particulares: ParticularDelDia[] = [], entrenador = 'e1') {
  return [...analizarBloques(entrenador, sesiones, particulares).values()].map(
    (enBloque) => `${enBloque.sesion.horaInicio} ${enBloque.seguida ? 'seguida' : '-'} ${enBloque.inicioDelBloque}`,
  );
}

describe('las sesiones seguidas (criterios 8 y 9)', () => {
  it('sin marca, ninguna es seguida y el bloque empieza con la primera clase', () => {
    expect(resumen(tres())).toEqual(['17:00 - 17:00', '18:00 - 17:00', '19:00 - 17:00']);
  });

  it('con la marca de la primera, las demás del bloque son seguidas', () => {
    expect(resumen(tres({ marca: marca() }))).toEqual(['17:00 - 17:00', '18:00 seguida 17:00', '19:00 seguida 17:00']);
  });

  it('un hueco corta el bloque', () => {
    expect(resumen([sesion('17:00', { marca: marca() }), sesion('19:00')])).toEqual(['17:00 - 17:00', '19:00 - 19:00']);
  });

  it('una particular que encaja justo une el bloque; una de 45 minutos o de otro, no', () => {
    const separadas = () => [sesion('17:00', { marca: marca() }), sesion('19:00')];

    expect(resumen(separadas(), [particular('18:00')])).toEqual(['17:00 - 17:00', '19:00 seguida 17:00']);
    expect(resumen(separadas(), [particular('18:00', 45)])).toEqual(['17:00 - 17:00', '19:00 - 19:00']);
    expect(resumen(separadas(), [particular('18:00', 60, 'e2')])).toEqual(['17:00 - 17:00', '19:00 - 19:00']);
  });

  it('una particular al principio no inicia la marca ni adelanta el bloque', () => {
    expect(resumen([sesion('18:00')], [particular('17:00')])).toEqual(['18:00 - 18:00']);
  });

  it('una cerrada no es un tramo: corta el bloque', () => {
    const sesiones = [sesion('17:00', { marca: marca() }), sesion('18:00', { cerrada: true }), sesion('19:00')];

    expect(resumen(sesiones)).toEqual(['17:00 - 17:00', '19:00 - 19:00']);
  });

  it('un reemplazo en medio corta las seguidas del titular, sin cortar el bloque', () => {
    const sesiones = [
      sesion('17:00', { marca: marca() }),
      sesion('18:00', { marca: marca('e2', { tipo: 'REEMPLAZO', estadoLlegada: null }) }),
      sesion('19:00'),
    ];

    expect(resumen(sesiones)).toEqual(['17:00 - 17:00', '18:00 - 17:00', '19:00 - 17:00']);
  });

  it('a quien se le anuló la asistencia de una sesión, esa no le es seguida y la siguiente tampoco', () => {
    const sesiones = [sesion('17:00', { marca: marca() }), sesion('18:00', { anuladaPara: ['e1'] }), sesion('19:00')];

    expect(resumen(sesiones)).toEqual(['17:00 - 17:00', '18:00 - 17:00', '19:00 - 17:00']);
  });

  it('quien cubre a otro y sigue con su clase no tiene que marcar otra vez', () => {
    const sesiones = [
      sesion('17:00', { marca: marca('e2', { tipo: 'REEMPLAZO', estadoLlegada: null }) }),
      sesion('18:00', { titularId: 'e2' }),
    ];

    expect(resumen(sesiones, [], 'e2')).toEqual(['17:00 - 17:00', '18:00 seguida 17:00']);
  });
});

describe('hasta cuándo vale una marca', () => {
  const hasta = (sesiones: SesionDeEntrenador[], clase = 'c17:00') =>
    continuaHasta(clase, LUNES, analizarBloques('e1', sesiones, []));

  it('es el fin de la última seguida del bloque, o el de su clase', () => {
    expect(hasta(tres({ marca: marca() }))).toBe('20:00');
    expect(hasta([sesion('17:00', { marca: marca() }), sesion('19:00')])).toBe('18:00');
  });

  it('sigue las que ya están guardadas, encadenadas', () => {
    const origen = marca('e1', { id: 'uno' });
    const dos = marca('e1', { id: 'dos', continuaDe: 'uno' });
    const sesiones = [sesion('17:00', { marca: origen }), sesion('18:00', { marca: dos }), sesion('19:00')];

    expect(hasta(sesiones)).toBe('20:00');
  });

  it('sin marca en esa sesión, null', () => {
    expect(hasta(tres())).toBeNull();
    expect(analizarBloques('e1', tres(), []).has(claveDeSesion('c17:00', LUNES))).toBe(true);
    expect(a('17:00').toISOString()).toBe('2027-03-08T22:00:00.000Z');
  });
});
