// spec: 030-caja-por-turnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  type CajaDePrueba,
  type Columnas,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  filaEgresoValida,
  filaIngresoValida,
  insertarFilaCaja,
  leerMovimientos,
} from '../../utilidades/caja';
import { crearCajaCerradaDePrueba, filaAjusteValida } from '../../utilidades/caja-turnos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { filaPagoValida, insertarPago, leerPagos } from '../../utilidades/pagos';

// Criterio 5 (crítico, D-39 punto 5, RN-22): los CHECK de `movimientos_caja`, con los mismos nombres:
//   - un INGRESO es de cobro (INSCRIPCION, MENSUALIDAD o CLASE_PARTICULAR, con alumno y pago, sin descripción, comprobante, clave ni `caja_corregida_id`)
//     o un AJUSTE en EFECTIVO, con `descripcion` y `clave_idempotencia`, sin alumno, pago ni comprobante;
//   - un EGRESO es EGRESO_MENOR o PAGO_ENTRENADOR (como hoy, sin `caja_corregida_id`) o un AJUSTE en EFECTIVO, con `descripcion` y `clave_idempotencia`, sin
//     alumno, pago ni comprobante;
//   - `movimientos_caja_ajuste_coherente`: `concepto = 'AJUSTE'` si y solo si `caja_corregida_id` no es nulo, y `caja_corregida_id <> caja_id`.
// Cada combinación que no cumple falla con 23514. `pagos` nunca tiene concepto AJUSTE (su CHECK cerrado no cambia).
// Ojo con el orden: el trigger de la caja corre antes que los CHECK; las pruebas de abajo usan una caja corregida CERRADA salvo en la que prueba lo contrario.

const ROLES: readonly RolPruebas[] = ['app', 'propietario'];
const CHECKS_DEL_MOVIMIENTO = [
  'movimientos_caja_ajuste_coherente',
  'movimientos_caja_egreso_coherente',
  'movimientos_caja_ingreso_coherente',
];

