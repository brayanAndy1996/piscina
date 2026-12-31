// spec: 049-limite-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import {
  CODIGO_CERRADAS,
  exigirRutas049,
  exigirTabla049,
  leerFilaDelLimite,
  MENSAJE_PUBLICO,
  MES_M,
  ponerLimite,
  rutaLimite,
  sembrarPersona,
  tomadosDeReferencia,
} from '../../utilidades/escenario-limite-alumnos';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  rutaCancelar,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  conRetencion,
  crearPlanDeDosVeces,
  cuerpoInscripcion,
  leerSolicitudes,
  type Objeto,
  retenerClases,
} from '../../utilidades/inscripciones';
import {
  type AppLimites,
  type Cabeceras,
  crearAppLimites,
  desdeIp,
  type RespuestaLimites,
} from '../../utilidades/limites-proxy';
import {
  type ClaseDePrueba,
  conLimite,
  crearClaseDePrueba,
  observar,
  abrirRetenedor,
  esperarEspera,
} from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';

// Criterios 13 y 16 (críticos, D-44.10, RN-11): el último lugar, a la vez, y el cambio del límite durante un envío. Cada envío sale de una conexión distinta
// (`X-Forwarded-For` detrás de un proxy de confianza) para que el bloqueo de la conexión no oculte la carrera. Las pruebas deterministas retienen las filas de cupo
// y de las clases con su propia transacción, comprueban con `pg_blocking_pids` que las peticiones quedaron esperando y solo entonces liberan.

