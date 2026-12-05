// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CIERRE_ANULADO,
  anularCierreComoDueno,
  ACCION_CIERRE_REGISTRADO,
  anularCierreApi,
  CLAVES_DEL_CIERRE,
  cierreDe,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  detalleCierreApi,
  detalleDe,
  type Escenario017,
  leerCierres,
  listaDe,
  listarCierresApi,
  LUNES_7_DIC,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaCompleta } from '../../utilidades/escenario-clases-particulares';
import {
  CLAVES_DE_LA_RECUPERACION,
  codigoDe,
  detallesDe,
  leerRecuperaciones,
  listaDeDetalles,
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
  sembrarRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { type RespuestaApi } from '../../utilidades/inscripciones';

// Criterios 7, 9, 11 y 12 en lo que suma la 017b (HU-41, DR-2, DR-4, DR-8): registrar un cierre cuya franja se cruza con la ventana de una recuperación vigente responde 409 `RECUPERACION_EN_EL_CIERRE` con `detalles.recuperaciones`, después de `CIERRE_SUPERPUESTO` y antes de insertar (criterio 7, crítico); anular un cierre cuando la ventana de una de sus recuperaciones ya empezó responde 409 `RECUPERACION_YA_EMPEZO` (criterio 9, crítico); la lista suma
// `clasesSinRecuperacion` a cada cierre (criterio 11) y el detalle, `recuperacion` (o `null`) a cada clase afectada (criterio 12).
// Lecturas estrictas elegidas: (1) la recuperación es la de la clase del lunes de las 19:00 del entrenador de A, el sábado 12/12/2026 de 19:00 a 20:00, del cierre del lunes 7/12; (2) `detalles.recuperaciones` es una lista no vacía (su forma no se fija); (3) una recuperación de un cierre anulado o de otra academia no impide registrar un cierre; (4) para que la ventana de la recuperación empiece antes que el cierre (el cierre ya empezado se rechaza primero con `CIERRE_YA_EMPEZO`) se usa un cierre del lunes 21/12 con la recuperación del sábado 12/12 (DR-8: antes o después del cierre, dentro del mismo mes);
// (5) anular a las 18:59:59.999 del sábado todavía se puede y a las 19:00:00.000 ya no; (6) `clasesSinRecuperacion` es `clasesAfectadas` menos las clases con recuperación vigente (0 y 0 en un cierre anulado); (7) en el detalle, `recuperacion` trae las claves de `recuperacionSchema` (`fecha`, `horaInicio`, `horaFin`, `asignadaEn`, `actualizadaEn`).

describe('registrar, anular, listar y consultar un cierre con recuperaciones (criterios 7, 9, 11 y 12)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const comoDe = (respuesta: RespuestaApi) => [respuesta.status, codigoDe(respuesta)] as const;
  const delLunes = () =>
    sembrarCierreConRecuperacion(esc, { cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' } });
  const registrar = (sobre: Record<string, unknown> = {}, cookie = esc.cookies.admin) =>
    registrarCierreApi(ctx, cookie, cuerpoCierre({ fecha: SABADO_12_DIC, ...sobre }));

  describe('registrar (criterio 7)', () => {
    it.each([
      ['la misma franja (19:00 a 20:00)', { horaInicio: '19:00', horaFin: '20:00' }],
      ['una franja que la cruza al principio (18:00 a 20:00)', { horaInicio: '18:00', horaFin: '20:00' }],
      ['una franja que la contiene (08:00 a 20:00)', { horaInicio: '08:00', horaFin: '20:00' }],
    ])(
      'un cierre del sábado con %s responde 409 RECUPERACION_EN_EL_CIERRE con la recuperación, sin escribir ni auditar',
      async (_nombre, sobre) => {
        await delLunes();
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await registrar(sobre);

        expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'RECUPERACION_EN_EL_CIERRE']);
        expect(listaDeDetalles(detallesDe(respuesta), 'recuperaciones').length).toBeGreaterThanOrEqual(1);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_CIERRE_REGISTRADO)).toEqual([]);
        expect(await leerCierres(A())).toHaveLength(1);
      },
    );

    it('un cierre de todo el sábado responde 409 RECUPERACION_EN_EL_CIERRE', async () => {
      await delLunes();

      const respuesta = await registrarCierreApi(ctx, esc.cookies.admin, cuerpoCierreTodoElDia(SABADO_12_DIC));

      expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'RECUPERACION_EN_EL_CIERRE']);
    });

    it.each([
      [
        'una franja que solo la toca por delante (18:00 a 19:00)',
        { fecha: SABADO_12_DIC, horaInicio: '18:00', horaFin: '19:00' },
      ],
      ['una franja de la mañana (08:00 a 12:00)', { fecha: SABADO_12_DIC, horaInicio: '08:00', horaFin: '12:00' }],
      ['el domingo a la misma hora', { fecha: '2026-12-13', horaInicio: '19:00', horaFin: '20:00' }],
    ])('un cierre con %s se registra (201)', async (_nombre, sobre) => {
      await delLunes();

      const respuesta = await registrar(sobre);

      expect(cierreDe(respuesta, 201).estado).toBe('VIGENTE');
    });

    it('la recuperación de un cierre anulado o de otra academia no impide registrar el cierre', async () => {
      const { cierre } = await delLunes();
      await sembrarCierreConRecuperacion(esc, {
        claseId: esc.lunes19B.id,
        cierre: { academia: 'B', fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' },
      });
      await anularCierreComoDueno(A(), cierre.id);

      const respuesta = await registrar({ horaInicio: '19:00', horaFin: '20:00' });

      expect(cierreDe(respuesta, 201).estado).toBe('VIGENTE');
    });

    it('CIERRE_SUPERPUESTO va antes que RECUPERACION_EN_EL_CIERRE: una franja que se cruza con otro cierre y con la recuperación responde CIERRE_SUPERPUESTO', async () => {
      await delLunes();
      await sembrarCierre(esc, { fecha: SABADO_12_DIC, horaInicio: '10:00', horaFin: '12:00' });

      const respuesta = await registrarCierreApi(ctx, esc.cookies.admin, cuerpoCierreTodoElDia(SABADO_12_DIC));

      expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CIERRE_SUPERPUESTO']);
    });

    it('el cierre pasado sigue rechazándose antes: PASADO gana a RECUPERACION_EN_EL_CIERRE', async () => {
      await delLunes();

      const respuesta = await registrar(
        { horaInicio: '19:00', horaFin: '20:00' },
        en(ctx, esc, enLima(SABADO_12_DIC, '19:30')).admin,
      );

      expect(comoDe(respuesta)).toEqual([409, 'CIERRE_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe('PASADO');
    });
  });

  describe('anular (criterio 9)', () => {
    /** El cierre del lunes 21/12 de 19:00 a 20:00 con la recuperación del sábado 12/12 a las 19:00: la ventana de la recuperación empieza antes que el cierre. */
    const conRecuperacionAnterior = () =>
      sembrarCierreConRecuperacion(esc, {
        cierre: { fecha: '2026-12-21', horaInicio: '19:00', horaFin: '20:00' },
        recuperacion: { fecha: SABADO_12_DIC, horaInicio: '19:00' },
      });

    it.each([
      ['en el primer instante de la recuperación', '19:00'],
      ['con la recuperación en curso', '19:30'],
      ['con la recuperación terminada', '21:00'],
    ])('%s responde 409 RECUPERACION_YA_EMPEZO, sin escribir ni auditar', async (_nombre, horaDelSabado) => {
      const { cierre } = await conRecuperacionAnterior();
      const cookie = en(ctx, esc, enLima(SABADO_12_DIC, horaDelSabado)).admin;
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await anularCierreApi(ctx, cookie, cierre.id);

      expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CIERRE_ANULADO)).toEqual([]);
      expect((await leerCierres(A()))[0]?.estado).toBe('VIGENTE');
    });

    it('un milisegundo antes de empezar la recuperación todavía se anula: el cierre pasa a ANULADO y la recuperación queda guardada', async () => {
      const { cierre } = await conRecuperacionAnterior();
      const cookie = en(ctx, esc, new Date(enLima(SABADO_12_DIC, '19:00').getTime() - 1)).admin;

      const respuesta = await anularCierreApi(ctx, cookie, cierre.id);

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
      expect((await leerCierres(A()))[0]?.estado).toBe('ANULADO');
      expect(await leerRecuperaciones(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CIERRE_ANULADO)).toHaveLength(1);
    });

    it('con la recuperación todavía lejos, el cierre se anula y la recuperación deja de valer sin borrarse', async () => {
      const { cierre } = await delLunes();

      const respuesta = await anularCierreApi(ctx, esc.cookies.admin, cierre.id);

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
      expect(await leerRecuperaciones(A())).toHaveLength(1);
    });

    it('la recuperación empezada de otro cierre no impide anular un cierre sin recuperaciones', async () => {
      await conRecuperacionAnterior();
      const otro = await sembrarCierre(esc, { fecha: '2026-12-28', horaInicio: '10:00', horaFin: '11:00' });
      const cookie = en(ctx, esc, enLima(SABADO_12_DIC, '19:30')).admin;

      const respuesta = await anularCierreApi(ctx, cookie, otro.id);

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
    });
  });

  describe('la lista (criterio 11)', () => {
    const lista = async () =>
      listaDe(await listarCierresApi(ctx, esc.cookies.admin, '?desde=2026-12-01&hasta=2026-12-31')) as unknown as {
        cierres: ({ id: string } & Record<string, unknown>)[];
      };

    it('cada cierre trae clasesAfectadas y clasesSinRecuperacion: las afectadas menos las que ya tienen recuperación', async () => {
      const conRecuperacion = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarRecuperacion(esc, { cierreId: conRecuperacion.id, claseId: esc.lunes19.id });
      const sinRecuperacion = await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true });
      const anulado = await sembrarCierre(esc, { fecha: '2026-12-21', todoElDia: true, estado: 'ANULADO' });

      const { cierres } = await lista();

      const porId = new Map(cierres.map((cierre) => [cierre.id, cierre]));
      const con = porId.get(conRecuperacion.id);
      const sin = porId.get(sinRecuperacion.id);
      expect(Object.keys(con ?? {}).sort()).toEqual(
        [...CLAVES_DEL_CIERRE, 'clasesAfectadas', 'clasesSinRecuperacion'].sort(),
      );
      expect(con?.['clasesAfectadas']).toBeGreaterThanOrEqual(2);
      expect(con?.['clasesSinRecuperacion']).toBe((con?.['clasesAfectadas'] as number) - 1);
      expect(sin?.['clasesSinRecuperacion']).toBe(sin?.['clasesAfectadas']);
      expect(porId.get(anulado.id)).toMatchObject({ clasesAfectadas: 0, clasesSinRecuperacion: 0 });
    });

    it('la recuperación de otra academia no aparece ni cuenta', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      await sembrarCierreConRecuperacion(esc, {
        claseId: esc.lunes19B.id,
        cierre: { academia: 'B', fecha: LUNES_7_DIC, todoElDia: true },
      });

      const { cierres } = await lista();

      expect(cierres).toHaveLength(1);
      expect(cierres[0]).toMatchObject({ id: cierre.id });
      expect(cierres[0]?.['clasesSinRecuperacion']).toBe(cierres[0]?.['clasesAfectadas']);
    });
  });

  describe('el detalle (criterio 12)', () => {
    it('cada clase afectada trae su recuperación (con las claves de recuperacionSchema) o null', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
      const recuperacion = await sembrarRecuperacion(esc, { cierreId: cierre.id, claseId: esc.lunes19.id });

      const detalle = detalleDe(await detalleCierreApi(ctx, esc.cookies.admin, cierre.id));

      const clases = detalle.clases as unknown as { id: string; recuperacion: Record<string, string> | null }[];
      const conRecuperacion = clases.find((clase) => clase.id === esc.lunes19.id);
      const sinRecuperacion = clases.find((clase) => clase.id === esc.e.lunes.id);
      expect(Object.keys(conRecuperacion?.recuperacion ?? {}).sort()).toEqual(CLAVES_DE_LA_RECUPERACION);
      expect(conRecuperacion?.recuperacion).toMatchObject({ fecha: SABADO_12_DIC });
      expect(new Date(conRecuperacion?.recuperacion?.['asignadaEn'] ?? '').toISOString()).toBe(
        recuperacion.asignadaEn.toISOString(),
      );
      expect(sinRecuperacion).toBeDefined();
      expect(sinRecuperacion?.recuperacion).toBeNull();
      for (const clase of clases) expect(clase).toHaveProperty('recuperacion');
    });

    it('un cierre anulado sigue sin clases afectadas y sin recuperaciones; la recuperación de otra academia no se ve', async () => {
      const anulado = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true, estado: 'ANULADO' });
      const deB = await sembrarCierreConRecuperacion(esc, {
        claseId: esc.lunes19B.id,
        cierre: { academia: 'B', fecha: LUNES_7_DIC, todoElDia: true },
      });

      const detalle = detalleDe(await detalleCierreApi(ctx, esc.cookies.admin, anulado.id));
      const ajeno = await detalleCierreApi(ctx, esc.cookies.admin, deB.cierre.id);

      expect(detalle.clases).toEqual([]);
      expect(ajeno.status).toBe(404);
    });
  });
});
