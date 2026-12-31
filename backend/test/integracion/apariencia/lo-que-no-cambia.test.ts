// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppApariencia,
  colores,
  crearApp048,
  type Escenario048,
  exigir200,
  guardar,
  pedir,
  prepararEscenario048,
} from '../../utilidades/escenario-apariencia';

// Criterio 12 (crítico, D-29): con colores elegidos, `GET /api/mi-academia`, `GET` y `PATCH /api/configuracion` y la lista de academias de la plataforma (`AcademiaResumen`) responden exactamente lo mismo que sin ellos. Ninguna respuesta de estas trae el
// id de la academia, quién cambió la apariencia ni cuándo. Los colores se guardan por la API del Superadmin, como en la realidad.

describe('criterio 12: lo que la apariencia no cambia', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    esc = await prepararEscenario048(ctx);
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const elegirColores = async () => {
    exigir200(await guardar(ctx, esc.e.A.id, colores('#222222', '#333333'), esc.cookies.superadmin));
  };

  const lecturas = async () => {
    const resultados: Record<string, { status: number; body: unknown }> = {};
    const casos: [string, string, string][] = [
      ['mi-academia (administrador)', '/api/mi-academia', esc.cookies.admin],
      ['mi-academia (secretaria)', '/api/mi-academia', esc.cookies.secretaria],
      ['mi-academia (entrenador)', '/api/mi-academia', esc.cookies.entrenador],
      ['mi-academia (alumno)', '/api/mi-academia', esc.cookies.alumno],
      ['configuración', '/api/configuracion', esc.cookies.admin],
      ['lista de academias', '/api/plataforma/academias', esc.cookies.superadmin],
      ['logo público', '/api/a/academia-a/logo', esc.cookies.admin],
    ];
    for (const [nombre, ruta, cookie] of casos) {
      const respuesta = await pedir(ctx, 'get', ruta, { cookie });
      resultados[nombre] = { status: respuesta.status, body: respuesta.body };
    }
    return resultados;
  };

  it('las lecturas responden exactamente lo mismo, sin colores ni nada de la apariencia', async () => {
    const antes = await lecturas();
    expect(antes['configuración']?.status).toBe(200);
    expect(antes['lista de academias']?.status).toBe(200);

    await elegirColores();
    const despues = await lecturas();

    expect(despues).toEqual(antes);
    expect(JSON.stringify(despues)).not.toMatch(/apariencia|colorBotones|colorEncabezados|#222222|#333333/);
  });

  it('PATCH /api/configuracion responde lo mismo que sin colores y no los toca', async () => {
    const cambiar = async (telefono: string) =>
      exigir200(await pedir(ctx, 'patch', '/api/configuracion', { cookie: esc.cookies.admin, cuerpo: { telefono } }))
        .body;
    const sinColores = await cambiar('999888777');
    await cambiar('999888666');

    await elegirColores();
    const conColores = await cambiar('999888777');

    expect(conColores).toEqual(sinColores);
    const publica = exigir200(await pedir(ctx, 'get', '/api/a/academia-a'));
    expect(publica.body['apariencia']).toEqual({ colorBotones: '#222222', colorEncabezados: '#333333' });
  });
});
