// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  ANTES,
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  columnasDe,
  POR_FILA,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  anularCierreApi,
  anularCierreComoDueno,
  codigoDe,
  cuerpoCierre,
  detallesDe,
  type Escenario017,
  LUNES_7_DIC,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  ACCION_RECUPERACION_ASIGNADA,
  asignarRecuperacionApi,
  cuerpoRecuperacion,
  leerRecuperaciones,
  prepararEscenarioDe017b,
  sembrarRecuperacion,
  vaciarRecuperacionesYCierres,
} from '../../utilidades/escenario-recuperaciones';
import {
  anularYLeerVigencias,
  exigirMigracionDeVigente,
  leerVigencias,
  recuperacionesQueIncumplenLaInvariante,
} from '../../utilidades/escenario-ronda1-017b';
import { en } from '../../utilidades/escenario-asistencia';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 42 (crítico, M-2 de la ronda 1 de la 017b; DR-4, DT-30): la recuperación de un cierre anulado libera su fecha. La migración `<marca>_recuperaciones_cierre_vigente` agrega a `recuperaciones_cierre` la columna
// `vigente boolean NOT NULL DEFAULT true`; pone `vigente = false` en las filas cuyo cierre ya está `ANULADO`; vuelve a crear `recuperaciones_cierre_una_por_dia_key` como índice único parcial `WHERE vigente`; da a
// `aquagestion_app` `UPDATE (vigente)`; y crea el trigger `recuperaciones_cierre_al_anular` (`AFTER UPDATE` de `cierres`, por fila, `SECURITY INVOKER`) que, en la transición `VIGENTE → ANULADO`, pone `vigente = false` en
// todas las recuperaciones de ese cierre en la misma sentencia. `recuperaciones_cierre_coherente` suma: una fila nace con `vigente` verdadero; `vigente` solo pasa de verdadero a falso y solo si su cierre está `ANULADO`; nunca
// vuelve a verdadero; una fila con `vigente` falso no cambia ninguna otra columna (23514). Invariante: `vigente` ⇔ su cierre está `VIGENTE`.
// Como app y como dueño: anular un cierre deja `vigente` falso en todas sus recuperaciones y en ninguna de otro cierre ni de otra academia; dos filas vigentes de la misma clase y fecha, 23505 `recuperaciones_cierre_una_por_dia_key`;
// una no vigente y otra vigente de la misma clase y fecha se aceptan; un `INSERT` con `vigente` falso, un `UPDATE` de falso a verdadero, uno de verdadero a falso con el cierre `VIGENTE` y uno de `fecha` en una fila no vigente, 23514.
// API: con el cierre C1 del lunes 7/12 y la recuperación de su clase el miércoles 9/12 a las 10:00, anulado, y el cierre C2 registrado de nuevo el 7/12 con esa clase afectada, `PUT /api/cierres/{C2}/recuperaciones/{claseId}` con
// el 9/12 a las 10:00 (o a otra hora del 9/12) responde 200 y audita `RECUPERACION_ASIGNADA`; con C1 todavía vigente, la misma asignación en otro cierre vigente sigue respondiendo `HORARIO_NO_PERMITIDO` con `motivo`
// `DIA_DE_LA_CLASE` (DT-30). Los privilegios exactos (`UPDATE (vigente)`) y el índice parcial los fija `modelo-tabla.test.ts` (A8); la migración de datos de los cierres ya anulados se prueba por la forma del catálogo (DT-45).
// Lecturas estrictas elegidas: (1) como en `modelo-triggers.test.ts`, «con el nombre del trigger» es `constraint = recuperaciones_cierre_coherente`; (2) los cierres de los casos de la base son del lunes 7/12/2026 y el martes 8/12
// (todo el día, así que no dependen de la hora de las clases) y las recuperaciones, el sábado 12/12 y el 19/12; cada caso parte sin cierres ni recuperaciones; (3) «en la misma sentencia» se prueba con la transacción: dentro de la
// misma transacción que anula el cierre, ya se ve `vigente` falso, y si la transacción se revierte, nada cambia; (4) como app solo se escribe lo que la app puede (`INSERT` de la fila, `UPDATE` de `fecha` y `vigente`).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const SABADO = '2026-12-12';
const SABADO_19 = '2026-12-19';
const MARTES_8_DIC = '2026-12-08';

