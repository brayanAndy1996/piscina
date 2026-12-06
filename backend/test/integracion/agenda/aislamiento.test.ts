// spec: 018-clases-recuperables (pruebas protegidas)
// A5 aprobado por Bryan el 06/12/2026 (lo esperado se alinea con la 005, la 009 y la 018a).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, enLima, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-clases-particulares';
import {
  AHORA_AGENDA,
  agendadaDe,
  agendarApi,
  cancelarAgendadaApi,
  clasesDeLaOferta,
  codigoDe,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  detalleDeHabilitacionApi,
  INSTANTES_DEL_14,
  LUNES_14_DIC,
  leerAgendadas,
  ofertaApi,
  prepararEscenarioDe018b,
  rutaDetalleDeHabilitacion,
  rutaOfertaDeRecuperacion,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  type AlumnoDeRecuperables,
  type HabilitacionSembrada,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import type { RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 3 (ampliado en la 018b) y criterio 23 (crítico, D-23, D-14): con A y B, alumnos con el mismo DNI y habilitaciones y agendadas en las dos, un `{id}` de habilitación, un `claseId` o una agendada de otra academia, inexistente o que no es UUID responde el mismo 404 `NO_ENCONTRADO`; la oferta, el detalle, el marcado y los paneles solo miran la academia de la sesión; `?academiaId=`, un `academiaId` en el cuerpo (400, campo de más) o en una cabecera no cambian
// nada; un alumno nunca ve ni marca la agendada de otro (los paneles, en sus propias pruebas).
// Lecturas estrictas elegidas: (1) el alumno de A y el de B comparten DNI, cada uno con su habilitación y su agendada del lunes 14/12/2026 de 19:00 a 20:00 en su propia academia (`lunes19` y `lunes19B`); el reloj va el miércoles 9/12/2026 a las 10:00; (2) el `claseId` que no es UUID responde 404 `NO_ENCONTRADO` como pide el criterio 23 (el esquema del cuerpo no lo valida como UUID: el id de una clase es un dato del recurso, no del formato); (3) todos los 404 de una prueba tienen el mismo cuerpo
// de error; (4) la tarea de faltas y el marcado se prueban en sus propias suites; aquí, el marcado de la secretaria de B sobre el QR de un alumno de A responde 404 y no escribe nada en A.

describe('aislamiento entre academias y entre alumnos de la agenda de recuperación (criterios 3 y 23)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let deA: AlumnoDeRecuperables;
  let deB: AlumnoDeRecuperables;
  let habilitacionDeA: HabilitacionSembrada;
  let habilitacionDeB: HabilitacionSembrada;
  let agendadaDeA: { id: string };
  let agendadaDeB: { id: string };
  const DNI_COMUN = '70123456';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    cookies = en(ctx, esc, AHORA_AGENDA);
    deA = await sembrarAlumnoDeRecuperables(esc, { dni: DNI_COMUN });
    deB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B', dni: DNI_COMUN });
    habilitacionDeA = await sembrarHabilitacion(esc, {
      alumnoId: deA.alumnoId,
      matriculaOrigenId: deA.matriculaId,
      fechaLimite: '2026-12-31',
    });
    habilitacionDeB = await sembrarHabilitacion(esc, {
      academia: 'B',
      alumnoId: deB.alumnoId,
      matriculaOrigenId: deB.matriculaId,
      fechaLimite: '2026-12-31',
    });
    agendadaDeA = await sembrarAgendada(esc, {
      habilitacionId: habilitacionDeA.id,
      alumnoId: deA.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });
    agendadaDeB = await sembrarAgendada(esc, {
      academia: 'B',
      habilitacionId: habilitacionDeB.id,
      alumnoId: deB.alumnoId,
      claseId: esc.lunes19B.id,
      fecha: LUNES_14_DIC,
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const idsDe404 = (respuestas: readonly RespuestaApi[]) => {
    for (const respuesta of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
    }
    expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos').toBe(1);
  };

  it('con la habilitación, la agendada o la clase de otra academia, la oferta, el detalle, agendar y cancelar responden el mismo 404 NO_ENCONTRADO y no cambian nada, en las dos direcciones', async () => {
    const antesA = await instantaneaDeLaAcademia(esc.e.A.id);
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);

    const respuestas = [
      await ofertaApi(ctx, cookies.admin, habilitacionDeB.id, LUNES_14_DIC),
      await detalleDeHabilitacionApi(ctx, cookies.secretaria, habilitacionDeB.id),
      await agendarApi(ctx, cookies.admin, habilitacionDeB.id, cuerpoAgendar(esc.lunes19B.id, '2026-12-21')),
      await cancelarAgendadaApi(ctx, cookies.admin, agendadaDeB.id),
      await ofertaApi(ctx, cookies.adminB, habilitacionDeA.id, LUNES_14_DIC),
      await detalleDeHabilitacionApi(ctx, cookies.adminB, habilitacionDeA.id),
      await agendarApi(ctx, cookies.adminB, habilitacionDeA.id, cuerpoAgendar(esc.lunes19.id, '2026-12-21')),
      await cancelarAgendadaApi(ctx, cookies.adminB, agendadaDeA.id),
    ];

    idsDe404(respuestas);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antesA);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
  });

  it('agendar en una habilitación de A una clase de B, una clase que no existe o un claseId que no es UUID responde el mismo 404 NO_ENCONTRADO y no escribe', async () => {
    const antesA = await instantaneaDeLaAcademia(esc.e.A.id);
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);

    const respuestas = [
      await agendarApi(ctx, cookies.admin, habilitacionDeA.id, cuerpoAgendar(esc.lunes19B.id, '2026-12-21')),
      await agendarApi(ctx, cookies.admin, habilitacionDeA.id, cuerpoAgendar(randomUUID(), '2026-12-21')),
      await agendarApi(ctx, cookies.admin, habilitacionDeA.id, cuerpoAgendar('no-es-un-uuid', '2026-12-21')),
    ];

    idsDe404(respuestas);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antesA);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
  });

  it('un id de habilitación o de agendada que no es UUID o que no existe responde el mismo 404 en todas las rutas', async () => {
    const respuestas = [
      await ofertaApi(ctx, cookies.admin, 'no-es-un-uuid', LUNES_14_DIC),
      await ofertaApi(ctx, cookies.admin, randomUUID(), LUNES_14_DIC),
      await detalleDeHabilitacionApi(ctx, cookies.admin, 'no-es-un-uuid'),
      await detalleDeHabilitacionApi(ctx, cookies.admin, randomUUID()),
      await agendarApi(ctx, cookies.admin, 'no-es-un-uuid', cuerpoAgendar(esc.lunes19.id, '2026-12-21')),
      await agendarApi(ctx, cookies.admin, randomUUID(), cuerpoAgendar(esc.lunes19.id, '2026-12-21')),
      await cancelarAgendadaApi(ctx, cookies.admin, 'no-es-un-uuid'),
      await cancelarAgendadaApi(ctx, cookies.admin, randomUUID()),
    ];

    idsDe404(respuestas);
  });

  it('?academiaId=, ?usuarioId= y las cabeceras de academia no cambian el detalle ni la oferta: la respuesta es la misma que sin ellos', async () => {
    const cabeceras = { 'x-academia-id': esc.e.B.id, 'x-academia': esc.e.B.id, 'x-usuario-id': esc.e.adminB.id };
    const consulta = `academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminB.id}&alumnoId=${deB.alumnoId}`;

    const detalle = await detalleDeHabilitacionApi(ctx, cookies.admin, habilitacionDeA.id);
    const detalleConConsulta = await ctx.http.get(`${rutaDetalleDeHabilitacion(habilitacionDeA.id)}?${consulta}`, {
      cookie: cookies.admin,
    });
    const detalleConCabeceras = await ctx.http.get(rutaDetalleDeHabilitacion(habilitacionDeA.id), {
      cookie: cookies.admin,
      headers: cabeceras,
    });
    const oferta = await ofertaApi(ctx, cookies.admin, habilitacionDeA.id, '2026-12-21');
    const ofertaConConsulta = await ctx.http.get(
      `${rutaOfertaDeRecuperacion(habilitacionDeA.id, '2026-12-21')}&${consulta}`,
      { cookie: cookies.admin },
    );

    expect(detalle.status, detalle.texto).toBe(200);
    expect(detalleConConsulta.texto).toBe(detalle.texto);
    expect(detalleConCabeceras.texto).toBe(detalle.texto);
    expect(ofertaConConsulta.texto).toBe(oferta.texto);
  });

  it('el detalle de la habilitación de A trae solo sus agendadas: ni la del alumno de B con el mismo DNI', async () => {
    const detalle = await detalleDeHabilitacionApi(ctx, cookies.admin, habilitacionDeA.id);

    expect(detalle.status, detalle.texto).toBe(200);
    expect(detalle.texto).toContain(agendadaDeA.id);
    expect(detalle.texto).not.toContain(agendadaDeB.id);
    expect(detalle.texto).not.toContain(deB.alumnoId);
  });

  it('la oferta de A solo trae clases de A: la clase del lunes de B de la misma hora no aparece', async () => {
    const otro = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: otro.alumnoId,
      matriculaOrigenId: otro.matriculaId,
      fechaLimite: '2026-12-31',
    });

    const clases = clasesDeLaOferta(await ofertaApi(ctx, cookies.admin, h.id, LUNES_14_DIC));

    const ids = clases.map((c) => c.id);
    expect(ids).toContain(esc.lunes19.id);
    expect(ids).not.toContain(esc.lunes19B.id);
  });

  it('agendar con ?academiaId= de B o cabeceras de B sobre una habilitación de A escribe en A, nunca en B', async () => {
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);
    const otro = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: otro.alumnoId,
      matriculaOrigenId: otro.matriculaId,
      fechaLimite: '2026-12-31',
    });

    const respuesta = await ctx.http.post(
      `/api/clases-recuperables/${h.id}/recuperaciones?academiaId=${esc.e.B.id}`,
      cuerpoAgendar(esc.lunes19.id, '2026-12-21'),
      { cookie: cookies.admin, headers: { 'x-academia-id': esc.e.B.id } },
    );

    const agendada = agendadaDe(respuesta);
    expect((await leerAgendadas(esc.e.A.id)).find((f) => f.id === agendada.id)?.academia_id).toBe(esc.e.A.id);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
    expect((await leerAgendadas(esc.e.B.id)).map((f) => f.id)).toEqual([agendadaDeB.id]);
  });

  it('la misma clave de idempotencia en A y en B no choca (la clave es única por academia): las dos agendas responden 201 y cada una queda en la suya', async () => {
    const clave = randomUUID();
    const otroDeA = await sembrarAlumnoDeRecuperables(esc);
    const otroDeB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });
    const hA = await sembrarHabilitacion(esc, {
      alumnoId: otroDeA.alumnoId,
      matriculaOrigenId: otroDeA.matriculaId,
      fechaLimite: '2026-12-31',
    });
    const hB = await sembrarHabilitacion(esc, {
      academia: 'B',
      alumnoId: otroDeB.alumnoId,
      matriculaOrigenId: otroDeB.matriculaId,
      fechaLimite: '2026-12-31',
    });

    const enA = await agendarApi(
      ctx,
      cookies.admin,
      hA.id,
      cuerpoAgendar(esc.lunes19.id, '2026-12-21', { claveIdempotencia: clave }),
    );
    const enB = await agendarApi(
      ctx,
      cookies.adminB,
      hB.id,
      cuerpoAgendar(esc.lunes19B.id, '2026-12-21', { claveIdempotencia: clave }),
    );

    expect([enA.status, enB.status], `${enA.texto} ${enB.texto}`).toEqual([201, 201]);
    expect((await leerAgendadas(esc.e.A.id)).filter((f) => f.clave_idempotencia === clave)).toHaveLength(1);
    expect((await leerAgendadas(esc.e.B.id)).filter((f) => f.clave_idempotencia === clave)).toHaveLength(1);
  });

  it('el QR de un alumno de A con agendada marcado por la secretaria de B responde 404 y no escribe nada en A ni en B', async () => {
    const alumno = await crearAlumnoDeAgenda(ctx, esc);
    await sembrarAgendada(esc, {
      habilitacionId: alumno.h.id,
      alumnoId: alumno.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });
    const antesA = await instantaneaDeLaAcademia(esc.e.A.id);
    const antesB = await instantaneaDeLaAcademia(esc.e.B.id);
    const deLaB = en(ctx, esc, INSTANTES_DEL_14.inicio).secretariaB;

    const respuesta = await marcar(ctx, 'QR', deLaB, alumno);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'QR_NO_RECONOCIDO']);
    expect(await instantaneaDeLaAcademia(esc.e.A.id)).toBe(antesA);
    expect(await instantaneaDeLaAcademia(esc.e.B.id)).toBe(antesB);
  });

  it('un alumno de B con una agendada a la misma hora no marca la de A: el alumno de A marca la suya y la de B queda sin asistencia', async () => {
    const alumnoA = await crearAlumnoDeAgenda(ctx, esc);
    await sembrarAgendada(esc, {
      habilitacionId: alumnoA.h.id,
      alumnoId: alumnoA.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });

    const respuesta = await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES_14_DIC, '19:05')).secretaria, alumnoA);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await leerAgendadas(esc.e.B.id)).every((f) => f.asistencia_id === null)).toBe(true);
    expect((await leerAgendadas(esc.e.A.id)).filter((f) => f.asistencia_id !== null)).toHaveLength(1);
  });
});
