// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo, type RolPruebas } from '../../utilidades/base-datos';
import { AL_ACTUALIZAR, AL_BORRAR, AL_INSERTAR, ANTES, POR_FILA } from '../../utilidades/catalogo-evaluaciones';
import {
  type CajaDePrueba,
  type Columnas,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  enLima,
  filaEgresoValida,
  filaIngresoValida,
  insertarFilaCaja,
  leerMovimientos,
} from '../../utilidades/caja';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarPagoCrudo,
  anularPagoSembrado,
  ANULADO_EN,
  type ColumnasDePagoEntrenador,
  crearEntrenadorDePrueba,
  ejecutarPasos,
  errorDe,
  exigirTablaDePagosEntrenadores,
  filaDeEgresoDePago,
  filaDePagoDesdeCaja,
  filaDePagoExterno,
  insertarPagoCrudo,
  leerPagoEntrenador,
  leerPagosEntrenadores,
  pasoDeInsertarMovimiento,
  pasoDeInsertarPago,
  REGISTRADO_EN,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
  siguienteNumeroDeCaja,
  triggerDelCatalogo,
  TRIGGER_COHERENTE,
  TRIGGER_CON_PAGO,
} from '../../utilidades/pagos-entrenadores';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 3 (crítico, RN-35, RN-17, D-23), la coherencia en la base.
//  a) El trigger `pagos_entrenadores_coherente` (`BEFORE INSERT OR UPDATE`, por fila) exige, al insertar: `estado` `CANCELADO` y sin anulación; que `entrenador_id` sea un
//     usuario con rol `ENTRENADOR`; y, con `DESDE_CAJA`, que el movimiento sea un `EGRESO` `PAGO_ENTRENADOR` en `EFECTIVO`, del mismo monto, registrado por el mismo usuario y en
//     una caja cuya `fecha` es `fecha_pago`. Al actualizar, solo admite `CANCELADO` → `ANULADO` con las columnas de la anulación y `actualizado_en`; ninguna otra columna cambia
//     y un `ANULADO` no cambia nunca. Si algo no se cumple, 23514 con el nombre del trigger. Si no ve el usuario o el movimiento (otra academia o RLS), no juzga y deja que
//     responda la llave (23503), como DT-38 de 017.
//  b) El trigger de restricción `movimientos_caja_pago_entrenador_con_pago` (`AFTER INSERT` en `movimientos_caja`, `DEFERRABLE INITIALLY DEFERRED`) exige que, al confirmar, cada
//     movimiento `PAGO_ENTRENADOR` tenga un pago que lo apunte. Si no, 23514.
// Las funciones son `SECURITY INVOKER`, con `SET search_path = pg_catalog, public` y `REVOKE ALL … FROM PUBLIC` (criterio 124 de 001). Se prueba como app y como dueño: un pago con el id
// de un administrador o de un alumno como entrenador; un pago desde caja con un movimiento `EGRESO_MENOR`, de otro monto, de otro usuario o de una caja de otro día; un pago insertado
// ya `ANULADO`; un `UPDATE` de `ANULADO` a `CANCELADO` o que cambia el concepto; un egreso `PAGO_ENTRENADOR` sin pago al confirmar. Todos fallan con 23514.
// Lecturas estrictas elegidas: (1) «con el nombre del trigger» es `constraint = <nombre del trigger>` en el error de PostgreSQL (como en la 017 y la 018, y como los triggers de la 007);
// (2) un `UPDATE` que cambia el concepto, el monto u otra columna congelada solo puede hacerlo el dueño (la app no tiene ese privilegio: 42501, criterio 2), así que esos casos se
// prueban como dueño y, como app, solo lo que su privilegio de columna deja intentar: cambiar el estado, la anulación y `actualizado_en`; (3) el egreso del criterio 3 b se inserta solo,
// sin su pago, y el error sale al confirmar; (4) un `UPDATE` `CANCELADO` → `CANCELADO` (solo `actualizado_en`) no es una de las transiciones admitidas.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 3: los dos triggers y sus funciones en el catálogo', () => {
  beforeEach(exigirTablaDePagosEntrenadores);

  it('criterio 3 a: pagos_entrenadores_coherente es BEFORE INSERT OR UPDATE, por fila, no de DELETE, activo, SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = await triggerDelCatalogo(TRIGGER_COHERENTE);

    expect(trigger, `falta el trigger ${TRIGGER_COHERENTE}`).toBeDefined();
    expect(trigger!.tabla).toBe('pagos_entrenadores');
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.habilitado).toBe('O');
    expect(trigger!.security_definer).toBe(false);
    expect(trigger!.configuracion ?? []).toContain('search_path=pg_catalog, public');
    expect(trigger!.ejecuta_public, 'REVOKE ALL … FROM PUBLIC').toBe(false);
  });

  it('criterio 3 b: movimientos_caja_pago_entrenador_con_pago es un trigger de restricción AFTER INSERT en movimientos_caja, por fila, DEFERRABLE INITIALLY DEFERRED, SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = await triggerDelCatalogo(TRIGGER_CON_PAGO);

    expect(trigger, `falta el trigger ${TRIGGER_CON_PAGO}`).toBeDefined();
    expect(trigger!.tabla).toBe('movimientos_caja');
    expect(trigger!.es_restriccion, 'trigger de restricción').toBe(true);
    expect(trigger!.diferible, 'DEFERRABLE').toBe(true);
    expect(trigger!.inicialmente_diferido, 'INITIALLY DEFERRED').toBe(true);
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'AFTER').toBeFalsy();
    expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'los movimientos no cambian').toBeFalsy();
    expect(trigger!.tipo & AL_BORRAR, 'los movimientos no se borran').toBeFalsy();
    expect(trigger!.habilitado).toBe('O');
    expect(trigger!.security_definer).toBe(false);
    expect(trigger!.configuracion ?? []).toContain('search_path=pg_catalog, public');
    expect(trigger!.ejecuta_public, 'REVOKE ALL … FROM PUBLIC').toBe(false);
  });
});

