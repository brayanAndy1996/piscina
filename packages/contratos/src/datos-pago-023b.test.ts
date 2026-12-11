import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  actualizarConfiguracionSchema,
  CAMPOS_DATOS_DE_PAGO,
  CLAVES_CONFIGURACION,
  configuracionAcademiaSchema,
  CONFIGURACION_POR_DEFECTO,
  consultaListaSolicitudesSchema,
  datosDePagoSchema,
  pagoPendienteSchema,
  respuestaConsultaSolicitudSchema,
  respuestaInscripcionCreadaSchema,
} from './index';

// Criterio 35 de la 023b: el WhatsApp de la academia (`whatsappComprobantes`) y la búsqueda (`buscar`) en los contratos. Los valores esperados están
// escritos a mano.

describe('whatsappComprobantes en los datos de pago (criterios 24 y 35)', () => {
  it('es el séptimo dato de pago, con su clave, su tipo celular y los textos de la pantalla', () => {
    expect([...CAMPOS_DATOS_DE_PAGO]).toEqual([
      'yapeNumero',
      'yapeTitular',
      'transferenciaBanco',
      'transferenciaCuenta',
      'transferenciaCci',
      'transferenciaTitular',
      'whatsappComprobantes',
    ]);
    expect(CLAVES_CONFIGURACION.whatsappComprobantes).toEqual({
      clave: 'whatsapp_comprobantes',
      tipo: 'celular',
      porDefecto: null,
      etiqueta: 'WhatsApp de la academia para enviar comprobantes',
      unidad: '',
      ayuda: 'Celular al que la persona envía la foto del comprobante. Déjalo vacío para no mostrarlo.',
    });
  });

  it('datosDePagoSchema lo acepta opcional y lo normaliza como el celular del Yape (9 dígitos, sin espacios ni guiones)', () => {
    expect(datosDePagoSchema.parse({})).toEqual({});
    expect(datosDePagoSchema.parse({ whatsappComprobantes: '955512345' })).toEqual({
      whatsappComprobantes: '955512345',
    });
    expect(datosDePagoSchema.parse({ whatsappComprobantes: ' 955-512 345 ' })).toEqual({
      whatsappComprobantes: '955512345',
    });
  });

  it.each(['855512345', '95551234', '9555123456', 'abcdefghi', '', '+51955512345'])(
    'datosDePagoSchema rechaza %j',
    (valor) => {
      expect(datosDePagoSchema.safeParse({ whatsappComprobantes: valor }).success).toBe(false);
    },
  );

  it('configuracionAcademiaSchema lo trae solo con valor: la configuración por defecto no lo lleva', () => {
    expect(configuracionAcademiaSchema.parse(CONFIGURACION_POR_DEFECTO)).toEqual(CONFIGURACION_POR_DEFECTO);
    expect(CONFIGURACION_POR_DEFECTO).not.toHaveProperty('whatsappComprobantes');
    expect(
      configuracionAcademiaSchema.parse({ ...CONFIGURACION_POR_DEFECTO, whatsappComprobantes: '955512345' }),
    ).toEqual({ ...CONFIGURACION_POR_DEFECTO, whatsappComprobantes: '955512345' });
    expect(
      configuracionAcademiaSchema.safeParse({ ...CONFIGURACION_POR_DEFECTO, whatsappComprobantes: null }).success,
    ).toBe(false);
  });

  it('actualizarConfiguracionSchema lo guarda con valor, lo quita con null y rechaza lo inválido', () => {
    expect(actualizarConfiguracionSchema.parse({ whatsappComprobantes: '955 512 345' })).toEqual({
      whatsappComprobantes: '955512345',
    });
    expect(actualizarConfiguracionSchema.parse({ whatsappComprobantes: null })).toEqual({ whatsappComprobantes: null });
    for (const valor of ['12345', '855512345', 955512345, '']) {
      expect(actualizarConfiguracionSchema.safeParse({ whatsappComprobantes: valor }).success, String(valor)).toBe(
        false,
      );
    }
  });

  it('la consulta del seguimiento lo lleva dentro de academia.datosDePago (el esquema de la academia lo acepta y lo valida)', () => {
    const academiaSchema = respuestaConsultaSolicitudSchema.shape.academia;

    expect(
      academiaSchema.parse({ nombre: 'Delfines', telefono: null, datosDePago: { whatsappComprobantes: '955512345' } }),
    ).toEqual({ nombre: 'Delfines', telefono: null, datosDePago: { whatsappComprobantes: '955512345' } });
    expect(academiaSchema.parse({ nombre: 'Delfines', telefono: null })).toEqual({
      nombre: 'Delfines',
      telefono: null,
    });
    expect(
      academiaSchema.safeParse({ nombre: 'Delfines', telefono: null, datosDePago: { whatsappComprobantes: 'x' } })
        .success,
    ).toBe(false);
  });

  it('no cambian respuestaInscripcionCreadaSchema ni pagoPendienteSchema: siguen sin datos de pago ni de quién lo registró', () => {
    expect(
      respuestaInscripcionCreadaSchema.safeParse({ codigo: 'AQ-7K3M9P', whatsappComprobantes: '955512345' }).success,
    ).toBe(false);
    expect(pagoPendienteSchema.safeParse({ whatsappComprobantes: '955512345' }).success).toBe(false);
  });
});

