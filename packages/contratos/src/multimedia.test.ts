import { describe, expect, it } from 'vitest';
import {
  borrarMultimediaSchema,
  consentimientoImagenSchema,
  miMultimediaSchema,
  MULTIMEDIA_LADO_GUARDADO,
  MULTIMEDIA_LADO_MINIATURA,
  MULTIMEDIA_MAXIMO_POR_MES,
  MULTIMEDIA_SUBIDA_VENCE_MINUTOS,
  multimediaDelAlumnoSchema,
  multimediaSchema,
  registrarConsentimientoImagenSchema,
  respuestaConsentimientoImagenSchema,
  respuestaMultimediaSchema,
  TIPOS_MULTIMEDIA,
} from './index';

// Spec 014, criterio 27 (prueba obligatoria): las constantes y los contratos de las fotos, el consentimiento de imagen y la galería.

const ID = '5b5c1b0e-0d39-4c43-9d9a-0b3f7f4a6a11';
const foto = (sobre: Record<string, unknown> = {}) => ({
  id: ID,
  mes: '2026-11',
  tipo: 'FOTO',
  ancho: 1600,
  alto: 1067,
  subidaEn: '2026-11-15T15:00:00.000Z',
  subidoPor: { nombres: 'Elena', apellidos: 'Ríos' },
  ...sobre,
});

describe('constantes de multimedia', () => {
  it('traen los valores de la spec', () => {
    expect(MULTIMEDIA_MAXIMO_POR_MES).toBe(20);
    expect(MULTIMEDIA_LADO_GUARDADO).toBe(1600);
    expect(MULTIMEDIA_LADO_MINIATURA).toBe(400);
    expect(MULTIMEDIA_SUBIDA_VENCE_MINUTOS).toBe(15);
    expect([...TIPOS_MULTIMEDIA]).toEqual(['FOTO']);
  });
});

describe('multimediaSchema', () => {
  it('acepta una foto con la forma del contrato', () => {
    expect(multimediaSchema.parse(foto())).toEqual(foto());
  });

  it.each([
    ['archivoClave', 'academias/x/alumnos/y/multimedia/foto-z.jpg'],
    ['miniaturaClave', 'academias/x/alumnos/y/multimedia/miniatura-z.jpg'],
    ['estado', 'VISIBLE'],
    ['subidoPorId', ID],
    ['alumnoId', ID],
  ])('rechaza una clave de más: %s', (clave, valor) => {
    expect(multimediaSchema.safeParse(foto({ [clave]: valor })).success).toBe(false);
  });

  it('rechaza una clave de más dentro de quien subió (id, DNI o correo)', () => {
    expect(
      multimediaSchema.safeParse(foto({ subidoPor: { nombres: 'E', apellidos: 'R', dni: '12345678' } })).success,
    ).toBe(false);
  });

  it.each([
    ['un mes mal escrito', { mes: '2026-13' }],
    ['un tipo que no existe', { tipo: 'VIDEO' }],
    ['un ancho de más de 1 600', { ancho: 1601 }],
    ['un alto de 0', { alto: 0 }],
    ['un id que no es UUID', { id: 'no-es-uuid' }],
    ['una fecha que no es ISO', { subidaEn: '15/11/2026' }],
  ])('rechaza %s', (_nombre, sobre) => {
    expect(multimediaSchema.safeParse(foto(sobre)).success).toBe(false);
  });
});