describe.each(ROLES)('criterio 3 a: pagos_entrenadores_coherente al insertar, como %s', (rol) => {
  let e: EscenarioPagos;
  let caja: CajaDePrueba;
  let entrenador: UsuarioDePrueba;
  let entrenadorInactivo: UsuarioDePrueba;
  let entrenadorB: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    entrenador = await crearEntrenadorDePrueba(e.A.id);
    entrenadorInactivo = await crearEntrenadorDePrueba(e.A.id, { estado: 'INACTIVO' });
    entrenadorB = await crearEntrenadorDePrueba(e.B.id);
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  const externo = (sobre: ColumnasDePagoEntrenador = {}, paraQuien: string = entrenador.id): ColumnasDePagoEntrenador =>
    filaDePagoExterno(paraQuien, e.adminA.id, sobre);

  /** Debe fallar con 23514 por el trigger. */
  async function rechazadoPorElTrigger(operacion: Promise<unknown>, que: string): Promise<void> {
    const error = await errorDe(operacion);
    expect(error, `${que}: debía fallar por ${TRIGGER_COHERENTE}`).toBeDefined();
    expect([error?.code, error?.constraint], que).toEqual(['23514', TRIGGER_COHERENTE]);
  }

  /** Un egreso `PAGO_ENTRENADOR` de la caja de hoy (con `sobre` pisado) y el pago desde caja que lo apunta (con `sobrePago` pisado), en una transacción. */
  async function desdeCaja(sobreEgreso: Columnas = {}, sobrePago: ColumnasDePagoEntrenador = {}): Promise<unknown> {
    const egreso = filaDeEgresoDePago(
      caja.id,
      e.secretariaA.id,
      await siguienteNumeroDeCaja(e.A.id, caja.id),
      sobreEgreso,
    );
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, egreso['id'] as string, sobrePago);
    return insertarPagoCrudo(rol, e.A.id, pago, [pasoDeInsertarMovimiento(e.A.id, egreso)]);
  }

  it('criterio 3 a: el id de un administrador, de una secretaria o de un alumno como entrenador se rechaza con 23514 por el trigger, y no queda nada', async () => {
    const antes = (await leerPagosEntrenadores(e.A.id)).length;

    await rechazadoPorElTrigger(insertarPagoCrudo(rol, e.A.id, externo({}, e.adminA.id)), 'un administrador');
    await rechazadoPorElTrigger(insertarPagoCrudo(rol, e.A.id, externo({}, e.secretariaA.id)), 'una secretaria');
    await rechazadoPorElTrigger(insertarPagoCrudo(rol, e.A.id, externo({}, e.alumnoA.id)), 'un alumno');

    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  });

  it('criterio 3 a: el propio administrador que registra, como entrenador del pago, se rechaza con 23514 por el trigger', async () => {
    await rechazadoPorElTrigger(
      insertarPagoCrudo(rol, e.A.id, filaDePagoExterno(e.adminA.id, e.adminA.id)),
      'el administrador a sí mismo',
    );
  });

  it('criterio 3 a (control): un entrenador INACTIVO se acepta (DR-9), y uno activo también', async () => {
    const inactivo = externo({}, entrenadorInactivo.id);
    const activo = externo();

    await insertarPagoCrudo(rol, e.A.id, inactivo);
    await insertarPagoCrudo(rol, e.A.id, activo);

    const ids = (await leerPagosEntrenadores(e.A.id)).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([inactivo['id'], activo['id']]));
  });

  it('criterio 3 a: un pago insertado ya ANULADO (con sus tres columnas de anulación y un CHECK que lo deja pasar) se rechaza con 23514 por el trigger', async () => {
    const antes = (await leerPagosEntrenadores(e.A.id)).length;

    await rechazadoPorElTrigger(
      insertarPagoCrudo(
        rol,
        e.A.id,
        externo({
          estado: 'ANULADO',
          anulado_por: e.adminA.id,
          anulado_en: ANULADO_EN,
          motivo_anulacion: 'Monto equivocado',
        }),
      ),
      'insertado ANULADO',
    );

    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
  });

  it('criterio 3 a (control): un pago desde caja con un egreso PAGO_ENTRENADOR en efectivo, del mismo monto, del mismo usuario y de la caja de la fecha de pago se acepta', async () => {
    const egreso = filaDeEgresoDePago(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id));
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, egreso['id'] as string);

    await insertarPagoCrudo(rol, e.A.id, pago, [pasoDeInsertarMovimiento(e.A.id, egreso)]);

    expect((await leerPagoEntrenador(e.A.id, pago['id'] as string))?.movimiento_caja_id).toBe(egreso['id']);
  });

  it('criterio 3 a: un pago desde caja con un movimiento EGRESO_MENOR se rechaza con 23514 por el trigger, y el egreso tampoco queda', async () => {
    const menor = filaEgresoValida(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id), {
      monto: '300.00',
      registrado_en: REGISTRADO_EN,
    });
    const movimientosAntes = (await leerMovimientos(e.A.id)).length;

    await rechazadoPorElTrigger(
      insertarPagoCrudo(rol, e.A.id, filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, menor['id'] as string), [
        pasoDeInsertarMovimiento(e.A.id, menor),
      ]),
      'un egreso menor',
    );

    expect(await leerMovimientos(e.A.id)).toHaveLength(movimientosAntes);
  });

  it('criterio 3 a: un pago desde caja con un movimiento INGRESO se rechaza con 23514 por el trigger', async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id);
    const ingreso = filaIngresoValida(
      caja.id,
      e.secretariaA.id,
      alumno.id,
      await siguienteNumeroDeCaja(e.A.id, caja.id),
      {
        monto: '300.00',
      },
    );
    await insertarFilaCaja('propietario', 'movimientos_caja', e.A.id, ingreso);

    await rechazadoPorElTrigger(
      insertarPagoCrudo(rol, e.A.id, filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, ingreso['id'] as string)),
      'un ingreso',
    );
  });

  it.each([
    ['un centavo más', '300.01'],
    ['un centavo menos', '299.99'],
    ['otro monto', '1200.00'],
  ])(
    'criterio 3 a: un pago desde caja de un monto distinto del egreso (%s) se rechaza con 23514 por el trigger',
    async (_nombre, monto) => {
      await rechazadoPorElTrigger(desdeCaja({ monto: '300.00' }, { monto }), `monto ${monto} frente a 300.00`);
    },
  );

  it('criterio 3 a: un pago desde caja registrado por otro usuario que el del egreso se rechaza con 23514 por el trigger', async () => {
    await rechazadoPorElTrigger(
      desdeCaja({ registrado_por: e.secretariaA.id }, { registrado_por: e.adminA.id }),
      'otro usuario',
    );
  });

  it('criterio 3 a: un pago desde caja con la fecha de otro día que la de la caja del egreso se rechaza con 23514 por el trigger', async () => {
    const ayer = enLima('2026-11-10', '10:00');

    await rechazadoPorElTrigger(
      desdeCaja({}, { fecha_pago: '2026-11-10', registrado_en: ayer, actualizado_en: ayer }),
      'caja de otro día',
    );
  });

  it('criterio 3 a: si no ve el entrenador (de otra academia, o inexistente), no juzga y responde la llave: 23503', async () => {
    for (const quien of [entrenadorB.id, randomUUID(), e.adminB.id]) {
      const error = await errorDe(insertarPagoCrudo(rol, e.A.id, externo({}, quien)));
      expect(error?.code, `entrenador ${quien}`).toBe('23503');
    }
  });

  it('criterio 3 a: si no ve el movimiento (de otra academia, o inexistente), no juzga y responde la llave: 23503', async () => {
    const cajaB = await crearCajaDePrueba(e.B.id, e.secretariaB.id);
    const deB = await sembrarPagoDesdeCaja(e.B.id, entrenadorB.id, e.secretariaB.id, cajaB);
    const antes = (await leerPagosEntrenadores(e.A.id)).length;
    const antesB = await leerPagosEntrenadores(e.B.id);

    for (const movimientoId of [deB.movimientoCajaId!, randomUUID()]) {
      const error = await errorDe(
        insertarPagoCrudo(rol, e.A.id, filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, movimientoId)),
      );
      expect(error?.code, `movimiento ${movimientoId}`).toBe('23503');
    }

    expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(antes);
    expect(await leerPagosEntrenadores(e.B.id)).toEqual(antesB);
  });
});

