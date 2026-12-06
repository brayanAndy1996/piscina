// spec: 018-clases-recuperables (pruebas protegidas)
// A5 aprobado por Bryan el 06/12/2026 (lo esperado se alinea con la 005, la 009 y la 018a).
// A6 aprobado por Bryan el 06/12/2026 (dos marcados de la misma agendada con claves distintas: gana cualquiera de los dos; uno 201 y el otro ASISTENCIA_YA_REGISTRADA).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { asistenciasDe, en, enLima, marcar, rechazoDe, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cruce as cruceSimple } from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  agendarApi,
  agendadasDe,
  cancelarAgendadaApi,
  codigoDe,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  INSTANTES_DEL_14,
  LUNES_14_DIC,
  LUNES_21_DIC,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import { retenerAlumno, retenerMatriculasDe } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';

// Criterio 32 (crítico): las reglas de clave de los criterios 13 y 36 de la 009 valen igual (el 200 repite con `clases` de la habilitación y `recuperacionAgendada`). Pruebas deterministas (espera comprobada con `pg_blocking_pids`), sin `40P01` ni 500: dos marcados de la misma agendada con claves distintas (201 y `ASISTENCIA_YA_REGISTRADA`; una fila, `usadas` sube 1); una cancelación y un marcado en el borde del inicio (o la cancelación 200 y el marcado sin sesión,
// o el marcado 201 y la cancelación `RECUPERACION_YA_EMPEZO`); la tarea y un registro posterior de la agendada (nunca una falta sin cubrir junto a su asistencia); un registro posterior de una agendada terminada y una agenda nueva con la última unidad (uno 201 y el otro `SIN_CLASES_RESTANTES` o `RECUPERABLE_NO_DISPONIBLE`; nunca `usadas` más agendadas que apartan sobre `cantidad`).
// Cómo se prueba: la prueba retiene una fila que las operaciones necesitan (la del alumno o sus matrículas), envía las dos operaciones en orden de llegada, comprueba que las dos esperan y recién entonces suelta. Una implementación que bloquee en otro orden (la habilitación o la agendada antes que el alumno, o las matrículas de origen después de la tarea de faltas) forma un ciclo y termina en `40P01`.
// Lecturas estrictas elegidas: (1) la agendada es la del lunes 14/12/2026 de 19:00 a 20:00 (`lunes19`) y el reloj va en el inicio (`2026-12-15T00:00:00.000Z`) salvo donde se dice otra cosa; (2) no se supone qué petición gana: se comprueba el conjunto de resultados válidos y el resultado final en la base; (3) la cancelación y el marcado en el borde se prueban de dos formas: con el reloj en `2026-12-14T23:59:59.999Z` en las dos (la cancelación 200 y el marcado sin sesión, `FUERA_DE_HORARIO`, en cualquier orden) y con el reloj que
// pasa del `23:59:59.999Z` al inicio mientras las dos esperan, lo que prueba que «ahora» se lee después de los bloqueos (el marcado 201 y la cancelación `RECUPERACION_YA_EMPEZO`, o `RECUPERACION_ASISTIDA` si el marcado ya había confirmado); (4) «sin 40P01» se comprueba también en el registro técnico (ninguna línea con `40P01`, `deadlock` ni `interbloqueo` y ninguna de nivel de error); (5) la tarea y el posterior corren a las 20:30 de ese lunes y el
// resultado correcto es una asistencia y, o ninguna falta, o una falta cubierta con esa asistencia; (6) la última unidad se prueba con una habilitación de 1 clase: la agendada del 14/12 ya terminó (no aparta), así que tanto el posterior como una agenda del 21/12 caben solos, y juntos no.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

