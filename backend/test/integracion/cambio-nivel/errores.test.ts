// spec: 029-ajustes-pruebas (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarMatricula, desactivarClase, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  cambiarNivelConHorario,
  delBasico,
  delIntermedio,
  type EscenarioDeNivel,
  inexistente,
  instantaneaDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { nivelDelAlumno } from '../../utilidades/escenario-evaluaciones';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import {
  clasesDeLaMatricula,
  clasesSinCupo,
  crearAlumnoDeHorario,
  ordenados,
  resumen,
} from '../../utilidades/escenario-horario';
import { INSTANTES, NOVIEMBRE } from '../../utilidades/escenario-renovacion';
import { llenarClase, type RespuestaApi, sembrarSolicitud, sinUuid } from '../../utilidades/inscripciones';

// Criterio 2.4 (crítico, D-23, Ley 29733): un `{id}` que no es UUID, inexistente, de otra academia o de un `CLIENTE`: 404 `NO_ENCONTRADO` con el mismo cuerpo → alumno `INACTIVO`: 409 `ALUMNO_INACTIVO` → `alumnos.nivel` distinto de `nivelActual`: 409 `NIVEL_DESACTUALIZADO` → con `horario`: un `matriculaId` que no es una matrícula modificable de ESTE alumno (de otro alumno, de otra academia, inexistente o no modificable): 409
// `MATRICULA_NO_MODIFICABLE`, el mismo cuerpo en todos los casos → plan que no aplica a `nivel`: 409 `PLAN_NO_APLICA_AL_NIVEL` → clases que no cumplen el criterio 4 de 010 con el plan de hoy y el nivel NUEVO (o de otra academia): 409 `SELECCION_NO_VALIDA` (errores uniformes) → sin cupo: 409 `SIN_CUPO` con `detalles.claseIds`. Cualquier rechazo deja todo como estaba, sin auditoría. `?academiaId=` y las cabeceras `X-Academia-Id` o `X-Alumno-Id` no
// cambian nada; con la sesión de A, un alumno, una matrícula o una clase de B nunca se leen ni se escriben.
// Lecturas estrictas elegidas: (1) «matrícula modificable» es la del criterio 35 de 010: de M o de M+1, `VIGENTE` o en verificación; una `FINALIZADA`, una `CANCELADA`, una de otro mes y una reserva de 24 horas no lo son; (2) el orden se prueba con pares de fallas: la primera de la lista gana a la siguiente; (3) sin `horario`, el plan de las matrículas no se mira (no hay `PLAN_NO_APLICA_AL_NIVEL` ni `SELECCION_NO_VALIDA`);
// (4) «el mismo cuerpo» se compara con los UUID reemplazados (`sinUuid`); (5) «una clase de otra academia» responde lo mismo que clases que no existen en ninguna academia.

const AFORO = 20;

