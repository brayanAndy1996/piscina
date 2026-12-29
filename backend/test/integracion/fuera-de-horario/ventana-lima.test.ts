// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas` (antes `claseIds`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { crearAlumnoDeAsistencia, en } from '../../utilidades/escenario-asistencia';
import { INSTANTES_DEL_14 } from '../../utilidades/escenario-agenda';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { detallesDe, resumen } from '../../utilidades/escenario-clases-particulares';
import {
  autorizadasDe,
  autorizar,
  crearAlumno020,
  crearAppCarnetConZonaDeLaBase,
  type Escenario020,
  LUNES_14,
  ocuparClase,
  prepararEscenarioDe020,
  resultadoDe020,
  usadasDe,
} from './ayudantes';

// Criterio 5 (crítico, D-16, RNF-12) y criterio 18 (crítico, RNF-12): con la clase C de los lunes de 19:00 a 20:00 y el lunes 14/12/2026, `RELOJ` fijo y el proceso con `TZ=Asia/Tokyo`: `2026-12-15T00:00:00.000Z` (19:00:00 de Lima) se autoriza; `2026-12-14T23:59:59.999Z` responde `CLASE_NO_EN_CURSO` con `NO_EMPIEZA`;
// `2026-12-15T00:59:59.999Z` se autoriza; `2026-12-15T01:00:00.000Z` (20:00:00) responde `YA_TERMINO`; el mismo instante con una C de martes responde `OTRO_DIA`. Para el cambio de mes, el lunes 30/11/2026 a las 19:30 de Lima (`2026-12-01T00:30:00.000Z`): la autorizada tiene `fecha` 30/11, descuenta de la
// matrícula de noviembre y cuenta en la ocupación de noviembre. Los criterios 5, 6, 8 y 9 dan lo mismo con el proceso en `TZ=Asia/Tokyo`, `TZ=UTC` y `TZ=America/Lima`, y con la sesión de la base en otra zona (aquí, las pruebas de la ventana, del mes y del día de Lima corren con tres parejas de zona del proceso y zona de la base).
// Lecturas estrictas elegidas: (1) el alumno de los bordes solo tiene la clase de los miércoles de 18:00: con la de los lunes de 18:00 terminaría su propia clase a las 19:00:00 y el instante `23:59:59.999Z` (18:59:59.999 de Lima) sería `EN_SU_HORARIO` (paso f) antes que `NO_EMPIEZA` (paso g), así que la spec solo puede referirse a un alumno sin sesión ese lunes;
// (2) a las 19:00:00 de Lima, el 15/12 en UTC es martes: una implementación que use el día UTC o el del servidor respondería `OTRO_DIA`; (3) el alumno con matrícula de diciembre no tiene matrícula del día el 30/11 (la de noviembre es la del día), así que responde `MENSUALIDAD_NO_VIGENTE`.

