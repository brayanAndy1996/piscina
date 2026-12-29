// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_042,
  type AlumnoSembrado042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  cuerpoValido,
  enviarDatos,
  exigirRutasDeDatos,
  fotoDeDatos,
  leerDatos,
  pedirDatos,
  rutaDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import type { AppInscripciones, EscenarioInscripcion } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { crearUsuarioDePrueba, fijarEstadoDeAcademia, pedir, rutasRegistradas } from '../../utilidades/usuarios';

// Criterios 4 (permiso y orden de las comprobaciones) y 30 (inventarios, cabeceras, HEAD y métodos).

let aplicacion: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;
let x: AlumnoSembrado042;

beforeAll(async () => {
  aplicacion = await crearApp042();
  app = aplicacion.app;
});
afterAll(async () => {
  await aplicacion.app.close();
});
beforeEach(async () => {
  e = await crearEscenario042();
  x = await sembrarAlumno042(e);
});

interface Caso {
  cookie: string | undefined;
  status: number;
  codigo: string;
}

/** Las dos rutas responden el rechazo, con un cuerpo válido, y nada cambia ni se audita. */
async function exigirRechazo(caso: Caso, alumnoId: string = x.id): Promise<void> {
  const antes = await fotoDeDatos(e.A.id);
  const lectura = await pedirDatos(app, alumnoId, caso.cookie);
  const escritura = await enviarDatos(app, alumnoId, cuerpoValido({ alumno: { dni: x.dni } }), caso.cookie);
  for (const respuesta of [lectura, escritura]) {
    expect({ status: respuesta.status, codigo: (respuesta.body as { codigo?: string }).codigo }).toEqual({
      status: caso.status,
      codigo: caso.codigo,
    });
    expect(respuesta.headers['cache-control']).toContain('no-store');
  }
  expect(await fotoDeDatos(e.A.id)).toEqual(antes);
}

describe('criterio 4: permiso', () => {
  it.each(['adminA', 'secretariaA'] as const)('criterio 4: %s lee y edita', async (quien) => {
    const cookie = cookie042(e[quien]);

    const leidos = await leerDatos(app, x.id, cookie);
    const respuesta = await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), cookie);

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toMatchObject({ cambios: ['alumno.telefono'] });
  });

  it('criterio 4: el entrenador, un alumno y el propio alumno reciben 403 SIN_PERMISO', async () => {
    for (const usuario of [e.entrenadorA, e.alumnoA, x.cuenta!]) {
      await exigirRechazo({ cookie: cookie042(usuario), status: 403, codigo: 'SIN_PERMISO' });
    }
  });

  it('criterio 4: sin sesión o solo con la del Superadmin, 401', async () => {
    for (const cookie of [undefined, cookieDeSesion(e.superadmin, AHORA_042), 'aq_sesion=no-es-un-token']) {
      await exigirRechazo({ cookie, status: 401, codigo: 'NO_AUTENTICADO' });
    }
  });

  it('criterio 4: con el cambio de clave pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO, sea cual sea el rol', async () => {
    for (const rol of ['SECRETARIA', 'ADMIN', 'ENTRENADOR'] as const) {
      const usuario = await crearUsuarioDePrueba({ academiaId: e.A.id, rol, debeCambiarClave: true });
      await exigirRechazo({ cookie: cookie042(usuario), status: 403, codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO' });
    }
  });

  it('criterio 4: con la academia suspendida, 403, antes que el cambio de clave y que el permiso', async () => {
    const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ENTRENADOR', debeCambiarClave: true });
    await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

    for (const usuario of [e.secretariaA, e.adminA, pendiente]) {
      await exigirRechazo({ cookie: cookie042(usuario), status: 403, codigo: 'ACADEMIA_SUSPENDIDA' });
    }
    await exigirRechazo({ cookie: undefined, status: 401, codigo: 'NO_AUTENTICADO' });
  });

  it('criterio 4: el permiso se decide antes que el cuerpo y que el alumno', async () => {
    const antes = await fotoDeDatos(e.A.id);

    for (const usuario of [e.entrenadorA, e.alumnoA]) {
      for (const id of [x.id, randomUUID(), 'no-es-un-id']) {
        const respuesta = await enviarDatos(app, id, { basura: true }, cookie042(usuario));
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
        expect(respuesta.body).toMatchObject({ codigo: 'SIN_PERMISO' });
      }
    }
    expect((await enviarDatos(app, x.id, { basura: true })).status).toBe(401);
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 4: el cuerpo se comprueba antes que el alumno (400 aunque no exista o sea un CLIENTE)', async () => {
    const cliente = await sembrarAlumno042(e, { estado: 'CLIENTE' });

    for (const id of [randomUUID(), cliente.id]) {
      const respuesta = await enviarDatos(app, id, { version: 'x' }, cookie042(e.secretariaA));
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(respuesta.body).toMatchObject({ codigo: 'SOLICITUD_INVALIDA' });
      expect(respuesta.headers['cache-control']).toContain('no-store');
    }
  });
});

describe('criterio 30: inventarios y cabeceras', () => {
  it('criterio 30: bajo /api/alumnos solo hay GET y PUT /api/alumnos/:id/datos, sin el DNI en la dirección', () => {
    exigirRutasDeDatos(app);

    const rutas = rutasRegistradas(app)
      .filter(([, ruta]) => /^\/api\/alumnos\/.*datos/.test(ruta))
      .map(([metodo, ruta]) => `${metodo} ${ruta}`)
      .sort();

    expect(rutas).toEqual(['GET /api/alumnos/:id/datos', 'PUT /api/alumnos/:id/datos']);
  });

  it('criterio 30: Cache-Control no-store en los éxitos de las dos rutas, en el 404 y en el 409', async () => {
    const cookie = cookie042(e.secretariaA);
    const lectura = await pedirDatos(app, x.id, cookie);
    const leidos = await leerDatos(app, x.id, cookie);
    const escritura = await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), cookie);
    const conflicto = await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '944555666' } }), cookie);
    const noExiste = await pedirDatos(app, randomUUID(), cookie);

    expect([lectura, escritura, conflicto, noExiste].map((r) => r.status)).toEqual([200, 200, 409, 404]);
    for (const respuesta of [lectura, escritura, conflicto, noExiste]) {
      expect(respuesta.headers['cache-control']).toContain('no-store');
    }
  });

  it('criterio 30: HEAD responde 404, también con sesión de secretaria', async () => {
    exigirRutasDeDatos(app);

    expect((await pedir(app, 'head', rutaDatos(x.id), { cookie: cookie042(e.secretariaA) })).status).toBe(404);
  });

  it('criterio 30: POST, PATCH y DELETE de la ruta responden 404 y no cambian nada', async () => {
    exigirRutasDeDatos(app);
    const antes = await fotoDeDatos(e.A.id);

    for (const metodo of ['post', 'patch', 'delete'] as const) {
      const respuesta = await pedir(app, metodo, rutaDatos(x.id), {
        cookie: cookie042(e.secretariaA),
        cuerpo: cuerpoValido(),
      });
      expect(respuesta.status, metodo).toBe(404);
    }
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });
});
