// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterios 17 y 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el egreso y el pago desde caja son de la caja de quien los hace (el administrador que paga), así que la caja de las pruebas la abre y la
// cierra el administrador y los ingresos sembrados los registra él. Lo demás no cambia.
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): los egresos de las interfaces van de diez en diez céntimos, así que "100.01" pasa a "100.10". El borde del efectivo disponible se sigue probando.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDeErrorDeBase } from '../../../src/infraestructura/prisma';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_EGRESO,
  AYER,
  type AppCaja,
  type CajaDePrueba,
  cerrarCajaDePrueba,
  codigoDe,
  codigoDeError,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearIngresoDePrueba,
  cuerpoCierre,
  cuerpoEgreso,
  decimal,
  detallesDeError,
  estadoDeError,
  HOY,
  ingresoDeEjemplo,
  intentar,
  type IngresoEnCajaPrueba,
  leerMovimientos,
  mensajeDeError,
  movimientoDe,
  retenerCaja,
  rutaCaja,
  totalesDeCaja,
} from '../../utilidades/caja';
import { conRetencion } from '../../utilidades/inscripciones';
import { DESCRIPCION_DEL_EGRESO, leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  type EgresoEnCaja019,
  cargarModuloCaja019,
  type Escenario019,
  insertarPagoDelEgreso,
  instantaneaDe019,
  type ModuloCaja019,
  prepararEscenario019,
} from '../../utilidades/pagos-entrenadores-api-2';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 16 (crítico, RN-17, RN-35; amplía los criterios 24 y 48 de 006): las interfaces de `backend/src/modulos/caja/movimientos.ts`, reexportadas en
// `caja/index.ts`, se llaman dentro de `conAcademia`, con el reloj fijo y la caja de hoy abierta (como el criterio 48 d de 006). Las funciones se cargan con
// importación dinámica: antes de implementarlas fallan con un mensaje claro de «falta la funcionalidad».
//  a) `registrarEgresoEnCaja` acepta `concepto` opcional, `'EGRESO_MENOR'` (por omisión) o `'PAGO_ENTRENADOR'`; otro valor lanza `RangeError` antes de tocar la
//     base. La clave repetida compara también el concepto: la misma clave con otro concepto responde 409 CLAVE_YA_USADA. La auditoría CAJA_EGRESO_REGISTRADO
//     no cambia de forma.
//  b) `registrarEgresoEnCajaAbierta(tx, egreso, ahora)` (el egreso sin `cajaId`) bloquea la caja ABIERTA de `tx.academiaId` con `FOR UPDATE`, como
//     `registrarIngresoEnCaja`: si no hay, lanza 409 SIN_CAJA_ABIERTA; si la hay, sigue como `registrarEgresoEnCaja` con esa caja (CAJA_DE_OTRO_DIA,
//     EFECTIVO_INSUFICIENTE). Si un cierre confirma mientras espera, ve que no hay caja abierta.
//  c) `registrarIngresoEnCaja` con `concepto: 'PAGO_ENTRENADOR'` lanza `RangeError` sin tocar la base.
//  d) `POST /api/cajas/{id}/egresos` sigue creando solo EGRESO_MENOR: un cuerpo con `concepto` sigue respondiendo 400.
// Lecturas estrictas elegidas: un egreso `PAGO_ENTRENADOR` solo se confirma con su pago en la misma transacción (criterio 3 b), así que las pruebas que lo
// insertan inscriben también el pago (`insertarPagoDelEgreso`), como lo hará el servicio; el mensaje de `SIN_CAJA_ABIERTA` de la interfaz no se fija aquí
// (la spec lo fija para la ruta, criterio 13 a); no se fija el orden entre `SIN_CAJA_ABIERTA` y la validación de las entradas cuando no hay caja abierta.

const ZONA_ORIGINAL = process.env['TZ'];

interface Resultado {
  nombre: string;
  status: number;
  codigo: string | undefined;
}

