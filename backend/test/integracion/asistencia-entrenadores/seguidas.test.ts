// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alas,
  asistencias,
  enLima,
  type Escenario035,
  faltas,
  leer,
  LUNES,
  manual,
  MOTIVO,
  prepararEscenario,
  rechazo,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  sembrarCierre,
  sembrarParticular,
  vuelta,
} from './utilidades';

// Criterio 8 (crítico, P-2): una marca vale para las clases seguidas del bloque; se guardan al terminar cada una, con la misma llegada y `continua_de`.
// Criterio 9 (crítico, P-2): un hueco, un cierre o una particular de 45 minutos cortan el bloque; una particular suya no cancelada que encaja justo entre dos clases lo une.

describe('las clases seguidas y separadas (criterios 8 y 9)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const preparar = (opciones: Parameters<typeof prepararEscenario>[1] = {}) => prepararEscenario(ctx, opciones);
  const leerALas = (esc: Escenario035, hora: string) => leer(ctx, alas(ctx, esc, hora).secretaria, esc.qr.e1);
  const tarea = (hora: string) => vuelta(ctx, enLima(LUNES, hora));

  describe('criterio 8: varias clases seguidas', () => {
    it('marca a las 17:05: se guarda solo c1 y vale hasta las 20:00; otra lectura a las 18:05 no escribe', async () => {
      const esc = await preparar();
      const primera = resultado(await leerALas(esc, '17:05'));
      expect(primera.continuaHasta).toBe('20:00');
      expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
      const antes = JSON.stringify(await asistencias(esc.A.id));

      const detalles = rechazo(await leerALas(esc, '18:05'), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');

      expect(detalles.asistencia).toMatchObject({ horaLlegada: '17:05' });
      expect(JSON.stringify(await asistencias(esc.A.id))).toBe(antes);
    });

    it('la tarea guarda c2 y c3 al terminar cada una, con la misma llegada, puntuales, sin clave y con continua_de', async () => {
      const esc = await preparar();
      resultado(await leerALas(esc, '17:05'));

      await tarea('18:59:59.999');
      expect((await asistencias(esc.A.id)).map((f) => f.hora_inicio)).toEqual(['17:00']);
      await tarea('19:00:00.000');
      expect((await asistencias(esc.A.id)).map((f) => f.hora_inicio)).toEqual(['17:00', '18:00']);
      await tarea('20:00:00.000');

      const filas = await asistencias(esc.A.id);
      expect(filas.map((f) => [f.hora_inicio, f.clase_id])).toEqual([
        ['17:00', esc.c1.id],
        ['18:00', esc.c2.id],
        ['19:00', esc.c3.id],
      ]);
      const [origen, ...seguidas] = filas;
      for (const seguida of seguidas) {
        expect(seguida).toMatchObject({
          entrenador_id: esc.e1.id,
          tipo: 'TITULAR',
          estado_llegada: 'PUNTUAL',
          metodo: 'QR',
          motivo: null,
          registrado_por: origen?.registrado_por,
          clave_idempotencia: null,
          anulada_en: null,
        });
        expect(seguida.llegada_en.toISOString()).toBe(origen?.llegada_en.toISOString());
        expect(filas.map((f) => f.id)).toContain(seguida.continua_de);
        expect(seguida.continua_de).not.toBe(seguida.id);
      }
      expect(await faltas(esc.A.id)).toEqual([]);

      await tarea('21:00');
      expect(await asistencias(esc.A.id), 'repetir no duplica').toHaveLength(3);
    });

    it('si llega a las 17:40, c1 es tarde y c2 y c3, puntuales', async () => {
      const esc = await preparar();
      resultado(await leerALas(esc, '17:40'));

      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([
        `e1 ${LUNES} 17:00 TITULAR TARDE`,
        `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
        `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
      ]);
    });

    it('si llega a las 18:05, marca c2 (y vale para c3); c1 queda como falta', async () => {
      const esc = await preparar();
      const marcada = resultado(await leerALas(esc, '18:05'));
      expect(marcada.clase.horaInicio).toBe('18:00');
      expect(marcada.continuaHasta).toBe('20:00');

      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([
        `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
        `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
      ]);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    it('un registro a mano vale para las seguidas igual que una lectura', async () => {
      const esc = await preparar();
      resultado(
        await manual(ctx, alas(ctx, esc, '17:20').secretaria, {
          entrenadorId: esc.e1.id,
          claseId: esc.c1.id,
          horaLlegada: '16:55',
          motivo: MOTIVO,
        }),
      );

      await tarea('20:00');

      const filas = await asistencias(esc.A.id);
      expect(filas.map((f) => f.hora_inicio)).toEqual(['17:00', '18:00', '19:00']);
      for (const fila of filas) {
        expect(fila).toMatchObject({
          metodo: 'MANUAL',
          motivo: MOTIVO,
          estado_llegada: 'PUNTUAL',
          registrado_por: esc.secretaria.id,
        });
        expect(fila.llegada_en.toISOString()).toBe(enLima(LUNES, '16:55').toISOString());
      }
      expect(await faltas(esc.A.id)).toEqual([]);
    });
  });

  describe('criterio 9: separadas el mismo día', () => {
    const separadas = () => preparar({ horas: ['17:00', '19:00'] });

    it('la marca de las 17:05 vale solo para la primera: sin otra, la de las 19:00 es falta', async () => {
      const esc = await separadas();

      expect(resultado(await leerALas(esc, '17:05')).continuaHasta).toBe('18:00');
      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 19:00`]);
    });

    it('la segunda se marca desde las 18:30', async () => {
      const esc = await separadas();
      resultado(await leerALas(esc, '17:05'));

      const detalles = rechazo(await leerALas(esc, '18:29:59.999'), 'SIN_CLASE_AHORA', 'AMARILLA');
      expect(detalles.proxima).toEqual({ horaInicio: '19:00', horaFin: '20:00', desde: '18:30' });
      expect(await asistencias(esc.A.id)).toHaveLength(1);

      const segunda = resultado(await leerALas(esc, '18:30'));
      expect(segunda.clase.horaInicio).toBe('19:00');
      expect(segunda.asistencia.estadoLlegada).toBe('PUNTUAL');
    });

    it('con una particular suya no cancelada de 18:00 a 19:00 el bloque es uno y basta una marca', async () => {
      const esc = await separadas();
      await sembrarParticular(esc, esc.e1.id, '18:00');

      expect(resultado(await leerALas(esc, '17:05')).continuaHasta).toBe('20:00');
      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([
        `e1 ${LUNES} 17:00 TITULAR PUNTUAL`,
        `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
      ]);
      expect(await faltas(esc.A.id)).toEqual([]);
    });

    it.each<[string, (esc: Escenario035) => Promise<unknown>]>([
      ['una particular de 45 minutos', (esc) => sembrarParticular(esc, esc.e1.id, '18:00', { minutos: 45 })],
      ['una particular cancelada', (esc) => sembrarParticular(esc, esc.e1.id, '18:00', { cancelada: true })],
      ['una particular de otro entrenador', (esc) => sembrarParticular(esc, esc.e2.id, '18:00')],
    ])('%s deja el hueco', async (_nombre, sembrar) => {
      const esc = await separadas();
      await sembrar(esc);

      expect(resultado(await leerALas(esc, '17:05')).continuaHasta).toBe('18:00');
      await tarea('20:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 19:00`]);
    });

    it('un cierre de 18:00 a 19:00 corta el bloque: c3 necesita su marca y c2 no tiene ni asistencia ni falta', async () => {
      const esc = await preparar();
      await sembrarCierre(esc, LUNES, { desde: '18:00', hasta: '19:00' });

      expect(resultado(await leerALas(esc, '17:05')).continuaHasta).toBe('18:00');
      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 19:00`]);
    });

    it('una particular al principio no inicia el bloque: la clase de las 18:00 se marca desde las 17:30', async () => {
      const esc = await preparar({ horas: ['18:00'] });
      await sembrarParticular(esc, esc.e1.id, '17:00');

      expect(rechazo(await leerALas(esc, '17:29:59.999'), 'SIN_CLASE_AHORA').proxima).toEqual({
        horaInicio: '18:00',
        horaFin: '19:00',
        desde: '17:30',
      });
      expect(resultado(await leerALas(esc, '17:30')).clase.horaInicio).toBe('18:00');
    });
  });
});
