// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { retenerConsultivoDeCierres } from '../../utilidades/escenario-cierres';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { abrirRetenedor, conLimite, esperarEspera, observar, type Retenedor } from '../../utilidades/planes-clases';
import {
  ACCION_REGISTRADA,
  alas,
  asistencias,
  codigo,
  enLima,
  type Escenario035,
  faltas,
  filaDeAsistencia,
  leer,
  LUNES,
  manual,
  prepararEscenario,
  regenerar,
  resultado,
  resumenDeFaltas,
  SQL_CIERRE,
  validas,
  vuelta,
} from './utilidades';

// Criterio 11 (crítico) y la carrera del criterio 5: doble lectura, claves distintas a la vez, la hora de después de esperar, y lectura contra regeneración, desactivación,
// registro a mano, reemplazo, cierre y tarea de faltas. Nunca dos asistencias válidas, 500 ni `40P01`.
// Cómo se prueba (como en 038 y 045): la prueba retiene lo que las operaciones necesitan (las filas de `usuarios` de los entrenadores, el consultivo de cierres o una fila sin
// confirmar), comprueba con `pg_locks` que esperan y recién entonces suelta. El plan (§2 y §7) da el orden: `usuarios` (actor y entrenador), consultivo de cierres, `asistencias_entrenador`.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;