describe('respuestas de las lecturas', () => {
  it('respuestaMultimediaSchema lleva solo `multimedia`', () => {
    expect(respuestaMultimediaSchema.safeParse({ multimedia: foto() }).success).toBe(true);
    expect(respuestaMultimediaSchema.safeParse({ multimedia: foto(), extra: 1 }).success).toBe(false);
  });

  it('multimediaDelAlumnoSchema acepta la lista y rechaza una clave de más en cualquier nivel', () => {
    const lista = {
      mesEnCurso: '2026-11',
      alumno: { id: ID, nombres: 'Ana', apellidos: 'Pérez' },
      consentimientoImagen: true,
      subidasDelMes: { usadas: 1, maximo: 20 },
      // La 041b suma `estado` y `motivoRechazo` a cada foto de la lista del personal y del entrenador.
      multimedia: [foto({ estado: 'VISIBLE', motivoRechazo: null })],
    };
    expect(multimediaDelAlumnoSchema.safeParse(lista).success).toBe(true);
    expect(multimediaDelAlumnoSchema.safeParse({ ...lista, dni: '1' }).success).toBe(false);
    expect(
      multimediaDelAlumnoSchema.safeParse({ ...lista, alumno: { ...lista.alumno, dni: '12345678' } }).success,
    ).toBe(false);
    expect(multimediaDelAlumnoSchema.safeParse({ ...lista, multimedia: [foto()] }).success).toBe(false);
    for (const estado of ['SUBIENDO', 'ELIMINADA', 'DESCARTADA']) {
      const conEstado = [foto({ estado, motivoRechazo: null })];
      expect(multimediaDelAlumnoSchema.safeParse({ ...lista, multimedia: conEstado }).success).toBe(false);
    }
  });

  it('miMultimediaSchema no lleva `subidasDelMes`', () => {
    expect(miMultimediaSchema.safeParse({ consentimientoImagen: false, multimedia: [] }).success).toBe(true);
    expect(
      miMultimediaSchema.safeParse({
        consentimientoImagen: false,
        multimedia: [],
        subidasDelMes: { usadas: 0, maximo: 20 },
      }).success,
    ).toBe(false);
  });
});

describe('consentimiento de imagen', () => {
  const vigente = {
    aceptado: true,
    otorgadoPor: 'APODERADO',
    origen: 'RECEPCION',
    registradoEn: '2026-11-15T15:00:00.000Z',
  };

  it('consentimientoImagenSchema acepta un vigente o null y rechaza IP, versión o quién lo registró', () => {
    expect(consentimientoImagenSchema.safeParse({ esMenor: true, vigente }).success).toBe(true);
    expect(consentimientoImagenSchema.safeParse({ esMenor: false, vigente: null }).success).toBe(true);
    for (const extra of [{ ip: '203.0.113.7' }, { version: 'v1' }, { registradoPor: ID }]) {
      expect(consentimientoImagenSchema.safeParse({ esMenor: true, vigente: { ...vigente, ...extra } }).success).toBe(
        false,
      );
    }
    expect(
      consentimientoImagenSchema.safeParse({ esMenor: true, vigente: { ...vigente, origen: 'OTRO' } }).success,
    ).toBe(false);
  });

  it('registrarConsentimientoImagenSchema pide solo `aceptado` booleano y rechaza `alumnoId`', () => {
    expect(registrarConsentimientoImagenSchema.safeParse({ aceptado: true }).success).toBe(true);
    expect(registrarConsentimientoImagenSchema.safeParse({ aceptado: false }).success).toBe(true);
    expect(registrarConsentimientoImagenSchema.safeParse({ aceptado: 'si' }).success).toBe(false);
    expect(registrarConsentimientoImagenSchema.safeParse({}).success).toBe(false);
    expect(registrarConsentimientoImagenSchema.safeParse({ aceptado: true, alumnoId: ID }).success).toBe(false);
    expect(registrarConsentimientoImagenSchema.safeParse({ aceptado: true, version: 'v1' }).success).toBe(false);
  });

  it('respuestaConsentimientoImagenSchema lleva `vigente`, que puede ser null', () => {
    expect(respuestaConsentimientoImagenSchema.safeParse({ vigente: null }).success).toBe(true);
    expect(respuestaConsentimientoImagenSchema.safeParse({ vigente }).success).toBe(true);
    expect(respuestaConsentimientoImagenSchema.safeParse({ vigente, esMenor: true }).success).toBe(false);
  });
});

describe('borrarMultimediaSchema', () => {
  it('acepta {} y rechaza cualquier clave', () => {
    expect(borrarMultimediaSchema.safeParse({}).success).toBe(true);
    expect(borrarMultimediaSchema.safeParse({ motivo: 'x' }).success).toBe(false);
  });
});
