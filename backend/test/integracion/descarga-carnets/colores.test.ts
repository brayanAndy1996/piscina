import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarColores } from '../../utilidades/escenario-apariencia';
import { type Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  type AppLote,
  contexto,
  crearApp047b,
  GeneradorDeCarnetsEspia,
  prepararEscenario047b,
  RUTA_PDF,
  sesiones,
} from './utilidades';

// Spec 048, criterio 17 aplicado al archivo de todos los carnets (spec 047b; prueba no protegida): el generador recibe el color de los
// encabezados de la academia de la sesión, para el frente y el dorso. El color de los botones no cambia el PDF.

describe('el color de los encabezados en «Descargar todos los carnets»', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const coloresRecibidos = async () => {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return generador.ultima().colores;
  };

  it('recibe el de su academia, no el de otra ni el de los botones', async () => {
    await sembrarColores(esc.A.id, '#111111', '#80000a');
    await sembrarColores(esc.B.id, '#222222', '#123456');

    expect(await coloresRecibidos()).toEqual({ encabezado: '#80000a', dorso: '#80000a' });
  });

  it('sin color de encabezados elegido, el de por defecto aunque otra academia tenga el suyo', async () => {
    await sembrarColores(esc.A.id, '#111111', null);
    await sembrarColores(esc.B.id, '#222222', '#123456');

    expect(await coloresRecibidos()).toEqual({ encabezado: '#0b7a7e', dorso: '#0b7a7e' });
  });
});
