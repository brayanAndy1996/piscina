// spec: 015-codigos-descuento (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cuerpoCierre, leerCajas, retenerCaja, rutaCaja } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_DESCUENTO_APLICADO,
  aplicarEnMatricula,
  aplicarEnRecepcion,
  cambiarDescuento,
  cuerpoDeEnvioConCodigo,
  detallesDe,
  editarDescuento,
  enviarInscripcion,
  type Escenario015,
  leerDescuento,
  prepararEscenarioDe015,
  resumen,
  resumenDeMotivo,
  retenerDescuentos,
  sembrarDescuento,
  sembrarUsoDelCodigo,
  sinErroresDelServidor,
  usosDelCodigo,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { ejecutarCierre } from '../../utilidades/escenario-cierre';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
} from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi, retenerClases, type SolicitudSembrada } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import type { Retenedor } from '../../utilidades/planes-clases';

// Criterio 28 (crítico, RN-12; carreras de `CLAUDE.md`): pruebas deterministas (espera comprobada con `pg_blocking_pids`, como `pg_locks`), con `usos_maximos` 1 y sin usos: dos envíos públicos con el código: uno 201 y el otro `AGOTADO`; un envío y una renovación en efectivo: uno solo con descuento; un `PUT …/descuento` en recepción y
// un envío; un reintento tras un rechazo (criterio 27) y un envío; un envío y un `PATCH` que baja `usosMaximos` o desactiva el código (o el `PATCH` primero y el envío con `AGOTADO` o `NO_EXISTE`, o el envío primero y el `PATCH` con 409 o 200). Después de cada prueba, los usos del código son como mucho `usos_maximos`.
// Criterio 29 (crítico, idempotencia de `CLAUDE.md`): un doble clic o un reintento nunca toma dos usos ni cambia el descuento: el envío repetido con la misma `claveIdempotencia` responde como hoy (`SOLICITUD_YA_REGISTRADA`) y deja un uso; el cobro en efectivo con la misma clave responde 200 con el mismo pago; dos `PUT …/descuento` iguales a la vez dejan una auditoría.
// Criterio 30 (crítico, «Orden de bloqueos con la caja» de 006; «Cupo de una clase» de 004): toda transacción que toma un código lo bloquea con `FOR UPDATE` después de las clases y antes de la caja: `usuarios` (actor) → consultivos → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `pagos` → `clases` → `descuentos` → la caja. El `PATCH` toma `usuarios` y después el código.
// Pruebas deterministas sin `40P01` ni 500, a la vez sobre el mismo código y las mismas clases: un envío público, una renovación en efectivo, un cobro tras un rechazo, un `PUT …/descuento`, un `PATCH` del código, un cierre de caja y la tarea del cierre de mes.
// Cómo se prueba: la prueba retiene una fila que las dos operaciones necesitan (el código, las clases, la fila del alumno o la caja), envía las dos operaciones en los dos órdenes de llegada, comprueba que las dos esperan y recién entonces suelta. Con una cola de bloqueos justa (PostgreSQL atiende en el orden en que
// se pide), la primera enviada es la primera servida: así el resultado de cada orden es único. Una implementación que tome el código antes que las clases forma un ciclo con la que toma las clases antes que el código en alguno de los dos órdenes y termina en `40P01` (500).
// Lecturas estrictas elegidas: (1) todo ocurre el viernes 27/11/2026 a las 10:00 de Lima (la ventana de diciembre está abierta y la caja de ese día, abierta); el envío público es de noviembre (quedan dos clases: S/ 20, con 10 %: S/ 18); (2) «un solo uso» es que los usos del código, contados con la definición, son 1; (3) la tarea del cierre de mes no espera nada
// de lo que retiene la prueba, así que se corre a la vez con un `PUT` sin retención y solo se comprueba que termina sin error y sin 5xx; (4) el cierre de caja y el cobro tras un rechazo se cruzan en la caja: el que llega primero gana y el otro responde su 409 normal (nunca 5xx).

const DIEZ_POR_CIENTO = { tipo: 'PORCENTAJE', valor: '10' } as const;
const AHORA = INSTANTES.viernes27;

