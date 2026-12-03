// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  cambiarMatricula,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  enLima,
  LUNES,
  marcar,
  MARTES,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { leerClasePorId, sembrarClase, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import { RUTA_MI_ASISTENCIA, RUTA_MI_PANEL } from '../../utilidades/escenario-panel';
import { consultarMes, ejecutarFaltas, inasistenciasDe, leerInasistencias } from '../../utilidades/escenario-faltas';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  cuerpoAsistenciaParticular,
  type Escenario016b,
  leerAsistenciaDeClase,
  MOTIVO_POSTERIOR,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
  rutaMiAsistenciaDeAlumno,
} from '../../utilidades/escenario-sesion-particular';
import { leerMatriculas } from '../../utilidades/inscripciones';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 32 (crítico, RN-14, RN-16, D-08): la asistencia `PARTICULAR` no cambia `clases_usadas` de ninguna matrícula (RN-14 es del plan); el mismo alumno marca su clase grupal ese día por QR o manual, antes o después, con 201 (RN-16); la tarea de faltas no la cuenta como asistencia del día ni registra una falta por la particular; las
// consultas del mes (009b, 011 y 012) no la muestran. No exige mensualidad al día (RN-15 es del plan) ni pasa por el QR (criterio 30).
// Lecturas estrictas elegidas: (1) el escenario es el de la 009b: el alumno tiene la clase grupal de los lunes de 18:00 a 19:00 (el 16/11/2026) y una particular el mismo lunes de 15:00 a 16:00 (la prueba la registra a las 15:30, o después con motivo a las 19:30); (2) «no cambia `clases_usadas`» se comprueba con la fila completa de la matrícula
// antes y después, también con una matrícula sin clases restantes, vencida o finalizada, y con un cliente sin matrícula (el registro responde 201 en todos); (3) «antes o después» son los dos órdenes con las dos vías (QR y manual); (4) la falta de la clase grupal del lunes se registra aunque haya una asistencia `PARTICULAR` ese día, y esa falta queda sin cubrir
// (la particular no la cubre); un día sin clase grupal no deja ninguna falta por la particular, y una particular pagada que nadie registró no deja falta ni asistencia («no hay "no asistió"»); (5) las consultas del mes se comparan antes y después del registro, con el reloj fijo, byte a byte: la de recepción (`GET /api/alumnos/{id}/asistencias`), la del alumno (`GET /api/mi-panel` y `/mi-panel/asistencias`) y la del entrenador
// (`GET /api/mis-alumnos/{id}/asistencias`).

