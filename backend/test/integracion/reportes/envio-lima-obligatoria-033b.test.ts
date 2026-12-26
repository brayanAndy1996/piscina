// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarClase, sembrarPagoDeClase } from '../../utilidades/escenario-clases-particulares';
import { sembrarEnVerificacion, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { type AppReportes, crearAppReportes, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import { exigirRutasDe033b } from '../../utilidades/reportes-033b';
import type { Objeto } from '../../utilidades/caja';
import { periodoDe } from '../../utilidades/periodo';

// Spec 033b, criterio 27 (prueba obligatoria no protegida, contra PostgreSQL real): R8 ubica cada pago por la fecha de su envío (`registrado_en`) en hora de Lima, en los bordes del día
// y del año. Un envío del 31/12 a las 23:59:59.999 de Lima es del 31 (04:59:59.999 UTC del 01/01) y uno del 01/01 a las 00:00 de Lima es del 1 (05:00 UTC); un envío del 31/12 a las
// 19:00 de Lima ya es del 01/01 en UTC, pero sigue siendo del 31. Un rechazo que ocurre otro día no mueve el pago: el rechazo se ubica por el envío. El rango de R8 es de días y los dos
// extremos están incluidos. Un pago de una clase particular entra con su concepto y el mes de la fecha de la clase.

const instanteEnLima = (fecha: string, hora: string): Date => new Date(`${fecha}T${hora}-05:00`);

describe('R8 ubica cada pago por la fecha de su envío en Lima (criterio 27)', () => {
  const AHORA = instanteEnLima('2027-01-15', '10:00:00.000');
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let admin: string;
  const operaciones: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
    e = await crearEscenarioDePagos();
    admin = cookiesDePagos(e, AHORA).admin;
    const sembrar = async (clave: string, registradoEn: Date, numeroOperacion: string, apellidos: string) => {
      operaciones[clave] = numeroOperacion;
      await sembrarEnVerificacion(e, {
        nombres: 'Envio',
        apellidos,
        monto: '10.00',
        mes: { anio: 2026, mes: 12 },
        numeroOperacion,
        registradoEn,
      });
    };
    await sembrar('antes', instanteEnLima('2026-12-30', '23:59:59.999'), 'bd-30-2359', 'Del treinta');
    await sembrar('inicio31', instanteEnLima('2026-12-31', '00:00:00.000'), 'bd-31-0000', 'Inicio del treinta y uno');
    await sembrar('noche31', instanteEnLima('2026-12-31', '19:00:00.000'), 'bd-31-1900', 'De las siete');
    await sembrar('fin31', instanteEnLima('2026-12-31', '23:59:59.999'), 'bd-31-2359', 'Fin del treinta y uno');
    await sembrar('inicio1', instanteEnLima('2027-01-01', '00:00:00.000'), 'bd-01-0000', 'Inicio del uno');
    await sembrar('mediodia1', instanteEnLima('2027-01-01', '12:00:00.000'), 'bd-01-1200', 'Del uno al mediodia');
    await sembrar('fin1', instanteEnLima('2027-01-01', '23:59:59.999'), 'bd-01-2359', 'Fin del uno');
    await sembrar('dia2', instanteEnLima('2027-01-02', '00:00:00.000'), 'bd-02-0000', 'Del dos');
    // Enviado el 31/12 y rechazado el 01/01 por la secretaria: es del 31.
    operaciones['rechazadoDespues'] = 'bd-31-2200';
    await sembrarRechazada(e, {
      nombres: 'Envio',
      apellidos: 'Rechazado despues',
      monto: '11.00',
      mes: { anio: 2026, mes: 12 },
      numeroOperacion: 'bd-31-2200',
      registradoEn: instanteEnLima('2026-12-31', '22:00:00.000'),
      verificadoEn: instanteEnLima('2027-01-01', '09:00:00.000'),
    });
  });
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const operacionesDe = async (consulta: string): Promise<unknown[]> => {
    const cuerpo = cuerpoJson(await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, consulta), admin));
    return (cuerpo['pagos'] as Objeto[]).map((pago) => pago['numeroOperacion']);
  };

  it('el 31/12 trae los envíos de 00:00 a 23:59:59.999 de Lima (también el de las 19:00, que en UTC ya es del 01/01) y el rechazado que se resolvió el 01/01, y ninguno del 30 ni del 01', async () => {
    const del31 = await operacionesDe('desde=2026-12-31&hasta=2026-12-31');

    expect(del31).toEqual([
      operaciones['inicio31'],
      operaciones['noche31'],
      operaciones['rechazadoDespues'],
      operaciones['fin31'],
    ]);
  });

  it('el 01/01 trae los envíos de 00:00 a 23:59:59.999 de Lima, y no el rechazado cuyo envío fue el 31/12', async () => {
    const del1 = await operacionesDe('desde=2027-01-01&hasta=2027-01-01');

    expect(del1).toEqual([operaciones['inicio1'], operaciones['mediodia1'], operaciones['fin1']]);
  });

  it('los dos extremos del rango están incluidos: del 31/12 al 01/01 trae los de los dos días, y del 30/12 al 02/01 trae todos', async () => {
    const dosDias = await operacionesDe('desde=2026-12-31&hasta=2027-01-01');
    const todos = await operacionesDe('desde=2026-12-30&hasta=2027-01-02');

    expect(dosDias).toHaveLength(7);
    expect(todos).toHaveLength(9);
    expect(todos[0]).toBe(operaciones['antes']);
    expect(todos[8]).toBe(operaciones['dia2']);
    expect(dosDias).toEqual(todos.slice(1, 8));
  });

  it('los envíos van ordenados por el instante del envío y los totales cuentan lo mismo que la lista', async () => {
    const cuerpo = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, 'desde=2026-12-30&hasta=2027-01-02'), admin),
    );

    const instantes = (cuerpo['pagos'] as Objeto[]).map((pago) => Date.parse(String(pago['enviadoEn'])));
    expect(instantes).toEqual([...instantes].sort((a, b) => a - b));
    expect(cuerpo['totales']).toEqual({
      pendientes: { cantidad: 8, monto: '80.00' },
      rechazados: { cantidad: 1, monto: '11.00' },
    });
  });

  it('un pago de una clase particular entra con el concepto de clase particular y el mes de la fecha de la clase, también rechazado', async () => {
    const clase = await sembrarClase({ e }, { fecha: '2027-02-10' });
    await sembrarPagoDeClase({ e }, clase, {
      estado: 'RECHAZADO',
      numeroOperacion: 'cl-20-0001',
      registradoEn: instanteEnLima('2027-01-10', '09:00:00.000'),
      motivoRechazo: 'Monto de la clase no coincide',
    });

    const cuerpo = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, 'desde=2027-01-10&hasta=2027-01-10'), admin),
    );

    const pagos = cuerpo['pagos'] as Objeto[];
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({
      concepto: 'CLASE_PARTICULAR',
      periodo: periodoDe('2027-02'),
      estado: 'RECHAZADO',
      numeroOperacion: 'cl-20-0001',
      motivoRechazo: 'Monto de la clase no coincide',
    });
  });

  it('un rango sin envíos responde 200 con las listas vacías y los totales en cero', async () => {
    const cuerpo = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, 'desde=2026-06-01&hasta=2026-06-30'), admin),
    );

    expect(cuerpo['pagos']).toEqual([]);
    expect(cuerpo['totales']).toEqual({
      pendientes: { cantidad: 0, monto: '0.00' },
      rechazados: { cantidad: 0, monto: '0.00' },
    });
  });
});
