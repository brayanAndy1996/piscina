// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  AHORA_018,
  anularHabilitacionApi,
  type AlumnoDeRecuperables,
  codigoDe,
  cuerpoHabilitacion,
  fichaDe,
  fichaDeRecuperablesApi,
  habilitacionDe,
  habilitarApi,
  type HabilitacionSembrada,
  leerHabilitacionPorId,
  leerHabilitaciones,
  prepararEscenarioDe018a,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';

// Criterio 3 (crítico, D-23, D-14): con A y B, alumnos con el mismo DNI y habilitaciones en las dos, la ficha de un alumno de A no trae habilitaciones de B ni de otro alumno de A; cualquier ruta con el id de un alumno o de una habilitación de B responde 404 `NO_ENCONTRADO`; `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más; está en `permisos.test.ts`) o en una cabecera no cambian nada. El escaneo y el panel están en `escaneo.test.ts` y `panel-alumno.test.ts`.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima y las sesiones se firman para ese instante; (2) «no cambian nada» es que la respuesta sea idéntica a la de la misma petición sin el parámetro o la cabecera, y que la escritura caiga en la academia de la sesión; (3) la clave de idempotencia es única por academia, así que la misma clave en A y en B no choca; (4) lo que una academia hace sobre ids de la otra no cambia ni una fila de ninguna de las dos.

const DNI_COMUN = '45678912';

