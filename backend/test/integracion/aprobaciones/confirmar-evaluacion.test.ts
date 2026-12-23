// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  camposDelCuerpo,
  contenidoDeLaFila,
  crearEvaluacionSembrada,
  detallesDe,
  evaluacionesDe,
  leerEvaluaciones,
  nivelDelAlumno,
  resumen,
  RUTA_MI_PROGRESO,
  rutaProgresoDelPersonal,
} from '../../utilidades/escenario-evaluaciones';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  AHORA_012,
  aprobarPropuesta,
  cookieDelAlumno041,
  cuerpoEvaluacion,
  cuerpoMotivo,
  enviarEvaluacion,
  type Escenario041,
  exigirRutasDe041,
  exigirTablasDe041,
  leerEvaluaciones041,
  leerPropuestas,
  rechazarPropuesta,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterios 14 y 15 (críticos, P6).
//   - 14: confirmar pasa la propuesta a `CONFIRMADA` y crea o reemplaza la fila de `evaluaciones` de (alumno, mes, entrenador) con exactamente lo que tenía ese id; `actualizadaEn` es cuándo la escribió el entrenador, no cuándo se confirmó;
//     se puede confirmar después de terminado el mes (queda en su mes); si el entrenador la reemplazó mientras la leían, 409 `SOLICITUD_YA_RESUELTA` con `estado: 'REEMPLAZADA'`: nadie confirma algo que no vio.
//   - 15: una corrección pendiente o rechazada no cambia lo confirmado: el alumno, recepción y E2 siguen viendo la confirmada, también en el nivel por estilo; rechazada la corrección, E1 puede enviar otra dentro del mes.
// Lecturas estrictas elegidas: «sin escribir» se comprueba con las filas de `propuestas_evaluacion`, `evaluaciones` y `auditoria`; «siguen viendo» es que la respuesta completa es byte a byte la misma antes y después.

