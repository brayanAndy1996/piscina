import type { NestExpressApplication } from '@nestjs/platform-express';
import { estadoCorreoSchema } from '@aquagestion/contratos';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearAppDePruebas } from '../../utilidades/aplicacion';
import { limpiarBase } from '../../utilidades/base-datos';
import { sesionDeAcademia } from '../../utilidades/sesion-academia';
import { crearSuperadminDePrueba, iniciarSesionPlataforma } from '../../utilidades/superadmins';

// Criterio 9 de 028 (D-37): `GET /api/salud/correo` es pública, no depende de la academia ni de la sesión, y responde solo `{ activo }`.

describe.each([
  { proveedor: 'ninguno', activo: false },
  { proveedor: 'simulado', activo: true },
])('GET /api/salud/correo con CORREO_PROVEEDOR=$proveedor', ({ proveedor, activo }) => {
  let app: NestExpressApplication;
  let cookieAcademia: string;
  let cookiePlataforma: string;

  beforeAll(async () => {
    app = await crearAppDePruebas({ variables: { CORREO_PROVEEDOR: proveedor } });
    await limpiarBase();
    ({ cookie: cookieAcademia } = await sesionDeAcademia());
    const superadmin = await crearSuperadminDePrueba();
    cookiePlataforma = await iniciarSesionPlataforma(app, { correo: superadmin.correo, clave: superadmin.clave });
  });
  afterAll(async () => {
    await app?.close();
    await limpiarBase();
  });

  it('sin sesión responde 200 con el cuerpo exacto, no-store y sin más campos', async () => {
    const respuesta = await request(app.getHttpServer()).get('/api/salud/correo');

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['cache-control']).toBe('no-store');
    expect(respuesta.body).toEqual({ activo });
    expect(estadoCorreoSchema.parse(respuesta.body)).toEqual({ activo });
    expect(Object.keys(respuesta.body as object)).toEqual(['activo']);
  });

  it('responde igual con una cookie de academia o de plataforma', async () => {
    for (const cookie of [cookieAcademia, cookiePlataforma]) {
      const respuesta = await request(app.getHttpServer()).get('/api/salud/correo').set('Cookie', cookie);
      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ activo });
    }
  });

  it('con una cookie inválida también responde 200 (no pide sesión)', async () => {
    const respuesta = await request(app.getHttpServer()).get('/api/salud/correo').set('Cookie', 'aq_sesion=basura');
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ activo });
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)('%s responde 404', async (metodo) => {
    const respuesta = await request(app.getHttpServer())[metodo]('/api/salud/correo');
    expect(respuesta.status).toBe(404);
  });
});
