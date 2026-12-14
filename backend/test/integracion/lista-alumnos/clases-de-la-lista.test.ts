import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  desactivarClase,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { NOVIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  CLAVES_DE_LA_CLASE_CON_CONTEO,
  CLAVES_DE_LAS_CLASES_DE_LA_LISTA,
  clasesDeLaListaDe,
  exigirRutaDeLasClasesDeLaLista,
  pedirClasesDeLaLista,
  RUTA_CLASES_DE_LA_LISTA,
} from '../../utilidades/lista-alumnos-025b';

// Pruebas no protegidas de la 025b, criterio 29 (`GET /api/alumnos/clases`): las clases activas de la academia, por día, hora de inicio, nivel e id, cada una con exactamente `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`,
// `total` y `pagoPendiente`; `mes` es M; los parámetros se ignoran; `Cache-Control: no-store`; los mismos 401 y 403 del criterio 1 (el entrenador y el alumno, 403); solo lectura. El reloj está en el 11/11/2026 a las 10:00 de Lima.

describe('criterio 29: GET /api/alumnos/clases', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDeAsistencia(ctx);
    ctx.reloj.fijar(AHORA_007);
    exigirRutaDeLasClasesDeLaLista(ctx.app);
    const { e } = esc;
    // El lunes de 18:00: dos pagados, una reserva de 24 horas y un Yape en verificación (cuatro personas, dos con el pago pendiente).
    for (const apellidos of ['UnoZq', 'DosZq']) {
      await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
        claseIds: [e.lunes.id],
        apellidos,
      });
    }
    await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [e.lunes.id],
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      apellidos: 'ReservaZq',
    });
    await sembrarEnVerificacion(e, { claseIds: [e.lunes.id], ahora: AHORA_007, mes: NOVIEMBRE, apellidos: 'YapeZq' });
    // El viernes: una matrícula cancelada, que no cuenta.
    await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'CANCELADA' }],
      claseIds: [e.viernes.id],
      apellidos: 'CanceladaZq',
    });
    // El miércoles se desactiva (con una matrícula): no sale en las opciones. B tiene sus matrículas en su lunes.
    await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.miercoles.id],
      apellidos: 'EnInactivaZq',
    });
    await desactivarClase(e.A.id, e.miercoles.id);
    await sembrarAlumno(esc, {
      academia: 'B',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.lunesB.id],
      apellidos: 'DeBZq',
    });
    alumno = await crearAlumnoDeNoviembre(undefined, esc, { claseIds: [esc.martes08.id], apellidos: 'ComoAlumnoZq' });
  }, 180_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (cookie: string | undefined = esc.cookies.secretaria, opciones = {}) =>
    pedirClasesDeLaLista(ctx.app, cookie, opciones);

  it('responde 200 con no-store y exactamente mes y clases; cada clase con sus siete claves; mes es M', async () => {
    const respuesta = await pedir();

    const lectura = clasesDeLaListaDe(respuesta);
    expect(respuesta.headers['cache-control']).toBe('no-store');
    expect(Object.keys(lectura).sort()).toEqual(CLAVES_DE_LAS_CLASES_DE_LA_LISTA);
    expect(lectura.mes).toBe('2026-11');
    expect(lectura.clases.length).toBeGreaterThan(0);
    for (const clase of lectura.clases) expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE_CON_CONTEO);
  });

  it('solo las clases activas de A, con total y pagoPendiente del mes en curso: el lunes de 18:00 tiene 4 y 2; la del miércoles (inactiva) y las de B no salen', async () => {
    const respuesta = await pedir();

    const { clases } = clasesDeLaListaDe(respuesta);
    const porId = new Map(clases.map((clase) => [clase.id, clase]));
    expect(porId.get(esc.e.lunes.id)).toMatchObject({
      nivel: 'BASICO',
      diaSemana: 1,
      horaInicio: '18:00',
      horaFin: '19:00',
      total: 4,
      pagoPendiente: 2,
    });
    expect(porId.get(esc.e.viernes.id)).toMatchObject({ total: 0, pagoPendiente: 0 });
    expect(porId.get(esc.martes08.id)).toMatchObject({ total: 1, pagoPendiente: 0 });
    expect(porId.has(esc.e.miercoles.id), 'inactiva').toBe(false);
    expect(porId.has(esc.e.lunesB.id), 'de B').toBe(false);
    expect(respuesta.texto).not.toContain(esc.e.B.id);
  });

  it('van por día, hora de inicio, nivel e id: el lunes de 18:00 antes que el de 19:00 y estos antes que el martes', async () => {
    const { clases } = clasesDeLaListaDe(await pedir());

    const orden = clases.map((clase) => [clase.diaSemana, clase.horaInicio]);
    expect(orden).toEqual(
      [...orden].sort((a, b) => (a[0] as number) - (b[0] as number) || String(a[1]).localeCompare(String(b[1]))),
    );
    const posicion = (id: string) => clases.findIndex((clase) => clase.id === id);
    expect(posicion(esc.e.lunes.id)).toBeLessThan(posicion(esc.lunes19.id));
    expect(posicion(esc.lunes19.id)).toBeLessThan(posicion(esc.martes08.id));
  });

  it('la secretaria y el administrador reciben lo mismo; el administrador de B, solo lo suyo', async () => {
    const deLaSecretaria = await pedir(esc.cookies.secretaria);
    const delAdmin = await pedir(esc.cookies.admin);
    const deB = await pedir(esc.cookies.adminB);

    expect([delAdmin.status, delAdmin.texto]).toEqual([200, deLaSecretaria.texto]);
    const clasesDeB = clasesDeLaListaDe(deB).clases;
    expect(clasesDeB.map((clase) => clase.id)).toContain(esc.e.lunesB.id);
    expect(clasesDeB.find((clase) => clase.id === esc.e.lunesB.id)).toMatchObject({ total: 1, pagoPendiente: 0 });
    expect(deB.texto).not.toContain(esc.e.lunes.id);
  });

  it('los parámetros de la dirección, las cabeceras y un cuerpo se ignoran: la respuesta es la misma', async () => {
    const base = await pedir();

    const conParametros = await pedir(esc.cookies.secretaria, {
      ruta: `${RUTA_CLASES_DE_LA_LISTA}?claseId=${esc.e.lunes.id}&mes=SIGUIENTE&academiaId=${esc.e.B.id}&texto=ana`,
      headers: { 'X-Academia-Id': esc.e.B.id },
      cuerpo: { claseId: randomUUID() },
    });

    expect([conParametros.status, conParametros.texto]).toEqual([200, base.texto]);
  });

  it('sin sesión 401; el entrenador y el alumno, 403 SIN_PERMISO sin datos; HEAD y los métodos de escritura, 404', async () => {
    expect((await pedirClasesDeLaLista(ctx.app, undefined)).status).toBe(401);
    for (const cookie of [esc.cookies.entrenador, alumno.cookie]) {
      const respuesta = await pedir(cookie);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.body?.['clases']).toBeUndefined();
      expect(respuesta.texto).not.toContain(esc.e.lunes.id);
    }
    for (const metodo of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const respuesta = await pedirCrudo(ctx.app, metodo, RUTA_CLASES_DE_LA_LISTA, {
        cookie: esc.cookies.secretaria,
        cuerpo: metodo === 'HEAD' ? undefined : {},
      });

      expect(respuesta.status, metodo).toBe(404);
    }
  });

  it('es solo lectura: pedirla no cambia ninguna fila', async () => {
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    await pedir();
    await pedir(esc.cookies.adminB);

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });
});
