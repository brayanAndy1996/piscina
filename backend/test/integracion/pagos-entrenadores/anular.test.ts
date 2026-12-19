// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_ABIERTA,
  ACCION_CAJA_CERRADA,
  ACCION_CAJA_EGRESO,
  ACCION_CAJA_REABIERTA,
  type AppCaja,
  camposConError,
  cerrarCajaDePrueba,
  codigoDe,
  crearAppCaja,
  crearCajaDePrueba,
  enLima,
  HOY,
  instantaneaDeCaja,
  type Objeto,
  type RespuestaCaja,
  cajaDe,
} from '../../utilidades/caja';
import { conRetencion } from '../../utilidades/inscripciones';
import {
  ANULADO_EN,
  anularPagoSembrado,
  crearEntrenadorDePrueba,
  leerPagoEntrenador,
  leerPagosEntrenadores,
  REGISTRADO_EN,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
} from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_ANULADO,
  ACCION_PAGO_REGISTRADO,
  type Escenario019,
  idDeAnulador,
  instantaneaDe019,
  pagoDe,
  prepararEscenario019,
  rutaAnulacion,
} from '../../utilidades/pagos-entrenadores-api-2';
import { AHORA_PRUEBAS, cookieDeUsuario, leerUsuario } from '../../utilidades/usuarios';

// Criterio 18 (crítico, RN-22, RNF-06; DR-5 y DR-11 de 006): `POST /api/pagos-entrenadores/{id}/anulacion` con `{ motivo }` (`textoVisibleSchema` de 3 a 200,
// en una línea) sobre un pago `CANCELADO` de A responde 200 con `{ pagoEntrenador }`: `estado: 'ANULADO'` y `anulacion: { anuladoPor, anuladoEn, motivo }`, con
// `anulado_en` igual al mayor entre «ahora» y `registrado_en` (DT-20). Registra PAGO_ENTRENADOR_ANULADO (entidad `pago_entrenador`) con `motivo`, `datosAntes:
// { estado: 'CANCELADO' }` y `datosDespues: { estado: 'ANULADO' }`.
//  - Si el pago fue desde caja, no se crea ningún movimiento y la caja no cambia, esté abierta o cerrada.
//  - Anular un pago ya ANULADO responde 200 con la anulación original, sin escribir ni auditar, aunque llegue otro motivo. Dos anulaciones simultáneas dejan
//    una sola auditoría.
//  - Un id de B, uno que no existe y uno que no es UUID: 404 NO_ENCONTRADO, el mismo cuerpo. Un `motivo` inválido responde 400 antes que el 404.
//    Orden: 400 → 401 → 404 → 200.
// Lecturas estrictas elegidas: los pagos se siembran como dueño (`sembrarPagoExterno`, `sembrarPagoDesdeCaja`); «el mismo cuerpo» es el mismo texto de la
// respuesta; `anuladoPor` puede venir como id o como persona (la spec no lo fija); el orden «400 → 401» se prueba con el actor desactivado a mitad de la
// petición (carrera del criterio 7): una petición inválida responde 400 sin esperar la fila del actor, y una válida a un id que no existe responde 401, no 404.

