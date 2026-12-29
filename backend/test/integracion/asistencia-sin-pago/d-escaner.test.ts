// spec: 043-pagos-pendientes (pruebas protegidas)
import { resultadoAsistenciaSchema, rechazoAsistenciaSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cambiarMatricula,
  CLAVES_DEL_RECHAZO,
  CLAVES_DEL_RESULTADO,
  type EscenarioDeAsistencia,
  rechazoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCobro } from '../../utilidades/cobros';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { registrarPosterior } from '../../utilidades/escenario-faltas';
import { sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { enLima } from '../../utilidades/caja';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { autorizar } from '../fuera-de-horario/ayudantes';
import { estadoYCodigo, ir, prepararB } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  comprobarInvariante,
  darPermiso,
  ENERO,
  exigirRutasDe043b,
  LUN_1,
  LUN_8,
  MAR_2,
  marcarEn,
  MIE_3,
  permisos,
  ponerEnVerificacion,
  resultadoSinPago,
  sinPago,
  usadas,
} from './utilidades';

// Criterios 25 y 26 (críticos, D-43 punto 19, P-4, RN-15, D-16): con un permiso vigente el escáner deja pasar, solo en el horario de siempre (el de la matrícula de M en verificación o el del último mes
// pagado) y en la ventana de siempre.

