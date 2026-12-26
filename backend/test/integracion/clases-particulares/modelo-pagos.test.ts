// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 17): `pagos.cobro_id` reemplaza a `matricula_id` (columna, CHECK «de cobro o clase particular» e índice del pago abierto). No se cambió nada más.
// A4 aprobado por Bryan el 03/12/2026: la siembra de REALIZADA lleva su asistencia (criterio 29).
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  ANTES,
  columnasDe,
  indicesDe,
  llavesForaneasDe,
  POR_FILA,
  privilegiosDeColumna,
  privilegiosDeTabla,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { crearCajaDePrueba } from '../../utilidades/caja';
import {
  type ClaseSembrada,
  type EstadoClase,
  exigirTablaDeClasesParticulares,
  filaDePagoDeClase,
  leerClasePorId,
  leerPagosDeClases,
  pasosDeAprobacion,
  pasosDeAsistenciaDeRealizada,
  pasosDeConfirmacion,
  sembrarClase,
  sembrarPersona,
  sqlInsertarPagoDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearMatriculaDeApoyo, ejecutarTransaccion, leerPagos } from '../../utilidades/pagos';

// Criterio 3 (crítico, RN-13, HU-24, D-03, D-23): la misma migración, en `pagos`: `matricula_id` admite nulos; suma `clase_particular_id uuid` nulo con la llave compuesta `(academia_id, clase_particular_id, alumno_id)` → `clases_particulares (academia_id, id, alumno_id)`, sin
// cascada; `CHECK pagos_de_cobro_o_clase_particular` (exactamente una de las dos columnas no nula) y `CHECK pagos_clase_particular_concepto` (con `clase_particular_id`, el concepto es `CLASE_PARTICULAR`; DT-3); el índice único parcial `pagos_un_abierto_por_clase_particular` (`academia_id,
// clase_particular_id`, con `PENDIENTE_VERIFICACION` o `CONFIRMADO`). Y dos triggers: `pagos_clase_particular_cobrable` (`BEFORE INSERT`, por fila: con `clase_particular_id`, lee la clase con `FOR SHARE` y rechaza con 23514 si no está `AUTORIZADA` o si `monto` no es igual a su `precio`) y
// `clases_particulares_pago_coherente` (de restricción, diferido, en `clases_particulares` y en `pagos`: al confirmar, una clase `PAGADA` o `REALIZADA` tiene exactamente un pago `CONFIRMADO`; una `AUTORIZADA` no tiene pago `CONFIRMADO`; una `CREADA` o `CANCELADA` no tiene pago abierto; cierra por
// defecto). Los privilegios de `aquagestion_app` sobre `pagos` no cambian. Prueba como app y como dueño: un pago con las dos columnas o con ninguna (23514); uno de clase particular con concepto `MENSUALIDAD` (23514); de una clase `CREADA`, `PAGADA` o `CANCELADA`, o con un monto distinto del
// precio (23514); dos pagos abiertos de la misma clase (23505); una clase que pasa a `PAGADA` sin pago confirmado, o a `CANCELADA` con un pago pendiente (23514 al confirmar); una clase de otra academia o de otro alumno (23503). Los pagos de matrícula existentes y sus pruebas no cambian.
// Lecturas estrictas elegidas: (1) el pago de una clase de otra academia se escribe con el contexto de A: la fila de la clase de B no se ve y responde la llave (23503); (2) «al confirmar» es el `COMMIT` (o el `UPDATE`/`INSERT` si la transacción hizo `SET CONSTRAINTS clases_particulares_pago_coherente
// IMMEDIATE`); (3) un pago `CONFIRMADO` necesita su ingreso en la caja en la misma transacción (criterio 5 de 007), así que los casos de confirmación lo escriben; (4) el orden de las sentencias dentro de la transacción es libre mientras la clase esté `AUTORIZADA` cuando se inserta el pago.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