describe('el límite de alumnos a la vez (criterios 13 y 16)', () => {
  let ctx: AppLimites;
  let e: EscenarioPagos;
  let planB2: { id: string; clases_por_mes: number; precio: string };
  let lunes17: ClaseDePrueba;
  let miercoles17: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppLimites({ proxies: 'loopback', sinLimites: true, ahora: AHORA_007 });
  });
  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    exigirRutas049(ctx.app);
    await exigirTabla049();
    planB2 = await crearPlanDeDosVeces(e);
    lunes17 = e.lunes17;
    miercoles17 = await crearClaseDePrueba(
      e.A.id,
      e.entrenadorA.id,
      { nivel: 'BASICO', dia_semana: 3, hora_inicio: '17:00' },
      { cupo: 20 },
    );
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const A = () => e.A.id;
  const todasLasClases = () => [e.lunes.id, e.miercoles.id, e.viernes.id, lunes17.id, miercoles17.id];
  const ip = (n: number): Cabeceras => desdeIp(`203.0.113.${n}`);

  const enviarDe = (cuerpo: Objeto, cabeceras: Cabeceras, nombreCorto = 'academia-a') =>
    ctx.post(`/api/a/${nombreCorto}/inscripcion`, cuerpo, cabeceras);
  const primerPlan = () => cuerpoInscripcion(e);
  const segundoPlan = () => cuerpoInscripcion(e, { plan: planB2, clases: [lunes17, miercoles17] });
  const poner = (limite: number) =>
    ctx.pedir('PUT', rutaLimite(A()), {
      cuerpo: { limite },
      headers: { cookie: cookieDeSesion(e.superadmin, AHORA_007) },
    });

  const codigo = (r: RespuestaLimites) => r.body?.['codigo'];
  const resumen = (respuestas: readonly RespuestaLimites[]) =>
    respuestas.map((r) => (r.status === 409 ? `409 ${String(codigo(r))}` : String(r.status))).sort();
  const sinErrores = (respuestas: readonly RespuestaLimites[]) => {
    for (const r of respuestas) {
      expect(r.status, r.texto).toBeLessThan(500);
      expect(r.texto).not.toMatch(/40P01|deadlock|interbloqueo|ERROR_INTERNO/i);
    }
  };

  describe('criterio 13: un solo lugar libre', () => {
    it.each([
      ['los dos en línea', false],
      ['uno en línea y otro en recepción', true],
    ])(
      'dos envíos a la vez de personas distintas, con otro plan, otra hora y otra conexión (%s): exactamente uno entra y el otro recibe el 409',
      async (_nombre, conRecepcion) => {
        await ponerLimite(A(), 1);
        const uno = await primerPlan();
        const dos = await segundoPlan();
        const cabecerasDos: Cabeceras = conRecepcion ? { ...ip(2), cookie: cookiesDePagos(e).secretaria } : ip(2);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases(todasLasClases(), A()),
          enviar: [() => enviarDe(uno, ip(1)), () => enviarDe(dos, cabecerasDos)],
          liberar: 'ROLLBACK',
        });

        expect(todasEsperaron, 'los dos envíos debían quedar esperando').toBe(true);
        expect(resultados.map((r) => r.status).sort(), JSON.stringify(resultados.map((r) => r.body))).toEqual([
          201, 409,
        ]);
        expect(codigo(resultados.find((r) => r.status === 409) as RespuestaLimites)).toBe(CODIGO_CERRADAS);
        sinErrores(resultados);
        expect(await leerSolicitudes(A())).toHaveLength(1);
        expect(await tomadosDeReferencia(A(), AHORA_007)).toBe(1);
      },
    );

    it('diez envíos y tres lugares: entran tres y siete reciben el 409', async () => {
      await ponerLimite(A(), 3);
      const cuerpos: Objeto[] = [];
      for (let i = 0; i < 10; i++) cuerpos.push(await (i % 2 === 0 ? primerPlan() : segundoPlan()));

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases(todasLasClases(), A()),
        enviar: cuerpos.map((cuerpo, i) => () => enviarDe(cuerpo, ip(i + 1))),
        liberar: 'ROLLBACK',
      });

      expect(todasEsperaron, 'los diez envíos debían quedar esperando').toBe(true);
      expect(resultados.filter((r) => r.status === 201)).toHaveLength(3);
      const rechazados = resultados.filter((r) => r.status === 409);
      expect(rechazados).toHaveLength(7);
      expect(
        rechazados.every((r) => codigo(r) === CODIGO_CERRADAS),
        JSON.stringify(resumen(resultados)),
      ).toBe(true);
      sinErrores(resultados);
      expect(await tomadosDeReferencia(A(), AHORA_007)).toBe(3);
    });

    it('sin retención, varias rondas de envíos simultáneos nunca pasan del límite ni dan 500', async () => {
      for (let ronda = 1; ronda <= 4; ronda++) {
        await ponerLimite(A(), (await tomadosDeReferencia(A(), AHORA_007)) + 1);
        const cuerpos = [await primerPlan(), await segundoPlan(), await primerPlan(), await segundoPlan()];

        const respuestas = await Promise.all(cuerpos.map((cuerpo, i) => enviarDe(cuerpo, ip(ronda * 10 + i))));

        sinErrores(respuestas);
        expect(resumen(respuestas), `ronda ${ronda}`).toEqual([
          '201',
          `409 ${CODIGO_CERRADAS}`,
          `409 ${CODIGO_CERRADAS}`,
          `409 ${CODIGO_CERRADAS}`,
        ]);
      }
    });

    it('envíos a la vez que cobros en efectivo, aprobaciones y cancelaciones: sin interbloqueos ni 500 y sin pasar del límite', async () => {
      const cookies = cookiesDePagos(e);
      await crearCajaDePrueba(A(), e.secretariaA.id, { monto_inicial: '100.00' });

      for (let ronda = 1; ronda <= 3; ronda++) {
        const porCobrar = await sembrarCobrable(e);
        const porAprobar = await sembrarEnVerificacion(e);
        const porCancelar = await sembrarCobrable(e);
        const tomados = await tomadosDeReferencia(A(), AHORA_007);
        await ponerLimite(A(), tomados);
        const cuerpos = [await primerPlan(), await segundoPlan(), await primerPlan()];

        const respuestas = await Promise.all([
          ctx.post(rutaCobro(porCobrar.solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria }),
          ctx.post(rutaAprobacion(porAprobar.pagoId), {}, { cookie: cookies.secretaria }),
          ctx.post(
            rutaCancelar(porCancelar.solicitudId),
            { motivo: 'Pidió que la cancelen por teléfono' },
            { cookie: cookies.admin },
          ),
          ...cuerpos.map((cuerpo, i) => enviarDe(cuerpo, ip(ronda * 20 + i))),
        ]);

        sinErrores(respuestas);
        expect([respuestas[0]?.status, respuestas[1]?.status, respuestas[2]?.status], `ronda ${ronda}`).toEqual([
          201, 200, 200,
        ]);
        const envios = respuestas.slice(3);
        expect(
          envios.every((r) => r.status === 201 || (r.status === 409 && codigo(r) === CODIGO_CERRADAS)),
          JSON.stringify(resumen(envios)),
        ).toBe(true);
        expect(envios.filter((r) => r.status === 201).length, 'solo hay el lugar de la cancelada').toBeLessThanOrEqual(
          1,
        );
        expect(await tomadosDeReferencia(A(), AHORA_007), `ronda ${ronda}`).toBeLessThanOrEqual(tomados);
      }
    });

    it('los envíos de dos academias no se esperan entre sí por el límite', async () => {
      await ponerLimite(A(), 5);
      await ponerLimite(e.B.id, 1);
      const cuerpoA = await primerPlan();
      const cuerpoB = await cuerpoInscripcion(e, { plan: e.planB, clases: [e.lunesB, e.miercolesB, e.viernesB] });
      const otroDeB = await cuerpoInscripcion(e, { plan: e.planB, clases: [e.lunesB, e.miercolesB, e.viernesB] });
      const retenedor = await abrirRetenedor(A());
      try {
        await retenerClases(todasLasClases(), A())(retenedor);
        const deA = observar(enviarDe(cuerpoA, ip(1)));
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [deA],
          'el envío de A debía quedar esperando lo que retuvo la prueba',
        );
        expect(espero).toBe(true);

        const deB = await conLimite(enviarDe(cuerpoB, ip(2), 'academia-b'), 'el envío de B no debía esperar al de A');
        const segundoDeB = await conLimite(
          enviarDe(otroDeB, ip(3), 'academia-b'),
          'el segundo envío de B no debía esperar al de A',
        );

        expect(deB.status, deB.texto).toBe(201);
        expect([segundoDeB.status, codigo(segundoDeB)], segundoDeB.texto).toEqual([409, CODIGO_CERRADAS]);
        expect(deA.terminada(), 'A sigue esperando').toBe(false);
        await retenedor.liberar('ROLLBACK');
        expect((await conLimite(deA.resultado, 'el envío de A no respondió')).status).toBe(201);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('criterio 16: cambiar el límite durante un envío', () => {
    beforeEach(async () => {
      await sembrarPersona(A(), e.plan.id, { matriculas: [MES_M] });
      await sembrarPersona(A(), e.plan.id, { matriculas: [MES_M] });
      await ponerLimite(A(), 5);
    });

    it('si el envío llegó primero, el PUT que baja el límite espera: el envío entra con el límite anterior, no se deshace y el siguiente ya se bloquea', async () => {
      const enviado = await primerPlan();

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases(todasLasClases(), A()),
        enviar: [() => enviarDe(enviado, ip(1)), () => poner(2)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'el envío y el PUT debían quedar esperando').toBe(true);
      const [envio, cambio] = resultados as [RespuestaLimites, RespuestaLimites];
      expect(envio.status, envio.texto).toBe(201);
      expect(cambio.status, cambio.texto).toBe(200);
      expect(cambio.body).toEqual({ limite: 2, activos: 2 });
      expect(await leerSolicitudes(A())).toHaveLength(1);
      const siguiente = await enviarDe(await primerPlan(), ip(2));
      expect([siguiente.status, codigo(siguiente)], siguiente.texto).toEqual([409, CODIGO_CERRADAS]);
      expect(siguiente.body?.['mensaje']).toBe(MENSAJE_PUBLICO);
      expect((await leerSolicitudes(A()))[0]?.estado).toBe('PENDIENTE_PAGO');
    });

    it('si el PUT llegó primero, el envío espera y se decide con el límite nuevo', async () => {
      const enviado = await primerPlan();

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: async (retenedor) => {
          await retenedor.consultar('SELECT 1 FROM limites_alumnos WHERE academia_id = $1::uuid FOR UPDATE', [A()]);
        },
        enviar: [() => poner(2), () => enviarDe(enviado, ip(1))],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'el envío debía esperar al PUT').toBe(true);
      const [cambio, envio] = resultados as [RespuestaLimites, RespuestaLimites];
      expect(cambio.status, cambio.texto).toBe(200);
      expect([envio.status, codigo(envio)], envio.texto).toEqual([409, CODIGO_CERRADAS]);
      expect((await leerFilaDelLimite(A()))?.limite).toBe(2);
      expect(await leerSolicitudes(A())).toEqual([]);
    });
  });
});
