// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarApertura, T05_DIC } from '../../utilidades/aperturas-inscripcion';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  MES_DICIEMBRE,
  MES_ENERO,
  pedirOferta,
  sembrarMatriculaDelMes,
  sembrarTitulares,
} from '../../utilidades/escenario-renovacion';
import type { RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 20 b (crítico, HU-12, D-06, criterio 2 de 010a; decisión de Bryan del 20/12/2026, ataque ronda 1 de 031b, M1): sin `mes`, la oferta de la renovación (`GET /api/alumnos/{id}/renovacion`) elige M cuando el alumno no tiene registrada la mensualidad de M (ni `VIGENTE` ni `RESERVADA` en verificación) y M está en `mesesPermitidos`; si ya la tiene, elige M+1 cuando está permitido, como hasta ahora, y si no, M. `mesesPermitidos` no cambia. Con `RELOJ` fijo el 05/12/2026 y la apertura de enero desde el 01/12: un alumno `ALUMNO_VENCIDO` sin diciembre recibe `mes` `2026-12` con `mesesPermitidos` `['2026-12', '2027-01']`; uno con diciembre `VIGENTE` o en verificación recibe `2027-01` con `['2027-01']`. Sin apertura, el 28/12/2026 (N = 5, ventana abierta), el alumno vencido sin diciembre también recibe `2026-12`. Pedir `?mes=2027-01` explícito sigue trayendo enero.
// Lecturas elegidas: (1) «diciembre en verificación» es una matrícula de diciembre `RESERVADA` sin vencimiento (el pago en verificación) de un titular `ALUMNO_ACTIVO`; «diciembre VIGENTE» se prueba con un titular `ALUMNO_ACTIVO` y también con un `ALUMNO_VENCIDO` al que se le agrega la matrícula `VIGENTE` de diciembre (el mes por defecto depende de la mensualidad registrada de M, no del estado del alumno); (2) el cliente no manda `mes`: la elección es de la oferta; (3) los casos de borde de Lima se corren con el proceso en `TZ=Asia/Tokyo`: el 31/12 a las 23:59:59.999 de Lima todavía es diciembre aunque en Tokio ya sea 01/01; (4) los casos de control (hoy ya pasan) fijan lo que no cambia: `mesesPermitidos`, el mes explícito y el M+1 por defecto de quien ya tiene M.

const ZONA_ORIGINAL = process.env['TZ'];

describe('mes por defecto de la oferta de la renovación (criterio 20 b) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T05_DIC);
    await abrirCajaPara(esc, T05_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const abrirEnero = (abreEl = '2026-12-01') => sembrarApertura(A(), '2027-01', abreEl, esc.e.adminA.id);
  const clasesDelTitular = () => [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id];
  /** Un titular `ALUMNO_ACTIVO` con la mensualidad de diciembre `VIGENTE` o `RESERVADA` (el pago en verificación). */
  async function alumnoConDiciembre(estado: 'VIGENTE' | 'RESERVADA'): Promise<string> {
    const [alumnoId] = await sembrarTitulares(A(), esc.e.plan.id, 1, {
      claseIds: clasesDelTitular(),
      mes: DICIEMBRE,
      estado,
    });
    return alumnoId as string;
  }
  const ofertaDe = (respuesta: RespuestaApi) => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body as unknown as { mes: string; mesesPermitidos: string[] };
  };
  /** La oferta sin `mes` y su elección: `[mes, mesesPermitidos]`. */
  async function eleccionSinMes(cookie: string | undefined, alumnoId: string): Promise<[string, string[]]> {
    const oferta = ofertaDe(await pedirOferta(ctx, cookie, alumnoId));
    return [oferta.mes, oferta.mesesPermitidos];
  }

  describe('con la apertura de enero desde el 01/12 y «ahora» el 05/12/2026', () => {
    it('criterio 20 b: un alumno vencido sin diciembre recibe `mes` 2026-12 con `mesesPermitidos` [2026-12, 2027-01]', async () => {
      await abrirEnero();
      const vencido = await crearAlumnoVencido(ctx, esc);

      const eleccion = await eleccionSinMes(cookies.secretaria, vencido.alumnoId);

      expect(eleccion).toEqual([MES_DICIEMBRE, [MES_DICIEMBRE, MES_ENERO]]);
    });

    it('criterio 20 b: un alumno con diciembre VIGENTE recibe `mes` 2027-01 con `mesesPermitidos` [2027-01]', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre('VIGENTE');

      const eleccion = await eleccionSinMes(cookies.secretaria, alumnoId);

      expect(eleccion).toEqual([MES_ENERO, [MES_ENERO]]);
    });

    it('criterio 20 b: un alumno con diciembre en verificación (RESERVADA con pago en verificación) recibe `mes` 2027-01 con `mesesPermitidos` [2027-01]', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre('RESERVADA');

      const eleccion = await eleccionSinMes(cookies.secretaria, alumnoId);

      expect(eleccion).toEqual([MES_ENERO, [MES_ENERO]]);
    });

    it('criterio 20 b: un alumno vencido al que ya se le registró diciembre (VIGENTE) recibe `mes` 2027-01: lo que decide es la mensualidad de M, no el estado del alumno', async () => {
      await abrirEnero();
      const vencido = await crearAlumnoVencido(ctx, esc);
      await sembrarMatriculaDelMes(A(), esc.e.plan.id, [vencido.alumnoId], clasesDelTitular(), DICIEMBRE, 'VIGENTE');

      const eleccion = await eleccionSinMes(cookies.secretaria, vencido.alumnoId);

      expect(eleccion).toEqual([MES_ENERO, [MES_ENERO]]);
    });

    it('criterio 20 b: pedir `?mes=2027-01` explícito a un alumno vencido sin diciembre sigue trayendo enero (y los mismos `mesesPermitidos`)', async () => {
      await abrirEnero();
      const vencido = await crearAlumnoVencido(ctx, esc);

      const oferta = ofertaDe(await pedirOferta(ctx, cookies.secretaria, vencido.alumnoId, MES_ENERO));

      expect(oferta.mes).toBe(MES_ENERO);
      expect(oferta.mesesPermitidos).toEqual([MES_DICIEMBRE, MES_ENERO]);
    });

    it('criterio 20 b: pedir `?mes=2026-12` explícito a un alumno vencido sin diciembre trae diciembre', async () => {
      await abrirEnero();
      const vencido = await crearAlumnoVencido(ctx, esc);

      const oferta = ofertaDe(await pedirOferta(ctx, cookies.secretaria, vencido.alumnoId, MES_DICIEMBRE));

      expect(oferta.mes).toBe(MES_DICIEMBRE);
      expect(oferta.mesesPermitidos).toEqual([MES_DICIEMBRE, MES_ENERO]);
    });
  });

  describe('sin apertura', () => {
    it('criterio 20 b: el 05/12 (ventana de enero cerrada) un alumno vencido sin diciembre recibe `mes` 2026-12 con `mesesPermitidos` [2026-12]', async () => {
      const vencido = await crearAlumnoVencido(ctx, esc);

      const eleccion = await eleccionSinMes(cookies.secretaria, vencido.alumnoId);

      expect(eleccion).toEqual([MES_DICIEMBRE, [MES_DICIEMBRE]]);
    });

    it('criterio 20 b: el 28/12/2026 (N = 5, ventana abierta) un alumno vencido sin diciembre recibe `mes` 2026-12 con `mesesPermitidos` [2026-12, 2027-01]', async () => {
      const vencido = await crearAlumnoVencido(ctx, esc);
      const del28 = en(ctx, esc, enLima('2026-12-28', '10:00'));
      await abrirCajaPara(esc, enLima('2026-12-28', '10:00'));

      const eleccion = await eleccionSinMes(del28.secretaria, vencido.alumnoId);

      expect(eleccion).toEqual([MES_DICIEMBRE, [MES_DICIEMBRE, MES_ENERO]]);
    });

    it('criterio 20 b: el 28/12/2026 un alumno con diciembre VIGENTE recibe `mes` 2027-01 con `mesesPermitidos` [2027-01] (control: no cambia)', async () => {
      const alumnoId = await alumnoConDiciembre('VIGENTE');
      const del28 = en(ctx, esc, enLima('2026-12-28', '10:00'));

      const eleccion = await eleccionSinMes(del28.secretaria, alumnoId);

      expect(eleccion).toEqual([MES_ENERO, [MES_ENERO]]);
    });

    it('criterio 20 b: el 28/12/2026 pedir `?mes=2027-01` explícito a un alumno vencido sin diciembre trae enero', async () => {
      const vencido = await crearAlumnoVencido(ctx, esc);
      const del28 = en(ctx, esc, enLima('2026-12-28', '10:00'));

      const oferta = ofertaDe(await pedirOferta(ctx, del28.secretaria, vencido.alumnoId, MES_ENERO));

      expect(oferta.mes).toBe(MES_ENERO);
    });
  });

  describe('bordes de Lima (el proceso está en Tokio)', () => {
    it('criterio 20 b: el 31/12/2026 a las 23:59:59.999 de Lima (ya es 01/01 en Tokio) M sigue siendo diciembre: el vencido sin diciembre recibe `mes` 2026-12 y `mesesPermitidos` [2026-12, 2027-01]', async () => {
      const vencido = await crearAlumnoVencido(ctx, esc);
      const ultimo = enLima('2026-12-31', '23:59:59.999');
      const delUltimo = en(ctx, esc, ultimo);
      await abrirCajaPara(esc, ultimo);

      const eleccion = await eleccionSinMes(delUltimo.secretaria, vencido.alumnoId);

      expect(eleccion).toEqual([MES_DICIEMBRE, [MES_DICIEMBRE, MES_ENERO]]);
    });

    it('criterio 20 b: el 31/12/2026 a las 23:59:59.999 de Lima un titular con diciembre VIGENTE recibe `mes` 2027-01 (control: no cambia)', async () => {
      const alumnoId = await alumnoConDiciembre('VIGENTE');
      const ultimo = enLima('2026-12-31', '23:59:59.999');
      const delUltimo = en(ctx, esc, ultimo);

      const eleccion = await eleccionSinMes(delUltimo.secretaria, alumnoId);

      expect(eleccion).toEqual([MES_ENERO, [MES_ENERO]]);
    });
  });
});
