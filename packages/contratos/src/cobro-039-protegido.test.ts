// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`.
// Actualizada por la 039c (spec 039-cobro, criterios 29, 30 y 37; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): los cuerpos piden `meses` y el formulario trae `mesEnCurso` y `horas[].mesesSinCupo`.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cotizacionSchema, cotizarInscripcionSchema, enviarInscripcionSchema, TIPOS_SANGRE } from './inscripcion';
import {
  cotizarRenovacionSchema,
  DATOS_RENOVACION_LARGO_MAXIMO,
  datosRenovacionComprobanteSchema,
  renovarEnEfectivoSchema,
} from './mensualidades';
import { VERSION_CONSENTIMIENTOS } from './consentimientos';

// Criterios 4, 7 y 10 (críticos; D-43 puntos 10, 11 y 13) en los contratos: la cotización no trae `esProporcional`, ningún cuerpo admite `codigoDescuento` y la renovación admite `ajuste: { montoAjustado, motivo }` opcional, con las reglas del
// ajuste de una solicitud (entero de 1 a 99999 y motivo de 3 a 200 caracteres). La cabecera del comprobante admite 4096 bytes (plan 1).

const horario = [{ diaSemana: 1, horaInicio: '18:00' }];
const renovacion = { mes: '2026-12', meses: 1, planId: randomUUID(), horario };
const efectivo = { claveIdempotencia: randomUUID(), ...renovacion, montoMostrado: '180.00' };
const comprobante = {
  claveIdempotencia: randomUUID(),
  ...renovacion,
  metodo: 'YAPE',
  numeroOperacion: '123456',
  monto: '180.00',
  fechaOperacion: '2026-11-27',
};
const envio = {
  claveIdempotencia: randomUUID(),
  alumno: {
    nombres: 'Camila',
    apellidos: 'Quispe Rojas',
    dni: '45678912',
    fechaNacimiento: '1995-05-20',
    telefono: '987654321',
    nivel: 'BASICO',
  },
  fichaMedica: { tipoSangre: TIPOS_SANGRE[0], contactoEmergencia: { nombre: 'Rosa Quispe', telefono: '912345678' } },
  inscripcion: { planId: randomUUID(), horario, mes: '2026-12', meses: 1, montoMostrado: '180.00' },
  consentimientos: { version: VERSION_CONSENTIMIENTOS, datosPersonales: true, deslinde: true },
};
const AJUSTE = { montoAjustado: '180', motivo: 'Rebaja por hermanos' };

describe('039: contratos sin códigos ni cobro proporcional', () => {
  const COTIZACION = {
    periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
    fechaInicio: '2026-12-29',
    fechaFin: '2026-12-31',
    clasesRestantes: 1,
    clasesTotales: 12,
    clasesPorMes: 12,
    precioPlan: '100.00',
    monto: '100.00',
  };

  it('la cotización es la del precio fijo: sin `esProporcional`', () => {
    expect(cotizacionSchema.safeParse(COTIZACION).success).toBe(true);
    expect(cotizacionSchema.safeParse({ ...COTIZACION, esProporcional: false }).success).toBe(false);
  });

  it.each([
    [
      'la cotización de la inscripción',
      cotizarInscripcionSchema,
      { planId: randomUUID(), nivel: 'BASICO', horario, mes: '2026-12', meses: 1 },
    ],
    ['la cotización de la renovación', cotizarRenovacionSchema, renovacion],
    ['la renovación en efectivo', renovarEnEfectivoSchema, efectivo],
    ['los datos del comprobante', datosRenovacionComprobanteSchema, comprobante],
  ])('%s no admite `codigoDescuento`', (_nombre, esquema, cuerpo) => {
    expect(esquema.safeParse(cuerpo).success, 'sin el código es válido').toBe(true);
    expect(esquema.safeParse({ ...cuerpo, codigoDescuento: 'VERANO10' }).success).toBe(false);
  });

  it('el envío de la inscripción no admite `codigoDescuento`', () => {
    expect(enviarInscripcionSchema.safeParse(envio).error?.issues, 'sin el código es válido').toBeUndefined();
    expect(
      enviarInscripcionSchema.safeParse({
        ...envio,
        inscripcion: { ...envio.inscripcion, codigoDescuento: 'VERANO10' },
      }).success,
    ).toBe(false);
  });
});

describe('039: el ajuste en la renovación', () => {
  const VIAS = [
    ['efectivo', renovarEnEfectivoSchema, efectivo],
    ['comprobante', datosRenovacionComprobanteSchema, comprobante],
  ] as const;

  it.each(VIAS)('%s: `ajuste` es opcional y se acepta con monto entero y motivo', (_nombre, esquema, cuerpo) => {
    expect(esquema.safeParse(cuerpo).success).toBe(true);
    expect(esquema.safeParse({ ...cuerpo, ajuste: AJUSTE }).success).toBe(true);
    for (const montoAjustado of ['1', '99999']) {
      expect(esquema.safeParse({ ...cuerpo, ajuste: { ...AJUSTE, montoAjustado } }).success, montoAjustado).toBe(true);
    }
    for (const motivo of ['abc', 'a'.repeat(200)]) {
      expect(esquema.safeParse({ ...cuerpo, ajuste: { ...AJUSTE, motivo } }).success, motivo).toBe(true);
    }
  });

  it.each([
    ['sin motivo', { montoAjustado: '180' }],
    ['sin monto', { motivo: AJUSTE.motivo }],
    ['con el monto 0', { ...AJUSTE, montoAjustado: '0' }],
    ['con el monto 100000', { ...AJUSTE, montoAjustado: '100000' }],
    ['con céntimos', { ...AJUSTE, montoAjustado: '180.50' }],
    ['con el monto como número', { ...AJUSTE, montoAjustado: 180 }],
    ['con un motivo de 2 caracteres', { ...AJUSTE, motivo: 'ab' }],
    ['con un motivo de 201 caracteres', { ...AJUSTE, motivo: 'a'.repeat(201) }],
    ['con un campo de más', { ...AJUSTE, ajustadoPor: 'otra' }],
    ['nulo', null],
  ])('un ajuste %s se rechaza en las dos vías', (_nombre, ajuste) => {
    for (const [via, esquema, cuerpo] of VIAS) {
      expect(esquema.safeParse({ ...cuerpo, ajuste }).success, via).toBe(false);
    }
  });

  it('la cabecera del comprobante admite 4096 bytes', () => {
    expect(DATOS_RENOVACION_LARGO_MAXIMO).toBe(4096);
  });
});