describe.each(ROLES)('criterio 3 a: pagos_entrenadores_coherente al actualizar, como %s', (rol) => {
  let e: EscenarioPagos;
  let entrenador: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenador = await crearEntrenadorDePrueba(e.A.id);
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  const anulacion = (sobre: ColumnasDePagoEntrenador = {}): ColumnasDePagoEntrenador => ({
    estado: 'ANULADO',
    anulado_por: e.adminA.id,
    anulado_en: ANULADO_EN,
    motivo_anulacion: 'Monto equivocado',
    actualizado_en: ANULADO_EN,
    ...sobre,
  });

  /** El `UPDATE` falla con 23514 por el trigger y la fila queda como estaba. */
  async function actualizacionRechazada(id: string, cambios: ColumnasDePagoEntrenador, que: string): Promise<void> {
    const antes = await leerPagoEntrenador(e.A.id, id);

    const error = await errorDe(actualizarPagoCrudo(rol, e.A.id, id, cambios));

    expect(error, `${que}: debía fallar por ${TRIGGER_COHERENTE}`).toBeDefined();
    expect([error?.code, error?.constraint], que).toEqual(['23514', TRIGGER_COHERENTE]);
    expect(await leerPagoEntrenador(e.A.id, id), `${que}: la fila no cambió`).toEqual(antes);
  }

  it('criterio 3 a (control): de CANCELADO a ANULADO con quién, cuándo, el motivo y actualizado_en se acepta, con un pago externo y con uno desde caja', async () => {
    const cajaA = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    const externo = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    const desdeCaja = await sembrarPagoDesdeCaja(e.A.id, entrenador.id, e.secretariaA.id, cajaA);

    await actualizarPagoCrudo(rol, e.A.id, externo.id, anulacion());
    await actualizarPagoCrudo(rol, e.A.id, desdeCaja.id, anulacion());

    expect(await leerPagoEntrenador(e.A.id, externo.id)).toMatchObject({ estado: 'ANULADO', anulado_por: e.adminA.id });
    expect(await leerPagoEntrenador(e.A.id, desdeCaja.id)).toMatchObject({
      estado: 'ANULADO',
      movimiento_caja_id: desdeCaja.movimientoCajaId,
    });
  });

  it('criterio 3 a: de ANULADO a CANCELADO (aunque se vacíe la anulación y el CHECK lo deje pasar) se rechaza con 23514 por el trigger', async () => {
    const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    await anularPagoSembrado(e.A.id, pago.id, e.adminA.id);

    await actualizacionRechazada(
      pago.id,
      {
        estado: 'CANCELADO',
        anulado_por: null,
        anulado_en: null,
        motivo_anulacion: null,
        actualizado_en: ANULADO_EN,
      },
      'ANULADO a CANCELADO',
    );
  });

  it.each([
    ['el motivo', { motivo_anulacion: 'Otro motivo de anulación' }],
    ['quién anuló', { anulado_por: 'OTRO_ADMIN' }],
    ['cuándo se anuló', { anulado_en: '2026-11-11T18:00:00.000Z' }],
    ['actualizado_en', { actualizado_en: '2026-11-11T18:00:00.000Z' }],
    [
      'otra anulación completa (cuándo y por qué)',
      { anulado_en: '2026-11-11T18:00:00.000Z', motivo_anulacion: 'Otro motivo' },
    ],
  ] as [string, ColumnasDePagoEntrenador][])(
    'criterio 3 a: un pago ANULADO no cambia nunca (%s): 23514 por el trigger',
    async (nombre, sobre) => {
      const otroAdmin = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });
      const cambios = { ...sobre };
      if (cambios['anulado_por'] === 'OTRO_ADMIN') cambios['anulado_por'] = otroAdmin.id;
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
      await anularPagoSembrado(e.A.id, pago.id, e.adminA.id);

      await actualizacionRechazada(pago.id, cambios, `ANULADO cambia ${nombre}`);
    },
  );

  it('criterio 3 a: un UPDATE CANCELADO a CANCELADO (solo actualizado_en) no es una transición admitida: 23514 por el trigger', async () => {
    const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);

    await actualizacionRechazada(pago.id, { actualizado_en: ANULADO_EN }, 'CANCELADO a CANCELADO');
  });
});

