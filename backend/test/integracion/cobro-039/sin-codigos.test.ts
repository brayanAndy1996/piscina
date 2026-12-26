// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  cotizarRenovacion,
  crearAlumnoDeNoviembre,
  cuerpoCotizacionRenovacion,
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  INSTANTES,
  instantaneaDeRenovacion,
  prepararEscenarioDeRenovacion,
  renovarConComprobante,
  renovarEnEfectivo,
  resumen,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import { cuerpoCotizacion, cuerpoInscripcion, type Objeto, rutaPublica } from '../../utilidades/inscripciones';
import { pedir, rutasRegistradas } from '../../utilidades/usuarios';

// Criterio 7 (crítico las rutas y el contrato, D-43 punto 11): no quedan códigos de descuento. Las cinco rutas de códigos responden 404 como una ruta que no existe, y un cuerpo o una cabecera con `codigoDescuento` es 400
// `SOLICITUD_INVALIDA`, sin escribir, en la cotización, el envío y la renovación.

describe('039, criterio 7: no quedan códigos de descuento', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('ninguna ruta registrada menciona un descuento', () => {
    expect(
      rutasRegistradas(ctx.app)
        .map(([metodo, ruta]) => `${metodo} ${ruta}`)
        .filter((r) => /descuento/i.test(r)),
    ).toEqual([]);
  });

  it.each([
    ['get', '/api/descuentos'],
    ['post', '/api/descuentos'],
    ['patch', '/api/descuentos/{id}'],
    ['put', '/api/solicitudes/{id}/descuento'],
    ['delete', '/api/solicitudes/{id}/descuento'],
  ] as const)('%s %s responde 404 como una ruta que no existe, también al administrador', async (metodo, plantilla) => {
    const cliente = await sembrarCobrable(esc.e);
    const cuerpo = { codigo: 'VERANO10' };
    const inexistente = await pedir(ctx.app, metodo, '/api/ruta-que-no-existe', { cookie: cookies.admin, cuerpo });

    const ruta = plantilla.replace('{id}', plantilla.includes('solicitudes') ? cliente.solicitudId : randomUUID());
    const respuesta = await pedir(ctx.app, metodo, ruta, { cookie: cookies.admin, cuerpo });

    expect(respuesta.status, respuesta.text).toBe(404);
    expect((respuesta.body as Objeto)['codigo']).toBe((inexistente.body as Objeto)['codigo']);
  });

  it('la cotización y el envío públicos con `codigoDescuento` responden 400 y no escriben', async () => {
    const antes = await instantaneaDeRenovacion(ctx, esc);

    const cotizacion = await ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), {
      ...cuerpoCotizacion(esc.e),
      codigoDescuento: 'VERANO10',
    });
    const envio = await ctx.http.post(
      rutaPublica('academia-a', '/inscripcion'),
      await cuerpoInscripcion(esc.e, {
        ahora: INSTANTES.viernes27,
        sobre: { inscripcion: { codigoDescuento: 'VERANO10' } },
      }),
    );

    expect(resumen(cotizacion), cotizacion.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(resumen(envio), envio.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
  });

  it('la cotización, el efectivo y la cabecera del comprobante de la renovación con `codigoDescuento` responden 400 y no escriben', async () => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);
    const antes = await instantaneaDeRenovacion(ctx, esc);
    const seleccion = seleccionDeDiciembre(esc);
    const sobre = { codigoDescuento: 'VERANO10' };

    const respuestas = [
      await cotizarRenovacion(ctx, cookies.secretaria, alumno.alumnoId, cuerpoCotizacionRenovacion(seleccion, sobre)),
      await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        cuerpoEfectivoRenovacion(seleccion, '120.00', sobre),
      ),
      await renovarConComprobante(ctx, alumno.alumnoId, {
        cookie: cookies.secretaria,
        datos: datosComprobanteRenovacion(seleccion, '120.00', '2026-11-27', sobre),
      }),
    ];

    for (const respuesta of respuestas) {
      expect(resumen(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    }
    expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
  });
});