describe('la asistencia de la clase particular no descuenta ni cuenta para «una por día» (criterio 32)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const matriculaDe = async (alumno: AlumnoDeAsistencia) =>
    (await leerMatriculas(A())).find((fila) => fila.id === alumno.matriculaId);
  /** Una clase particular PAGADA del alumno el lunes 16/11 a las 15:00 (60 minutos). */
  const particularDe = (alumno: Pick<AlumnoDeAsistencia, 'alumnoId'>, sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'PAGADA', alumnoId: alumno.alumnoId, fecha: LUNES, horaInicio: '15:00', ...sobre });
  const A_LAS = (hora: string) => enLima(LUNES, `${hora}:00.000`);

  describe('no descuenta clases del plan (RN-14) ni pide mensualidad al día (RN-15)', () => {
    it('el registro durante la clase deja la matrícula del alumno exactamente como estaba (clases_usadas, actualizado_en y todo)', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 3 });
      const clase = await particularDe(alumno);
      const antes = await matriculaDe(alumno);

      const respuesta = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await matriculaDe(alumno)).toEqual(antes);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(3);
    });

    it('el registro posterior (con motivo) tampoco cambia la matrícula', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 5 });
      const clase = await particularDe(alumno);
      const antes = await matriculaDe(alumno);

      const respuesta = await registrarAsistenciaApi(
        ctx,
        sesionesEn(ctx, esc, A_LAS('19:30')).admin,
        clase.id,
        cuerpoAsistenciaParticular({ horaLlegada: '15:10', motivo: MOTIVO_POSTERIOR }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await matriculaDe(alumno)).toEqual(antes);
    });

    it('un alumno sin clases restantes (12 de 12 usadas) registra su particular: 201 y la matrícula no cambia', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesTotales: 12, clasesUsadas: 12 });
      const clase = await particularDe(alumno);
      const antes = await matriculaDe(alumno);

      const respuesta = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await matriculaDe(alumno)).toEqual(antes);
    });

    it.each([
      ['un alumno vencido con su matrícula FINALIZADA', 'ALUMNO_VENCIDO', 'FINALIZADA'],
      ['un alumno con su matrícula CANCELADA', 'ALUMNO_VENCIDO', 'CANCELADA'],
    ] as const)(
      '%s registra su particular: 201 (la mensualidad no se exige) y la matrícula no cambia',
      async (_nombre, estadoDelAlumno, estadoMatricula) => {
        const alumno = await crearAlumnoDeAsistencia(ctx, esc, { estadoDelAlumno });
        await cambiarMatricula(A(), alumno.matriculaId, { estado: estadoMatricula });
        const clase = await particularDe(alumno);
        const antes = await matriculaDe(alumno);

        const respuesta = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(await matriculaDe(alumno)).toEqual(antes);
      },
    );

    it('un cliente que nunca pagó una mensualidad (sin matrícula ni cuenta) registra su particular: 201 y sigue siendo cliente', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA', fecha: LUNES, horaInicio: '15:00' });
      const matriculasAntes = await leerMatriculas(A());

      const respuesta = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerMatriculas(A())).toEqual(matriculasAntes);
    });
  });

  describe('el mismo alumno marca su clase grupal ese día, antes o después, por QR o manual (RN-16)', () => {
    it.each<Via>(['QR', 'MANUAL'])(
      'por %s: registra la particular de las 15:00 y después marca la grupal de las 18:00: 201 y 201, y solo la grupal descuenta una clase',
      async (via) => {
        const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 2 });
        const clase = await particularDe(alumno);

        const particular = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);
        const grupal = await marcar(ctx, via, sesionesEn(ctx, esc, A_LAS('18:05')).secretaria, alumno);

        expect(particular.status, particular.texto).toBe(201);
        resultadoDe(grupal, 201);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(3);
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas.map((fila) => fila.tipo).sort()).toEqual(['NORMAL', 'PARTICULAR']);
        expect(filas.filter((fila) => fila.tipo === 'PARTICULAR')[0]?.fecha).toBe(LUNES);
        expect(filas.filter((fila) => fila.tipo === 'NORMAL')[0]?.fecha).toBe(LUNES);
      },
    );

    it.each<Via>(['QR', 'MANUAL'])(
      'por %s: marca la grupal de las 18:00 y después registra la particular de las 15:00 con motivo: 201 y 201, y la matrícula queda con la clase de la grupal',
      async (via) => {
        const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 2 });
        const clase = await particularDe(alumno);

        const grupal = await marcar(ctx, via, sesionesEn(ctx, esc, A_LAS('18:05')).secretaria, alumno);
        const particular = await registrarAsistenciaApi(
          ctx,
          sesionesEn(ctx, esc, A_LAS('19:30')).secretaria,
          clase.id,
          cuerpoAsistenciaParticular({ horaLlegada: '15:10', motivo: MOTIVO_POSTERIOR }),
        );

        resultadoDe(grupal, 201);
        expect(particular.status, particular.texto).toBe(201);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(3);
        expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo).sort()).toEqual([
          'NORMAL',
          'PARTICULAR',
        ]);
      },
    );
  });

  describe('la tarea de faltas', () => {
    const AL_FINAL_DEL_LUNES = A_LAS('19:30');

    it('el alumno que registró su particular y no fue a su clase grupal del lunes tiene su falta: la particular no cuenta como asistencia del día ni la cubre', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const clase = await particularDe(alumno);
      await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, A_LAS('15:30')).secretaria, clase.id);

      await ejecutarFaltas(ctx, AL_FINAL_DEL_LUNES);

      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({
        fecha: LUNES,
        clase_id: alumno.claseId,
        asistencia_id: null,
        cubierta_en: null,
      });
    });

    it('un día sin clase grupal del alumno (el martes) no deja ninguna falta por la particular, la registre o no', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const registrada = await particularDe(alumno, { fecha: MARTES, horaInicio: '10:00' });
      const sinRegistrar = await particularDe(alumno, { fecha: MARTES, horaInicio: '12:00' });
      await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, enLima(MARTES, '10:30')).secretaria, registrada.id);

      await ejecutarFaltas(ctx, enLima(MARTES, '21:00'));

      expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((falta) => falta.fecha === MARTES)).toEqual([]);
      expect((await leerClasePorId(A(), sinRegistrar.id)).estado, 'no hay «no asistió»: sigue PAGADA').toBe('PAGADA');
      expect(await leerAsistenciaDeClase(A(), sinRegistrar.id)).toEqual([]);
    });

    it('una particular pagada que nadie registró no deja asistencia ni falta, aunque haya pasado su hora y corra la tarea', async () => {
      const cliente = await sembrarClase(esc, { estado: 'PAGADA', fecha: LUNES, horaInicio: '09:00' });

      await ejecutarFaltas(ctx, AL_FINAL_DEL_LUNES);

      expect(await leerAsistenciaDeClase(A(), cliente.id)).toEqual([]);
      expect((await leerClasePorId(A(), cliente.id)).estado).toBe('PAGADA');
      expect(await leerInasistencias(A())).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toEqual([]);
    });
  });

  describe('las consultas del mes no muestran la particular (009b, 011 y 012)', () => {
    it.each([
      ['la consulta de recepción (GET /api/alumnos/{id}/asistencias)', 'recepcion'],
      ['el panel del alumno (GET /api/mi-panel)', 'panel'],
      ['el historial del alumno (GET /api/mi-panel/asistencias)', 'historial'],
      ['la consulta del entrenador (GET /api/mis-alumnos/{id}/asistencias)', 'entrenador'],
    ] as const)(
      '%s es la misma antes y después de registrar la particular (de las dos formas)',
      async (_nombre, cual) => {
        const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 1 });
        const grupal = await marcar(ctx, 'MANUAL', sesionesEn(ctx, esc, A_LAS('18:05')).secretaria, alumno);
        resultadoDe(grupal, 201);
        const posterior = await particularDe(alumno, { horaInicio: '12:00' });
        const durante = await particularDe(alumno, { horaInicio: '19:00' });
        const instante = A_LAS('19:30');
        const sesiones = sesionesEn(ctx, esc, instante);
        const cuenta = cookieDeUsuario({ id: alumno.usuarioId, academiaId: A(), rol: 'ALUMNO' }, instante);
        const leer = async (): Promise<string> => {
          const respuesta =
            cual === 'recepcion'
              ? await consultarMes(ctx, sesiones.secretaria, alumno.alumnoId, '2026-11')
              : cual === 'panel'
                ? await ctx.http.get(RUTA_MI_PANEL, { cookie: cuenta })
                : cual === 'historial'
                  ? await ctx.http.get(`${RUTA_MI_ASISTENCIA}?mes=2026-11`, { cookie: cuenta })
                  : await ctx.http.get(rutaMiAsistenciaDeAlumno(alumno.alumnoId, '2026-11'), {
                      cookie: sesiones.entrenador,
                    });
          expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
          return respuesta.texto;
        };
        const antes = await leer();

        const a = await registrarAsistenciaApi(
          ctx,
          sesiones.secretaria,
          posterior.id,
          cuerpoAsistenciaParticular({ horaLlegada: '12:10', motivo: MOTIVO_POSTERIOR }),
        );
        const b = await registrarAsistenciaApi(ctx, sesiones.secretaria, durante.id);

        expect([a.status, b.status], `${a.texto} ${b.texto}`).toEqual([201, 201]);
        expect(await leer()).toBe(antes);
      },
    );
  });
});
