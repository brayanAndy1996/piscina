import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { enLima } from '../../utilidades/caja';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { camposDelError, crearAppReportes, type AppReportes } from '../../utilidades/reportes';
import { AHORA_034 } from '../../utilidades/reportes-034';
import { R15, rutaDe034b, sembrar034b, type Sembrado034b, totalesDeR15 } from '../../utilidades/reportes-034b';

// Spec 034b, criterios 11 d, 29 y 30 (pruebas obligatorias no protegidas, contra PostgreSQL real): R15 cuadra con la pantalla de cierres (`GET /api/cierres` y `GET /api/cierres/{id}`: las mismas clases afectadas, las mismas
// recuperaciones y la cantidad de alumnos de su lista), un cierre anulado sale sin clases y sin su recuperación, y el periodo admite fechas futuras hasta hoy + 12 meses − 1 día. Los criterios críticos (acceso,
// aislamiento, archivos) los cubren las pruebas protegidas de esta carpeta.

const NOVIEMBRE = 'desde=2026-11-01&hasta=2026-11-30';

interface CierreDeLaLista extends Objeto {
  id: string;
  fecha: string;
  todoElDia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
  estado: string;
  clasesAfectadas: number;
  clasesSinRecuperacion: number;
}

describe('R15 cuadra con la pantalla de cierres (criterio 30)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r15 = (consulta: string) => ctx.http.get(rutaDe034b(R15, undefined, consulta), cookies.admin);
  const lista = async (consulta: string): Promise<CierreDeLaLista[]> => {
    const respuesta = await ctx.http.get(`/api/cierres?${consulta}`, cookies.admin);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as Objeto)['cierres'] as CierreDeLaLista[];
  };
  const detalle = async (id: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(`/api/cierres/${id}`, cookies.admin);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };

  it('cada cierre tiene la misma fecha, franja y estado que en GET /api/cierres, y las mismas clases afectadas y sin recuperación (un cierre anulado, ninguna)', async () => {
    const delReporte = await r15(NOVIEMBRE);
    const delaLista = await lista(NOVIEMBRE);

    expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
    const cierres = delReporte.body?.['cierres'] as Objeto[];
    expect(cierres).toHaveLength(delaLista.length);
    expect(cierres).toHaveLength(s.A.cierres.length);
    for (const [i, cierre] of cierres.entries()) {
      const deLaPantalla = delaLista[i] as CierreDeLaLista;
      const clases = cierre['clases'] as Objeto[];
      expect(
        {
          fecha: cierre['fecha'],
          todoElDia: cierre['todoElDia'],
          horaInicio: cierre['horaInicio'],
          horaFin: cierre['horaFin'],
          estado: cierre['estado'],
          motivo: cierre['motivo'],
          detalle: cierre['detalle'],
        },
        `cierre ${i + 1}`,
      ).toEqual({
        fecha: deLaPantalla.fecha,
        todoElDia: deLaPantalla.todoElDia,
        horaInicio: deLaPantalla.horaInicio,
        horaFin: deLaPantalla.horaFin,
        estado: deLaPantalla.estado,
        motivo: deLaPantalla['motivo'],
        detalle: deLaPantalla['detalle'],
      });
      expect(clases.length, `cierre ${i + 1}: clasesAfectadas`).toBe(deLaPantalla.clasesAfectadas);
      expect(clases.filter((clase) => clase['recuperacion'] === null).length, `cierre ${i + 1}: sin recuperación`).toBe(
        deLaPantalla.clasesSinRecuperacion,
      );
    }
    expect(delReporte.body?.['totales']).toEqual(totalesDeR15(s.A.cierres));
  });

  it('cada cierre tiene las mismas clases y recuperaciones que GET /api/cierres/{id}, y alumnosAfectados es el largo de su lista de alumnos allí', async () => {
    const delReporte = await r15(NOVIEMBRE);
    const delaLista = await lista(NOVIEMBRE);

    const cierres = delReporte.body?.['cierres'] as Objeto[];
    let conAlumnos = 0;
    for (const [i, cierre] of cierres.entries()) {
      const deLaPantalla = await detalle((delaLista[i] as CierreDeLaLista).id);
      const clases = cierre['clases'] as Objeto[];
      const clasesDeLaPantalla = deLaPantalla['clases'] as Objeto[];
      expect(
        clases.map((clase) => (clase['clase'] as Objeto)['id']),
        `cierre ${i + 1}: las clases, en el mismo orden`,
      ).toEqual(clasesDeLaPantalla.map((clase) => clase['id']));
      for (const [j, clase] of clases.entries()) {
        const deLaClase = clasesDeLaPantalla[j] as Objeto;
        expect(clase['alumnosAfectados'], `cierre ${i + 1}, clase ${j + 1}: alumnos afectados`).toBe(
          (deLaClase['alumnos'] as unknown[]).length,
        );
        if ((clase['alumnosAfectados'] as number) > 0) conAlumnos += 1;
        const recuperacion = deLaClase['recuperacion'] as Objeto | null | undefined;
        expect(clase['recuperacion'], `cierre ${i + 1}, clase ${j + 1}: recuperación`).toEqual(
          recuperacion === null || recuperacion === undefined
            ? null
            : {
                fecha: recuperacion['fecha'],
                horaInicio: recuperacion['horaInicio'],
                horaFin: recuperacion['horaFin'],
              },
        );
        expect(clase['clase'], `cierre ${i + 1}, clase ${j + 1}: la clase`).toEqual({
          id: deLaClase['id'],
          nivel: deLaClase['nivel'],
          diaSemana: deLaClase['diaSemana'],
          horaInicio: deLaClase['horaInicio'],
          horaFin: deLaClase['horaFin'],
        });
      }
    }
    expect(conAlumnos, 'premisa: hay clases con alumnos afectados').toBeGreaterThan(0);
  });

  it('un cierre anulado sale con su estado, su anulación y sin clases; GET /api/cierres/{id} también lo dice vacío', async () => {
    const delReporte = await r15(NOVIEMBRE);
    const delaLista = await lista(NOVIEMBRE);

    const cierres = delReporte.body?.['cierres'] as Objeto[];
    const anulados = cierres.filter((cierre) => cierre['estado'] === 'ANULADO');
    expect(anulados).toHaveLength(2);
    for (const cierre of anulados) {
      expect(cierre['clases']).toEqual([]);
      expect(Object.keys(cierre['anulacion'] as Objeto).sort()).toEqual(['en', 'motivo']);
      expect((cierre['anulacion'] as Objeto)['motivo']).toBe('Se anuló para la prueba');
    }
    for (const cierre of cierres.filter((c) => c['estado'] === 'VIGENTE')) expect(cierre['anulacion']).toBeNull();
    for (const deLaPantalla of delaLista.filter((c) => c.estado === 'ANULADO')) {
      expect((await detalle(deLaPantalla.id))['clases']).toEqual([]);
    }
    expect((delReporte.body?.['totales'] as Objeto)['anulados']).toBe(2);
  });

  it('un cierre que se anula después de asignar su recuperación sale anulado, sin clases, y su recuperación ya no cuenta en los totales', async () => {
    const cierre = await sembrarCierre(
      { e },
      {
        fecha: '2026-11-23',
        todoElDia: true,
        motivo: 'OTRO',
        detalle: 'Evento por anular',
        registradoEn: enLima('2026-11-09', '10:00'),
      },
    );
    await sembrarRecuperacion(
      { e },
      {
        cierreId: cierre.id,
        claseId: s.base.A.clases['c1']!.id,
        fecha: '2026-11-28',
        horaInicio: '10:00',
        asignadaEn: enLima('2026-11-10', '10:00'),
      },
    );
    const antes = await r15('desde=2026-11-23&hasta=2026-11-23');
    const anulacion = await ctx.http.enviar('POST', `/api/cierres/${cierre.id}/anulacion`, cookies.admin, {
      motivo: 'Se canceló el evento',
    });
    const despues = await r15('desde=2026-11-23&hasta=2026-11-23');

    expect(anulacion.status, anulacion.texto.slice(0, 300)).toBe(200);
    expect((antes.body?.['totales'] as Objeto)['conRecuperacion']).toBe(1);
    expect(despues.body?.['cierres']).toEqual([
      expect.objectContaining({
        fecha: '2026-11-23',
        estado: 'ANULADO',
        clases: [],
      }),
    ]);
    expect(((despues.body?.['cierres'] as Objeto[])[0] as Objeto)['anulacion']).toMatchObject({
      motivo: 'Se canceló el evento',
    });
    expect(despues.body?.['totales']).toEqual({
      cierres: 1,
      anulados: 1,
      clasesAfectadas: 0,
      conRecuperacion: 0,
      sinRecuperacion: 0,
    });
  });
});