describe('043b: el escáner deja pasar (criterios 25 y 26)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const permitir = async (a: AlumnoSinPagar, tope = 4, hora = '10:00') => {
    exigirRutasDe043b(ctx.app);
    await darPermiso(ctx, ir(ctx, esc, LUN_1, hora).secretaria, a.alumnoId, tope);
  };

  describe('criterio 25', () => {
    it.each(['QR', 'MANUAL'] as const)(
      'por %s, el lunes 01/02 a las 18:05: 201, puntual, SIN_PAGO, usadas 1 y le quedan 3 de 4',
      async (via) => {
        const ana = await alumno(esc);
        await permitir(ana);

        const respuesta = await marcarEn(ctx, esc, ana, LUN_1, '18:05', via);
        const resultado = resultadoSinPago(respuesta);

        expect(Object.keys(resultado).sort()).toEqual([...CLAVES_DEL_RESULTADO, 'sinPago'].sort());
        expect(resultadoAsistenciaSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
        expect(resultado.asistencia).toMatchObject({
          fecha: LUN_1,
          horaLlegada: '18:05',
          estadoLlegada: 'PUNTUAL',
          metodo: via,
          registroPosterior: false,
        });
        expect(resultado.sinPago).toEqual({ usadas: 1, tope: 4 });
        expect(resultado.clases).toEqual({ usadas: 1, totales: 4, restantes: 3 });
        expect(resultado.clase).toEqual({
          id: esc.e.lunes.id,
          nivel: 'BASICO',
          diaSemana: 1,
          horaInicio: '18:00',
          horaFin: '19:00',
        });
        expect(resultado.alumno.id).toBe(ana.alumnoId);
        expect(resultado.repetida).toBe(false);
        const [fila] = await sinPago(ana);
        const [permiso] = await permisos(ana);
        expect(fila).toMatchObject({
          asistencia_id: resultado.asistencia.id,
          fecha: LUN_1,
          tipo: 'SIN_PAGO',
          matricula_de_la_asistencia: null,
          permiso_id: permiso?.id,
          avisado_por: null,
          avisado_en: null,
          matricula_id: null,
          descontada_en: null,
        });
        expect(permiso?.usadas).toBe(1);
        await comprobarInvariante(ana.academiaId);
      },
    );

    it('no toca ninguna matrícula, pago ni caja: solo nace la asistencia y sube lo usado', async () => {
      const ana = await alumno(esc);
      await permitir(ana);
      ir(ctx, esc, LUN_1, '18:05');
      const cambian = ['asistencias', 'asistencias_sin_pago', 'permisos_sin_pago'];
      const foto = async () =>
        Object.entries(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).filter(
          ([tabla]) => !cambian.some((nombre) => tabla.endsWith(nombre)),
        );
      const antes = await foto();

      await asistir(ctx, esc, ana, LUN_1);

      expect(await foto()).toEqual(antes);
    });

    it('usa las clases del permiso una a una y la tardanza es la de la academia', async () => {
      const ana = await alumno(esc);
      await permitir(ana, 4);

      expect((await asistir(ctx, esc, ana, LUN_1, '18:10')).asistencia.estadoLlegada).toBe('PUNTUAL');
      const segunda = await asistir(ctx, esc, ana, MIE_3, '18:11');

      expect(segunda.asistencia.estadoLlegada).toBe('TARDE');
      expect(segunda.sinPago).toEqual({ usadas: 2, tope: 4 });
      expect(segunda.clases).toEqual({ usadas: 2, totales: 4, restantes: 2 });
      expect(await usadas(ana)).toEqual([2]);
    });

    it('sin permiso, MENSUALIDAD_NO_VIGENTE idéntico al de hoy', async () => {
      const ana = await alumno(esc);

      const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');

      expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
      expect(rechazoAsistenciaSchema.safeParse(detalles).success).toBe(true);
    });

    it('sin permiso y con el pago en verificación, PAGO_EN_VERIFICACION idéntico al de hoy', async () => {
      const ana = await alumno(esc);
      await ponerEnVerificacion(esc, ana);

      const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'PAGO_EN_VERIFICACION', 'ROJA');

      expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
    });

    it('con el pago en verificación y un permiso vigente, pasa', async () => {
      const ana = await alumno(esc);
      await ponerEnVerificacion(esc, ana);
      await permitir(ana);

      const resultado = await asistir(ctx, esc, ana, LUN_1);

      expect(resultado.sinPago).toEqual({ usadas: 1, tope: 4 });
      expect((await sinPago(ana))[0]?.matricula_de_la_asistencia).toBeNull();
    });
  });

  describe('criterio 26: a qué clase', () => {
    it.each([
      ['17:59:59.999', null],
      ['18:00:00.000', 'PUNTUAL'],
      ['18:59:59.999', 'TARDE'],
      ['19:00:00.000', null],
    ] as const)('a las %s del lunes, la ventana es [18:00, 19:00)', async (hora, estado) => {
      const ana = await alumno(esc);
      await permitir(ana);

      const respuesta = await marcarEn(ctx, esc, ana, LUN_1, hora);

      if (estado === null) {
        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await usadas(ana)).toEqual([0]);
        expect(await sinPago(ana)).toEqual([]);
      } else {
        expect(resultadoSinPago(respuesta).asistencia.estadoLlegada).toBe(estado);
      }
    });

    it('un martes, FUERA_DE_HORARIO', async () => {
      const ana = await alumno(esc);
      await permitir(ana);

      rechazoDe(await marcarEn(ctx, esc, ana, MAR_2), 'FUERA_DE_HORARIO', 'AMARILLA');

      expect(await usadas(ana)).toEqual([0]);
    });

    it('con la matrícula de M en verificación, su horario es el de esa matrícula y no el del último mes pagado', async () => {
      const ana = await alumno(esc);
      await ponerEnVerificacion(esc, ana, { claseIds: [esc.lunes19.id] });
      await permitir(ana);

      rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, '18:05'), 'FUERA_DE_HORARIO', 'AMARILLA');
      const resultado = await asistir(ctx, esc, ana, LUN_1, '19:05');

      expect(resultado.clase.horaInicio).toBe('19:00');
    });

    it.each([
      ['el de enero es el de las 19:00', ['19:00', '18:00']],
      ['el de enero es el de las 18:00', ['18:00', '19:00']],
    ] as const)('sin verificación, manda el del último mes pagado: %s', async (_nombre, [dentro, fuera]) => {
      const ana = await alumno(esc, {
        pagados: ['2026-12'],
        claseIds: [dentro === '19:00' ? esc.e.lunes.id : esc.lunes19.id],
      });
      await sembrarCobro({
        academiaId: ana.academiaId,
        planId: esc.e.plan.id,
        claseIds: [dentro === '19:00' ? esc.lunes19.id : esc.e.lunes.id],
        desde: { anio: Number(ENERO.slice(0, 4)), mes: 1 },
        meses: 1,
        conSolicitud: false,
        estado: 'VIGENTE',
        alumnoId: ana.alumnoId,
        dni: ana.dni,
      });
      await permitir(ana);

      rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, `${fuera.slice(0, 2)}:05`), 'FUERA_DE_HORARIO', 'AMARILLA');
      expect((await asistir(ctx, esc, ana, LUN_1, `${dentro.slice(0, 2)}:05`)).clase.horaInicio).toBe(dentro);
    });

    it('con la piscina cerrada a esa hora, CLASE_CERRADA y no consume', async () => {
      const ana = await alumno(esc);
      await permitir(ana);
      await sembrarCierre(esc, { fecha: LUN_1 });

      rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'CLASE_CERRADA', 'AMARILLA');

      expect(await usadas(ana)).toEqual([0]);
      expect(await sinPago(ana)).toEqual([]);
    });

    it('queda en la clase de su nivel de hoy a esa hora', async () => {
      const ana = await alumno(esc);
      await cambiarAlumno(ana.academiaId, ana.alumnoId, { nivel: 'INTERMEDIO' });
      await permitir(ana);

      const resultado = await asistir(ctx, esc, ana, LUN_1);

      expect(resultado.clase).toMatchObject({
        id: esc.e.intermedioLunes.id,
        nivel: 'INTERMEDIO',
        horaInicio: '18:00',
      });
    });

    it('sin una clase de su nivel a esa hora, queda «Sin entrenador asignado»', async () => {
      const ana = await alumno(esc);
      await cambiarAlumno(ana.academiaId, ana.alumnoId, { nivel: 'AVANZADO' });
      await permitir(ana);

      const resultado = await asistir(ctx, esc, ana, LUN_1);

      expect(resultado.clase).toEqual({
        id: null,
        nivel: 'AVANZADO',
        diaSemana: 1,
        horaInicio: '18:00',
        horaFin: '19:00',
      });
    });

    it('«Autorizar en otro horario» sigue exigiendo la mensualidad', async () => {
      const ana = await alumno(esc);
      await permitir(ana);
      const cookies = ir(ctx, esc, LUN_1, '19:05');

      const respuesta = await autorizar(ctx, cookies.secretaria, ana, esc.lunes19.id);

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
      expect(await usadas(ana)).toEqual([0]);
    });

    it('el registro posterior sigue exigiendo la mensualidad', async () => {
      const ana = await alumno(esc);
      await permitir(ana);
      const cookies = ir(ctx, esc, LUN_1, '20:00');

      const respuesta = await registrarPosterior(ctx, cookies.admin, ana.alumnoId, LUN_1, '18:05');

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
      expect(await usadas(ana)).toEqual([0]);
      expect(await sinPago(ana)).toEqual([]);
    });

    it('si a esa hora tiene una recuperación agendada, se marca la agendada y no se usa el permiso', async () => {
      const ana = await alumno(esc);
      const entrenador = await crearEntrenadorDePrueba(ana.academiaId);
      const otra = await crearClaseDePrueba(
        ana.academiaId,
        entrenador.id,
        { nivel: 'AVANZADO', dia_semana: 1, hora_inicio: '18:00' },
        { cupo: 20 },
      );
      // Una habilitación sale de un mes cerrado: enero, ya `FINALIZADA`.
      await cambiarMatricula(ana.academiaId, ana.matriculaIds[0] as string, { estado: 'FINALIZADA' });
      const habilitadaEn = enLima(LUN_1, '08:00');
      const habilitacion = await sembrarHabilitacion(esc, {
        alumnoId: ana.alumnoId,
        matriculaOrigenId: ana.matriculaIds[0] as string,
        cantidad: 2,
        fechaLimite: '2027-02-28',
        autorizadoEn: habilitadaEn,
      });
      await sembrarAgendada(esc, {
        habilitacionId: habilitacion.id,
        alumnoId: ana.alumnoId,
        claseId: otra.id,
        fecha: LUN_1,
        agendadaEn: enLima(LUN_1, '09:00'),
      });
      await permitir(ana);

      const resultado = resultadoSinPago(await marcarEn(ctx, esc, ana, LUN_1));

      expect(resultado.recuperacionAgendada).toBeDefined();
      expect(resultado).not.toHaveProperty('sinPago');
      expect(await usadas(ana)).toEqual([0]);
      expect(await sinPago(ana)).toEqual([]);
      // La semana siguiente, sin agendada, sí usa el permiso.
      expect((await asistir(ctx, esc, ana, LUN_8)).sinPago).toEqual({ usadas: 1, tope: 4 });
    });
  });
});