async function restriccionesDe(tabla: string): Promise<string[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT c.conname AS nombre FROM pg_catalog.pg_constraint c WHERE c.conrelid = ('public.' || $1)::regclass AND c.contype = 'c'`,
    [tabla],
  );
  return (rows as { nombre: string }[]).map((fila) => fila.nombre);
}

async function triggersDiferidosDe(
  tabla: string,
): Promise<{ nombre: string; diferible: boolean; diferido: boolean; porFila: boolean; tipo: number }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.tgname AS nombre, t.tgdeferrable AS diferible, t.tginitdeferred AS diferido, (t.tgtype::int & 1) = 1 AS "porFila", t.tgtype::int AS tipo
       FROM pg_catalog.pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgconstraint <> 0`,
    [tabla],
  );
  return rows as { nombre: string; diferible: boolean; diferido: boolean; porFila: boolean; tipo: number }[];
}

describe('criterio 3: lo que cambia en pagos (catálogo)', () => {
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 3: cobro_id admite nulos y clase_particular_id es un uuid nulo', async () => {
    const columnas = await columnasDe('pagos');

    expect(columnas.get('cobro_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(columnas.get('clase_particular_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
  });

  it('criterio 3: la llave (academia_id, clase_particular_id, alumno_id) apunta a clases_particulares (academia_id, id, alumno_id) y no borra en cascada', async () => {
    const llave = (await llavesForaneasDe('pagos')).find((l) => l.destino === 'clases_particulares');

    expect(llave, 'falta la llave compuesta a clases_particulares').toBeDefined();
    expect(llave?.columnas).toEqual(['academia_id', 'clase_particular_id', 'alumno_id']);
    expect(llave?.destinos).toEqual(['academia_id', 'id', 'alumno_id']);
    expect(['a', 'r'], `ON DELETE ${llave?.al_borrar}`).toContain(llave?.al_borrar);
  });

  it('criterio 3: existen los CHECK pagos_de_cobro_o_clase_particular y pagos_clase_particular_concepto', async () => {
    const restricciones = await restriccionesDe('pagos');

    expect(restricciones).toContain('pagos_de_cobro_o_clase_particular');
    expect(restricciones).toContain('pagos_clase_particular_concepto');
  });

  it('criterio 3: pagos_un_abierto_por_clase_particular es un único parcial sobre (academia_id, clase_particular_id) de los pagos pendientes o confirmados', async () => {
    const indice = (await indicesDe('pagos')).find((i) => i.nombre === 'pagos_un_abierto_por_clase_particular');

    expect(indice, 'falta el índice pagos_un_abierto_por_clase_particular').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'clase_particular_id']);
    expect(indice?.parcial).toMatch(/PENDIENTE_VERIFICACION/);
    expect(indice?.parcial).toMatch(/CONFIRMADO/);
    expect(indice?.parcial, 'un RECHAZADO no cuenta').not.toMatch(/RECHAZADO/);
  });

  it('criterio 3: el pago abierto por cobro (039b) es un único parcial sobre (academia_id, cobro_id)', async () => {
    const indice = (await indicesDe('pagos')).find((i) => i.nombre === 'pagos_un_abierto_por_cobro');

    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'cobro_id']);
  });

  it('criterio 3: pagos_clase_particular_cobrable es BEFORE INSERT por fila, un trigger común, SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('pagos')).find((t) => t.nombre === 'pagos_clase_particular_cobrable');

    expect(trigger, 'falta el trigger pagos_clase_particular_cobrable').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion).toBe(false);
    expect(trigger!.habilitado).toBe('O');
    expect(trigger!.security_definer).toBe(false);
    expect((trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor))).toBe(true);
    expect(trigger!.ejecuta_public, 'REVOKE ALL … FROM PUBLIC').toBe(false);
  });

  it.each(['clases_particulares', 'pagos'])(
    'criterio 3: %s tiene el trigger de restricción clases_particulares_pago_coherente, por fila y DEFERRABLE INITIALLY DEFERRED, de INSERT y UPDATE',
    async (tabla) => {
      const trigger = (await triggersDiferidosDe(tabla)).find((t) => t.nombre === 'clases_particulares_pago_coherente');

      expect(trigger, `falta clases_particulares_pago_coherente en ${tabla}`).toBeDefined();
      expect(trigger!.diferible, 'DEFERRABLE').toBe(true);
      expect(trigger!.diferido, 'INITIALLY DEFERRED').toBe(true);
      expect(trigger!.porFila, 'por fila').toBe(true);
      expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
      expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
      expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    },
  );

  it('criterio 3: la función de los dos triggers diferidos es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    for (const tabla of ['clases_particulares', 'pagos']) {
      const trigger = (await triggersDe(tabla)).find((t) => t.nombre === 'clases_particulares_pago_coherente');

      expect(trigger, `falta el trigger en ${tabla}`).toBeDefined();
      expect(trigger!.es_restriccion).toBe(true);
      expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
      expect((trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor))).toBe(true);
      expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
    }
  });

  it('criterio 3: los privilegios de aquagestion_app sobre pagos no cambian: SELECT e INSERT y UPDATE solo de las seis columnas de la 007', async () => {
    expect(await privilegiosDeTabla('pagos')).toMatchObject({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
    });
    const { actualizables } = await privilegiosDeColumna('pagos');

    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'estado', 'motivo_rechazo', 'numero_ticket', 'verificado_en', 'verificado_por'].sort(),
    );
  });
});