describe('interfaz de la caja para la 019 (criterio 16)', () => {
  let ctx: AppCaja;
  let x: Escenario019;
  let modulo: ModuloCaja019;
  let caja: CajaDePrueba | undefined;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'UTC';
    caja = undefined;
    x = await prepararEscenario019(ctx);
    modulo = await cargarModuloCaja019();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => x.e.A.id;
  const conCaja = async (sobre: Record<string, unknown> = {}): Promise<CajaDePrueba> => {
    caja = await crearCajaDePrueba(A(), x.e.adminA.id, { monto_inicial: '500.00', ...sobre });
    return caja;
  };
  /** La caja que abrió la prueba (falla si no abrió ninguna). */
  const laCaja = (): CajaDePrueba => {
    if (!caja) throw new Error('la prueba no abrió ninguna caja');
    return caja;
  };

  const egresoDe = (sobre: Record<string, unknown> = {}): EgresoEnCaja019 => ({
    cajaId: caja?.id ?? randomUUID(),
    claveIdempotencia: randomUUID(),
    descripcion: DESCRIPCION_DEL_EGRESO,
    monto: decimal('300'),
    comprobante: null,
    usuarioId: x.e.adminA.id,
    ip: null,
    ...sobre,
  });
  /** El egreso sin la clave `concepto` (la forma de quien no lo manda). */
  const sinConcepto = (egreso: EgresoEnCaja019): EgresoEnCaja019 => {
    const copia: Partial<EgresoEnCaja019> = { ...egreso };
    delete copia.concepto;
    return copia as EgresoEnCaja019;
  };

  /**
   * `registrarEgresoEnCaja` dentro de `conAcademia` y, si el concepto es `PAGO_ENTRENADOR` y el egreso es nuevo, el pago que lo apunta en la misma
   * transacción (la base lo exige al confirmar).
   */
  async function egresar(
    egreso: EgresoEnCaja019,
    ahora: Date = AHORA_PRUEBAS,
    cajaDelPago: Pick<CajaDePrueba, 'fecha'> = { fecha: caja?.fecha ?? HOY },
  ) {
    const baseDatos = await ctx.baseDatos();
    return intentar(
      baseDatos.conAcademia(A(), async (tx) => {
        const registrado = await modulo.registrarEgresoEnCaja(tx, egreso, ahora);
        if (egreso.concepto === 'PAGO_ENTRENADOR' && !registrado.repetido) {
          await insertarPagoDelEgreso(tx, {
            entrenadorId: x.e1.id,
            registradoPor: egreso.usuarioId,
            movimiento: registrado,
            claveDelEgreso: egreso.claveIdempotencia,
            caja: cajaDelPago,
            monto: egreso.monto.toFixed(2),
          });
        }
        return registrado;
      }),
    );
  }
  /** Lo mismo con `registrarEgresoEnCajaAbierta` (sin `cajaId`). */
  async function egresarEnLaAbierta(
    egreso: Omit<EgresoEnCaja019, 'cajaId'>,
    ahora: Date = AHORA_PRUEBAS,
    fechaDelPago: string = caja?.fecha ?? HOY,
  ) {
    const baseDatos = await ctx.baseDatos();
    return intentar(
      baseDatos.conAcademia(A(), async (tx) => {
        const registrado = await modulo.registrarEgresoEnCajaAbierta(tx, egreso, ahora);
        if (egreso.concepto === 'PAGO_ENTRENADOR' && !registrado.repetido) {
          await insertarPagoDelEgreso(tx, {
            entrenadorId: x.e1.id,
            registradoPor: egreso.usuarioId,
            movimiento: registrado,
            claveDelEgreso: egreso.claveIdempotencia,
            caja: { fecha: fechaDelPago },
            monto: egreso.monto.toFixed(2),
          });
        }
        return registrado;
      }),
    );
  }
  const sinCajaId = (egreso: EgresoEnCaja019): Omit<EgresoEnCaja019, 'cajaId'> => {
    const copia: Partial<EgresoEnCaja019> = { ...egreso };
    delete copia.cajaId;
    return copia as Omit<EgresoEnCaja019, 'cajaId'>;
  };

  /** Todo lo que cambiaría una llamada rechazada: movimientos, pagos y auditoría de la academia. */
  const filas = () => instantaneaDe019(A());

  /** La llamada lanza un `RangeError` (no un `ErrorNegocio` ni un error de PostgreSQL) y no cambia nada. */
  async function exigirRangeError(
    llamada: () => Promise<{ ok: true; valor: unknown } | { ok: false; error: unknown }>,
  ): Promise<void> {
    const antes = await filas();

    const resultado = await llamada();

    expect(resultado.ok, 'la interfaz aceptó una entrada inválida').toBe(false);
    if (!resultado.ok) {
      expect(resultado.error, String(resultado.error)).toBeInstanceOf(RangeError);
      expect(codigoDeError(resultado.error), 'no debe ser un ErrorNegocio').toBeUndefined();
      expect(codigoDeErrorDeBase(resultado.error), 'no debe ser un error de PostgreSQL').toBeNull();
    }
    expect(await filas()).toBe(antes);
  }

  // -------------------------------------------------------------------------------------------------------------------
  describe('a) registrarEgresoEnCaja con concepto', () => {
    it.each([
      ['sin concepto', undefined],
      ['con "EGRESO_MENOR"', 'EGRESO_MENOR'],
    ])(
      'criterio 16 a: %s el egreso es un EGRESO_MENOR (el concepto por omisión) y devuelve { id, cajaId, numero, registradoEn, repetido: false }',
      async (_nombre, concepto) => {
        await conCaja();
        const base = egresoDe({ descripcion: 'Compra de útiles', monto: decimal('20') });
        const egreso = concepto === undefined ? sinConcepto(base) : { ...base, concepto };

        const resultado = await egresar(egreso);

        expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
        if (!resultado.ok) return;
        const filasDelEgreso = await leerMovimientos(A());
        expect(filasDelEgreso).toHaveLength(1);
        expect(filasDelEgreso[0]).toMatchObject({
          tipo: 'EGRESO',
          concepto: 'EGRESO_MENOR',
          metodo: 'EFECTIVO',
          monto: '20.00',
          numero: 1,
        });
        expect(resultado.valor).toMatchObject({
          id: filasDelEgreso[0]?.id,
          cajaId: laCaja().id,
          numero: 1,
          repetido: false,
        });
        expect(await leerPagosEntrenadores(A())).toHaveLength(0);
      },
    );

    it('criterio 16 a: con "PAGO_ENTRENADOR" (y su pago en la misma transacción) inserta un EGRESO PAGO_ENTRENADOR en efectivo con la descripción, la clave y el usuario, y devuelve { id, cajaId, numero, registradoEn, repetido: false }', async () => {
      await conCaja();
      const egreso = egresoDe({ concepto: 'PAGO_ENTRENADOR', ip: '203.0.113.9' });

      const resultado = await egresar(egreso);

      expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
      if (!resultado.ok) return;
      const movimientos = await leerMovimientos(A());
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        id: resultado.valor.id,
        caja_id: laCaja().id,
        numero: 1,
        tipo: 'EGRESO',
        concepto: 'PAGO_ENTRENADOR',
        metodo: 'EFECTIVO',
        monto: '300.00',
        descripcion: DESCRIPCION_DEL_EGRESO,
        comprobante: null,
        alumno_id: null,
        pago_id: null,
        registrado_por: x.e.adminA.id,
        clave_idempotencia: egreso.claveIdempotencia,
      });
      expect(movimientos[0]?.registrado_en.getTime()).toBe(AHORA_PRUEBAS.getTime());
      expect(resultado.valor).toMatchObject({
        id: movimientos[0]?.id,
        cajaId: laCaja().id,
        numero: 1,
        repetido: false,
      });
      expect(resultado.valor.registradoEn.getTime()).toBe(AHORA_PRUEBAS.getTime());
      const pagos = await leerPagosEntrenadores(A());
      expect(pagos).toHaveLength(1);
      expect(pagos[0]?.movimiento_caja_id).toBe(resultado.valor.id);
    });

    it('criterio 16 a: la auditoría CAJA_EGRESO_REGISTRADO del egreso de un pago no cambia de forma: { cajaId, numero, descripcion, monto, comprobante }, con la IP recibida', async () => {
      await conCaja();
      const egreso = egresoDe({ concepto: 'PAGO_ENTRENADOR', ip: '203.0.113.9' });

      const resultado = await egresar(egreso);

      expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
      if (!resultado.ok) return;
      const auditorias = await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO);
      expect(auditorias).toHaveLength(1);
      expect(auditorias[0]?.entidad).toBe('movimiento_caja');
      expect(auditorias[0]?.entidad_id).toBe(resultado.valor.id);
      expect(auditorias[0]?.actor_tipo).toBe('USUARIO');
      expect(auditorias[0]?.actor_id).toBe(x.e.adminA.id);
      expect(auditorias[0]?.ip).toBe('203.0.113.9');
      expect(auditorias[0]?.datos_despues).toEqual({
        cajaId: laCaja().id,
        numero: 1,
        descripcion: DESCRIPCION_DEL_EGRESO,
        monto: '300.00',
        comprobante: null,
      });
    });

    it.each([
      ['"INSCRIPCION"', 'INSCRIPCION'],
      ['"MENSUALIDAD"', 'MENSUALIDAD'],
      ['"CLASE_PARTICULAR"', 'CLASE_PARTICULAR'],
      ['"OTRO"', 'OTRO'],
      ['en minúsculas', 'pago_entrenador'],
      ['con un espacio al inicio', ' PAGO_ENTRENADOR'],
      ['vacío', ''],
      ['un número', 5],
    ])(
      'criterio 16 a: un concepto %s lanza un RangeError y no escribe nada (ni movimiento, ni pago, ni auditoría)',
      async (_nombre, concepto) => {
        await conCaja();

        await exigirRangeError(() => egresar(egresoDe({ concepto })));
      },
    );

    it('criterio 16 a: el concepto inválido se rechaza antes de tocar la base: con un cajaId que no existe lanza RangeError y no NO_ENCONTRADO', async () => {
      await conCaja();

      await exigirRangeError(() => egresar(egresoDe({ cajaId: randomUUID(), concepto: 'OTRO' })));
    });

    it('criterio 16 a: la misma clave y los mismos datos con otro concepto: un EGRESO_MENOR registrado y después PAGO_ENTRENADOR con la clave responde 409 CLAVE_YA_USADA y no escribe', async () => {
      await conCaja();
      const menor = egresoDe({
        descripcion: 'Pago a entrenador: Mario Castro Vega (11/2026)',
        concepto: 'EGRESO_MENOR',
      });
      expect((await egresar(menor)).ok).toBe(true);
      const antes = await filas();

      const resultado = await egresar({ ...menor, concepto: 'PAGO_ENTRENADOR' });

      expect(resultado.ok).toBe(false);
      if (!resultado.ok) {
        expect(codigoDeError(resultado.error)).toBe('CLAVE_YA_USADA');
        expect(estadoDeError(resultado.error)).toBe(409);
      }
      expect(await filas()).toBe(antes);
    });

    it.each([
      ['con "EGRESO_MENOR"', 'EGRESO_MENOR'],
      ['sin concepto (el de omisión)', undefined],
    ])(
      'criterio 16 a: un PAGO_ENTRENADOR registrado y después un egreso %s con la misma clave y los mismos datos responde 409 CLAVE_YA_USADA y no escribe',
      async (_nombre, concepto) => {
        await conCaja();
        const delPago = egresoDe({ concepto: 'PAGO_ENTRENADOR' });
        expect((await egresar(delPago)).ok).toBe(true);
        const antes = await filas();

        const otro = concepto === undefined ? sinConcepto(delPago) : { ...delPago, concepto };
        const resultado = await egresar(otro);

        expect(resultado.ok).toBe(false);
        if (!resultado.ok) expect(codigoDeError(resultado.error)).toBe('CLAVE_YA_USADA');
        expect(await filas()).toBe(antes);
      },
    );

    it('criterio 16 a: la misma clave, el mismo concepto PAGO_ENTRENADOR y los mismos datos devuelven el mismo movimiento con repetido: true, sin insertar otro movimiento, otro pago ni otra auditoría', async () => {
      await conCaja();
      const egreso = egresoDe({ concepto: 'PAGO_ENTRENADOR' });
      const primero = await egresar(egreso);
      expect(primero.ok, JSON.stringify(primero)).toBe(true);
      if (!primero.ok) return;
      const antes = await filas();

      const repetido = await egresar({ ...egreso, monto: decimal('300.00') });

      expect(repetido.ok, JSON.stringify(repetido)).toBe(true);
      if (!repetido.ok) return;
      expect(repetido.valor).toMatchObject({ id: primero.valor.id, numero: 1, repetido: true });
      expect(await filas()).toBe(antes);
    });

    it('criterio 16 a: con "EGRESO_MENOR" explícito y sin concepto es el mismo egreso: la segunda llamada con la misma clave devuelve repetido: true', async () => {
      await conCaja();
      const base = egresoDe({ descripcion: 'Compra de útiles', monto: decimal('20') });
      const primero = await egresar(sinConcepto(base));
      expect(primero.ok).toBe(true);

      const repetido = await egresar({ ...base, concepto: 'EGRESO_MENOR' });

      expect(repetido.ok, JSON.stringify(repetido)).toBe(true);
      if (repetido.ok) expect(repetido.valor.repetido).toBe(true);
      expect(await leerMovimientos(A())).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  describe('b) registrarEgresoEnCajaAbierta', () => {
    describe('la caja abierta de la academia', () => {
      it('criterio 16 b: sin ninguna caja lanza 409 SIN_CAJA_ABIERTA y no escribe', async () => {
        const antes = await filas();

        const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe({ cajaId: randomUUID() })));

        expect(resultado.ok).toBe(false);
        if (resultado.ok) return;
        expect(codigoDeError(resultado.error)).toBe('SIN_CAJA_ABIERTA');
        expect(estadoDeError(resultado.error)).toBe(409);
        expect(typeof mensajeDeError(resultado.error)).toBe('string');
        expect(await filas()).toBe(antes);
      });

      it('criterio 16 b: con la caja de hoy ya cerrada lanza SIN_CAJA_ABIERTA y no escribe', async () => {
        const cerrada = await conCaja();
        await cerrarCajaDePrueba(A(), cerrada.id, x.e.adminA.id);
        const antes = await filas();

        const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe()));

        expect(resultado.ok).toBe(false);
        if (!resultado.ok) expect(codigoDeError(resultado.error)).toBe('SIN_CAJA_ABIERTA');
        expect(await filas()).toBe(antes);
      });

      it('criterio 16 b: la caja abierta de otra academia no cuenta: A sin caja y B con una abierta lanza SIN_CAJA_ABIERTA en A y no escribe en B', async () => {
        const cajaB = await crearCajaDePrueba(x.e.B.id, x.e.secretariaB.id, { monto_inicial: '500.00' });
        const antesB = await instantaneaDe019(x.e.B.id);

        const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe({ cajaId: cajaB.id })));

        expect(resultado.ok).toBe(false);
        if (!resultado.ok) expect(codigoDeError(resultado.error)).toBe('SIN_CAJA_ABIERTA');
        expect(await instantaneaDe019(x.e.B.id)).toBe(antesB);
      });

      it('criterio 16 b: registra el egreso en la caja abierta de la academia, sin que quien llama diga cuál: devuelve { id, cajaId, numero, registradoEn, repetido: false } y audita CAJA_EGRESO_REGISTRADO con esa caja', async () => {
        await conCaja();
        const otraAbiertaDeB = await crearCajaDePrueba(x.e.B.id, x.e.secretariaB.id, { monto_inicial: '900.00' });

        const resultado = await egresarEnLaAbierta(
          sinCajaId(egresoDe({ descripcion: 'Compra de útiles', monto: decimal('20'), ip: '203.0.113.9' })),
        );

        expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
        if (!resultado.ok) return;
        const filasDeA = await leerMovimientos(A());
        expect(filasDeA).toHaveLength(1);
        expect(filasDeA[0]).toMatchObject({
          caja_id: laCaja().id,
          numero: 1,
          tipo: 'EGRESO',
          concepto: 'EGRESO_MENOR',
          metodo: 'EFECTIVO',
          monto: '20.00',
        });
        expect(resultado.valor).toMatchObject({ id: filasDeA[0]?.id, cajaId: laCaja().id, numero: 1, repetido: false });
        expect(await leerMovimientos(x.e.B.id), 'nada en la caja de B').toHaveLength(0);
        expect(otraAbiertaDeB.id).not.toBe(laCaja().id);
        const auditorias = await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO);
        expect(auditorias).toHaveLength(1);
        expect(auditorias[0]?.entidad_id).toBe(resultado.valor.id);
        expect(auditorias[0]?.datos_despues).toMatchObject({ cajaId: laCaja().id, numero: 1, monto: '20.00' });
      });

      it('criterio 16 b: el número es el siguiente de la caja, también después de otros movimientos', async () => {
        await conCaja();
        expect((await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('10') })))).ok).toBe(true);

        const segundo = await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('10') })));

        expect(segundo.ok && segundo.valor.numero).toBe(2);
      });

      it('criterio 16 b: con "PAGO_ENTRENADOR" (y su pago en la misma transacción) inserta el egreso del pago en la caja abierta', async () => {
        await conCaja();
        const egreso = egresoDe({ concepto: 'PAGO_ENTRENADOR' });

        const resultado = await egresarEnLaAbierta(sinCajaId(egreso));

        expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
        if (!resultado.ok) return;
        const movimientos = await leerMovimientos(A());
        expect(movimientos).toHaveLength(1);
        expect(movimientos[0]).toMatchObject({
          caja_id: laCaja().id,
          concepto: 'PAGO_ENTRENADOR',
          metodo: 'EFECTIVO',
          monto: '300.00',
          clave_idempotencia: egreso.claveIdempotencia,
        });
        expect((await leerPagosEntrenadores(A()))[0]?.movimiento_caja_id).toBe(resultado.valor.id);
      });

      it('criterio 16 b: la misma clave y los mismos datos devuelven el mismo egreso con repetido: true y no escriben; con otro concepto, 409 CLAVE_YA_USADA', async () => {
        await conCaja();
        const egreso = sinCajaId(egresoDe({ concepto: 'PAGO_ENTRENADOR' }));
        const primero = await egresarEnLaAbierta(egreso);
        expect(primero.ok, JSON.stringify(primero)).toBe(true);
        if (!primero.ok) return;
        const antes = await filas();

        const repetido = await egresarEnLaAbierta(egreso);
        const otroConcepto = await egresarEnLaAbierta({ ...egreso, concepto: 'EGRESO_MENOR' });

        expect(repetido.ok, JSON.stringify(repetido)).toBe(true);
        if (repetido.ok) expect(repetido.valor).toMatchObject({ id: primero.valor.id, numero: 1, repetido: true });
        expect(otroConcepto.ok).toBe(false);
        if (!otroConcepto.ok) expect(codigoDeError(otroConcepto.error)).toBe('CLAVE_YA_USADA');
        expect(await filas()).toBe(antes);
      });

      it('criterio 16 b: un concepto inválido, con la caja abierta, lanza RangeError y no escribe nada', async () => {
        await conCaja();

        await exigirRangeError(() => egresarEnLaAbierta(sinCajaId(egresoDe({ concepto: 'OTRO' }))));
      });
    });

    describe('bloquea la caja abierta con FOR UPDATE', () => {
      it('criterio 16 b: mientras la prueba retiene la fila de la caja, el egreso espera y, al soltarla, se registra', async () => {
        await conCaja();
        const retenedor = await abrirRetenedor(A());
        try {
          await retenerCaja(A(), laCaja().id)(retenedor);
          const pendiente = egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('20') })));
          const observada = observar(pendiente);

          const espero = await esperarEspera(
            async () => (await retenedor.sesionesEsperando()) >= 1,
            [observada],
            'el egreso ni respondió ni quedó esperando la fila de la caja.',
          );
          expect(espero, 'el egreso no esperó la fila de la caja: no la bloquea con FOR UPDATE').toBe(true);
          await retenedor.liberar('ROLLBACK');

          const resultado = await conLimite(observada.resultado, 'el egreso no respondió tras soltar la caja');
          expect(resultado.ok).toBe(true);
        } finally {
          await retenedor.liberar('ROLLBACK');
        }
        expect(await leerMovimientos(A())).toHaveLength(1);
      });

      it('criterio 16 b: si un cierre confirma mientras el egreso espera, el egreso ve que no hay caja abierta: el cierre responde 200 y la interfaz lanza 409 SIN_CAJA_ABIERTA, sin movimiento', async () => {
        await conCaja();
        const cierre = async (): Promise<Resultado> => {
          const respuesta = await ctx.http.post(
            rutaCaja(laCaja().id, '/cierre'),
            x.cookies.admin,
            cuerpoCierre({ montoDeclarado: '500.00', ultimoMovimientoVisto: 0 }),
          );
          return { nombre: 'cierre', status: respuesta.status, codigo: codigoDe(respuesta) };
        };
        const egreso = async (): Promise<Resultado> => {
          const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('20') })));
          return resultado.ok
            ? { nombre: 'egreso', status: 201, codigo: undefined }
            : {
                nombre: 'egreso',
                status: estadoDeError(resultado.error) ?? 500,
                codigo: codigoDeError(resultado.error),
              };
        };

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerCaja(A(), laCaja().id),
          enviar: [cierre, egreso],
          liberar: 'ROLLBACK',
          enOrden: true,
        });

        expect(todasEsperaron, 'el cierre y el egreso no quedaron esperando la fila de la caja').toBe(true);
        expect(resultados.map((r) => [r.nombre, r.status, r.codigo])).toEqual([
          ['cierre', 200, undefined],
          ['egreso', 409, 'SIN_CAJA_ABIERTA'],
        ]);
        expect(await leerMovimientos(A())).toHaveLength(0);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(0);
      });
    });

    describe('la caja de otro día (America/Lima)', () => {
      it('criterio 16 b: con una caja abierta de ayer lanza 409 CAJA_DE_OTRO_DIA con { cajaId, fecha } y no inserta', async () => {
        const deAyer = await conCaja({ fecha: AYER });
        const antes = await filas();

        const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe()));

        expect(resultado.ok).toBe(false);
        if (resultado.ok) return;
        expect(codigoDeError(resultado.error)).toBe('CAJA_DE_OTRO_DIA');
        expect(estadoDeError(resultado.error)).toBe(409);
        expect(detallesDeError(resultado.error)).toEqual({ cajaId: deAyer.id, fecha: AYER });
        expect(await filas()).toBe(antes);
      });

      describe.each(['UTC', 'Asia/Tokyo'])('con el proceso en TZ=%s', (zona) => {
        beforeEach(() => {
          process.env['TZ'] = zona;
        });

        it.each([
          [
            '19:30 del 30 de noviembre en Lima (en UTC ya es el 1 de diciembre)',
            '2026-11-30',
            '2026-12-01T00:30:00.000Z',
            true,
          ],
          ['23:59:59.999 del 30 de noviembre en Lima', '2026-11-30', '2026-12-01T04:59:59.999Z', true],
          ['00:00 del 1 de diciembre en Lima', '2026-11-30', '2026-12-01T05:00:00.000Z', false],
          ['23:59:59.999 del 31 de diciembre en Lima', '2026-12-31', '2027-01-01T04:59:59.999Z', true],
          ['00:00 del 1 de enero en Lima', '2026-12-31', '2027-01-01T05:00:00.000Z', false],
        ])(
          'criterio 16 b: con la caja abierta del %#, a las %s: se registra = %s',
          async (_nombre, fecha, instante, registra) => {
            const deOtroDia = await conCaja({ fecha });

            const resultado = await egresarEnLaAbierta(
              sinCajaId(egresoDe({ monto: decimal('20') })),
              new Date(instante),
            );

            if (registra) {
              expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
              expect(await leerMovimientos(A())).toHaveLength(1);
              return;
            }
            expect(resultado.ok).toBe(false);
            if (resultado.ok) return;
            expect(codigoDeError(resultado.error)).toBe('CAJA_DE_OTRO_DIA');
            expect(detallesDeError(resultado.error)).toEqual({ cajaId: deOtroDia.id, fecha });
            expect(await leerMovimientos(A()), 'no inserta').toHaveLength(0);
          },
        );
      });
    });

    describe('el efectivo disponible', () => {
      it('criterio 16 b: un egreso de "100.10" con S/ 100.00 de efectivo lanza 409 EFECTIVO_INSUFICIENTE con { disponible: "100.00" } y no escribe; uno de "100.00" se acepta y deja el esperado en "0.00"', async () => {
        await conCaja({ monto_inicial: '100.00' });
        const antes = await filas();

        const rechazado = await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('100.10') })));

        expect(rechazado.ok).toBe(false);
        if (!rechazado.ok) {
          expect(codigoDeError(rechazado.error)).toBe('EFECTIVO_INSUFICIENTE');
          expect(estadoDeError(rechazado.error)).toBe(409);
          expect(detallesDeError(rechazado.error)).toEqual({ disponible: '100.00' });
        }
        expect(await filas()).toBe(antes);

        const aceptado = await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('100.00') })));

        expect(aceptado.ok, JSON.stringify(aceptado)).toBe(true);
        const totales = await totalesDeCaja(A(), laCaja().id);
        expect(totales.egresosEfectivo).toBe('100.00');
      });

      it('criterio 16 b: los ingresos por Yape no cuentan como efectivo disponible: con S/ 100.00 de efectivo y S/ 500.00 por Yape, un egreso de "100.10" lanza EFECTIVO_INSUFICIENTE con { disponible: "100.00" }', async () => {
        await conCaja({ monto_inicial: '100.00' });
        const alumno = await crearAlumnoDeCaja(A());
        await crearIngresoDePrueba(A(), laCaja().id, x.e.adminA.id, alumno.id, {
          metodo: 'YAPE',
          monto: '500.00',
        });

        const resultado = await egresarEnLaAbierta(sinCajaId(egresoDe({ monto: decimal('100.10') })));

        expect(resultado.ok).toBe(false);
        if (resultado.ok) return;
        expect(codigoDeError(resultado.error)).toBe('EFECTIVO_INSUFICIENTE');
        expect(detallesDeError(resultado.error)).toEqual({ disponible: '100.00' });
      });
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  describe('c) registrarIngresoEnCaja con PAGO_ENTRENADOR', () => {
    it('criterio 16 c: un ingreso con concepto "PAGO_ENTRENADOR" lanza un RangeError sin tocar la base (con la caja de hoy abierta), como con "EGRESO_MENOR"', async () => {
      await conCaja();
      const alumno = await crearAlumnoDeCaja(A());
      const baseDatos = await ctx.baseDatos();
      for (const concepto of ['PAGO_ENTRENADOR', 'EGRESO_MENOR']) {
        const ingreso = {
          ...ingresoDeEjemplo(alumno.id, x.e.adminA.id),
          concepto,
        } as unknown as IngresoEnCajaPrueba;

        await exigirRangeError(() =>
          intentar(baseDatos.conAcademia(A(), (tx) => modulo.registrarIngresoEnCaja(tx, ingreso, AHORA_PRUEBAS))),
        );
      }
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  describe('d) la ruta de egresos sigue creando solo EGRESO_MENOR', () => {
    const egresoPorLaRuta = (cuerpo: Record<string, unknown>) =>
      ctx.http.post(rutaCaja(laCaja().id, '/egresos'), x.cookies.admin, cuerpo);

    it.each(['PAGO_ENTRENADOR', 'EGRESO_MENOR'])(
      'criterio 16 d: un cuerpo con concepto "%s" responde 400 SOLICITUD_INVALIDA sin escribir ni auditar',
      async (concepto) => {
        await conCaja();
        const antes = await filas();

        const respuesta = await egresoPorLaRuta(cuerpoEgreso({ concepto }));

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        expect(await filas()).toBe(antes);
      },
    );

    it('criterio 16 d: sin concepto responde 201 con un movimiento EGRESO_MENOR (también si la descripción parece la de un pago a entrenador) y no crea ningún pago', async () => {
      await conCaja();

      const respuesta = await egresoPorLaRuta(cuerpoEgreso({ descripcion: DESCRIPCION_DEL_EGRESO, monto: '20.00' }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(movimientoDe(respuesta).concepto).toBe('EGRESO_MENOR');
      expect((await leerMovimientos(A()))[0]?.concepto).toBe('EGRESO_MENOR');
      expect(await leerPagosEntrenadores(A())).toHaveLength(0);
    });
  });
});