describe('criterio 3 a: pagos_entrenadores_coherente al actualizar, como dueño: ninguna otra columna cambia', () => {
  let e: EscenarioPagos;
  let entrenador: UsuarioDePrueba;
  let otroEntrenador: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenador = await crearEntrenadorDePrueba(e.A.id);
    otroEntrenador = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Rosa', apellidos: 'Linares Paz' });
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  const anulacion = (): ColumnasDePagoEntrenador => ({
    estado: 'ANULADO',
    anulado_por: e.adminA.id,
    anulado_en: ANULADO_EN,
    motivo_anulacion: 'Monto equivocado',
    actualizado_en: ANULADO_EN,
  });

  // Cada cambio se prueba solo (sobre un pago CANCELADO) y junto con una anulación válida: el trigger solo admite que cambien las columnas de la anulación y `actualizado_en`.
  const CAMBIOS: [string, (e: EscenarioPagos, otro: UsuarioDePrueba) => ColumnasDePagoEntrenador][] = [
    ['concepto', () => ({ concepto: 'Otro concepto' })],
    ['monto', () => ({ monto: '1.00' })],
    ['periodo', () => ({ periodo: '2026-10-01' })],
    ['fecha_pago', () => ({ fecha_pago: '2026-11-09' })],
    ['entrenador_id', (_e, otro) => ({ entrenador_id: otro.id })],
    ['registrado_por', (esc) => ({ registrado_por: esc.adminA2.id })],
    ['clave_idempotencia', () => ({ clave_idempotencia: randomUUID() })],
    ['registrado_en', () => ({ registrado_en: '2026-11-11T14:00:00.000Z' })],
  ];

  it.each(CAMBIOS)(
    'criterio 3 a: cambiar %s de un pago CANCELADO (solo) responde 23514 por el trigger, y la fila no cambia',
    async (nombre, cambio) => {
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
      const antes = await leerPagoEntrenador(e.A.id, pago.id);

      const error = await errorDe(
        actualizarPagoCrudo('propietario', e.A.id, pago.id, {
          ...cambio(e, otroEntrenador),
          actualizado_en: ANULADO_EN,
        }),
      );

      expect([error?.code, error?.constraint], `cambiar ${nombre}`).toEqual(['23514', TRIGGER_COHERENTE]);
      expect(await leerPagoEntrenador(e.A.id, pago.id)).toEqual(antes);
    },
  );

  it.each(CAMBIOS)(
    'criterio 3 a: cambiar %s junto con una anulación válida responde 23514 por el trigger, y el pago sigue CANCELADO',
    async (nombre, cambio) => {
      const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
      const antes = await leerPagoEntrenador(e.A.id, pago.id);

      const error = await errorDe(
        actualizarPagoCrudo('propietario', e.A.id, pago.id, {
          ...anulacion(),
          ...cambio(e, otroEntrenador),
        }),
      );

      expect([error?.code, error?.constraint], `anular y cambiar ${nombre}`).toEqual(['23514', TRIGGER_COHERENTE]);
      expect(await leerPagoEntrenador(e.A.id, pago.id)).toEqual(antes);
    },
  );

  it('criterio 3 a: un pago ANULADO tampoco cambia el concepto ni ninguna otra columna congelada, como dueño', async () => {
    const pago = await sembrarPagoExterno(e.A.id, entrenador.id, e.adminA.id);
    await anularPagoSembrado(e.A.id, pago.id, e.adminA.id);
    const antes = await leerPagoEntrenador(e.A.id, pago.id);

    for (const [nombre, cambio] of CAMBIOS) {
      const error = await errorDe(
        actualizarPagoCrudo('propietario', e.A.id, pago.id, {
          ...cambio(e, otroEntrenador),
          actualizado_en: ANULADO_EN,
        }),
      );
      expect([error?.code, error?.constraint], `ANULADO cambia ${nombre}`).toEqual(['23514', TRIGGER_COHERENTE]);
    }

    expect(await leerPagoEntrenador(e.A.id, pago.id)).toEqual(antes);
  });
});

