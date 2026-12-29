// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_042,
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  CLAVE_ELEGIDA,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  filasDelAlumno,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  cambiarDni,
  cookieDelIngreso,
  debeCambiarEn,
  ingresar,
  prepararCambioDeDni,
  putDatos,
  type Resp,
} from '../../utilidades/datos-alumno-042-dni';
import { type AppInscripciones, conRetencion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { retenerUsuarios } from '../../utilidades/caja';
import { actualizarUsuario, dniInventado, leerUsuario, QUINCE_MINUTOS } from '../../utilidades/usuarios';

// Criterios 12 (usuario y sesiones; el carnet que sigue marcando asistencia está en dni-pagos.test.ts), 13 (nombre), 14 (contraseña
// inicial y bloqueo) y 15 (la contraseña elegida es el DNI nuevo).

const { destino, lineas } = crearDestinoDeRegistro();
let ctx: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;

beforeAll(async () => {
  ctx = await crearApp042({ nivelRegistro: 'trace', destinoRegistro: destino });
  app = ctx.app;
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  ctx.reloj.fijar(AHORA_042);
  e = await crearEscenario042();
  lineas.length = 0;
});

const s = () => cookie042(e.secretariaA);
const sesion = (cookie: string) => ctx.http.get('/api/sesion', { cookie });
const cuentaDe = async (x: AlumnoSembrado042) => (await leerUsuario(e.A.id, x.cuenta!.id))!;

describe('criterio 12: cambiar el DNI cambia el usuario y cierra las sesiones', () => {
  it('criterio 12: el alumno y la cuenta quedan con N, sube la versión y la cookie de X deja de valer', async () => {
    const x = await sembrarAlumno042(e);
    const otro = await sembrarAlumno042(e);
    const cookieDeX = cookieDelIngreso(await ingresar(ctx.http, x.dni, CLAVE_ELEGIDA));
    const cookieDeOtro = cookieDelIngreso(await ingresar(ctx.http, otro.dni, CLAVE_ELEGIDA));
    expect((await sesion(cookieDeX)).status).toBe(200);
    const antes = await cuentaDe(x);
    const alumnoAntes = (await filasDelAlumno(e.A.id, x.id)).alumno!;
    const n = dniInventado();

    const respuesta = await cambiarDni(app, x.id, s(), n);

    expect(respuesta.body['cambios']).toEqual(['alumno.dni']);
    const despues = await cuentaDe(x);
    expect(despues.dni).toBe(n);
    expect(despues.version_token).toBe(antes.version_token + 1);
    expect(despues.clave_hash).toBe(antes.clave_hash);
    expect(despues.estado).toBe(antes.estado);
    expect(despues.debe_cambiar_clave).toBe(false);
    const alumnoDespues = (await filasDelAlumno(e.A.id, x.id)).alumno!;
    expect(alumnoDespues['dni']).toBe(n);
    expect(alumnoDespues['qr_token']).toBe(alumnoAntes['qr_token']);
    expect(alumnoDespues['qr_generado_en']).toBe(alumnoAntes['qr_generado_en']);
    const despuesDeX = await sesion(cookieDeX);
    expect(despuesDeX.status, despuesDeX.texto).toBe(401);
    expect((await sesion(cookieDeOtro)).status, 'la sesión de otro alumno sigue viva').toBe(200);
  });

  it('criterio 12: X entra con N y su misma contraseña; con V recibe el mismo 401 que un DNI que no existe', async () => {
    const x = await sembrarAlumno042(e);
    const n = dniInventado();

    await cambiarDni(app, x.id, s(), n);

    const conN = await ingresar(ctx.http, n, CLAVE_ELEGIDA);
    expect(conN.status, conN.texto).toBe(200);
    expect(debeCambiarEn(conN)).toBe(false);
    const conV = await ingresar(ctx.http, x.dni, CLAVE_ELEGIDA);
    const inexistente = await ingresar(ctx.http, dniInventado(), CLAVE_ELEGIDA);
    expect([conV.status, conV.body?.['codigo']]).toEqual([401, 'CREDENCIALES_INVALIDAS']);
    expect(conV.texto).toBe(inexistente.texto);
  });

  it('criterio 12: un ingreso con V que ya se estaba verificando no termina en sesión', async () => {
    const x = await sembrarAlumno042(e);
    const n = dniInventado();
    const enviarCambio = await prepararCambioDeDni(app, x.id, s(), n);
    let ingreso: Awaited<ReturnType<typeof ingresar>> | undefined;
    let cambio: Resp | undefined;

    const { todasEsperaron } = await conRetencion<unknown>({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [x.cuenta!.id]),
      enviar: [
        async () => (cambio = await enviarCambio()),
        async () => (ingreso = await ingresar(ctx.http, x.dni, CLAVE_ELEGIDA)),
      ],
      enOrden: true,
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, 'el ingreso debe quedar detrás del cambio').toBe(true);
    expect(cambio!.status, cambio!.texto).toBe(200);
    expect([ingreso!.status, ingreso!.body?.['codigo']], ingreso!.texto).toEqual([401, 'CREDENCIALES_INVALIDAS']);
    expect(ingreso!.headers.get('set-cookie')).toBeNull();
  });
});

describe('criterio 13: el nombre nuevo llega a la cuenta sin cerrar sesiones', () => {
  it('criterio 13: nombres y apellidos se copian a la cuenta y X los ve en su siguiente petición con la misma cookie', async () => {
    const x = await sembrarAlumno042(e);
    const cookieDeX = cookieDelIngreso(await ingresar(ctx.http, x.dni, CLAVE_ELEGIDA));
    const antes = await cuentaDe(x);
    const leidos = await leerDatos(app, x.id, s());

    const respuesta = await putDatos(
      app,
      x.id,
      cuerpoDesde(leidos, { alumno: { nombres: 'Valentina', apellidos: 'Paredes Vega' } }),
      s(),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    const despues = await cuentaDe(x);
    expect([despues.nombres, despues.apellidos]).toEqual(['Valentina', 'Paredes Vega']);
    expect(despues.version_token).toBe(antes.version_token);
    expect(despues.clave_hash).toBe(antes.clave_hash);
    expect(despues.dni).toBe(antes.dni);
    const deX = await sesion(cookieDeX);
    expect(deX.status, deX.texto).toBe(200);
    expect(deX.body?.['usuario']).toMatchObject({ nombres: 'Valentina', apellidos: 'Paredes Vega' });
  });

  it('criterio 13: ningún otro dato toca la cuenta (ni siquiera se reescribe la fila)', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const antes = (await filasDelAlumno(e.A.id, x.id)).cuenta;
    const leidos = await leerDatos(app, x.id, s());

    const respuesta = await putDatos(
      app,
      x.id,
      cuerpoDesde(leidos, {
        alumno: { telefono: '911222333', correo: 'otro@ejemplo.test', direccion: 'Jr. Nuevo 1' },
        fichaMedica: { alergias: 'Polvo' },
        apoderado: { telefono: '944555666' },
      }),
      s(),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((await filasDelAlumno(e.A.id, x.id)).cuenta).toEqual(antes);
  });

  it('criterio 13: con el DNI y el nombre a la vez, la cuenta queda con los dos y sube la versión una vez', async () => {
    const x = await sembrarAlumno042(e);
    const antes = await cuentaDe(x);
    const n = dniInventado();
    const leidos = await leerDatos(app, x.id, s());

    const respuesta = await putDatos(app, x.id, cuerpoDesde(leidos, { alumno: { dni: n, nombres: 'Valentina' } }), s());

    expect(respuesta.status, respuesta.texto).toBe(200);
    const despues = await cuentaDe(x);
    expect([despues.dni, despues.nombres, despues.version_token]).toEqual([n, 'Valentina', antes.version_token + 1]);
  });
});

describe('criterio 14: contraseña inicial y bloqueo', () => {
  it('criterio 14: quien no cambió su contraseña inicial sigue con la anterior (V) y al entrar con N debe cambiarla', async () => {
    const x = await sembrarAlumno042(e, { cuenta: 'inicial' });
    expect((await leerDatos(app, x.id, s())).cuenta).toEqual({ debeCambiarClave: true });
    const antes = await cuentaDe(x);
    const n = dniInventado();

    const respuesta = await cambiarDni(app, x.id, s(), n);

    expect((respuesta.body['datos'] as { cuenta: unknown }).cuenta).toEqual({ debeCambiarClave: true });
    const despues = await cuentaDe(x);
    expect(despues.clave_hash).toBe(antes.clave_hash);
    expect(despues.debe_cambiar_clave).toBe(true);
    const conVieja = await ingresar(ctx.http, n, x.dni);
    expect(conVieja.status, conVieja.texto).toBe(200);
    expect(debeCambiarEn(conVieja)).toBe(true);
    const conNueva = await ingresar(ctx.http, n, n);
    expect([conNueva.status, conNueva.body?.['codigo']]).toEqual([401, 'CREDENCIALES_INVALIDAS']);
  });

  it('criterio 14: una cuenta bloqueada sigue bloqueada hasta su hora, con sus intentos', async () => {
    const x = await sembrarAlumno042(e);
    const hasta = new Date(AHORA_042.getTime() + QUINCE_MINUTOS);
    await actualizarUsuario(e.A.id, x.cuenta!.id, { intentos_fallidos: 5, bloqueado_hasta: hasta });
    const n = dniInventado();

    await cambiarDni(app, x.id, s(), n);

    const despues = await cuentaDe(x);
    expect([despues.intentos_fallidos, despues.bloqueado_hasta?.getTime()]).toEqual([5, hasta.getTime()]);
    const bloqueado = await ingresar(ctx.http, n, CLAVE_ELEGIDA);
    expect([bloqueado.status, bloqueado.body?.['codigo']], bloqueado.texto).toEqual([423, 'CUENTA_BLOQUEADA']);
    ctx.reloj.fijar(new Date(hasta.getTime() + 1000));
    expect((await ingresar(ctx.http, n, CLAVE_ELEGIDA)).status).toBe(200);
  });

  it('criterio 14: los intentos fallidos que aún no bloquean tampoco se borran', async () => {
    const x = await sembrarAlumno042(e);
    await actualizarUsuario(e.A.id, x.cuenta!.id, { intentos_fallidos: 3 });

    await cambiarDni(app, x.id, s(), dniInventado());

    expect((await cuentaDe(x)).intentos_fallidos).toBe(3);
  });
});

describe('criterio 15: la contraseña no puede quedar igual al usuario', () => {
  it('criterio 15: si X había elegido N como contraseña, se guarda, no cambia la contraseña y se le exige cambiarla', async () => {
    const n = dniInventado();
    const x = await sembrarAlumno042(e, { clave: n });
    const antes = await cuentaDe(x);

    const respuesta = await cambiarDni(app, x.id, s(), n);

    expect(respuesta.body['cambios']).toEqual(['alumno.dni']);
    const despues = await cuentaDe(x);
    expect(despues.dni).toBe(n);
    expect(despues.clave_hash).toBe(antes.clave_hash);
    expect(despues.debe_cambiar_clave).toBe(true);
    expect(despues.version_token).toBe(antes.version_token + 1);
    const conN = await ingresar(ctx.http, n, n);
    expect(conN.status, conN.texto).toBe(200);
    expect(debeCambiarEn(conN)).toBe(true);
    const panel = await ctx.http.get('/api/mi-panel', { cookie: cookieDelIngreso(conN) });
    expect([panel.status, panel.body?.['codigo']]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
  });

  it('criterio 15: ni la auditoría ni el registro técnico dicen que coincidían', async () => {
    const n = dniInventado();
    const x = await sembrarAlumno042(e, { clave: n });
    const control = await sembrarAlumno042(e);
    await cambiarDni(app, control.id, s(), dniInventado());
    lineas.length = 0;

    const respuesta = await cambiarDni(app, x.id, s(), n);

    const [deControl, deX] = [control.id, x.id];
    const entradas = await auditoriaDeEdiciones(e.A.id);
    const entradaDe = (id: string) => entradas.find((entrada) => entrada.entidad_id === id);
    expect(entradaDe(deX)?.datos_despues).toEqual(entradaDe(deControl)?.datos_despues);
    expect(JSON.stringify(entradaDe(deX))).not.toContain(n);
    expect(Object.keys(respuesta.body).sort()).toEqual(['cambios', 'datos']);
    const registro = JSON.stringify(lineasJson(lineas));
    expect(registro).not.toContain(n);
    expect(registro).not.toMatch(/coincid|igual/i);
  });

  it('criterio 15: con otra contraseña no se le exige cambiarla', async () => {
    const x = await sembrarAlumno042(e);

    await cambiarDni(app, x.id, s(), dniInventado());

    expect((await cuentaDe(x)).debe_cambiar_clave).toBe(false);
  });
});