describe.each(ROLES)('criterio 5: la forma del ajuste en los CHECK, como %s', (rol) => {
  let e: EscenarioCaja;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;
  let alumnoId: string;

  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-10' });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
  });

  const insertar = (fila: Columnas) => insertarFilaCaja(rol, 'movimientos_caja', e.A.id, fila);
  const ajuste = (sobre: Columnas = {}, numero = 1) =>
    filaAjusteValida(cajaAdmin.id, e.adminA.id, corregida.id, numero, sobre);

  /** Se rechaza con 23514 y alguno de los CHECK del movimiento (o la restricción que se indica) y no queda ninguna fila. */
  async function rechazada(fila: Columnas, restricciones: readonly string[] = CHECKS_DEL_MOVIMIENTO): Promise<void> {
    const error = (await insertar(fila).then(
      () => undefined,
      (falla: unknown) => falla,
    )) as { code?: string; constraint?: string } | undefined;

    expect(error, 'la fila inválida se aceptó').toBeDefined();
    expect(error?.code).toBe('23514');
    expect(restricciones, `la restricción fue ${String(error?.constraint)}`).toContain(error?.constraint);
    expect(await leerMovimientos(e.A.id)).toHaveLength(0);
  }

  it('criterio 5: un AJUSTE de ingreso en efectivo, con descripción y clave, sin alumno, pago ni comprobante, y con su caja corregida, se acepta', async () => {
    await expect(insertar(ajuste())).resolves.toBeDefined();

    expect(await leerMovimientos(e.A.id)).toMatchObject([
      {
        concepto: 'AJUSTE',
        tipo: 'INGRESO',
        metodo: 'EFECTIVO',
        caja_corregida_id: corregida.id,
        alumno_id: null,
        pago_id: null,
      },
    ]);
  });

  it('criterio 5: un AJUSTE de egreso en efectivo, con descripción y clave, sin alumno, pago ni comprobante, y con su caja corregida, se acepta', async () => {
    await expect(insertar(ajuste({ tipo: 'EGRESO', monto: '5.50' }))).resolves.toBeDefined();

    expect(await leerMovimientos(e.A.id)).toMatchObject([{ concepto: 'AJUSTE', tipo: 'EGRESO', monto: '5.50' }]);
  });

  it.each([
    ['con YAPE', { metodo: 'YAPE' }],
    ['con TRANSFERENCIA', { metodo: 'TRANSFERENCIA' }],
    ['sin descripción', { descripcion: null }],
    ['sin clave de idempotencia', { clave_idempotencia: null }],
    ['con un alumno', { alumno_id: 'REAL' }],
    ['con un pago_id', { pago_id: randomUUID() }],
    ['con comprobante', { comprobante: 'Boleta 0001-123' }],
  ] as [string, Columnas][])(
    'criterio 5: un AJUSTE %s se rechaza con 23514, de ingreso y de egreso',
    async (_nombre, sobre) => {
      const cambios = { ...sobre };
      if (cambios['alumno_id'] === 'REAL') cambios['alumno_id'] = alumnoId;

      await rechazada(ajuste({ ...cambios, tipo: 'INGRESO' }, 1), [
        'movimientos_caja_ingreso_coherente',
        'movimientos_caja_ajuste_coherente',
      ]);
      await rechazada(ajuste({ ...cambios, tipo: 'EGRESO' }, 1), [
        'movimientos_caja_egreso_coherente',
        'movimientos_caja_ajuste_coherente',
      ]);
    },
  );

  it('criterio 5: un AJUSTE sin caja_corregida_id se rechaza con 23514 (movimientos_caja_ajuste_coherente)', async () => {
    await rechazada(filaAjusteValida(cajaAdmin.id, e.adminA.id, null, 1), ['movimientos_caja_ajuste_coherente']);
    await rechazada(filaAjusteValida(cajaAdmin.id, e.adminA.id, null, 1, { tipo: 'EGRESO' }), [
      'movimientos_caja_ajuste_coherente',
    ]);
  });

  it('criterio 5: un AJUSTE que corrige la caja donde se registra (caja_corregida_id = caja_id) se rechaza con 23514', async () => {
    await rechazada(filaAjusteValida(cajaAdmin.id, e.adminA.id, cajaAdmin.id, 1), [
      'movimientos_caja_ajuste_coherente',
      'movimientos_caja_ajuste_de_caja_cerrada',
    ]);
  });

  it.each([
    ['un cobro de inscripción', 'INGRESO', 'INSCRIPCION'],
    ['un cobro de mensualidad', 'INGRESO', 'MENSUALIDAD'],
    ['un cobro de clase particular', 'INGRESO', 'CLASE_PARTICULAR'],
  ] as const)('criterio 5: %s con caja_corregida_id se rechaza con 23514', async (_nombre, _tipo, concepto) => {
    await rechazada(
      filaIngresoValida(cajaAdmin.id, e.adminA.id, alumnoId, 1, { concepto, caja_corregida_id: corregida.id }),
    );
  });

  it.each(['EGRESO_MENOR', 'PAGO_ENTRENADOR'] as const)(
    'criterio 5: un egreso %s con caja_corregida_id se rechaza con 23514',
    async (concepto) => {
      await rechazada(filaEgresoValida(cajaAdmin.id, e.adminA.id, 1, { concepto, caja_corregida_id: corregida.id }));
    },
  );

  it('criterio 5: un movimiento con concepto distinto de AJUSTE y sin caja_corregida_id sigue como antes (control: un egreso menor y un cobro se aceptan)', async () => {
    await expect(insertar(filaEgresoValida(cajaAdmin.id, e.adminA.id, 1))).resolves.toBeDefined();
    await expect(insertar(filaIngresoValida(cajaAdmin.id, e.adminA.id, alumnoId, 2))).resolves.toBeDefined();
    expect(await leerMovimientos(e.A.id)).toHaveLength(2);
  });

  it('criterio 5: la restricción movimientos_caja_ajuste_coherente existe como CHECK, y las otras dos conservan su nombre', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT k.conname::text AS nombre, k.contype::text AS tipo, pg_catalog.pg_get_constraintdef(k.oid) AS definicion
         FROM pg_catalog.pg_constraint k
        WHERE k.conrelid = 'public.movimientos_caja'::pg_catalog.regclass AND k.conname = ANY($1::text[])
        ORDER BY k.conname`,
      [CHECKS_DEL_MOVIMIENTO],
    );
    const filas = rows as { nombre: string; tipo: string; definicion: string }[];

    expect(filas.map((fila) => [fila.nombre, fila.tipo])).toEqual(CHECKS_DEL_MOVIMIENTO.map((nombre) => [nombre, 'c']));
    for (const fila of filas) expect(fila.definicion, fila.nombre).toMatch(/AJUSTE|caja_corregida_id/);
  });
});

describe.each(ROLES)('criterio 5: pagos nunca tiene el concepto AJUSTE, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
  });

  it('criterio 5: una fila de pagos con concepto AJUSTE no entra (el CHECK cerrado pagos_concepto_de_ingreso no cambia)', async () => {
    const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], monto: '42.00' });
    const fila = filaPagoValida(
      e.A.id,
      { alumnoId: cliente.alumnoId, matriculaId: cliente.matriculaId, usuarioId: e.secretariaA.id },
      {},
      { concepto: 'AJUSTE' },
    );
    const antes = (await leerPagos(e.A.id)).length;

    const error = (await insertarPago(rol, e.A.id, fila).then(
      () => undefined,
      (falla: unknown) => falla,
    )) as { code?: string; constraint?: string } | undefined;

    expect([error?.code, error?.constraint]).toEqual(['23514', 'pagos_concepto_de_ingreso']);
    expect(await leerPagos(e.A.id)).toHaveLength(antes);
  });
});
