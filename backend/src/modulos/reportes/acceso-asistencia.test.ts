import { describe, expect, it } from 'vitest';
import { ErrorNegocio } from '../../comun/errores';
import type { SesionVerificada } from '../autenticacion/tipos';
import {
  alcanceDeAsistenciaExigido,
  resolverConsultaDeAsistencia,
  resolverOpcionesDeAsistencia,
} from './acceso-asistencia';

// Spec 034 (criterios 2, 3, 4, 7 y 11): el acceso de los reportes de asistencia es una función pura: alcance de la matriz, permiso del dato, parámetros, entrenador propio y periodo con el reloj de Lima.

const ID = '00000000-0000-4000-8000-000000000001';
const OTRO = '00000000-0000-4000-8000-000000000002';

const sesion = (rol: string, id = ID): SesionVerificada =>
  ({
    usuario: { id, rol, academiaId: 'A', nombres: 'Mario', apellidos: 'Castro', debeCambiarClave: false },
    versionToken: 0,
    academia: { nombreCorto: 'a', nombre: 'Academia A' },
  }) as unknown as SesionVerificada;

/** Las 10:00 de Lima del miércoles 11/11/2026. */
const AHORA = new Date('2026-11-11T15:00:00Z');

const falla = (accion: () => unknown): { estado: number; codigo: string; campos: string[] } => {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorNegocio) {
      const errores = (error.detalles as { errores?: { campo: string }[] } | undefined)?.errores ?? [];
      return { estado: error.estado, codigo: error.codigo, campos: errores.map((e) => e.campo) };
    }
    throw error;
  }
  throw new Error('No falló');
};

describe('el alcance y el permiso del dato (criterios 1 a 3)', () => {
  it('el administrador y la secretaria leen con TODO; el entrenador, con SUS_CLASES solo en R4 y en las opciones', () => {
    expect(alcanceDeAsistenciaExigido(sesion('ADMIN'), 'MENSUALIDADES')).toBe('TODO');
    expect(alcanceDeAsistenciaExigido(sesion('SECRETARIA'), 'ASISTENCIA_ALUMNO')).toBe('TODO');
    expect(alcanceDeAsistenciaExigido(sesion('ENTRENADOR'), 'ASISTENCIA_GENERAL')).toBe('SUS_CLASES');
    expect(alcanceDeAsistenciaExigido(sesion('ENTRENADOR'))).toBe('SUS_CLASES');
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('ENTRENADOR'), 'ASISTENCIA_ALUMNO'))).toMatchObject({
      estado: 403,
      codigo: 'SIN_PERMISO',
    });
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('ENTRENADOR'), 'MENSUALIDADES')).codigo).toBe('SIN_PERMISO');
  });

  it('PROPIO, un rol que no existe y quien no tiene el permiso del dato reciben 403 (falla cerrada)', () => {
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('ALUMNO'))).codigo).toBe('SIN_PERMISO');
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('ALUMNO'), 'ASISTENCIA_GENERAL')).codigo).toBe('SIN_PERMISO');
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('constructor'))).codigo).toBe('SIN_PERMISO');
    expect(falla(() => alcanceDeAsistenciaExigido(sesion('SUPERADMIN'), 'MENSUALIDADES')).codigo).toBe('SIN_PERMISO');
  });

  it('la secretaria no ve los reportes de 034b (solo con el permiso de su pantalla de origen)', () => {
    for (const reporte of ['CLASES_PARTICULARES', 'OCUPACION_AFORO', 'EXCEPCIONES', 'CIERRES_RECUPERACIONES'] as const)
      expect(falla(() => alcanceDeAsistenciaExigido(sesion('SECRETARIA'), reporte)).codigo, reporte).toBe(
        'SIN_PERMISO',
      );
    expect(alcanceDeAsistenciaExigido(sesion('ADMIN'), 'EXCEPCIONES')).toBe('TODO');
  });
});