describe('anular un pago a entrenador (criterio 18)', () => {
  let ctx: AppCaja;
  let x: Escenario019;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  const anular = (id: string, cuerpo: unknown, cookie: string = x.cookies.admin) =>
    ctx.http.post(rutaAnulacion(id), cookie, cuerpo);
  const externo = (sobre: Record<string, unknown> = {}) => sembrarPagoExterno(A(), x.e1.id, x.e.adminA.id, sobre);
  const abrirCaja = () => crearCajaDePrueba(A(), x.e.adminA.id, { monto_inicial: '500.00' });
  const MOTIVO = 'Monto equivocado';

  describe('la respuesta, la fila y la auditoría', () => {
    it('criterio 18: un pago externo CANCELADO pasa a ANULADO: 200 con { pagoEntrenador } y anulacion { anuladoPor, anuladoEn, motivo }; el resto del pago no cambia', async () => {
      const sembrado = await externo();
      const antes = await leerPagoEntrenador(A(), sembrado.id);

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toContain('no-store');
      const pago = pagoDe(respuesta);
      expect(pago).toMatchObject({
        id: sembrado.id,
        estado: 'ANULADO',
        origen: 'EXTERNO',
        periodo: '2026-11',
        monto: '1200.00',
        fechaPago: '2026-11-10',
        concepto: 'Sueldo de noviembre',
        movimientoCaja: null,
        entrenador: { id: x.e1.id, nombres: 'Mario', apellidos: 'Castro Vega', activo: true },
        registradoPor: { id: x.e.adminA.id },
      });
      expect(new Date(pago.registradoEn).toISOString()).toBe(antes?.registrado_en);
      expect(pago.anulacion?.motivo).toBe(MOTIVO);
      expect(idDeAnulador(pago.anulacion?.anuladoPor)).toBe(x.e.adminA.id);
      expect(new Date(pago.anulacion?.anuladoEn ?? '').toISOString()).toBe(AHORA_PRUEBAS.toISOString());

      const fila = await leerPagoEntrenador(A(), sembrado.id);
      expect(fila).toMatchObject({
        estado: 'ANULADO',
        anulado_por: x.e.adminA.id,
        anulado_en: AHORA_PRUEBAS.toISOString(),
        motivo_anulacion: MOTIVO,
      });
      expect(fila).toMatchObject({
        id: antes?.id,
        entrenador_id: antes?.entrenador_id,
        periodo: antes?.periodo,
        monto: antes?.monto,
        fecha_pago: antes?.fecha_pago,
        concepto: antes?.concepto,
        origen: antes?.origen,
        movimiento_caja_id: antes?.movimiento_caja_id,
        registrado_por: antes?.registrado_por,
        registrado_en: antes?.registrado_en,
        clave_idempotencia: antes?.clave_idempotencia,
      });
    });

    it('criterio 18: registra una sola auditoría PAGO_ENTRENADOR_ANULADO (entidad pago_entrenador, actor USUARIO) con el motivo, datosAntes { estado: "CANCELADO" } y datosDespues { estado: "ANULADO" }', async () => {
      const sembrado = await externo();

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_PAGO_ANULADO);
      expect(filas).toHaveLength(1);
      expect(filas[0]?.entidad).toBe('pago_entrenador');
      expect(filas[0]?.entidad_id).toBe(sembrado.id);
      expect(filas[0]?.actor_tipo).toBe('USUARIO');
      expect(filas[0]?.actor_id).toBe(x.e.adminA.id);
      expect(filas[0]?.motivo).toBe(MOTIVO);
      expect(filas[0]?.datos_antes).toEqual({ estado: 'CANCELADO' });
      expect(filas[0]?.datos_despues).toEqual({ estado: 'ANULADO' });
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO), 'anular no vuelve a registrar').toHaveLength(
        0,
      );
      expect(await leerAuditoriaDeAcademia(x.e.B.id)).toEqual([]);
    });

    it.each([
      [
        '«ahora» es anterior a registrado_en (09:00 de Lima, el pago se registró a las 10:00): anulado_en es registrado_en',
        '09:00',
        REGISTRADO_EN,
      ],
      ['«ahora» es posterior a registrado_en (12:00 de Lima): anulado_en es «ahora»', '12:00', ANULADO_EN],
    ])('criterio 18 (DT-20): %s', async (_nombre, hora, esperado) => {
      const sembrado = await externo();
      const ahora = enLima(HOY, hora);
      ctx.reloj.fijar(ahora);

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO }, cookieDeUsuario(x.e.adminA, ahora));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(new Date(pagoDe(respuesta).anulacion?.anuladoEn ?? '').toISOString()).toBe(esperado.toISOString());
      expect((await leerPagoEntrenador(A(), sembrado.id))?.anulado_en).toBe(esperado.toISOString());
    });

    it.each([
      ['abc', 'abc'],
      ['de 200 caracteres', 'a'.repeat(200)],
      ['con espacios alrededor', '  Monto equivocado  '],
    ])('criterio 18: un motivo %s se acepta', async (_nombre, motivo) => {
      const sembrado = await externo();

      const respuesta = await anular(sembrado.id, { motivo });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDe(respuesta).estado).toBe('ANULADO');
    });

    it('criterio 18: anular un pago no cambia los demás pagos del entrenador', async () => {
      const uno = await externo({ concepto: 'Primera quincena' });
      const otro = await externo({ concepto: 'Segunda quincena', periodo: '2026-10-01', fecha_pago: '2026-10-31' });

      const respuesta = await anular(uno.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerPagoEntrenador(A(), otro.id))?.estado).toBe('CANCELADO');
      expect((await leerPagoEntrenador(A(), uno.id))?.estado).toBe('ANULADO');
    });
  });

  describe('la caja no cambia (DR-5 y DR-11 de 006)', () => {
    it('criterio 18: anular un pago desde caja con la caja abierta no crea ningún movimiento ni cambia la caja, su resumen ni su auditoría', async () => {
      const caja = await abrirCaja();
      const sembrado = await sembrarPagoDesdeCaja(A(), x.e1.id, x.e.adminA.id, caja);
      const cajaAntes = await instantaneaDeCaja(A());
      const actualAntes = await ctx.http.get('/api/cajas/actual', x.cookies.admin);
      expect(cajaDe(actualAntes).resumen.esperado.efectivo).toBe('200.00');
      const auditoriaDeCajaAntes = await auditoriasDeLaCaja();

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDe(respuesta).estado).toBe('ANULADO');
      expect(pagoDe(respuesta).origen).toBe('DESDE_CAJA');
      expect(pagoDe(respuesta).movimientoCaja).toEqual({ cajaId: caja.id, fecha: HOY, numero: 1 });
      expect(await instantaneaDeCaja(A()), 'cajas, movimientos y cierres no cambian').toBe(cajaAntes);
      const actualDespues = await ctx.http.get('/api/cajas/actual', x.cookies.admin);
      expect(actualDespues.texto, 'el resumen de la caja del día no cambia').toBe(actualAntes.texto);
      expect(await auditoriasDeLaCaja()).toEqual(auditoriaDeCajaAntes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_ANULADO)).toHaveLength(1);
    });

    it('criterio 18: anular un pago desde caja con la caja ya cerrada tampoco cambia la caja, ni su cierre', async () => {
      const caja = await abrirCaja();
      const sembrado = await sembrarPagoDesdeCaja(A(), x.e1.id, x.e.adminA.id, caja);
      await cerrarCajaDePrueba(A(), caja.id, x.e.adminA.id);
      const cajaAntes = await instantaneaDeCaja(A());
      const auditoriaDeCajaAntes = await auditoriasDeLaCaja();

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDe(respuesta).estado).toBe('ANULADO');
      expect(await instantaneaDeCaja(A()), 'la caja cerrada, sus movimientos y su cierre no cambian').toBe(cajaAntes);
      expect(await auditoriasDeLaCaja()).toEqual(auditoriaDeCajaAntes);
    });

    it('criterio 18: anular un pago externo no toca la caja de hoy, esté abierta o no', async () => {
      await abrirCaja();
      const sembrado = await externo();
      const cajaAntes = await instantaneaDeCaja(A());

      const respuesta = await anular(sembrado.id, { motivo: MOTIVO });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await instantaneaDeCaja(A())).toBe(cajaAntes);
    });

    /** Las filas de auditoría de la caja (apertura, egreso, cierre y reapertura). */
    async function auditoriasDeLaCaja() {
      const acciones = [ACCION_CAJA_ABIERTA, ACCION_CAJA_CERRADA, ACCION_CAJA_REABIERTA, ACCION_CAJA_EGRESO];
      const filas = [];
      for (const accion of acciones) filas.push(...(await leerAuditoriaDeAcademia(A(), accion)));
      return filas;
    }
  });

  describe('anular dos veces', () => {
    it('criterio 18: anular un pago ya ANULADO responde 200 con la anulación original aunque llegue otro motivo (y de otro administrador), sin escribir ni auditar', async () => {
      const sembrado = await externo();
      const primera = await anular(sembrado.id, { motivo: 'Primer motivo' });
      expect(primera.status, primera.texto).toBe(200);
      const antes = await instantaneaDe019(A());

      const segunda = await anular(sembrado.id, { motivo: 'Otro motivo distinto' }, x.cookies.admin2);

      expect(segunda.status, segunda.texto).toBe(200);
      expect(pagoDe(segunda)).toEqual(pagoDe(primera));
      expect(pagoDe(segunda).anulacion?.motivo).toBe('Primer motivo');
      expect(idDeAnulador(pagoDe(segunda).anulacion?.anuladoPor)).toBe(x.e.adminA.id);
      expect(await instantaneaDe019(A())).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_ANULADO)).toHaveLength(1);
    });

    it('criterio 18: un pago sembrado ya ANULADO también responde 200 con la anulación guardada, sin escribir ni auditar', async () => {
      const sembrado = await externo();
      await anularPagoSembrado(A(), sembrado.id, x.e.adminA2.id, 'Anulado antes');
      const antes = await instantaneaDe019(A());

      const respuesta = await anular(sembrado.id, { motivo: 'Otro motivo' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDe(respuesta).estado).toBe('ANULADO');
      expect(pagoDe(respuesta).anulacion?.motivo).toBe('Anulado antes');
      expect(idDeAnulador(pagoDe(respuesta).anulacion?.anuladoPor)).toBe(x.e.adminA2.id);
      expect(await instantaneaDe019(A())).toBe(antes);
    });

    it.each([
      ['dos administradores', 'admin', 'admin2'],
      ['el mismo administrador', 'admin', 'admin'],
    ] as const)(
      'criterio 18: dos anulaciones simultáneas de %s dejan una sola auditoría: las dos responden 200 con la misma anulación',
      async (_nombre, primero, segundo) => {
        const sembrado = await externo();
        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: async (retenedor) => {
            await retenedor.consultar(
              'SELECT id FROM pagos_entrenadores WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
              [A(), sembrado.id],
            );
          },
          enviar: [
            () => anular(sembrado.id, { motivo: 'Primer motivo' }, x.cookies[primero]),
            () => anular(sembrado.id, { motivo: 'Segundo motivo' }, x.cookies[segundo]),
          ],
          liberar: 'ROLLBACK',
          enOrden: true,
        });

        expect(todasEsperaron, 'las dos anulaciones no quedaron esperando la fila del pago').toBe(true);
        const texto = resultados.map((r) => `${r.status} ${r.texto}`).join(' | ');
        expect(
          resultados.map((r) => r.status),
          texto,
        ).toEqual([200, 200]);
        const [una, otra] = resultados as [RespuestaCaja, RespuestaCaja];
        expect(pagoDe(una).anulacion, 'la misma anulación en las dos respuestas').toEqual(pagoDe(otra).anulacion);
        expect(['Primer motivo', 'Segundo motivo']).toContain(pagoDe(una).anulacion?.motivo);
        const fila = await leerPagoEntrenador(A(), sembrado.id);
        expect(fila?.estado).toBe('ANULADO');
        expect(fila?.motivo_anulacion).toBe(pagoDe(una).anulacion?.motivo);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_ANULADO)).toHaveLength(1);
      },
    );
  });

  describe('un id que no es de A: 404 NO_ENCONTRADO con el mismo cuerpo', () => {
    it('criterio 18: el id de un pago de B, uno que no existe y uno que no es UUID responden 404 NO_ENCONTRADO con el mismo cuerpo, sin escribir ni auditar; el pago de B sigue CANCELADO', async () => {
      const entrenadorB = await crearEntrenadorDePrueba(x.e.B.id, { nombres: 'Bruno', apellidos: 'Bravo Soto' });
      const deB = await sembrarPagoExterno(x.e.B.id, entrenadorB.id, x.e.adminB.id);
      const antesA = await instantaneaDe019(A());
      const antesB = await instantaneaDe019(x.e.B.id);

      const inexistente = await anular(randomUUID(), { motivo: MOTIVO });
      const noEsUuid = await anular('no-es-uuid', { motivo: MOTIVO });
      const ajeno = await anular(deB.id, { motivo: MOTIVO });

      for (const respuesta of [inexistente, noEsUuid, ajeno]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(noEsUuid.texto).toBe(inexistente.texto);
      expect(ajeno.texto).toBe(inexistente.texto);
      expect(ajeno.texto).not.toContain(deB.id);
      expect(await instantaneaDe019(A())).toBe(antesA);
      expect(await instantaneaDe019(x.e.B.id)).toBe(antesB);
      expect((await leerPagoEntrenador(x.e.B.id, deB.id))?.estado).toBe('CANCELADO');
    });
  });

  describe('un motivo inválido responde 400 antes que el 404', () => {
    const INVALIDOS: [string, unknown][] = [
      ['vacío', ''],
      ['solo espacios', '   '],
      ['de 2 caracteres', 'ab'],
      ['de 2 caracteres recortado', '  ab  '],
      ['de 201 caracteres', 'a'.repeat(201)],
      ['con un salto de línea', 'Monto\nequivocado'],
      ['con U+202E', 'Monto ‮equivocado'],
      ['con U+2028 en medio', 'Monto equivocado'],
      ['solo U+200B', '​​​'],
      ['un número', 5],
      ['nulo', null],
    ];

    it.each(INVALIDOS)(
      'criterio 18: un motivo %s responde 400 SOLICITUD_INVALIDA en motivo con un id real, uno de B, uno que no existe y uno que no es UUID; sin escribir ni auditar',
      async (_nombre, motivo) => {
        const real = await externo();
        const entrenadorB = await crearEntrenadorDePrueba(x.e.B.id);
        const deB = await sembrarPagoExterno(x.e.B.id, entrenadorB.id, x.e.adminB.id);
        const antesA = await instantaneaDe019(A());
        const antesB = await instantaneaDe019(x.e.B.id);

        for (const id of [real.id, deB.id, randomUUID(), 'no-es-uuid']) {
          const respuesta = await anular(id, { motivo });

          expect(respuesta.status, `${id}: ${respuesta.texto}`).toBe(400);
          expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
          expect(camposConError(respuesta)).toContain('motivo');
        }
        expect(await instantaneaDe019(A())).toBe(antesA);
        expect(await instantaneaDe019(x.e.B.id)).toBe(antesB);
      },
    );

    it.each([
      ['un cuerpo sin motivo', {}],
      ['un cuerpo con un campo de más', { motivo: MOTIVO, estado: 'ANULADO' }],
      ['un cuerpo con anuladoPor', { motivo: MOTIVO, anuladoPor: randomUUID() }],
    ] as [string, Objeto][])(
      'criterio 18: %s responde 400 SOLICITUD_INVALIDA sin escribir ni auditar',
      async (_nombre, cuerpo) => {
        const real = await externo();
        const antes = await instantaneaDe019(A());

        const respuesta = await anular(real.id, cuerpo);

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        expect(await instantaneaDe019(A())).toBe(antes);
        expect((await leerPagoEntrenador(A(), real.id))?.estado).toBe('CANCELADO');
      },
    );
  });

  describe('el orden 400 → 401 → 404 → 200', () => {
    it('criterio 18: el 400 va antes que el 401: con el administrador desactivado a mitad de la petición, un motivo inválido responde 400 sin esperar la fila del actor', async () => {
      const sembrado = await externo();

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: A(),
        actorId: x.e.adminA.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => anular(sembrado.id, { motivo: 'ab' }),
      });

      expect([resultado.status, codigoDe(resultado)], resultado.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(esperoElBloqueo, 'el 400 sale antes de la transacción: no espera la fila del actor').toBe(false);
      expect((await leerPagoEntrenador(A(), sembrado.id))?.estado).toBe('CANCELADO');
    });

    it('criterio 18: el 401 va antes que el 404: con el administrador desactivado a mitad de la petición, una anulación válida de un id que no existe responde 401 NO_AUTENTICADO', async () => {
      const antes = await instantaneaDe019(A());

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: A(),
        actorId: x.e.adminA.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => anular(randomUUID(), { motivo: MOTIVO }),
      });

      expect(esperoElBloqueo, 'la petición debía quedar esperando la fila del actor').toBe(true);
      expect([resultado.status, codigoDe(resultado)], resultado.texto).toEqual([401, 'NO_AUTENTICADO']);
      expect((await leerUsuario(A(), x.e.adminA.id))?.estado).toBe('INACTIVO');
      expect(await instantaneaDe019(A())).toBe(antes);
    });

    it('criterio 18: el 404 va antes que el 200: un id que no existe responde 404 aunque exista otro pago anulable, y el pago real responde 200', async () => {
      const real = await externo();

      const inexistente = await anular(randomUUID(), { motivo: MOTIVO });
      const existente = await anular(real.id, { motivo: MOTIVO });

      expect(inexistente.status, inexistente.texto).toBe(404);
      expect(existente.status, existente.texto).toBe(200);
      expect(await leerPagosEntrenadores(A())).toHaveLength(1);
    });
  });
});
