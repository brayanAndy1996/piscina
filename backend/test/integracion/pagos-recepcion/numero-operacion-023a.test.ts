// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  exigirRutasDePagos,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  comprobanteDe,
  exigirRutasDe007b,
  instantaneaConArchivos,
  normalizadoDeReferencia,
  rutaAprobacion,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import { sembrarClase, sembrarPagoDeClase } from '../../utilidades/escenario-clases-particulares';
import { exigirRutaDe023a, registrar, sinErroresDelServidor } from '../../utilidades/escenario-recepcion-023';
import { crearAlumnoSolo, type RespuestaApi, sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { crearMatriculaDeApoyo, filaPagoValida, insertarPago, leerPagos } from '../../utilidades/pagos';

// Criterio 10 (crítico, D-07, DR-9 de 007; «el mismo número de operación con espacios, ceros o mayúsculas distintas» de `CLAUDE.md`): no puede existir otro pago `PENDIENTE_VERIFICACION` o `CONFIRMADO` de la academia, del mismo método, con el mismo número normalizado, venga de donde venga
// (enlace público, recepción, renovación o clase particular). Si existe, 409 `NUMERO_OPERACION_YA_USADO`, sin `detalles` (no dice de quién es). Son el mismo número, por ejemplo, `" 0001 2345 "`, `"1-2345"` y `"12345"`, o `"abc12"` y `"ABC12"`. El mismo número en un Yape y en una transferencia se
// acepta, y el de un pago `RECHAZADO` se puede volver a usar. Con dos registros a la vez del mismo número para solicitudes distintas, uno responde 201 y el otro 409 (lo decide el índice `pagos_numero_operacion_abierto_key`, nunca un 500).
// Lecturas estrictas elegidas: (1) el normalizado es el de `normalizadoDeReferencia` (la definición de la 007, escrita en las utilidades de prueba); (2) el 409 no lleva la clave `detalles`; (3) la renovación se siembra como un pago `PENDIENTE_VERIFICACION` de concepto `MENSUALIDAD` de una matrícula sin solicitud; (4) «a la vez» es
// `Promise.all`, con solicitudes de la misma clase (se serializan por el bloqueo de la clase) y de clases distintas (sin nada que las serialice, así que el índice decide).

const FORMAS_DE_12345 = [
  ' 0001 2345 ',
  '1-2345',
  '12345',
  '00012345',
  '0001-2345',
  '1.2345',
  '１２３４５',
  '12/345',
  '12_345',
  ' 12 345 ',
];

describe('el número de operación sin duplicados en el registro por recepción (criterio 10)', () => {
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({ ahora: AHORA_007 });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutasDe007b(ctx.app);
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const snapshot = () => instantaneaConArchivos(ctx, e);
  const registro = (solicitudId: string, sobre: Record<string, unknown> = {}, cookie: string = cookies.secretaria) =>
    registrar(ctx, cookie, solicitudId, sobre);

  async function yaUsado(hacer: () => Promise<RespuestaApi>, descripcion = ''): Promise<void> {
    const antes = await snapshot();
    const respuesta = await hacer();
    expect([respuesta.status, codigoDeRespuesta(respuesta)], `${descripcion}: ${respuesta.texto}`).toEqual([
      409,
      'NUMERO_OPERACION_YA_USADO',
    ]);
    expect(respuesta.body?.['detalles'], `${descripcion}: el 409 no dice de quién es`).toBeUndefined();
    expect(await snapshot(), `${descripcion}: un rechazo cambió algo`).toBe(antes);
  }

  describe('el mismo número escrito de otra forma choca con el pago abierto', () => {
    it.each(FORMAS_DE_12345)(
      'con "12345" ya en revisión, registrar %j responde 409 NUMERO_OPERACION_YA_USADO sin detalles, sin pago, sin archivo y sin auditoría',
      async (forma) => {
        await sembrarEnVerificacion(e, { numeroOperacion: '12345' });
        const nuevo = await sembrarCobrable(e);

        await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: forma }), forma);
      },
    );

    it.each(FORMAS_DE_12345)(
      'con %j ya en revisión, registrar "12345" responde 409 (el normalizado es el que cuenta)',
      async (forma) => {
        const existente = await sembrarEnVerificacion(e, { numeroOperacion: forma });
        expect(normalizadoDeReferencia(existente.numeroOperacion)).toBe('12345');
        const nuevo = await sembrarCobrable(e);

        await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: '12345' }), forma);
      },
    );

    it.each([
      ['abc12', 'ABC12'],
      ['ABC12', 'abc12'],
      ['Ab-12', 'aB 12'],
      ['a.b/1_2', 'AB12'],
      ['００ab12', 'AB12'],
    ])(
      'con %j en revisión, registrar %j (mayúsculas, separadores, ceros y ancho completo) responde 409',
      async (existente, nuevoNumero) => {
        await sembrarEnVerificacion(e, { numeroOperacion: existente });
        const nuevo = await sembrarCobrable(e);

        await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: nuevoNumero }));
      },
    );

    it('un número distinto después de normalizar no choca ("12345" frente a "12346", "0012" frente a "120", "AB12" frente a "BA12")', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '12345' });
      await sembrarEnVerificacion(e, { numeroOperacion: '0012' });
      await sembrarEnVerificacion(e, { numeroOperacion: 'AB12' });

      for (const numeroOperacion of ['12346', '120', 'BA12']) {
        const nuevo = await sembrarCobrable(e);
        const respuesta = await registro(nuevo.solicitudId, { numeroOperacion });
        expect(respuesta.status, `${numeroOperacion}: ${respuesta.texto}`).toBe(201);
      }
    });
  });

  describe('de dónde venga el pago abierto', () => {
    it('el de un comprobante del enlace público, el de otro registro de recepción y el de una transferencia en revisión con otro método no se mezclan: solo el del mismo método cuenta', async () => {
      const delEnlace = await sembrarCobrable(e);
      const publico = await comprobanteDe(ctx, delEnlace, { numeroOperacion: '70001' });
      expect(publico.status, publico.texto).toBe(201);
      const deRecepcion = await sembrarCobrable(e);
      const primero = await registro(deRecepcion.solicitudId, { numeroOperacion: '70002' });
      expect(primero.status, primero.texto).toBe(201);
      const uno = await sembrarCobrable(e);
      const otro = await sembrarCobrable(e);
      const otroMas = await sembrarCobrable(e);

      await yaUsado(() => registro(uno.solicitudId, { numeroOperacion: '0070001' }), 'del enlace público');
      await yaUsado(() => registro(otro.solicitudId, { numeroOperacion: '7-0002' }), 'de recepción');
      const otroMetodo = await registro(otroMas.solicitudId, { numeroOperacion: '70001', metodo: 'TRANSFERENCIA' });
      expect(otroMetodo.status, otroMetodo.texto).toBe(201);
    });

    it('el de una renovación (un pago pendiente de concepto MENSUALIDAD de una matrícula sin solicitud) también cuenta', async () => {
      const alumnoId = await crearAlumnoSolo(e.A.id);
      const apoyo = await crearMatriculaDeApoyo(e.A.id, alumnoId);
      await insertarPago(
        'propietario',
        e.A.id,
        filaPagoValida(
          e.A.id,
          { alumnoId, matriculaId: apoyo.matriculaId, usuarioId: e.secretariaA.id },
          { metodo: 'YAPE', estado: 'PENDIENTE_VERIFICACION', monto: '120.00' },
          {
            concepto: 'MENSUALIDAD',
            numero_operacion: '9087654321',
            numero_operacion_normalizado: '9087654321',
            registrado_por: e.secretariaA.id,
          },
        ),
      );
      const nuevo = await sembrarCobrable(e);

      await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: ' 9087-654321 ' }));
    });

    it('el de una clase particular pendiente también cuenta', async () => {
      const clase = await sembrarClase({ e }, { estado: 'AUTORIZADA' });
      await sembrarPagoDeClase({ e }, clase, { numeroOperacion: '4445556' });
      const nuevo = await sembrarCobrable(e);

      await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: '004445556' }));
    });

    it('el de un pago ya CONFIRMADO (aprobado) también cuenta', async () => {
      await abrirCajaDeHoy(e);
      const aprobado = await sembrarEnVerificacion(e, { numeroOperacion: '12345' });
      const aprobacion = await ctx.http.post(rutaAprobacion(aprobado.pagoId), {}, { cookie: cookies.secretaria });
      expect(aprobacion.status, aprobacion.texto).toBe(200);
      const nuevo = await sembrarCobrable(e);

      await yaUsado(() => registro(nuevo.solicitudId, { numeroOperacion: '0001-2345' }));
    });
  });

  describe('lo que no cuenta como duplicado', () => {
    it('el mismo número en una transferencia y en un Yape no choca (el método es parte de la clave), en los dos sentidos', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '12345', metodo: 'YAPE' });
      await sembrarEnVerificacion(e, { numeroOperacion: '55555', metodo: 'TRANSFERENCIA' });
      const uno = await sembrarCobrable(e);
      const otro = await sembrarCobrable(e);

      const transferencia = await registro(uno.solicitudId, { numeroOperacion: '0001-2345', metodo: 'TRANSFERENCIA' });
      const yape = await registro(otro.solicitudId, { numeroOperacion: '55555', metodo: 'YAPE' });

      expect(transferencia.status, transferencia.texto).toBe(201);
      expect(yape.status, yape.texto).toBe(201);
      expect((await leerPagos(e.A.id)).map((p) => [p.metodo, p.numero_operacion_normalizado]).sort()).toEqual([
        ['TRANSFERENCIA', '12345'],
        ['TRANSFERENCIA', '55555'],
        ['YAPE', '12345'],
        ['YAPE', '55555'],
      ]);
    });

    it('el número de un pago RECHAZADO se puede volver a usar, en otra solicitud y en la misma', async () => {
      await sembrarRechazada(e, { numeroOperacion: '12345' });
      const otra = await sembrarCobrable(e);

      const enOtra = await registro(otra.solicitudId, { numeroOperacion: ' 00012 345 ' });
      expect(enOtra.status, enOtra.texto).toBe(201);
      const otraRechazada = await sembrarRechazada(e, { numeroOperacion: '88001' });
      const enLaMisma = await registro(otraRechazada.solicitudId, { numeroOperacion: '88001' });

      expect(enLaMisma.status, enLaMisma.texto).toBe(201);
    });

    it('el número de otra academia no cuenta (la unicidad es por academia, D-23)', async () => {
      const deB = await sembrarSolicitud(e.B.id, {
        planId: e.planB.id,
        claseIds: [e.lunesB.id],
        clasesTotales: 5,
        clasesPorMesPlan: 12,
        precioPlan: '100.00',
        monto: '42.00',
        reservaVenceEn: null,
      });
      await insertarPago(
        'propietario',
        e.B.id,
        filaPagoValida(
          e.B.id,
          { alumnoId: deB.alumnoId, matriculaId: deB.matriculaId },
          { metodo: 'YAPE' },
          { numero_operacion: '12345', numero_operacion_normalizado: '12345' },
        ),
      );
      const nuevo = await sembrarCobrable(e);

      const respuesta = await registro(nuevo.solicitudId, { numeroOperacion: '12345' });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('un número ya usado no deja pago, archivo ni auditoría, y el siguiente intento con otro número sí se acepta', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '12345' });
      const nuevo = await sembrarCobrable(e);
      const archivosAntes = archivosBajo(ctx.raiz);
      const auditoriaAntes = await leerAuditoriaDeAcademia(e.A.id);

      const repetido = await registro(nuevo.solicitudId, { numeroOperacion: '12345' });

      expect(repetido.status).toBe(409);
      expect(archivosBajo(ctx.raiz)).toEqual(archivosAntes);
      expect(await leerAuditoriaDeAcademia(e.A.id)).toEqual(auditoriaAntes);
      const libre = await registro(nuevo.solicitudId, { numeroOperacion: '12346' });
      expect(libre.status, libre.texto).toBe(201);
    });
  });

  describe('registros a la vez del mismo número', () => {
    it.each([
      ['el mismo texto', '77001', '77001'],
      ['la misma cifra con ceros y separadores', '77002', '0007-7002'],
      ['las mismas letras en mayúscula y minúscula', 'XY77003', 'xy-77003'],
    ])(
      'dos registros a la vez de solicitudes distintas con %s: exactamente uno responde 201 y el otro 409 NUMERO_OPERACION_YA_USADO; un solo pago, un solo archivo y una sola auditoría',
      async (_nombre, uno, otro) => {
        const a = await sembrarCobrable(e);
        const b = await sembrarCobrable(e);

        const respuestas = await Promise.all([
          registro(a.solicitudId, { numeroOperacion: uno }),
          registro(b.solicitudId, { numeroOperacion: otro }, cookies.admin),
        ]);

        sinErroresDelServidor(respuestas);
        const estados = respuestas.map((r) => `${r.status} ${codigoDeRespuesta(r) ?? ''}`.trim()).sort();
        expect(estados, respuestas.map((r) => r.texto).join(' | ')).toEqual(['201', '409 NUMERO_OPERACION_YA_USADO']);
        const pagos = await leerPagos(e.A.id);
        expect(pagos).toHaveLength(1);
        expect(archivosBajo(ctx.raiz)).toEqual([pagos[0]?.comprobante_clave]);
        expect(await leerAuditoriaDeAcademia(e.A.id, 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
      },
    );

    it('dos registros a la vez en clases distintas (nada los serializa: decide el índice pagos_numero_operacion_abierto_key) dejan exactamente uno, sin 500', async () => {
      const a = await sembrarCobrable(e, { claseIds: [e.lunes.id] });
      const b = await sembrarCobrable(e, { claseIds: [e.miercoles.id] });

      const respuestas = await Promise.all([
        registro(a.solicitudId, { numeroOperacion: '66001' }),
        registro(b.solicitudId, { numeroOperacion: '66001' }, cookies.admin),
      ]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((r) => r.status).sort(), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
      expect(codigoDeRespuesta(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe(
        'NUMERO_OPERACION_YA_USADO',
      );
      expect(await leerPagos(e.A.id)).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
    });

    it('cinco registros a la vez con el mismo número y solicitudes distintas dejan exactamente un pago y cuatro 409, sin 500', async () => {
      const clientes = [
        await sembrarCobrable(e),
        await sembrarCobrable(e),
        await sembrarCobrable(e),
        await sembrarCobrable(e),
        await sembrarCobrable(e),
      ];

      const respuestas = await Promise.all(clientes.map((c) => registro(c.solicitudId, { numeroOperacion: '88001' })));

      sinErroresDelServidor(respuestas);
      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      expect(respuestas.filter((r) => r.status !== 201).map((r) => [r.status, codigoDeRespuesta(r)])).toEqual(
        Array.from({ length: 4 }, () => [409, 'NUMERO_OPERACION_YA_USADO']),
      );
      expect(await leerPagos(e.A.id)).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
    });

    it('un registro de recepción y un comprobante del enlace público a la vez con el mismo número y solicitudes distintas: uno 201 y el otro 409 NUMERO_OPERACION_YA_USADO', async () => {
      const deRecepcion = await sembrarCobrable(e, { claseIds: [e.lunes.id] });
      const delEnlace = await sembrarCobrable(e, { claseIds: [e.miercoles.id] });

      const respuestas = await Promise.all([
        registro(deRecepcion.solicitudId, { numeroOperacion: '99001' }),
        comprobanteDe(ctx, delEnlace, { numeroOperacion: '0099001' }),
      ]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((r) => r.status).sort(), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
      expect(codigoDeRespuesta(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe(
        'NUMERO_OPERACION_YA_USADO',
      );
      expect(await leerPagos(e.A.id)).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
    });
  });
});
