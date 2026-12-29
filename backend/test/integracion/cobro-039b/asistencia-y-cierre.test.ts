// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import {
  type CobroSembrado,
  matriculasDelCobro,
  sembrarPagoConfirmado,
  sembrarPagoPendiente,
} from '../../utilidades/cobros';
import { asistenciasDe, en, marcarManual, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarCierre, estadoDelAlumno } from '../../utilidades/escenario-cierre';
import { ejecutarFaltas, leerInasistencias, registrarPosterior } from '../../utilidades/escenario-faltas';
import { AHORA, type Escenario039b, estadosDe, prepararEscenario039b, sembrarC3 } from './escenario';

// Criterio 24 (crítico, RN-14, RN-15, RN-23, D-16; D-43 punto 20): con C3 pagado, marcar en enero descuenta de enero y en febrero de febrero, con sus clases completas; en diciembre responde `MENSUALIDAD_NO_VIGENTE`. Las
// faltas se registran en cada mes (la unión con el pago pasa por el cobro). El cierre del 01/02 a las 00:00 de Lima finaliza solo enero. Quien tiene pagado cualquier mes desde M sigue `ALUMNO_ACTIVO`. Con el proceso en
// `TZ=Asia/Tokyo`, igual.

const ZONAS = ['UTC', 'Asia/Tokyo'];
const LUNES_DE_CADA_MES = [
  ['enero', '2027-01-04', 0],
  ['febrero', '2027-02-01', 1],
  ['marzo', '2027-03-01', 2],
] as const;

