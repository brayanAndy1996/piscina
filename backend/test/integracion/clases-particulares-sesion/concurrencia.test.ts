// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  asistenciasDe,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  enLima,
  LUNES,
  marcarManual,
  marcarPorQr,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  claseDe,
  codigoDe,
  comprobarInvariantesDeClases,
  cruce,
  cuerpoReprogramacion,
  detallesDe,
  leerClasePorId,
  leerClases,
  reprogramarClaseApi,
  retenerClase,
  retenerPersona,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  asistenciaDe,
  cuerpoAsistenciaParticular,
  DIA_DE_LA_SESION,
  type Escenario016b,
  HORA_DE_LA_SESION,
  leerAsistenciaDeClase,
  leerAsistenciasDeClases,
  MOTIVO_POSTERIOR,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
} from '../../utilidades/escenario-sesion-particular';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';

// Criterio 33 (crítico): pruebas deterministas (espera comprobada con `pg_blocking_pids`, que lee `pg_locks`), sin `40P01` ni 500: dos registros de la misma clase con claves distintas (uno 201 y el otro `ASISTENCIA_YA_REGISTRADA`); un registro y una reprogramación (o el registro 201 y la reprogramación `CLASE_PARTICULAR_NO_REPROGRAMABLE`, o la
// reprogramación primero y el registro con la ventana nueva); un registro y el marcado normal del mismo alumno el mismo día; un registro y la tarea de faltas. Criterio 30: el registro toma, en este orden, actor → alumno → clase → inserción.
// Lecturas estrictas elegidas: (1) la prueba retiene con `FOR UPDATE` una fila que las dos operaciones necesitan (la clase, o la persona), envía las dos en un orden conocido (cada una cuando la anterior ya está esperando, así se sabe quién llegó primero a la cola de bloqueos), comprueba que las dos esperan y suelta: gana la que llegó primero y el resultado de la otra es el que la
// spec nombra para ese orden; (2) la misma clave a la vez: la segunda ve la clase `REALIZADA` con su clave y responde 200 con el mismo cuerpo, no `ASISTENCIA_YA_REGISTRADA`; (3) «la reprogramación primero» mueve la clase a otro día: el registro de «ahora» (todavía antes del nuevo inicio) responde `CLASE_NO_INICIADA` y la clase queda `PAGADA` en su horario nuevo; (4) el registro y el marcado
// normal usan una clase particular y una grupal que coinciden de 18:00 a 19:00 (la prueba las siembra así) y las dos terminan 201, en los dos órdenes y con las dos vías del marcado; solo el marcado descuenta una clase; (5) el registro y la tarea de faltas se prueban con la particular de las 15:00 registrada después de la clase grupal de las 18:00 (registro posterior, 19:30): en los dos
// órdenes queda la asistencia de la particular y la falta de la grupal sin cubrir; (6) el orden de bloqueos se comprueba con la persona retenida: mientras el registro espera a la persona, todavía no tiene la fila de la clase (`FOR UPDATE NOWAIT` sobre ella no falla); (7) nunca queda una clase `REALIZADA` sin su asistencia ni una asistencia de una clase que no está `REALIZADA`.

/** Todas las clases `REALIZADA` tienen una sola asistencia y ninguna otra la tiene (la invariante del criterio 29, vista desde la API). */
async function comprobarSesiones(academiaId: string): Promise<void> {
  const asistencias = await leerAsistenciasDeClases(academiaId);
  for (const clase of await leerClases(academiaId)) {
    const suyas = asistencias.filter((fila) => fila.clase_particular_id === clase.id);
    expect(suyas, `la clase ${clase.estado} ${clase.id}`).toHaveLength(clase.estado === 'REALIZADA' ? 1 : 0);
  }
}

