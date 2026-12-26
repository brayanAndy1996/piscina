// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 19, 29 y 38; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas`, la grilla da `clases` y `horas`, y bajar el aforo pasa a ser bajar el cupo.
// Actualizada por la 039c (spec 039-cobro, criterio 30; D-43 punto 7, aprobada por Bryan el 23/12/2026): el envío de diciembre del 15/12 va con la sesión de recepción. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diaYHoraDeClase, horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  agendadaDe,
  clasesDeLaOferta,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  agendarApi,
  ocupacionDelDia,
  ofertaApi,
  sembrarAgendada,
  LUNES_21_DIC,
  LUNES_7_DIC,
} from '../../utilidades/escenario-agenda';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { detallesDe, instantaneaCompleta, resumen } from '../../utilidades/escenario-clases-particulares';
import { filaInasistenciaValida, insertarInasistencia } from '../../utilidades/escenario-faltas';
import { cuposDe, enviarPublico, pedirFormulario } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoInscripcion } from '../../utilidades/inscripciones';
import {
  AHORA_020,
  autorizar,
  crearAlumno020,
  type Escenario020,
  LUNES_14,
  ocupacionDe020,
  ocuparClase,
  operacionesDeCupo,
  prepararEscenarioDe020,
  sembrarAutorizada,
} from './ayudantes';

// Criterio 6 (crítico, HU-38, RN-11, RN-30): se autoriza solo si `aforo de C − ocupación de C hoy >= 1`, con la ocupación = matrículas que ocupan cupo en el mes (`VIGENTE`, o `RESERVADA` sin vencer con «ahora») + agendadas `AGENDADA` de C hoy + autorizadas de C hoy; contada después de `bloquearClasesParaCupo([C])`. Casos de la spec:
// 2 matrículas y 1 agendada: `SIN_CUPO`; con la agendada cancelada: se autoriza; 2 matrículas y 1 autorizada hoy: `SIN_CUPO` para otro; una autorizada ayer: se autoriza; una `RESERVADA` vencida: se autoriza; una `RESERVADA` sin vencer: `SIN_CUPO`; un inscrito ausente no libera su lugar (DR-1).
// Criterio 22 (crítico, RN-11, regla de 018 «Ocupación de una clase»): `contarOcupacion` y `contarInscritos` suman, en el «día con más» de cada mes desde hoy, las agendadas y las autorizadas de ese día, para la oferta y el envío de la inscripción pública, el cobro tras un rechazo, la oferta y el registro de la renovación, la lectura y el cambio de horario, la grilla de ocupación, el aforo
// menor que los inscritos y la desactivación con inscritos; las autorizadas de días pasados no cuentan. Criterio 23 (crítico, DT-6): la agenda no cambia: con C llena hoy por una autorizada, la oferta de recuperación de C para un día siguiente no cambia.
// Criterio 18: el cupo del criterio 6 da lo mismo con el proceso en `TZ=Asia/Tokyo`, `UTC` y `America/Lima`.
// Lecturas estrictas elegidas: (1) los «aforo 3» de la spec no se pueden armar (la base exige aforo de 20 a 50): se usa el aforo 20 con 19 matrículas (queda un lugar) y 18 o 17 en los casos con dos; (2) la autorizada de otro alumno se siembra como dueño con `tipo = 'FUERA_HORARIO'`: la base no pide más que `asistencias_un_dia_key`; (3) «mañana» es el martes 15/12 a las 10:00 de Lima, con la autorizada del 14/12
// que ya es «de ayer»; para que C (lunes) cuente en un lunes, la prueba de «de ayer» se hace el lunes 21/12 con la autorizada del 14/12; (4) la oferta de la inscripción pública es `GET /api/publico/{academia}/inscripcion/formulario`: el formulario no lista una clase llena (sus cupos son 0 o la clase no aparece); (5) la grilla es `GET /api/clases/ocupacion` y el aforo menor y la desactivación,
// `PATCH /api/clases/{id}` (`AFORO_MENOR_QUE_INSCRITOS` con `detalles.inscritos`, `CLASE_CON_INSCRITOS`), como en la 018; (6) la autorizada se cuenta en «el día con más»: 19 matrículas de diciembre y una autorizada hoy dan 20 el 14/12 y 19 los demás lunes.