describe('consultaListaSolicitudesSchema: buscar (criterios 32 y 35)', () => {
  const parse = (consulta: Record<string, unknown>) => consultaListaSolicitudesSchema.safeParse(consulta);

  it('ausente, undefined, vacío o solo espacios: no filtra y la clave no aparece', () => {
    for (const consulta of [{}, { buscar: undefined }, { buscar: '' }, { buscar: '   ' }]) {
      const resultado = parse(consulta);
      expect(resultado.success, JSON.stringify(consulta)).toBe(true);
      expect(resultado.data?.buscar).toBeUndefined();
      expect(resultado.data?.estado).toBe('ACTIVAS');
    }
  });

  it('con 2 a 60 caracteres filtra, recortado y sin tocar mayúsculas ni tildes', () => {
    expect(parse({ buscar: '  José Núñez ' }).data).toEqual({ estado: 'ACTIVAS', buscar: 'José Núñez' });
    expect(parse({ buscar: 'ab' }).data).toEqual({ estado: 'ACTIVAS', buscar: 'ab' });
    expect(parse({ buscar: 'x'.repeat(60) }).data?.buscar).toBe('x'.repeat(60));
    expect(parse({ estado: 'TODAS', buscar: 'AQ-7K3M9P' }).data).toEqual({ estado: 'TODAS', buscar: 'AQ-7K3M9P' });
    expect(parse({ buscar: '%%' }).data?.buscar).toBe('%%');
  });

  it('el largo se cuenta por caracteres y después de recortar', () => {
    expect(parse({ buscar: ' a ' }).success).toBe(false);
    expect(parse({ buscar: 'ñ' }).success).toBe(false);
    expect(parse({ buscar: 'ñú' }).success).toBe(true);
    expect(parse({ buscar: `  ${'ñ'.repeat(60)}  ` }).success).toBe(true);
    expect(parse({ buscar: 'x'.repeat(61) }).success).toBe(false);
  });

  it.each([
    ['un solo carácter', 'a'],
    ['61 caracteres', 'x'.repeat(61)],
    ['un nulo', 'a\u0000b'],
    ['un tabulador en medio', 'a\tb'],
    ['un salto de línea en medio', 'a\nb'],
    ['un control C1', 'a\u0085b'],
    ['la aparición repetida', ['ab', 'cd']],
    ['la forma con corchetes', ['ab']],
    ['un número', 12],
    ['null', null],
  ])('rechaza %s con el error en el campo buscar', (_nombre, buscar) => {
    const resultado = parse({ buscar });

    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]?.path).toEqual(['buscar']);
  });

  it('ignora los demás parámetros y `{ estado: TODAS, academiaId, limite }` sigue dando `{ estado: TODAS }`', () => {
    expect(parse({ estado: 'TODAS', academiaId: randomUUID(), limite: '1' }).data).toEqual({ estado: 'TODAS' });
    expect(parse({ buscar: 'ab', academiaId: randomUUID() }).data).toEqual({ estado: 'ACTIVAS', buscar: 'ab' });
  });
});
