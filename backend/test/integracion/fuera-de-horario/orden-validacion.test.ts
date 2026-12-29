// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas` (antes `claseIds`).
// Actualizada por la 045a (spec 045-clases-extra, criterio 18 y «Pruebas protegidas existentes que cambian»: 020, criterio 4 b; D-43 punto 15, aprobada por Bryan el 26/12/2026): el paso b rechaza solo una asistencia a la misma hora de inicio que C; las pruebas de ese paso y las que lo comparan con otros siembran la asistencia a las 19:00. Se agrega que la de otra hora ya no impide autorizar. El orden de los pasos no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { en, enLima, cambiarMatricula, type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { crearAlumnoDeAgenda, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { codigoDe, detallesDe, instantaneaCompleta, resumen } from '../../utilidades/escenario-clases-particulares';
import { actualizarFila } from '../../utilidades/planes-clases';
import {
  AHORA_020,
  autorizar,
  autorizadasDe,
  crearAlumno020,
  type Escenario020,
  LUNES_14,
  ocuparClase,
  ponerPagoEnVerificacionDeDiciembre,
  prepararEscenarioDe020,
  sembrarAsistenciaDeHoy,
} from './ayudantes';

// Criterio 4 (crítico, HU-38, RN-15, RN-30, D-16): `decidirAutorizacion` decide en este orden y el primer caso que aplica gana: a) alumno INACTIVO (409 `ALUMNO_INACTIVO`, roja); b) hoy ya tiene una asistencia `NORMAL` o `FUERA_HORARIO` a la misma hora de inicio de C (045a; 409 `ASISTENCIA_YA_REGISTRADA`, amarilla);
// c) sin matrícula del día y con un pago en verificación (409 `PAGO_EN_VERIFICACION`, roja); d) sin matrícula del día (409 `MENSUALIDAD_NO_VIGENTE`, roja); e) sin clases restantes (409 `SIN_CLASES_RESTANTES`, roja); f) alguna de sus sesiones de hoy, cerrada o no, contiene «ahora» (409 `EN_SU_HORARIO` con
// `detalles: { sesion: { horaInicio, horaFin } }`); g) C inactiva, de otro día, que no empezó o que ya terminó (409 `CLASE_NO_EN_CURSO` con `detalles: { motivo }` en el orden `CLASE_INACTIVA`, `OTRO_DIA`, `NO_EMPIEZA`, `YA_TERMINO`); h) la ocurrencia de C hoy está cerrada (409 `HORARIO_CERRADO` con `detalles: { cierre }`);
// i) ocupación de C hoy >= aforo (409 `SIN_CUPO` con `detalles.horas` (038b)); j) registra. Los pasos a a e usan los `detalles` de `rechazoAsistenciaSchema` (`alerta`, `alumno`, `claseDeHoy`, `asistenciaDeHoy`, `clases`, sin `recuperables`); los pasos f a i no. No se miran `CLASE_NO_INCLUIDA`, los días y franjas del plan ni el nivel.
// Lecturas estrictas elegidas: (1) cada fila se prueba sola y contra las que van después (la primera gana); (2) «aforo» es el de la clase C de la escena: 20, con 20 matrículas de diciembre que la incluyen; (3) la sesión de una recuperación de cierre (017b) que contiene «ahora» no se prueba aquí: se prueban la normal, la agendada y las cerradas; (4) el rechazo de una fila que no es de a a e no lleva `alerta`.

const CLAVES_DEL_RECHAZO = ['alerta', 'alumno', 'asistenciaDeHoy', 'claseDeHoy', 'clases'];

