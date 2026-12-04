import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_REPROGRAMADA,
  claseDe,
  codigoDe,
  cuerpoReprogramacion,
  detallesDe,
  FECHA_CLASE,
  instantaneaCompleta,
  reprogramarClaseApi,
  sembrarClase,
} from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_CIERRE_ANULADO,
  anularCierreApi,
  cierreDe,
  cuerpoAnulacion,
  cuerpoCierre,
  type Escenario017,
  leerCierrePorId,
  prepararEscenarioDe017,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';

// Ronda 1 de la 017a (fallas bajas del adversarial, no protegidas): (1) anular con el reloj de la app por detrás de `registrado_en` (salto de reloj entre instancias) responde 200 y deja
// `anulado_en = registrado_en`, no un 500 del CHECK `cierres_anulacion_coherente`; (2) reprogramar una particular revisa siempre el cierre, aunque solo cambie el entrenador (criterio 17).

describe('ronda 1 de la 017a', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  describe('anular con el reloj atrasado', () => {
    it('un segundo antes de registrar el cierre: 200, anulado_en no queda antes de registrado_en y se audita', async () => {
      const registro = new Date('2026-11-11T15:00:00.000Z');
      const registrar = await registrarCierreApi(ctx, en(ctx, esc, registro).admin, cuerpoCierre());
      expect(registrar.status, registrar.texto.slice(0, 300)).toBe(201);
      const id = cierreDe(registrar).id;
      const antes = await leerCierrePorId(esc.e.A.id, id);

      const atrasado = en(ctx, esc, new Date(registro.getTime() - 1000));
      const anular = await anularCierreApi(ctx, atrasado.admin, id, cuerpoAnulacion());

      expect(anular.status, anular.texto.slice(0, 300)).toBe(200);
      expect(cierreDe(anular, 200).estado).toBe('ANULADO');
      const despues = await leerCierrePorId(esc.e.A.id, id);
      expect(despues.estado).toBe('ANULADO');
      expect(despues.anulado_en?.getTime()).toBe(antes.registrado_en.getTime());
      expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_CIERRE_ANULADO)).toHaveLength(1);
    });

    it('con el reloj al día, anulado_en sigue siendo «ahora»', async () => {
      const registro = new Date('2026-11-11T15:00:00.000Z');
      const registrar = await registrarCierreApi(ctx, en(ctx, esc, registro).admin, cuerpoCierre());
      const id = cierreDe(registrar).id;
      const ahora = new Date(registro.getTime() + 60_000);

      const anular = await anularCierreApi(ctx, en(ctx, esc, ahora).admin, id, cuerpoAnulacion());

      expect(anular.status, anular.texto.slice(0, 300)).toBe(200);
      expect((await leerCierrePorId(esc.e.A.id, id)).anulado_en?.getTime()).toBe(ahora.getTime());
    });
  });

  describe('reprogramar revisa siempre el cierre', () => {
    const cerrar = () => sembrarCierre(esc, { fecha: FECHA_CLASE, horaInicio: '10:00', horaFin: '11:00' });

    it('cambiar solo el entrenador de una AUTORIZADA que cae en una franja cerrada responde 409 HORARIO_CERRADO, sin escribir', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const cierre = await cerrar();
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(esc.entrenadorA2.id, { horaInicio: '10:00' }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(respuesta)['cierre']).toMatchObject({ id: cierre.id, fecha: FECHA_CLASE });
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_CLASE_REPROGRAMADA)).toEqual([]);
    });

    it('sin cierre que se cruce, cambiar solo el entrenador sigue respondiendo 200', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '12:00' });
      await cerrar();

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(esc.entrenadorA2.id, { horaInicio: '12:00' }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(claseDe(respuesta).horaInicio).toMatch(/^12:00/);
    });
  });
});
