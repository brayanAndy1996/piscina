// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarPagoPendiente } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { alumnoCon, type Escenario039c, irA, mesDe, prepararEscenario039c, sembrar } from './escenario';

// Spec 039, criterio 46 (HU-11; D-43 punto 20): `GET /api/mensualidades` trae en cada fila `pagadoHasta` y `proximoInicio` del alumno; un mes liberado o en verificación no cuenta. «Ahora» es el 10/01/2027.

describe('039c, «pagado hasta» en el listado de mensualidades', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2027-01-10');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** `[pagadoHasta, proximoInicio]` de la fila del alumno en el listado del mes en curso. */
  async function cobertura(alumnoId: string): Promise<[unknown, unknown]> {
    const respuesta = await ctx.http.get('/api/mensualidades', { cookie: cookies.secretaria });
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    const fila = (
      respuesta.body?.['alumnos'] as { alumnoId: string; pagadoHasta: unknown; proximoInicio: unknown }[]
    ).find((a) => a.alumnoId === alumnoId);
    expect(fila, `el alumno ${alumnoId} sale en el listado`).toBeDefined();
    return [fila?.pagadoHasta, fila?.proximoInicio];
  }

  /** Enero pagado y febrero con un Yape en verificación. */
  async function eneroPagadoYFebreroEnVerificacion(pagadosDespues: string[] = []): Promise<string> {
    const { alumnoId } = await alumnoCon(esc, { pagados: ['2027-01', ...pagadosDespues] });
    const febrero = await sembrar(esc, { desde: mesDe('2027-02'), meses: 1, conSolicitud: false, alumnoId });
    await sembrarPagoPendiente(febrero);
    return alumnoId;
  }

  it('enero a marzo pagados: hasta el 31 de marzo y sin próximo inicio', async () => {
    const { alumnoId } = await alumnoCon(esc, { pagados: ['2027-01', '2027-02', '2027-03'] });

    expect(await cobertura(alumnoId)).toEqual(['2027-03-31', null]);
  });

  it('con un hueco en febrero: hasta el 31 de enero y vuelve a empezar el 1 de marzo', async () => {
    const { alumnoId } = await alumnoCon(esc, { pagados: ['2027-01', '2027-03'] });

    expect(await cobertura(alumnoId)).toEqual(['2027-01-31', '2027-03-01']);
  });

  it('los meses liberados no cuentan', async () => {
    const { alumnoId } = await alumnoCon(esc, { pagados: ['2027-01', '2027-02', '2027-03'] });
    const liberacion = await ctx.http.post(
      `/api/alumnos/${alumnoId}/meses-pagados/liberacion`,
      { desde: '2027-02', motivo: 'Se retira de la academia' },
      { cookie: cookies.admin },
    );
    expect(liberacion.status, liberacion.texto).toBe(200);

    expect(await cobertura(alumnoId)).toEqual(['2027-01-31', null]);
  });

  it('el mes en verificación no cuenta: ni alarga lo pagado ni es el próximo inicio', async () => {
    const alumnoId = await eneroPagadoYFebreroEnVerificacion();

    expect(await cobertura(alumnoId)).toEqual(['2027-01-31', null]);
  });

  it('el mes en verificación es un hueco: lo pagado de marzo es el próximo inicio', async () => {
    const alumnoId = await eneroPagadoYFebreroEnVerificacion(['2027-03']);

    expect(await cobertura(alumnoId)).toEqual(['2027-01-31', '2027-03-01']);
  });
});