const MES = 11;
const MAS_TARDE = enLima('2026-11-20', '09:00');
const DIA_1_DE_DICIEMBRE = enLima('2026-12-01', '00:00:00.000');
const DIA_3_DE_DICIEMBRE = enLima('2026-12-03', '10:00');

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('confirmar y corregir la evaluación (criterios 14 y 15)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
    await exigirTablasDe041();
    exigirRutasDe041(ctx.app);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const propuestasDe = (alumnoId: string) => leerPropuestas(A(), { alumnoId });

  /** El entrenador envía el cuerpo y devuelve el id de la propuesta `PENDIENTE` que quedó. */
  async function enviar(cookie: string, alumnoId: string, cuerpo: Objeto, entrenadorId = esc.E1.id): Promise<string> {
    const respuesta = await enviarEvaluacion(ctx, cookie, alumnoId, cuerpo);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const pendiente = (await propuestasDe(alumnoId)).find(
      (fila) => fila.estado === 'PENDIENTE' && fila.entrenador_id === entrenadorId,
    );
    expect(pendiente, 'queda una PENDIENTE').toBeDefined();
    return pendiente!.id;
  }

  async function aprobar(cookie: string, id: string): Promise<Respuesta> {
    const respuesta = await aprobarPropuesta(ctx, cookie, 'evaluaciones', id);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body).toEqual({ id, estado: 'CONFIRMADA' });
    return respuesta;
  }

  const fotografia = async () => ({
    propuestas: await leerPropuestas(A()),
    evaluaciones: await leerEvaluaciones(A()),
  });

  describe('criterio 14: confirmar', () => {
    it('criterio 14: crea la fila de evaluaciones con exactamente el contenido de la propuesta, con actualizadaEn de cuando la escribió el entrenador, y la pasa a CONFIRMADA', async () => {
      const cuerpo = cuerpoEvaluacion({ pecho: 'AVANZADO', observaciones: 'Lo que escribió E1' });
      const id = await enviar(s.e1, esc.x2.alumnoId, cuerpo);
      const despues = sesiones041(ctx, esc, MAS_TARDE);

      await aprobar(despues.secretaria, id);

      const [propuesta] = await propuestasDe(esc.x2.alumnoId);
      expect(propuesta).toMatchObject({ id, estado: 'CONFIRMADA', resuelta_por: esc.e.secretariaA.id });
      expect(propuesta!.resuelta_en?.toISOString()).toBe(MAS_TARDE.toISOString());
      expect(contenidoDeLaFila(propuesta!), 'la propuesta no cambia').toEqual(camposDelCuerpo(cuerpo));
      const filas = await evaluacionesDe(A(), esc.x2.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ entrenador_id: esc.E1.id, anio: 2026, mes: MES });
      expect(contenidoDeLaFila(filas[0]!)).toEqual(camposDelCuerpo(cuerpo));
      expect(filas[0]!.actualizado_en.toISOString(), 'cuándo la escribió, no cuándo se confirmó').toBe(
        AHORA_012.toISOString(),
      );
      const progreso = await ctx.http.get(rutaProgresoDelPersonal(esc.x2.alumnoId), { cookie: despues.secretaria });
      expect(progreso.status).toBe(200);
      expect((progreso.body!['evaluaciones'] as Objeto[])[0]).toMatchObject({
        actualizadaEn: AHORA_012.toISOString(),
      });
    });

    it('criterio 14: el administrador también confirma', async () => {
      const id = await enviar(s.e1, esc.x1.alumnoId, cuerpoEvaluacion());

      await aprobar(s.admin, id);

      expect((await propuestasDe(esc.x1.alumnoId))[0]).toMatchObject({
        estado: 'CONFIRMADA',
        resuelta_por: esc.e.adminA.id,
      });
    });

    it('criterio 14: reemplaza la fila confirmada del mismo alumno, mes y entrenador (un campo en null borra el valor anterior) y no toca las de E2, octubre ni el nivel', async () => {
      const alumnoId = esc.x1.alumnoId;
      const padres = { alumnoId, entrenadorId: esc.E1.id };
      await crearEvaluacionSembrada(A(), padres, {
        nivel_crol: 'BASICO',
        nivel_mariposa: 'AVANZADO',
        tiempo_25m_cs: 3000,
        tiempo_50m_cs: 6000,
        observaciones: 'La anterior',
      });
      await crearEvaluacionSembrada(A(), { alumnoId, entrenadorId: esc.E2.id }, { observaciones: 'De E2' });
      await crearEvaluacionSembrada(A(), padres, { mes: 10, observaciones: 'De octubre' });
      const nivelAntes = await nivelDelAlumno(A(), alumnoId);
      const otras = (await evaluacionesDe(A(), alumnoId)).filter(
        (fila) => !(fila.entrenador_id === esc.E1.id && fila.mes === MES),
      );
      const otrasDeOctubre = (await leerEvaluaciones(A())).filter((fila) => fila.mes === 10);
      const cuerpo = cuerpoEvaluacion({
        crol: null,
        espalda: 'AVANZADO',
        mariposa: null,
        tiempo25m: null,
        tiempo50m: null,
        observaciones: null,
      });
      const id = await enviar(s.e1, alumnoId, cuerpo);

      await aprobar(s.secretaria, id);

      const despues = await evaluacionesDe(A(), alumnoId);
      const propias = despues.filter((fila) => fila.entrenador_id === esc.E1.id && fila.mes === MES);
      expect(propias, 'una sola fila de E1 en noviembre').toHaveLength(1);
      expect(contenidoDeLaFila(propias[0]!)).toEqual(camposDelCuerpo(cuerpo));
      expect(despues.filter((fila) => !(fila.entrenador_id === esc.E1.id && fila.mes === MES))).toEqual(otras);
      expect((await leerEvaluaciones(A())).filter((fila) => fila.mes === 10)).toEqual(otrasDeOctubre);
      expect(await nivelDelAlumno(A(), alumnoId)).toBe(nivelAntes);
    });

    it('criterio 14: confirma la de ese id y ninguna otra: la pendiente de E2 sigue pendiente y sin fila', async () => {
      const idDeE1 = await enviar(s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ observaciones: 'De E1' }));
      await enviar(s.e2, esc.x1.alumnoId, cuerpoEvaluacion({ observaciones: 'De E2' }), esc.E2.id);

      await aprobar(s.secretaria, idDeE1);

      const filas = await evaluacionesDe(A(), esc.x1.alumnoId);
      expect(filas.map((fila) => [fila.entrenador_id, fila.observaciones])).toEqual([[esc.E1.id, 'De E1']]);
      const pendientes = (await propuestasDe(esc.x1.alumnoId)).filter((fila) => fila.estado === 'PENDIENTE');
      expect(pendientes.map((fila) => fila.entrenador_id)).toEqual([esc.E2.id]);
    });

    it.each([
      ['el 1/12 a las 00:00:00.000 de Lima', DIA_1_DE_DICIEMBRE],
      ['el 3/12', DIA_3_DE_DICIEMBRE],
    ])('criterio 14: se puede confirmar %s, terminado el mes: queda en noviembre', async (_cuando, instante) => {
      const id = await enviar(s.e1, esc.x1.alumnoId, cuerpoEvaluacion());
      const despues = sesiones041(ctx, esc, instante);

      await aprobar(despues.secretaria, id);

      const filas = await evaluacionesDe(A(), esc.x1.alumnoId, 2026, MES);
      expect(filas).toHaveLength(1);
      expect(filas[0]!.actualizado_en.toISOString()).toBe(AHORA_012.toISOString());
      expect(await evaluacionesDe(A(), esc.x1.alumnoId, 2026, 12)).toEqual([]);
    });

    it('criterio 14: si E1 la reemplazó mientras se leía, confirmar la vieja responde 409 SOLICITUD_YA_RESUELTA con estado REEMPLAZADA y no escribe nada', async () => {
      const vieja = await enviar(s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ observaciones: 'La que S está leyendo' }));
      const nueva = await enviar(s.e1, esc.x1.alumnoId, cuerpoEvaluacion({ observaciones: 'La nueva' }));
      expect(nueva).not.toBe(vieja);
      const antes = await fotografia();

      for (const respuesta of [
        await aprobarPropuesta(ctx, s.secretaria, 'evaluaciones', vieja),
        await rechazarPropuesta(ctx, s.secretaria, 'evaluaciones', vieja),
      ]) {
        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SOLICITUD_YA_RESUELTA']);
        expect(detallesDe(respuesta)).toMatchObject({ estado: 'REEMPLAZADA' });
      }

      expect(await fotografia()).toEqual(antes);
      await aprobar(s.secretaria, nueva);
      expect((await evaluacionesDe(A(), esc.x1.alumnoId))[0]?.observaciones).toBe('La nueva');
    });

    it.each(['la confirmación llega primero', 'el PUT llega primero'])(
      'criterio 14: confirmar y enviar otra versión a la vez (%s): nunca se confirma algo distinto de lo leído',
      async (orden) => {
        const v1 = cuerpoEvaluacion({ observaciones: 'Versión uno' });
        const v2 = cuerpoEvaluacion({ observaciones: 'Versión dos', crol: 'AVANZADO' });
        const id1 = await enviar(s.e1, esc.x1.alumnoId, v1);
        const confirmar = () => aprobarPropuesta(ctx, s.secretaria, 'evaluaciones', id1);
        const otraVersion = () => enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId, v2);
        const primeroConfirma = orden === 'la confirmación llega primero';

        const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
          academiaId: A(),
          retener: retenerAlumno(A(), esc.x1.alumnoId),
          enviar: primeroConfirma ? [confirmar, otraVersion] : [otraVersion, confirmar],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos debían quedar esperando la fila del alumno').toBe(true);
        sinErroresDelServidor(resultados);
        const [a, b] = resultados as [Respuesta, Respuesta];
        const [confirmacion, envio] = primeroConfirma ? [a, b] : [b, a];
        expect(envio.status, envio.texto.slice(0, 300)).toBe(200);
        const filas = await propuestasDe(esc.x1.alumnoId);
        const primera = filas.find((fila) => fila.id === id1)!;
        const segunda = filas.find((fila) => fila.id !== id1)!;
        expect(segunda.estado).toBe('PENDIENTE');
        expect(contenidoDeLaFila(segunda)).toEqual(camposDelCuerpo(v2));
        const confirmadas = await evaluacionesDe(A(), esc.x1.alumnoId);
        if (primeroConfirma) {
          expect(confirmacion.status, confirmacion.texto.slice(0, 300)).toBe(200);
          expect(primera.estado).toBe('CONFIRMADA');
          expect(confirmadas.map((fila) => contenidoDeLaFila(fila))).toEqual([camposDelCuerpo(v1)]);
        } else {
          expect(resumen(confirmacion)).toEqual([409, 'SOLICITUD_YA_RESUELTA']);
          expect(detallesDe(confirmacion)).toMatchObject({ estado: 'REEMPLAZADA' });
          expect(primera.estado).toBe('REEMPLAZADA');
          expect(confirmadas).toEqual([]);
        }
      },
    );
  });

  describe('criterio 15: una corrección no borra lo confirmado', () => {
    const CONFIRMADA_ANTES = {
      nivel_crol: 'INTERMEDIO',
      nivel_espalda: 'BASICO',
      observaciones: 'La confirmada de noviembre',
    };

    /** Con noviembre confirmado para E1, las respuestas del alumno, de recepción y de E2. */
    async function preparar(): Promise<{ lecturas: () => Promise<Record<string, string>> }> {
      await crearEvaluacionSembrada(A(), { alumnoId: esc.x1.alumnoId, entrenadorId: esc.E1.id }, CONFIRMADA_ANTES);
      const lecturas = async () => {
        const respuestas = {
          alumno: await ctx.http.get(RUTA_MI_PROGRESO, { cookie: cookieDelAlumno041(esc.x1) }),
          recepcion: await ctx.http.get(rutaProgresoDelPersonal(esc.x1.alumnoId), { cookie: s.secretaria }),
          e2: await leerEvaluaciones041(ctx, s.e2, esc.x1.alumnoId),
        };
        for (const [quien, respuesta] of Object.entries(respuestas)) {
          expect(respuesta.status, `${quien}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        }
        return Object.fromEntries(Object.entries(respuestas).map(([quien, respuesta]) => [quien, respuesta.texto]));
      };
      return { lecturas };
    }

    const CORRECCION = () =>
      cuerpoEvaluacion({ crol: 'AVANZADO', espalda: 'AVANZADO', observaciones: 'La corrección sin confirmar' });

    it('criterio 15: con la corrección pendiente, el alumno, recepción y E2 ven exactamente lo mismo, con el nivel por estilo de lo confirmado', async () => {
      const { lecturas } = await preparar();
      const antes = await lecturas();

      await enviar(s.e1, esc.x1.alumnoId, CORRECCION());

      const despues = await lecturas();
      expect(despues).toEqual(antes);
      for (const [quien, texto] of Object.entries(despues)) {
        expect(texto, quien).toContain('La confirmada de noviembre');
        expect(texto, quien).not.toContain('La corrección sin confirmar');
        expect((JSON.parse(texto) as { estilos: Objeto }).estilos, quien).toMatchObject({
          crol: 'INTERMEDIO',
          espalda: 'BASICO',
        });
      }
      const [fila] = await evaluacionesDe(A(), esc.x1.alumnoId);
      expect(fila).toMatchObject(CONFIRMADA_ANTES);
    });

    it('criterio 15: si se rechaza, la confirmada queda igual y E1 puede enviar otra dentro del mes, que se puede confirmar', async () => {
      const { lecturas } = await preparar();
      const antes = await lecturas();
      const id = await enviar(s.e1, esc.x1.alumnoId, CORRECCION());

      const rechazo = await rechazarPropuesta(
        ctx,
        s.secretaria,
        'evaluaciones',
        id,
        cuerpoMotivo({ motivo: 'Revisa la respiración' }),
      );

      expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);
      expect(rechazo.body).toEqual({ id, estado: 'RECHAZADA' });
      expect((await propuestasDe(esc.x1.alumnoId))[0]).toMatchObject({
        estado: 'RECHAZADA',
        motivo_rechazo: 'Revisa la respiración',
        resuelta_por: esc.e.secretariaA.id,
      });
      expect(await lecturas()).toEqual(antes);
      expect((await evaluacionesDe(A(), esc.x1.alumnoId))[0]).toMatchObject(CONFIRMADA_ANTES);

      const otra = cuerpoEvaluacion({ crol: 'AVANZADO', observaciones: 'Corregida de nuevo' });
      const idOtra = await enviar(s.e1, esc.x1.alumnoId, otra);
      expect(idOtra).not.toBe(id);
      await aprobar(s.secretaria, idOtra);
      const filas = await evaluacionesDe(A(), esc.x1.alumnoId);
      expect(filas).toHaveLength(1);
      expect(contenidoDeLaFila(filas[0]!)).toEqual(camposDelCuerpo(otra));
    });
  });
});