describe('el orden de validación de la autorización fuera de horario (criterio 4)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    alumno = await crearAlumno020(ctx, esc);
    cookies = en(ctx, esc, AHORA_020);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const intentar = (de: AlumnoDeAsistencia = alumno, claseId = C()) => autorizar(ctx, cookies.secretaria, de, claseId);
  const instantanea = () => instantaneaCompleta(ctx, esc);
  const a = (instante: Date) => en(ctx, esc, instante).secretaria;

  /** Un rechazo de los pasos a a e: el código, la alerta y los `detalles` de `rechazoAsistenciaSchema`, sin escribir. */
  async function esperarRechazo(
    peticion: () => Promise<Awaited<ReturnType<typeof intentar>>>,
    codigo: string,
    alerta: 'ROJA' | 'AMARILLA',
  ) {
    const antes = await instantanea();
    const respuesta = await peticion();
    expect(resumen(respuesta), respuesta.texto.slice(0, 400)).toEqual([409, codigo]);
    const detalles = detallesDe(respuesta);
    expect(Object.keys(detalles).sort(), 'los detalles de rechazoAsistenciaSchema, sin recuperables').toEqual(
      CLAVES_DEL_RECHAZO,
    );
    expect(detalles['alerta']).toBe(alerta);
    expect(await instantanea(), 'un rechazo no escribe ni audita').toBe(antes);
    return respuesta;
  }

  describe('a: el alumno inactivo', () => {
    it('responde 409 ALUMNO_INACTIVO (roja) con los detalles del rechazo y sin escribir', async () => {
      await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });

      const respuesta = await esperarRechazo(() => intentar(), 'ALUMNO_INACTIVO', 'ROJA');

      const detalles = detallesDe(respuesta);
      expect(detalles['alumno']).toMatchObject({ id: alumno.alumnoId });
      expect(Object.keys(detalles['alumno'] as object).sort()).toEqual(['apellidos', 'foto', 'id', 'nivel', 'nombres']);
    });

    it('gana a todas las demás: inactivo y con asistencia hoy, sin clases restantes, con C que ya terminó y llena', async () => {
      await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
      await aLaHoraDeC(alumno);
      await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 12 });
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      await esperarRechazo(() => autorizar(ctx, a(enLima(LUNES_14, '20:30')), alumno, C()), 'ALUMNO_INACTIVO', 'ROJA');
    });
  });

  /** La asistencia del alumno a las 19:05, la misma hora de inicio que C (045a, criterio 18). */
  const aLaHoraDeC = (de: AlumnoDeAsistencia) =>
    sembrarAsistenciaDeHoy(esc, {
      alumnoId: de.alumnoId,
      matriculaId: de.matriculaId,
      claseId: esc.lunes19b.id,
      llegadaEn: enLima(LUNES_14, '19:05'),
    });

  describe('b: hoy ya tiene una asistencia a la misma hora de C (045a)', () => {
    it('una asistencia NORMAL a las 19:00 responde 409 ASISTENCIA_YA_REGISTRADA (amarilla) con asistenciaDeHoy', async () => {
      await aLaHoraDeC(alumno);

      const respuesta = await esperarRechazo(() => intentar(), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');

      const delDia = detallesDe(respuesta)['asistenciaDeHoy'] as Record<string, unknown>;
      expect(Object.keys(delDia).sort()).toEqual(['estadoLlegada', 'horaLlegada', 'metodo']);
      expect(delDia['horaLlegada']).toBe('19:05');
    });

    it('045a: la asistencia NORMAL de su clase de las 18:00 ya no impide autorizarle C, a las 19:00', async () => {
      await sembrarAsistenciaDeHoy(esc, { ...alumno, claseId: alumno.claseId });

      const respuesta = await intentar();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('una asistencia FUERA_HORARIO de hoy en otra clase también cuenta: la segunda autorización responde 409 ASISTENCIA_YA_REGISTRADA', async () => {
      await sembrarAsistenciaDeHoy(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: esc.lunes19b.id,
        tipo: 'FUERA_HORARIO',
        llegadaEn: enLima(LUNES_14, '19:10'),
      });

      await esperarRechazo(() => intentar(alumno, C()), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
    });

    it('una asistencia de ayer no cuenta: se autoriza', async () => {
      await sembrarAsistenciaDeHoy(esc, {
        ...alumno,
        claseId: alumno.claseId,
        fecha: '2026-12-07',
        llegadaEn: enLima('2026-12-07', '18:05'),
      });

      const respuesta = await intentar();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('va antes que c, d, e, f, g, h e i: con asistencia hoy y sin matrícula del día, sin clases restantes, dentro de su sesión, con C que ya terminó, cerrada y llena responde ASISTENCIA_YA_REGISTRADA', async () => {
      const otro = await crearAlumno020(ctx, esc);
      await aLaHoraDeC(otro);
      await cambiarMatricula(A(), otro.matriculaId, { clases_usadas: 12 });
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });
      // Sin clases restantes y con C llena y cerrada.
      await esperarRechazo(() => intentar(otro), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      // Dentro de su sesión (18:30) y con C que no empezó.
      await esperarRechazo(
        () => autorizar(ctx, a(enLima(LUNES_14, '18:30')), otro, C()),
        'ASISTENCIA_YA_REGISTRADA',
        'AMARILLA',
      );
      // Con C que ya terminó.
      await esperarRechazo(
        () => autorizar(ctx, a(enLima(LUNES_14, '20:30')), otro, C()),
        'ASISTENCIA_YA_REGISTRADA',
        'AMARILLA',
      );
      // Sin matrícula del día.
      await cambiarMatricula(A(), otro.matriculaId, { estado: 'FINALIZADA' });
      await esperarRechazo(() => autorizar(ctx, a(AHORA_020), otro, C()), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
    });
  });

  describe('c y d: sin matrícula del día', () => {
    it('c: sin matrícula del día y con un pago de Yape en verificación responde 409 PAGO_EN_VERIFICACION (roja)', async () => {
      await ponerPagoEnVerificacionDeDiciembre(esc, alumno);

      await esperarRechazo(() => intentar(), 'PAGO_EN_VERIFICACION', 'ROJA');
    });

    it('c va antes que e, f, g, h e i: con el pago en verificación, C que ya terminó, cerrada y llena sigue siendo PAGO_EN_VERIFICACION', async () => {
      await ponerPagoEnVerificacionDeDiciembre(esc, alumno);
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      await esperarRechazo(
        () => autorizar(ctx, a(enLima(LUNES_14, '20:30')), alumno, C()),
        'PAGO_EN_VERIFICACION',
        'ROJA',
      );
    });

    it('d: sin matrícula del día (la de diciembre FINALIZADA) y sin pago en verificación responde 409 MENSUALIDAD_NO_VIGENTE (roja)', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });

      await esperarRechazo(() => intentar(), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
    });

    it('d: una matrícula VIGENTE de noviembre no es la matrícula del día', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, {
        anio: 2026,
        mes: 11,
        fecha_inicio: '2026-11-01',
        fecha_fin: '2026-11-30',
      });

      await esperarRechazo(() => intentar(), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
    });

    it('d va antes que f, g, h e i: sin matrícula, con C que ya terminó, cerrada y llena responde MENSUALIDAD_NO_VIGENTE', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      await esperarRechazo(
        () => autorizar(ctx, a(enLima(LUNES_14, '20:30')), alumno, C()),
        'MENSUALIDAD_NO_VIGENTE',
        'ROJA',
      );
    });
  });

  describe('e: sin clases restantes', () => {
    it('con las 12 clases usadas responde 409 SIN_CLASES_RESTANTES (roja)', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 12 });

      await esperarRechazo(() => intentar(), 'SIN_CLASES_RESTANTES', 'ROJA');
    });

    it('con 11 usadas todavía se autoriza (queda una)', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 11 });

      const respuesta = await intentar();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('va antes que f, g, h e i: sin clases, dentro de su sesión, con C cerrada y llena responde SIN_CLASES_RESTANTES', async () => {
      await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 12 });
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      await esperarRechazo(
        () => autorizar(ctx, a(enLima(LUNES_14, '18:30')), alumno, C()),
        'SIN_CLASES_RESTANTES',
        'ROJA',
      );
    });
  });

  describe('f: su propia sesión contiene «ahora»', () => {
    it('a las 18:30, con su clase normal de 18:00 a 19:00 en curso: 409 EN_SU_HORARIO con la sesión y sin los detalles del rechazo', async () => {
      const antes = await instantanea();

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '18:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '18:00', horaFin: '19:00' } });
      expect(await instantanea()).toBe(antes);
    });

    it('en el borde: a las 18:00:00 todavía está en su clase (EN_SU_HORARIO) y a las 19:00:00 ya no (se autoriza en C)', async () => {
      const dentro = await autorizar(ctx, a(enLima(LUNES_14, '18:00')), alumno, C());
      const fuera = await autorizar(ctx, a(enLima(LUNES_14, '19:00')), alumno, C());

      expect(resumen(dentro)).toEqual([409, 'EN_SU_HORARIO']);
      expect(fuera.status, fuera.texto.slice(0, 300)).toBe(201);
    });

    it('va antes que g, h e i: dentro de su sesión, con C que todavía no empieza, cerrada y llena responde EN_SU_HORARIO', async () => {
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '18:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
    });

    it('si la clase de su sesión está cerrada por un cierre, la sesión cuenta igual (cerrada o no): EN_SU_HORARIO', async () => {
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '18:00', horaFin: '19:00' });

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '18:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '18:00', horaFin: '19:00' } });
    });

    it('una recuperación agendada de hoy en otra clase que contiene «ahora» también cuenta: 409 EN_SU_HORARIO con la hora de la agendada', async () => {
      const conAgendada = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      await sembrarAgendada(esc, {
        habilitacionId: conAgendada.h.id,
        alumnoId: conAgendada.alumnoId,
        claseId: esc.lunes19b.id,
        fecha: LUNES_14,
      });

      const respuesta = await autorizar(ctx, cookies.secretaria, conAgendada, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '19:00', horaFin: '20:00' } });
    });

    it('una agendada de hoy cuya hora ya pasó no cuenta como su sesión en curso: se autoriza', async () => {
      const conAgendada = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      await sembrarAgendada(esc, {
        habilitacionId: conAgendada.h.id,
        alumnoId: conAgendada.alumnoId,
        claseId: esc.lunes19b.id,
        fecha: LUNES_14,
      });

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '20:00')), conAgendada, esc.lunes19b.id);

      expect(resumen(respuesta)[1]).not.toBe('EN_SU_HORARIO');
    });
  });

  describe('f: su sesión es una recuperación de cierre (017b)', () => {
    /**
     * El martes 8/12 se cerró de 18:00 a 19:00 la clase de los martes y se la recuperó hoy, lunes 14/12 (la base no admite recuperar en el día de la semana de la clase), en la hora `horaInicio`. El alumno de estas pruebas solo tiene esa clase de los martes: la recuperación es su única sesión de hoy.
     */
    let delMartes: AlumnoDeAsistencia;
    beforeEach(async () => {
      delMartes = await crearAlumno020(ctx, esc, { claseIds: [esc.e.martes.id] });
    });
    const conRecuperacionHoy = async (horaInicio: string, fecha = LUNES_14) => {
      const cierre = await sembrarCierre(esc, { fecha: '2026-12-08', horaInicio: '18:00', horaFin: '19:00' });
      return sembrarRecuperacion(esc, { cierreId: cierre.id, claseId: esc.e.martes.id, fecha, horaInicio });
    };

    it('a las 17:30, con su recuperación de hoy de 17:00 a 18:00 en curso: 409 EN_SU_HORARIO con la hora de la recuperación', async () => {
      await conRecuperacionHoy('17:00');
      const antes = await instantanea();

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '17:30')), delMartes, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '17:00', horaFin: '18:00' } });
      expect(await instantanea()).toBe(antes);
    });

    it('a las 19:30, con su recuperación de hoy de 19:00 a 20:00 (la misma hora de C, pero en su sesión): 409 EN_SU_HORARIO', async () => {
      await conRecuperacionHoy('19:00');

      const respuesta = await autorizar(ctx, cookies.secretaria, delMartes, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
      expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '19:00', horaFin: '20:00' } });
    });

    it('en el borde: a las 19:59 la recuperación de 19:00 a 20:00 todavía es su sesión y a las 20:00:00 ya no (C ya terminó: CLASE_NO_EN_CURSO, no EN_SU_HORARIO)', async () => {
      await conRecuperacionHoy('19:00');

      const dentro = await autorizar(ctx, a(enLima(LUNES_14, '19:59')), delMartes, C());
      const fuera = await autorizar(ctx, a(enLima(LUNES_14, '20:00')), delMartes, C());

      expect(resumen(dentro)).toEqual([409, 'EN_SU_HORARIO']);
      expect(resumen(fuera), fuera.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
    });

    it('va antes que g, h e i: dentro de su recuperación, con C que todavía no empieza, cerrada y llena responde EN_SU_HORARIO', async () => {
      await conRecuperacionHoy('17:00');
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '17:30')), delMartes, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'EN_SU_HORARIO']);
    });

    it('una recuperación de otro día no cuenta: con la del jueves 10/12 a las 19:00 se autoriza en C el 14/12 a las 19:30', async () => {
      await conRecuperacionHoy('19:00', '2026-12-10');

      const respuesta = await autorizar(ctx, cookies.secretaria, delMartes, C());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('la recuperación es solo de quien tenía esa clase: otro alumno sin esa clase se autoriza a las 19:30', async () => {
      await conRecuperacionHoy('19:00');
      const otro = await crearAlumno020(ctx, esc, { claseIds: [esc.e.lunes.id] });

      const respuesta = await autorizar(ctx, cookies.secretaria, otro, C());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });
  });

  describe('g: la clase C no está en curso', () => {
    const motivo = (respuesta: Awaited<ReturnType<typeof intentar>>) => detallesDe(respuesta)['motivo'];

    it('C inactiva: 409 CLASE_NO_EN_CURSO con motivo CLASE_INACTIVA, y solo trae el motivo en detalles', async () => {
      await actualizarFila('propietario', 'clases', A(), C(), { activo: false });

      const respuesta = await intentar();

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(detallesDe(respuesta)).toEqual({ motivo: 'CLASE_INACTIVA' });
    });

    it('C de otro día de la semana (un martes): motivo OTRO_DIA', async () => {
      const respuesta = await intentar(alumno, esc.martes08.id);

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(detallesDe(respuesta)).toEqual({ motivo: 'OTRO_DIA' });
    });

    it('C que todavía no empieza (a las 17:30, antes de la clase de 19:00 y de la propia de 18:00): motivo NO_EMPIEZA', async () => {
      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '17:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(motivo(respuesta)).toBe('NO_EMPIEZA');
    });

    it('C que ya terminó (a las 20:30): motivo YA_TERMINO', async () => {
      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '20:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(motivo(respuesta)).toBe('YA_TERMINO');
    });

    it('el orden de los motivos: inactiva antes que otro día, otro día antes que no empieza o ya terminó', async () => {
      // Inactiva y de otro día: CLASE_INACTIVA.
      await actualizarFila('propietario', 'clases', A(), esc.martes08.id, { activo: false });
      const inactivaYMartes = await intentar(alumno, esc.martes08.id);
      await actualizarFila('propietario', 'clases', A(), esc.martes08.id, { activo: true });
      // De otro día y que ya terminó hoy (08:00 a 09:00 del martes, a las 19:30 del lunes): OTRO_DIA, no YA_TERMINO ni NO_EMPIEZA.
      const martesTarde = await intentar(alumno, esc.martes08.id);
      const martesTemprano = await autorizar(ctx, a(enLima(LUNES_14, '07:00')), alumno, esc.martes08.id);

      expect(motivo(inactivaYMartes)).toBe('CLASE_INACTIVA');
      expect(motivo(martesTarde)).toBe('OTRO_DIA');
      expect(motivo(martesTemprano)).toBe('OTRO_DIA');
    });

    it('va antes que h e i: C que ya terminó, cerrada y llena responde CLASE_NO_EN_CURSO', async () => {
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await autorizar(ctx, a(enLima(LUNES_14, '20:30')), alumno, C());

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_NO_EN_CURSO']);
      expect(motivo(respuesta)).toBe('YA_TERMINO');
    });
  });

  describe('h: la ocurrencia de C hoy está cerrada', () => {
    it('con un cierre de 19:00 a 20:00 de hoy: 409 HORARIO_CERRADO con el cierre en detalles', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await intentar();

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
      const detalles = detallesDe(respuesta);
      expect(Object.keys(detalles)).toEqual(['cierre']);
      expect(detalles['cierre']).toMatchObject({ id: cierre.id, fecha: LUNES_14, todoElDia: false });
    });

    it('un cierre de todo el día también cierra C', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_14, todoElDia: true });

      const respuesta = await intentar();

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(respuesta)['cierre']).toMatchObject({ id: cierre.id, todoElDia: true });
    });

    it('un cierre de otra franja, de otro día, de otra academia o anulado no cierra C: se autoriza', async () => {
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '18:00', horaFin: '19:00' });
      await sembrarCierre(esc, { fecha: '2026-12-21', horaInicio: '19:00', horaFin: '20:00' });
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00', estado: 'ANULADO' });

      const respuesta = await intentar();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('va antes que i: C cerrada y llena responde HORARIO_CERRADO', async () => {
      await ocuparClase(esc, C(), 20);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await intentar();

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
    });
  });

  describe('i: no hay cupo', () => {
    it('con la clase llena (20 de 20): 409 SIN_CUPO con detalles.horas de C y sin los detalles del rechazo', async () => {
      await ocuparClase(esc, C(), 20);
      const antes = await instantanea();

      const respuesta = await intentar();

      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)).toEqual({ horas: horarioDeClases([C()]) });
      expect(await instantanea()).toBe(antes);
    });

    it('con un lugar libre (19 de 20): pasa a j y se registra', async () => {
      await ocuparClase(esc, C(), 19);

      const respuesta = await intentar();

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });
  });

  describe('lo que no se mira (DT-14 de 009, DR-5 y criterio 19)', () => {
    it('una C que no está entre las clases de su matrícula, que no es de los días ni de las franjas de su plan y es de otro nivel se autoriza igual', async () => {
      const intermedio = await crearAlumno020(ctx, esc, { nivel: 'AVANZADO' });

      const respuesta = await autorizar(ctx, cookies.secretaria, intermedio, esc.lunes19Intermedio.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(codigoDe(respuesta)).toBeUndefined();
    });
  });
});