describe('039b, criterio 24: asistencia, faltas y cierre de mes de un cobro de tres meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario039b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function pagadoC3() {
    const c3 = await sembrarC3(esc, { estado: 'VIGENTE', estadoAlumno: 'ALUMNO_ACTIVO' });
    await sembrarPagoConfirmado(c3, {
      cajaId: esc.cajaA,
      usuarioId: esc.e.secretariaA.id,
      registradoEn: enLima('2026-11-11', '10:05'),
    });
    return c3;
  }
  const usadas = async (c: CobroSembrado) =>
    (await matriculasDelCobro(c.academiaId, c.cobroId)).map((m) => m.clases_usadas);
  const marcar = (c: CobroSembrado, instante: Date) => marcarManual(ctx, en(ctx, esc, instante).secretaria, c.alumnoId);

  describe.each(ZONAS)('con el proceso en TZ=%s', (zona) => {
    const anterior = process.env['TZ'];
    beforeAll(() => {
      process.env['TZ'] = zona;
    });
    afterAll(() => {
      process.env['TZ'] = anterior;
    });

    it.each(LUNES_DE_CADA_MES)('marcar en %s (%s) descuenta solo de la matrícula de ese mes', async (_mes, dia, i) => {
      const c3 = await pagadoC3();

      const respuesta = await marcar(c3, enLima(dia, '07:05'));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await asistenciasDe(esc.e.A.id, c3.alumnoId)).map((a) => a.matricula_id)).toEqual([c3.matriculaIds[i]]);
      expect(await usadas(c3)).toEqual([0, 1, 2].map((n) => (n === i ? 1 : 0)));
    });

    it.each(LUNES_DE_CADA_MES)('la falta de %s (%s) se registra en la matrícula de ese mes', async (_mes, dia, i) => {
      const c3 = await pagadoC3();

      await ejecutarFaltas(ctx, enLima(dia, '23:00'));

      const faltas = (await leerInasistencias(esc.e.A.id)).filter((f) => f.alumno_id === c3.alumnoId);
      expect(faltas.map((f) => [f.matricula_id, f.fecha])).toEqual([[c3.matriculaIds[i], dia]]);
    });

    it.each([
      ['al empezar enero', enLima('2027-01-01', '00:00'), ['VIGENTE', 'VIGENTE', 'VIGENTE'], 'ALUMNO_ACTIVO'],
      ['al empezar febrero', enLima('2027-02-01', '00:00'), ['FINALIZADA', 'VIGENTE', 'VIGENTE'], 'ALUMNO_ACTIVO'],
      ['al empezar marzo', enLima('2027-03-01', '00:00'), ['FINALIZADA', 'FINALIZADA', 'VIGENTE'], 'ALUMNO_ACTIVO'],
      ['al empezar abril', enLima('2027-04-01', '00:00'), ['FINALIZADA', 'FINALIZADA', 'FINALIZADA'], 'ALUMNO_VENCIDO'],
    ])('el cierre %s deja %j', async (_cuando, instante, estados, alumno) => {
      const c3 = await pagadoC3();

      await ejecutarCierre(ctx, instante);

      expect(await estadosDe(c3)).toEqual(estados);
      expect(await estadoDelAlumno(esc.e.A.id, c3.alumnoId)).toBe(alumno);
    });

    it.each([
      ['febrero', { anio: 2027, mes: 2 }],
      ['marzo', { anio: 2027, mes: 3 }],
      ['diciembre de ese año', { anio: 2027, mes: 12 }],
    ])('quien tiene pagado %s, con diciembre ya cerrado y sin enero, sigue ALUMNO_ACTIVO', async (_nombre, desde) => {
      const diciembre = await sembrarC3(esc, {
        conSolicitud: false,
        estado: 'VIGENTE',
        desde: { anio: 2026, mes: 12 },
        meses: 1,
      });
      await sembrarC3(esc, {
        conSolicitud: false,
        estado: 'VIGENTE',
        alumnoId: diciembre.alumnoId,
        desde,
        meses: 1,
      });

      await ejecutarCierre(ctx, enLima('2027-01-01', '00:00'));

      expect(await estadosDe(diciembre)).toEqual(['FINALIZADA']);
      expect(await estadoDelAlumno(esc.e.A.id, diciembre.alumnoId)).toBe('ALUMNO_ACTIVO');
    });
  });

  it.each(LUNES_DE_CADA_MES)(
    'el registro posterior de %s (%s) cubre la falta de la matrícula de ese mes y descuenta solo de ella',
    async (_mes, dia, i) => {
      const c3 = await pagadoC3();
      await ejecutarFaltas(ctx, enLima(dia, '23:00'));
      const cookie = en(ctx, esc, enLima(dia, '23:30')).admin;

      const respuesta = await registrarPosterior(ctx, cookie, c3.alumnoId, dia, '07:05');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await asistenciasDe(esc.e.A.id, c3.alumnoId)).map((a) => a.matricula_id)).toEqual([c3.matriculaIds[i]]);
      expect(await usadas(c3)).toEqual([0, 1, 2].map((n) => (n === i ? 1 : 0)));
    },
  );

  it('un lunes de diciembre, antes del primer mes, responde MENSUALIDAD_NO_VIGENTE y no escribe', async () => {
    const c3 = await pagadoC3();

    const respuesta = await marcar(c3, enLima('2026-12-28', '07:05'));

    expect(rechazoDe(respuesta, 'MENSUALIDAD_NO_VIGENTE', 'ROJA')).toBeTruthy();
    expect(await asistenciasDe(esc.e.A.id, c3.alumnoId)).toEqual([]);
    expect(await usadas(c3)).toEqual([0, 0, 0]);
  });

  it.each(LUNES_DE_CADA_MES)(
    'con el Yape de C3 en verificación, en %s (%s) el rechazo es PAGO_EN_VERIFICACION y no se registra falta',
    async (_mes, dia) => {
      const c3 = await sembrarC3(esc, { estadoAlumno: 'ALUMNO_ACTIVO' });
      await sembrarPagoPendiente(c3);

      const respuesta = await marcar(c3, enLima(dia, '07:05'));
      await ejecutarFaltas(ctx, enLima(dia, '23:00'));

      rechazoDe(respuesta, 'PAGO_EN_VERIFICACION', 'ROJA');
      expect((await leerInasistencias(esc.e.A.id)).filter((f) => f.alumno_id === c3.alumnoId)).toEqual([]);
    },
  );
});