const PAREJAS: readonly (readonly [string, string])[] = [
  ['UTC', 'Asia/Tokyo'],
  ['Asia/Tokyo', 'UTC'],
  ['America/Lima', 'Pacific/Auckland'],
];

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(PAREJAS)(
  'la ventana de la autorización y los bordes de Lima (criterios 5 y 18) con el proceso en TZ=%s y la base en %s',
  (zonaDelProceso, zonaDeLaBase) => {
    let ctx: AppCarnet;
    let esc: Escenario020;

    beforeAll(async () => {
      process.env['TZ'] = zonaDelProceso;
      ctx = await crearAppCarnetConZonaDeLaBase(zonaDeLaBase);
    });
    beforeEach(async () => {
      process.env['TZ'] = zonaDelProceso;
      esc = await prepararEscenarioDe020(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const C = () => esc.lunes19.id;
    /** El alumno solo tiene la clase de los miércoles: el lunes no tiene sesión propia. */
    const alumnoDelMiercoles = () => crearAlumno020(ctx, esc, { claseIds: [esc.e.miercoles.id] });
    const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;

    it('2026-12-15T00:00:00.000Z (las 19:00:00 de Lima): se autoriza, con fecha 14/12 y hora de llegada 19:00', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.inicio), alumno, C());

      const resultado = resultadoDe020(respuesta);
      expect(resultado.asistencia.fecha).toBe(LUNES_14);
      expect(resultado.asistencia.horaLlegada).toBe('19:00');
      expect(resultado.asistencia.llegadaEn).toBe('2026-12-15T00:00:00.000Z');
      expect((await autorizadasDe(A(), alumno.alumnoId)).map((fila) => fila.fecha)).toEqual([LUNES_14]);
    });

    it('2026-12-14T23:59:59.999Z (las 18:59:59.999 de Lima): 409 CLASE_NO_EN_CURSO con NO_EMPIEZA y sin escribir', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.unMsAntes), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(detallesDe(respuesta)).toEqual({ motivo: 'NO_EMPIEZA' });
      expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
      expect(await usadasDe(A(), alumno.matriculaId)).toBe(0);
    });

    it('2026-12-15T00:59:59.999Z (las 19:59:59.999): se autoriza, con hora de llegada 19:59 y tarde', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.unMsAntesDelFin), alumno, C());

      const resultado = resultadoDe020(respuesta);
      expect(resultado.asistencia.horaLlegada).toBe('19:59');
      expect(resultado.asistencia.estadoLlegada).toBe('TARDE');
      expect(resultado.asistencia.fecha).toBe(LUNES_14);
    });

    it('2026-12-15T01:00:00.000Z (las 20:00:00): 409 CLASE_NO_EN_CURSO con YA_TERMINO y sin escribir', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.fin), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(detallesDe(respuesta)).toEqual({ motivo: 'YA_TERMINO' });
      expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('el mismo instante (19:00:00 de Lima) con una C de martes: 409 CLASE_NO_EN_CURSO con OTRO_DIA, aunque en UTC ya sea martes', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.inicio), alumno, esc.martes08.id);

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(detallesDe(respuesta)).toEqual({ motivo: 'OTRO_DIA' });
    });

    it('la hora de llegada que devuelve la API es la de Lima (19:30) y no la del proceso ni la de la base', async () => {
      const alumno = await alumnoDelMiercoles();

      const respuesta = await autorizar(ctx, secretariaEn(INSTANTES_DEL_14.a1930), alumno, C());

      const resultado = resultadoDe020(respuesta);
      expect(resultado.asistencia.horaLlegada).toBe('19:30');
      expect(resultado.asistencia.llegadaEn).toBe('2026-12-15T00:30:00.000Z');
    });

    describe('el cambio de mes: el lunes 30/11/2026 a las 19:30 de Lima (2026-12-01T00:30:00.000Z)', () => {
      const AHORA_30 = new Date('2026-12-01T00:30:00.000Z');

      it('la autorizada tiene fecha 30/11 y descuenta de la matrícula de noviembre, no de la de diciembre', async () => {
        const deNoviembre = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.miercoles.id] });
        const dic = await crearAlumno020(ctx, esc, { claseIds: [esc.e.miercoles.id] });

        const respuesta = await autorizar(ctx, secretariaEn(AHORA_30), deNoviembre, C());

        const resultado = resultadoDe020(respuesta);
        expect(resultado.asistencia.fecha).toBe('2026-11-30');
        expect(resultado.asistencia.horaLlegada).toBe('19:30');
        const filas = await autorizadasDe(A(), deNoviembre.alumnoId);
        expect(filas.map((fila) => [fila.fecha, fila.matricula_id])).toEqual([['2026-11-30', deNoviembre.matriculaId]]);
        expect(await usadasDe(A(), deNoviembre.matriculaId)).toBe(1);
        expect(await usadasDe(A(), dic.matriculaId)).toBe(0);
      });

      it('un alumno cuya única matrícula es la de diciembre no tiene matrícula del día el 30/11: 409 MENSUALIDAD_NO_VIGENTE', async () => {
        const soloDiciembre = await crearAlumno020(ctx, esc, { claseIds: [esc.e.miercoles.id] });

        const respuesta = await autorizar(ctx, secretariaEn(AHORA_30), soloDiciembre, C());

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
      });

      it('la autorizada cuenta en la ocupación de noviembre: con 19 matrículas de noviembre en C, la primera autorización entra y la segunda responde SIN_CUPO', async () => {
        await ocuparClase(esc, C(), 19, { ahora: AHORA_30 });
        const uno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.miercoles.id] });
        const otro = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.miercoles.id] });

        const primera = await autorizar(ctx, secretariaEn(AHORA_30), uno, C());
        const segunda = await autorizar(ctx, secretariaEn(AHORA_30), otro, C());

        expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
        expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(segunda)).toEqual({ horas: horarioDeClases([C()]) });
      });
    });
  },
);
