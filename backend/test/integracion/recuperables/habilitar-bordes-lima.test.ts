// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EscenarioDeAsistencia, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarCierre } from '../../utilidades/escenario-cierre';
import { sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  type AlumnoDeRecuperables,
  codigoDe,
  cuerpoHabilitacion,
  habilitacionDe,
  habilitacionesDe,
  habilitarApi,
  NOVIEMBRE,
  OCTUBRE,
  prepararEscenarioDe018a,
  rechazoDeRecuperables,
  sembrarAlumnoDeRecuperables,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 6 (crítico, RNF-12, DR-1, DR-2): con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC), con la matrícula de octubre de 2026 `FINALIZADA` (4 no usadas) y la de noviembre `VIGENTE`: a `2026-12-01T04:59:59.999Z` (30/11 en Lima) el origen es octubre: con `cantidad` 4 responde 201 y con 5, `CANTIDAD_MAYOR_QUE_NO_USADAS`; `fechaLimite` `2026-11-30` y `2026-12-31` (último día de M+1) se aceptan, y `2026-11-29` y `2027-01-01` no; a `2026-12-01T05:00:00.000Z` (1/12 en Lima) el origen es noviembre: con noviembre todavía `VIGENTE`, `MES_NO_CERRADO`; tras correr el
// cierre de mes (010b), 201; `fechaLimite` `2027-01-31` se acepta y `2027-02-01` no.
// Lecturas estrictas elegidas: (1) cada caso arma su propio alumno (octubre `FINALIZADA` de 12 clases con 8 usadas, y noviembre `VIGENTE` de 12 clases con 8 usadas); (2) «se acepta» es 201 y el rechazo de la fecha es 409 `FECHA_LIMITE_NO_PERMITIDA` con `detalles` `{ desde, hasta }`, donde `desde` es hoy en Lima y `hasta` es el último día de M+1; (3) la sesión del administrador se firma para el mismo instante del reloj (la del personal dura 12 horas); (4) el cierre de mes se corre con `CierreDeMesService.cerrar(ahora)` en el instante exacto de la prueba (010b); (5) además del borde
// de fin de mes, se prueba el borde de año (el 5/1/2027: M−1 es diciembre de 2026 y M+1, febrero de 2027, hasta el 28/2) y el de un año bisiesto (el 10/1/2028: hasta el 29/2/2028); (6) el lugar de «hoy» en Lima es el del reloj de la API, no el del proceso ni el de la base.

const ZONA_ORIGINAL = process.env['TZ'];

const ANTES_DEL_1_DIC = '2026-12-01T04:59:59.999Z';
const EL_1_DIC = '2026-12-01T05:00:00.000Z';