describe('el orden: el 403 va antes que el 400 (criterio 2)', () => {
  it('el entrenador con parámetros inválidos de R5 o R7 recibe 403, y de R4, 400', () => {
    expect(
      falla(() => resolverConsultaDeAsistencia('ASISTENCIA_ALUMNO', sesion('ENTRENADOR'), { desde: 'basura' }, AHORA))
        .estado,
    ).toBe(403);
    expect(
      falla(() => resolverConsultaDeAsistencia('MENSUALIDADES', sesion('ENTRENADOR'), { mes: 'basura' }, AHORA)).estado,
    ).toBe(403);
    expect(
      falla(() =>
        resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ENTRENADOR'), { nivel: 'EXPERTO' }, AHORA),
      ),
    ).toMatchObject({ estado: 400, campos: ['nivel'] });
  });

  it('un parámetro de más, uno repetido o academiaId son un 400', () => {
    const crudas: Record<string, string | string[]>[] = [
      { academiaId: OTRO },
      { x: '1' },
      { desde: ['2026-11-01', '2026-11-02'] },
    ];
    for (const cruda of crudas) {
      expect(
        falla(() => resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ADMIN'), cruda, AHORA)).codigo,
      ).toBe('SOLICITUD_INVALIDA');
    }
    expect(falla(() => resolverOpcionesDeAsistencia(sesion('ADMIN'), { desde: '2026-11-01' })).estado).toBe(400);
  });
});

describe('R4: el entrenador solo ve sus clases (criterio 7)', () => {
  it('su propio id, en cualquier combinación de mayúsculas, es lo mismo que no filtrar; cualquier otro es 403 antes de leer', () => {
    const sinFiltro = resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ENTRENADOR'), {}, AHORA);
    const propio = resolverConsultaDeAsistencia(
      'ASISTENCIA_GENERAL',
      sesion('ENTRENADOR'),
      { entrenadorId: ID.toUpperCase() },
      AHORA,
    );

    expect(propio).toEqual(sinFiltro);
    expect(sinFiltro).toMatchObject({ alcance: 'SUS_CLASES', usuarioId: ID, filtros: {} });
    for (const ajeno of [OTRO, OTRO.toUpperCase()])
      expect(
        falla(() =>
          resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ENTRENADOR'), { entrenadorId: ajeno }, AHORA),
        ),
      ).toMatchObject({ estado: 403, codigo: 'SIN_PERMISO' });
  });

  it('el administrador sí filtra por entrenador, con el id en minúsculas', () => {
    const consulta = resolverConsultaDeAsistencia(
      'ASISTENCIA_GENERAL',
      sesion('ADMIN'),
      { entrenadorId: OTRO.toUpperCase(), claseId: ID.toUpperCase() },
      AHORA,
    );

    expect(consulta).toMatchObject({ alcance: 'TODO', filtros: { entrenadorId: OTRO, claseId: ID } });
  });
});

describe('el periodo de cada reporte con el reloj de Lima (criterio 11)', () => {
  it('R4: del día 1 del mes a hoy; R5: el mes de hoy; R7: el mes de hoy', () => {
    expect(resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ADMIN'), {}, AHORA)).toMatchObject({
      desde: '2026-11-01',
      hasta: '2026-11-11',
    });
    expect(resolverConsultaDeAsistencia('ASISTENCIA_ALUMNO', sesion('ADMIN'), { alumnoId: ID }, AHORA)).toMatchObject({
      desde: '2026-11',
      hasta: '2026-11',
      alumnoId: ID,
    });
    expect(resolverConsultaDeAsistencia('MENSUALIDADES', sesion('ADMIN'), {}, AHORA)).toMatchObject({
      desde: '2026-11',
      hasta: '2026-11',
    });
  });

  it('a las 19:55 del 31/12 de Lima (00:55 UTC del 01/01) hoy sigue siendo el 31/12 y M es diciembre; a las 00:00 del 01/01 de Lima, enero', () => {
    const noche = new Date('2027-01-01T00:55:00Z');
    const medianoche = new Date('2027-01-01T05:00:00Z');

    expect(resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ADMIN'), {}, noche)).toMatchObject({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
    expect(resolverConsultaDeAsistencia('MENSUALIDADES', sesion('ADMIN'), {}, noche)).toMatchObject({
      desde: '2026-12',
    });
    expect(resolverConsultaDeAsistencia('MENSUALIDADES', sesion('ADMIN'), {}, medianoche)).toMatchObject({
      desde: '2027-01',
    });
  });

  it('un mes de R7 posterior a M es un 400 en mes; un hasta de R4 futuro, en hasta; 13 meses de R5, en desde', () => {
    expect(
      falla(() => resolverConsultaDeAsistencia('MENSUALIDADES', sesion('ADMIN'), { mes: '2026-12' }, AHORA)),
    ).toMatchObject({
      estado: 400,
      campos: ['mes'],
    });
    expect(
      falla(() => resolverConsultaDeAsistencia('ASISTENCIA_GENERAL', sesion('ADMIN'), { hasta: '2026-11-12' }, AHORA))
        .campos,
    ).toEqual(['hasta']);
    expect(
      falla(() =>
        resolverConsultaDeAsistencia(
          'ASISTENCIA_ALUMNO',
          sesion('ADMIN'),
          { alumnoId: ID, desde: '2025-11', hasta: '2026-11' },
          AHORA,
        ),
      ).campos,
    ).toEqual(['desde']);
  });
});