describe('el último uso a la vez, la idempotencia y el orden de bloqueos (criterios 28 a 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let cookies: ReturnType<typeof en>;
  let codigo: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    await abrirCajaPara(esc, AHORA);
    cookies = en(ctx, esc, AHORA);
    codigo = await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, { codigo: 'ULTIMO10', usosMaximos: 1 });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  type Operacion = () => Promise<RespuestaApi>;

  // ---- Las operaciones que se cruzan ----
  const envio = async (texto = 'ULTIMO10'): Promise<Operacion> => {
    const cuerpo = await cuerpoDeEnvioConCodigo(esc, { codigo: texto, ahora: AHORA, descuento: DIEZ_POR_CIENTO });
    return () => enviarInscripcion(ctx, cuerpo);
  };
  const solicitudNueva = (opciones: Parameters<typeof sembrarCobrable>[1] = {}) =>
    sembrarCobrable(esc.e, { ahora: AHORA, ...opciones });
  const ponerCodigo =
    (cliente: SolicitudSembrada, texto = 'ULTIMO10', cookie = cookies.secretaria): Operacion =>
    () =>
      aplicarEnRecepcion(ctx, cookie, cliente.solicitudId, texto);
  const cobrar =
    (cliente: SolicitudSembrada, monto: string, cookie = cookies.secretaria): Operacion =>
    () =>
      ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro(monto), { cookie });
  const rechazadaConCodigo = async (): Promise<SolicitudSembrada> => {
    const rechazada = await sembrarRechazada(esc.e, { ahora: AHORA });
    await aplicarEnMatricula(A(), rechazada.matriculaId, codigo);
    return rechazada;
  };
  const renovacion = async (): Promise<{ operacion: Operacion; alumnoId: string }> => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);
    return {
      alumnoId: alumno.alumnoId,
      operacion: () =>
        registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
          total: '108.00',
          sobre: { codigoDescuento: 'ULTIMO10' },
        }).then((r) => r.respuesta),
    };
  };
  const patch =
    (cambios: object): Operacion =>
    () =>
      editarDescuento(ctx, cookies.admin, codigo.id, cambios);

  /**
   * Retiene lo que piden las dos operaciones, las envía en el orden dado (cada una cuando la anterior ya espera), comprueba que las dos quedaron esperando y suelta.
   * Sin 5xx ni interbloqueo. Devuelve las respuestas en el orden en que se enviaron.
   */
  async function cruce(
    retener: (retenedor: Retenedor) => Promise<void>,
    enviar: readonly [Operacion, Operacion],
  ): Promise<RespuestaApi[]> {
    const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
      academiaId: A(),
      retener,
      enviar: [...enviar],
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las dos operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
    sinErroresDelServidor(resultados);
    return resultados;
  }
  const retenerElCodigo = () => retenerDescuentos(A(), [codigo.id]);
  /** Los usos del código nunca pasan de `usos_maximos`. */
  async function usosAcotados(): Promise<number> {
    const usos = await usosDelCodigo(A(), codigo.id, AHORA);
    const fila = await leerDescuento(A(), codigo.id);
    expect(usos, 'los usos nunca pasan de usos_maximos').toBeLessThanOrEqual(fila?.usos_maximos ?? 0);
    return usos;
  }
  const AGOTADO: [number, string, string] = [409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO'];

  describe('criterio 28: el último uso a la vez (código retenido, los dos órdenes de llegada)', () => {
    it('dos envíos públicos con el código: el primero 201 y el segundo AGOTADO; un solo uso', async () => {
      const [primero, segundo] = await cruce(retenerElCodigo(), [await envio(), await envio()]);

      expect(primero?.status, primero?.texto).toBe(201);
      expect(resumenDeMotivo(segundo as RespuestaApi), segundo?.texto).toEqual(AGOTADO);
      expect(await usosAcotados()).toBe(1);
    });

    it.each([
      ['el envío llega primero', true],
      ['la renovación en efectivo llega primero', false],
    ])(
      'un envío y una renovación en efectivo (%s): solo una queda con descuento y la otra recibe AGOTADO',
      async (_nombre, envioPrimero) => {
        const { operacion } = await renovacion();
        const operaciones: [Operacion, Operacion] = envioPrimero
          ? [await envio(), operacion]
          : [operacion, await envio()];

        const resultados = await cruce(
          retenerClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id], A()),
          operaciones,
        );

        expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
        expect(resumenDeMotivo(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual(AGOTADO);
        expect(await usosAcotados()).toBe(1);
      },
    );

    it.each([
      ['el PUT llega primero', true],
      ['el envío llega primero', false],
    ])(
      'un PUT …/descuento en recepción y un envío (%s): uno toma el último uso y el otro recibe AGOTADO',
      async (_nombre, putPrimero) => {
        const cliente = await solicitudNueva();
        const operaciones: [Operacion, Operacion] = putPrimero
          ? [ponerCodigo(cliente), await envio()]
          : [await envio(), ponerCodigo(cliente)];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        expect(resultados[0]?.status, resultados[0]?.texto).toBe(putPrimero ? 200 : 201);
        expect(resumenDeMotivo(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual(AGOTADO);
        expect(await usosAcotados()).toBe(1);
      },
    );

    it.each([
      ['el cobro tras el rechazo llega primero', true],
      ['el envío llega primero', false],
    ])(
      'un reintento tras un rechazo (criterio 27) y un envío (%s): uno toma el último uso y el otro recibe AGOTADO',
      async (_nombre, cobroPrimero) => {
        const rechazada = await rechazadaConCodigo();
        const operaciones: [Operacion, Operacion] = cobroPrimero
          ? [cobrar(rechazada, '38.00'), await envio()]
          : [await envio(), cobrar(rechazada, '38.00')];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
        expect(resumenDeMotivo(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual(AGOTADO);
        expect(await usosAcotados()).toBe(1);
        if (cobroPrimero)
          expect((await leerPagos(A())).filter((p) => p.estado === 'CONFIRMADO').map((p) => p.monto)).toEqual([
            '38.00',
          ]);
      },
    );

    it.each([
      ['el envío llega primero', true],
      ['el PATCH llega primero', false],
    ])('un envío y un PATCH que desactiva el código (%s)', async (_nombre, envioPrimero) => {
      const operaciones: [Operacion, Operacion] = envioPrimero
        ? [await envio(), patch({ activo: false })]
        : [patch({ activo: false }), await envio()];

      const resultados = await cruce(retenerElCodigo(), operaciones);

      if (envioPrimero) {
        expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
        expect(resultados[1]?.status, resultados[1]?.texto).toBe(200);
        expect(await usosAcotados()).toBe(1);
      } else {
        expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
        expect(resumenDeMotivo(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual([
          409,
          'DESCUENTO_NO_APLICABLE',
          'NO_EXISTE',
        ]);
        expect(await usosAcotados()).toBe(0);
      }
      expect((await leerDescuento(A(), codigo.id))?.activo).toBe(false);
    });

    it.each([
      ['el envío llega primero', true],
      ['el PATCH llega primero', false],
    ])(
      'un envío y un PATCH que baja usosMaximos de 2 a 1 con un uso ya tomado (%s): los usos nunca pasan de usosMaximos',
      async (_nombre, envioPrimero) => {
        await sembrarUsoDelCodigo(A(), (await solicitudNueva()).matriculaId, codigo, 'VIGENTE');
        await ajustarMaximo(codigo.id, 2);
        const operaciones: [Operacion, Operacion] = envioPrimero
          ? [await envio(), patch({ usosMaximos: 1 })]
          : [patch({ usosMaximos: 1 }), await envio()];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        if (envioPrimero) {
          expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
          expect(resumen(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual([
            409,
            'USOS_MENORES_QUE_LOS_USADOS',
          ]);
          expect(detallesDe(resultados[1] as RespuestaApi)['usos']).toBe(2);
          expect((await leerDescuento(A(), codigo.id))?.usos_maximos).toBe(2);
          expect(await usosAcotados()).toBe(2);
        } else {
          expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
          expect(resumenDeMotivo(resultados[1] as RespuestaApi), resultados[1]?.texto).toEqual(AGOTADO);
          expect((await leerDescuento(A(), codigo.id))?.usos_maximos).toBe(1);
          expect(await usosAcotados()).toBe(1);
        }
      },
    );

    /** Sube el máximo del código a `usos` (como dueño). */
    async function ajustarMaximo(id: string, usos: number): Promise<void> {
      await cambiarDescuento(A(), id, { usos_maximos: usos });
    }
  });

  describe('criterio 29: idempotencia', () => {
    it('un doble clic en el envío (la misma clave a la vez): uno 201 y el otro SOLICITUD_YA_REGISTRADA, y queda un solo uso', async () => {
      await ajustarMaximoGrande();
      const cuerpo = await cuerpoDeEnvioConCodigo(esc, {
        codigo: 'ULTIMO10',
        ahora: AHORA,
        descuento: DIEZ_POR_CIENTO,
      });

      const respuestas = await Promise.all([enviarInscripcion(ctx, cuerpo), enviarInscripcion(ctx, cuerpo)]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      const repetida = respuestas.find((r) => r.status === 409) as RespuestaApi;
      expect(resumen(repetida)).toEqual([409, 'SOLICITUD_YA_REGISTRADA']);
      expect(await usosDelCodigo(A(), codigo.id, AHORA)).toBe(1);
    });

    async function ajustarMaximoGrande(): Promise<void> {
      await cambiarDescuento(A(), codigo.id, { usos_maximos: 5 });
    }

    it('el cobro en efectivo con descuento y la misma clave responde 200 con el mismo pago, sin otro pago, movimiento ni uso', async () => {
      const cliente = await solicitudNueva();
      await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
      const cuerpo = cuerpoCobro('38.00');

      const primero = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpo, { cookie: cookies.secretaria });
      const repetido = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpo, { cookie: cookies.secretaria });

      expect(primero.status, primero.texto).toBe(201);
      expect(repetido.status, repetido.texto).toBe(200);
      expect((repetido.body?.['pago'] as { id: string }).id).toBe((primero.body?.['pago'] as { id: string }).id);
      expect(await leerPagos(A())).toHaveLength(1);
      expect(await usosDelCodigo(A(), codigo.id, AHORA)).toBe(1);
    });

    it('dos PUT …/descuento iguales a la vez terminan los dos (200) y dejan una sola auditoría y un solo uso', async () => {
      const cliente = await solicitudNueva();

      const respuestas = await Promise.all([
        ponerCodigo(cliente, 'ULTIMO10', cookies.secretaria)(),
        ponerCodigo(cliente, 'ultimo-10', cookies.admin)(),
      ]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_APLICADO)).toHaveLength(1);
      expect(await usosAcotados()).toBe(1);
    });
  });

  describe('criterio 30: el orden de bloqueos sin 40P01', () => {
    const CLASES = () => [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id];

    describe.each([
      ['el envío llega primero', true],
      ['la renovación llega primero', false],
    ])('un envío público y una renovación en efectivo sobre las mismas clases (%s)', (_nombre, envioPrimero) => {
      it('terminan las dos, sin 40P01, con las clases retenidas por la prueba', async () => {
        await ampliar();
        const { operacion } = await renovacion();
        const operaciones: [Operacion, Operacion] = envioPrimero
          ? [await envio(), operacion]
          : [operacion, await envio()];

        const resultados = await cruce(retenerClases(CLASES(), A()), operaciones);

        expect(resultados.filter((r) => r.status === 201)).toHaveLength(2);
        expect(await usosAcotados()).toBe(2);
      });
    });

    describe.each([
      ['el cobro llega primero', true],
      ['la renovación llega primero', false],
    ])(
      'un cobro tras un rechazo y una renovación en efectivo sobre las mismas clases (%s)',
      (_nombre, cobroPrimero) => {
        it('terminan las dos, sin 40P01', async () => {
          await ampliar();
          const rechazada = await rechazadaConCodigo();
          const { operacion } = await renovacion();
          const operaciones: [Operacion, Operacion] = cobroPrimero
            ? [cobrar(rechazada, '38.00'), operacion]
            : [operacion, cobrar(rechazada, '38.00')];

          const resultados = await cruce(retenerClases(CLASES(), A()), operaciones);

          expect(resultados.filter((r) => r.status === 201)).toHaveLength(2);
          expect(await usosAcotados()).toBe(2);
        });
      },
    );

    describe.each([
      ['el envío llega primero', true],
      ['el cobro llega primero', false],
    ])('un envío público y un cobro tras un rechazo sobre las mismas clases (%s)', (_nombre, envioPrimero) => {
      it('terminan las dos, sin 40P01', async () => {
        await ampliar();
        const rechazada = await rechazadaConCodigo();
        const operaciones: [Operacion, Operacion] = envioPrimero
          ? [await envio(), cobrar(rechazada, '38.00')]
          : [cobrar(rechazada, '38.00'), await envio()];

        const resultados = await cruce(retenerClases(CLASES(), A()), operaciones);

        expect(resultados.filter((r) => r.status === 201)).toHaveLength(2);
        expect(await usosAcotados()).toBe(2);
      });
    });

    describe.each([
      ['el PUT llega primero', true],
      ['el PATCH llega primero', false],
    ])('un PUT …/descuento y un PATCH del mismo código (%s)', (_nombre, putPrimero) => {
      it('terminan las dos, sin 40P01', async () => {
        const cliente = await solicitudNueva();
        const operaciones: [Operacion, Operacion] = putPrimero
          ? [ponerCodigo(cliente), patch({ descripcion: 'Editado' })]
          : [patch({ descripcion: 'Editado' }), ponerCodigo(cliente)];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        expect(resultados.every((r) => r.status === 200)).toBe(true);
        expect((await leerDescuento(A(), codigo.id))?.descripcion).toBe('Editado');
      });
    });

    describe.each([
      ['el envío llega primero', true],
      ['el PATCH llega primero', false],
    ])('un envío público y un PATCH del mismo código (%s)', (_nombre, envioPrimero) => {
      it('terminan las dos, sin 40P01', async () => {
        const operaciones: [Operacion, Operacion] = envioPrimero
          ? [await envio(), patch({ descripcion: 'Editado' })]
          : [patch({ descripcion: 'Editado' }), await envio()];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        expect(resultados.map((r) => r.status)).toEqual(envioPrimero ? [201, 200] : [200, 201]);
      });
    });

    describe.each([
      ['el PUT llega primero', true],
      ['el cobro llega primero', false],
    ])('un cobro tras un rechazo y un PUT …/descuento de otra solicitud (%s)', (_nombre, putPrimero) => {
      it('terminan las dos, sin 40P01, con el código retenido por la prueba', async () => {
        await ampliar();
        const rechazada = await rechazadaConCodigo();
        const otra = await solicitudNueva();
        const operaciones: [Operacion, Operacion] = putPrimero
          ? [ponerCodigo(otra, 'ULTIMO10', cookies.admin), cobrar(rechazada, '38.00')]
          : [cobrar(rechazada, '38.00'), ponerCodigo(otra, 'ULTIMO10', cookies.admin)];

        const resultados = await cruce(retenerElCodigo(), operaciones);

        expect(resultados.every((r) => r.status === 200 || r.status === 201)).toBe(true);
        expect(await usosAcotados()).toBe(2);
      });
    });

    describe.each([
      ['el cobro llega primero', true],
      ['el cierre llega primero', false],
    ])('un cobro tras un rechazo y un cierre de caja (%s)', (_nombre, cobroPrimero) => {
      it('terminan las dos, sin 40P01 ni 5xx: la que llega primero a la caja gana y la otra responde su 409 normal', async () => {
        await ampliar();
        const rechazada = await rechazadaConCodigo();
        const caja = (await leerCajas(A())).find((c) => c.estado === 'ABIERTA');
        const cierre: Operacion = () =>
          ctx.http.post(rutaCaja(caja?.id ?? '', '/cierre'), cuerpoCierre(), { cookie: cookies.secretaria });
        const operaciones: [Operacion, Operacion] = cobroPrimero
          ? [cobrar(rechazada, '38.00'), cierre]
          : [cierre, cobrar(rechazada, '38.00')];

        const resultados = await cruce(retenerCaja(A(), caja?.id ?? ''), operaciones);

        const [cobro, cierreDeCaja] = cobroPrimero ? [resultados[0], resultados[1]] : [resultados[1], resultados[0]];
        expect(cobro?.status, cobro?.texto).toBe(cobroPrimero ? 201 : 409);
        expect(cierreDeCaja?.status, cierreDeCaja?.texto).toBeLessThan(500);
      });
    });

    it('la tarea del cierre de mes y un PUT …/descuento a la vez, varias veces: terminan sin error ni 5xx', async () => {
      const cliente = await solicitudNueva();
      await crearAlumnoDeNoviembre(ctx, esc);
      const primerInstanteDeDiciembre = INSTANTES.primeroDeDiciembre;
      const respuestas: RespuestaApi[] = [];

      for (let vuelta = 0; vuelta < 3; vuelta++) {
        const [cierre, respuesta] = await Promise.allSettled([
          ejecutarCierre(ctx, primerInstanteDeDiciembre),
          ponerCodigo(cliente)(),
        ]);
        expect(cierre.status, `el cierre de mes: ${cierre.status === 'rejected' ? String(cierre.reason) : ''}`).toBe(
          'fulfilled',
        );
        expect(respuesta.status).toBe('fulfilled');
        if (respuesta.status === 'fulfilled') respuestas.push(respuesta.value);
      }

      sinErroresDelServidor(respuestas);
    });

    /** Deja el código con usos de sobra (la prueba cruza dos operaciones que toman uno cada una). */
    async function ampliar(): Promise<void> {
      await cambiarDescuento(A(), codigo.id, { usos_maximos: 10 });
    }
  });
});
