// spec: 016-clases-particulares (pruebas protegidas)
// A4 aprobado por Bryan el 03/12/2026: la siembra de REALIZADA lleva su asistencia (criterio 29).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo, ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  ANTES,
  POR_FILA,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { crearCajaDePrueba, enLima } from '../../utilidades/caja';
import {
  type EstadoClase,
  exigirTablaDeClasesParticulares,
  leerClasePorId,
  pasosDeAsistenciaDeRealizada,
  pasosDeConfirmacion,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { ejecutarTransaccion } from '../../utilidades/pagos';

// Criterio 2 (crítico, RN-13, 8.8): el trigger `clases_particulares_transiciones` (`BEFORE UPDATE`, por fila, `SECURITY INVOKER`, `search_path` fijo, `REVOKE ALL … FROM PUBLIC`) solo deja `CREADA → AUTORIZADA | CANCELADA`, `AUTORIZADA → PAGADA | CANCELADA` y
// `PAGADA → REALIZADA`, además de quedarse en el mismo estado; una fila `REALIZADA` o `CANCELADA` no cambia nunca, ni con un `UPDATE` que no cambia nada; `alumno_id` y `precio` solo cambian si el estado anterior es `CREADA`; `autorizada_por` y `autorizada_en` no cambian una
// vez escritas. Si no, 23514 con el nombre del trigger. Prueba cada transición permitida y cada prohibida, como app y como dueño; cambiar el precio de una `AUTORIZADA` o una `PAGADA` falla.
// Lecturas estrictas elegidas: (1) «con el nombre del trigger» es `constraint = 'clases_particulares_transiciones'` en el error de PostgreSQL; (2) la transición `AUTORIZADA → PAGADA` solo es válida con su pago confirmado y su ingreso de caja en la misma transacción (criterio 3), así que se
// prueba con ellos; (3) quedarse en el mismo estado permite cambiar el horario y el entrenador (la reprogramación del criterio 13), de una `AUTORIZADA` y de una `PAGADA`; (4) una fila prohibida no cambia: se compara la fila entera antes y después.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TRIGGER = 'clases_particulares_transiciones';
const LUEGO = '2026-11-10T21:00:00.000Z';

describe('criterio 2: el trigger clases_particulares_transiciones existe y es seguro', () => {
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 2: es BEFORE UPDATE por fila (no de INSERT ni de DELETE), un trigger común, habilitado para el dueño también', async () => {
    const trigger = (await triggersDe('clases_particulares')).find((t) => t.nombre === TRIGGER);

    expect(trigger, `falta el trigger ${TRIGGER}`).toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'no es de INSERT').toBeFalsy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion).toBe(false);
    expect(trigger!.habilitado).toBe('O');
  });

  it('criterio 2: su función es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('clases_particulares')).find((t) => t.nombre === TRIGGER);

    expect(trigger, `falta el trigger ${TRIGGER}`).toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(
      (trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor)),
      `${trigger!.funcion} fija su search_path`,
    ).toBe(true);
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });
});