describe('la sesión de la clase particular a la vez: un solo ganador y sin interbloqueos (criterio 33)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const DENTRO = enLima(DIA_DE_LA_SESION, '19:05:00.000');
  const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'PAGADA', fecha: DIA_DE_LA_SESION, horaInicio: HORA_DE_LA_SESION, ...sobre });
  const resumen = (r: RespuestaApi): [number, string | undefined] => [r.status, codigoDe(r)];
  const dos = (r: RespuestaApi[]) => r as [RespuestaApi, RespuestaApi];
  const textos = (r: RespuestaApi[]) => r.map((x) => x.texto.slice(0, 200)).join(' | ');

  describe('sobre la misma clase', () => {
    it('dos registros con claves distintas: el primero 201 y el otro 409 ASISTENCIA_YA_REGISTRADA; queda una asistencia y una auditoría', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id),
          () => registrarAsistenciaApi(ctx, sesiones.admin, clase.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'ASISTENCIA_YA_REGISTRADA'],
      ]);
      expect(await leerAsistenciaDeClase(A(), clase.id)).toHaveLength(1);
      expect((await leerAsistenciaDeClase(A(), clase.id))[0]?.registrado_por).toBe(esc.e.secretariaA.id);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toHaveLength(1);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('REALIZADA');
      await comprobarSesiones(A());
      await comprobarInvariantesDeClases(A());
    });

    it('el orden contrario gana el otro: el segundo que llegó a la cola es quien responde 409', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => registrarAsistenciaApi(ctx, sesiones.admin, clase.id),
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'ASISTENCIA_YA_REGISTRADA'],
      ]);
      expect((await leerAsistenciaDeClase(A(), clase.id))[0]?.registrado_por).toBe(esc.e.adminA.id);
    });

    it('dos registros con la misma clave: el primero 201 y el otro 200 con el mismo cuerpo; queda una asistencia y una auditoría', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);
      const cuerpo = cuerpoAsistenciaParticular();

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo),
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo),
        ]),
      );

      expect([resultados[0].status, resultados[1].status], textos(resultados)).toEqual([201, 200]);
      expect(resultados[1].body).toEqual(resultados[0].body);
      expect(await leerAsistenciaDeClase(A(), clase.id)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toHaveLength(1);
      await comprobarSesiones(A());
    });

    it('un registro y una reprogramación, el registro primero: el registro 201 y la reprogramación 409 CLASE_PARTICULAR_NO_REPROGRAMABLE con el estado REALIZADA', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id),
          () =>
            reprogramarClaseApi(
              ctx,
              sesiones.admin,
              clase.id,
              cuerpoReprogramacion(esc.e.entrenadorA.id, { fecha: '2026-12-02', horaInicio: '10:00' }),
            ),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        201,
        [409, 'CLASE_PARTICULAR_NO_REPROGRAMABLE'],
      ]);
      expect(detallesDe(resultados[1])['estado']).toBe('REALIZADA');
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        estado: 'REALIZADA',
        fecha: DIA_DE_LA_SESION,
        hora_inicio: HORA_DE_LA_SESION,
      });
      await comprobarSesiones(A());
    });

    it('un registro y una reprogramación, la reprogramación primero: la reprogramación 200 y el registro se juzga con la ventana nueva (CLASE_NO_INICIADA); la clase queda PAGADA en su horario nuevo, sin asistencia', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);

      const resultados = dos(
        await cruce(A(), retenerClase(A(), clase.id), [
          () =>
            reprogramarClaseApi(
              ctx,
              sesiones.admin,
              clase.id,
              cuerpoReprogramacion(esc.e.entrenadorA.id, { fecha: '2026-12-02', horaInicio: '10:00' }),
            ),
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id),
        ]),
      );

      expect([resultados[0].status, resumen(resultados[1])], textos(resultados)).toEqual([
        200,
        [409, 'CLASE_NO_INICIADA'],
      ]);
      expect(claseDe(resultados[0])).toMatchObject({ estado: 'PAGADA', fecha: '2026-12-02', horaInicio: '10:00' });
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        estado: 'PAGADA',
        fecha: '2026-12-02',
        hora_inicio: '10:00',
      });
      expect(await leerAsistenciaDeClase(A(), clase.id)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toEqual([]);
      await comprobarSesiones(A());
    });

    it('dos registros de dos clases de la misma persona a la vez: los dos 201 (se ordenan en la fila de la persona, sin interbloqueo)', async () => {
      const una = await pagada();
      const otra = await pagada({ alumnoId: una.alumnoId, entrenadorId: esc.entrenadorA2.id });
      const sesiones = sesionesEn(ctx, esc, DENTRO);

      const resultados = dos(
        await cruce(A(), retenerPersona(A(), una.alumnoId), [
          () => registrarAsistenciaApi(ctx, sesiones.secretaria, una.id),
          () => registrarAsistenciaApi(ctx, sesiones.admin, otra.id),
        ]),
      );

      expect([resultados[0].status, resultados[1].status], textos(resultados)).toEqual([201, 201]);
      expect(asistenciaDe(resultados[0]).registroPosterior).toBe(false);
      expect((await leerAsistenciasDeClases(A())).filter((fila) => fila.alumno_id === una.alumnoId)).toHaveLength(2);
      await comprobarSesiones(A());
    });
  });

  describe('el orden de los bloqueos: actor → alumno → clase', () => {
    it('mientras el registro espera la fila de la persona todavía no tiene la fila de la clase: otra transacción la toma con NOWAIT; al soltar, el registro termina 201', async () => {
      const clase = await pagada();
      const sesiones = sesionesEn(ctx, esc, DENTRO);
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          clase.alumnoId,
        ]);
        const registro = observar(registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id));
        expect(
          await esperarEspera(
            async () => (await retenedor.sesionesEsperando()) >= 1,
            [registro],
            'el registro ni respondió ni quedó esperando la fila de la persona.',
          ),
          'el registro debía quedar esperando la fila de la persona',
        ).toBe(true);

        // Si el registro hubiera tomado antes la clase, esto fallaría con 55P03 (lock_not_available).
        const tomada = await retenedor.consultar(
          'SELECT id FROM clases_particulares WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE NOWAIT',
          [A(), clase.id],
        );
        expect(tomada).toHaveLength(1);

        await retenedor.liberar('ROLLBACK');
        const respuesta = await conLimite(
          registro.resultado,
          'El registro no respondió tras soltar la fila de la persona.',
        );
        expect(respuesta.status, respuesta.texto).toBe(201);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('con el marcado normal del mismo alumno el mismo día', () => {
    /** Una clase grupal de 18:00 a 19:00 (la de los lunes de A) y una particular que coincide con ella, del mismo alumno, con otro entrenador. */
    async function alumnoConLasDos() {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 4 });
      const clase = await pagada({
        alumnoId: alumno.alumnoId,
        fecha: LUNES,
        horaInicio: '18:00',
        entrenadorId: esc.entrenadorA2.id,
      });
      return { alumno, clase };
    }
    const A_LAS_1805 = enLima(LUNES, '18:05:00.000');

    it.each([
      ['el registro primero y el marcado manual después', 'registro', 'MANUAL'],
      ['el marcado manual primero y el registro después', 'marcado', 'MANUAL'],
      ['el registro primero y el marcado por QR después', 'registro', 'QR'],
      ['el marcado por QR primero y el registro después', 'marcado', 'QR'],
    ] as const)(
      '%s: los dos 201, una asistencia de cada tipo y una sola clase descontada',
      async (_nombre, primero, via) => {
        const { alumno, clase } = await alumnoConLasDos();
        const sesiones = sesionesEn(ctx, esc, A_LAS_1805);
        const registro = () => registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id);
        const marcado = () =>
          via === 'QR'
            ? marcarPorQr(ctx, sesiones.secretaria, alumno.contenido)
            : marcarManual(ctx, sesiones.secretaria, alumno.alumnoId);

        const resultados = dos(
          await cruce(
            A(),
            retenerPersona(A(), alumno.alumnoId),
            primero === 'registro' ? [registro, marcado] : [marcado, registro],
          ),
        );

        expect([resultados[0].status, resultados[1].status], textos(resultados)).toEqual([201, 201]);
        expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo).sort()).toEqual([
          'NORMAL',
          'PARTICULAR',
        ]);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(5);
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('REALIZADA');
        await comprobarSesiones(A());
      },
    );
  });

  describe('con la tarea de faltas', () => {
    const AL_FINAL = enLima(LUNES, '19:30:00.000');

    async function carrera(primera: 'registro' | 'tarea') {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const clase = await pagada({ alumnoId: alumno.alumnoId, fecha: LUNES, horaInicio: '15:00' });
      const sesiones = sesionesEn(ctx, esc, AL_FINAL);
      const registro = () =>
        registrarAsistenciaApi(
          ctx,
          sesiones.secretaria,
          clase.id,
          cuerpoAsistenciaParticular({ horaLlegada: '15:10', motivo: MOTIVO_POSTERIOR }),
        );
      const tarea = async (): Promise<RespuestaApi> => {
        await ejecutarFaltas(ctx, AL_FINAL);
        return { status: 200, body: null, texto: '', headers: new Headers(), cacheControl: null };
      };

      const resultados = dos(
        await cruce(
          A(),
          retenerPersona(A(), alumno.alumnoId),
          primera === 'registro' ? [registro, tarea] : [tarea, registro],
        ),
      );
      return {
        alumno,
        clase,
        registro: resultados[primera === 'registro' ? 0 : 1],
        tarea: resultados[primera === 'registro' ? 1 : 0],
      };
    }

    it.each(['registro', 'tarea'] as const)(
      'con %s primero: el registro 201 y la tarea termina; queda la asistencia de la particular y la falta de la clase grupal sin cubrir',
      async (primera) => {
        const { alumno, clase, registro, tarea } = await carrera(primera);

        expect([registro.status, tarea.status], textos([registro, tarea])).toEqual([201, 200]);
        expect(await leerAsistenciaDeClase(A(), clase.id)).toHaveLength(1);
        const faltas = await inasistenciasDe(A(), alumno.alumnoId);
        expect(faltas).toHaveLength(1);
        expect(faltas[0]).toMatchObject({
          fecha: LUNES,
          clase_id: alumno.claseId,
          asistencia_id: null,
          cubierta_en: null,
        });
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('REALIZADA');
        await comprobarSesiones(A());
      },
    );
  });

  describe('nunca queda una clase a medias', () => {
    it('varias clases, registradas a la vez por distintas personas y con reprogramaciones y reintentos mezclados, terminan sin 500 ni interbloqueo y con la invariante intacta', async () => {
      const clases = [];
      for (const hora of ['08:00', '09:00', '10:00', '11:00'])
        clases.push(await pagada({ horaInicio: hora, fecha: '2026-12-01' }));
      const sesiones = sesionesEn(ctx, esc, enLima('2026-12-01', '19:05'));
      const cuerpoRepetido = cuerpoAsistenciaParticular({ claveIdempotencia: randomUUID() });

      const respuestas = await Promise.all([
        ...clases.map((clase) =>
          registrarAsistenciaApi(
            ctx,
            sesiones.secretaria,
            clase.id,
            cuerpoAsistenciaParticular({ horaLlegada: '08:10', motivo: MOTIVO_POSTERIOR }),
          ),
        ),
        ...clases.map((clase) =>
          registrarAsistenciaApi(
            ctx,
            sesiones.admin,
            clase.id,
            cuerpoAsistenciaParticular({ horaLlegada: '08:20', motivo: MOTIVO_POSTERIOR }),
          ),
        ),
        registrarAsistenciaApi(ctx, sesiones.secretaria, clases[0]!.id, cuerpoRepetido),
        registrarAsistenciaApi(ctx, sesiones.secretaria, clases[0]!.id, cuerpoRepetido),
      ]);

      for (const respuesta of respuestas) {
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBeLessThan(500);
        expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
      }
      await comprobarSesiones(A());
    });
  });
});
