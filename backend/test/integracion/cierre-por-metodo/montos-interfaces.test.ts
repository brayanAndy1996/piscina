// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  type AppCaja,
  cargarFuncionalidad006,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  decimal,
  type EscenarioCaja,
  ingresoDeEjemplo,
  leerMovimientos,
} from '../../utilidades/caja';
import type { TransaccionAcademiaPrueba } from '../../utilidades/modulos';
import { insertarPagoDeSoporteEnTransaccion } from '../../utilidades/pagos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 15 (crítico, D-43, P-1): `registrarEgresoEnCaja`, `registrarEgresoEnCajaAbierta` y `registrarAjusteEnCaja` lanzan `RangeError` con un monto
// que no es múltiplo de S/ 0.10, antes de tocar la base. `registrarIngresoEnCaja` no lo exige: sus montos los decide el cobro (plan, «Dónde pueden
// aparecer céntimos»).

type Registrar = (tx: TransaccionAcademiaPrueba, entrada: unknown, ahora: Date) => Promise<unknown>;

const NOMBRES = ['registrarEgresoEnCaja', 'registrarEgresoEnCajaAbierta', 'registrarAjusteEnCaja'] as const;
type Nombre = (typeof NOMBRES)[number];

const CON_CENTIMOS = ['12.35', '0.01', '99999.99'];
/** La caja que un ajuste corrige solo necesita estar CERRADA (no se lee su cierre). */
const CERRADA = { fecha: AYER, estado: 'CERRADA' };

/** `registrarAjusteEnCaja` es interno del módulo (no se exporta en `index.ts`). */
async function funcion(nombre: Nombre): Promise<Registrar> {
  const archivo = nombre === 'registrarAjusteEnCaja' ? 'modulos/caja/movimientos.ts' : 'modulos/caja/index.ts';
  const modulo = await cargarFuncionalidad006<Record<string, Registrar>>(archivo, [nombre]);
  return modulo[nombre] as Registrar;
}

describe('criterio 15: las interfaces de la caja', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** La entrada de cada función, sobre la caja dada (la de `usuarioId`, el administrador). */
  function entrada(nombre: Nombre, cajaId: string, corregidaId: string, monto: string) {
    const comun = {
      claveIdempotencia: randomUUID(),
      monto: decimal(monto),
      usuarioId: e.adminA.id,
      ip: null,
    };
    if (nombre === 'registrarAjusteEnCaja') {
      return { ...comun, cajaId, tipo: 'INGRESO', motivo: 'Faltó contar un sobre', cajaCorregidaId: corregidaId };
    }
    const egreso = { ...comun, descripcion: 'Compra de útiles', comprobante: null };
    return nombre === 'registrarEgresoEnCaja' ? { ...egreso, cajaId } : egreso;
  }

  async function llamar(nombre: Nombre, datos: unknown) {
    const registrar = await funcion(nombre);
    const baseDatos = await ctx.baseDatos();
    return baseDatos.conAcademia(e.A.id, (tx) => registrar(tx, datos, AHORA_PRUEBAS));
  }

  /** Una transacción que falla en cuanto alguien usa la base: sirve para comprobar que el monto se rechaza antes. */
  const sinBase = (): TransaccionAcademiaPrueba =>
    ({
      academiaId: e.A.id,
      cliente: new Proxy(
        {},
        {
          get() {
            throw new Error('Se tocó la base antes de comprobar el monto');
          },
        },
      ),
    }) as unknown as TransaccionAcademiaPrueba;

  describe.each(NOMBRES)('%s', (nombre) => {
    it.each(CON_CENTIMOS)('criterio 15: con "%s" lanza RangeError antes de tocar la base', async (monto) => {
      const registrar = await funcion(nombre);

      await expect(
        Promise.resolve().then(() =>
          registrar(sinBase(), entrada(nombre, randomUUID(), randomUUID(), monto), AHORA_PRUEBAS),
        ),
      ).rejects.toThrow(RangeError);
    });

    it('criterio 15: con "12.35" sobre una caja válida lanza RangeError y no escribe ningún movimiento', async () => {
      const corregida = await crearCajaDePrueba(e.A.id, e.secretariaA.id, CERRADA);
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });

      await expect(llamar(nombre, entrada(nombre, caja.id, corregida.id, '12.35'))).rejects.toThrow(RangeError);

      expect(await leerMovimientos(e.A.id)).toEqual([]);
    });

    it('criterio 15 (control): con "12.30" registra el movimiento', async () => {
      const corregida = await crearCajaDePrueba(e.A.id, e.secretariaA.id, CERRADA);
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });

      await llamar(nombre, entrada(nombre, caja.id, corregida.id, '12.30'));

      expect((await leerMovimientos(e.A.id)).map((m) => m.monto)).toEqual(['12.30']);
    });
  });

  it('criterio 15 (control): registrarIngresoEnCaja no exige el múltiplo de 0.10: un ingreso en efectivo de "42.05" entra', async () => {
    const caja = await crearCajaDePrueba(e.A.id, e.adminA.id);
    const alumno = await crearAlumnoDeCaja(e.A.id);
    const modulo = await cargarFuncionalidad006<Record<string, Registrar>>('modulos/caja/index.ts', [
      'registrarIngresoEnCaja',
    ]);
    const ingreso = ingresoDeEjemplo(alumno.id, e.adminA.id, { monto: decimal('42.05') });
    const baseDatos = await ctx.baseDatos();

    // Desde la 007 todo ingreso necesita su pago en la misma transacción.
    await baseDatos.conAcademia(e.A.id, async (tx) => {
      await (modulo['registrarIngresoEnCaja'] as Registrar)(tx, ingreso, AHORA_PRUEBAS);
      await insertarPagoDeSoporteEnTransaccion(tx, {
        pagoId: ingreso.pagoId,
        alumnoId: alumno.id,
        metodo: ingreso.metodo,
        monto: '42.05',
        concepto: ingreso.concepto,
        usuarioId: e.adminA.id,
        registradoEn: AHORA_PRUEBAS,
      });
    });

    expect((await leerMovimientos(e.A.id)).map((m) => [m.caja_id, m.monto])).toEqual([[caja.id, '42.05']]);
  });
});
