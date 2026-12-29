// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cambiarDni } from '../../utilidades/datos-alumno-042-dni';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  type AppInscripciones,
  crearAppInscripciones,
  rutaPublica,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import { dniInventado } from '../../utilidades/usuarios';

// Criterio 20: el enlace con el token sigue funcionando; la consulta por código y DNI pasa a pedir N.

let ctx: AppInscripciones;
let e: EscenarioPagos;
let x: SolicitudSembrada;

beforeAll(async () => {
  ctx = await crearAppInscripciones();
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  ctx.reloj.fijar(AHORA_007);
  e = await crearEscenarioDePagos();
  await abrirCajaDeHoy(e);
  // Una solicitud confirmada como la deja el sistema: con su pago cobrado en recepción y su cuenta.
  x = await sembrarCobrable(e);
  const cobro = await ctx.http.post(rutaCobro(x.solicitudId), cuerpoCobro('42.00'), {
    cookie: cookiesDePagos(e).secretaria,
  });
  expect(cobro.status, cobro.texto).toBe(201);
});

const consultar = (cuerpo: unknown) => ctx.http.post(rutaPublica('academia-a', '/solicitudes/consulta'), cuerpo);
const codigoDeSolicitud = (r: { body: Record<string, unknown> | null }) =>
  (r.body?.['solicitud'] as { codigo?: string } | undefined)?.codigo;
const cambiar = (dni: string) => cambiarDni(ctx.app, x.alumnoId, cookiesDePagos(e).secretaria, dni);

describe('criterio 20: seguimiento de la solicitud', () => {
  it('criterio 20: el enlace con el token sigue mostrando la misma solicitud', async () => {
    expect(codigoDeSolicitud(await consultar({ token: x.token }))).toBe(x.codigo);

    await cambiar(dniInventado());

    const despues = await consultar({ token: x.token });
    expect(despues.status, despues.texto).toBe(200);
    expect(codigoDeSolicitud(despues)).toBe(x.codigo);
  });

  it('criterio 20: con el código, N la encuentra y V da el 404 de siempre', async () => {
    expect(codigoDeSolicitud(await consultar({ codigo: x.codigo, dni: x.dni }))).toBe(x.codigo);
    const n = dniInventado();
    expect((await consultar({ codigo: x.codigo, dni: n })).status).toBe(404);

    await cambiar(n);

    const conN = await consultar({ codigo: x.codigo, dni: n });
    expect(conN.status, conN.texto).toBe(200);
    expect(codigoDeSolicitud(conN)).toBe(x.codigo);
    const conV = await consultar({ codigo: x.codigo, dni: x.dni });
    const inexistente = await consultar({ codigo: 'AQ-000000', dni: n });
    expect(conV.status, conV.texto).toBe(404);
    expect(conV.texto).toBe(inexistente.texto);
  });
});
