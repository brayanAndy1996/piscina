import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  leerSolicitudes,
  rutaAprobar,
  rutaRechazar,
} from '../../utilidades/escenario-evaluaciones';
import { camposConError, codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterios 17 y 18 de la 013 (parte que las pruebas protegidas no alcanzan): el rechazo sin cuerpo es un 400 del cuerpo entero (en `resolucion.test.ts`, el caso «sin cuerpo» recibe por omisión un cuerpo válido: el valor
// `undefined` de un parámetro con valor por defecto), y la aprobación con un cuerpo que no es un objeto también es un 400. Ninguno escribe.

describe('el rechazo sin cuerpo y los cuerpos que no son un objeto (criterios 17 y 18)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let solicitudId = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    solicitudId = await crearRecomendacionPendiente(esc.e.A.id, { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('POST …/rechazo sin cuerpo responde 400 SOLICITUD_INVALIDA (del cuerpo entero) y la recomendación sigue PENDIENTE', async () => {
    const respuesta = await pedirCrudo(ctx.app, 'POST', rutaRechazar(solicitudId), {
      cookie: sesiones.secretaria,
      cuerpo: undefined,
    });

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta), 'el problema es del cuerpo entero: campo vacío').toEqual(['']);
    expect((await leerSolicitudes(esc.e.A.id)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
  });

  it.each([null, 'texto', 42, [], ['motivo']])(
    'un cuerpo %j que no es un objeto es 400 en el rechazo y en la aprobación',
    async (cuerpo) => {
      const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazar(solicitudId), {
        cookie: sesiones.secretaria,
        cuerpo,
      });
      const aprobacion = await pedirCrudo(ctx.app, 'POST', rutaAprobar(solicitudId), {
        cookie: sesiones.secretaria,
        cuerpo,
      });

      expect([rechazo.status, codigoDe(rechazo)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([aprobacion.status, codigoDe(aprobacion)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect((await leerSolicitudes(esc.e.A.id)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
    },
  );
});
