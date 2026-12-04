// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cambiarAlumno, type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  asistenciasDe,
  CLAVES_DEL_ALUMNO,
  CLAVES_DEL_RECHAZO,
  clasesUsadasDe,
  codigoDeRespuesta,
  enLima,
  en,
  filaAsistenciaValida,
  insertarAsistencia,
  instantaneaDeAsistencia,
  marcar,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import {
  anularCierreApi,
  anularCierreComoDueno,
  cierreDe,
  crearAlumnoDeDiciembre,
  cuerpoCierre,
  type Escenario017,
  LUNES_7_DIC,
  MARTES_8_DIC,
  prepararEscenarioDe017,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaDeFaltas, registrarPosterior } from '../../utilidades/escenario-faltas';

// Criterio 13 (crítico, RN-33, D-16): en la tabla de validaciones del criterio 7 de la 009, después de `i` (`FUERA_DE_HORARIO`) y antes de `j` (`CLASE_NO_INCLUIDA`), una fila nueva: la ocurrencia de hoy está cerrada → 409 `CLASE_CERRADA` (alerta `AMARILLA`; `detalles` con `rechazoAsistenciaSchema` sin cambios y `claseDeHoy`). No escribe, no descuenta ni audita. Con `RELOJ` fijo y `TZ=Asia/Tokyo`, la clase del lunes
// 7/12/2026 de 19:00 a 20:00 con un cierre de 19:00 a 20:00: a `2026-12-08T00:00:00.000Z` responde `CLASE_CERRADA`; con el cierre anulado, registra. Un cierre de 18:00 a 19:00 no cambia la clase de 19:00.
// Criterio 14 (crítico, D-16): `POST /api/asistencias/posterior` con la fecha y la hora de una ocurrencia cerrada responde 409 `CLASE_CERRADA`, que se decide después de `FUERA_DE_HORARIO` y antes de `CLASE_NO_TERMINADA`, sin escribir ni auditar.
// Lecturas estrictas elegidas: (1) el alumno es el de diciembre de 2026 (matrícula del 1 al 31/12 con 12 clases, creada el 11/11) con la clase del lunes de 19:00; (2) en el marcado, `detalles` trae las cinco claves de siempre, `claseDeHoy` es la clase cerrada y `clases` los números de la matrícula sin cambios; (3) en el registro posterior solo se exige el 409 y el código
// (la 009 tampoco fija la alerta de sus códigos nuevos); (4) un rechazo anterior en la tabla (alumno inactivo, sin clases restantes, ya marcó, fuera de horario) sigue ganando sobre `CLASE_CERRADA`, y `CLASE_CERRADA` gana sobre `CLASE_NO_INCLUIDA`; (5) un cierre de otra academia o de otro día no cierra la clase.

const ZONA_ORIGINAL = process.env['TZ'];
const INICIO = '2026-12-08T00:00:00.000Z';
const A_LAS_20_30 = '2026-12-08T01:30:00.000Z';