describe('aislamiento y orden de errores del cambio de nivel directo (criterio 2.4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    cookies = en(ctx, esc, INSTANTES.jueves26);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const sinCambios = async (antes: string) => {
    expect(await instantaneaDeNivel(esc), 'un rechazo no escribe').toBe(antes);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL), 'un rechazo no audita').toEqual([]);
    expect(await leerAuditoriaDeAcademia(B(), ACCION_NIVEL), 'un rechazo no audita').toEqual([]);
  };

  describe('el alumno que no existe para esta academia: 404 NO_ENCONTRADO, el mismo cuerpo, sin escribir ni auditar', () => {
    it('un id que no es UUID, uno inexistente, el de un alumno de B y el de un CLIENTE responden lo mismo', async () => {
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const cliente = await sembrarSolicitud(A(), {
        planId: esc.e.plan.id,
        claseIds: delBasico(esc),
        ahora: INSTANTES.jueves26,
      });
      const antes = await instantaneaDeNivel(esc);

      const respuestas = [
        await cambiarNivel(ctx, cookies.secretaria, 'no-es-un-uuid'),
        await cambiarNivel(ctx, cookies.secretaria, inexistente()),
        await cambiarNivel(ctx, cookies.secretaria, deB.alumnoId),
        await cambiarNivel(ctx, cookies.secretaria, cliente.alumnoId),
      ];

      for (const respuesta of respuestas) expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      const cuerpos = new Set(respuestas.map((respuesta) => sinUuid(respuesta.texto)));
      expect(cuerpos.size, 'los cuatro cuerpos son idénticos').toBe(1);
      await sinCambios(antes);
    });

    it('el 404 gana a un nivelActual equivocado y a un horario que no vale', async () => {
      const cliente = await sembrarSolicitud(A(), {
        planId: esc.e.plan.id,
        claseIds: delBasico(esc),
        ahora: INSTANTES.jueves26,
      });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        cliente.alumnoId,
        cliente.matriculaId,
        [esc.e.lunes17.id],
        { nivelActual: 'AVANZADO' },
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      await sinCambios(antes);
    });

    it('con la sesión de A, el alumno de B (con el mismo DNI) es un 404 y B no cambia; el de A se cambia (200)', async () => {
      const DNI = '45612378';
      const deA = await crearAlumnoDeHorario(ctx, esc, { dni: DNI });
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B', dni: DNI });
      const antesDeB = await instantaneaDeLaAcademia(B());

      const deLaOtra = await cambiarNivel(ctx, cookies.secretaria, deB.alumnoId);
      const propia = await cambiarNivel(ctx, cookies.secretaria, deA.alumnoId);

      expect(resumen(deLaOtra), deLaOtra.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(propia.status, propia.texto).toBe(200);
      expect(await nivelDelAlumno(B(), deB.alumnoId)).toBe('BASICO');
      expect(await instantaneaDeLaAcademia(B()), 'B no cambia (ni alumnos, ni matrículas, ni caja, ni auditoría)').toBe(
        antesDeB,
      );
    });

    it('con la sesión de B, el alumno de A también es un 404 y el de B se cambia con sus datos (200); A no cambia', async () => {
      const deA = await crearAlumnoDeHorario(ctx, esc);
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const antesDeA = await instantaneaDeLaAcademia(A());

      const deLaOtra = await cambiarNivel(ctx, cookies.secretariaB, deA.alumnoId);
      const propia = await cambiarNivel(ctx, cookies.secretariaB, deB.alumnoId);

      expect(resumen(deLaOtra), deLaOtra.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(propia.status, propia.texto).toBe(200);
      expect(await nivelDelAlumno(A(), deA.alumnoId)).toBe('BASICO');
      expect(await nivelDelAlumno(B(), deB.alumnoId)).toBe('INTERMEDIO');
      expect(await instantaneaDeLaAcademia(A()), 'A no cambia').toBe(antesDeA);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(B(), ACCION_NIVEL)).toHaveLength(1);
    });

    it('?academiaId= y las cabeceras X-Academia-Id o X-Alumno-Id no cambian nada: con los de B no abren el alumno de B y con los de B no estorban al alumno propio', async () => {
      const deA = await crearAlumnoDeHorario(ctx, esc);
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const cuerpo = { nivelActual: 'BASICO', nivel: 'INTERMEDIO', motivo: 'Cambio pedido por recepción' };
      const cabecerasDeB = { 'x-academia-id': B(), 'x-alumno-id': deB.alumnoId };
      const antesDeB = await instantaneaDeLaAcademia(B());

      const deLaOtraPorConsulta = await ctx.http.post(
        `/api/alumnos/${deB.alumnoId}/cambio-de-nivel?academiaId=${B()}`,
        cuerpo,
        { cookie: cookies.secretaria },
      );
      const deLaOtraPorCabecera = await ctx.http.post(`/api/alumnos/${deB.alumnoId}/cambio-de-nivel`, cuerpo, {
        cookie: cookies.secretaria,
        headers: cabecerasDeB,
      });
      const propiaConLoDeB = await ctx.http.post(
        `/api/alumnos/${deA.alumnoId}/cambio-de-nivel?academiaId=${B()}&alumnoId=${deB.alumnoId}`,
        cuerpo,
        { cookie: cookies.secretaria, headers: cabecerasDeB },
      );

      expect(resumen(deLaOtraPorConsulta), deLaOtraPorConsulta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(deLaOtraPorCabecera), deLaOtraPorCabecera.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(propiaConLoDeB.status, propiaConLoDeB.texto).toBe(200);
      expect(await nivelDelAlumno(A(), deA.alumnoId)).toBe('INTERMEDIO');
      expect(await nivelDelAlumno(B(), deB.alumnoId)).toBe('BASICO');
      expect(await instantaneaDeLaAcademia(B()), 'B no cambia').toBe(antesDeB);
    });
  });

  describe('el estado del alumno y el nivel que vio quien cambia', () => {
    it('un alumno INACTIVO responde 409 ALUMNO_INACTIVO, también con un nivelActual equivocado y con un horario que no vale, sin escribir', async () => {
      const inactivo = await crearAlumnoDeHorario(ctx, esc, { estadoDelAlumno: 'INACTIVO' });
      const antes = await instantaneaDeNivel(esc);

      const respuestas = [
        await cambiarNivel(ctx, cookies.secretaria, inactivo.alumnoId),
        await cambiarNivel(ctx, cookies.secretaria, inactivo.alumnoId, { nivelActual: 'AVANZADO' }),
        await cambiarNivelConHorario(ctx, cookies.secretaria, inactivo.alumnoId, inexistente(), [inexistente()], {
          nivelActual: 'AVANZADO',
        }),
      ];

      for (const respuesta of respuestas) expect(resumen(respuesta), respuesta.texto).toEqual([409, 'ALUMNO_INACTIVO']);
      await sinCambios(antes);
    });

    it('un nivelActual distinto del nivel del alumno responde 409 NIVEL_DESACTUALIZADO, también con una matrícula que no es modificable, sin escribir', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const sinHorario = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, {
        nivelActual: 'AVANZADO',
        nivel: 'INTERMEDIO',
      });
      const conHorarioMalo = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        inexistente(),
        delIntermedio(esc),
        { nivelActual: 'AVANZADO' },
      );

      expect(resumen(sinHorario), sinHorario.texto).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      expect(resumen(conHorarioMalo), conHorarioMalo.texto).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      await sinCambios(antes);
    });

    it('un nivelActual que no es el de la base responde 409 NIVEL_DESACTUALIZADO aunque el nivel nuevo sea el que el alumno ya tiene (lo decide el nivelActual enviado)', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, {
        nivelActual: 'INTERMEDIO',
        nivel: 'BASICO',
      });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      await sinCambios(antes);
    });
  });

  describe('la matrícula del horario: MATRICULA_NO_MODIFICABLE, el mismo cuerpo en todos los casos', () => {
    it('una matrícula FINALIZADA, una CANCELADA, una de octubre, una reserva de 24 horas, la de otro alumno, la de B y una inexistente responden lo mismo', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const finalizada = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), finalizada.matriculaId, { estado: 'FINALIZADA' });
      const cancelada = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), cancelada.matriculaId, { estado: 'CANCELADA' });
      const deOctubre = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), deOctubre.matriculaId, {
        anio: 2026,
        mes: 10,
        fecha_inicio: '2026-10-01',
        fecha_fin: '2026-10-31',
        estado: 'FINALIZADA',
      });
      const reserva = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), reserva.matriculaId, {
        estado: 'RESERVADA',
        reserva_vence_en: new Date(INSTANTES.jueves26.getTime() + 3 * 60 * 60 * 1000),
      });
      const deOtro = await crearAlumnoDeHorario(ctx, esc);
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const antes = await instantaneaDeNivel(esc);

      const ajenas = [
        finalizada.matriculaId,
        cancelada.matriculaId,
        deOctubre.matriculaId,
        reserva.matriculaId,
        deOtro.matriculaId,
        deB.matriculaId,
        inexistente(),
      ];
      const respuestas: RespuestaApi[] = [];
      for (const matriculaId of ajenas) {
        respuestas.push(
          await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, matriculaId, delIntermedio(esc)),
        );
      }

      for (const respuesta of respuestas) {
        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MATRICULA_NO_MODIFICABLE']);
      }
      expect(new Set(respuestas.map((respuesta) => sinUuid(respuesta.texto))).size, 'el mismo cuerpo en todos').toBe(1);
      await sinCambios(antes);
    });

    it('la matrícula modificable de otro alumno no se cambia con el id de este: ni el nivel de uno ni las clases del otro cambian', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const deOtro = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        deOtro.matriculaId,
        delIntermedio(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MATRICULA_NO_MODIFICABLE']);
      expect(await clasesDeLaMatricula(A(), deOtro.matriculaId)).toEqual(ordenados(delBasico(esc)));
      await sinCambios(antes);
    });

    it('la matrícula modificable de B con las clases de A tampoco: 409 MATRICULA_NO_MODIFICABLE y B no cambia', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const antesDeB = await instantaneaDeLaAcademia(B());

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        deB.matriculaId,
        delIntermedio(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MATRICULA_NO_MODIFICABLE']);
      expect(await instantaneaDeLaAcademia(B())).toBe(antesDeB);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
    });

    it('la matrícula que no se puede cambiar gana al plan que no aplica al nivel nuevo', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });
      const finalizada = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });
      await cambiarMatricula(A(), finalizada.matriculaId, { estado: 'FINALIZADA' });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, finalizada.matriculaId, [
        esc.e.intermedioLunes.id,
      ]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MATRICULA_NO_MODIFICABLE']);
      await sinCambios(antes);
    });
  });

  describe('el plan que no aplica al nivel nuevo: PLAN_NO_APLICA_AL_NIVEL', () => {
    it('con un plan solo para BASICO, el horario de INTERMEDIO responde 409 PLAN_NO_APLICA_AL_NIVEL sin escribir; el nivel y las clases quedan como estaban', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        esc.e.intermedioLunes.id,
      ]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'PLAN_NO_APLICA_AL_NIVEL']);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual([esc.e.lunes.id]);
      await sinCambios(antes);
    });

    it('el plan que no aplica gana a unas clases que no valen (clases inexistentes) y al cupo', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });
      await llenarClase(A(), esc.e.intermedioLunes.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const sinCupo = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        esc.e.intermedioLunes.id,
      ]);
      const inexistentes = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        inexistente(),
      ]);

      expect(resumen(sinCupo), sinCupo.texto).toEqual([409, 'PLAN_NO_APLICA_AL_NIVEL']);
      expect(resumen(inexistentes), inexistentes.texto).toEqual([409, 'PLAN_NO_APLICA_AL_NIVEL']);
      await sinCambios(antes);
    });

    it('sin horario el plan no se mira: el mismo alumno cambia de nivel (200) y sus clases siguen siendo las del plan solo BASICO', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual([esc.e.lunes.id]);
    });
  });

  describe('las clases que no valen con el plan de hoy y el nivel nuevo: SELECCION_NO_VALIDA', () => {
    it('clases del nivel que se deja (BASICO) cuando el alumno pasa a INTERMEDIO', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delBasico(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
      await sinCambios(antes);
    });

    it.each([
      ['menos clases de las que pide el plan', () => [esc.e.intermedioLunes.id, esc.interMiercoles.id]],
      ['dos clases del mismo día', () => [esc.e.intermedioLunes.id, esc.interLunes17.id, esc.interMiercoles.id]],
      [
        'una clase de un día que el plan no permite',
        () => [esc.interSabado17.id, esc.interMiercoles.id, esc.interViernes.id],
      ],
      ['una mezcla de niveles', () => [esc.e.intermedioLunes.id, esc.interMiercoles.id, esc.e.viernes.id]],
      ['clases que no existen en ninguna academia', () => [inexistente(), inexistente(), inexistente()]],
    ] as const)('%s', async (_nombre, clases) => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        clases(),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      await sinCambios(antes);
    });

    it('una clase desactivada no vale', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await desactivarClase(A(), esc.interViernes.id);
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      await sinCambios(antes);
    });

    it.each([
      ['las tres clases de B', () => [esc.interLunesB.id, esc.e.miercolesB.id, esc.e.viernesB.id]],
      [
        'una sola clase INTERMEDIO de B entre las de A',
        () => [esc.interLunesB.id, esc.interMiercoles.id, esc.interViernes.id],
      ],
    ] as const)(
      'con %s en la petición de A responde 409 SELECCION_NO_VALIDA, igual que clases que no existen en ninguna academia',
      async (_nombre, clases) => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const antes = await instantaneaDeNivel(esc);

        const deOtraAcademia = await cambiarNivelConHorario(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          alumno.matriculaId,
          clases(),
        );
        const inexistentes = await cambiarNivelConHorario(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          alumno.matriculaId,
          [inexistente(), inexistente(), inexistente()],
        );

        expect(resumen(deOtraAcademia), deOtraAcademia.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
        expect(sinUuid(deOtraAcademia.texto)).toBe(sinUuid(inexistentes.texto));
        await sinCambios(antes);
      },
    );

    it('las clases que no valen ganan al cupo: con una clase llena y otra inválida responde SELECCION_NO_VALIDA', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await llenarClase(A(), esc.interMiercoles.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        esc.e.intermedioLunes.id,
        esc.interMiercoles.id,
      ]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      await sinCambios(antes);
    });
  });

  describe('el cupo: SIN_CUPO con detalles.claseIds, sin cambiar el nivel ni las clases', () => {
    it('con una clase INTERMEDIO llena (20 de 20) responde 409 SIN_CUPO con la clase en detalles.claseIds; el nivel y las clases quedan como estaban', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await llenarClase(A(), esc.interMiercoles.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(clasesSinCupo(respuesta)).toEqual([esc.interMiercoles.id]);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delBasico(esc)));
      await sinCambios(antes);
    });

    it('con dos clases llenas, detalles.claseIds trae las dos y no se escribe ninguna', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await llenarClase(A(), esc.e.intermedioLunes.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      await llenarClase(A(), esc.interViernes.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(
        ctx,
        cookies.secretaria,
        alumno.alumnoId,
        alumno.matriculaId,
        delIntermedio(esc),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(clasesSinCupo(respuesta)).toEqual([esc.e.intermedioLunes.id, esc.interViernes.id].sort());
      await sinCambios(antes);
    });

    it('sin horario no se mira el cupo: el cambio de nivel pasa (200) aunque todas las clases INTERMEDIO estén llenas', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      for (const clase of [esc.e.intermedioLunes, esc.interMiercoles, esc.interViernes]) {
        await llenarClase(A(), clase.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      }

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });
});