describe('R15 con fechas futuras (criterio 11 d)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
    // Un cierre de todo el día por fecha de interés: un lunes de marzo de 2027, la última fecha que admite el periodo y la que ya no.
    for (const fecha of ['2026-12-01', '2027-03-15', '2027-11-10', '2027-11-11']) {
      await sembrarCierre({ e }, { fecha, todoElDia: true, motivo: 'FERIADO', detalle: `Cierre del ${fecha}` });
    }
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const fechasDe = async (consulta: string): Promise<(string | undefined)[]> => {
    const respuesta = await ctx.http.get(rutaDe034b(R15, undefined, consulta), cookies.admin);
    expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    return [
      respuesta.body?.['desde'] as string,
      respuesta.body?.['hasta'] as string,
      ...(respuesta.body?.['cierres'] as Objeto[]).map((cierre) => cierre['fecha'] as string),
    ];
  };

  it('sin hasta, el último día del mes de hoy (un cierre de diciembre no entra); sin desde, el día 1 del mes de hasta', async () => {
    const noviembre = await fechasDe('');
    expect(noviembre.slice(0, 2)).toEqual(['2026-11-01', '2026-11-30']);
    expect(noviembre).not.toContain('2026-12-01');
    expect(await fechasDe('hasta=2026-12-31')).toEqual(['2026-12-01', '2026-12-31', '2026-12-01']);
  });

  it('con hasta futuro (hasta hoy + 12 meses − 1 día) los cierres futuros entran con sus clases afectadas; un día más es un 400 en hasta', async () => {
    expect(await fechasDe('desde=2027-03-01&hasta=2027-03-31')).toEqual(['2027-03-01', '2027-03-31', '2027-03-15']);
    expect(await fechasDe('desde=2027-11-01&hasta=2027-11-10')).toEqual(['2027-11-01', '2027-11-10', '2027-11-10']);
    const respuesta = await ctx.http.get(
      rutaDe034b(R15, undefined, 'desde=2027-03-01&hasta=2027-03-31'),
      cookies.admin,
    );
    const cierre = (respuesta.body?.['cierres'] as Objeto[])[0] as Objeto;
    expect(cierre['todoElDia']).toBe(true);
    // El 15/03/2027 es lunes: las clases activas de los lunes son las afectadas, sin recuperación.
    expect((cierre['clases'] as unknown[]).length).toBeGreaterThan(0);
    expect(respuesta.body?.['totales']).toMatchObject({ cierres: 1, anulados: 0 });
    const demasiado = await ctx.http.get(
      rutaDe034b(R15, undefined, 'desde=2027-11-01&hasta=2027-11-11'),
      cookies.admin,
    );
    expect([demasiado.status, camposDelError(demasiado)]).toEqual([400, ['hasta']]);
  });
});
