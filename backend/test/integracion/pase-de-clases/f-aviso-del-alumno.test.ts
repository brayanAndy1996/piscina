// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaTotal } from '../../utilidades/escenario-agenda';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import { crearUsuarioDePrueba, cookieDeUsuario } from '../../utilidades/usuarios';
import { CODIGO_BLOQUEO, MENSAJE_BLOQUEO } from '../cuenta-pago/utilidades-b';
import {
  AHORA,
  type AlumnoExtra,
  alumnoDeMarzo,
  cookieDelAlumno,
  enLima,
  type Escenario045,
  resumen,
  sesiones,
} from '../clases-extra/utilidades';
import { cerrarMarzo, cuerpo200, prepararEscenarioDe045b, RUTA_POR_PROGRAMAR, VIE16_ABR } from './utilidades';

// Criterio 32 (crítico el acceso; P-4, D-14, HU-33): `GET /api/mi-panel/clases-por-programar` da `{ hoy, hasta, porProgramar }`, solo del alumno de la sesión. `VER_CARNET` con alcance `PROPIO`: los demás roles, 403; sin sesión o con la del Superadmin, 401; 404 sin alumno; con la cuenta bloqueada, el 403 de la 043a.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])('el aviso del alumno (criterio 32), con TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDe045b(ctx, { rutasDeAvisos: true });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const pedir = (cookie: string | undefined, consulta = '') =>
    ctx.http.get(`${RUTA_POR_PROGRAMAR}${consulta}`, { cookie });
  const aviso = async (a: AlumnoExtra, instante = AHORA) => {
    ctx.reloj.fijar(instante);
    return cuerpo200(await pedir(cookieDelAlumno(a, instante)));
  };

  it('el alumno ve las suyas: { hoy, hasta, porProgramar }, sin caché y sin escribir', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 4 });
    ctx.reloj.fijar(AHORA);
    const antes = await instantaneaTotal(esc);

    const respuesta = await pedir(cookieDelAlumno(a, AHORA));

    expect(cuerpo200(respuesta)).toEqual({ hoy: '2027-03-22', hasta: '2027-03-31', porProgramar: 3 });
    expect(respuesta.cacheControl).toContain('no-store');
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('cada alumno ve solo lo suyo, también con el mismo DNI en B, e ignora los ids que mande', async () => {
    const uno = await alumnoDeMarzo(esc, { usadas: 4 });
    const otro = await alumnoDeMarzo(esc, { usadas: 6 });
    const mismaPersonaEnB = await alumnoDeMarzo(esc, { academia: 'B', usadas: 2, dni: uno.dni });

    const deUno = await aviso(uno);
    const deOtro = await aviso(otro);
    const deB = await aviso(mismaPersonaEnB);
    const conIds = await pedir(
      cookieDelAlumno(uno, AHORA),
      `?alumnoId=${otro.alumnoId}&id=${otro.alumnoId}&academiaId=${esc.e.B.id}&usuarioId=${otro.usuarioId}`,
    );

    expect([deUno['porProgramar'], deOtro['porProgramar'], deB['porProgramar']]).toEqual([3, 1, 5]);
    expect(cuerpo200(conIds)).toEqual(deUno);
  });

  it('sin mensualidad del mes, 0: el 31/03 a las 23:59:59.999 cuenta marzo y el 01/04 a las 00:00, ya no', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 4 });

    const alFinal = await aviso(a, enLima('2027-03-31', '23:59:59.999'));
    const enAbril = await aviso(a, enLima('2027-04-01', '00:00'));

    expect(alFinal).toEqual({ hoy: '2027-03-31', hasta: '2027-03-31', porProgramar: 8 });
    expect(enAbril).toEqual({ hoy: '2027-04-01', hasta: '2027-04-30', porProgramar: 0 });
  });

  it('administrador, secretaria y entrenador reciben 403 SIN_PERMISO; sin sesión o con la del Superadmin, 401', async () => {
    await alumnoDeMarzo(esc, { usadas: 4 });
    const superadmin = await crearSuperadminDePrueba();
    const c = sesiones(ctx, esc, AHORA);

    for (const rol of ['admin', 'secretaria', 'entrenador'] as const) {
      expect(resumen(await pedir(c[rol])), rol).toEqual([403, 'SIN_PERMISO']);
    }
    for (const cookie of [undefined, cookieDeSesion(superadmin, AHORA), 'aq_sesion=no-es-un-token']) {
      expect(resumen(await pedir(cookie))).toEqual([401, 'NO_AUTENTICADO']);
    }
  });

  it('una cuenta de alumno sin alumno, 404; HEAD y POST no existen', async () => {
    const usuario = await crearUsuarioDePrueba({ academiaId: A(), rol: 'ALUMNO', dni: '70000045' });
    ctx.reloj.fijar(AHORA);
    const cookie = cookieDeUsuario({ id: usuario.id, academiaId: A(), rol: 'ALUMNO' }, AHORA);

    const sinAlumno = await pedir(cookie);
    const head = await ctx.http.enviar('HEAD', RUTA_POR_PROGRAMAR, { cookie });
    const post = await ctx.http.enviar('POST', RUTA_POR_PROGRAMAR, { cookie, cuerpo: {} });

    expect(resumen(sinAlumno)).toEqual([404, 'NO_ENCONTRADO']);
    expect([head.status, post.status]).toEqual([404, 404]);
  });

  it('con la cuenta bloqueada, el 403 de la 043a y nada más', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 4, pagado: true });
    await cerrarMarzo(a);
    const el16 = enLima(VIE16_ABR, '10:00');
    ctx.reloj.fijar(el16);

    const respuesta = await pedir(cookieDelAlumno(a, el16));

    expect(respuesta.status, respuesta.texto).toBe(403);
    expect(respuesta.body).toEqual({ codigo: CODIGO_BLOQUEO, mensaje: MENSAJE_BLOQUEO });
  });
});
