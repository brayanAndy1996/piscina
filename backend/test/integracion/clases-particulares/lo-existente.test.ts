import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarDescuento } from '../../utilidades/escenario-descuentos';
import { crearAlumnoDeAsistencia, en, enLima, LUNES } from '../../utilidades/escenario-asistencia';
import { ejecutarFaltas, leerInasistencias, prepararEscenarioDe009b } from '../../utilidades/escenario-faltas';
import {
  type Escenario016,
  HOY_016,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';

// Spec 016, criterio 28 (prueba obligatoria, no protegida): lo existente que lee `pagos` no cambia con un pago confirmado de una clase particular, que no tiene matrícula. Las lecturas
// de las mensualidades, de la tarea de faltas y de los usos de un código de descuento unen `pagos` con `matriculas`, así que dejan fuera ese pago.

describe('lo existente con un pago de clase particular y sin matrícula (criterio 28)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  describe('mensualidades y códigos de descuento', () => {
    let esc: Escenario016;

    beforeEach(async () => {
      esc = await prepararEscenarioDe016(ctx);
    });

    it('un alumno que solo pagó una clase particular este mes no queda «al día» en el listado de mensualidades', async () => {
      const persona = await sembrarPersona(esc.e.A.id, { estado: 'ALUMNO_ACTIVO' });
      await sembrarClase(esc, { estado: 'PAGADA', alumnoId: persona.id });

      const respuesta = await ctx.http.get(`/api/mensualidades?mes=2026-11&alumnoId=${persona.id}`, {
        cookie: esc.cookies.secretaria,
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const alumnos = (respuesta.body?.['alumnos'] ?? []) as { alumnoId: string; estado: string }[];
      expect(alumnos.filter((fila) => fila.estado === 'AL_DIA')).toEqual([]);
      expect((respuesta.body?.['totales'] as Record<string, number>)['AL_DIA']).toBe(0);
    });

    it('los usos de un código de descuento no cambian con un pago de clase particular de la misma academia', async () => {
      const codigo = await sembrarDescuento(esc.e.A.id, esc.e.adminA.id);
      const usos = async () => {
        const lista = await ctx.http.get('/api/descuentos', { cookie: esc.cookies.admin });
        expect(lista.status, lista.texto).toBe(200);
        const elemento = ((lista.body?.['descuentos'] ?? []) as { id: string }[]).find((d) => d.id === codigo.id);
        expect(elemento).toBeDefined();
        return elemento;
      };
      const antes = await usos();

      await sembrarClase(esc, { estado: 'PAGADA' });

      expect(await usos()).toEqual(antes);
    });
  });

  describe('la tarea de faltas', () => {
    it('no registra una falta por una persona con una clase particular pagada y sin matrícula', async () => {
      const esc = await prepararEscenarioDe009b(ctx, { rutas: false });
      const conMatricula = await crearAlumnoDeAsistencia(ctx, esc);
      const persona = await sembrarPersona(esc.e.A.id, { estado: 'ALUMNO_ACTIVO' });
      await sembrarClase({ e: esc.e }, { estado: 'PAGADA', alumnoId: persona.id });
      en(ctx, esc, enLima(HOY_016, '10:00'));

      await ejecutarFaltas(ctx, enLima(LUNES, '19:00:00.000'));

      const faltas = (await leerInasistencias(esc.e.A.id)).map((falta) => falta.alumno_id);
      expect(faltas).toContain(conMatricula.alumnoId);
      expect(faltas).not.toContain(persona.id);
    });
  });
});
