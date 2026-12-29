// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterios 15 y 18 y «Pruebas protegidas existentes que cambian»: 020, criterio 13; D-43 punto 15, aprobada por Bryan el 26/12/2026): la autorización y el marcado o el registro posterior de otra hora entran los dos (dos descuentos). Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  marcar,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { retenerConsultivoDeCierres } from '../../utilidades/escenario-cierres';
import { detallesDe, resumen, sinErroresDelServidor } from '../../utilidades/escenario-clases-particulares';
import {
  ejecutarFaltas,
  filaInasistenciaValida,
  inasistenciasDe,
  insertarInasistencia,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import { conRetencion, type RespuestaApi, retenerClases } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';
import {
  AHORA_020,
  autorizadasDe,
  autorizar,
  crearAlumno020,
  detenerLaEscrituraDeAutorizadas,
  type Escenario020,
  INTERBLOQUEO,
  LUNES_14,
  prepararEscenarioDe020,
  retenerFaltasDe,
  retenerMatricula,
  usadasDe,
} from './ayudantes';

// Criterio 11 (crítico, DT-16 de 009, R1-2 de 019): una sola transacción de la academia con este orden de bloqueos (actor, consultivo de cierres compartido, alumno `FOR SHARE`, clave, matrícula `FOR UPDATE`, clave otra vez, clases para cupo, faltas del día) y «ahora» leído después de todos los bloqueos; si el día de Lima del «ahora» definitivo no es el provisional, la matrícula bloqueada
// no es la del día (paso d); si la espera cruza el fin de la clase, `YA_TERMINO` y ninguna fila.
// Criterio 13 (crítico, D-08; 045a, criterios 15 y 18): pruebas deterministas, sin `40P01` ni 500: la autorización y el marcado en su clase, a otra hora (su clase empieza justo al terminar C: la espera cruza el inicio), entran las dos y descuentan dos; con el marcado primero, la autorización que lee un «ahora» posterior, fuera de su sesión, también entra; la autorización y el registro posterior de su clase del día entran las dos; la autorización y la tarea de faltas sobre su clase terminada hoy (si gana la tarea, la falta queda cubierta; si
// gana la autorización, la tarea no crea la falta); la autorización en C y en otra clase D dejan una sola autorizada.
// Cómo se prueba (como en la 009 y la 018): la prueba retiene con `SELECT … FOR UPDATE` la matrícula (o el recurso que se pide), envía las operaciones en orden de llegada, comprueba con `pg_blocking_pids` que esperan y recién entonces suelta; gana la primera en llegar.
// Lecturas estrictas elegidas: (1) «ahora» se lee después de todos los bloqueos: una autorización que espera con el reloj en 19:30 y se suelta con el reloj en 20:00:00.000 responde `YA_TERMINO` (y con 18:59:59.999 → 19:00:00.000 se autoriza); (2) cuando el día de Lima cambia mientras espera (lunes 30/11 a las 19:30 → martes 1/12 a las 00:10 de Lima), responde `MENSUALIDAD_NO_VIGENTE`
// y no escribe; (3) la carrera «autorización y marcado» necesita que la autorización lea «ahora» antes de las 18:00 y el marcado después: se logra con un disparador temporal que detiene el `INSERT` de la autorizada después de decidir (la prueba mueve el reloj a las 18:00:05 y lo suelta): la autorización registra con las 17:59:59.999 y el marcado, que esperaba la matrícula, lee las 18:00:05 y registra
// la clase de las 18:00 (045a: otra hora); con el marcado primero (a las 18:00:05), la autorización, que lee su «ahora» después (19:30, ya fuera de su sesión), registra en C (un disparador temporal detiene el `INSERT` del marcado mientras la prueba mueve el reloj); (4) C es la clase de los lunes de 17:00 a 18:00 y su clase es la de las 18:00; (5) con la tarea de faltas se usa `ejecutarFaltas` a las 19:30 y su clase de las 18:00 ya terminó.

/**
 * Como `detenerLaEscrituraDeAutorizadas`, pero para el `INSERT` `NORMAL` del marcado: deja al marcado detenido después de leer «ahora», con sus bloqueos tomados.
 */
async function detenerLaEscrituraDelMarcado(academiaId: string) {
  const sufijo = academiaId.replaceAll('-', '').slice(0, 12);
  const funcion = `zz_detiene_045_${sufijo}`;
  await ejecutarComo(
    'propietario',
    `CREATE FUNCTION public.${funcion}() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
     AS $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('detiene-045:' || NEW.academia_id::text)); RETURN NEW; END $$`,
  );
  await ejecutarComo('propietario', `REVOKE ALL ON FUNCTION public.${funcion}() FROM PUBLIC`);
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER ${funcion} BEFORE INSERT ON public.asistencias FOR EACH ROW
       WHEN (NEW.academia_id = '${academiaId}'::uuid AND NEW.tipo = 'NORMAL'::tipo_asistencia) EXECUTE FUNCTION public.${funcion}()`,
  );
  const retenedor = await abrirRetenedor(academiaId);
  await retenedor.consultar('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1::text))', [
    `detiene-045:${academiaId}`,
  ]);
  return {
    retenedor,
    quitar: async () => {
      await ejecutarComo('propietario', `DROP TRIGGER IF EXISTS ${funcion} ON public.asistencias`);
      await ejecutarComo('propietario', `DROP FUNCTION IF EXISTS public.${funcion}()`);
    },
  };
}

describe('el orden de bloqueos, «ahora» y el mismo alumno a la vez (criterios 11 y 13)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    alumno = await crearAlumno020(ctx, esc);
    cookies = en(ctx, esc, AHORA_020);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const sinInterbloqueo = (respuestas: readonly { status: number; texto: string }[]) => {
    sinErroresDelServidor(respuestas);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter(
      (registro) => typeof registro['level'] === 'number' && registro['level'] >= 50,
    );
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };

  describe('«ahora» se lee después de todos los bloqueos (criterio 11)', () => {
    /**
     * Retiene lo que pide `retener`, envía la autorización con el reloj en `llegada`, comprueba que espera, mueve el reloj a `suelta` y suelta.
     */
    async function esperandoCon(
      retener: Parameters<typeof conRetencion>[0]['retener'],
      alumnoDeLaPrueba: AlumnoDeAsistencia,
      llegada: Date,
      suelta: Date,
      claseId = C(),
    ): Promise<RespuestaApi> {
      const sesion = en(ctx, esc, llegada).secretaria;
      const retenedor = await abrirRetenedor(A());
      try {
        await retener(retenedor);
        const peticion = observar(autorizar(ctx, sesion, alumnoDeLaPrueba, claseId));
        expect(
          await esperarEspera(
            async () => (await retenedor.sesionesEsperando()) >= 1,
            [peticion],
            'la autorización ni respondió ni quedó esperando lo que retiene la prueba.',
          ),
          'la autorización debía quedar esperando',
        ).toBe(true);
        ctx.reloj.fijar(suelta);
        await retenedor.liberar('COMMIT');
        return await conLimite(peticion.resultado, 'Límite de seguridad: la autorización no respondió tras soltar.');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    }
    const conLaMatriculaRetenida = (a: AlumnoDeAsistencia) => retenerMatricula(A(), a.matriculaId);
    const conLaClaseRetenida = () => async (retenedor: Parameters<ReturnType<typeof retenerClases>>[0]) =>
      retenerClases([C()], A())(retenedor);

    it.each([
      ['la matrícula', 'matricula'],
      ['la clase', 'clase'],
    ] as const)(
      'con %s retenida: si la espera cruza el fin de la clase (de 19:30 a 20:00:00.000) responde 409 CLASE_NO_EN_CURSO con YA_TERMINO, no hay fila ni descuento',
      async (_nombre, que) => {
        const retener = que === 'matricula' ? conLaMatriculaRetenida(alumno) : conLaClaseRetenida();

        const respuesta = await esperandoCon(retener, alumno, AHORA_020, enLima(LUNES_14, '20:00:00.000'));

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
        expect(detallesDe(respuesta)).toEqual({ motivo: 'YA_TERMINO' });
        expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(0);
      },
    );

    it.each([
      ['la matrícula', 'matricula'],
      ['la clase', 'clase'],
    ] as const)(
      'con %s retenida: si llega a las 18:59:59.999 (no empieza) y se suelta a las 19:00:00.000, se autoriza con las 19:00 (el «ahora» es el de después de los bloqueos)',
      async (_nombre, que) => {
        const delMiercoles = await crearAlumno020(ctx, esc, { claseIds: [esc.e.miercoles.id] });
        const retener = que === 'matricula' ? conLaMatriculaRetenida(delMiercoles) : conLaClaseRetenida();

        const respuesta = await esperandoCon(
          retener,
          delMiercoles,
          enLima(LUNES_14, '18:59:59.999'),
          enLima(LUNES_14, '19:00:00.000'),
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        expect((respuesta.body?.['asistencia'] as { horaLlegada: string }).horaLlegada).toBe('19:00');
        expect(await usadasDe(A(), delMiercoles.matriculaId)).toBe(1);
      },
    );

    it('si el día de Lima cambia mientras espera (lunes 30/11 a las 19:30 → martes 1/12 a las 00:10), la matrícula bloqueada ya no es la del día: 409 MENSUALIDAD_NO_VIGENTE y no escribe', async () => {
      const deNoviembre = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.miercoles.id] });

      const respuesta = await esperandoCon(
        retenerMatricula(A(), deNoviembre.matriculaId),
        deNoviembre,
        enLima('2026-11-30', '19:30'),
        enLima('2026-12-01', '00:10'),
      );

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
      expect(await autorizadasDe(A(), deNoviembre.alumnoId)).toEqual([]);
      expect(await usadasDe(A(), deNoviembre.matriculaId)).toBe(0);
    });

    it.each([
      ['el alumno (FOR UPDATE)', 'alumno'],
      ['las faltas del alumno de hoy (FOR UPDATE)', 'faltas'],
      ['el bloqueo consultivo de cierres en modo exclusivo', 'cierres'],
    ] as const)('espera %s y, al soltarlo, autoriza sin interbloqueo', async (_nombre, que) => {
      const falta = filaInasistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
        { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
      );
      await insertarInasistencia('propietario', A(), falta);
      const retener =
        que === 'alumno'
          ? async (retenedor: Awaited<ReturnType<typeof abrirRetenedor>>) => {
              await retenedor.consultar(
                'SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
                [A(), alumno.alumnoId],
              );
            }
          : que === 'faltas'
            ? retenerFaltasDe(A(), alumno.alumnoId)
            : retenerConsultivoDeCierres(A(), 'EXCLUSIVO');

      const respuesta = await esperandoCon(retener, alumno, AHORA_020, AHORA_020);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const [fila] = (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14);
      expect(fila?.asistencia_id, 'cubrió la falta').not.toBeNull();
      sinInterbloqueo([respuesta]);
    });
  });

  describe('el mismo alumno a la vez (criterio 13)', () => {
    /** Envía las operaciones en orden de llegada con la matrícula del alumno retenida y comprueba que esperan. */
    async function carrera<T>(a: AlumnoDeAsistencia, enviar: readonly (() => Promise<T>)[]): Promise<T[]> {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerMatricula(A(), a.matriculaId),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las operaciones debían quedar esperando la matrícula del alumno').toBe(true);
      return resultados;
    }

    describe('la autorización y el marcado en su clase', () => {
      // La clase de los lunes de 17:00 a 18:00 termina justo cuando empieza la del alumno (18:00 a 19:00).
      const lunes17 = () => esc.e.lunes17;

      it('045a: la autorización llega primero y lee 17:59:59.999; el marcado espera detrás, la espera cruza el inicio (18:00:05) y registra su clase: entran las dos y descuentan dos', async () => {
        const antes = en(ctx, esc, enLima(LUNES_14, '17:59:59.999'));
        const detenida = await detenerLaEscrituraDeAutorizadas(A());
        const retenedor = await abrirRetenedor(A());
        try {
          await retenerMatricula(A(), alumno.matriculaId)(retenedor);
          const autorizacion = observar(autorizar(ctx, antes.secretaria, alumno, lunes17().id));
          expect(
            await esperarEspera(
              async () => (await retenedor.sesionesEsperando()) >= 1,
              [autorizacion],
              'la autorización ni respondió ni quedó esperando.',
            ),
            'la autorización debía quedar esperando la matrícula',
          ).toBe(true);
          const marcado = observar(marcar(ctx, 'QR', antes.secretaria, alumno));
          expect(
            await esperarEspera(
              async () => (await retenedor.sesionesEsperando()) >= 2,
              [autorizacion, marcado],
              'el marcado ni respondió ni quedó esperando.',
            ),
            'el marcado debía quedar esperando la matrícula',
          ).toBe(true);
          // La autorización pasa, lee 17:59:59.999 y queda detenida al escribir; el marcado espera detrás de ella.
          await retenedor.liberar('COMMIT');
          expect(
            await esperarEspera(
              async () => (await detenida.retenedor.sesionesEsperando()) >= 2,
              [autorizacion, marcado],
              'la autorización no llegó a escribir con el marcado esperando detrás.',
            ),
            'la autorización debía llegar a escribir y el marcado esperar detrás',
          ).toBe(true);
          ctx.reloj.fijar(enLima(LUNES_14, '18:00:05'));
          await detenida.retenedor.liberar('COMMIT');
          const [respuestaA, respuestaM] = await conLimite(
            Promise.all([autorizacion.resultado, marcado.resultado]),
            'Límite de seguridad: las operaciones no respondieron tras soltar.',
          );

          expect(respuestaA.status, respuestaA.texto.slice(0, 300)).toBe(201);
          expect((respuestaA.body?.['asistencia'] as { horaLlegada: string }).horaLlegada).toBe('17:59');
          expect(respuestaM.status, respuestaM.texto.slice(0, 300)).toBe(201);
          expect((respuestaM.body?.['asistencia'] as { horaLlegada: string }).horaLlegada).toBe('18:00');
          expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
          expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
          expect(await usadasDe(A(), alumno.matriculaId)).toBe(2);
          sinInterbloqueo([respuestaA, respuestaM]);
        } finally {
          await retenedor.liberar('ROLLBACK');
          await detenida.retenedor.liberar('ROLLBACK');
          await detenida.quitar();
        }
      });

      it('045a: el marcado llega primero (a las 18:00:05, en su clase) y la autorización, que espera detrás y lee las 19:30, entra en C: las dos entran y descuentan dos', async () => {
        const dentro = en(ctx, esc, enLima(LUNES_14, '18:00:05'));
        const detenida = await detenerLaEscrituraDelMarcado(A());
        try {
          const marcado = observar(marcar(ctx, 'QR', dentro.secretaria, alumno));
          expect(
            await esperarEspera(
              async () => (await detenida.retenedor.sesionesEsperando()) >= 1,
              [marcado],
              'el marcado ni respondió ni quedó esperando al escribir.',
            ),
            'el marcado debía quedar detenido al escribir, con la matrícula bloqueada',
          ).toBe(true);
          const autorizacion = observar(autorizar(ctx, dentro.secretaria, alumno, C()));
          expect(
            await esperarEspera(
              async () => (await detenida.retenedor.sesionesEsperando()) >= 2,
              [marcado, autorizacion],
              'la autorización ni respondió ni quedó esperando detrás del marcado.',
            ),
            'la autorización debía esperar la matrícula del alumno',
          ).toBe(true);
          ctx.reloj.fijar(AHORA_020);
          await detenida.retenedor.liberar('COMMIT');
          const [respuestaM, respuestaA] = await conLimite(
            Promise.all([marcado.resultado, autorizacion.resultado]),
            'Límite de seguridad: las operaciones no respondieron tras soltar.',
          );

          expect(respuestaM.status, respuestaM.texto.slice(0, 300)).toBe(201);
          expect(respuestaA.status, respuestaA.texto.slice(0, 300)).toBe(201);
          expect((respuestaA.body?.['asistencia'] as { horaLlegada: string }).horaLlegada).toBe('19:30');
          expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
          expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
          sinInterbloqueo([respuestaM, respuestaA]);
        } finally {
          await detenida.retenedor.liberar('ROLLBACK');
          await detenida.quitar();
        }
      });
    });

    describe.each([
      ['la autorización llega primero', true],
      ['el registro posterior llega primero', false],
    ] as const)('la autorización y el registro posterior de su clase del día: %s', (_nombre, autorizacionPrimero) => {
      it('045a: las dos entran (201 y 201), a horas distintas: dos asistencias y dos descuentos', async () => {
        const autorizacion = () => autorizar(ctx, cookies.secretaria, alumno, C());
        const posterior = () => registrarPosterior(ctx, cookies.secretaria, alumno.alumnoId, LUNES_14, '18:20');

        const [primera, segunda] = (await carrera(
          alumno,
          autorizacionPrimero ? [autorizacion, posterior] : [posterior, autorizacion],
        )) as [RespuestaApi, RespuestaApi];
        expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
        expect(segunda.status, segunda.texto.slice(0, 300)).toBe(201);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(2);
        expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
        sinInterbloqueo([primera, segunda]);
      });
    });

    describe.each([
      ['la tarea de faltas llega primero', false],
      ['la autorización llega primero', true],
    ] as const)(
      'la autorización y la tarea de faltas sobre su clase terminada hoy: %s',
      (_nombre, autorizacionPrimero) => {
        it(
          autorizacionPrimero
            ? 'gana la autorización: la tarea no crea la falta; una sola asistencia y ninguna falta'
            : 'gana la tarea: registra la falta y la autorización la cubre; una sola asistencia y la falta cubierta por ella',
          async () => {
            const autorizacion = () => autorizar(ctx, cookies.secretaria, alumno, C());
            const tarea = async () => {
              await ejecutarFaltas(ctx, AHORA_020);
              return { status: 200, texto: '', body: null } as unknown as RespuestaApi;
            };

            const [primera, segunda] = (await carrera<RespuestaApi>(
              alumno,
              autorizacionPrimero ? [autorizacion, tarea] : [tarea, autorizacion],
            )) as [RespuestaApi, RespuestaApi];

            const deLaAutorizacion = autorizacionPrimero ? primera : segunda;
            expect(deLaAutorizacion.status, deLaAutorizacion.texto.slice(0, 300)).toBe(201);
            const [asistencia] = await autorizadasDe(A(), alumno.alumnoId);
            const faltas = (await inasistenciasDe(A(), alumno.alumnoId)).filter((falta) => falta.fecha === LUNES_14);
            if (autorizacionPrimero) {
              expect(faltas, 'la tarea no crea la falta de quien ya tiene la asistencia').toEqual([]);
            } else {
              expect(faltas).toHaveLength(1);
              expect(faltas[0]?.asistencia_id).toBe(asistencia?.id);
              expect(faltas[0]?.cubierta_en).not.toBeNull();
            }
            expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
            sinInterbloqueo([deLaAutorizacion]);
          },
        );
      },
    );

    describe.each([
      ['la de C llega primero', true],
      ['la de D llega primero', false],
    ] as const)('la autorización en C y en otra clase D (la misma hora): %s', (_nombre, primeroC) => {
      it('una sola autorizada: la primera en llegar 201 y la otra 409 ASISTENCIA_YA_REGISTRADA; un solo descuento', async () => {
        const enC = () => autorizar(ctx, cookies.secretaria, alumno, C());
        const enD = () => autorizar(ctx, cookies.secretaria, alumno, esc.lunes19b.id);

        const [primera, segunda] = (await carrera(alumno, primeroC ? [enC, enD] : [enD, enC])) as [
          RespuestaApi,
          RespuestaApi,
        ];

        expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
        expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
        const filas = await autorizadasDe(A(), alumno.alumnoId);
        expect(filas.map((fila) => fila.clase_id)).toEqual([primeroC ? C() : esc.lunes19b.id]);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
        sinInterbloqueo([primera, segunda]);
      });
    });
  });
});
