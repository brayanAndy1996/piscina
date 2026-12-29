// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las particulares van de 06:00 a 21:00 (antes de 08:00 a 20:00).
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  actualizarClaseParticularSchema,
  cancelarClaseParticularSchema,
  claseParticularSchema,
  crearClaseParticularSchema,
  esHorarioDeClaseParticularPermitido,
  ESTADOS_CLASE_PARTICULAR,
  horaFinDeClaseParticular,
  horarioClaseParticularSchema,
  pagoPendienteSchema,
  precioClaseParticularSchema,
  reprogramarClaseParticularSchema,
  respuestaCobroClaseParticularSchema,
  ticketSchema,
  LEYENDA_TICKET,
} from './index';

const alta = () => ({
  claveIdempotencia: randomUUID(),
  alumnoId: randomUUID(),
  entrenadorId: randomUUID(),
  fecha: '2026-12-15',
  horaInicio: '10:00',
  duracionMinutos: 60,
  precio: '50',
});

const camposConError = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.error?.issues.map((issue) => String(issue.path[0])) ?? [];

describe('contratos de las clases particulares (spec 016, criterio 37)', () => {
  it('los cinco estados de la sección 8.8', () => {
    expect([...ESTADOS_CLASE_PARTICULAR]).toEqual(['CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA']);
  });

  describe('el precio', () => {
    it.each(['1', '50', '99999'])('%s se acepta', (precio) => {
      expect(precioClaseParticularSchema.safeParse(precio).success).toBe(true);
    });

    it.each(['0', '100000', '50.50', '50.00', '050', '-5', '', ' 50', 'cincuenta'])('%s se rechaza', (precio) => {
      expect(precioClaseParticularSchema.safeParse(precio).success).toBe(false);
    });

    it('un número JSON no vale: el precio viaja como texto', () => {
      expect(precioClaseParticularSchema.safeParse(50).success).toBe(false);
    });
  });

  describe('el horario permitido (DR-4)', () => {
    it.each([
      ['08:00', 30],
      ['19:30', 30],
      ['19:00', 60],
      ['18:00', 120],
      ['06:00', 60],
      ['07:45', 60],
      ['20:00', 60],
      ['20:30', 30],
    ])('%s con %i minutos se acepta', (hora, duracion) => {
      expect(horarioClaseParticularSchema.safeParse({ horaInicio: hora, duracionMinutos: duracion }).success).toBe(
        true,
      );
      expect(esHorarioDeClaseParticularPermitido(hora, duracion)).toBe(true);
    });

    it.each([
      ['20:15', 60, 'duracionMinutos'],
      ['05:45', 60, 'horaInicio'],
      ['10:10', 60, 'horaInicio'],
      ['10:00:00', 60, 'horaInicio'],
      ['10:00', 135, 'duracionMinutos'],
      ['10:00', 50, 'duracionMinutos'],
    ])('%s con %i minutos se rechaza, con el error en %s', (hora, duracion, campo) => {
      const resultado = horarioClaseParticularSchema.safeParse({ horaInicio: hora, duracionMinutos: duracion });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain(campo);
    });

    it('la hora de fin es la de inicio más la duración', () => {
      expect(horaFinDeClaseParticular('19:00', 60)).toBe('20:00');
      expect(() => horaFinDeClaseParticular('7:00', 60)).toThrow(RangeError);
    });
  });

  describe('crearClaseParticularSchema', () => {
    it('acepta un alta completa y pone la duración en 60 y autorizar en false por omisión', () => {
      const sinDuracion: Record<string, unknown> = alta();
      delete sinDuracion['duracionMinutos'];

      const resultado = crearClaseParticularSchema.parse(sinDuracion);

      expect(resultado.duracionMinutos).toBe(60);
      expect(resultado.autorizar).toBe(false);
    });

    it('es estricto: la academia, el estado, quién la crea y un código de descuento son campos de más', () => {
      for (const extra of [
        { academiaId: randomUUID() },
        { estado: 'AUTORIZADA' },
        { creadoPor: randomUUID() },
        { codigoDescuento: 'VERANO10' },
      ]) {
        expect(crearClaseParticularSchema.safeParse({ ...alta(), ...extra }).success).toBe(false);
      }
    });

    it.each([
      ['precio', { precio: '0' }],
      ['fecha', { fecha: '15/12/2026' }],
      ['horaInicio', { horaInicio: '9:00' }],
      ['duracionMinutos', { duracionMinutos: 60.5 }],
      ['claveIdempotencia', { claveIdempotencia: 'abc' }],
      ['alumnoId', { alumnoId: '12345678' }],
      ['autorizar', { autorizar: 'si' }],
    ])('un %s inválido responde en ese campo', (campo, cambio) => {
      const resultado = crearClaseParticularSchema.safeParse({ ...alta(), ...cambio });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain(campo);
    });

    it('una clase que termina después de las 21:00 se rechaza', () => {
      const resultado = crearClaseParticularSchema.safeParse({ ...alta(), horaInicio: '20:15', duracionMinutos: 60 });

      expect(resultado.success).toBe(false);
    });
  });

  describe('actualizarClaseParticularSchema', () => {
    it('todos los campos son opcionales, pero no la clave ni autorizar', () => {
      expect(actualizarClaseParticularSchema.safeParse({ precio: '60' }).success).toBe(true);
      expect(actualizarClaseParticularSchema.safeParse({ precio: '60', autorizar: true }).success).toBe(false);
      expect(actualizarClaseParticularSchema.safeParse({ claveIdempotencia: randomUUID() }).success).toBe(false);
    });
  });

  describe('reprogramarClaseParticularSchema y cancelarClaseParticularSchema', () => {
    const reprogramacion = () => ({
      fecha: '2026-12-17',
      horaInicio: '16:15',
      duracionMinutos: 90,
      entrenadorId: randomUUID(),
      motivo: 'La persona pidió otro horario',
    });

    it('la reprogramación pide los cinco campos y no admite el precio ni la persona', () => {
      expect(reprogramarClaseParticularSchema.safeParse(reprogramacion()).success).toBe(true);
      for (const campo of Object.keys(reprogramacion())) {
        expect(reprogramarClaseParticularSchema.safeParse({ ...reprogramacion(), [campo]: undefined }).success).toBe(
          false,
        );
      }
      expect(reprogramarClaseParticularSchema.safeParse({ ...reprogramacion(), precio: '10' }).success).toBe(false);
      expect(reprogramarClaseParticularSchema.safeParse({ ...reprogramacion(), alumnoId: randomUUID() }).success).toBe(
        false,
      );
    });

    it('el motivo es de 3 a 200 caracteres visibles y se recorta', () => {
      expect(cancelarClaseParticularSchema.parse({ motivo: '  abc  ' })).toEqual({ motivo: 'abc' });
      expect(cancelarClaseParticularSchema.safeParse({ motivo: 'ab' }).success).toBe(false);
      expect(cancelarClaseParticularSchema.safeParse({ motivo: '      ' }).success).toBe(false);
      expect(cancelarClaseParticularSchema.safeParse({ motivo: 'm'.repeat(200) }).success).toBe(true);
      expect(cancelarClaseParticularSchema.safeParse({ motivo: 'm'.repeat(201) }).success).toBe(false);
    });
  });

  describe('lo que responde la API', () => {
    const clase = () => ({
      id: randomUUID(),
      alumno: { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', estado: 'CLIENTE' as const },
      entrenador: { id: randomUUID(), nombres: 'Carlos', apellidos: 'Ríos' },
      fecha: '2026-12-15',
      horaInicio: '10:00',
      horaFin: '11:00',
      duracionMinutos: 60,
      precio: '50.00',
      estado: 'AUTORIZADA' as const,
      ultimoPago: null,
      creadaEn: '2026-11-10T15:00:00.000Z',
      autorizadaEn: '2026-11-10T16:00:00.000Z',
      cancelacion: null,
    });

    it('claseParticularSchema es estricto y no lleva el DNI', () => {
      expect(claseParticularSchema.safeParse(clase()).success).toBe(true);
      expect(claseParticularSchema.safeParse({ ...clase(), dni: '12345678' }).success).toBe(false);
      expect(claseParticularSchema.safeParse({ ...clase(), precio: '50' }).success).toBe(false);
    });

    it('la respuesta del cobro es { pago, claseParticular }', () => {
      const pago = {
        id: randomUUID(),
        estado: 'CONFIRMADO',
        metodo: 'EFECTIVO',
        concepto: 'CLASE_PARTICULAR',
        monto: '50.00',
        registradoEn: '2026-11-11T15:00:00.000Z',
        verificadoEn: '2026-11-11T15:00:00.000Z',
        numeroOperacion: null,
        fechaOperacion: null,
        motivoRechazo: null,
        numeroTicket: 1,
      };

      expect(respuestaCobroClaseParticularSchema.safeParse({ pago, claseParticular: clase() }).success).toBe(true);
      expect(respuestaCobroClaseParticularSchema.safeParse({ pago }).success).toBe(false);
    });
  });

  describe('la bandeja y el ticket (pagos.ts)', () => {
    const pendiente = () => ({
      id: randomUUID(),
      metodo: 'YAPE' as const,
      monto: '50.00',
      numeroOperacion: '123',
      fechaOperacion: '2026-11-10',
      enviadoEn: '2026-11-11T14:40:00.000Z',
      solicitud: null,
      cliente: { nombres: 'Rocío', apellidos: 'Vega Díaz', dni: '12345678' },
      periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
      mesTerminado: false,
    });
    const delaClase = () => ({
      id: randomUUID(),
      fecha: '2026-12-15',
      horaInicio: '10:00',
      horaFin: '11:00',
      entrenador: { nombres: 'Carlos', apellidos: 'Ríos' },
    });

    it('el pago pendiente de una clase suma claseParticular, que es opcional y estricta', () => {
      expect(pagoPendienteSchema.safeParse(pendiente()).success).toBe(true);
      expect(pagoPendienteSchema.safeParse({ ...pendiente(), claseParticular: delaClase() }).success).toBe(true);
      expect(
        pagoPendienteSchema.safeParse({ ...pendiente(), claseParticular: { ...delaClase(), precio: '50.00' } }).success,
      ).toBe(false);
    });

    const ticket = (extra: Record<string, unknown>) => ({
      academia: { nombre: 'Delfines', telefono: null },
      numero: 1,
      fechaHora: '2026-11-11T15:00:00.000Z',
      alumno: { nombres: 'Rocío', apellidos: 'Vega Díaz' },
      metodo: 'EFECTIVO' as const,
      numeroOperacion: null,
      monto: '50.00',
      cobradoPor: { nombres: 'Ana', apellidos: 'Soto' },
      leyenda: LEYENDA_TICKET,
      ...extra,
    });

    it('el ticket de una clase lleva claseParticular y no plan ni mes; el de una mensualidad, al revés', () => {
      const clase = {
        fecha: '2026-12-15',
        horaInicio: '10:00',
        horaFin: '11:00',
        entrenador: { nombres: 'Carlos', apellidos: 'Ríos' },
      };

      expect(ticketSchema.safeParse(ticket({ concepto: 'CLASE_PARTICULAR', claseParticular: clase })).success).toBe(
        true,
      );
      expect(ticketSchema.safeParse(ticket({ concepto: 'CLASE_PARTICULAR' })).success).toBe(false);
      expect(
        ticketSchema.safeParse(
          ticket({
            concepto: 'CLASE_PARTICULAR',
            claseParticular: clase,
            plan: { nombre: 'Plan' },
            periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
          }),
        ).success,
      ).toBe(false);
      expect(
        ticketSchema.safeParse(
          ticket({
            concepto: 'MENSUALIDAD',
            plan: { nombre: 'Plan' },
            periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
          }),
        ).success,
      ).toBe(true);
      expect(ticketSchema.safeParse(ticket({ concepto: 'MENSUALIDAD' })).success).toBe(false);
      expect(
        ticketSchema.safeParse(
          ticket({
            concepto: 'MENSUALIDAD',
            plan: { nombre: 'Plan' },
            periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
            claseParticular: clase,
          }),
        ).success,
      ).toBe(false);
    });
  });
});
