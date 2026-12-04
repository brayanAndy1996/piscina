import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  asistenciaDeClaseParticularSchema,
  misClasesParticularesSchema,
  registrarAsistenciaParticularSchema,
  respuestaAsistenciaParticularSchema,
  respuestaClasesPorRegistrarSchema,
  TOPE_DE_CLASES_POR_REGISTRAR,
} from './index';

const camposConError = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.error?.issues.map((issue) => String(issue.path[0])) ?? [];

const miClase = (sobre: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  fecha: '2026-12-15',
  horaInicio: '10:00',
  horaFin: '11:00',
  estado: 'PAGADA',
  alumno: { nombres: 'Valeria', apellidos: 'Mendoza', edad: 9, nivel: 'BASICO', avisoMedico: false },
  ...sobre,
});

describe('contratos de la sesión de la clase particular (spec 016b, criterio 37)', () => {
  describe('registrarAsistenciaParticularSchema', () => {
    it('acepta solo la clave (durante la clase, un clic)', () => {
      expect(registrarAsistenciaParticularSchema.safeParse({ claveIdempotencia: randomUUID() }).success).toBe(true);
    });

    it('acepta la hora de llegada y el motivo (registro posterior) y recorta el motivo', () => {
      const resultado = registrarAsistenciaParticularSchema.parse({
        claveIdempotencia: randomUUID(),
        horaLlegada: '19:30',
        motivo: '  La secretaria no estaba  ',
      });

      expect(resultado.motivo).toBe('La secretaria no estaba');
      expect(resultado.horaLlegada).toBe('19:30');
    });

    it.each([
      ['sin la clave', { claveIdempotencia: undefined }, 'claveIdempotencia'],
      ['con una clave que no es UUID', { claveIdempotencia: 'no-es-un-uuid' }, 'claveIdempotencia'],
      ['con la hora con segundos', { horaLlegada: '19:05:30' }, 'horaLlegada'],
      ['con la hora fuera del día', { horaLlegada: '25:00' }, 'horaLlegada'],
      ['con la hora sin cero a la izquierda', { horaLlegada: '7:5' }, 'horaLlegada'],
      ['con la hora como número', { horaLlegada: 1930 }, 'horaLlegada'],
      ['con un motivo de 2 caracteres', { motivo: 'ab' }, 'motivo'],
      ['con un motivo de 201 caracteres', { motivo: 'm'.repeat(201) }, 'motivo'],
      ['con un motivo que no es texto', { motivo: 12 }, 'motivo'],
    ])('%s se rechaza', (_nombre, sobre, campo) => {
      const resultado = registrarAsistenciaParticularSchema.safeParse({ claveIdempotencia: randomUUID(), ...sobre });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain(campo);
    });

    it.each([
      ['la persona (alumnoId)', { alumnoId: randomUUID() }],
      ['el estado de llegada', { estadoLlegada: 'PUNTUAL' }],
      ['el tipo', { tipo: 'NORMAL' }],
      ['la academia', { academiaId: randomUUID() }],
    ])('es estricto: una clave de más (%s) se rechaza', (_nombre, sobre) => {
      expect(registrarAsistenciaParticularSchema.safeParse({ claveIdempotencia: randomUUID(), ...sobre }).success).toBe(
        false,
      );
    });
  });

  describe('la respuesta del registro', () => {
    const asistencia = {
      fecha: '2026-12-01',
      horaLlegada: '19:05',
      estadoLlegada: 'PUNTUAL',
      registroPosterior: false,
    };

    it('la asistencia lleva exactamente cuatro claves', () => {
      expect(asistenciaDeClaseParticularSchema.safeParse(asistencia).success).toBe(true);
      expect(asistenciaDeClaseParticularSchema.safeParse({ ...asistencia, id: randomUUID() }).success).toBe(false);
      expect(asistenciaDeClaseParticularSchema.safeParse({ ...asistencia, estadoLlegada: 'AUSENTE' }).success).toBe(
        false,
      );
    });

    it('la respuesta lleva la clase y la asistencia, y nada más', () => {
      expect(respuestaAsistenciaParticularSchema.safeParse({ asistencia }).success).toBe(false);
      expect(
        respuestaAsistenciaParticularSchema.safeParse({ asistencia, claseParticular: { id: randomUUID() } }).success,
      ).toBe(false);
    });
  });

  describe('por registrar', () => {
    it('la lista y «hay más» son obligatorios y no pasan del tope', () => {
      expect(respuestaClasesPorRegistrarSchema.safeParse({ clasesParticulares: [], hayMas: false }).success).toBe(true);
      expect(respuestaClasesPorRegistrarSchema.safeParse({ clasesParticulares: [] }).success).toBe(false);
      expect(TOPE_DE_CLASES_POR_REGISTRAR).toBe(200);
    });
  });

  describe('misClasesParticularesSchema (criterio 36)', () => {
    it('acepta la lista vacía y las clases autorizadas, pagadas o realizadas', () => {
      expect(misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [] }).success).toBe(true);
      for (const estado of ['AUTORIZADA', 'PAGADA', 'REALIZADA']) {
        expect(
          misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [miClase({ estado })] })
            .success,
          estado,
        ).toBe(true);
      }
    });

    it.each(['CREADA', 'CANCELADA'])('una clase %s no es del panel del entrenador', (estado) => {
      expect(
        misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [miClase({ estado })] }).success,
      ).toBe(false);
    });

    it.each([
      ['el precio', { precio: '50.00' }],
      ['el pago', { ultimoPago: null }],
      ['el id de la persona', { alumnoId: randomUUID() }],
      ['el entrenador', { entrenador: { id: randomUUID() } }],
      ['la clave de idempotencia', { claveIdempotencia: randomUUID() }],
    ])('una clave de más en la clase (%s) se rechaza', (_nombre, sobre) => {
      expect(
        misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [miClase(sobre)] }).success,
      ).toBe(false);
    });

    it.each([
      ['el DNI', { dni: '12345678' }],
      ['el teléfono', { telefono: '999' }],
      ['el id', { id: randomUUID() }],
      ['la ficha médica', { alergias: 'polen' }],
    ])('una clave de más en la persona (%s) se rechaza', (_nombre, sobre) => {
      const alumno = {
        nombres: 'Valeria',
        apellidos: 'Mendoza',
        edad: 9,
        nivel: 'BASICO',
        avisoMedico: false,
        ...sobre,
      };

      expect(
        misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [miClase({ alumno })] }).success,
      ).toBe(false);
    });

    it('el aviso médico es un booleano', () => {
      const alumno = { nombres: 'Valeria', apellidos: 'Mendoza', edad: 9, nivel: 'BASICO', avisoMedico: 'polen' };

      expect(
        misClasesParticularesSchema.safeParse({ hoy: '2026-12-03', clasesParticulares: [miClase({ alumno })] }).success,
      ).toBe(false);
    });
  });
});
