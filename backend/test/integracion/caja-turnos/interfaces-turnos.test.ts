// spec: 030-caja-por-turnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDeErrorDeBase } from '../../../src/infraestructura/prisma';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppCaja,
  type CajaDePrueba,
  cargarModuloCaja,
  cerrarCajaDePrueba,
  codigoDeError,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  decimal,
  type EgresoEnCajaPrueba,
  type EscenarioCaja,
  estadoDeError,
  HOY,
  ingresoDeEjemplo,
  intentar,
  leerMovimientos,
  type ModuloCaja,
  AYER,
  mensajeDeError,
  retenerCaja,
} from '../../utilidades/caja';
import {
  cargarModuloCajaTurnos,
  egresoEnCajaAbiertaImitado,
  type ModuloCajaTurnos,
} from '../../utilidades/caja-turnos';
import { abrirRetenedor, conLimite } from '../../utilidades/planes-clases';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterios 17 (parte de la interfaz), 18 y 19 (críticos, D-39 punto 3, RN-35, criterio 48 de 006):
//  17. `registrarEgresoEnCaja` hace lo mismo que la ruta: con `usuarioId` distinto del `abierta_por` de la caja, lanza el 404 NO_ENCONTRADO sin insertar.
//  18. `registrarEgresoEnCajaAbierta` usa la caja abierta de `egreso.usuarioId`: con la caja de S1 abierta y el administrador sin caja, un pago desde caja del administrador lanza 409
//      SIN_CAJA_ABIERTA («Abre la caja antes de pagar desde caja»), sin movimiento; con la caja del administrador abierta, el egreso entra a ella.
//  19. `registrarIngresoEnCaja` lanza `RangeError` antes de tocar la base si `concepto` es AJUSTE (amplía el criterio 48 c de 006); `registrarEgresoEnCajaAbierta` y `registrarEgresoEnCaja`, lo mismo:
//      el ajuste solo entra por su ruta. `leerCajaAbierta(tx, usuarioId, ahora)` devuelve la caja abierta de esa persona o `null`, sin bloquear. Las firmas de `registrarIngresoEnCaja`,
//      `registrarEgresoEnCaja` y `registrarEgresoEnCajaAbierta` no cambian; `usuarioId` sigue siendo el actor ya bloqueado.
// (El 409 de la caja de otro día de `registrarEgresoEnCajaAbierta` está en `caja-propia-otro-dia.test.ts`; las fechas de los pagos a entrenadores, en `pagos-entrenadores/*`.)

const ZONA_ORIGINAL = process.env['TZ'];
const MENSAJE_PAGAR_DESDE_CAJA = 'Abre la caja antes de pagar desde caja';