describe('criterio 42: el catálogo de la migración de la vigencia', () => {
  beforeEach(exigirMigracionDeVigente);

  it('recuperaciones_cierre tiene la columna vigente boolean NOT NULL DEFAULT true', async () => {
    const columna = (await columnasDe('recuperaciones_cierre')).get('vigente');

    expect(columna, 'falta la columna vigente').toBeDefined();
    expect(columna?.tipo).toBe('boolean');
    expect(columna?.obligatoria).toBe(true);
    expect(columna?.por_defecto).toBe('true');
  });

  it('recuperaciones_cierre_al_anular es un trigger AFTER UPDATE por fila de cierres, común, habilitado para el dueño también, y no de INSERT ni de DELETE', async () => {
    const trigger = (await triggersDe('cierres')).find((t) => t.nombre === 'recuperaciones_cierre_al_anular');

    expect(trigger, 'falta recuperaciones_cierre_al_anular').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'AFTER').toBeFalsy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'no es de INSERT').toBeFalsy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion).toBe(false);
    expect(trigger!.habilitado).toBe('O');
  });

  it('su función es SECURITY INVOKER, con search_path = pg_catalog, public y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('cierres')).find((t) => t.nombre === 'recuperaciones_cierre_al_anular');

    expect(trigger, 'falta recuperaciones_cierre_al_anular').toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(trigger!.configuracion ?? [], `${trigger!.funcion} fija su search_path`).toContain(
      'search_path=pg_catalog, public',
    );
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });

  it('los demás triggers de cierres y de recuperaciones_cierre siguen: la nueva versión de recuperaciones_cierre_coherente no quita ninguno', async () => {
    const deCierres = (await triggersDe('cierres')).map((t) => t.nombre);
    const deRecuperaciones = (await triggersDe('recuperaciones_cierre')).map((t) => t.nombre);

    expect(deCierres).toEqual(
      expect.arrayContaining([
        'cierres_anulacion_sin_asistencias',
        'cierres_sin_superposicion',
        'cierres_transiciones',
      ]),
    );
    expect(deRecuperaciones).toContain('recuperaciones_cierre_coherente');
  });
});