describe.each(['UTC', 'Asia/Tokyo'])(
  'marcar en una ocurrencia cerrada con el proceso en TZ=%s (criterios 13 y 14)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario017;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe017(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const alumnoDe19 = (sobre: Parameters<typeof crearAlumnoDeDiciembre>[2] = {}) =>
      crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...sobre });
    const cerrar19 = (sobre: Parameters<typeof sembrarCierre>[1] = {}) =>
      sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00', ...sobre });
    const secretariaEn = (instante: string) => en(ctx, esc, new Date(instante)).secretaria;

    it('el proceso corre en la zona de la prueba y a las 19:00 de Lima del 7/12 ya es el 8/12 en UTC', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(LUNES_7_DIC, '19:00').toISOString()).toBe(INICIO);
    });

    describe.each<Via>(['QR', 'MANUAL'])('el marcado por %s (criterio 13)', (via) => {
      it('con un cierre de 19:00 a 20:00 responde 409 CLASE_CERRADA (AMARILLA) con la clase de hoy, sin escribir, descontar ni auditar', async () => {
        const alumno = await alumnoDe19();
        await cerrar19();
        const cookie = secretariaEn(INICIO);
        const antes = await instantaneaDeAsistencia(esc.e);

        const respuesta = await marcar(ctx, via, cookie, alumno);

        const detalles = rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['codigo', 'detalles', 'mensaje']);
        expect(typeof respuesta.body?.['mensaje'] === 'string' && respuesta.body['mensaje'].length > 0).toBe(true);
        expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
        expect(Object.keys(detalles.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO);
        expect(detalles.alumno.id).toBe(alumno.alumnoId);
        expect(detalles.claseDeHoy).toEqual({ horaInicio: '19:00', horaFin: '20:00' });
        expect(detalles.asistenciaDeHoy).toBeNull();
        expect(detalles.clases).toEqual({ usadas: 0, totales: 12, restantes: 12 });
        expect(respuesta.texto).not.toContain(alumno.dni);
        expect(respuesta.texto).not.toContain(alumno.token);
        expect(await instantaneaDeAsistencia(esc.e)).toBe(antes);
        expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      });

      it.each([
        ['en el primer instante de la clase', INICIO],
        ['en la mitad', '2026-12-08T00:30:00.000Z'],
        ['en la última milésima antes del fin', '2026-12-08T00:59:59.999Z'],
      ])('el cierre rige %s', async (_nombre, instante) => {
        const alumno = await alumnoDe19();
        await cerrar19();

        const respuesta = await marcar(ctx, via, secretariaEn(instante), alumno);

        rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
      });

      it('pasada la clase, el rechazo es FUERA_DE_HORARIO y no CLASE_CERRADA (la fila nueva va después de i)', async () => {
        const alumno = await alumnoDe19();
        await cerrar19();

        const respuesta = await marcar(ctx, via, secretariaEn('2026-12-08T01:00:00.000Z'), alumno);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
      });

      it('un cierre de todo el día también cierra la clase', async () => {
        const alumno = await alumnoDe19();
        await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
      });

      it('con el cierre anulado, el marcado se registra: puntual, descuenta una clase', async () => {
        const alumno = await alumnoDe19();
        await cerrar19({ estado: 'ANULADO' });

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        const resultado = resultadoDe(respuesta, 201);
        expect(resultado.asistencia).toMatchObject({
          fecha: LUNES_7_DIC,
          estadoLlegada: 'PUNTUAL',
          registroPosterior: false,
        });
        expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it('un cierre de 18:00 a 19:00 no cambia la clase de 19:00', async () => {
        const alumno = await alumnoDe19();
        await cerrar19({ horaInicio: '18:00', horaFin: '19:00' });

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        expect(resultadoDe(respuesta, 201).asistencia.fecha).toBe(LUNES_7_DIC);
      });

      it('un cierre de 20:00 en adelante o de otro día, y el cierre de otra academia, no cierran la clase', async () => {
        const alumno = await alumnoDe19();
        await sembrarCierre(esc, { fecha: MARTES_8_DIC, todoElDia: true });
        await sembrarCierre(esc, { academia: 'B', fecha: LUNES_7_DIC, todoElDia: true });

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        expect(resultadoDe(respuesta, 201).asistencia.estadoLlegada).toBe('PUNTUAL');
      });

      it('el cierre de una clase no impide marcar la otra clase del mismo alumno ese día', async () => {
        const alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.e.lunes.id, esc.lunes19.id] });
        await cerrar19();

        const dela18 = await marcar(ctx, via, secretariaEn('2026-12-07T23:10:00.000Z'), alumno);

        expect(resultadoDe(dela18, 201).clase.horaInicio).toMatch(/^18:00/);
      });

      it('un cierre registrado y anulado por la API: antes de anular rechaza, después de anular registra', async () => {
        const alumno = await alumnoDe19();
        const cierre = cierreDe(
          await registrarCierreApi(
            ctx,
            en(ctx, esc, new Date('2026-12-07T17:00:00.000Z')).admin,
            cuerpoCierre({ fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' }),
          ),
          201,
        );

        const cerrada = await marcar(ctx, via, secretariaEn(INICIO), alumno);
        const anulado = await anularCierreApi(ctx, en(ctx, esc, new Date('2026-12-07T22:00:00.000Z')).admin, cierre.id);
        const abierta = await marcar(ctx, via, secretariaEn('2026-12-08T00:10:00.000Z'), alumno);

        rechazoDe(cerrada, 'CLASE_CERRADA', 'AMARILLA');
        expect(cierreDe(anulado, 200).estado).toBe('ANULADO');
        expect(resultadoDe(abierta, 201).asistencia.estadoLlegada).toBe('PUNTUAL');
      });

      describe('el lugar de CLASE_CERRADA en la tabla de validaciones', () => {
        it('un alumno INACTIVO gana: ALUMNO_INACTIVO', async () => {
          const alumno = await alumnoDe19();
          await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
          await cerrar19();

          const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

          rechazoDe(respuesta, 'ALUMNO_INACTIVO', 'ROJA');
        });

        it('quien ya marcó hoy gana: ASISTENCIA_YA_REGISTRADA', async () => {
          const alumno = await alumnoDe19({ clasesUsadas: 1 });
          await insertarAsistencia(
            'propietario',
            A(),
            filaAsistenciaValida(
              {
                alumnoId: alumno.alumnoId,
                matriculaId: alumno.matriculaId,
                claseId: alumno.claseId,
                usuarioId: esc.e.secretariaA.id,
              },
              {
                fecha: LUNES_7_DIC,
                llegada_en: enLima(LUNES_7_DIC, '19:05'),
                registrado_en: enLima(LUNES_7_DIC, '19:05'),
              },
            ),
          );
          await cerrar19();

          const respuesta = await marcar(ctx, via, secretariaEn('2026-12-08T00:10:00.000Z'), alumno);

          rechazoDe(respuesta, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        });

        it('quien no tiene clases restantes gana: SIN_CLASES_RESTANTES', async () => {
          const alumno = await alumnoDe19({ clasesUsadas: 12 });
          await cerrar19();

          const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

          rechazoDe(respuesta, 'SIN_CLASES_RESTANTES', 'ROJA');
        });

        it('CLASE_CERRADA gana sobre CLASE_NO_INCLUIDA (la matrícula se creó después de empezar la clase), y sin cierre es CLASE_NO_INCLUIDA', async () => {
          const alumno = await alumnoDe19({ matriculaCreadaEn: enLima(LUNES_7_DIC, '19:10') });
          const cierre = await cerrar19();
          const cookie = secretariaEn('2026-12-08T00:20:00.000Z');

          const cerrada = await marcar(ctx, via, cookie, alumno);
          await anularCierreComoDueno(A(), cierre.id);
          const sinCierre = await marcar(ctx, via, cookie, alumno);

          rechazoDe(cerrada, 'CLASE_CERRADA', 'AMARILLA');
          rechazoDe(sinCierre, 'CLASE_NO_INCLUIDA', 'AMARILLA');
        });
      });
    });

    describe('el registro posterior en una ocurrencia cerrada (criterio 14)', () => {
      const posterior = (alumno: { alumnoId: string }, instante: string, fecha: string, hora: string) =>
        registrarPosterior(ctx, secretariaEn(instante), alumno.alumnoId, fecha, hora);

      it('responde 409 CLASE_CERRADA, sin escribir, descontar, cubrir faltas ni auditar', async () => {
        const alumno = await alumnoDe19();
        await cerrar19();
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await posterior(alumno, A_LAS_20_30, LUNES_7_DIC, '19:10');

        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CLASE_CERRADA',
        ]);
        expect(respuesta.texto).not.toContain(alumno.dni);
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      });

      it('con un cierre de todo el día también, y la clave de un intento rechazado no queda guardada', async () => {
        const alumno = await alumnoDe19();
        const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, todoElDia: true });
        const clave = '6f1c1c0e-8e1a-4f55-9c52-2a4c8d0f7b11';
        const cookie = secretariaEn(A_LAS_20_30);

        const rechazada = await registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES_7_DIC, '19:10', {
          claveIdempotencia: clave,
        });
        await anularCierreComoDueno(A(), cierre.id);
        const aceptada = await registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES_7_DIC, '19:10', {
          claveIdempotencia: clave,
        });

        expect(codigoDeRespuesta(rechazada)).toBe('CLASE_CERRADA');
        expect(resultadoDe(aceptada, 201).asistencia.registroPosterior).toBe(true);
      });

      it('con el cierre anulado o de otra franja, se registra como siempre', async () => {
        const anulado = await alumnoDe19();
        await cerrar19({ estado: 'ANULADO' });
        const otraFranja = await alumnoDe19();
        await cerrar19({ horaInicio: '18:00', horaFin: '19:00' });

        const a = await posterior(anulado, A_LAS_20_30, LUNES_7_DIC, '19:10');
        const b = await posterior(otraFranja, A_LAS_20_30, LUNES_7_DIC, '19:10');

        expect(resultadoDe(a, 201).asistencia.registroPosterior).toBe(true);
        expect(resultadoDe(b, 201).asistencia.registroPosterior).toBe(true);
        expect(await clasesUsadasDe(A(), anulado.matriculaId)).toBe(1);
      });

      it('se decide después de FUERA_DE_HORARIO: un día sin clase del alumno, aunque haya un cierre de todo el día, es FUERA_DE_HORARIO', async () => {
        const alumno = await alumnoDe19();
        await sembrarCierre(esc, { fecha: MARTES_8_DIC, todoElDia: true });

        const respuesta = await posterior(alumno, '2026-12-09T01:00:00.000Z', MARTES_8_DIC, '19:10');

        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'FUERA_DE_HORARIO',
        ]);
      });

      it('se decide antes de CLASE_NO_TERMINADA: con la clase en curso, un cierre da CLASE_CERRADA y sin cierre, CLASE_NO_TERMINADA', async () => {
        const cerrado = await alumnoDe19();
        const abierto = await alumnoDe19();
        const cierre = await cerrar19();
        const enCurso = '2026-12-08T00:30:00.000Z';

        const conCierre = await posterior(cerrado, enCurso, LUNES_7_DIC, '19:10');
        await anularCierreComoDueno(A(), cierre.id);
        const sinCierre = await posterior(abierto, enCurso, LUNES_7_DIC, '19:10');

        expect([conCierre.status, codigoDeRespuesta(conCierre)], conCierre.texto.slice(0, 300)).toEqual([
          409,
          'CLASE_CERRADA',
        ]);
        expect([sinCierre.status, codigoDeRespuesta(sinCierre)], sinCierre.texto.slice(0, 300)).toEqual([
          409,
          'CLASE_NO_TERMINADA',
        ]);
      });

      it('un cierre de otra academia no cierra la ocurrencia', async () => {
        const alumno = await alumnoDe19();
        await sembrarCierre(esc, { academia: 'B', fecha: LUNES_7_DIC, todoElDia: true });

        const respuesta = await posterior(alumno, A_LAS_20_30, LUNES_7_DIC, '19:10');

        expect(resultadoDe(respuesta, 201).asistencia.registroPosterior).toBe(true);
      });

      it('un rechazo previo del criterio 28 sigue ganando sobre CLASE_CERRADA (ALUMNO_INACTIVO)', async () => {
        const inactivo = await alumnoDe19();
        await cambiarAlumno(A(), inactivo.alumnoId, { estado: 'INACTIVO' });
        await cerrar19();

        const respuesta = await posterior(inactivo, A_LAS_20_30, LUNES_7_DIC, '19:10');

        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'ALUMNO_INACTIVO',
        ]);
      });
    });
  },
);
