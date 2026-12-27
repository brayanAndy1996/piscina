// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarCierre } from '../../utilidades/escenario-cierre';
import { cruce } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_RECUPERABLES_ANULADAS,
  ACCION_RECUPERABLES_HABILITADAS,
  anularHabilitacionApi,
  codigoDe,
  cuerpoHabilitacion,
  habilitacionDe,
  habilitacionesDe,
  habilitarApi,
  leerHabilitaciones,
  rechazoDeRecuperables,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { retenerAlumno, retenerMatriculasDe } from '../../utilidades/escenario-renovacion';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import {
  alumnoDeMarzo,
  auditoriasDe,
  enLima,
  type Escenario045,
  lmv,
  MAR23,
  sembrarExtra,
  sesiones,
} from '../clases-extra/utilidades';
import {
  AHORA_ABRIL,
  alumnoConMarzoCerrado,
  cerrarMarzo,
  LUN5_ABR,
  pagarAbril,
  pasar,
  prepararEscenarioDe045b,
  VIE30_ABR,
} from './utilidades';

// Criterio 26 (crítico, RN-23): siguen las reglas de la 018a con la secretaria: desde el día 1, cuando el mes ya cerró; como mucho las no usadas; con motivo; un pase vigente por mes de origen. El 31/03 responde `MES_NO_CERRADO` o lo de febrero, y el 01/04, 201. Una extra a la que faltó queda como no usada y se puede pasar. Una clase pasada que vence
// sin usarse se pierde: no se pasa otra vez ni entra en las no usadas de abril. Criterio 29 (crítico, RN-24): dos pases a la vez de dos personas, 201 y `YA_HABILITADAS`; un pase y el cierre de mes, como en la 018a. Las pruebas de carreras retienen una fila y comprueban en `pg_locks` que las dos operaciones esperan.

const EL_1_ABR = enLima('2027-04-01', '00:00');
const ULTIMO_DE_MARZO = enLima('2027-03-31', '23:59:59.999');

