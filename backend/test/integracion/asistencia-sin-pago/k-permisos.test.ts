// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EscenarioDeAsistencia, marcar, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { dniInventado } from '../../utilidades/usuarios';
import { cookieDeAlumno, estadoYCodigo, ir, prepararB } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  darPermiso,
  exigirOk,
  exigirRutasDe043b,
  idInexistente,
  LUN_1,
  LUN_8,
  permisos,
  RUTA_SIN_PAGO,
  rutaAviso,
  rutaPermiso,
  sinPago,
  usadas,
} from './utilidades';

// Criterio 36 (crítico, sección 2.1, D-23, D-29): las rutas nuevas piden `REGISTRAR_INSCRIPCION_Y_COBRO` y el marcado conserva `REGISTRAR_ASISTENCIA`. `ENTRENADOR` y `ALUMNO`, 403; sin sesión o con la del
// Superadmin, 401. Un alumno, un permiso o una asistencia de B son el 404 de siempre, y un permiso en B no deja pasar en A a la misma persona.

describe('043b: permisos y aislamiento (criterio 36)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;
  let asistenciaId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc);
    await darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, ana.alumnoId, 4);
    asistenciaId = (await asistir(ctx, esc, ana, LUN_1)).asistencia.id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  type Ruta = { nombre: string; pedir: (cookie?: string) => Promise<RespuestaCarnet> };
  const rutas = (alumnoId = ana.alumnoId): Ruta[] => [
    {
      nombre: 'activar',
      pedir: (cookie) => ctx.http.enviar('PUT', rutaPermiso(alumnoId), { cookie, cuerpo: { tope: 5 } }),
    },
    { nombre: 'retirar', pedir: (cookie) => ctx.http.enviar('DELETE', rutaPermiso(alumnoId), { cookie }) },
    { nombre: 'pendientes', pedir: (cookie) => ctx.http.get(RUTA_SIN_PAGO, { cookie }) },
    {
      nombre: 'ya avisé',
      pedir: (cookie) => ctx.http.post(rutaAviso(alumnoId), { asistenciaIds: [asistenciaId] }, { cookie }),
    },
  ];
  const foto = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  it.each(['admin', 'secretaria'] as const)('el rol %s usa las cuatro', async (rol) => {
    const cookies = ir(ctx, esc, LUN_1, '20:00');

    for (const ruta of rutas()) exigirOk(await ruta.pedir(cookies[rol]), `${rol}, ${ruta.nombre}`);
  });

  it('ENTRENADOR y ALUMNO reciben 403 SIN_PERMISO, sin datos y sin escribir', async () => {
    const cookies = ir(ctx, esc, LUN_1, '20:00');
    const antes = await foto();

    for (const [rol, cookie] of [
      ['entrenador', cookies.entrenador],
      ['el propio alumno', cookieDeAlumno(ctx, ana)],
    ] as const) {
      for (const ruta of rutas()) {
        const r = await ruta.pedir(cookie);
        expect(estadoYCodigo(r), `${rol}, ${ruta.nombre}: ${r.texto}`).toEqual([403, 'SIN_PERMISO']);
        expect(r.texto).not.toContain(ana.dni);
      }
    }

    expect(await foto()).toEqual(antes);
  });

  it('sin sesión o con la del Superadmin, 401', async () => {
    ir(ctx, esc, LUN_1, '20:00');
    const antes = await foto();

    for (const cookie of [undefined, cookieDeSesion(esc.e.superadmin, ctx.reloj.ahora())]) {
      for (const ruta of rutas()) {
        const r = await ruta.pedir(cookie);
        expect(estadoYCodigo(r), `${ruta.nombre}: ${r.texto}`).toEqual([401, 'NO_AUTENTICADO']);
      }
    }

    expect(await foto()).toEqual(antes);
  });

  it('un alumno de B con la sesión de A es el mismo 404 que uno que no existe, sin escribir', async () => {
    const deB = await alumno(esc, { academia: 'B' });
    const cookies = ir(ctx, esc, LUN_1, '20:00');
    await darPermiso(ctx, cookies.secretariaB, deB.alumnoId, 4);
    const asistenciaB = (await asistir(ctx, esc, deB, LUN_8)).asistencia.id;
    const sesionA = ir(ctx, esc, LUN_8, '20:00').secretaria;
    const antes = await foto();
    const escrituras = (alumnoId: string): Ruta[] => [
      rutas(alumnoId)[0] as Ruta,
      rutas(alumnoId)[1] as Ruta,
      {
        nombre: 'ya avisé',
        pedir: (cookie) => ctx.http.post(rutaAviso(alumnoId), { asistenciaIds: [asistenciaB] }, { cookie }),
      },
    ];
    const inexistentes = escrituras(idInexistente());

    for (const [i, ruta] of escrituras(deB.alumnoId).entries()) {
      const ajeno = await ruta.pedir(sesionA);
      const inexistente = await (inexistentes[i] as Ruta).pedir(sesionA);
      expect(ajeno.status, `${ruta.nombre}: ${ajeno.texto}`).toBe(404);
      expect(ajeno.body).toEqual(inexistente.body);
    }

    expect(await foto()).toEqual(antes);
    expect(await usadas(deB)).toEqual([1]);
  });

  it('las listas de cada academia no traen nada de la otra, con cualquier id en la dirección', async () => {
    const deB = await alumno(esc, { academia: 'B', nombres: 'Bruno', apellidos: 'Soloenb' });
    const cookies = ir(ctx, esc, LUN_1, '20:00');
    await darPermiso(ctx, cookies.secretariaB, deB.alumnoId, 4);
    await asistir(ctx, esc, deB, LUN_8);
    const despues = ir(ctx, esc, LUN_8, '20:00');

    const enA = await ctx.http.get(`${RUTA_SIN_PAGO}?academiaId=${esc.e.B.id}&alumnoId=${deB.alumnoId}`, {
      cookie: despues.secretaria,
    });
    const enB = await ctx.http.get(RUTA_SIN_PAGO, { cookie: despues.secretariaB });

    expect(enA.texto).not.toContain(deB.alumnoId);
    expect(enA.texto).not.toContain('Soloenb');
    expect(enB.texto).toContain(deB.alumnoId);
    expect(enB.texto).not.toContain(ana.alumnoId);
  });

  it('un permiso en B no deja pasar en A a la misma persona, y el QR de A no sirve en B', async () => {
    const dni = dniInventado();
    const enA = await alumno(esc, { dni });
    const enB = await alumno(esc, { academia: 'B', dni });
    const cookies = ir(ctx, esc, LUN_1, '10:00');
    await darPermiso(ctx, cookies.secretariaB, enB.alumnoId, 4);
    const lectura = ir(ctx, esc, LUN_1, '18:05');

    const detalles = rechazoDe(await marcar(ctx, 'QR', lectura.secretaria, enA), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
    expect(detalles).not.toHaveProperty('permisoSinPago');
    const cruzado = await marcar(ctx, 'QR', lectura.secretariaB, enA);
    expect(estadoYCodigo(cruzado), cruzado.texto).toEqual([404, 'QR_NO_RECONOCIDO']);
    const manual = await marcar(ctx, 'MANUAL', lectura.secretaria, enB);
    expect(estadoYCodigo(manual), manual.texto).toEqual([404, 'NO_ENCONTRADO']);

    expect(await sinPago(enA)).toEqual([]);
    expect(await permisos(enA)).toEqual([]);
    expect(await usadas(enB)).toEqual([0]);
  });

  it('el marcado con permiso lo hacen quienes ya registran asistencia: el ENTRENADOR recibe 403', async () => {
    const cookies = ir(ctx, esc, LUN_8, '18:05');
    const antes = await foto();

    const r = await marcar(ctx, 'QR', cookies.entrenador, ana);

    expect(estadoYCodigo(r), r.texto).toEqual([403, 'SIN_PERMISO']);
    expect(await foto()).toEqual(antes);
  });
});
