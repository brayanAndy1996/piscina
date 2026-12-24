// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoAjuste, cuerpoCobro, rutaAjuste, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
  renovacionDe,
} from '../../utilidades/escenario-renovacion';
import type { Objeto } from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { rutaDe } from '../../utilidades/reportes';
import { periodoDe } from '../../utilidades/periodo';

// Criterios 12 y 13 (D-43 punto 13; críticos el acceso, el aislamiento y el cuadre): R9 lista los cobros con ajuste cuyo pago está confirmado, hechos por las dos vías (una renovación y una solicitud), R1 trae en `ajustes` los mismos totales,
// y R13 sigue listando cada ajuste, también el de una renovación. (Los permisos, el aislamiento entre academias y la forma se prueban en `reportes/*-033b`.) Ejemplo: 210 → 180 y 100 → 130: rebajas 30, recargos 30, cobrado 310.

const RANGO = 'desde=2026-11-01&hasta=2026-11-27';
const TOTALES = {
  cantidad: 2,
  montoCalculado: '310.00',
  rebajas: '30.00',
  recargos: '30.00',
  montoCobrado: '310.00',
};

describe('039: el reporte de ajustes de monto y el cuadre con R1 y R13', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof en>;
  let persona: (u: { nombres: string; apellidos: string }) => { nombres: string; apellidos: string };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    persona = (u) => ({ nombres: u.nombres, apellidos: u.apellidos });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, { fecha: '2026-11-27', monto_inicial: '100.00' });
    cookies = en(ctx, esc, INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** 210 → 180 al renovar (secretaria) y 100 → 130 en una solicitud ajustada por el administrador y cobrada por la secretaria. Deja, además, ajustes sin pago confirmado. */
  async function sembrar() {
    const plan210 = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de S/ 210',
      veces_por_semana: 3,
      clases_por_mes: 12,
      precio: '210.00',
      dias_permitidos: [1, 3, 5],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['BASICO'],
    });
    const renovar = async (via: 'EFECTIVO' | 'YAPE') => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const { respuesta } = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId, {
        seleccion: { planId: plan210.id },
        total: '180.00',
        fechaOperacion: '2026-11-27',
        sobre: { ajuste: { montoAjustado: '180', motivo: 'Rebaja por hermanos' } },
      });
      renovacionDe(respuesta, 201);
    };
    await renovar('EFECTIVO');

    const solicitud = await sembrarCobrable(esc.e, {
      ahora: INSTANTES.viernes27,
      precioPlan: '100.00',
      monto: '100.00',
    });
    const ajuste = await ctx.http.post(rutaAjuste(solicitud.solicitudId), cuerpoAjuste('130', 'Horario especial'), {
      cookie: cookies.admin,
    });
    expect(ajuste.status, ajuste.texto).toBe(200);
    const cobro = await ctx.http.post(rutaCobro(solicitud.solicitudId), cuerpoCobro('130.00'), {
      cookie: cookies.secretaria,
    });
    expect(cobro.status, cobro.texto).toBe(201);

    // Sin pago confirmado: un Yape pendiente y una solicitud ajustada y sin cobrar.
    await renovar('YAPE');
    const sinCobrar = await sembrarCobrable(esc.e, {
      ahora: INSTANTES.viernes27,
      precioPlan: '100.00',
      monto: '100.00',
    });
    const otro = await ctx.http.post(rutaAjuste(sinCobrar.solicitudId), cuerpoAjuste('90', 'Sin cobrar todavia'), {
      cookie: cookies.secretaria,
    });
    expect(otro.status, otro.texto).toBe(200);
  }

  const leer = async (ruta: string, cookie: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(ruta, { cookie });
    expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    return respuesta.body as Objeto;
  };

  it('criterio 12: R9 lista los dos cobros confirmados con ajuste, con su diferencia y quién, suma por persona y en total; los ajustes sin pago confirmado no salen', async () => {
    await sembrar();

    const r9 = await leer(rutaDe('ajustes-de-monto', undefined, RANGO), cookies.admin);

    const cobros = r9['cobros'] as Objeto[];
    expect(cobros).toHaveLength(2);
    expect(cobros[0]).toMatchObject({
      fecha: '2026-11-27',
      periodo: periodoDe('2026-12'),
      plan: 'Plan de S/ 210',
      concepto: 'MENSUALIDAD',
      metodo: 'EFECTIVO',
      montoCalculado: '210.00',
      montoCobrado: '180.00',
      diferencia: '-30.00',
      motivo: 'Rebaja por hermanos',
      ajustadoPor: persona(esc.e.secretariaA),
    });
    expect(cobros[1]).toMatchObject({
      periodo: periodoDe('2026-11'),
      concepto: 'INSCRIPCION',
      montoCalculado: '100.00',
      montoCobrado: '130.00',
      diferencia: '30.00',
      motivo: 'Horario especial',
      ajustadoPor: persona(esc.e.adminA),
    });
    expect(r9['totales']).toEqual(TOTALES);
    const porPersona = r9['porPersona'] as Objeto[];
    expect(porPersona).toHaveLength(2);
    expect(porPersona).toContainEqual({
      ajustadoPor: persona(esc.e.secretariaA),
      cantidad: 1,
      montoCalculado: '210.00',
      rebajas: '30.00',
      recargos: '0.00',
      montoCobrado: '180.00',
    });
  });

  it('criterio 12: `ajustadoPorId` deja solo sus cobros; la secretaria no lee R9 (403) y la ruta anterior de descuentos es 404', async () => {
    await sembrar();

    const delAdmin = await leer(
      rutaDe('ajustes-de-monto', undefined, `${RANGO}&ajustadoPorId=${esc.e.adminA.id}`),
      cookies.admin,
    );
    const secretaria = await ctx.http.get(rutaDe('ajustes-de-monto', undefined, RANGO), { cookie: cookies.secretaria });
    const vieja = await ctx.http.get(rutaDe('descuentos', undefined, RANGO), { cookie: cookies.admin });

    expect((delAdmin['cobros'] as Objeto[]).map((c) => c['motivo'])).toEqual(['Horario especial']);
    expect(secretaria.status, secretaria.texto).toBe(403);
    expect(vieja.status, vieja.texto).toBe(404);
  });

  it('criterio 13: con el mismo rango, `ajustes` de R1 es igual a los totales de R9, y R1 ya no tiene `descuentos` ni el filtro `codigo`', async () => {
    await sembrar();

    const r1 = await leer(rutaDe('ingresos', undefined, RANGO), cookies.admin);
    const r9 = await leer(rutaDe('ajustes-de-monto', undefined, RANGO), cookies.admin);
    const conCodigo = await ctx.http.get(rutaDe('ingresos', undefined, `${RANGO}&codigo=VERANO26`), {
      cookie: cookies.admin,
    });

    expect(r1['ajustes']).toEqual(r9['totales']);
    expect(r1['ajustes']).toEqual(TOTALES);
    expect(r1).not.toHaveProperty('descuentos');
    expect(conCodigo.status, conCodigo.texto).toBe(400);
  });

  it('criterio 13: las opciones traen `ajustadores` (vacío para la secretaria) y R13 lista cada ajuste, también el de las renovaciones y los sin cobrar', async () => {
    await sembrar();

    const opciones = await leer(rutaDe('opciones'), cookies.admin);
    const deLaSecretaria = await leer(rutaDe('opciones'), cookies.secretaria);
    const r13 = await leer(rutaDe('excepciones', undefined, `${RANGO}&tipo=AJUSTE_MONTO`), cookies.admin);

    expect(opciones).not.toHaveProperty('codigos');
    expect((opciones['ajustadores'] as Objeto[]).map((u) => u['id']).sort()).toEqual(
      [esc.e.adminA.id, esc.e.secretariaA.id].sort(),
    );
    expect(deLaSecretaria['ajustadores']).toEqual([]);
    const filas = r13['excepciones'] as Objeto[];
    expect(filas.map((f) => f['motivo']).sort()).toEqual(
      ['Horario especial', 'Rebaja por hermanos', 'Rebaja por hermanos', 'Sin cobrar todavia'].sort(),
    );
    expect(filas.find((f) => f['motivo'] === 'Rebaja por hermanos')).toMatchObject({
      registradoPor: persona(esc.e.secretariaA),
      detalle: { mes: '2026-12', montoCalculado: '210.00', montoAnterior: null, montoAjustado: '180.00' },
    });
  });
});