describe.each(ROLES)('criterio 2: transiciones y columnas congeladas, como %s', (rol) => {
  let e: EscenarioPagos;
  let cajaId: string;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    cajaId = (await crearCajaDePrueba(e.A.id, e.secretariaA.id)).id;
  });
  beforeEach(exigirTablaDeClasesParticulares);

  const sembrar = (estado: EstadoClase) => sembrarClase({ e }, { estado });

  /**
   * `UPDATE clases_particulares SET <asignaciones> WHERE id = $1` (el resto de los parámetros desde `$2`); devuelve las filas afectadas. `previos` son pasos de preparación que se
   * ejecutan antes, en la misma transacción (A4: la asistencia de una clase que pasa a `REALIZADA`).
   */
  async function actualizar(
    id: string,
    asignaciones: string,
    valores: unknown[] = [],
    previos: { sql: string; valores?: unknown[] }[] = [],
  ): Promise<number> {
    const sql = `UPDATE clases_particulares SET ${asignaciones} WHERE academia_id = '${e.A.id}'::uuid AND id = $1::uuid`;
    if (previos.length === 0) {
      const resultado = await ejecutarComo(rol, sql, [id, ...valores], { academiaId: e.A.id });
      return resultado.rowCount ?? 0;
    }
    return conClienteComo(rol, async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
        for (const paso of previos) await cliente.query(paso.sql, paso.valores ?? []);
        const resultado = await cliente.query(sql, [id, ...valores]);
        await cliente.query('COMMIT');
        return resultado.rowCount ?? 0;
      } catch (error) {
        await cliente.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  /** El `SET` que lleva una clase al estado `hacia` con las columnas que sus `CHECK` piden (el trigger decide antes que ellos). */
  function haciaEstado(hacia: EstadoClase): { set: string; valores: unknown[] } {
    switch (hacia) {
      case 'AUTORIZADA':
        return {
          set: `estado = 'AUTORIZADA'::estado_clase_particular, autorizada_por = $2::uuid, autorizada_en = $3::timestamptz, actualizado_en = $3::timestamptz`,
          valores: [e.adminA.id, LUEGO],
        };
      case 'CANCELADA':
        return {
          set: `estado = 'CANCELADA'::estado_clase_particular, cancelada_por = $2::uuid, cancelada_en = $3::timestamptz, motivo_cancelacion = 'Una cancelación de prueba', actualizado_en = $3::timestamptz`,
          valores: [e.adminA.id, LUEGO],
        };
      default:
        return {
          set: `estado = '${hacia}'::estado_clase_particular, actualizado_en = $2::timestamptz`,
          valores: [LUEGO],
        };
    }
  }

  /** La clase de `desde` pasa a `hacia`: falla con 23514 por el trigger y la fila queda exactamente como estaba. */
  async function prohibida(desde: EstadoClase, hacia: EstadoClase): Promise<void> {
    const clase = await sembrar(desde);
    const antes = await leerClasePorId(e.A.id, clase.id);
    const { set, valores } = haciaEstado(hacia);

    await expect(actualizar(clase.id, set, valores), `${desde} → ${hacia}`).rejects.toMatchObject({
      code: '23514',
      constraint: TRIGGER,
    });

    expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
  }

  describe('las transiciones permitidas', () => {
    it('CREADA → AUTORIZADA (con quién y cuándo la autorizó)', async () => {
      const clase = await sembrar('CREADA');
      const { set, valores } = haciaEstado('AUTORIZADA');

      expect(await actualizar(clase.id, set, valores)).toBe(1);

      expect(await leerClasePorId(e.A.id, clase.id)).toMatchObject({
        estado: 'AUTORIZADA',
        autorizada_por: e.adminA.id,
      });
    });

    it.each(['CREADA', 'AUTORIZADA'] as const)('%s → CANCELADA (con quién, cuándo y por qué)', async (desde) => {
      const clase = await sembrar(desde);
      const { set, valores } = haciaEstado('CANCELADA');

      expect(await actualizar(clase.id, set, valores)).toBe(1);

      expect(await leerClasePorId(e.A.id, clase.id)).toMatchObject({
        estado: 'CANCELADA',
        cancelada_por: e.adminA.id,
        motivo_cancelacion: 'Una cancelación de prueba',
      });
    });

    it('AUTORIZADA → PAGADA, con su pago confirmado y su ingreso de caja en la misma transacción', async () => {
      const clase = await sembrar('AUTORIZADA');
      const { pasos } = await pasosDeConfirmacion({ e }, clase, cajaId, {
        metodo: 'EFECTIVO',
        instante: enLima('2026-11-11', '09:30'),
      });

      await ejecutarTransaccion(rol, { academiaId: e.A.id }, [
        ...pasos,
        {
          sql: `UPDATE clases_particulares SET estado = 'PAGADA'::estado_clase_particular, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
          valores: [e.A.id, clase.id, LUEGO],
        },
      ]);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('PAGADA');
    });

    it('PAGADA → REALIZADA', async () => {
      const clase = await sembrar('PAGADA');

      expect(
        await actualizar(
          clase.id,
          `estado = 'REALIZADA'::estado_clase_particular, actualizado_en = $2::timestamptz`,
          [LUEGO],
          await pasosDeAsistenciaDeRealizada(clase, e.adminA.id),
        ),
      ).toBe(1);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('REALIZADA');
    });

    it.each(['CREADA', 'AUTORIZADA', 'PAGADA'] as const)(
      '%s → %s con un UPDATE que no cambia el estado (por ejemplo, el horario y el entrenador) se acepta',
      async (estado) => {
        const clase = await sembrar(estado);

        const filas = await actualizar(
          clase.id,
          `fecha = DATE '2026-12-16', hora_inicio = TIME '11:15', duracion_minutos = 90, entrenador_id = $2::uuid, actualizado_en = $3::timestamptz`,
          [e.entrenadorA.id, LUEGO],
        );

        expect(filas).toBe(1);
        expect(await leerClasePorId(e.A.id, clase.id)).toMatchObject({
          estado,
          fecha: '2026-12-16',
          hora_inicio: '11:15',
          duracion_minutos: 90,
        });
      },
    );

    it('una clase CREADA cambia de persona y de precio', async () => {
      const clase = await sembrar('CREADA');
      const otra = await sembrarPersona(e.A.id, { nombres: 'Otra', apellidos: 'Persona' });

      const filas = await actualizar(clase.id, `alumno_id = $2::uuid, precio = 75, actualizado_en = $3::timestamptz`, [
        otra.id,
        LUEGO,
      ]);

      expect(filas).toBe(1);
      expect(await leerClasePorId(e.A.id, clase.id)).toMatchObject({ alumno_id: otra.id, precio: '75.00' });
    });

    it('un UPDATE que escribe el mismo valor de autorizada_por y autorizada_en en una AUTORIZADA se acepta (no cambian)', async () => {
      const clase = await sembrar('AUTORIZADA');
      const antes = await leerClasePorId(e.A.id, clase.id);

      const filas = await actualizar(
        clase.id,
        `autorizada_por = $2::uuid, autorizada_en = $3::timestamptz, actualizado_en = $4::timestamptz`,
        [antes.autorizada_por, antes.autorizada_en, LUEGO],
      );

      expect(filas).toBe(1);
    });
  });

  describe('las transiciones prohibidas fallan con 23514 y el nombre del trigger, y la fila no cambia', () => {
    it.each([
      ['CREADA', 'PAGADA'],
      ['CREADA', 'REALIZADA'],
      ['AUTORIZADA', 'CREADA'],
      ['AUTORIZADA', 'REALIZADA'],
      ['PAGADA', 'CREADA'],
      ['PAGADA', 'AUTORIZADA'],
      ['PAGADA', 'CANCELADA'],
    ] as const)('%s → %s', async (desde, hacia) => {
      await prohibida(desde, hacia);
    });

    it.each(['CREADA', 'AUTORIZADA', 'PAGADA', 'CANCELADA'] as const)('REALIZADA → %s', async (hacia) => {
      await prohibida('REALIZADA', hacia);
    });

    it.each(['CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA'] as const)('CANCELADA → %s', async (hacia) => {
      await prohibida('CANCELADA', hacia);
    });

    it.each(['REALIZADA', 'CANCELADA'] as const)(
      'una fila %s no cambia nunca: ni siquiera un UPDATE que no cambia nada (actualizado_en = actualizado_en) ni su horario',
      async (estado) => {
        const clase = await sembrar(estado);
        const antes = await leerClasePorId(e.A.id, clase.id);

        for (const [asignaciones, valores] of [
          ['actualizado_en = actualizado_en', []],
          [`estado = '${estado}'::estado_clase_particular`, []],
          [`fecha = DATE '2026-12-20'`, []],
          [`entrenador_id = $2::uuid`, [e.entrenadorA.id]],
        ] as [string, unknown[]][]) {
          await expect(actualizar(clase.id, asignaciones, valores), asignaciones).rejects.toMatchObject({
            code: '23514',
            constraint: TRIGGER,
          });
        }

        expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
      },
    );
  });

  describe('lo que ya no cambia después de crearse', () => {
    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'el precio de una %s no cambia: 23514 con el nombre del trigger',
      async (estado) => {
        const clase = await sembrar(estado);
        const antes = await leerClasePorId(e.A.id, clase.id);

        for (const precio of ['60', '1', '99999']) {
          await expect(actualizar(clase.id, `precio = ${precio}`), `precio = ${precio}`).rejects.toMatchObject({
            code: '23514',
            constraint: TRIGGER,
          });
        }

        expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
      },
    );

    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'la persona de una %s no cambia: 23514 con el nombre del trigger',
      async (estado) => {
        const clase = await sembrar(estado);
        const otra = await sembrarPersona(e.A.id);
        const antes = await leerClasePorId(e.A.id, clase.id);

        await expect(actualizar(clase.id, `alumno_id = $2::uuid`, [otra.id])).rejects.toMatchObject({
          code: '23514',
          constraint: TRIGGER,
        });

        expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
      },
    );

    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'la autorización de una %s no cambia (ni quién ni cuándo): 23514 con el nombre del trigger',
      async (estado) => {
        const clase = await sembrar(estado);
        const antes = await leerClasePorId(e.A.id, clase.id);

        await expect(actualizar(clase.id, `autorizada_por = $2::uuid`, [e.adminA2.id])).rejects.toMatchObject({
          code: '23514',
          constraint: TRIGGER,
        });
        await expect(
          actualizar(clase.id, `autorizada_en = $2::timestamptz`, [
            new Date(antes.autorizada_en!.getTime() + 60_000).toISOString(),
          ]),
        ).rejects.toMatchObject({ code: '23514', constraint: TRIGGER });

        expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
      },
    );

    it('una AUTORIZADA que se cancela conserva su autorización', async () => {
      const clase = await sembrar('AUTORIZADA');
      const antes = await leerClasePorId(e.A.id, clase.id);
      const { set, valores } = haciaEstado('CANCELADA');

      await actualizar(clase.id, set, valores);

      expect(await leerClasePorId(e.A.id, clase.id)).toMatchObject({
        autorizada_por: antes.autorizada_por,
        autorizada_en: antes.autorizada_en,
      });
    });
  });
});