describe('la agenda frente a las demás operaciones del mismo alumno (criterio 32)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const sinInterbloqueo = (respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[] = []) => {
    for (const r of respuestas) expect(r.status, r.texto.slice(0, 300)).toBeLessThan(500);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter((l) => typeof l['level'] === 'number' && l['level'] >= 50);
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };
  async function conAgendada(habilitacion: { cantidad?: number } = {}) {
    const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion });
    const agendada = await sembrarAgendada(esc, {
      habilitacionId: alumno.h.id,
      alumnoId: alumno.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });
    return { alumno, agendada };
  }
  /** Retiene al alumno, envía las peticiones en orden, espera a que todas esperen, pasa el reloj al inicio de la clase y suelta. */
  async function conRelojQuePasa(
    alumnoId: string,
    enviar: readonly (() => Promise<RespuestaApi>)[],
  ): Promise<RespuestaApi[]> {
    const retenedor = await abrirRetenedor(A());
    try {
      await retenerAlumno(A(), alumnoId)(retenedor);
      const peticiones = [];
      for (const [indice, envio] of enviar.entries()) {
        peticiones.push(observar(envio()));
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= indice + 1,
          peticiones,
          'las peticiones ni respondieron ni quedaron esperando el bloqueo de la prueba.',
        );
        expect(espero, 'cada operación debía quedar esperando').toBe(true);
      }
      ctx.reloj.fijar(INSTANTES_DEL_14.inicio);
      await retenedor.liberar('COMMIT');
      return await conLimite(
        Promise.all(peticiones.map((p) => p.resultado)),
        'Las peticiones no respondieron tras liberar el bloqueo.',
      );
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  }
  const habilitacionDe = async (alumnoId: string) => (await habilitacionesDe(A(), alumnoId))[0];

  describe('dos marcados de la misma agendada', () => {
    it('con claves distintas: uno 201 y el otro 409 ASISTENCIA_YA_REGISTRADA (gana cualquiera de los dos, A6), una sola fila y usadas sube 1', async () => {
      const { alumno } = await conAgendada();
      const sesion = en(ctx, esc, INSTANTES_DEL_14.inicio).secretaria;

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), alumno.alumnoId), [
        () => marcar(ctx, 'QR', sesion, alumno),
        () => marcar(ctx, 'MANUAL', sesion, alumno),
      ]);

      const ganadoras = respuestas.filter((r) => r.status === 201);
      const perdedoras = respuestas.filter((r) => r.status !== 201);
      expect(ganadoras, 'exactamente una respuesta 201').toHaveLength(1);
      expect(perdedoras, 'exactamente una respuesta que no es 201').toHaveLength(1);
      const ganadora = ganadoras[0] as RespuestaApi;
      const perdedora = perdedoras[0] as RespuestaApi;
      expect(resultadoDe(ganadora, 201).asistencia.fecha).toBe(LUNES_14_DIC);
      rechazoDe(perdedora, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
      sinInterbloqueo(respuestas);
    });

    it('con la misma clave y el mismo pedido: 201 y 200 con la misma asistencia (repetida, con las clases de la habilitación y recuperacionAgendada), una fila y usadas sube 1', async () => {
      const { alumno } = await conAgendada();
      const sesion = en(ctx, esc, INSTANTES_DEL_14.inicio).secretaria;
      const sobre = { claveIdempotencia: '5b1d9e34-6f27-4a8c-b3d0-91c2e7a4f658' };

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), alumno.alumnoId), [
        () => marcar(ctx, 'QR', sesion, alumno, sobre),
        () => marcar(ctx, 'QR', sesion, alumno, sobre),
      ]);

      expect(respuestas.map((r) => r.status).sort()).toEqual([200, 201]);
      const [uno, dos] = respuestas.map((r) => resultadoDe(r, r.status));
      expect(uno?.asistencia.id).toBe(dos?.asistencia.id);
      const repetida = (respuestas.find((r) => r.status === 200) as RespuestaApi).body as Record<string, unknown>;
      expect(repetida['repetida']).toBe(true);
      expect(repetida['clases']).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect(repetida['recuperacionAgendada']).toEqual({ mesOrigen: '2026-11', fechaLimite: '2026-12-31' });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
      sinInterbloqueo(respuestas);
    });
  });

  describe('una cancelación y un marcado en el borde del inicio', () => {
    it.each([
      ['la cancelación llega primero', true],
      ['el marcado llega primero', false],
    ])(
      'con el reloj un milisegundo antes del inicio en las dos (%s): la cancelación 200 y el marcado sin sesión (409 FUERA_DE_HORARIO si llegó antes de la cancelación; MENSUALIDAD_NO_VIGENTE si llegó después, porque la agendada ya no es su sesión); la agendada queda CANCELADA y sin asistencia',
      async (_nombre, cancelacionPrimero) => {
        const { alumno, agendada } = await conAgendada();
        const sesion = en(ctx, esc, INSTANTES_DEL_14.unMsAntes);
        const cancelar = () => cancelarAgendadaApi(ctx, sesion.secretaria, agendada.id);
        const marcarYa = () => marcar(ctx, 'QR', sesion.secretaria, alumno);

        const respuestas = await cruceSimple(
          A(),
          retenerAlumno(A(), alumno.alumnoId),
          cancelacionPrimero ? [cancelar, marcarYa] : [marcarYa, cancelar],
        );

        const cancelacion = respuestas[cancelacionPrimero ? 0 : 1] as RespuestaApi;
        const marcado = respuestas[cancelacionPrimero ? 1 : 0] as RespuestaApi;
        expect(cancelacion.status, cancelacion.texto).toBe(200);
        if (cancelacionPrimero) rechazoDe(marcado, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
        else rechazoDe(marcado, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect((await agendadasDe(A(), alumno.alumnoId))[0]).toMatchObject({
          estado: 'CANCELADA',
          asistencia_id: null,
        });
        expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
        sinInterbloqueo(respuestas);
      },
    );

    it.each([
      ['la cancelación llega primero', true],
      ['el marcado llega primero', false],
    ])(
      'con el reloj que pasa al inicio mientras las dos esperan (%s): el marcado 201 y la cancelación 409 (RECUPERACION_YA_EMPEZO, o RECUPERACION_ASISTIDA si el marcado confirmó antes); la agendada nunca queda CANCELADA con asistencia',
      async (_nombre, cancelacionPrimero) => {
        const { alumno, agendada } = await conAgendada();
        const sesion = en(ctx, esc, INSTANTES_DEL_14.unMsAntes);
        const cancelar = () => cancelarAgendadaApi(ctx, sesion.secretaria, agendada.id);
        const marcarYa = () => marcar(ctx, 'QR', sesion.secretaria, alumno);
        const respuestas = await conRelojQuePasa(
          alumno.alumnoId,
          cancelacionPrimero ? [cancelar, marcarYa] : [marcarYa, cancelar],
        );

        const cancelacion = respuestas[cancelacionPrimero ? 0 : 1] as RespuestaApi;
        const marcado = respuestas[cancelacionPrimero ? 1 : 0] as RespuestaApi;
        expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_14_DIC);
        expect(cancelacion.status, cancelacion.texto).toBe(409);
        expect(['RECUPERACION_YA_EMPEZO', 'RECUPERACION_ASISTIDA']).toContain(codigoDe(cancelacion));
        const [fila] = await agendadasDe(A(), alumno.alumnoId);
        expect(fila?.estado).toBe('AGENDADA');
        expect(fila?.asistencia_id).not.toBeNull();
        sinInterbloqueo(respuestas);
      },
    );
  });

  describe('la tarea de faltas y un registro posterior de la misma agendada', () => {
    it.each([
      ['la tarea llega primero', true],
      ['el posterior llega primero', false],
    ])(
      '%s: una asistencia y, o ninguna falta, o una sola falta cubierta con esa asistencia; nunca una falta sin cubrir junto a su asistencia',
      async (_nombre, tareaPrimero) => {
        const { alumno } = await conAgendada();
        const ahora = enLima(LUNES_14_DIC, '20:30');
        const sesion = en(ctx, esc, ahora);
        const tarea = async (): Promise<RespuestaApi | undefined> => {
          await ejecutarFaltas(ctx, ahora);
          return undefined;
        };
        const posterior = () =>
          registrarPosterior(ctx, sesion.secretaria, alumno.alumnoId, LUNES_14_DIC, '19:05', {
            motivo: 'La secretaria no estaba en la entrada',
          });

        const { resultados, todasEsperaron } = await conRetencion<RespuestaApi | undefined>({
          academiaId: A(),
          retener: retenerMatriculasDe(A(), alumno.alumnoId),
          enviar: tareaPrimero ? [tarea, posterior] : [posterior, tarea],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la matrícula de origen').toBe(
          true,
        );
        const delPosterior = resultados[tareaPrimero ? 1 : 0] as RespuestaApi;
        expect(resultadoDe(delPosterior, 201).asistencia.registroPosterior).toBe(true);
        const asistencias = await asistenciasDe(A(), alumno.alumnoId);
        expect(asistencias).toHaveLength(1);
        const faltas = (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14_DIC);
        for (const falta of faltas)
          expect(falta.asistencia_id, 'una falta sin cubrir junto a su asistencia').toBe(asistencias[0]?.id);
        expect(faltas.length).toBeLessThanOrEqual(1);
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
        sinInterbloqueo(resultados.filter((r): r is RespuestaApi => r !== undefined));
      },
    );
  });

  describe('un registro posterior de una agendada terminada y una agenda nueva con la última unidad', () => {
    it.each([
      ['el posterior llega primero', true],
      ['la agenda nueva llega primero', false],
    ])(
      '%s: uno 201 y el otro SIN_CLASES_RESTANTES o RECUPERABLE_NO_DISPONIBLE; nunca usadas más agendadas que apartan sobre la cantidad',
      async (_nombre, posteriorPrimero) => {
        const { alumno } = await conAgendada({ cantidad: 1 });
        const ahora = enLima(LUNES_14_DIC, '20:30');
        const sesion = en(ctx, esc, ahora);
        const posterior = () =>
          registrarPosterior(ctx, sesion.secretaria, alumno.alumnoId, LUNES_14_DIC, '19:05', {
            motivo: 'La secretaria no estaba en la entrada',
          });
        const agendarNueva = () =>
          agendarApi(ctx, sesion.secretaria, alumno.h.id, cuerpoAgendar(esc.lunes19.id, LUNES_21_DIC));

        const respuestas = await cruceSimple(
          A(),
          retenerAlumno(A(), alumno.alumnoId),
          posteriorPrimero ? [posterior, agendarNueva] : [agendarNueva, posterior],
        );

        const delPosterior = respuestas[posteriorPrimero ? 0 : 1] as RespuestaApi;
        const delaAgenda = respuestas[posteriorPrimero ? 1 : 0] as RespuestaApi;
        const ganoElPosterior = delPosterior.status === 201;
        const ganoLaAgenda = delaAgenda.status === 201;
        expect(ganoElPosterior !== ganoLaAgenda, 'uno gana y el otro pierde').toBe(true);
        if (!ganoElPosterior) rechazoDe(delPosterior, 'SIN_CLASES_RESTANTES', 'ROJA');
        if (!ganoLaAgenda) expect(resumen(delaAgenda), delaAgenda.texto).toEqual([409, 'RECUPERABLE_NO_DISPONIBLE']);
        const h = await habilitacionDe(alumno.alumnoId);
        const { rows } = await ejecutarComo(
          'propietario',
          `SELECT count(*)::int AS n FROM recuperaciones_agendadas
            WHERE academia_id = $1::uuid AND clase_recuperable_id = $2::uuid AND estado = 'AGENDADA' AND asistencia_id IS NULL AND fecha >= $3::date`,
          [A(), alumno.h.id, '2026-12-15'],
          { academiaId: A() },
        );
        const apartan = (rows[0] as { n: number }).n;
        expect(
          (h?.usadas ?? 0) + apartan,
          'usadas más agendadas que apartan no pasan de la cantidad',
        ).toBeLessThanOrEqual(1);
        sinInterbloqueo(respuestas);
      },
    );
  });
});
