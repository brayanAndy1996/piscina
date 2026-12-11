import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppInscripciones,
  AHORA_005,
  camposConError,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  type Objeto,
  type RespuestaApi,
  sembrarSolicitud,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 32 de la 023b (prueba obligatoria, no protegida): `GET /api/solicitudes?buscar=` se recorta; ausente o vacío no filtra; con 2 a 60
// caracteres, sin controles y en una sola aparición, filtra por código, DNI o nombre (cada palabra, hasta 5, sin distinguir mayúsculas ni tildes); si
// no, 400 `SOLICITUD_INVALIDA` en el campo `buscar`. Se combina con el estado y no cambia el orden. El aislamiento y los comodines (criterio 33) los
// cubre la prueba protegida `datos-pago-023b/busqueda-solicitudes.test.ts`.

const PLAN = { clasesTotales: 12, clasesPorMesPlan: 12, precioPlan: '120.00', monto: '120.00' };

describe('búsqueda en la lista de solicitudes: validación y coincidencias (criterio 32)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  let cookie: string;
  let andrea: SolicitudSembrada;
  let andreaLuna: SolicitudSembrada;
  let jose: SolicitudSembrada;
  let rosa: SolicitudSembrada;
  let cancelada: SolicitudSembrada;

  beforeAll(async () => {
    ctx = await crearAppInscripciones({ ahora: AHORA_005 });
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
    cookie = cookieDeUsuario(e.adminA, AHORA_005);
    const deA = { planId: e.plan.id, claseIds: [e.lunes.id], ...PLAN };
    andrea = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-4D5F6G',
      dni: '11111111',
      nombres: 'Andrea',
      apellidos: 'Rojas Vega',
    });
    andreaLuna = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-8H9J1K',
      dni: '22222222',
      nombres: 'Andrea Lucía',
      apellidos: 'Luna Díaz',
    });
    jose = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-2M3N4P',
      dni: '33333333',
      nombres: 'José Luis',
      apellidos: 'Núñez Peña',
    });
    rosa = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-5Q6R7S',
      dni: '44444444',
      nombres: 'Rosa',
      apellidos: 'Quispe Mamani',
    });
    cancelada = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-ZT8W9X',
      dni: '55555555',
      estado: 'CANCELADA',
      nombres: 'Carla',
      apellidos: 'Zevallos Torres',
    });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const lista = (consulta: string): Promise<RespuestaApi> => ctx.http.get(`/api/solicitudes${consulta}`, { cookie });
  const buscar = (texto: string, resto = ''): Promise<RespuestaApi> =>
    lista(`?buscar=${encodeURIComponent(texto)}${resto}`);
  const ids = (respuesta: RespuestaApi): string[] => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return (respuesta.body?.['solicitudes'] as Objeto[]).map((s) => s['id'] as string);
  };

  describe('validación del texto', () => {
    it.each([
      ['ausente', ''],
      ['vacío', '?buscar='],
      ['solo espacios', `?buscar=${encodeURIComponent('   ')}`],
    ])('%s no filtra: responde la misma lista que sin el parámetro', async (_nombre, consulta) => {
      const sin = ids(await lista(''));

      expect(sin).toHaveLength(4);
      expect(ids(await lista(consulta))).toEqual(sin);
    });

    it.each([
      ['un solo carácter', 'a'],
      ['un carácter rodeado de espacios', '  a  '],
      ['61 caracteres', 'x'.repeat(61)],
      ['un carácter de control (BEL)', 'an\u0007dr'],
      ['un salto de línea en medio', 'an\ndr'],
      ['un nulo', 'an\u0000dr'],
    ])('%s responde 400 SOLICITUD_INVALIDA en el campo buscar', async (_nombre, texto) => {
      const respuesta = await buscar(texto);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      expect(camposConError(respuesta)[0]).toBe('buscar');
    });

    it.each([
      ['repetido', '?buscar=ab&buscar=cd'],
      ['repetido con el mismo valor', '?buscar=andrea&buscar=andrea'],
      ['como arreglo', '?buscar[]=andrea'],
      ['como objeto', '?buscar[a]=andrea'],
    ])('el parámetro buscar %s responde 400 en el campo buscar', async (_nombre, consulta) => {
      const respuesta = await lista(consulta);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      expect(camposConError(respuesta)[0]).toBe('buscar');
    });

    it('acepta 2 y 60 caracteres justos, y recorta antes de contar', async () => {
      expect((await buscar('ro')).status).toBe(200);
      expect((await buscar(`  ${'x'.repeat(60)}  `)).status).toBe(200);
      expect(ids(await buscar('   rosa   '))).toEqual([rosa.solicitudId]);
    });

    it('un estado inválido sigue siendo 400 en estado aunque buscar sea válido', async () => {
      const respuesta = await buscar('rosa', '&estado=OTRO');

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(camposConError(respuesta)[0]).toBe('estado');
    });
  });

  describe('qué coincide', () => {
    it('el código, en las tres formas y sin distinguir mayúsculas', async () => {
      for (const texto of ['AQ-5Q6R7S', 'aq5q6r7s', '5q6r7s']) {
        expect(ids(await buscar(texto)), texto).toEqual([rosa.solicitudId]);
      }
    });

    it('el DNI exacto: 8 dígitos; con 7 o con otro dígito no encuentra nada', async () => {
      expect(ids(await buscar('44444444'))).toEqual([rosa.solicitudId]);
      expect(ids(await buscar('4444444'))).toEqual([]);
      expect(ids(await buscar('44444445'))).toEqual([]);
    });

    it('el nombre: cada palabra debe aparecer en «nombres apellidos», en cualquier orden y sin tildes ni mayúsculas', async () => {
      expect(ids(await buscar('jose luis nunez'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('PEÑA NÚÑEZ'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('lucia'))).toEqual([andreaLuna.solicitudId]);
      expect(ids(await buscar('luna diaz'))).toEqual([andreaLuna.solicitudId]);
      expect(ids(await buscar('uis nu'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('jose rosa'))).toEqual([]);
    });

    it('«Andrea» cumple el formato del código y se busca también como nombre: encuentra a las dos Andrea', async () => {
      expect(ids(await buscar('Andrea')).sort()).toEqual([andrea.solicitudId, andreaLuna.solicitudId].sort());
    });

    it('con más de 5 palabras solo cuentan las 5 primeras: la sexta no filtra ni da error, y la quinta sí', async () => {
      expect(ids(await buscar('jose luis nunez pena jo xxxx'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('jose luis nunez pena jo imposible otra más'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('jose luis nunez pena xxxx jo'))).toEqual([]);
    });

    it('se combina con el estado: la cancelada solo sale con CANCELADAS o TODAS', async () => {
      expect(ids(await buscar('carla'))).toEqual([]);
      expect(ids(await buscar('carla', '&estado=CANCELADAS'))).toEqual([cancelada.solicitudId]);
      expect(ids(await buscar('AQ-ZT8W9X', '&estado=TODAS'))).toEqual([cancelada.solicitudId]);
      expect(ids(await buscar('rosa', '&estado=CANCELADAS'))).toEqual([]);
    });

    it('cada elemento de la respuesta tiene las mismas claves que sin buscar', async () => {
      const [sin] = (await lista('')).body?.['solicitudes'] as Objeto[];
      const [con] = (await buscar('rosa')).body?.['solicitudes'] as Objeto[];

      expect(Object.keys(con ?? {}).sort()).toEqual(Object.keys(sin ?? {}).sort());
    });
  });
});