describe.each(ROLES)('criterio 3 b: movimientos_caja_pago_entrenador_con_pago al confirmar, como %s', (rol) => {
  let e: EscenarioPagos;
  let caja: CajaDePrueba;
  let entrenador: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    entrenador = await crearEntrenadorDePrueba(e.A.id);
  });
  beforeEach(exigirTablaDePagosEntrenadores);

  const egreso = async (sobre: Columnas = {}): Promise<Columnas> =>
    filaDeEgresoDePago(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id), sobre);

  /** El `COMMIT` falla con 23514 por el trigger diferido y no queda ningún movimiento ni pago nuevo. */
  async function confirmacionRechazada(pasos: Parameters<typeof ejecutarPasos>[2], que: string): Promise<void> {
    const movimientosAntes = (await leerMovimientos(e.A.id)).length;
    const pagosAntes = (await leerPagosEntrenadores(e.A.id)).length;

    const error = await errorDe(ejecutarPasos(rol, e.A.id, pasos));

    expect(error, `${que}: debía fallar al confirmar`).toBeDefined();
    expect([error?.code, error?.constraint], que).toEqual(['23514', TRIGGER_CON_PAGO]);
    expect(await leerMovimientos(e.A.id), `${que}: ningún movimiento nuevo`).toHaveLength(movimientosAntes);
    expect(await leerPagosEntrenadores(e.A.id), `${que}: ningún pago nuevo`).toHaveLength(pagosAntes);
  }

  it('criterio 3 b: un egreso PAGO_ENTRENADOR sin su pago responde 23514 al confirmar (por el trigger diferido), y no queda nada', async () => {
    const solo = await egreso();

    await confirmacionRechazada([pasoDeInsertarMovimiento(e.A.id, solo)], 'un egreso sin pago');
  });

  it('criterio 3 b: dos egresos PAGO_ENTRENADOR con un solo pago (el de uno) responden 23514 al confirmar, y no queda ninguno', async () => {
    const primero = await egreso();
    const segundo = await egreso({ numero: (primero['numero'] as number) + 1 });
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, primero['id'] as string);

    await confirmacionRechazada(
      [
        pasoDeInsertarMovimiento(e.A.id, primero),
        pasoDeInsertarMovimiento(e.A.id, segundo),
        pasoDeInsertarPago(e.A.id, pago),
      ],
      'dos egresos y un pago',
    );
  });

  it('criterio 3 b: un egreso PAGO_ENTRENADOR con un pago que no lo apunta (un pago externo) responde 23514 al confirmar', async () => {
    const solo = await egreso();
    const externo = filaDePagoExterno(entrenador.id, e.adminA.id);

    await confirmacionRechazada(
      [pasoDeInsertarMovimiento(e.A.id, solo), pasoDeInsertarPago(e.A.id, externo)],
      'un egreso y un pago externo',
    );
  });

  it('criterio 3 b (control): el egreso y después el pago que lo apunta, en la misma transacción, se confirman', async () => {
    const conPago = await egreso();
    const pago = filaDePagoDesdeCaja(entrenador.id, e.secretariaA.id, conPago['id'] as string);

    await ejecutarPasos(rol, e.A.id, [pasoDeInsertarMovimiento(e.A.id, conPago), pasoDeInsertarPago(e.A.id, pago)]);

    expect((await leerMovimientos(e.A.id)).some((m) => m.id === conPago['id'])).toBe(true);
    expect((await leerPagoEntrenador(e.A.id, pago['id'] as string))?.movimiento_caja_id).toBe(conPago['id']);
  });

  it('criterio 3 b (control): un egreso EGRESO_MENOR sin pago de entrenador se sigue confirmando', async () => {
    const menor = filaEgresoValida(caja.id, e.secretariaA.id, await siguienteNumeroDeCaja(e.A.id, caja.id));

    await ejecutarPasos(rol, e.A.id, [pasoDeInsertarMovimiento(e.A.id, menor)]);

    expect((await leerMovimientos(e.A.id)).find((m) => m.id === menor['id'])?.concepto).toBe('EGRESO_MENOR');
  });

  it('criterio 3 b: la restricción es diferida: la sentencia del egreso sola no falla, y el error sale en el COMMIT', async () => {
    const solo = await egreso();
    const paso = pasoDeInsertarMovimiento(e.A.id, solo);

    await conClienteComo(rol, async (cliente) => {
      await cliente.query('BEGIN');
      await cliente.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
      await expect(cliente.query(paso.sql, paso.valores ?? [])).resolves.toBeDefined();
      const error = await cliente.query('COMMIT').then(
        () => undefined,
        (falla: unknown) => falla as { code?: string; constraint?: string },
      );
      await cliente.query('ROLLBACK').catch(() => undefined);

      expect([error?.code, error?.constraint]).toEqual(['23514', TRIGGER_CON_PAGO]);
    });
    expect((await leerMovimientos(e.A.id)).some((m) => m.id === solo['id'])).toBe(false);
  });
});
