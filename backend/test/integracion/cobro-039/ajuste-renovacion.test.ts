// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, plan, sección 2 y DT-4): la auditoría `MATRICULA_MONTO_AJUSTADO` es de la entidad `cobro` (el ajuste es del cobro entero).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  DICIEMBRE,
  detallesDe,
  INSTANTES,
  instantaneaDeRenovacion,
  matriculaDelMes,
  prepararEscenarioDeRenovacion,
  renovacionDe,
  renovarConComprobante,
  renovarEnEfectivo,
  resumen,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import type { Objeto } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';

// Criterios 10 y 11 (críticos, D-43 punto 13): `renovacion/efectivo` y `X-Renovacion-Datos` aceptan `ajuste: { montoAjustado, motivo }`, con las reglas del ajuste de una solicitud. El total es el ajuste y es lo que se compara con
// `montoMostrado` o `monto`. Repetir con la misma clave y los mismos datos es 200 `repetida`; con la misma clave y otro ajuste, 409 `CLAVE_YA_USADA`.

const VIAS = ['EFECTIVO', 'YAPE'] as const;
type ViaDe = (typeof VIAS)[number];
const AJUSTE = { montoAjustado: '180', motivo: 'Rebaja por hermanos' };

describe('039: ajustar al renovar', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof en>;
  let plan210: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
    plan210 = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de S/ 210',
      veces_por_semana: 3,
      clases_por_mes: 12,
      precio: '210.00',
      dias_permitidos: [1, 3, 5],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['BASICO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** El cuerpo (efectivo) o los datos (comprobante) de una renovación de diciembre del plan de S/ 210. */
  function cuerpoDe(via: ViaDe, total: string, sobre: Objeto = {}): Objeto {
    const seleccion = seleccionDeDiciembre(esc, { planId: plan210.id });
    return via === 'EFECTIVO'
      ? cuerpoEfectivoRenovacion(seleccion, total, sobre)
      : datosComprobanteRenovacion(seleccion, total, '2026-11-27', sobre);
  }
  const enviar = (via: ViaDe, alumnoId: string, cuerpo: Objeto) =>
    via === 'EFECTIVO'
      ? renovarEnEfectivo(ctx, cookies.secretaria, alumnoId, cuerpo)
      : renovarConComprobante(ctx, alumnoId, { cookie: cookies.secretaria, datos: cuerpo });
  const deAjuste = () => leerAuditoriaDeAcademia(esc.e.A.id, 'MATRICULA_MONTO_AJUSTADO');

  describe('criterio 10', () => {
    it.each(VIAS)(
      'por %s con S/ 210 y un ajuste de 180: se cobra 180, la matrícula guarda el ajuste y quién, y se auditan la renovación y el ajuste',
      async (via) => {
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);

        const respuesta = await enviar(via, alumno.alumnoId, cuerpoDe(via, '180.00', { ajuste: AJUSTE }));

        const resultado = renovacionDe(respuesta, 201);
        expect(resultado.renovacion.total).toBe('180.00');
        expect(resultado.pago).toMatchObject({
          monto: '180.00',
          estado: via === 'EFECTIVO' ? 'CONFIRMADO' : 'PENDIENTE_VERIFICACION',
        });
        const matricula = await matriculaDelMes(esc.e.A.id, alumno.alumnoId, DICIEMBRE);
        expect(matricula).toMatchObject({
          monto_calculado: '210.00',
          monto_ajustado: '180.00',
          motivo_ajuste: AJUSTE.motivo,
          ajustado_por: esc.e.secretariaA.id,
        });
        expect(matricula.ajustado_en?.toISOString()).toBe(INSTANTES.viernes27.toISOString());
        const movimiento = (await leerMovimientos(esc.e.A.id)).find((m) => m.pago_id === resultado.pago.id);
        if (via === 'EFECTIVO') expect(movimiento?.monto).toBe('180.00');
        else expect(movimiento).toBeUndefined();

        const [renovacion] = await leerAuditoriaDeAcademia(esc.e.A.id, 'RENOVACION_REGISTRADA');
        expect(renovacion?.datos_despues).toMatchObject({ montoCalculado: '210.00', total: '180.00' });
        const ajustes = await deAjuste();
        expect(ajustes).toHaveLength(1);
        expect(ajustes[0]).toMatchObject({
          entidad: 'cobro',
          entidad_id: matricula.cobro_id,
          actor_id: esc.e.secretariaA.id,
          motivo: AJUSTE.motivo,
          datos_despues: { montoAjustado: '180.00', total: '180.00' },
        });
        expect(JSON.stringify([ajustes[0]?.datos_antes, ajustes[0]?.datos_despues]), 'el monto calculado').toContain(
          '210.00',
        );
      },
    );

    it('un recargo (250) también es el total: entra 250 a la caja', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const ajuste = { montoAjustado: '250', motivo: 'Horario especial' };

      const respuesta = await enviar('EFECTIVO', alumno.alumnoId, cuerpoDe('EFECTIVO', '250.00', { ajuste }));

      const resultado = renovacionDe(respuesta, 201);
      expect((await leerMovimientos(esc.e.A.id)).find((m) => m.pago_id === resultado.pago.id)?.monto).toBe('250.00');
    });

    it.each(VIAS)(
      'por %s, declarar el monto calculado (210) con un ajuste de 180 responde 409 con el total de 180 y no escribe ni audita',
      async (via) => {
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const respuesta = await enviar(via, alumno.alumnoId, cuerpoDe(via, '210.00', { ajuste: AJUSTE }));

        expect(resumen(respuesta), respuesta.texto).toEqual([
          409,
          via === 'EFECTIVO' ? 'MONTO_CAMBIO' : 'MONTO_DISTINTO',
        ]);
        expect(detallesDe(respuesta)['total']).toBe('180.00');
        expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
      },
    );

    it.each([
      ['sin motivo', { montoAjustado: '180' }],
      ['con el motivo vacío', { montoAjustado: '180', motivo: '' }],
      ['con un motivo de 201 caracteres', { montoAjustado: '180', motivo: 'a'.repeat(201) }],
      ['sin monto', { motivo: 'Rebaja por hermanos' }],
      ['con 0', { montoAjustado: '0', motivo: 'Rebaja por hermanos' }],
      ['con 100000', { montoAjustado: '100000', motivo: 'Rebaja por hermanos' }],
      ['con céntimos', { montoAjustado: '180.5', motivo: 'Rebaja por hermanos' }],
      ['con un campo de más', { ...AJUSTE, ajustadoPor: 'otra' }],
    ])('un ajuste %s responde 400 SOLICITUD_INVALIDA en las dos vías, sin escribir', async (_nombre, ajuste) => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const antes = await instantaneaDeRenovacion(ctx, esc);

      for (const via of VIAS) {
        const respuesta = await enviar(via, alumno.alumnoId, cuerpoDe(via, '180.00', { ajuste }));
        expect(resumen(respuesta), `${via}: ${respuesta.texto}`).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });
  });

  describe('criterio 11: idempotencia', () => {
    it.each(VIAS)(
      'repetir por %s con la misma clave y los mismos datos responde 200 repetida: un pago, un movimiento y una sola auditoría del ajuste',
      async (via) => {
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        const cuerpo = cuerpoDe(via, '180.00', { ajuste: AJUSTE });
        renovacionDe(await enviar(via, alumno.alumnoId, cuerpo), 201);
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const repetido = await enviar(via, alumno.alumnoId, cuerpo);

        expect(renovacionDe(repetido, 200).repetida).toBe(true);
        expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
        expect((await leerPagos(esc.e.A.id)).filter((p) => p.monto === '180.00')).toHaveLength(1);
        expect((await leerMovimientos(esc.e.A.id)).filter((m) => m.monto === '180.00')).toHaveLength(
          via === 'EFECTIVO' ? 1 : 0,
        );
        expect(await deAjuste()).toHaveLength(1);
      },
    );

    it.each(
      VIAS.flatMap((via) => [
        [via, 'otro monto ajustado', '170.00', { montoAjustado: '170', motivo: AJUSTE.motivo }],
        [via, 'otro motivo', '180.00', { montoAjustado: '180', motivo: 'Otro motivo distinto' }],
        [via, 'sin el ajuste', '210.00', undefined],
      ]) as [ViaDe, string, string, Objeto | undefined][],
    )('por %s, la misma clave con %s responde 409 CLAVE_YA_USADA sin escribir', async (via, _caso, total, ajuste) => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const original = cuerpoDe(via, '180.00', { ajuste: AJUSTE });
      renovacionDe(await enviar(via, alumno.alumnoId, original), 201);
      const antes = await instantaneaDeRenovacion(ctx, esc);
      const otro: Objeto = { ...original, [via === 'EFECTIVO' ? 'montoMostrado' : 'monto']: total };
      if (ajuste === undefined) delete otro['ajuste'];
      else otro['ajuste'] = ajuste;

      const respuesta = await enviar(via, alumno.alumnoId, otro);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });
  });
});
