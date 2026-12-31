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
  type Respuesta,
  sembrarColores,
  SIN_COLORES,
} from '../../utilidades/escenario-apariencia';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  cookieDeUsuario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 11 (crítico, D-23): las tres respuestas con la sesión (`POST /api/a/{nombreCorto}/sesion`, `GET /api/sesion` y `POST /api/sesion/clave`) agregan `usuario.academia.apariencia` con la regla del criterio 10, solo con los colores, para todos los
// roles y con el cambio de contraseña pendiente (la cuenta bloqueada está en `sesion-cuenta-bloqueada.test.ts`). Con la sesión de A nunca llegan los de B. Criterio 12: no traen el id de la academia, quién cambió la apariencia ni cuándo.

type Rol = 'adminA' | 'secretariaA' | 'entrenadorA' | 'alumnoA';
const ROLES: readonly Rol[] = ['adminA', 'secretariaA', 'entrenadorA', 'alumnoA'];
const A = { nombreCorto: 'academia-a', nombre: 'Academia A' };
const CLAVE_NUEVA = 'Otra-Clave-Nueva-2027';

const academiaDe = (respuesta: Respuesta): unknown =>
  (exigir200(respuesta).body['usuario'] as Record<string, unknown>)['academia'];

describe('criterio 11: la apariencia en las respuestas de la sesión', () => {
  let ctx: AppApariencia;
  let esc: Escenario048;

  beforeAll(async () => {
    ctx = await crearApp048();
  });
  beforeEach(async () => {
    esc = await prepararEscenario048(ctx);
    await sembrarColores(esc.e.B.id, '#000000', '#111111');
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  const ingresar = (usuario: UsuarioDePrueba, nombreCorto = 'academia-a') =>
    pedir(ctx, 'post', `/api/a/${nombreCorto}/sesion`, { cuerpo: { usuario: usuario.dni, clave: CLAVE_COMUN } });
  const sesion = (usuario: UsuarioDePrueba) =>
    pedir(ctx, 'get', '/api/sesion', { cookie: cookieDeUsuario(usuario, AHORA_PRUEBAS) });
  const cambiarClave = (usuario: UsuarioDePrueba) =>
    pedir(ctx, 'post', '/api/sesion/clave', {
      cookie: cookieDeUsuario(usuario, AHORA_PRUEBAS),
      cuerpo: { claveActual: CLAVE_COMUN, claveNueva: CLAVE_NUEVA },
    });

  /** Las tres respuestas de un usuario, en un orden que no invalida las cookies: el cambio de contraseña va al final. */
  const lasTres = async (usuario: UsuarioDePrueba): Promise<[string, Respuesta][]> => [
    ['ingreso', await ingresar(usuario)],
    ['GET /api/sesion', await sesion(usuario)],
    ['cambio de contraseña', await cambiarClave(usuario)],
  ];

  describe.each(ROLES)('%s', (rol) => {
    it('las tres respuestas traen los colores de su academia y nada más de la apariencia', async () => {
      await sembrarColores(esc.e.A.id, '#222222', '#333333');

      for (const [nombre, respuesta] of await lasTres(esc.e[rol])) {
        expect(academiaDe(respuesta), nombre).toEqual({
          ...A,
          apariencia: { colorBotones: '#222222', colorEncabezados: '#333333' },
        });
        expect(respuesta.texto, nombre).not.toContain(esc.e.A.id);
        expect(respuesta.texto, nombre).not.toContain(esc.e.superadmin.id);
        expect(respuesta.texto, nombre).not.toMatch(/actualizadoEn|creadoEn|fondos|#000000|#111111/);
      }
    });

    it('sin nada elegido, las tres responden como hoy, sin la clave apariencia', async () => {
      for (const [nombre, respuesta] of await lasTres(esc.e[rol])) {
        expect(academiaDe(respuesta), nombre).toEqual(A);
        expect(respuesta.texto, nombre).not.toContain('apariencia');
      }
    });
  });

  it.each([
    ['solo los botones', '#222222', null, { colorBotones: '#222222' }],
    ['solo los encabezados', null, '#333333', { colorEncabezados: '#333333' }],
  ])('con %s elegidos trae solo eso', async (_nombre, botones, encabezados, apariencia) => {
    await sembrarColores(esc.e.A.id, botones, encabezados);

    for (const [nombre, respuesta] of await lasTres(esc.e.adminA)) {
      expect(academiaDe(respuesta), nombre).toEqual({ ...A, apariencia });
    }
  });

  it('con la fila en null no trae la clave', async () => {
    await sembrarColores(esc.e.A.id, null, null);

    expect(academiaDe(await sesion(esc.e.adminA))).toEqual(A);
  });

  it('con el cambio de contraseña pendiente también llegan los colores, en el ingreso, en la sesión y al cambiarla', async () => {
    await sembrarColores(esc.e.A.id, '#222222', '#333333');
    await actualizarUsuario(esc.e.A.id, esc.e.alumnoA.id, { debe_cambiar_clave: true });

    for (const [nombre, respuesta] of await lasTres(esc.e.alumnoA)) {
      expect((academiaDe(respuesta) as Record<string, unknown>)['apariencia'], nombre).toEqual({
        colorBotones: '#222222',
        colorEncabezados: '#333333',
      });
      const usuario = respuesta.body['usuario'] as Record<string, unknown>;
      expect(usuario['debeCambiarClave'], nombre).toBe(nombre !== 'cambio de contraseña');
    }
  });

  it('con la sesión de A nunca llegan los de B, ni con trampas en la dirección o en las cabeceras', async () => {
    await sembrarColores(esc.e.A.id, '#222222', null);

    const conTrampas = await pedir(ctx, 'get', `/api/sesion?academiaId=${esc.e.B.id}&nombreCorto=academia-b`, {
      cookie: esc.cookies.admin,
      headers: { 'x-academia-id': esc.e.B.id, 'x-nombre-corto': 'academia-b' },
    });
    const deB = await sesion(esc.e.adminB);

    expect(academiaDe(conTrampas)).toEqual({ ...A, apariencia: { colorBotones: '#222222' } });
    expect((academiaDe(deB) as Record<string, unknown>)['apariencia']).toEqual({
      colorBotones: '#000000',
      colorEncabezados: '#111111',
    });
  });

  it('A sin colores no toma los de B en ninguna de las tres', async () => {
    for (const [nombre, respuesta] of await lasTres(esc.e.secretariaA)) {
      expect(academiaDe(respuesta), nombre).toEqual(A);
      expect(respuesta.texto, nombre).not.toMatch(/#000000|#111111/);
    }
  });

  it('un cambio del Superadmin se ve en la siguiente petición de la misma sesión, y al restablecer desaparece', async () => {
    expect(academiaDe(await sesion(esc.e.adminA))).toEqual(A);

    exigir200(await guardar(ctx, esc.e.A.id, colores('#444444', null), esc.cookies.superadmin));
    expect(academiaDe(await sesion(esc.e.adminA))).toEqual({ ...A, apariencia: { colorBotones: '#444444' } });

    exigir200(await guardar(ctx, esc.e.A.id, SIN_COLORES, esc.cookies.superadmin));
    expect(academiaDe(await sesion(esc.e.adminA))).toEqual(A);
  });
});