describe('las interfaces de la caja trabajan con la caja de quien opera (criterios 17, 18 y 19)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let modulo: ModuloCaja;
  let turnos: ModuloCajaTurnos;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'UTC';
    ctx.reloj.fijar(AHORA_PRUEBAS);
    modulo = await cargarModuloCaja();
    turnos = await cargarModuloCajaTurnos();
    e = await crearEscenarioDeCaja();
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const egresoDe = (
    cajaId: string,
    usuarioId: string,
    sobre: Partial<EgresoEnCajaPrueba> = {},
  ): EgresoEnCajaPrueba => ({
    cajaId,
    claveIdempotencia: randomUUID(),
    descripcion: 'Compra de útiles',
    monto: decimal('20'),
    comprobante: null,
    usuarioId,
    ip: null,
    ...sobre,
  });
  async function egresar(egreso: EgresoEnCajaPrueba) {
    const baseDatos = await ctx.baseDatos();
    return intentar(baseDatos.conAcademia(e.A.id, (tx) => modulo.registrarEgresoEnCaja(tx, egreso, AHORA_PRUEBAS)));
  }
  async function ingresar(concepto: string, usuarioId: string) {
    const baseDatos = await ctx.baseDatos();
    return intentar(
      baseDatos.conAcademia(e.A.id, (tx) =>
        modulo.registrarIngresoEnCaja(
          tx,
          { ...ingresoDeEjemplo(alumnoId, usuarioId), concepto: concepto as never },
          AHORA_PRUEBAS,
        ),
      ),
    );
  }
  async function filas() {
    return JSON.stringify({
      movimientos: await leerMovimientos(e.A.id),
      auditoria: await leerAuditoriaDeAcademia(e.A.id),
    });
  }
  async function esRangeErrorSinCambios(
    llamada: () => Promise<{ ok: true; valor: unknown } | { ok: false; error: unknown }>,
  ) {
    const antes = await filas();

    const resultado = await llamada();

    expect(resultado.ok, 'la interfaz aceptó un ajuste').toBe(false);
    if (!resultado.ok) {
      expect(resultado.error, String(resultado.error)).toBeInstanceOf(RangeError);
      expect(codigoDeError(resultado.error), 'no debe ser un ErrorNegocio').toBeUndefined();
      expect(codigoDeErrorDeBase(resultado.error), 'no debe ser un error de PostgreSQL').toBeNull();
    }
    expect(await filas()).toBe(antes);
  }

  describe('criterio 17: registrarEgresoEnCaja solo en la caja propia', () => {
    it('criterio 17: con un usuarioId distinto del abierta_por de la caja, lanza 404 NO_ENCONTRADO sin insertar ni auditar, también para el administrador', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.A.id, e.adminA.id);

      for (const otro of [e.secretariaA2.id, e.adminA.id]) {
        const antes = await filas();

        const resultado = await egresar(egresoDe(deS1.id, otro));

        expect(resultado.ok).toBe(false);
        if (!resultado.ok) {
          expect([estadoDeError(resultado.error), codigoDeError(resultado.error)]).toEqual([404, 'NO_ENCONTRADO']);
        }
        expect(await filas()).toBe(antes);
      }
    });

    it('criterio 17: el mismo 404 que con un id que no existe (misma forma de error)', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);

      const ajena = await egresar(egresoDe(deS1.id, e.secretariaA2.id));
      const inexistente = await egresar(egresoDe(randomUUID(), e.secretariaA2.id));

      expect(ajena.ok || inexistente.ok).toBe(false);
      if (!ajena.ok && !inexistente.ok) {
        expect([estadoDeError(ajena.error), codigoDeError(ajena.error), mensajeDeError(ajena.error)]).toEqual([
          estadoDeError(inexistente.error),
          codigoDeError(inexistente.error),
          mensajeDeError(inexistente.error),
        ]);
      }
    });

    it('criterio 17 (control): con el usuarioId de quien abrió la caja, el egreso se registra en ella', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);

      const s1 = await egresar(egresoDe(deS1.id, e.secretariaA.id));
      const admin = await egresar(egresoDe(deAdmin.id, e.adminA.id));

      expect(s1.ok, JSON.stringify(s1)).toBe(true);
      expect(admin.ok, JSON.stringify(admin)).toBe(true);
      expect((await leerMovimientos(e.A.id)).map((m) => [m.caja_id, m.registrado_por]).sort()).toEqual(
        [
          [deS1.id, e.secretariaA.id],
          [deAdmin.id, e.adminA.id],
        ].sort(),
      );
    });
  });

  describe('criterio 18: el pago a un entrenador desde caja (registrarEgresoEnCajaAbierta)', () => {
    it('criterio 18: con la caja de S1 abierta y el administrador sin caja, el pago desde caja del administrador lanza 409 SIN_CAJA_ABIERTA («Abre la caja antes de pagar desde caja») y no inserta', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const baseDatos = await ctx.baseDatos();
      const antes = await filas();

      const resultado = await egresoEnCajaAbiertaImitado(baseDatos, {
        academiaId: e.A.id,
        actorId: e.adminA.id,
        ahora: AHORA_PRUEBAS,
      });

      expect(resultado.ok).toBe(false);
      if (!resultado.ok) {
        expect([estadoDeError(resultado.error), codigoDeError(resultado.error)]).toEqual([409, 'SIN_CAJA_ABIERTA']);
        expect(mensajeDeError(resultado.error)).toContain(MENSAJE_PAGAR_DESDE_CAJA);
      }
      expect(await filas()).toBe(antes);
    });

    it('criterio 18: con la caja del administrador abierta (y la de S1 también), el egreso entra a la del administrador', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
      const baseDatos = await ctx.baseDatos();

      const resultado = await egresoEnCajaAbiertaImitado(baseDatos, {
        academiaId: e.A.id,
        actorId: e.adminA.id,
        egreso: { monto: decimal('30.00') },
        ahora: AHORA_PRUEBAS,
      });

      expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
      const movimientos = await leerMovimientos(e.A.id);
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: deAdmin.id,
        registrado_por: e.adminA.id,
        tipo: 'EGRESO',
        monto: '30.00',
      });
      expect(movimientos[0]?.caja_id).not.toBe(deS1.id);
    });

    it('criterio 18: con la caja del administrador cerrada y la de S1 abierta, el administrador sigue sin caja para pagar (SIN_CAJA_ABIERTA)', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
      await cerrarCajaDePrueba(e.A.id, deAdmin.id, e.adminA.id);
      const baseDatos = await ctx.baseDatos();

      const resultado = await egresoEnCajaAbiertaImitado(baseDatos, {
        academiaId: e.A.id,
        actorId: e.adminA.id,
        ahora: AHORA_PRUEBAS,
      });

      expect(resultado.ok).toBe(false);
      if (!resultado.ok) expect(codigoDeError(resultado.error)).toBe('SIN_CAJA_ABIERTA');
    });

    it('criterio 18: una caja abierta de B nunca sirve para un pago de A', async () => {
      await crearCajaDePrueba(e.B.id, e.adminB.id);
      const baseDatos = await ctx.baseDatos();

      const resultado = await egresoEnCajaAbiertaImitado(baseDatos, {
        academiaId: e.A.id,
        actorId: e.adminA.id,
        ahora: AHORA_PRUEBAS,
      });

      expect(resultado.ok).toBe(false);
      if (!resultado.ok) expect(codigoDeError(resultado.error)).toBe('SIN_CAJA_ABIERTA');
      expect(await leerMovimientos(e.B.id)).toHaveLength(0);
    });
  });

  describe('criterio 19: el ajuste solo entra por su ruta', () => {
    beforeEach(async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.A.id, e.adminA.id);
    });

    it('criterio 19: registrarIngresoEnCaja con concepto AJUSTE lanza RangeError sin tocar la base (aunque la persona tenga caja abierta)', async () => {
      await esRangeErrorSinCambios(() => ingresar('AJUSTE', e.secretariaA.id));
      await esRangeErrorSinCambios(() => ingresar('AJUSTE', e.adminA.id));
    });

    it('criterio 19: registrarEgresoEnCaja y registrarEgresoEnCajaAbierta con concepto AJUSTE lanzan RangeError sin tocar la base', async () => {
      const propia = (await crearCajaDeS2()).id;
      await esRangeErrorSinCambios(() => egresar(egresoDe(propia, e.secretariaA2.id, { concepto: 'AJUSTE' })));
      const baseDatos = await ctx.baseDatos();
      await esRangeErrorSinCambios(() =>
        intentar(
          baseDatos.conAcademia(e.A.id, (tx) =>
            turnos.registrarEgresoEnCajaAbierta(
              tx,
              {
                claveIdempotencia: randomUUID(),
                descripcion: 'Un ajuste disfrazado',
                monto: decimal('10.00'),
                comprobante: null,
                usuarioId: e.adminA.id,
                ip: null,
                concepto: 'AJUSTE',
              },
              AHORA_PRUEBAS,
            ),
          ),
        ),
      );
    });
  });

  describe('criterio 19: leerCajaAbierta(tx, usuarioId, ahora)', () => {
    const leer = async (usuarioId: string, ahora: Date = AHORA_PRUEBAS, academiaId = e.A.id) => {
      const baseDatos = await ctx.baseDatos();
      return baseDatos.conAcademia(academiaId, (tx) => modulo.leerCajaAbierta(tx, usuarioId, ahora));
    };

    it('criterio 19: devuelve la caja abierta de esa persona y null para quien no tiene, nunca la de otra persona', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);

      expect(await leer(e.secretariaA.id)).toEqual({ id: deS1.id, fecha: HOY, deOtroDia: false });
      expect(await leer(e.adminA.id)).toEqual({ id: deAdmin.id, fecha: HOY, deOtroDia: false });
      expect(await leer(e.secretariaA2.id)).toBeNull();
    });

    it('criterio 19: una caja abierta de otro día se devuelve con deOtroDia true; una cerrada, no', async () => {
      const pendiente = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
      const cerrada = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      await cerrarCajaDePrueba(e.A.id, cerrada.id, e.secretariaA2.id);

      expect(await leer(e.secretariaA.id)).toEqual({ id: pendiente.id, fecha: AYER, deOtroDia: true });
      expect(await leer(e.secretariaA2.id)).toBeNull();
    });

    it('criterio 19: no ve las cajas de B', async () => {
      await crearCajaDePrueba(e.B.id, e.secretariaB.id);

      expect(await leer(e.secretariaA.id)).toBeNull();
      expect(await leer(e.secretariaB.id, AHORA_PRUEBAS, e.B.id)).not.toBeNull();
    });

    it('criterio 19: lectura sin bloqueo: mientras la prueba retiene la fila de la caja con FOR UPDATE, responde sin esperar', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const retenedor = await abrirRetenedor(e.A.id);
      try {
        await retenerCaja(e.A.id, deS1.id)(retenedor);

        const caja = await conLimite(
          leer(e.secretariaA.id),
          'leerCajaAbierta esperó el bloqueo de la caja (debe leer sin bloquear)',
        );

        expect(caja?.id).toBe(deS1.id);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('criterio 19: las firmas no cambian', () => {
    it('criterio 19: registrarIngresoEnCaja, registrarEgresoEnCaja y registrarEgresoEnCajaAbierta reciben (tx, datos, ahora) y leerCajaAbierta (tx, usuarioId, ahora)', () => {
      expect((modulo.registrarIngresoEnCaja as (...args: unknown[]) => unknown).length).toBe(3);
      expect((modulo.registrarEgresoEnCaja as (...args: unknown[]) => unknown).length).toBe(3);
      expect((turnos.registrarEgresoEnCajaAbierta as (...args: unknown[]) => unknown).length).toBe(3);
      expect((modulo.leerCajaAbierta as (...args: unknown[]) => unknown).length).toBe(3);
    });
  });

  async function crearCajaDeS2(): Promise<CajaDePrueba> {
    return crearCajaDePrueba(e.A.id, e.secretariaA2.id);
  }
});
