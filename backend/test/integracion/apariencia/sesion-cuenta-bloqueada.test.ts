// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarColores } from '../../utilidades/escenario-apariencia';
import { type AppCarnet, crearAppCarnet, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { CLAVE_COMUN, hashDeClave } from '../../utilidades/usuarios';
import {
  cookieDeAlumno,
  DIA_16,
  deudor,
  exigirBloqueada,
  ingresar,
  ir,
  prepararB,
  usuarioDe,
} from '../cuenta-pago/utilidades-b';

// Criterio 11 (crítico): las tres respuestas de la sesión traen `usuario.academia.apariencia` también con la cuenta del alumno bloqueada por falta de pago (043a).

const CLAVE_NUEVA = 'Otra-Clave-Nueva-2027';
const APARIENCIA = { colorBotones: '#222222', colorEncabezados: '#333333' };

describe('criterio 11: la apariencia con la cuenta bloqueada', () => {
  let ctx: AppCarnet | undefined;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('las tres respuestas traen los colores de su academia y siguen diciendo que la cuenta está bloqueada', async () => {
    const app = ctx!;
    const esc = await prepararB(app);
    ir(app, esc, DIA_16);
    const alumno = await deudor(app, esc);
    await ejecutarComo(
      'propietario',
      'UPDATE usuarios SET clave_hash = $3, debe_cambiar_clave = false WHERE academia_id = $1::uuid AND id = $2::uuid',
      [alumno.academiaId, alumno.usuarioId, await hashDeClave(CLAVE_COMUN)],
      { academiaId: alumno.academiaId },
    );
    const cookie = cookieDeAlumno(app, alumno);
    await exigirBloqueada(app, cookie);
    await sembrarColores(esc.e.A.id, APARIENCIA.colorBotones, APARIENCIA.colorEncabezados);
    await sembrarColores(esc.e.B.id, '#000000', '#111111');

    const respuestas: [string, RespuestaCarnet][] = [
      ['ingreso', await ingresar(app, alumno.dni)],
      ['GET /api/sesion', await app.http.get('/api/sesion', { cookie })],
      [
        'cambio de contraseña',
        await app.http.post('/api/sesion/clave', { claveActual: CLAVE_COMUN, claveNueva: CLAVE_NUEVA }, { cookie }),
      ],
    ];

    for (const [nombre, respuesta] of respuestas) {
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const usuario = usuarioDe(respuesta);
      expect(usuario['cuentaBloqueada'], nombre).toBe(true);
      expect((usuario['academia'] as Record<string, unknown>)['apariencia'], nombre).toEqual(APARIENCIA);
    }
  });
});
