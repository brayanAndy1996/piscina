// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoSembrado042,
  cookie042,
  crearApp042,
  crearEscenario042,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  cambiarDni,
  debeCambiarEn,
  ingresar,
  prepararCambioDeDni,
  type Resp,
} from '../../utilidades/datos-alumno-042-dni';
import { retenerUsuarios } from '../../utilidades/caja';
import { type AppInscripciones, conRetencion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import { contarAuditoria, crearUsuarioDePrueba, dniInventado, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 18: restablecer deja como contraseña el DNI de hoy, también si el restablecimiento leyó V y el cambio se confirmó antes de
// que escribiera.

let ctx: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;
let secretaria2: UsuarioDePrueba;
let x: AlumnoSembrado042;

beforeAll(async () => {
  ctx = await crearApp042();
  app = ctx.app;
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  e = await crearEscenario042();
  secretaria2 = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'SECRETARIA' });
  x = await sembrarAlumno042(e);
});

const s = () => cookie042(e.secretariaA);

async function restablecer(): Promise<Resp> {
  const r = await ctx.http.post(
    `/api/usuarios/${x.cuenta!.id}/restablecer-clave`,
    {},
    { cookie: cookie042(secretaria2) },
  );
  return { status: r.status, body: r.body ?? {}, texto: r.texto };
}

async function exigirClave(dni: string, sirve: string, noSirve: string): Promise<void> {
  const mala = await ingresar(ctx.http, dni, noSirve);
  expect([mala.status, mala.body?.['codigo']], mala.texto).toEqual([401, 'CREDENCIALES_INVALIDAS']);
  const buena = await ingresar(ctx.http, dni, sirve);
  expect(buena.status, buena.texto).toBe(200);
  expect(debeCambiarEn(buena)).toBe(true);
}

describe('criterio 18: restablecer la contraseña después o a la vez que cambia el DNI', () => {
  it('criterio 18: restablecer después del cambio deja como contraseña N, no V', async () => {
    const n = dniInventado();
    await cambiarDni(app, x.id, s(), n);

    const respuesta = await restablecer();

    expect(respuesta.status, respuesta.texto).toBe(200);
    await exigirClave(n, n, x.dni);
  });

  it.each([
    ['el restablecimiento lee V antes y escribe después del cambio', false],
    ['el cambio llega primero', true],
  ])('criterio 18: %s: queda N', async (_caso, cambioPrimero) => {
    const n = dniInventado();
    const cambiar = await prepararCambioDeDni(app, x.id, s(), n);

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [x.cuenta!.id]),
      // Con la fila de la cuenta retenida, la que se envía primero la toma primero: el restablecimiento lee V y suelta; el cambio, que
      // ya estaba en la cola, la toma antes de que el restablecimiento (calculando el hash) vuelva a pedirla para escribir.
      enviar: cambioPrimero ? [cambiar, restablecer] : [restablecer, cambiar],
      enOrden: true,
      liberar: 'COMMIT',
    });

    expect(todasEsperaron).toBe(true);
    for (const r of resultados) expect(r.status, r.texto).toBe(200);
    await exigirClave(n, n, x.dni);
    expect(await contarAuditoria(e.A.id, 'USUARIO_CLAVE_RESTABLECIDA')).toBe(1);
  });
});