describe('aislamiento entre academias y entre alumnos de las clases recuperables (criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof sesionesEn>;
  let deA: AlumnoDeRecuperables;
  let otroDeA: AlumnoDeRecuperables;
  let deB: AlumnoDeRecuperables;
  let habilitacionDeA: HabilitacionSembrada;
  let otraDeA: HabilitacionSembrada;
  let habilitacionDeB: HabilitacionSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    cookies = sesionesEn(ctx, esc, AHORA_018);
    deA = await sembrarAlumnoDeRecuperables(esc, { dni: DNI_COMUN });
    otroDeA = await sembrarAlumnoDeRecuperables(esc);
    deB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B', dni: DNI_COMUN });
    habilitacionDeA = await sembrarHabilitacion(esc, {
      alumnoId: deA.alumnoId,
      matriculaOrigenId: deA.matriculaId,
      cantidad: 3,
      motivo: 'Motivo del alumno de A',
    });
    otraDeA = await sembrarHabilitacion(esc, {
      alumnoId: otroDeA.alumnoId,
      matriculaOrigenId: otroDeA.matriculaId,
      cantidad: 1,
      motivo: 'Motivo del otro alumno de A',
    });
    habilitacionDeB = await sembrarHabilitacion(esc, {
      academia: 'B',
      alumnoId: deB.alumnoId,
      matriculaOrigenId: deB.matriculaId,
      cantidad: 2,
      motivo: 'Motivo del alumno de B',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('la ficha de un alumno de A trae solo sus habilitaciones: ni las del alumno de B con el mismo DNI ni las de otro alumno de A', async () => {
    for (const cookie of [cookies.admin, cookies.secretaria]) {
      const ficha = fichaDe(await fichaDeRecuperablesApi(ctx, cookie, deA.alumnoId));

      expect(ficha.claseRecuperables.map((h) => h.id)).toEqual([habilitacionDeA.id]);
      expect(ficha.claseRecuperables[0]).toMatchObject({ cantidad: 3, motivo: 'Motivo del alumno de A' });
    }
    const deLaB = fichaDe(await fichaDeRecuperablesApi(ctx, cookies.adminB, deB.alumnoId));
    const texto = JSON.stringify(deLaB);

    expect(deLaB.claseRecuperables.map((h) => h.id)).toEqual([habilitacionDeB.id]);
    expect(texto).not.toContain('Motivo del alumno de A');
    expect(texto).not.toContain('Motivo del otro alumno de A');
  });

  it('con el id de un alumno de B, la ficha, habilitar y anular de A responden 404 NO_ENCONTRADO, y no cambian nada (y al revés)', async () => {
    const antesA = await instantaneaDeLaAcademia(esc.e.A.id);
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);

    const respuestas = [
      await fichaDeRecuperablesApi(ctx, cookies.admin, deB.alumnoId),
      await fichaDeRecuperablesApi(ctx, cookies.secretaria, deB.alumnoId),
      await habilitarApi(ctx, cookies.admin, deB.alumnoId),
      await anularHabilitacionApi(ctx, cookies.admin, habilitacionDeB.id),
      await fichaDeRecuperablesApi(ctx, cookies.adminB, deA.alumnoId),
      await habilitarApi(ctx, cookies.adminB, otroDeA.alumnoId),
      await anularHabilitacionApi(ctx, cookies.adminB, habilitacionDeA.id),
    ];

    for (const respuesta of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
    }
    expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos').toBe(1);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antesA);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
  });

  it('?academiaId=, ?usuarioId= y las cabeceras de academia no cambian la ficha: la respuesta es la misma que sin ellos', async () => {
    const sola = await fichaDeRecuperablesApi(ctx, cookies.admin, deA.alumnoId);
    const conConsulta = await fichaDeRecuperablesApi(
      ctx,
      cookies.admin,
      deA.alumnoId,
      `?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminB.id}&alumnoId=${deB.alumnoId}`,
    );
    const conCabeceras = await ctx.http.get(`/api/alumnos/${deA.alumnoId}/clases-recuperables`, {
      cookie: cookies.admin,
      headers: { 'x-academia-id': esc.e.B.id, 'x-academia': esc.e.B.id, 'x-usuario-id': esc.e.adminB.id },
    });

    expect(conConsulta.status).toBe(200);
    expect(conConsulta.texto).toBe(sola.texto);
    expect(conCabeceras.texto).toBe(sola.texto);
  });

  it('habilitar con ?academiaId= de B o cabeceras de B sobre un alumno de A escribe en A, nunca en B', async () => {
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);
    const alumno = await sembrarAlumnoDeRecuperables(esc);

    const respuesta = await ctx.http.post(
      `/api/alumnos/${alumno.alumnoId}/clases-recuperables?academiaId=${esc.e.B.id}`,
      cuerpoHabilitacion(),
      { cookie: cookies.admin, headers: { 'x-academia-id': esc.e.B.id } },
    );

    const habilitacion = habilitacionDe(respuesta, 201);
    expect((await leerHabilitacionPorId(esc.e.A.id, habilitacion.id)).academia_id).toBe(esc.e.A.id);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
    expect((await leerHabilitaciones(esc.e.B.id)).map((h) => h.id)).toEqual([habilitacionDeB.id]);
  });

  it('la misma clave de idempotencia en A y en B no choca (la clave es única por academia): las dos responden 201 y cada una queda en la suya', async () => {
    const clave = randomUUID();
    const alumnoA = await sembrarAlumnoDeRecuperables(esc);
    const alumnoB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });

    const enA = await habilitarApi(
      ctx,
      cookies.admin,
      alumnoA.alumnoId,
      cuerpoHabilitacion({ claveIdempotencia: clave }),
    );
    const enB = await habilitarApi(
      ctx,
      cookies.adminB,
      alumnoB.alumnoId,
      cuerpoHabilitacion({ claveIdempotencia: clave }),
    );

    const deLaA = habilitacionDe(enA, 201);
    const deLaB = habilitacionDe(enB, 201);
    expect(deLaA.id).not.toBe(deLaB.id);
    expect((await leerHabilitacionPorId(esc.e.A.id, deLaA.id)).alumno_id).toBe(alumnoA.alumnoId);
    expect((await leerHabilitacionPorId(esc.e.B.id, deLaB.id)).alumno_id).toBe(alumnoB.alumnoId);
  });

  it('una clave de idempotencia usada en A no se reconoce desde B: B crea su habilitación y A no cambia', async () => {
    const clave = randomUUID();
    const alumnoA = await sembrarAlumnoDeRecuperables(esc);
    const alumnoB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });
    habilitacionDe(
      await habilitarApi(ctx, cookies.admin, alumnoA.alumnoId, cuerpoHabilitacion({ claveIdempotencia: clave })),
      201,
    );
    const antesA = await instantaneaDeLaAcademia(esc.e.A.id);

    const enB = await habilitarApi(
      ctx,
      cookies.adminB,
      alumnoB.alumnoId,
      cuerpoHabilitacion({ claveIdempotencia: clave, cantidad: 3 }),
    );

    expect(habilitacionDe(enB, 201).cantidad).toBe(3);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antesA);
  });

  it('anular la habilitación de un alumno de A no toca la del otro alumno de A ni la de B', async () => {
    const antesOtra = await leerHabilitacionPorId(esc.e.A.id, otraDeA.id);
    const antesB = await leerHabilitacionPorId(esc.e.B.id, habilitacionDeB.id);

    const respuesta = await anularHabilitacionApi(ctx, cookies.admin, habilitacionDeA.id);

    expect(habilitacionDe(respuesta, 200).estadoVisible).toBe('ANULADA');
    expect(await leerHabilitacionPorId(esc.e.A.id, otraDeA.id)).toEqual(antesOtra);
    expect(await leerHabilitacionPorId(esc.e.B.id, habilitacionDeB.id)).toEqual(antesB);
  });
});