describe('la asistencia de entrenadores a la vez (criterios 5 y 11)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.A.id;

  /** Ni respuestas 500 ni interbloqueos, tampoco en el registro técnico (la tarea no lanza: registra). */
  function sinFallas(respuestas: readonly unknown[] = []): void {
    for (const respuesta of respuestas as (RespuestaApi | undefined)[]) {
      if (respuesta?.status === undefined) continue;
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBeLessThan(500);
      expect(respuesta.texto).not.toMatch(INTERBLOQUEO);
    }
    expect(lineas.join('\n')).not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter((r) => typeof r['level'] === 'number' && r['level'] >= 50);
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  }

  const retenerEntrenadores =
    (...ids: string[]) =>
    async (retenedor: Retenedor): Promise<void> => {
      await retenedor.consultar(
        'SELECT id FROM usuarios WHERE academia_id = $1::uuid AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
        [A(), ids],
      );
    };

  async function aLaVez(
    retener: (retenedor: Retenedor) => Promise<void>,
    enviar: (() => Promise<unknown>)[],
    enOrden = false,
  ): Promise<{ resultados: RespuestaApi[]; todasEsperaron: boolean }> {
    const salida = await conRetencion<unknown>({ academiaId: A(), retener, enviar, liberar: 'COMMIT', enOrden });
    return { resultados: salida.resultados as RespuestaApi[], todasEsperaron: salida.todasEsperaron };
  }

  const estados = (respuestas: readonly RespuestaApi[]) => respuestas.map((r) => r.status).sort((a, b) => a - b);
  const soloC1 = async () => {
    esc = await prepararEscenario(ctx, { horas: ['17:00'] });
  };
  const aManoDeE2 = (cookie: string) =>
    manual(ctx, cookie, { entrenadorId: esc.e2.id, claseId: esc.c1.id, reemplazo: true, motivo: 'Cubre a Mario' });

  describe('la misma clave', () => {
    it('repetida responde 200 con la misma asistencia, sin otra fila', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      const primera = resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }));

      const repetida = resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }), 200);

      expect(repetida.asistencia).toEqual(primera.asistencia);
      expect(repetida.repetida).toBe(true);
      expect(await asistencias(A())).toHaveLength(1);
    });

    it('usada por otro entrenador: 409 CLAVE_YA_USADA, sin escribir', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      resultado(await leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave }));

      const respuesta = await leer(ctx, cookie, esc.qr.e2, { claveIdempotencia: clave });

      expect([respuesta.status, codigo(respuesta)]).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await asistencias(A())).toHaveLength(1);
    });

    it('dos a la vez (doble lectura): un 201 y un 200 con la misma asistencia', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      const enviar = () => leer(ctx, cookie, esc.qr.e1, { claveIdempotencia: clave });

      const { resultados, todasEsperaron } = await aLaVez(retenerEntrenadores(esc.e1.id), [enviar, enviar]);

      expect(todasEsperaron).toBe(true);
      expect(estados(resultados)).toEqual([200, 201]);
      expect(resultados[0]?.body?.['asistencia']).toEqual(resultados[1]?.body?.['asistencia']);
      expect(await asistencias(A())).toHaveLength(1);
      sinFallas(resultados);
    });

    it('dos registros a mano a la vez con la misma clave: un 201, un 200, una fila y una auditoría', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const clave = randomUUID();
      const enviar = () =>
        manual(ctx, cookie, { entrenadorId: esc.e1.id, claseId: esc.c1.id, claveIdempotencia: clave });

      const { resultados } = await aLaVez(retenerEntrenadores(esc.e1.id), [enviar, enviar]);

      expect(estados(resultados)).toEqual([200, 201]);
      expect(await asistencias(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_REGISTRADA)).toHaveLength(1);
      sinFallas(resultados);
    });
  });

  it('dos lecturas a la vez con claves distintas: un 201 y un ASISTENCIA_YA_REGISTRADA', async () => {
    const cookies = alas(ctx, esc, '17:05');

    const { resultados, todasEsperaron } = await aLaVez(retenerEntrenadores(esc.e1.id), [
      () => leer(ctx, cookies.secretaria, esc.qr.e1),
      () => leer(ctx, cookies.admin, esc.qr.e1),
    ]);

    expect(todasEsperaron).toBe(true);
    expect(estados(resultados)).toEqual([201, 409]);
    expect(codigo(resultados.find((r) => r.status === 409) as RespuestaApi)).toBe('ASISTENCIA_YA_REGISTRADA');
    expect(await asistencias(A())).toHaveLength(1);
    sinFallas(resultados);
  });

  describe('una lectura que espera un bloqueo decide con la hora de después', () => {
    async function conLaHoraCambiada(
      retener: (retenedor: Retenedor) => Promise<void>,
      enviar: () => Promise<RespuestaApi>,
      despues: Date,
    ): Promise<RespuestaApi> {
      const retenedor = await abrirRetenedor(A());
      try {
        await retener(retenedor);
        const peticion = observar(enviar());
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [peticion],
          'la lectura no quedó esperando',
        );
        expect(espero, 'la lectura debía esperar lo que retiene la prueba').toBe(true);
        ctx.reloj.fijar(despues);
        await retenedor.liberar('COMMIT');
        return await conLimite(peticion.resultado, 'la lectura no respondió');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    }

    it.each(['el consultivo de cierres', 'la fila del entrenador'])(
      'esperando %s: enviada a las 17:10:59 y servida a las 17:11, es tarde y guarda las 17:11',
      async (que) => {
        const cookie = alas(ctx, esc, '17:10:59').secretaria;
        const retener =
          que === 'la fila del entrenador'
            ? retenerEntrenadores(esc.e1.id)
            : retenerConsultivoDeCierres(A(), 'EXCLUSIVO');

        const respuesta = await conLaHoraCambiada(retener, () => leer(ctx, cookie, esc.qr.e1), enLima(LUNES, '17:11'));

        expect(resultado(respuesta).asistencia).toMatchObject({ estadoLlegada: 'TARDE', horaLlegada: '17:11' });
        expect((await asistencias(A()))[0]?.llegada_en.toISOString()).toBe(enLima(LUNES, '17:11').toISOString());
      },
    );

    it('enviada a las 16:29:59 y servida a las 16:30, se marca', async () => {
      const cookie = alas(ctx, esc, '16:29:59').secretaria;

      const respuesta = await conLaHoraCambiada(
        retenerEntrenadores(esc.e1.id),
        () => leer(ctx, cookie, esc.qr.e1),
        enLima(LUNES, '16:30'),
      );

      expect(resultado(respuesta).clase.horaInicio).toBe('17:00');
    });
  });

  it('lectura que espera a la regeneración: 404 y ninguna asistencia (criterio 5)', async () => {
    const cookies = alas(ctx, esc, '17:05');

    const { resultados, todasEsperaron } = await aLaVez(
      retenerEntrenadores(esc.e1.id),
      [() => regenerar(ctx, cookies.admin, esc.e1.id), () => leer(ctx, cookies.secretaria, esc.qr.e1)],
      true,
    );

    expect(todasEsperaron).toBe(true);
    expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
    expect([resultados[1]?.status, codigo(resultados[1] as RespuestaApi)]).toEqual([404, 'QR_NO_RECONOCIDO']);
    expect(await asistencias(A())).toEqual([]);
    sinFallas(resultados);
  });

  it.each(['primero la desactivación', 'primero la lectura'])(
    'lectura y desactivación a la vez (%s): o marca, o ENTRENADOR_INACTIVO',
    async (orden) => {
      const cookies = alas(ctx, esc, '17:05');
      const lectura = () => leer(ctx, cookies.secretaria, esc.qr.e1);
      const baja = () => ctx.http.post(`/api/usuarios/${esc.e1.id}/desactivar`, {}, { cookie: cookies.admin });
      const lecturaPrimero = orden === 'primero la lectura';

      const { resultados } = await aLaVez(
        retenerEntrenadores(esc.e1.id),
        lecturaPrimero ? [lectura, baja] : [baja, lectura],
        true,
      );

      const [leida, desactivada] = (lecturaPrimero ? resultados : [...resultados].reverse()) as [
        RespuestaApi,
        RespuestaApi,
      ];
      expect(desactivada.status, desactivada.texto).toBe(200);
      if (leida.status !== 201) expect([leida.status, codigo(leida)]).toEqual([409, 'ENTRENADOR_INACTIVO']);
      expect(await asistencias(A())).toHaveLength(leida.status === 201 ? 1 : 0);
      sinFallas(resultados);
    },
  );

  it('lectura y registro a mano de la misma sesión a la vez: un 201 y un 409, una sola asistencia', async () => {
    const cookies = alas(ctx, esc, '17:05');

    const { resultados, todasEsperaron } = await aLaVez(retenerEntrenadores(esc.e1.id), [
      () => leer(ctx, cookies.secretaria, esc.qr.e1),
      () => manual(ctx, cookies.admin, { entrenadorId: esc.e1.id, claseId: esc.c1.id }),
    ]);

    expect(todasEsperaron).toBe(true);
    expect(estados(resultados)).toEqual([201, 409]);
    expect(['ASISTENCIA_YA_REGISTRADA', 'CLASE_YA_REGISTRADA']).toContain(
      codigo(resultados.find((r) => r.status === 409) as RespuestaApi),
    );
    expect(await asistencias(A())).toHaveLength(1);
    sinFallas(resultados);
  });

  it('lectura del titular y reemplazo de la misma clase a la vez: gana uno y el otro recibe su 409', async () => {
    await soloC1();
    const cookies = alas(ctx, esc, '17:05');

    const { resultados } = await aLaVez(retenerConsultivoDeCierres(A(), 'EXCLUSIVO'), [
      () => leer(ctx, cookies.secretaria, esc.qr.e1),
      () => aManoDeE2(cookies.admin),
    ]);

    const [leida, reemplazo] = resultados as [RespuestaApi, RespuestaApi];
    expect(estados(resultados)).toEqual([201, 409]);
    if (leida.status === 201) expect(codigo(reemplazo)).toBe('CLASE_YA_REGISTRADA');
    else expect(codigo(leida)).toBe('CLASE_REEMPLAZADA');
    expect(await validas(A())).toHaveLength(1);
    sinFallas(resultados);
  });

  describe('lo que se confirma mientras se esperaba', () => {
    const sinConfirmar = (sobre: Record<string, unknown>) => async (retenedor: Retenedor) => {
      const todas = Object.entries({ academia_id: A(), ...filaDeAsistencia(esc, esc.c1, sobre) });
      await retenedor.consultar(
        `INSERT INTO asistencias_entrenador (${todas.map(([n]) => n).join(', ')}) VALUES (${todas.map((_, i) => `$${i + 1}`).join(', ')})`,
        todas.map(([, v]) => v),
      );
    };

    it('un reemplazo sin confirmar: la lectura espera, vuelve a decidir y responde CLASE_REEMPLAZADA', async () => {
      await soloC1();
      const cookie = alas(ctx, esc, '17:05').secretaria;

      const { resultados, todasEsperaron } = await aLaVez(
        sinConfirmar({
          entrenador_id: esc.e2.id,
          tipo: 'REEMPLAZO',
          estado_llegada: null,
          metodo: 'MANUAL',
          motivo: 'Cubre a Mario',
        }),
        [() => leer(ctx, cookie, esc.qr.e1)],
      );

      expect(todasEsperaron).toBe(true);
      expect([resultados[0]?.status, codigo(resultados[0] as RespuestaApi)]).toEqual([409, 'CLASE_REEMPLAZADA']);
      expect(await validas(A())).toHaveLength(1);
      sinFallas(resultados);
    });

    it('la asistencia del titular sin confirmar: el reemplazo espera y responde CLASE_YA_REGISTRADA', async () => {
      await soloC1();
      const cookie = alas(ctx, esc, '17:05').secretaria;

      const { resultados, todasEsperaron } = await aLaVez(sinConfirmar({}), [() => aManoDeE2(cookie)]);

      expect(todasEsperaron).toBe(true);
      expect([resultados[0]?.status, codigo(resultados[0] as RespuestaApi)]).toEqual([409, 'CLASE_YA_REGISTRADA']);
      expect(await validas(A())).toHaveLength(1);
      sinFallas(resultados);
    });

    it('un cierre que se está registrando: la lectura espera y responde CLASE_CERRADA', async () => {
      await soloC1();
      const cookie = alas(ctx, esc, '17:05').secretaria;

      const { resultados, todasEsperaron } = await aLaVez(
        async (retenedor) => {
          await retenerConsultivoDeCierres(A(), 'EXCLUSIVO')(retenedor);
          await retenedor.consultar(SQL_CIERRE, [
            randomUUID(),
            A(),
            LUNES,
            false,
            '17:00',
            '18:00',
            esc.admin.id,
            enLima(LUNES, '17:00'),
          ]);
        },
        [() => leer(ctx, cookie, esc.qr.e1)],
      );

      expect(todasEsperaron).toBe(true);
      expect([resultados[0]?.status, codigo(resultados[0] as RespuestaApi)]).toEqual([409, 'CLASE_CERRADA']);
      expect(await asistencias(A())).toEqual([]);
      sinFallas(resultados);
    });
  });

  describe('con la tarea de faltas', () => {
    it('registrar a mano mientras la tarea cierra la clase: una asistencia, como mucho una falta y ningún error', async () => {
      await soloC1();
      const instante = enLima(LUNES, '18:00');
      const cookie = alas(ctx, esc, '18:00').secretaria;

      const { resultados } = await aLaVez(retenerConsultivoDeCierres(A(), 'EXCLUSIVO'), [
        () => vuelta(ctx, instante),
        () => manual(ctx, cookie, { entrenadorId: esc.e1.id, claseId: esc.c1.id, horaLlegada: '17:05' }),
      ]);

      expect(resultados[1]?.status, resultados[1]?.texto).toBe(201);
      await vuelta(ctx, instante);
      expect(await validas(A())).toHaveLength(1);
      expect((await faltas(A())).length).toBeLessThanOrEqual(1);
      sinFallas(resultados);
    });

    it('un reemplazo en c2 mientras la tarea guarda la seguida de c2: queda una sola asistencia en c2', async () => {
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      const instante = enLima(LUNES, '19:00');
      const cookie = alas(ctx, esc, '19:00').secretaria;

      const { resultados } = await aLaVez(retenerConsultivoDeCierres(A(), 'EXCLUSIVO'), [
        () => vuelta(ctx, instante),
        () =>
          manual(ctx, cookie, {
            entrenadorId: esc.e2.id,
            claseId: esc.c2.id,
            reemplazo: true,
            horaLlegada: '18:05',
          }),
      ]);

      const reemplazo = resultados[1] as RespuestaApi;
      await vuelta(ctx, instante);
      const deC2 = (await validas(A())).filter((f) => f.clase_id === esc.c2.id);
      expect(deC2).toHaveLength(1);
      if (reemplazo.status === 201) {
        expect(deC2[0]?.entrenador_id).toBe(esc.e2.id);
        expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`]);
      } else {
        expect([reemplazo.status, codigo(reemplazo)]).toEqual([409, 'CLASE_YA_REGISTRADA']);
        expect(deC2[0]?.entrenador_id).toBe(esc.e1.id);
      }
      sinFallas(resultados);
    });
  });
});