describe.each(ROLES)('criterio 42: la vigencia de las recuperaciones en la base, como %s', (rol) => {
  let e: EscenarioPagos;
  let lunes17Id: string;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    // Un cierre de todo el día del lunes afecta a dos clases: la de las 18:00 y esta de las 17:00 (dos recuperaciones de un mismo cierre).
    // La base de las pruebas se comparte entre los dos roles: si la clase ya existe (la creó el otro rol), se reutiliza.
    const existente = await ejecutarComo(
      'propietario',
      `SELECT id FROM clases WHERE academia_id = $1::uuid AND entrenador_id = $2::uuid AND dia_semana = 1 AND hora_inicio = '17:00' AND activo`,
      [e.A.id, e.entrenadorA.id],
      { academiaId: e.A.id },
    );
    lunes17Id =
      (existente.rows[0] as { id: string } | undefined)?.id ??
      (
        await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
          nivel: 'BASICO',
          dia_semana: 1,
          hora_inicio: '17:00',
        })
      ).id;
  });
  beforeEach(async () => {
    await exigirMigracionDeVigente();
    await vaciarRecuperacionesYCierres();
  });

  const comoRol = (sql: string, parametros: unknown[] = []) =>
    ejecutarComo(rol, sql, parametros, { academiaId: e.A.id });

  async function errorDe(operacion: Promise<unknown>): Promise<{ code?: string; constraint?: string } | undefined> {
    try {
      await operacion;
      return undefined;
    } catch (error) {
      return error as { code?: string; constraint?: string };
    }
  }
  async function rechazada(operacion: Promise<unknown>, code: string, restriccion: string): Promise<void> {
    const error = await errorDe(operacion);
    expect(error, `debía fallar por ${restriccion}`).toBeDefined();
    expect([error?.code, error?.constraint]).toEqual([code, restriccion]);
  }

  /** `INSERT` de una recuperación de A como `rol` (con `vigente` solo si se indica). */
  function insertarRecuperacion(
    cierreId: string,
    claseId: string,
    fecha: string,
    horaInicio: string,
    vigente?: boolean,
  ): Promise<unknown> {
    const fin = `${String(Number(horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;
    const extra = vigente === undefined ? '' : ', vigente';
    const valorExtra = vigente === undefined ? '' : ', $8::boolean';
    return comoRol(
      `INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en${extra})
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::date, $5::time(0), $6::time(0), $7::uuid, TIMESTAMPTZ '2026-11-10 11:00:00-05', $7::uuid, TIMESTAMPTZ '2026-11-10 11:00:00-05'${valorExtra})`,
      [e.A.id, cierreId, claseId, fecha, horaInicio, fin, e.adminA.id, ...(vigente === undefined ? [] : [vigente])],
    );
  }

  /** Un cierre de A del lunes 7/12 (franja de las 18:00) con la recuperación de la clase de los lunes el sábado 12/12 a las 10:00 (vigente). */
  async function delLunes() {
    const cierre = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });
    const recuperacion = await sembrarRecuperacion(
      { e },
      { cierreId: cierre.id, claseId: e.lunes.id, fecha: SABADO, horaInicio: '10:00' },
    );
    return { cierre, recuperacion };
  }

  describe('anular un cierre apaga la vigencia de sus recuperaciones, en la misma transacción', () => {
    it('deja vigente falso en todas las recuperaciones del cierre y en ninguna de otro cierre ni de otra academia', async () => {
      const cierre = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarRecuperacion(
        { e },
        { cierreId: cierre.id, claseId: e.lunes.id, fecha: SABADO, horaInicio: '10:00' },
      );
      await sembrarRecuperacion({ e }, { cierreId: cierre.id, claseId: lunes17Id, fecha: SABADO, horaInicio: '12:00' });
      const otroCierre = await sembrarCierre({ e }, { fecha: MARTES_8_DIC, todoElDia: true });
      await sembrarRecuperacion(
        { e },
        { cierreId: otroCierre.id, claseId: e.martes.id, fecha: SABADO, horaInicio: '14:00' },
      );
      const cierreDeB = await sembrarCierre({ e }, { academia: 'B', fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarRecuperacion(
        { e },
        { academia: 'B', cierreId: cierreDeB.id, claseId: e.lunesB.id, fecha: SABADO, horaInicio: '10:00' },
      );
      expect((await leerVigencias(e.A.id)).every((r) => r.vigente)).toBe(true);

      const { dentro, fuera } = await anularYLeerVigencias(rol, e.A.id, cierre.id, e.adminA.id, true);

      const vigenteDe = (filas: typeof dentro, cierreId: string) =>
        filas.filter((r) => r.cierre_id === cierreId).map((r) => r.vigente);
      expect(vigenteDe(dentro, cierre.id), 'dentro de la misma transacción').toEqual([false, false]);
      expect(vigenteDe(fuera, cierre.id), 'después de confirmar').toEqual([false, false]);
      expect(vigenteDe(fuera, otroCierre.id), 'otro cierre de A').toEqual([true]);
      expect(
        (await leerVigencias(e.B.id)).map((r) => r.vigente),
        'otra academia',
      ).toEqual([true]);
      expect(await recuperacionesQueIncumplenLaInvariante(), 'vigente ⇔ su cierre está VIGENTE').toEqual([]);
    });

    it('si la transacción que anula se revierte, la vigencia no cambia: el cierre sigue vigente y sus recuperaciones también', async () => {
      const { cierre } = await delLunes();

      const { dentro, fuera } = await anularYLeerVigencias(rol, e.A.id, cierre.id, e.adminA.id, false);

      expect(dentro.map((r) => r.vigente)).toEqual([false]);
      expect(fuera.map((r) => [r.vigente, r.cierre_estado])).toEqual([[true, 'VIGENTE']]);
      expect(await recuperacionesQueIncumplenLaInvariante()).toEqual([]);
    });

    it('anular un cierre sin recuperaciones sigue funcionando y no toca las recuperaciones de los demás', async () => {
      const { recuperacion } = await delLunes();
      const sinRecuperaciones = await sembrarCierre({ e }, { fecha: MARTES_8_DIC, todoElDia: true });

      await anularYLeerVigencias(rol, e.A.id, sinRecuperaciones.id, e.adminA.id, true);

      expect((await leerVigencias(e.A.id)).map((r) => [r.id, r.vigente])).toEqual([[recuperacion.id, true]]);
    });
  });

  describe('recuperaciones_cierre_una_por_dia_key mira solo las vigentes', () => {
    it('dos recuperaciones vigentes de la misma clase y fecha (de dos cierres) responden 23505 por recuperaciones_cierre_una_por_dia_key', async () => {
      await delLunes();
      const otroLunes = await sembrarCierre({ e }, { fecha: '2026-12-14', horaInicio: '18:00', horaFin: '19:00' });

      await rechazada(
        insertarRecuperacion(otroLunes.id, e.lunes.id, SABADO, '12:00'),
        '23505',
        'recuperaciones_cierre_una_por_dia_key',
      );
    });

    it('una no vigente y otra vigente de la misma clase y fecha se aceptan (el cierre se anuló y se registró de nuevo)', async () => {
      const { cierre } = await delLunes();
      await anularCierreComoDueno(e.A.id, cierre.id);
      const nuevo = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });

      expect(await errorDe(insertarRecuperacion(nuevo.id, e.lunes.id, SABADO, '10:00'))).toBeUndefined();

      const filas = await leerVigencias(e.A.id);
      expect(filas.map((r) => [r.cierre_id, r.fecha, r.vigente]).sort()).toEqual(
        [
          [cierre.id, SABADO, false],
          [nuevo.id, SABADO, true],
        ].sort(),
      );
      expect(await recuperacionesQueIncumplenLaInvariante()).toEqual([]);
    });

    it('con una recuperación no vigente, una segunda vigente de la misma clase y fecha en otro cierre vuelve a chocar con la primera vigente', async () => {
      const { cierre } = await delLunes();
      await anularCierreComoDueno(e.A.id, cierre.id);
      const segundo = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });
      await insertarRecuperacion(segundo.id, e.lunes.id, SABADO, '10:00');
      const tercero = await sembrarCierre({ e }, { fecha: '2026-12-14', horaInicio: '18:00', horaFin: '19:00' });

      await rechazada(
        insertarRecuperacion(tercero.id, e.lunes.id, SABADO, '12:00'),
        '23505',
        'recuperaciones_cierre_una_por_dia_key',
      );
    });
  });

  describe('las reglas de vigente en recuperaciones_cierre_coherente (23514)', () => {
    it('un INSERT con vigente falso responde 23514 por recuperaciones_cierre_coherente', async () => {
      const cierre = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });

      await rechazada(
        insertarRecuperacion(cierre.id, e.lunes.id, SABADO, '10:00', false),
        '23514',
        'recuperaciones_cierre_coherente',
      );
      expect(await leerRecuperaciones(e.A.id)).toEqual([]);
    });

    it('un INSERT con vigente verdadero explícito se acepta (nace vigente)', async () => {
      const cierre = await sembrarCierre({ e }, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });

      expect(await errorDe(insertarRecuperacion(cierre.id, e.lunes.id, SABADO, '10:00', true))).toBeUndefined();
      expect((await leerVigencias(e.A.id)).map((r) => r.vigente)).toEqual([true]);
    });

    it('un UPDATE de falso a verdadero responde 23514 y la fila sigue no vigente', async () => {
      const { cierre, recuperacion } = await delLunes();
      await anularCierreComoDueno(e.A.id, cierre.id);

      await rechazada(
        comoRol('UPDATE recuperaciones_cierre SET vigente = true WHERE academia_id = $1::uuid AND id = $2::uuid', [
          e.A.id,
          recuperacion.id,
        ]),
        '23514',
        'recuperaciones_cierre_coherente',
      );
      expect((await leerVigencias(e.A.id)).map((r) => r.vigente)).toEqual([false]);
    });

    it('un UPDATE de verdadero a falso con el cierre VIGENTE responde 23514 y la fila sigue vigente', async () => {
      const { recuperacion } = await delLunes();

      await rechazada(
        comoRol('UPDATE recuperaciones_cierre SET vigente = false WHERE academia_id = $1::uuid AND id = $2::uuid', [
          e.A.id,
          recuperacion.id,
        ]),
        '23514',
        'recuperaciones_cierre_coherente',
      );
      expect((await leerVigencias(e.A.id)).map((r) => r.vigente)).toEqual([true]);
    });

    it('un UPDATE de fecha en una fila no vigente responde 23514 y la fecha no cambia', async () => {
      const { cierre, recuperacion } = await delLunes();
      await anularCierreComoDueno(e.A.id, cierre.id);

      await rechazada(
        comoRol('UPDATE recuperaciones_cierre SET fecha = $3::date WHERE academia_id = $1::uuid AND id = $2::uuid', [
          e.A.id,
          recuperacion.id,
          SABADO_19,
        ]),
        '23514',
        'recuperaciones_cierre_coherente',
      );
      expect((await leerVigencias(e.A.id)).map((r) => r.fecha)).toEqual([SABADO]);
    });
  });
});

describe('criterio 42, API: anular un cierre y registrarlo de nuevo libera la fecha de la recuperación', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    await exigirMigracionDeVigente();
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => en(ctx, esc, AHORA_017).admin;
  const FECHA = '2026-12-09';
  const asignar = (cierreId: string, horaInicio = '10:00') =>
    asignarRecuperacionApi(ctx, admin(), cierreId, esc.e.lunes.id, cuerpoRecuperacion({ fecha: FECHA, horaInicio }));
  const cierreDelLunes = () => sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });

  /** C1 con su recuperación el miércoles 9/12 a las 10:00, anulado por la API, y C2 registrado de nuevo el 7/12 por la API: devuelve el id de C2. */
  async function anularYRegistrarDeNuevo(): Promise<{ c1: string; c2: string }> {
    const c1 = await cierreDelLunes();
    const primera = await asignar(c1.id);
    expect(primera.status, primera.texto.slice(0, 300)).toBe(200);
    const anulado = await anularCierreApi(ctx, admin(), c1.id);
    expect(anulado.status, anulado.texto.slice(0, 300)).toBe(200);
    const registrado = await registrarCierreApi(
      ctx,
      admin(),
      cuerpoCierre({ fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' }),
    );
    expect(registrado.status, registrado.texto.slice(0, 300)).toBe(201);
    return { c1: c1.id, c2: (registrado.body?.['cierre'] as { id: string }).id };
  }

  it('el PUT sobre el cierre registrado de nuevo con la misma fecha y hora responde 200 y audita RECUPERACION_ASIGNADA; la de C1 queda no vigente', async () => {
    const { c1, c2 } = await anularYRegistrarDeNuevo();

    const respuesta = await asignar(c2);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body?.['recuperacion']).toMatchObject({ fecha: FECHA });
    const asignaciones = await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA);
    expect(asignaciones.map((fila) => fila.entidad_id).sort()).toEqual([c1, c2].sort());
    expect(Object.fromEntries((await leerVigencias(A())).map((r) => [r.cierre_id, r.vigente]))).toEqual({
      [c1]: false,
      [c2]: true,
    });
    expect(await recuperacionesQueIncumplenLaInvariante()).toEqual([]);
  });

  it('también con otra hora del mismo 9/12 (15:00)', async () => {
    const { c2 } = await anularYRegistrarDeNuevo();

    const respuesta = await asignar(c2, '15:00');

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA)).toHaveLength(2);
    expect((await leerVigencias(A())).filter((r) => r.vigente).map((r) => r.cierre_id)).toEqual([c2]);
  });

  it('una vez asignada la de C2, otra asignación de la misma clase y fecha en un tercer cierre vigente responde HORARIO_NO_PERMITIDO con motivo DIA_DE_LA_CLASE', async () => {
    const { c2 } = await anularYRegistrarDeNuevo();
    expect((await asignar(c2)).status).toBe(200);
    const otroLunes = await sembrarCierre(esc, { fecha: '2026-12-14', horaInicio: '18:00', horaFin: '19:00' });

    const respuesta = await asignar(otroLunes.id, '12:00');

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'HORARIO_NO_PERMITIDO']);
    expect(detallesDe(respuesta)['motivo']).toBe('DIA_DE_LA_CLASE');
    expect((await leerVigencias(A())).filter((r) => r.vigente)).toHaveLength(1);
  });

  it('con C1 todavía vigente, la misma asignación en otro cierre vigente sigue respondiendo HORARIO_NO_PERMITIDO con motivo DIA_DE_LA_CLASE (a la misma hora y a otra), sin escribir', async () => {
    const c1 = await cierreDelLunes();
    const otroLunes = await sembrarCierre(esc, { fecha: '2026-12-14', horaInicio: '18:00', horaFin: '19:00' });
    expect((await asignar(c1.id)).status).toBe(200);

    for (const hora of ['10:00', '12:00']) {
      const respuesta = await asignar(otroLunes.id, hora);

      expect([respuesta.status, codigoDe(respuesta)], `a las ${hora}`).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo'], `a las ${hora}`).toBe('DIA_DE_LA_CLASE');
    }
    expect(await leerRecuperaciones(A())).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERACION_ASIGNADA)).toHaveLength(1);
  });
});
