// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  CREADA_EN,
  cuerpoRecomendacion,
  detallesDe,
  exigirFuncionalidadDe013,
  leerSolicitudes,
  nivelDelAlumno,
  NIVELES,
  rutaRecomendar,
  solicitudesDe,
} from '../../utilidades/escenario-evaluaciones';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import type { Retenedor } from '../../utilidades/planes-clases';

// Criterio 14 (crítico, HU-21, D-07, RN-18): `POST /api/mis-alumnos/{id}/recomendacion-nivel` con `recomendarNivelSchema` (estricto: `nivelPropuesto`, `motivo` de 3 a 300 caracteres con 3 visibles), para un alumno del entrenador, sigue el orden de DT-6 con la fila del alumno en `FOR UPDATE` (así dos recomendaciones del mismo alumno se
// ordenan) y: sin recomendación pendiente y con `nivelPropuesto` distinto de `alumnos.nivel` crea la `PENDIENTE` con `nivel_actual` igual al nivel de ese momento y responde 201 con `{ recomendacion }`; si ya hay una pendiente del mismo entrenador con el mismo `nivelPropuesto`, 200 con esa, sin escribir (un doble clic no duplica);
// si hay otra pendiente (de otro entrenador o con otro nivel), 409 `RECOMENDACION_PENDIENTE` con `detalles.nivelPropuesto`; `nivelPropuesto` igual al nivel actual, 409 `NIVEL_IGUAL_AL_ACTUAL`; dos `POST` a la vez para el mismo alumno (del mismo o de dos entrenadores): una sola fila `PENDIENTE`, el segundo responde 200 o 409 según las reglas anteriores, nunca 500; si aun
// así el único parcial choca (23505), responde `RECOMENDACION_PENDIENTE` por el nombre del índice (regla de 004). No cambia `alumnos.nivel` ni deja auditoría. Se puede subir o bajar, también de a dos niveles (DR-6).
// Lecturas estrictas elegidas: los alumnos de la 012 son `AVANZADO` y la propuesta por defecto es `INTERMEDIO`; el alumno con clases de c1 y c2 es de E1 y de E2; «sin escribir» se prueba avanzando el reloj una hora entre las dos peticiones: la fila queda idéntica (también `actualizado_en`); `detalles.nivelPropuesto` del 409 es un nivel válido (la spec no dice si es el pedido o el
// de la pendiente); las carreras son deterministas: la prueba retiene la fila del alumno, envía las dos peticiones una tras otra (cada una cuando la anterior ya quedó esperando) y suelta; quien llega primero crea (201) y quien llega después recibe 200 (mismo entrenador y mismo nivel) o 409 `RECOMENDACION_PENDIENTE`; el caso del índice se provoca
// con una `PENDIENTE` de otra persona escrita y todavía sin confirmar por la prueba: la petición queda esperando y, al confirmar, responde 409 `RECOMENDACION_PENDIENTE` (nunca 500), sea por la lectura de la pendiente o por el 23505 del índice.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('recomendar un cambio de nivel (criterio 14)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    await exigirFuncionalidadDe013(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);
  const recomendar = (alumnoId: string, cookie: string, cuerpo: unknown = cuerpoRecomendacion()) =>
    pedirCrudo(ctx.app, 'POST', rutaRecomendar(alumnoId), { cookie, cuerpo });
  const enviar = (alumnoId: string, cookie: string, cuerpo: unknown) => (): Promise<Respuesta> =>
    ctx.http.enviar('POST', rutaRecomendar(alumnoId), { cookie, cuerpo });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe('crear la recomendación', () => {
    it('sin pendiente y con otro nivel: 201 con la recomendación PENDIENTE; la fila guarda el nivel actual del alumno, el propuesto, el motivo y a E1; no cambia el nivel ni deja auditoría', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'RecomiendaZq' });
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      const respuesta = await recomendar(
        alumno.alumnoId,
        sesiones.e1,
        cuerpoRecomendacion({ motivo: 'Domina los cuatro estilos' }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(respuesta.body?.['recomendacion']).toMatchObject({
        estado: 'PENDIENTE',
        nivelActual: 'AVANZADO',
        nivelPropuesto: 'INTERMEDIO',
        motivo: 'Domina los cuatro estilos',
      });
      const filas = await solicitudesDe(A(), alumno.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entrenador_id: esc.E1.id,
        nivel_actual: 'AVANZADO',
        nivel_propuesto: 'INTERMEDIO',
        motivo: 'Domina los cuatro estilos',
        estado: 'PENDIENTE',
        resuelta_por: null,
        resuelta_en: null,
        motivo_rechazo: null,
      });
      expect(filas[0]?.creado_en.toISOString()).toBe(AHORA_012.toISOString());
      expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el nivel general no cambia').toBe('AVANZADO');
      expect(await leerAuditoriaDeAcademia(A()), 'recomendar no deja auditoría (DR-10)').toEqual(auditoriaAntes);
    });

    it.each([
      ['subir un nivel', 'BASICO', 'INTERMEDIO'],
      ['subir de a dos niveles', 'BASICO', 'AVANZADO'],
      ['bajar un nivel', 'AVANZADO', 'INTERMEDIO'],
      ['bajar de a dos niveles', 'AVANZADO', 'BASICO'],
    ])(
      '%s: de %s a %s se acepta, y nivel_actual es el del alumno en ese momento',
      async (_nombre, actual, propuesto) => {
        const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nivel: actual });

        const respuesta = await recomendar(
          alumno.alumnoId,
          sesiones.e1,
          cuerpoRecomendacion({ nivelPropuesto: propuesto }),
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        expect((await solicitudesDe(A(), alumno.alumnoId))[0]).toMatchObject({
          nivel_actual: actual,
          nivel_propuesto: propuesto,
        });
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe(actual);
      },
    );

    it('el motivo de 3 y de 300 caracteres se acepta (los bordes)', async () => {
      for (const motivo of ['abc', 'a'.repeat(300)]) {
        const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });

        const respuesta = await recomendar(alumno.alumnoId, sesiones.e1, cuerpoRecomendacion({ motivo }));

        expect(respuesta.status, `${motivo.length} caracteres: ${respuesta.texto.slice(0, 200)}`).toBe(201);
      }
    });
  });

  describe('un doble clic no duplica', () => {
    it('la misma recomendación del mismo entrenador responde 200 con la existente, sin escribir (la fila queda idéntica, también actualizado_en), aunque el motivo del segundo pedido sea otro', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const primera = await recomendar(
        alumno.alumnoId,
        sesiones.e1,
        cuerpoRecomendacion({ motivo: 'El motivo de la primera vez' }),
      );
      expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
      const antes = await leerSolicitudes(A());
      const dosHorasDespues = sesionesDe012(ctx, esc, enLima('2026-11-15', '12:00'));

      const repetida = await recomendar(
        alumno.alumnoId,
        dosHorasDespues.e1,
        cuerpoRecomendacion({ motivo: 'Otro motivo, el mismo nivel' }),
      );

      expect(repetida.status, repetida.texto.slice(0, 300)).toBe(200);
      expect(repetida.body?.['recomendacion']).toEqual(primera.body?.['recomendacion']);
      expect(await leerSolicitudes(A()), 'la fila queda idéntica').toEqual(antes);
    });
  });

  describe('si hay otra pendiente: 409 RECOMENDACION_PENDIENTE con detalles.nivelPropuesto', () => {
    it.each([
      ['E1 con otro nivel', 'e1', 'BASICO'],
      ['E2 con el mismo nivel', 'e2', 'INTERMEDIO'],
      ['E2 con otro nivel', 'e2', 'BASICO'],
    ] as const)('%s', async (_nombre, quien, nivel) => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id] });
      expect((await recomendar(alumno.alumnoId, sesiones.e1)).status, 'control: la pendiente de E1').toBe(201);
      const antes = await instantanea();

      const respuesta = await recomendar(
        alumno.alumnoId,
        sesiones[quien],
        cuerpoRecomendacion({ nivelPropuesto: nivel }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'RECOMENDACION_PENDIENTE',
      ]);
      expect(NIVELES as readonly unknown[]).toContain(detallesDe(respuesta)?.['nivelPropuesto']);
      expect(await instantanea(), 'no escribe nada').toEqual(antes);
    });

    it('una pendiente de un alumno no impide recomendar a otro alumno', async () => {
      const uno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id] });
      expect((await recomendar(uno.alumnoId, sesiones.e1)).status).toBe(201);

      const respuesta = await recomendar(otro.alumnoId, sesiones.e1);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await leerSolicitudes(A())).toHaveLength(2);
    });
  });

  describe('nivelPropuesto igual al nivel actual: 409 NIVEL_IGUAL_AL_ACTUAL', () => {
    it('proponer el nivel que el alumno ya tiene responde 409 y no escribe', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nivel: 'INTERMEDIO' });
      const antes = await instantanea();

      const respuesta = await recomendar(
        alumno.alumnoId,
        sesiones.e1,
        cuerpoRecomendacion({ nivelPropuesto: 'INTERMEDIO' }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'NIVEL_IGUAL_AL_ACTUAL',
      ]);
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('el cuerpo (estricto): 400 SOLICITUD_INVALIDA y no escribe', () => {
    it.each([
      ['un nivel que no existe', { nivelPropuesto: 'EXPERTO' }],
      ['un nivel en minúsculas', { nivelPropuesto: 'intermedio' }],
      ['sin nivel', { nivelPropuesto: undefined }],
      ['sin motivo', { motivo: undefined }],
      ['un motivo vacío', { motivo: '' }],
      ['un motivo de 2 caracteres', { motivo: 'ab' }],
      ['un motivo con solo 2 caracteres visibles', { motivo: '  ab  ' }],
      ['un motivo de 301 caracteres', { motivo: 'a'.repeat(301) }],
      ['el alumno en el cuerpo', { alumnoId: randomUUID() }],
      ['el entrenador en el cuerpo', { entrenadorId: randomUUID() }],
      ['el nivel actual en el cuerpo', { nivelActual: 'BASICO' }],
      ['el estado en el cuerpo', { estado: 'APROBADA' }],
    ])('%s', async (_nombre, sobre) => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const antes = await instantanea();

      const respuesta = await recomendar(alumno.alumnoId, sesiones.e1, cuerpoRecomendacion(sobre));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('dos POST a la vez para el mismo alumno: una sola fila PENDIENTE, nunca 500', () => {
    /** Retiene la fila del alumno, envía las dos peticiones en orden y suelta; sin 5xx ni interbloqueo, ni en las respuestas ni en el registro técnico. */
    async function cruce(alumnoId: string, enviarEn: (() => Promise<Respuesta>)[]): Promise<Respuesta[]> {
      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener: retenerAlumno(A(), alumnoId),
        enviar: enviarEn,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las dos peticiones debían quedar esperando la fila del alumno').toBe(true);
      sinErroresDelServidor(resultados);
      expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
      return resultados;
    }

    it('el mismo entrenador con el mismo nivel (dos clics): la primera es 201, la segunda 200 con la misma, y queda una fila', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const cuerpo = cuerpoRecomendacion();

      const [primera, segunda] = await cruce(alumno.alumnoId, [
        enviar(alumno.alumnoId, sesiones.e1, cuerpo),
        enviar(alumno.alumnoId, sesiones.e1, cuerpo),
      ]);

      expect(
        [primera?.status, segunda?.status],
        `${primera?.texto.slice(0, 200)} | ${segunda?.texto.slice(0, 200)}`,
      ).toEqual([201, 200]);
      expect(segunda?.body?.['recomendacion']).toEqual(primera?.body?.['recomendacion']);
      expect(await solicitudesDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it.each([
      ['E1 con INTERMEDIO y E2 con BASICO (dos entrenadores, dos niveles)', 'INTERMEDIO', 'BASICO'],
      ['E1 y E2 con el mismo nivel', 'INTERMEDIO', 'INTERMEDIO'],
    ])(
      '%s: quien llega primero crea (201), quien llega después recibe 409 RECOMENDACION_PENDIENTE, y queda una sola fila PENDIENTE',
      async (_nombre, nivelDeE1, nivelDeE2) => {
        const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id] });

        for (const [primero, segundo] of [
          ['e1', 'e2'],
          ['e2', 'e1'],
        ] as const) {
          const niveles = { e1: nivelDeE1, e2: nivelDeE2 };
          const [primera, segunda] = await cruce(alumno.alumnoId, [
            enviar(alumno.alumnoId, sesiones[primero], cuerpoRecomendacion({ nivelPropuesto: niveles[primero] })),
            enviar(alumno.alumnoId, sesiones[segundo], cuerpoRecomendacion({ nivelPropuesto: niveles[segundo] })),
          ]);

          expect(primera?.status, primera?.texto.slice(0, 200)).toBe(201);
          expect([segunda?.status, segunda?.body?.['codigo']], segunda?.texto.slice(0, 200)).toEqual([
            409,
            'RECOMENDACION_PENDIENTE',
          ]);
          const pendientes = (await solicitudesDe(A(), alumno.alumnoId)).filter((fila) => fila.estado === 'PENDIENTE');
          expect(pendientes, 'una sola PENDIENTE').toHaveLength(1);
          expect(pendientes[0]?.entrenador_id).toBe(primero === 'e1' ? esc.E1.id : esc.E2.id);
          // Para el siguiente orden, la pendiente se rechaza y se vuelve a empezar.
          await limpiarPendiente(pendientes[0]!.id);
        }
      },
    );

    it('una PENDIENTE de otra persona escrita y sin confirmar por la prueba: la petición espera y, al confirmar, responde 409 RECOMENDACION_PENDIENTE (nunca 500), sea por la lectura de la pendiente o por el 23505 del índice', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id] });
      const retener = async (retenedor: Retenedor): Promise<void> => {
        await retenedor.consultar(
          `INSERT INTO solicitudes_cambio_nivel (id, academia_id, alumno_id, entrenador_id, nivel_actual, nivel_propuesto, motivo, estado, creado_en, actualizado_en)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'AVANZADO', 'BASICO', 'La pendiente de E2 que otro proceso escribe', 'PENDIENTE', $5, $5)`,
          [randomUUID(), A(), alumno.alumnoId, esc.E2.id, CREADA_EN],
        );
      };

      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener,
        enviar: [enviar(alumno.alumnoId, sesiones.e1, cuerpoRecomendacion())],
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'la petición debía quedar esperando la escritura sin confirmar').toBe(true);
      const [respuesta] = resultados as [Respuesta];
      sinErroresDelServidor(resultados);
      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'RECOMENDACION_PENDIENTE',
      ]);
      expect(await solicitudesDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(errores(), 'ninguna operación registró un error').toEqual([]);
    });
  });

  /** Deja una `PENDIENTE` resuelta (como dueño) para repetir el caso con el otro orden. */
  async function limpiarPendiente(solicitudId: string): Promise<void> {
    await ejecutarComo(
      'propietario',
      `UPDATE solicitudes_cambio_nivel
          SET estado = 'RECHAZADA', resuelta_por = $2::uuid, resuelta_en = $3, motivo_rechazo = 'Se repite el caso', actualizado_en = $3
        WHERE id = $1::uuid`,
      [solicitudId, esc.e.secretariaA.id, CREADA_EN],
      { academiaId: A() },
    );
  }
});
