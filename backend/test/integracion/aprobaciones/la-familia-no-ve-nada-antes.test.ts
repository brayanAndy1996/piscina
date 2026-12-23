// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  rutaAprobar,
  RUTA_MI_PROGRESO,
  rutaRechazar,
} from '../../utilidades/escenario-evaluaciones';
import {
  codigoDe,
  FORMATO_UUID,
  pedirCrudo,
  RUTA_MI_PANEL,
  unirApoderado,
  type RespuestaCruda,
} from '../../utilidades/escenario-panel';
import {
  comentar,
  cuerpoComentario,
  cuerpoEvaluacion,
  cuerpoMotivo,
  cuerpoRecomendacion,
  enviarEvaluacion,
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerComentarios,
  leerPropuestas,
  recomendarNivel,
  RUTA_COMENTARIOS_DEL_PANEL,
  rutaAprobacionDe,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';
import { exigirRutas } from '../../utilidades/propuestas-041-d';

// Criterio 26 de la 041a (crítico, D-14, P7, RN-29): con la sesión del alumno, `GET /api/mi-panel/progreso` responde byte a byte lo mismo antes y después de enviar, reemplazar o rechazar cualquier
// propuesta suya (también `estilos` y `nivel`), y `GET /api/mi-panel/comentarios` trae solo los `CONFIRMADA`: `{ comentarios: [{ texto, entrenador, escritoEn }], hayMas }`, del más nuevo al más antiguo, como
// mucho 200, sin ids, estado, motivo ni quién confirmó. No hay aviso ni contador de pendientes. El alumno sale de la sesión. Solo lectura: otro método, 404.
// Lectura elegida: `entrenador` es `{ nombres, apellidos }`, como en el progreso de la 013, y `escritoEn` es cuándo lo escribió el entrenador (`creado_en`) en ISO 8601.

const APODERADO = { nombres: 'Apoderada Comun', apellidos: 'Huaman', dni: '30000019', telefono: '955001199' };

describe('la familia no ve nada antes de la confirmación (criterio 26 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let h1: AlumnoDeAsistencia;
  let h2: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    h1 = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2014-03-10',
      nombres: 'Hugo',
      apellidos: 'HermanoUnoZq',
    });
    h2 = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      conApoderado: true,
      fechaNacimiento: '2015-03-10',
      nombres: 'Hilda',
      apellidos: 'HermanaDosZq',
    });
    await unirApoderado(esc.e.A.id, [h1.alumnoId, h2.alumnoId], APODERADO);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: h1.alumnoId, entrenadorId: esc.E1.id });
  const pedir = (ruta: string, cookie: string | undefined = h1.cookie, opciones: Record<string, unknown> = {}) =>
    pedirCrudo(ctx.app, 'GET', ruta, { cookie, ...opciones });
  const exigir = () => exigirRutas(ctx.app, [['GET', '/api/mi-panel/comentarios']]);
  const comentariosDe = (respuesta: RespuestaCruda) => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as unknown as {
      comentarios: { texto: string; entrenador: { nombres: string; apellidos: string }; escritoEn: string }[];
      hayMas: boolean;
    };
  };
  /** Lo que el alumno ve de sí mismo: progreso, panel y comentarios, byte a byte. */
  const loQueVe = async (cookie: string = h1.cookie) => {
    const [progreso, panel, comentarios] = [
      await pedir(RUTA_MI_PROGRESO, cookie),
      await pedir(RUTA_MI_PANEL, cookie),
      await pedir(RUTA_COMENTARIOS_DEL_PANEL, cookie),
    ];
    expect([progreso.status, panel.status, comentarios.status], comentarios.texto.slice(0, 300)).toEqual([
      200, 200, 200,
    ]);
    return { progreso: progreso.texto, panel: panel.texto, comentarios: comentarios.texto };
  };

  async function sembrarLoConfirmado() {
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: h1.alumnoId, entrenadorId: esc.E1.id },
      { nivel_crol: 'BASICO', observaciones: 'ObservacionConfirmadaZq' },
    );
    await insertarComentario({ ...deE1(), texto: 'ComentarioConfirmadoZq', estado: 'CONFIRMADA' });
  }

  it('enviar, reemplazar y rechazar propuestas de cada tipo no cambia ni un byte de lo que ve el alumno', async () => {
    exigir();
    await sembrarLoConfirmado();
    const antes = await loQueVe();
    expect(antes.progreso).toContain('ObservacionConfirmadaZq');
    expect(antes.comentarios).toContain('ComentarioConfirmadoZq');
    const sinCambios = async (paso: string) => expect(await loQueVe(), paso).toEqual(antes);
    const conExito = async (paso: string, pedido: Promise<{ status: number; texto: string }>, estados = [200, 201]) => {
      const respuesta = await pedido;
      expect(estados, `${paso}: ${respuesta.texto.slice(0, 300)}`).toContain(respuesta.status);
      await sinCambios(paso);
    };
    const evaluacion = (sobre: Record<string, unknown>) =>
      cuerpoEvaluacion({ crol: 'AVANZADO', espalda: 'AVANZADO', pecho: 'AVANZADO', mariposa: 'AVANZADO', ...sobre });

    await conExito(
      'E1 envía su evaluación',
      enviarEvaluacion(ctx, sesiones.e1, h1.alumnoId, evaluacion({ observaciones: 'PendienteUnoZq' })),
    );
    await conExito(
      'E1 la reemplaza',
      enviarEvaluacion(ctx, sesiones.e1, h1.alumnoId, evaluacion({ observaciones: 'PendienteDosZq' })),
    );
    await conExito(
      'E2 envía la suya',
      enviarEvaluacion(ctx, sesiones.e2, h1.alumnoId, evaluacion({ observaciones: 'PendienteDeE2Zq' })),
    );
    await conExito(
      'E1 recomienda un cambio de nivel',
      recomendarNivel(ctx, sesiones.e1, h1.alumnoId, cuerpoRecomendacion()),
    );
    await conExito(
      'E1 comenta',
      comentar(ctx, sesiones.e1, h1.alumnoId, cuerpoComentario({ texto: 'PorConfirmarZq' })),
    );
    await conExito(
      'E2 comenta',
      comentar(ctx, sesiones.e2, h1.alumnoId, cuerpoComentario({ texto: 'PorConfirmarDosZq' })),
    );

    const propuestas = (await leerPropuestas(A(), { alumnoId: h1.alumnoId })).filter((p) => p.estado === 'PENDIENTE');
    const comentarios = (await leerComentarios(A(), { alumnoId: h1.alumnoId })).filter((c) => c.estado === 'PENDIENTE');
    expect([propuestas.length, comentarios.length], 'control: hay pendientes que rechazar').toEqual([2, 2]);
    for (const propuesta of propuestas) {
      await conExito(
        'se rechaza una evaluación',
        pedirCrudo(ctx.app, 'POST', rutaRechazoDe('evaluaciones', propuesta.id), {
          cookie: sesiones.secretaria,
          cuerpo: cuerpoMotivo(),
        }),
      );
    }
    for (const comentario of comentarios) {
      await conExito(
        'se rechaza un comentario',
        pedirCrudo(ctx.app, 'POST', rutaRechazoDe('comentarios', comentario.id), {
          cookie: sesiones.secretaria,
          cuerpo: cuerpoMotivo(),
        }),
      );
    }
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND estado = 'PENDIENTE'`,
      [A(), h1.alumnoId],
      { academiaId: A() },
    );
    await conExito(
      'se rechaza el cambio de nivel',
      pedirCrudo(ctx.app, 'POST', rutaRechazar((rows[0] as { id: string }).id), {
        cookie: sesiones.secretaria,
        cuerpo: cuerpoMotivo(),
      }),
    );
  });

  it('control: confirmar una evaluación, un comentario y un cambio de nivel sí cambia lo que ve', async () => {
    exigir();
    await sembrarLoConfirmado();
    const antes = await loQueVe();
    const evaluacion = await insertarPropuestaEvaluacion({
      ...deE1(),
      campos: { nivel_crol: 'AVANZADO', observaciones: 'AhoraSiSeVeZq' },
    });
    const comentario = await insertarComentario({ ...deE1(), texto: 'AhoraSiSeLeeZq' });
    const nivel = await crearRecomendacionPendiente(A(), { alumnoId: h1.alumnoId, entrenadorId: esc.E1.id });
    expect(await loQueVe(), 'sembrar pendientes no cambia nada').toEqual(antes);

    for (const ruta of [
      rutaAprobacionDe('evaluaciones', evaluacion),
      rutaAprobacionDe('comentarios', comentario),
      rutaAprobar(nivel),
    ]) {
      const respuesta = await pedirCrudo(ctx.app, 'POST', ruta, { cookie: sesiones.secretaria, cuerpo: {} });
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    }

    const despues = await loQueVe();
    expect(despues.progreso).toContain('AhoraSiSeVeZq');
    expect(despues.progreso).toContain('INTERMEDIO');
    expect(despues.comentarios).toContain('AhoraSiSeLeeZq');
  });

  it('con propuestas sembradas en cada estado el progreso y el panel no cambian, y en los comentarios solo sale lo confirmado', async () => {
    await sembrarLoConfirmado();
    const progreso = (await pedir(RUTA_MI_PROGRESO)).texto;
    const panel = (await pedir(RUTA_MI_PANEL)).texto;
    const deE2 = { academiaId: A(), alumnoId: h1.alumnoId, entrenadorId: esc.E2.id };
    const contenido = { nivel_crol: 'AVANZADO', nivel_pecho: 'AVANZADO' };

    await insertarPropuestaEvaluacion({ ...deE1(), campos: { ...contenido, observaciones: 'NoPendienteZq' } });
    for (const estado of ['RECHAZADA', 'REEMPLAZADA'] as const) {
      await insertarPropuestaEvaluacion({ ...deE2, estado, campos: { ...contenido, observaciones: `No${estado}Zq` } });
    }
    await insertarPropuestaEvaluacion(deE2);
    await crearRecomendacionPendiente(A(), { alumnoId: h1.alumnoId, entrenadorId: esc.E2.id }, { motivo: 'NoNivelZq' });
    for (const estado of ['PENDIENTE', 'RECHAZADA', 'ANULADA'] as const) {
      await insertarComentario({
        ...deE2,
        estado,
        texto: `NoComentario${estado}Zq`,
        motivoRechazo: 'NoMotivoRechazoZq',
        motivoAnulacion: 'NoMotivoAnulacionZq',
      });
    }

    const despuesProgreso = await pedir(RUTA_MI_PROGRESO);
    const despuesPanel = await pedir(RUTA_MI_PANEL);
    expect(despuesProgreso.texto).toBe(progreso);
    expect(despuesPanel.texto).toBe(panel);
    exigir();
    const comentarios = await pedir(RUTA_COMENTARIOS_DEL_PANEL);
    expect(comentariosDe(comentarios).comentarios.map((c) => c.texto)).toEqual(['ComentarioConfirmadoZq']);
    sinNinguno(
      comentarios.texto,
      ['NoComentario', 'NoMotivo', 'NoPendienteZq', 'ANULADA', 'PENDIENTE', 'RECHAZADA'],
      'comentarios del panel',
    );
  });

  it('responde exactamente texto, entrenador y escritoEn, del más nuevo al más antiguo, sin ids, estado, motivo ni quién confirmó', async () => {
    exigir();
    const dia = (n: number) => new Date(Date.UTC(2026, 10, n, 15));
    await insertarComentario({ ...deE1(), texto: 'ElMasAntiguoZq', estado: 'CONFIRMADA', creadoEn: dia(2) });
    await insertarComentario({
      academiaId: A(),
      alumnoId: h1.alumnoId,
      entrenadorId: esc.E2.id,
      texto: 'ElMasNuevoZq',
      estado: 'CONFIRMADA',
      creadoEn: dia(9),
      resueltaPor: esc.e.secretariaA.id,
    });
    await insertarComentario({ ...deE1(), texto: 'ElDelMedioZq', estado: 'CONFIRMADA', creadoEn: dia(5) });

    const respuesta = await pedir(RUTA_COMENTARIOS_DEL_PANEL);

    const e1 = { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos };
    const e2 = { nombres: esc.E2.nombres, apellidos: esc.E2.apellidos };
    expect(comentariosDe(respuesta)).toEqual({
      comentarios: [
        { texto: 'ElMasNuevoZq', entrenador: e2, escritoEn: dia(9).toISOString() },
        { texto: 'ElDelMedioZq', entrenador: e1, escritoEn: dia(5).toISOString() },
        { texto: 'ElMasAntiguoZq', entrenador: e1, escritoEn: dia(2).toISOString() },
      ],
      hayMas: false,
    });
    expect(respuesta.texto, 'ningún id').not.toMatch(FORMATO_UUID);
    sinNinguno(
      respuesta.texto,
      [esc.e.secretariaA.nombres, esc.e.secretariaA.apellidos, esc.e.adminA.apellidos],
      'quién confirmó',
    );
  });

  it.each([
    [200, false],
    [201, true],
  ])('con %i confirmados trae como mucho 200, los más nuevos, y hayMas es %s', async (cuantos, hayMas) => {
    exigir();
    await ejecutarComo(
      'propietario',
      `INSERT INTO comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, 'Serie ' || n, 'PENDIENTE', gen_random_uuid(),
              '2026-11-01T00:00:00Z'::timestamptz + n * interval '1 minute', '2026-11-01T00:00:00Z'::timestamptz + n * interval '1 minute'
         FROM generate_series(1, $4::int) AS n`,
      [A(), h1.alumnoId, esc.E1.id, cuantos],
      { academiaId: A() },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE comentarios_alumno SET estado = 'CONFIRMADA', resuelta_por = $2::uuid, resuelta_en = creado_en, actualizado_en = creado_en
        WHERE academia_id = $1::uuid`,
      [A(), esc.e.secretariaA.id],
      { academiaId: A() },
    );

    const cuerpo = comentariosDe(await pedir(RUTA_COMENTARIOS_DEL_PANEL));

    expect([cuerpo.comentarios.length, cuerpo.hayMas]).toEqual([200, hayMas]);
    expect(cuerpo.comentarios[0]?.texto).toBe(`Serie ${cuantos}`);
    expect(cuerpo.comentarios[199]?.texto).toBe(`Serie ${cuantos - 199}`);
  });

  it('el alumno sale de la sesión: un hermano no ve al otro, y ningún parámetro, cuerpo o cabecera cambia la respuesta', async () => {
    exigir();
    await insertarComentario({ ...deE1(), texto: 'SoloDeHugoZq', estado: 'CONFIRMADA' });
    await insertarComentario({
      academiaId: A(),
      alumnoId: h2.alumnoId,
      entrenadorId: esc.E2.id,
      texto: 'SoloDeHildaZq',
      estado: 'CONFIRMADA',
    });

    const deHugo = await pedir(RUTA_COMENTARIOS_DEL_PANEL);
    const deHilda = await pedir(RUTA_COMENTARIOS_DEL_PANEL, h2.cookie);

    expect(comentariosDe(deHugo).comentarios.map((c) => c.texto)).toEqual(['SoloDeHugoZq']);
    expect(comentariosDe(deHilda).comentarios.map((c) => c.texto)).toEqual(['SoloDeHildaZq']);
    const otro = { alumnoId: h2.alumnoId, id: h2.alumnoId, usuarioId: h2.usuarioId, academiaId: esc.e.B.id };
    const consulta = Object.entries(otro)
      .map(([clave, valor]) => `${clave}=${valor}`)
      .join('&');
    for (const respuesta of [
      await pedir(`${RUTA_COMENTARIOS_DEL_PANEL}?${consulta}`),
      await pedir(RUTA_COMENTARIOS_DEL_PANEL, h1.cookie, { cuerpo: otro }),
      await pedir(RUTA_COMENTARIOS_DEL_PANEL, h1.cookie, {
        headers: { 'x-alumno-id': h2.alumnoId, 'x-usuario-id': h2.usuarioId, 'x-academia-id': esc.e.B.id },
      }),
    ]) {
      expect([respuesta.status, respuesta.texto]).toEqual([200, deHugo.texto]);
    }
    const conId = await pedir(`${RUTA_COMENTARIOS_DEL_PANEL}/${h2.alumnoId}`);
    expect(conId.status).toBe(404);
  });

  it('es de solo lectura: cualquier otro método responde 404 y no escribe', async () => {
    exigir();
    await insertarComentario({ ...deE1(), texto: 'NoSeTocaZq', estado: 'CONFIRMADA' });
    const antes = await leerComentarios(A());

    for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const respuesta = await pedirCrudo(ctx.app, metodo, RUTA_COMENTARIOS_DEL_PANEL, {
        cookie: h1.cookie,
        cuerpo: { texto: 'Respuesta de la familia' },
      });

      expect(respuesta.status, metodo).toBe(404);
    }
    expect(await leerComentarios(A())).toEqual(antes);
  });

  it('solo el alumno: el personal y el entrenador reciben 403 SIN_PERMISO y sin sesión es 401', async () => {
    exigir();

    for (const cookie of [sesiones.admin, sesiones.secretaria, sesiones.e1]) {
      const respuesta = await pedir(RUTA_COMENTARIOS_DEL_PANEL, cookie);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    }
    const sinSesion = await pedirCrudo(ctx.app, 'GET', RUTA_COMENTARIOS_DEL_PANEL);
    expect([sinSesion.status, codigoDe(sinSesion)]).toEqual([401, 'NO_AUTENTICADO']);
  });
});