const ZONAS = ['UTC', 'Asia/Tokyo', 'America/Lima'] as const;
const ZONA_ORIGINAL = process.env['TZ'];

describe.each(ZONAS)(
  'el cupo del día de la autorización y de los demás flujos (criterios 6, 22 y 23) con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario020;
    let cookies: ReturnType<typeof en>;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe020(ctx);
      cookies = en(ctx, esc, AHORA_020);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const C = () => esc.lunes19.id;
    const intentar = async () => autorizar(ctx, cookies.secretaria, await crearAlumno020(ctx, esc), C());
    /** Una agendada de C hoy de un alumno con habilitación (el origen y la habilitación de la 018). */
    async function agendadaDeHoy(estado: 'AGENDADA' | 'CANCELADA' = 'AGENDADA', fecha = LUNES_14) {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      return sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: C(),
        fecha,
        estado,
      });
    }
    /** Una autorizada de otro alumno en C (sembrada) en `fecha`. */
    async function autorizadaAjena(fecha = LUNES_14) {
      const otro = await crearAlumno020(ctx, esc);
      return sembrarAutorizada(esc, {
        alumnoId: otro.alumnoId,
        matriculaId: otro.matriculaId,
        claseId: C(),
        fecha,
        llegadaEn: fecha === LUNES_14 ? AHORA_020 : enLima(fecha, '19:30'),
      });
    }

    describe('el cupo del día (criterio 6)', () => {
      it('con 19 matrículas de diciembre en C queda un lugar: se autoriza, y la ocupación del día es 20', async () => {
        await ocuparClase(esc, C(), 19);

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        expect(await ocupacionDe020(A(), C(), LUNES_14, AHORA_020)).toBe(20);
      });

      it('con 19 matrículas y 1 agendada AGENDADA de C hoy: 409 SIN_CUPO con detalles.horas [C]', async () => {
        await ocuparClase(esc, C(), 19);
        await agendadaDeHoy();

        const respuesta = await intentar();

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(respuesta)).toEqual({ horas: horarioDeClases([C()]) });
      });

      it('con la agendada cancelada: se autoriza', async () => {
        await ocuparClase(esc, C(), 19);
        await agendadaDeHoy('CANCELADA');

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('una agendada de otro día (el lunes 21/12) no ocupa hoy: se autoriza', async () => {
        await ocuparClase(esc, C(), 19);
        await agendadaDeHoy('AGENDADA', LUNES_21_DIC);

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('con 19 matrículas y 1 autorizada de otro alumno en C hoy: 409 SIN_CUPO para otro alumno', async () => {
        await ocuparClase(esc, C(), 19);
        await autorizadaAjena();

        const respuesta = await intentar();

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(respuesta)).toEqual({ horas: horarioDeClases([C()]) });
      });

      it('con 19 matrículas y 1 autorizada en C el lunes pasado (7/12): se autoriza', async () => {
        await ocuparClase(esc, C(), 19);
        await autorizadaAjena(LUNES_7_DIC);

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('con 19 matrículas y 1 RESERVADA vencida (venció a las 10:00 de hoy): se autoriza', async () => {
        await ocuparClase(esc, C(), 19);
        await ocuparClase(esc, C(), 1, { estado: 'RESERVADA', reservaVenceEn: enLima(LUNES_14, '10:00') });

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('con 19 matrículas y 1 RESERVADA sin vencer (vence mañana): 409 SIN_CUPO', async () => {
        await ocuparClase(esc, C(), 19);
        await ocuparClase(esc, C(), 1, { estado: 'RESERVADA', reservaVenceEn: enLima('2026-12-15', '10:00') });

        const respuesta = await intentar();

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
      });

      it('las matrículas de otro mes no ocupan hoy: 20 matrículas de noviembre en C no impiden autorizar', async () => {
        await ocuparClase(esc, C(), 20, { ahora: enLima('2026-11-20', '10:00') });

        const respuesta = await intentar();

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('un inscrito ausente no libera su lugar: con 19 matrículas y un inscrito en C con la falta de hoy, responde 409 SIN_CUPO', async () => {
        await ocuparClase(esc, C(), 19);
        const inscrito = await crearAlumno020(ctx, esc, { claseIds: [C()] });
        await insertarInasistencia(
          'propietario',
          A(),
          filaInasistenciaValida(
            { alumnoId: inscrito.alumnoId, matriculaId: inscrito.matriculaId, claseId: C() },
            { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
          ),
        );

        const respuesta = await intentar();

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
      });

      it('un inscrito en C autorizado hoy en otra clase no libera su lugar en C (y ocupa uno en la otra): 409 SIN_CUPO', async () => {
        await ocuparClase(esc, C(), 19);
        const inscrito = await crearAlumno020(ctx, esc, { claseIds: [C()] });
        await sembrarAutorizada(esc, {
          alumnoId: inscrito.alumnoId,
          matriculaId: inscrito.matriculaId,
          claseId: esc.lunes19b.id,
        });

        const respuesta = await intentar();

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacionDe020(A(), esc.lunes19b.id, LUNES_14, AHORA_020)).toBe(1);
      });

      it('038b, criterio 29: el cupo es de la hora: una autorizada en otra clase D de la misma hora también quita el lugar en C', async () => {
        const hora = diaYHoraDeClase(C()).horaInicio;
        await ocuparClase(esc, esc.lunes19b.id, 19);
        await ocuparClase(esc, C(), 19);
        await ponerCupo(A(), hora, 39);
        const alumno = await crearAlumno020(ctx, esc);

        const enD = await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19b.id);
        const otro = await crearAlumno020(ctx, esc);
        const enC = await autorizar(ctx, cookies.secretaria, otro, C());

        expect(enD.status, enD.texto.slice(0, 300)).toBe(201);
        expect(resumen(enC), enC.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        await ponerCupo(A(), hora, 40);
        const conLugar = await autorizar(ctx, cookies.secretaria, otro, C());
        expect(conLugar.status, conLugar.texto.slice(0, 300)).toBe(201);
        expect(await ocupacionDe020(A(), C(), LUNES_14, AHORA_020)).toBe(20);
        expect(await ocupacionDe020(A(), esc.lunes19b.id, LUNES_14, AHORA_020)).toBe(20);
      });
    });

    describe('la autorizada ocupa un lugar en los demás flujos (criterio 22)', () => {
      /** C con 19 matrículas de diciembre y una autorizada hoy: 20 de 20 el 14/12. */
      async function claseLlenaPorUnaAutorizada() {
        await ocuparClase(esc, C(), 19);
        await autorizadaAjena();
      }
      const cuposDelFormulario = async (): Promise<number> => cuposDe(await pedirFormulario(ctx), C()) ?? 0;
      const inscribir = async () =>
        enviarPublico(
          ctx,
          await cuerpoInscripcion(esc.e, { plan: esc.planUnDia, clases: [esc.lunes19], ahora: AHORA_020 }),
        );

      it('la oferta y el envío de la inscripción pública: con 19 matrículas y una autorizada hoy, 0 cupos y el envío responde 409 SIN_CUPO con la clase en detalles.horas; sin la autorizada, 1 cupo y el envío entra', async () => {
        await ocuparClase(esc, C(), 19);
        expect(await cuposDelFormulario(), 'sin la autorizada queda 1 lugar').toBe(1);
        await autorizadaAjena();

        const cupos = await cuposDelFormulario();
        const respuesta = await inscribir();

        expect(cupos, 'la oferta resta la autorizada de hoy').toBe(0);
        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(respuesta)['horas']).toEqual(horarioDeClases([C()]));
      });

      it('con la autorizada de ayer (el lunes 7/12) no cuenta: la oferta tiene 1 cupo y el envío entra', async () => {
        await ocuparClase(esc, C(), 19);
        await autorizadaAjena(LUNES_7_DIC);

        const cupos = await cuposDelFormulario();
        const respuesta = await inscribir();

        expect(cupos).toBe(1);
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      it('mañana (el martes 15/12 a las 10:00), con la autorizada de ayer, la inscripción de diciembre en C entra', async () => {
        await claseLlenaPorUnaAutorizada();
        // Desde el día 15, diciembre solo se inscribe en recepción (039, criterio 30).
        const delQuince = en(ctx, esc, enLima('2026-12-15', '10:00'));

        const cupos = await cuposDelFormulario();
        const respuesta = await enviarPublico(
          ctx,
          await cuerpoInscripcion(esc.e, {
            plan: esc.planUnDia,
            clases: [esc.lunes19],
            ahora: enLima('2026-12-15', '10:00'),
          }),
          { cookie: delQuince.secretaria },
        );

        expect(cupos, 'la autorizada de ayer ya no cuenta').toBe(1);
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      });

      describe.each([
        ['la inscripción pública', 0],
        ['la renovación en efectivo de diciembre', 1],
        ['el cambio de horario que agrega C', 2],
        ['el cobro tras un rechazo', 3],
      ] as const)('%s', (_nombre, indice) => {
        it('con C llena por una autorizada de hoy responde 409 SIN_CUPO, sin escribir, y la ocupación del día sigue en 20', async () => {
          await claseLlenaPorUnaAutorizada();
          const operacion = operacionesDeCupo(ctx, esc, cookies)[indice];
          const enviar = await operacion!.preparar();
          const antes = await instantaneaCompleta(ctx, esc);

          const respuesta = await enviar();

          expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
          expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
          expect(await ocupacionDe020(A(), C(), LUNES_14, AHORA_020)).toBe(20);
        });

        it('con la autorizada de un día pasado (7/12) no cuenta: entra', async () => {
          await ocuparClase(esc, C(), 19);
          await autorizadaAjena(LUNES_7_DIC);
          const operacion = operacionesDeCupo(ctx, esc, cookies)[indice];
          const enviar = await operacion!.preparar();

          const respuesta = await enviar();

          expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(operacion!.estadoSiGana);
        });
      });

      describe('la grilla, el cupo menor que los inscritos y la desactivación', () => {
        const grilla = async (): Promise<{ inscritos: number; cuposRestantes: number }> => {
          const respuesta = await ctx.http.get('/api/clases/ocupacion', { cookie: cookies.admin });
          expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
          // 038b (criterio 38): `inscritos` es de la clase; los lugares que quedan son los de su hora ese día.
          const fila = (respuesta.body?.['clases'] as { claseId: string; inscritos: number }[]).find(
            (x) => x.claseId === C(),
          );
          expect(fila, 'la clase está en la grilla').toBeDefined();
          const { diaSemana, horaInicio } = diaYHoraDeClase(C());
          const hora = (respuesta.body?.['horas'] as { diaSemana: number; horaInicio: string; libres: number }[]).find(
            (h) => h.diaSemana === diaSemana && h.horaInicio === horaInicio,
          );
          return { inscritos: fila?.inscritos ?? -1, cuposRestantes: hora?.libres ?? -1 };
        };
        const cambiarClase = (cuerpo: Record<string, unknown>) =>
          ctx.http.enviar('PATCH', `/api/clases/${C()}`, { cookie: cookies.admin, cuerpo });

        it('la grilla suma la autorizada de hoy: con 19 matrículas y una autorizada, inscritos 20 y 0 cupos restantes; la de ayer no suma', async () => {
          await ocuparClase(esc, C(), 19);
          const sola = await grilla();
          await autorizadaAjena(LUNES_7_DIC);
          const deAyer = await grilla();
          await autorizadaAjena();
          const deHoy = await grilla();

          expect(sola).toEqual({ inscritos: 19, cuposRestantes: 1 });
          expect(deAyer).toEqual({ inscritos: 19, cuposRestantes: 1 });
          expect(deHoy).toEqual({ inscritos: 20, cuposRestantes: 0 });
        });

        it('con el cupo en 21, 20 matrículas y una autorizada hoy, bajar el cupo a 20 sin confirmar responde 409 CUPO_MENOR_QUE_INSCRITOS con 21 inscritos; sin la autorizada de hoy se guarda', async () => {
          const { horaInicio } = diaYHoraDeClase(C());
          const cambiarCupo = () =>
            ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
              cookie: cookies.admin,
              cuerpo: { cupos: [{ horaInicio, cupo: 20 }] },
            });
          await ponerCupo(A(), horaInicio, 21);
          await ocuparClase(esc, C(), 20);
          await autorizadaAjena(LUNES_7_DIC);
          const conLaDeAyer = await cambiarCupo();
          await ponerCupo(A(), horaInicio, 21);
          await autorizadaAjena();

          const rechazada = await cambiarCupo();

          expect(conLaDeAyer.status, conLaDeAyer.texto.slice(0, 300)).toBe(200);
          expect(resumen(rechazada), rechazada.texto.slice(0, 300)).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
          expect(detallesDe(rechazada)['horas']).toEqual([{ horaInicio, inscritos: 21 }]);
        });

        it('una clase sin matrículas y con solo una autorizada de hoy cuenta como «con inscritos»: desactivarla responde 409 CLASE_CON_INSCRITOS con detalles.inscritos 1', async () => {
          await autorizadaAjena();

          const rechazada = await cambiarClase({ activo: false });

          expect(resumen(rechazada), rechazada.texto.slice(0, 300)).toEqual([409, 'CLASE_CON_INSCRITOS']);
          expect(detallesDe(rechazada)['inscritos']).toBe(1);
        });

        it('con solo una autorizada de un día pasado (7/12) la clase se desactiva (200)', async () => {
          await autorizadaAjena(LUNES_7_DIC);

          const desactivada = await cambiarClase({ activo: false });

          expect(desactivada.status, desactivada.texto.slice(0, 300)).toBe(200);
        });
      });
    });

    describe('la agenda no cambia (criterio 23)', () => {
      it('con C llena hoy por una autorizada, la oferta de recuperación de C para el lunes 21/12 es la misma que antes', async () => {
        await ocuparClase(esc, C(), 19);
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
        const antes = await ofertaApi(ctx, cookies.secretaria, alumno.h.id, LUNES_21_DIC);
        const ofertaAntes = clasesDeLaOferta(antes).find((clase) => clase.id === C());
        await autorizadaAjena();

        const despues = await ofertaApi(ctx, cookies.secretaria, alumno.h.id, LUNES_21_DIC);

        expect(ofertaAntes, 'C está en la oferta del 21/12').toBeDefined();
        expect(ofertaAntes?.cuposRestantes).toBe(1);
        expect(clasesDeLaOferta(despues).find((clase) => clase.id === C())).toEqual(ofertaAntes);
        expect(despues.texto).toBe(antes.texto);
      });

      it('agendar en C el lunes 21/12 sigue entrando con C llena hoy por una autorizada (la agenda no cuenta las autorizadas de otro día)', async () => {
        await ocuparClase(esc, C(), 19);
        await autorizadaAjena();
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: false });

        const respuesta = await agendarApi(ctx, cookies.secretaria, alumno.h.id, cuerpoAgendar(C(), LUNES_21_DIC));

        expect(agendadaDe(respuesta).fecha).toBe(LUNES_21_DIC);
        expect(await ocupacionDelDia(A(), C(), LUNES_21_DIC, AHORA_020)).toBe(20);
      });
    });
  },
);