describe('cuántas clases se pasan y una sola vez (criterios 26 y 29)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = () => sesiones(ctx, esc, AHORA_ABRIL);
  const estados = (respuestas: readonly RespuestaApi[]) => respuestas.map((r) => r.status).sort((x, y) => x - y);

  describe('como mucho las no usadas y un pase por mes de origen', () => {
    it('con 12 del plan y 9 usadas, 4 es CANTIDAD_MAYOR_QUE_NO_USADAS (3) y 3 se pasan', async () => {
      const a = await alumnoConMarzoCerrado(esc);

      const deMas = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 4 });
      const justas = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 3 });

      expect(rechazoDeRecuperables(deMas, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(3);
      expect(habilitacionDe(justas, 201)).toMatchObject({ mesOrigen: '2027-03', cantidad: 3 });
    });

    it('pasar 2 de 3 no deja pasar la tercera después, ni otra persona: YA_HABILITADAS', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      habilitacionDe(await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 2 }), 201);

      const otraVez = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 1 });
      const elAdmin = await pasar(ctx, cookies().admin, a.alumnoId, { cantidad: 1 });

      expect(rechazoDeRecuperables(otraVez, 'YA_HABILITADAS')).toBeTruthy();
      expect(rechazoDeRecuperables(elAdmin, 'YA_HABILITADAS')).toBeTruthy();
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
    });

    it('un pase que ya venció sin usarse tampoco se pasa otra vez: YA_HABILITADAS el 06/04', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      habilitacionDe(await pasar(ctx, cookies().secretaria, a.alumnoId, { fechaLimite: LUN5_ABR }), 201);
      const despues = sesiones(ctx, esc, enLima('2027-04-06', '10:00')).secretaria;

      const respuesta = await pasar(ctx, despues, a.alumnoId, { cantidad: 1 });

      expect(rechazoDeRecuperables(respuesta, 'YA_HABILITADAS')).toBeTruthy();
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
    });

    it('una extra de marzo a la que faltó queda como no usada y se puede pasar (una sola, la que falta)', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
      await cerrarMarzo(a);

      const dos = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 2 });
      const una = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 1 });

      expect(rechazoDeRecuperables(dos, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(1);
      expect(habilitacionDe(una, 201).cantidad).toBe(1);
    });
  });

  describe('lo pasado que vence no vuelve (criterio 26)', () => {
    /** Pasó 3 de marzo, no usó ninguna y abril cierra con `usadasDeAbril` de 12. */
    async function enMayo(usadasDeAbril: number) {
      const a = await alumnoConMarzoCerrado(esc);
      habilitacionDe(await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 3 }), 201);
      await pagarAbril(esc, a, { usadas: usadasDeAbril });
      await ejecutarCierre(ctx, enLima('2027-05-01', '00:00'));
      return { a, secretaria: sesiones(ctx, esc, enLima('2027-05-03', '10:00')).secretaria };
    }

    it('en mayo, las no usadas de abril son 2 (12 − 10) y no suman las 3 que vencieron', async () => {
      const { a, secretaria } = await enMayo(10);

      const cinco = await pasar(ctx, secretaria, a.alumnoId, { cantidad: 5, fechaLimite: '2027-05-31' });
      const dos = await pasar(ctx, secretaria, a.alumnoId, { cantidad: 2, fechaLimite: '2027-05-31' });

      expect(rechazoDeRecuperables(cinco, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(2);
      expect(habilitacionDe(dos, 201)).toMatchObject({ mesOrigen: '2027-04', cantidad: 2 });
    });

    it('en mayo, con abril entero usado no hay nada que pasar (TODAS_USADAS), aunque vencieran 3 de marzo', async () => {
      const { a, secretaria } = await enMayo(12);

      const respuesta = await pasar(ctx, secretaria, a.alumnoId, { cantidad: 1, fechaLimite: '2027-05-31' });

      expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('TODAS_USADAS');
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
    });
  });

  describe('desde el día 1, cuando el mes ya cerró (RNF-12)', () => {
    it('el 31/03 a las 23:59:59.999, marzo no se pasa todavía: solo con marzo, SIN_MATRICULA', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 9 });
      const secretaria = sesiones(ctx, esc, ULTIMO_DE_MARZO).secretaria;

      const respuesta = await pasar(ctx, secretaria, a.alumnoId, { fechaLimite: '2027-03-31' });

      expect(rechazoDeRecuperables(respuesta, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('SIN_MATRICULA');
      expect(await leerHabilitaciones(A())).toEqual([]);
    });

    it('el 31/03, con febrero cerrado, se pasa lo de febrero (12 − 10) y no lo de marzo', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 0 });
      await sembrarMatriculaDeOrigen(esc, {
        alumnoId: a.alumnoId,
        mes: { anio: 2027, mes: 2 },
        clasesUsadas: 10,
        claseIds: lmv(esc),
      });
      const secretaria = sesiones(ctx, esc, ULTIMO_DE_MARZO).secretaria;

      const tres = await pasar(ctx, secretaria, a.alumnoId, { cantidad: 3, fechaLimite: '2027-03-31' });
      const dos = await pasar(ctx, secretaria, a.alumnoId, { cantidad: 2, fechaLimite: '2027-03-31' });

      expect(rechazoDeRecuperables(tres, 'CANTIDAD_MAYOR_QUE_NO_USADAS')['noUsadas']).toBe(2);
      expect(habilitacionDe(dos, 201).mesOrigen).toBe('2027-02');
    });

    it('el 01/04 a las 00:00, con marzo aún VIGENTE, MES_NO_CERRADO; tras el cierre, 201 sobre marzo', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 9 });
      const secretaria = sesiones(ctx, esc, EL_1_ABR).secretaria;

      const antes = await pasar(ctx, secretaria, a.alumnoId);
      await ejecutarCierre(ctx, EL_1_ABR);
      const despues = await pasar(ctx, secretaria, a.alumnoId);

      expect(rechazoDeRecuperables(antes, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('MES_NO_CERRADO');
      expect(habilitacionDe(despues, 201).mesOrigen).toBe('2027-03');
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
    });
  });

  describe('a la vez y reintentos (criterios 26 y 29)', () => {
    it.each([
      ['el administrador y la secretaria', 'admin', 'secretaria'],
      ['dos secretarias', 'secretaria', 'secretaria2'],
    ] as const)('%s pasan a la vez: 201 y 409 YA_HABILITADAS, un pase y una auditoría', async (_n, uno, otro) => {
      const a = await alumnoConMarzoCerrado(esc);
      const c = cookies();

      const respuestas = await cruce(A(), retenerAlumno(A(), a.alumnoId), [
        () => pasar(ctx, c[uno], a.alumnoId, { cantidad: 2 }),
        () => pasar(ctx, c[otro], a.alumnoId, { cantidad: 3 }),
      ]);

      expect(estados(respuestas)).toEqual([201, 409]);
      expect(codigoDe(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe('YA_HABILITADAS');
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
      expect(await auditoriasDe(A(), ACCION_RECUPERABLES_HABILITADAS)).toHaveLength(1);
    });

    it('la secretaria repite a la vez con la misma clave: 201 y 200 con el mismo pase, uno solo', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const secretaria = cookies().secretaria;
      const cuerpo = cuerpoHabilitacion({ fechaLimite: VIE30_ABR });

      const respuestas = await cruce(A(), retenerAlumno(A(), a.alumnoId), [
        () => habilitarApi(ctx, secretaria, a.alumnoId, { ...cuerpo }),
        () => habilitarApi(ctx, secretaria, a.alumnoId, { ...cuerpo }),
      ]);

      expect(estados(respuestas)).toEqual([200, 201]);
      const [primero, segundo] = respuestas.map((r) => habilitacionDe(r, r.status));
      expect(primero).toEqual(segundo);
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
      expect(await auditoriasDe(A(), ACCION_RECUPERABLES_HABILITADAS)).toHaveLength(1);
    });

    it('la misma clave con otra cantidad, o para otro alumno: 409 CLAVE_YA_USADA', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const b = await alumnoConMarzoCerrado(esc);
      const secretaria = cookies().secretaria;
      const claveIdempotencia = randomUUID();
      habilitacionDe(await pasar(ctx, secretaria, a.alumnoId, { claveIdempotencia }), 201);

      const otraCantidad = await pasar(ctx, secretaria, a.alumnoId, { claveIdempotencia, cantidad: 3 });
      const otroAlumno = await pasar(ctx, secretaria, b.alumnoId, { claveIdempotencia });

      expect([otraCantidad.status, codigoDe(otraCantidad)]).toEqual([409, 'CLAVE_YA_USADA']);
      expect([otroAlumno.status, codigoDe(otroAlumno)]).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await leerHabilitaciones(A())).toHaveLength(1);
    });

    it('el administrador y la secretaria anulan a la vez: 200 las dos y una sola auditoría', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const c = cookies();
      const pase = habilitacionDe(await pasar(ctx, c.secretaria, a.alumnoId), 201);

      const respuestas = await cruce(A(), retenerAlumno(A(), a.alumnoId), [
        () => anularHabilitacionApi(ctx, c.admin, pase.id),
        () => anularHabilitacionApi(ctx, c.secretaria, pase.id),
      ]);

      expect(estados(respuestas)).toEqual([200, 200]);
      expect(await auditoriasDe(A(), ACCION_RECUPERABLES_ANULADAS)).toHaveLength(1);
      expect((await habilitacionesDe(A(), a.alumnoId)).map((fila) => fila.estado)).toEqual(['ANULADA']);
    });

    it('un pase de la secretaria a la vez que el cierre de mes: MES_NO_CERRADO sin pase, o 201 sobre marzo ya FINALIZADA', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 9 });
      const secretaria = sesiones(ctx, esc, EL_1_ABR).secretaria;

      const respuestas = await cruce(A(), retenerMatriculasDe(A(), a.alumnoId), [
        async () => {
          await ejecutarCierre(ctx, EL_1_ABR);
          return { status: 200, texto: '', body: null } as unknown as RespuestaApi;
        },
        () => pasar(ctx, secretaria, a.alumnoId),
      ]);

      const delPase = respuestas[1] as RespuestaApi;
      const filas = await habilitacionesDe(A(), a.alumnoId);
      if (delPase.status === 201) {
        expect(filas.map((fila) => fila.matricula_origen_id)).toEqual([a.matriculaId]);
      } else {
        expect(rechazoDeRecuperables(delPase, 'SIN_CLASES_NO_USADAS')['motivo']).toBe('MES_NO_CERRADO');
        expect(filas).toEqual([]);
      }
    });
  });
});