describe.each(['UTC', 'Asia/Tokyo'])(
  'los bordes de Lima de habilitar clases recuperables con el proceso en TZ=%s (criterio 6)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioDeAsistencia;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe018a(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const cuando = (instante: string) => sesionesEn(ctx, esc, new Date(instante)).admin;
    /** Un alumno con octubre `FINALIZADA` (4 no usadas) y noviembre `VIGENTE` (12 clases con 8 usadas). */
    async function alumnoDeOctubreYNoviembre(): Promise<AlumnoDeRecuperables> {
      const alumno = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE, estado: 'ALUMNO_ACTIVO' });
      await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: NOVIEMBRE, estado: 'VIGENTE' });
      return alumno;
    }
    const habilitar = (instante: string, alumno: Pick<AlumnoDeRecuperables, 'alumnoId'>, sobre: Objeto = {}) =>
      habilitarApi(ctx, cuando(instante), alumno.alumnoId, cuerpoHabilitacion(sobre));

    it('el proceso corre en la zona de la prueba, y en Tokyo el 1/12 ya empezó cuando en Lima todavía es 30/11', () => {
      const instante = new Date(ANTES_DEL_1_DIC);

      expect(process.env['TZ']).toBe(zona);
      expect(instante.getDate()).toBe(1);
      expect(instante.getHours()).toBe(zona === 'UTC' ? 4 : 13);
    });

    describe('a 2026-12-01T04:59:59.999Z (30/11 en Lima) el origen es octubre', () => {
      it('con cantidad 4 responde 201 (sobre la matrícula de octubre)', async () => {
        const a = await alumnoDeOctubreYNoviembre();

        const respuesta = await habilitar(ANTES_DEL_1_DIC, a, { cantidad: 4, fechaLimite: '2026-12-15' });

        expect(habilitacionDe(respuesta, 201)).toMatchObject({ mesOrigen: '2026-10', cantidad: 4 });
        expect((await habilitacionesDe(esc.e.A.id, a.alumnoId))[0]?.matricula_origen_id).toBe(a.matriculaId);
      });

      it('con cantidad 5 responde CANTIDAD_MAYOR_QUE_NO_USADAS con noUsadas 4', async () => {
        const a = await alumnoDeOctubreYNoviembre();

        const respuesta = await habilitar(ANTES_DEL_1_DIC, a, { cantidad: 5, fechaLimite: '2026-12-15' });

        expect(rechazoDeRecuperables(respuesta, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(4);
        expect(await habilitacionesDe(esc.e.A.id, a.alumnoId)).toEqual([]);
      });

      it.each(['2026-11-30', '2026-12-31'])(
        'la fecha límite %s (hoy en Lima y el último día de M+1) se acepta',
        async (fecha) => {
          const a = await alumnoDeOctubreYNoviembre();

          const respuesta = await habilitar(ANTES_DEL_1_DIC, a, { fechaLimite: fecha });

          expect(habilitacionDe(respuesta, 201).fechaLimite).toBe(fecha);
        },
      );

      it.each(['2026-11-29', '2027-01-01'])(
        'la fecha límite %s responde FECHA_LIMITE_NO_PERMITIDA con desde 2026-11-30 y hasta 2026-12-31',
        async (fecha) => {
          const a = await alumnoDeOctubreYNoviembre();

          const respuesta = await habilitar(ANTES_DEL_1_DIC, a, { fechaLimite: fecha });

          expect(rechazoDeRecuperables(respuesta, 'FECHA_LIMITE_NO_PERMITIDA')).toEqual({
            desde: '2026-11-30',
            hasta: '2026-12-31',
          });
          expect(await habilitacionesDe(esc.e.A.id, a.alumnoId)).toEqual([]);
        },
      );

      it('la matrícula de noviembre (el mes en curso) no es el origen: un alumno con solo noviembre responde SIN_MATRICULA', async () => {
        const soloNoviembre = await sembrarAlumnoDeRecuperables(esc, {
          mes: NOVIEMBRE,
          estadoMatricula: 'VIGENTE',
          estado: 'ALUMNO_ACTIVO',
        });

        const respuesta = await habilitar(ANTES_DEL_1_DIC, soloNoviembre);

        expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('SIN_MATRICULA');
      });
    });

    describe('a 2026-12-01T05:00:00.000Z (1/12 en Lima) el origen es noviembre', () => {
      it('con noviembre todavía VIGENTE responde SIN_CLASES_NO_USADAS con motivo MES_NO_CERRADO, y no escribe', async () => {
        const a = await alumnoDeOctubreYNoviembre();

        const respuesta = await habilitar(EL_1_DIC, a, { fechaLimite: '2026-12-15' });

        expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('MES_NO_CERRADO');
        expect(await habilitacionesDe(esc.e.A.id, a.alumnoId)).toEqual([]);
      });

      it('con solo octubre FINALIZADA (M−2) responde SIN_MATRICULA: octubre ya no es el origen', async () => {
        const soloOctubre = await sembrarAlumnoDeRecuperables(esc, { mes: OCTUBRE });

        const respuesta = await habilitar(EL_1_DIC, soloOctubre, { fechaLimite: '2026-12-15' });

        expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('SIN_MATRICULA');
      });

      it('tras correr el cierre de mes de la 010b, responde 201 sobre la matrícula de noviembre ya FINALIZADA, con fecha límite hasta el 31/1', async () => {
        const a = await alumnoDeOctubreYNoviembre();
        const b = await alumnoDeOctubreYNoviembre();
        const antes = await habilitar(EL_1_DIC, a, { fechaLimite: '2027-01-31' });
        expect(rechazoDeRecuperables(antes, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('MES_NO_CERRADO');

        await ejecutarCierre(ctx, new Date(EL_1_DIC));
        const despues = await habilitar(EL_1_DIC, a, { fechaLimite: '2027-01-31' });
        const fuera = await habilitar(EL_1_DIC, b, { fechaLimite: '2027-02-01' });

        expect(habilitacionDe(despues, 201)).toMatchObject({
          mesOrigen: '2026-11',
          fechaLimite: '2027-01-31',
          cantidad: 2,
        });
        expect(rechazoDeRecuperables(fuera, 'FECHA_LIMITE_NO_PERMITIDA')).toEqual({
          desde: '2026-12-01',
          hasta: '2027-01-31',
        });
        const [fila] = await habilitacionesDe(esc.e.A.id, a.alumnoId);
        expect(fila?.matricula_origen_id).not.toBe(a.matriculaId);
      });

      it('con cantidad 4 (las no usadas de noviembre) se acepta y con 5 responde CANTIDAD_MAYOR_QUE_NO_USADAS, tras el cierre', async () => {
        const a = await alumnoDeOctubreYNoviembre();
        const b = await alumnoDeOctubreYNoviembre();
        await ejecutarCierre(ctx, new Date(EL_1_DIC));

        const bien = await habilitar(EL_1_DIC, a, { cantidad: 4, fechaLimite: '2026-12-15' });
        const mal = await habilitar(EL_1_DIC, b, { cantidad: 5, fechaLimite: '2026-12-15' });

        expect(habilitacionDe(bien, 201).cantidad).toBe(4);
        expect(rechazoDeRecuperables(mal, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(4);
      });
    });

    describe('el borde de año y el año bisiesto', () => {
      it('el 5/1/2027, M−1 es diciembre de 2026 y la fecha límite llega hasta el 28/2/2027 (el 1/3 no)', async () => {
        const dentro = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2026, mes: 12 } });
        const fuera = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2026, mes: 12 } });
        const instante = enLima('2027-01-05', '10:00').toISOString();

        const bien = await habilitar(instante, dentro, { fechaLimite: '2027-02-28' });
        const mal = await habilitar(instante, fuera, { fechaLimite: '2027-03-01' });

        expect(habilitacionDe(bien, 201)).toMatchObject({ mesOrigen: '2026-12', fechaLimite: '2027-02-28' });
        expect(rechazoDeRecuperables(mal, 'FECHA_LIMITE_NO_PERMITIDA')).toEqual({
          desde: '2027-01-05',
          hasta: '2027-02-28',
        });
      });

      it('el 10/1/2028 (año bisiesto), la fecha límite llega hasta el 29/2/2028 (el 1/3 no)', async () => {
        const dentro = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2027, mes: 12 } });
        const fuera = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2027, mes: 12 } });
        const instante = enLima('2028-01-10', '10:00').toISOString();

        const bien = await habilitar(instante, dentro, { fechaLimite: '2028-02-29' });
        const mal = await habilitar(instante, fuera, { fechaLimite: '2028-03-01' });

        expect(habilitacionDe(bien, 201).fechaLimite).toBe('2028-02-29');
        expect([mal.status, codigoDe(mal)]).toEqual([409, 'FECHA_LIMITE_NO_PERMITIDA']);
      });
    });
  },
);