describe.each(ROLES)('criterio 3: pagos de una clase particular, como %s', (rol) => {
  let e: EscenarioPagos;
  let cajaId: string;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    cajaId = (await crearCajaDePrueba(e.A.id, e.secretariaA.id)).id;
  });
  beforeEach(exigirTablaDeClasesParticulares);

  const sembrar = (estado: EstadoClase = 'AUTORIZADA', sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase({ e }, { estado, ...sobre });
  const contexto = () => ({ academiaId: e.A.id });
  const instantaneaDePagos = async () => JSON.stringify([await leerPagosDeClases(e.A.id), await leerPagos(e.A.id)]);

  /** El `INSERT` de un pago (pendiente por defecto), con el rol de la prueba, en su propia transacción. */
  async function insertarPago(
    clase: ClaseSembrada,
    opciones: Parameters<typeof filaDePagoDeClase>[2] = {},
  ): Promise<string> {
    const fila = filaDePagoDeClase({ e }, clase, opciones);
    const { sql, valores } = sqlInsertarPagoDeClase(e.A.id, fila);
    await ejecutarComo(rol, sql, valores, contexto());
    return fila['id'] as string;
  }

  /** El pago se rechaza con `code` (y, si se indica, por esa restricción) y no queda ningún pago nuevo. */
  async function rechazado(
    clase: ClaseSembrada,
    opciones: Parameters<typeof filaDePagoDeClase>[2],
    code: string,
    restriccion?: string,
  ): Promise<void> {
    const antes = await instantaneaDePagos();
    await expect(insertarPago(clase, opciones)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await instantaneaDePagos()).toBe(antes);
  }

  const pasoClaseA = (claseId: string, estado: 'PAGADA' | 'REALIZADA' | 'CANCELADA') => ({
    sql:
      estado === 'CANCELADA'
        ? `UPDATE clases_particulares SET estado = 'CANCELADA'::estado_clase_particular, cancelada_por = $3::uuid, cancelada_en = now(), motivo_cancelacion = 'Una cancelación de prueba', actualizado_en = now()
            WHERE academia_id = $1::uuid AND id = $2::uuid`
        : `UPDATE clases_particulares SET estado = '${estado}'::estado_clase_particular, actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid`,
    valores: estado === 'CANCELADA' ? [e.A.id, claseId, e.adminA.id] : [e.A.id, claseId],
  });

  describe('lo que se acepta', () => {
    it('un Yape pendiente de una clase AUTORIZADA por su precio: queda sin matrícula, con la clase, el concepto CLASE_PARTICULAR y el monto', async () => {
      const clase = await sembrar();

      const id = await insertarPago(clase);

      const guardado = (await leerPagosDeClases(e.A.id)).find((p) => p.id === id);
      expect(guardado).toMatchObject({
        alumno_id: clase.alumnoId,
        matricula_id: null,
        clase_particular_id: clase.id,
        concepto: 'CLASE_PARTICULAR',
        estado: 'PENDIENTE_VERIFICACION',
        monto: '50.00',
      });
    });

    it('el pago en efectivo confirmado, su ingreso de caja y la clase PAGADA en la misma transacción', async () => {
      const clase = await sembrar();
      const { pasos, pagoId } = await pasosDeConfirmacion({ e }, clase, cajaId, { metodo: 'EFECTIVO' });

      await ejecutarTransaccion(rol, contexto(), [...pasos, pasoClaseA(clase.id, 'PAGADA')]);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('PAGADA');
      expect((await leerPagosDeClases(e.A.id)).find((p) => p.id === pagoId)?.estado).toBe('CONFIRMADO');
    });

    it('la aprobación de un Yape pendiente (el pago pasa a CONFIRMADO, entra a la caja y la clase pasa a PAGADA) en una transacción', async () => {
      const clase = await sembrar();
      const pagoId = await insertarPago(clase);
      const pasos = await pasosDeAprobacion({ e }, clase, pagoId, cajaId, { metodo: 'YAPE' });

      await ejecutarTransaccion(rol, contexto(), [...pasos, pasoClaseA(clase.id, 'PAGADA')]);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('PAGADA');
      expect((await leerPagosDeClases(e.A.id)).find((p) => p.id === pagoId)?.estado).toBe('CONFIRMADO');
    });

    it('un pago rechazado de la misma clase, y después otro pendiente: el rechazado no cuenta como abierto', async () => {
      const clase = await sembrar();
      await insertarPago(clase, { estado: 'RECHAZADO' });

      const nuevo = await insertarPago(clase);

      expect(
        (await leerPagosDeClases(e.A.id))
          .filter((p) => p.clase_particular_id === clase.id)
          .map((p) => p.estado)
          .sort(),
      ).toEqual(['PENDIENTE_VERIFICACION', 'RECHAZADO']);
      expect(nuevo).toBeTruthy();
    });

    it('el pago de una matrícula con concepto CLASE_PARTICULAR se sigue aceptando (DT-3: el CHECK del concepto es solo en un sentido)', async () => {
      const persona = await sembrarPersona(e.A.id);
      const { matriculaId } = await crearMatriculaDeApoyo(e.A.id, persona.id);
      const clase = { id: randomUUID(), academiaId: e.A.id, alumnoId: persona.id, precio: '50' };
      const fila = filaDePagoDeClase({ e }, clase, {
        sobre: { matricula_id: matriculaId, clase_particular_id: null, concepto: 'CLASE_PARTICULAR' },
      });
      const { sql, valores } = sqlInsertarPagoDeClase(e.A.id, fila);

      await ejecutarComo(rol, sql, valores, contexto());

      expect((await leerPagos(e.A.id)).find((p) => p.id === fila['id'])).toMatchObject({
        matricula_id: matriculaId,
        concepto: 'CLASE_PARTICULAR',
      });
    });
  });

  describe('exactamente una de las dos columnas y el concepto', () => {
    it('un pago de un cobro y de una clase particular a la vez se rechaza con 23514 (pagos_de_cobro_o_clase_particular)', async () => {
      const clase = await sembrar();
      const { matriculaId } = await crearMatriculaDeApoyo(e.A.id, clase.alumnoId);

      await rechazado(clase, { sobre: { matricula_id: matriculaId } }, '23514', 'pagos_de_cobro_o_clase_particular');
    });

    it('un pago sin cobro ni clase particular se rechaza con 23514 (pagos_de_cobro_o_clase_particular)', async () => {
      const clase = await sembrar();

      await rechazado(clase, { sobre: { clase_particular_id: null } }, '23514', 'pagos_de_cobro_o_clase_particular');
    });

    it.each(['MENSUALIDAD', 'INSCRIPCION'])(
      'un pago de una clase con concepto %s se rechaza con 23514 (pagos_clase_particular_concepto)',
      async (concepto) => {
        const clase = await sembrar();

        await rechazado(clase, { sobre: { concepto } }, '23514', 'pagos_clase_particular_concepto');
      },
    );
  });

  describe('solo se paga una clase autorizada, por su precio (trigger pagos_clase_particular_cobrable)', () => {
    it.each(['CREADA', 'PAGADA', 'REALIZADA', 'CANCELADA'] as const)(
      'un pago de una clase %s se rechaza con 23514',
      async (estado) => {
        const clase = await sembrar(estado);

        await rechazado(clase, {}, '23514');
        await rechazado(clase, { metodo: 'EFECTIVO', estado: 'CONFIRMADO' }, '23514');
      },
    );

    it.each([
      ['uno menos', '49.00'],
      ['uno más', '51.00'],
      ['un céntimo más', '50.01'],
      ['los céntimos del precio sin cobrar', '0.50'],
      ['otro orden de magnitud', '500.00'],
    ])('un pago con un monto distinto del precio (%s: %s) se rechaza con 23514', async (_nombre, monto) => {
      const clase = await sembrar();

      await rechazado(clase, { monto }, '23514');
    });

    it('un pago por exactamente el precio de una clase de otro precio (S/ 1 y S/ 99999) se acepta', async () => {
      const barata = await sembrar('AUTORIZADA', { precio: '1' });
      const cara = await sembrar('AUTORIZADA', { precio: '99999' });

      await insertarPago(barata);
      await insertarPago(cara);

      const pagos = await leerPagosDeClases(e.A.id);
      expect(pagos.find((p) => p.clase_particular_id === barata.id)?.monto).toBe('1.00');
      expect(pagos.find((p) => p.clase_particular_id === cara.id)?.monto).toBe('99999.00');
    });
  });

  describe('un solo pago abierto por clase (pagos_un_abierto_por_clase_particular)', () => {
    it('dos pagos pendientes de la misma clase: el segundo responde 23505 y no queda', async () => {
      const clase = await sembrar();
      await insertarPago(clase);

      await rechazado(clase, {}, '23505', 'pagos_un_abierto_por_clase_particular');
    });

    it('un pago pendiente en una clase y otro en otra clase se aceptan', async () => {
      const una = await sembrar();
      const otra = await sembrar();

      await insertarPago(una);
      await insertarPago(otra);

      expect(
        (await leerPagosDeClases(e.A.id)).filter((p) => p.estado === 'PENDIENTE_VERIFICACION').length,
      ).toBeGreaterThanOrEqual(2);
    });

    it('el mismo número de operación abierto del mismo método en dos pagos (una clase y otra) sigue respondiendo 23505 (pagos_numero_operacion_abierto_key)', async () => {
      const una = await sembrar();
      const otra = await sembrar();
      await insertarPago(una, { numeroOperacion: '7771234' });

      await rechazado(otra, { numeroOperacion: '7771234' }, '23505', 'pagos_numero_operacion_abierto_key');
    });
  });

  describe('la clase y su pago concuerdan al confirmar (trigger diferido clases_particulares_pago_coherente)', () => {
    it('una clase AUTORIZADA que pasa a PAGADA sin ningún pago falla con 23514 al confirmar y no cambia', async () => {
      const clase = await sembrar();
      const antes = await leerClasePorId(e.A.id, clase.id);

      await expect(ejecutarTransaccion(rol, contexto(), [pasoClaseA(clase.id, 'PAGADA')])).rejects.toMatchObject({
        code: '23514',
      });

      expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
    });

    it('una clase AUTORIZADA con un pago pendiente que pasa a PAGADA sin confirmar el pago falla con 23514 al confirmar', async () => {
      const clase = await sembrar();
      await insertarPago(clase);
      const antes = await leerClasePorId(e.A.id, clase.id);

      await expect(ejecutarTransaccion(rol, contexto(), [pasoClaseA(clase.id, 'PAGADA')])).rejects.toMatchObject({
        code: '23514',
      });

      expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
    });

    it('una clase que pasa a CANCELADA con un pago pendiente falla con 23514 al confirmar y no cambia', async () => {
      const clase = await sembrar();
      await insertarPago(clase);
      const antes = await leerClasePorId(e.A.id, clase.id);

      await expect(ejecutarTransaccion(rol, contexto(), [pasoClaseA(clase.id, 'CANCELADA')])).rejects.toMatchObject({
        code: '23514',
      });

      expect(await leerClasePorId(e.A.id, clase.id)).toEqual(antes);
    });

    it('una clase que pasa a CANCELADA con un pago rechazado se acepta (el rechazado no es abierto)', async () => {
      const clase = await sembrar();
      await insertarPago(clase, { estado: 'RECHAZADO' });

      await ejecutarTransaccion(rol, contexto(), [pasoClaseA(clase.id, 'CANCELADA')]);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('CANCELADA');
    });

    it('un pago CONFIRMADO (con su ingreso de caja) de una clase que se queda AUTORIZADA falla con 23514 al confirmar y no queda nada', async () => {
      const clase = await sembrar();
      const { pasos } = await pasosDeConfirmacion({ e }, clase, cajaId, { metodo: 'EFECTIVO' });
      const antes = await instantaneaDePagos();

      await expect(ejecutarTransaccion(rol, contexto(), pasos)).rejects.toMatchObject({ code: '23514' });

      expect(await instantaneaDePagos()).toBe(antes);
      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('AUTORIZADA');
    });

    it('un pago pendiente que se aprueba (CONFIRMADO con su ingreso) sin pasar la clase a PAGADA falla con 23514 al confirmar y el pago sigue pendiente', async () => {
      const clase = await sembrar();
      const pagoId = await insertarPago(clase);
      const pasos = await pasosDeAprobacion({ e }, clase, pagoId, cajaId, { metodo: 'YAPE' });

      await expect(ejecutarTransaccion(rol, contexto(), pasos)).rejects.toMatchObject({ code: '23514' });

      expect((await leerPagosDeClases(e.A.id)).find((p) => p.id === pagoId)?.estado).toBe('PENDIENTE_VERIFICACION');
    });

    it('con SET CONSTRAINTS clases_particulares_pago_coherente IMMEDIATE, pasar la clase a PAGADA sin pago confirmado falla con 23514 en el mismo UPDATE', async () => {
      const clase = await sembrar();

      await expect(
        ejecutarTransaccion(rol, contexto(), [
          { sql: 'SET CONSTRAINTS clases_particulares_pago_coherente IMMEDIATE' },
          pasoClaseA(clase.id, 'PAGADA'),
        ]),
      ).rejects.toMatchObject({ code: '23514' });

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('AUTORIZADA');
    });

    it('una clase PAGADA con su pago confirmado se acepta y pasar a REALIZADA conserva la concordancia', async () => {
      const clase = await sembrar('PAGADA');

      await ejecutarTransaccion(rol, contexto(), [
        ...(await pasosDeAsistenciaDeRealizada(clase, e.adminA.id)),
        pasoClaseA(clase.id, 'REALIZADA'),
      ]);

      expect((await leerClasePorId(e.A.id, clase.id)).estado).toBe('REALIZADA');
    });
  });

  describe('la clase es de la academia y de la persona del pago (llave compuesta)', () => {
    it('el pago de una clase de otra academia se rechaza con 23503', async () => {
      const deB = await sembrarClase({ e }, { academia: 'B', estado: 'AUTORIZADA' });
      const clase = { id: deB.id, academiaId: e.A.id, alumnoId: (await sembrarPersona(e.A.id)).id, precio: deB.precio };
      const antes = await instantaneaDePagos();

      await expect(insertarPago(clase as ClaseSembrada)).rejects.toMatchObject({ code: '23503' });

      expect(await instantaneaDePagos()).toBe(antes);
    });

    it('el pago de una clase inexistente se rechaza con 23503', async () => {
      const real = await sembrar();

      await expect(insertarPago({ ...real, id: randomUUID() })).rejects.toMatchObject({ code: '23503' });
    });

    it('el pago de una clase a nombre de otra persona de la academia se rechaza con 23503', async () => {
      const clase = await sembrar();
      const otra = await sembrarPersona(e.A.id);

      await expect(insertarPago({ ...clase, alumnoId: otra.id })).rejects.toMatchObject({ code: '23503' });
    });
  });
});
