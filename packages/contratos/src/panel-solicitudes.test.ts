import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { respuestaOcupacionSchema } from './clases';
import { consultaListaSolicitudesSchema } from './solicitudes';

// Lo que no cubre `foto-panel-protegido.test.ts` (005b): la consulta de la lista y la ocupación de las clases.

describe('consultaListaSolicitudesSchema (criterio 38)', () => {
  it('sin estado vale ACTIVAS', () => {
    expect(consultaListaSolicitudesSchema.parse({})).toEqual({ estado: 'ACTIVAS' });
    expect(consultaListaSolicitudesSchema.parse({ estado: undefined })).toEqual({ estado: 'ACTIVAS' });
  });

  it.each(['ACTIVAS', 'VENCIDAS', 'CANCELADAS', 'TODAS'])('acepta %s', (estado) => {
    expect(consultaListaSolicitudesSchema.parse({ estado })).toEqual({ estado });
  });

  it('ignora los demás parámetros', () => {
    expect(consultaListaSolicitudesSchema.parse({ estado: 'TODAS', academiaId: randomUUID(), limite: '1' })).toEqual({
      estado: 'TODAS',
    });
  });

  it.each([['activas'], [''], [['ACTIVAS']], [['ACTIVAS', 'TODAS']], [null], [1]])(
    'rechaza %j con el error en el campo estado',
    (estado) => {
      const resultado = consultaListaSolicitudesSchema.safeParse({ estado });

      expect(resultado.success).toBe(false);
      expect(resultado.error?.issues[0]?.path).toEqual(['estado']);
    },
  );
});

describe('respuestaOcupacionSchema (criterio 40; 038b, criterio 38)', () => {
  const clase = (cambios: Record<string, unknown> = {}) => ({ claseId: randomUUID(), inscritos: 3, ...cambios });
  const vacia = { mes: '2026-11', horas: [], clases: [], sinClase: [] };

  it('acepta el mes con sus horas, clases y horarios sin clase (también vacíos)', () => {
    expect(respuestaOcupacionSchema.safeParse(vacia).success).toBe(true);
    expect(
      respuestaOcupacionSchema.safeParse({
        mes: '2026-12',
        horas: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '08:00', cupo: null, ocupados: 2, libres: 0 }],
        clases: [clase(), clase()],
        sinClase: [
          { nivel: 'BASICO', diaSemana: 1, horaInicio: '07:00', horaFin: '08:00', meses: ['2026-12'], alumnos: 2 },
        ],
      }).success,
    ).toBe(true);
  });

  it.each([
    ['un mes mal escrito', { ...vacia, mes: '11-2026' }],
    ['el mes 13', { ...vacia, mes: '2026-13' }],
    ['una clave de más', { ...vacia, total: 0 }],
    ['la forma de antes', { mes: '2026-11', ocupacion: [] }],
    ['un elemento con una clave de más', { ...vacia, clases: [clase({ cuposRestantes: 3 })] }],
    ['inscritos negativos', { ...vacia, clases: [clase({ inscritos: -1 })] }],
    ['una clase que no es un UUID', { ...vacia, clases: [clase({ claseId: 'abc' })] }],
  ])('rechaza %s', (_nombre, cuerpo) => {
    expect(respuestaOcupacionSchema.safeParse(cuerpo).success).toBe(false);
  });
});
