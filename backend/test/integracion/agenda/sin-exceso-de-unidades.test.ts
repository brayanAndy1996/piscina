// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { asistenciasDe, en, enLima, marcar, rechazoDe, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  agendadaDe,
  agendarApi,
  AHORA_AGENDA,
  type AlumnoDeAgenda,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  INSTANTES_DEL_14,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_21_DIC,
  leerAgendadaPorId,
  misRecuperacionesApi,
  ocupacionDelDia,
  prepararEscenarioDe018b,
  recuperacionesDelEntrenadorApi,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import { anularCierreApi, cierreDe, registrarCierreApi } from '../../utilidades/escenario-cierres';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { anularHabilitacionApi, habilitacionesDe } from '../../utilidades/escenario-recuperables';
import {
  agendadasVisiblesDe,
  comprobarUnidades,
  cuerpoCierreDel14,
  disponiblesDe,
  LUNES_28_DIC,
} from '../../utilidades/escenario-ronda1-018b';
import { llenarClase, type RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';

// Criterio 43 (crítico, RN-11, RN-24, D-16, ataque ronda 1 de la 018b, F1, decisión (b) de Bryan del 06/12/2026): nunca más usos que la cantidad, aunque se anule un cierre. Si todo se escribe por la API, para toda habilitación y en todo momento `usadas + agendadas que apartan ≤ cantidad`; aun con filas escritas directamente en la base, el marcado, el registro posterior, la agenda, la cancelación, el registro y la anulación de un cierre y la tarea de faltas nunca responden 5xx por esto.
// Defensa en el marcado (QR y manual): con una agendada elegida y su habilitación con `usadas ≥ cantidad`, 409 `SIN_CLASES_RESTANTES` (alerta de la 009), sin escribir ni descontar. El registro posterior ya cubre `usadas ≥ cantidad` con el mismo 409. La agendada de una habilitación no `VIGENTE` no es sesión: el marcado y el registro posterior responden lo de la 009 y la 017 sin ella y la tarea no registra su falta.
// Lecturas estrictas elegidas: (1) el proceso corre en `TZ=Asia/Tokyo`; «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima (el reloj de la API se fija en cada paso); la clase es la de los lunes de 19:00 a 20:00 (`lunes19`) y el alumno es `ALUMNO_VENCIDO` sin matrícula de diciembre (por eso lo que responde la 009 sin sesión es `MENSUALIDAD_NO_VIGENTE`, alerta `ROJA`); (2) «después de cada paso se comprueba, como dueño» es `usadas + agendadas que apartan ≤ cantidad` con las
// agendadas que apartan calculadas con SQL independiente (`AGENDADA`, sin asistencia, ventana sin terminar, ocurrencia no cerrada) en el instante del paso, y que ninguna respuesta fue 5xx; (3) los marcados se hacen a las 19:30 del día de la agendada; el registro posterior, el 15/12; la tarea de faltas, el 14/12 a las 20:30; (4) «sin escribir» es que la instantánea de todas las tablas del negocio no cambia; (5) «otro alumno toma ese último lugar»
// se prueba con 19 matrículas de diciembre en la clase (aforo 20): la agendada cancelada deja libre su lugar y otro alumno lo toma con 201, hasta 20 de ocupación; (6) el 23514 de la base ya traducido a 409 (`clases_recuperables_cantidad` o `clases_recuperables_coherente`) no se puede provocar con filas válidas de la API (la habilitación está bloqueada y `usadas ≥ cantidad` se decide antes), así que se prueba con la defensa del marcado; (7) la concurrencia con el cierre
// (agenda, marcado y cancelación manual) está en `cierre-concurrencia.test.ts`.

const ZONA_ORIGINAL = process.env['TZ'];
const AHORA = AHORA_AGENDA;
const MARCADO_DEL_14 = INSTANTES_DEL_14.a1930;
const MARCADO_DEL_21 = enLima(LUNES_21_DIC, '19:30');
const MARCADO_DEL_28 = enLima(LUNES_28_DIC, '19:30');
const MOTIVO_POSTERIOR = 'La secretaria no estaba en la entrada';

describe('nunca más usos que la cantidad, aunque se anule un cierre (criterio 43) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  /** Las respuestas de cada prueba, para comprobar al final que ninguna fue 5xx. */
  let respuestas: RespuestaApi[];

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDe018b(ctx);
    ctx.reloj.fijar(AHORA);
    respuestas = [];
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const alAhora = () => en(ctx, esc, AHORA);
  const anotar = (respuesta: RespuestaApi): RespuestaApi => {
    respuestas.push(respuesta);
    return respuesta;
  };
  const sin5xx = () => {
    for (const r of respuestas) expect(r.status, r.texto.slice(0, 300)).toBeLessThan(500);
  };
  const agendar = async (habilitacionId: string, fecha: string) =>
    anotar(await agendarApi(ctx, alAhora().secretaria, habilitacionId, cuerpoAgendar(esc.lunes19.id, fecha)));
  const cerrarDel14 = async () => anotar(await registrarCierreApi(ctx, alAhora().admin, cuerpoCierreDel14()));
  const anularCierre = async (id: string) => anotar(await anularCierreApi(ctx, alAhora().admin, id));
  const marcarEn = async (instante: Date, alumno: AlumnoDeAgenda, via: 'QR' | 'MANUAL' = 'QR') =>
    anotar(await marcar(ctx, via, en(ctx, esc, instante).secretaria, alumno));
  const disponibles = (habilitacionId: string) => disponiblesDe(ctx, alAhora().secretaria, habilitacionId);
  const unidadesOk = (habilitacionId: string, ahora: Date = AHORA) => comprobarUnidades(A(), habilitacionId, ahora);
  const estadoDe = async (id: string) => (await leerAgendadaPorId(A(), id)).estado;
  const usadasDe = async (alumnoId: string) => (await habilitacionesDe(A(), alumnoId))[0]?.usadas;
  const pendientes = async (habilitacionId: string) =>
    (await agendadasVisiblesDe(ctx, alAhora().secretaria, habilitacionId)).filter(
      (a) => a.estadoVisible === 'PENDIENTE',
    );

  describe('el flujo del informe (cantidad 1)', () => {
    it('agendar el 14/12, cerrar esa franja, agendar el 21/12, anular el cierre y marcar las dos: la del 14/12 queda cancelada y solo la del 21/12 se marca, sin 5xx', async () => {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 1 } });
      const h = alumno.h.id;

      const del14 = await agendar(h, LUNES_14_DIC);
      expect(del14.status, del14.texto).toBe(201);
      const id14 = agendadaDe(del14).id;
      await unidadesOk(h);

      const cierre = await cerrarDel14();
      expect(cierre.status, cierre.texto).toBe(201);
      expect(await estadoDe(id14), 'el cierre cancela la agendada de su franja').toBe('CANCELADA');
      expect(await disponibles(h)).toBe(1);
      await unidadesOk(h);

      const del21 = await agendar(h, LUNES_21_DIC);
      expect(del21.status, del21.texto).toBe(201);
      expect(await disponibles(h)).toBe(0);
      await unidadesOk(h);

      const anulado = await anularCierre(cierreDe(cierre, 201).id);
      expect(anulado.status, anulado.texto).toBe(200);
      expect(await estadoDe(id14), 'anular el cierre no la revive').toBe('CANCELADA');
      expect(await disponibles(h)).toBe(0);
      expect(await pendientes(h)).toHaveLength(1);
      await unidadesOk(h);

      const antes = await instantaneaTotal(esc);
      const marcado14 = await marcarEn(MARCADO_DEL_14, alumno);
      rechazoDe(marcado14, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await instantaneaTotal(esc), 'el marcado rechazado no escribe').toBe(antes);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      expect(await usadasDe(alumno.alumnoId)).toBe(0);
      await unidadesOk(h, MARCADO_DEL_14);

      const marcado21 = await marcarEn(MARCADO_DEL_21, alumno);
      expect(resultadoDe(marcado21, 201).asistencia.fecha).toBe(LUNES_21_DIC);
      expect(await usadasDe(alumno.alumnoId)).toBe(1);
      await unidadesOk(h, MARCADO_DEL_21);
      sin5xx();
    });
  });

  describe('V1: cantidad 2 y tres agendadas', () => {
    it('agendar el 14/12 y el 21/12, cerrar el 14/12, agendar el 28/12 y anular el cierre: el 14/12 responde 409 sin escribir, el 21/12 y el 28/12 dan 201 y usadas termina en 2', async () => {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 } });
      const h = alumno.h.id;

      const id14 = agendadaDe(await agendar(h, LUNES_14_DIC)).id;
      expect((await agendar(h, LUNES_21_DIC)).status).toBe(201);
      expect(await disponibles(h)).toBe(0);
      await unidadesOk(h);

      const cierre = await cerrarDel14();
      expect(cierre.status, cierre.texto).toBe(201);
      expect(await estadoDe(id14)).toBe('CANCELADA');
      expect(await disponibles(h)).toBe(1);
      await unidadesOk(h);

      const del28 = await agendar(h, LUNES_28_DIC);
      expect(del28.status, del28.texto).toBe(201);
      expect(await disponibles(h)).toBe(0);
      await unidadesOk(h);

      const anulado = await anularCierre(cierreDe(cierre, 201).id);
      expect(anulado.status, anulado.texto).toBe(200);
      expect(await estadoDe(id14)).toBe('CANCELADA');
      expect(await disponibles(h)).toBe(0);
      expect(await pendientes(h)).toHaveLength(2);
      await unidadesOk(h);

      const antes = await instantaneaTotal(esc);
      const marcado14 = await marcarEn(MARCADO_DEL_14, alumno);
      expect(marcado14.status, marcado14.texto).toBe(409);
      expect(await instantaneaTotal(esc), 'el marcado rechazado no escribe').toBe(antes);
      expect(await usadasDe(alumno.alumnoId)).toBe(0);

      expect(resultadoDe(await marcarEn(MARCADO_DEL_21, alumno), 201).asistencia.fecha).toBe(LUNES_21_DIC);
      await unidadesOk(h, MARCADO_DEL_21);
      expect(resultadoDe(await marcarEn(MARCADO_DEL_28, alumno), 201).asistencia.fecha).toBe(LUNES_28_DIC);
      await unidadesOk(h, MARCADO_DEL_28);

      expect(await usadasDe(alumno.alumnoId)).toBe(2);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
      sin5xx();
    });
  });

  describe('V2: la habilitación anulada', () => {
    it('agendar, cerrar, anular la habilitación y anular el cierre: la agendada sigue CANCELADA, no ocupa el lugar (otro alumno toma el último), los paneles la ven cancelada y no se marca ni genera falta', async () => {
      await llenarClase(A(), esc.lunes19.id, esc.planUnDia.id, 19, { ahora: AHORA });
      const alumno = await crearAlumnoDeAgenda(ctx, esc, {
        habilitacion: { cantidad: 1 },
        nombres: 'Lucia',
        apellidos: 'Vargas',
      });
      const h = alumno.h.id;

      const id14 = agendadaDe(await agendar(h, LUNES_14_DIC)).id;
      expect(await ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA), 'la agendada toma el último lugar').toBe(
        20,
      );
      const delEntrenadorAntes = await recuperacionesDelEntrenadorApi(ctx, alAhora().entrenador);
      expect((delEntrenadorAntes.body?.['recuperaciones'] as unknown[]).length, 'el entrenador la ve pendiente').toBe(
        1,
      );
      await unidadesOk(h);

      const cierre = await cerrarDel14();
      expect(cierre.status, cierre.texto).toBe(201);
      expect(await estadoDe(id14)).toBe('CANCELADA');

      const anulacion = anotar(await anularHabilitacionApi(ctx, alAhora().admin, h));
      expect(anulacion.status, anulacion.texto).toBe(200);
      const anuladoElCierre = await anularCierre(cierreDe(cierre, 201).id);
      expect(anuladoElCierre.status, anuladoElCierre.texto).toBe(200);
      expect(await estadoDe(id14), 'la agendada no revive al anular el cierre').toBe('CANCELADA');
      await unidadesOk(h);

      // El panel del alumno la ve CANCELADA y el del entrenador no la lista.
      const delAlumno = anotar(await misRecuperacionesApi(ctx, cookieDelAlumnoEn(alumno, AHORA)));
      expect(delAlumno.status, delAlumno.texto).toBe(200);
      expect(
        (delAlumno.body?.['recuperaciones'] as { fecha: string; estadoVisible: string }[]).map((r) => [
          r.fecha,
          r.estadoVisible,
        ]),
      ).toEqual([[LUNES_14_DIC, 'CANCELADA']]);
      const delEntrenador = anotar(await recuperacionesDelEntrenadorApi(ctx, alAhora().entrenador));
      expect(delEntrenador.body?.['recuperaciones']).toEqual([]);

      // El lugar quedó libre: otro alumno toma ese último lugar.
      expect(await ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA)).toBe(19);
      const otro = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 1 } });
      const delOtro = await agendar(otro.h.id, LUNES_14_DIC);
      expect(delOtro.status, delOtro.texto).toBe(201);
      expect(await ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA)).toBe(20);

      // El marcado de la cancelada responde lo de la 009 sin escribir y la tarea de faltas no la registra.
      const antes = await instantaneaTotal(esc);
      const marcado = await marcarEn(MARCADO_DEL_14, alumno);
      rechazoDe(marcado, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await instantaneaTotal(esc)).toBe(antes);
      await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '20:30'));
      expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14_DIC)).toEqual([]);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      await unidadesOk(h, MARCADO_DEL_14);
      sin5xx();
    });
  });

  describe('la defensa, con filas que escribe el dueño (la API no las produce)', () => {
    async function conUsadasAlLimite() {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 1, usadas: 1 } });
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      ctx.reloj.fijar(AHORA);
      return { alumno, agendada };
    }

    it.each(['QR', 'MANUAL'] as const)(
      'con usadas = cantidad y una agendada AGENDADA sin asistencia, el marcado por %s responde 409 SIN_CLASES_RESTANTES (ROJA) sin escribir ni descontar',
      async (via) => {
        const { alumno, agendada } = await conUsadasAlLimite();
        const antes = await instantaneaTotal(esc);

        const respuesta = await marcarEn(MARCADO_DEL_14, alumno, via);

        rechazoDe(respuesta, 'SIN_CLASES_RESTANTES', 'ROJA');
        expect(await instantaneaTotal(esc), 'no escribe ni descuenta').toBe(antes);
        expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
        expect(await usadasDe(alumno.alumnoId)).toBe(1);
        expect((await leerAgendadaPorId(A(), agendada.id)).asistencia_id).toBeNull();
        sin5xx();
      },
    );

    it('su registro posterior hecho el 15/12 también responde 409 SIN_CLASES_RESTANTES (ROJA) sin escribir', async () => {
      const { alumno } = await conUsadasAlLimite();
      const antes = await instantaneaTotal(esc);

      const respuesta = anotar(
        await registrarPosterior(
          ctx,
          en(ctx, esc, enLima('2026-12-15', '10:00')).secretaria,
          alumno.alumnoId,
          LUNES_14_DIC,
          '19:05',
          { motivo: MOTIVO_POSTERIOR },
        ),
      );

      rechazoDe(respuesta, 'SIN_CLASES_RESTANTES', 'ROJA');
      expect(await instantaneaTotal(esc)).toBe(antes);
      expect(await usadasDe(alumno.alumnoId)).toBe(1);
      sin5xx();
    });

    describe('una agendada AGENDADA de una habilitación ANULADA', () => {
      async function conHabilitacionAnulada() {
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 1 } });
        const agendada = await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
        });
        await ejecutarComo(
          'propietario',
          `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló para la prueba', actualizado_en = $4::timestamptz
            WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), alumno.h.id, esc.e.adminA.id, enLima('2026-12-10', '10:00')],
          { academiaId: A() },
        );
        ctx.reloj.fijar(AHORA);
        return { alumno, agendada };
      }

      it.each(['QR', 'MANUAL'] as const)(
        'el marcado por %s responde lo de la 009 sin ella (MENSUALIDAD_NO_VIGENTE, ROJA) y no escribe',
        async (via) => {
          const { alumno } = await conHabilitacionAnulada();
          const antes = await instantaneaTotal(esc);

          const respuesta = await marcarEn(MARCADO_DEL_14, alumno, via);

          rechazoDe(respuesta, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
          expect(await instantaneaTotal(esc)).toBe(antes);
          sin5xx();
        },
      );

      it('el registro posterior responde lo de la 009 sin ella (MENSUALIDAD_NO_VIGENTE, ROJA) y no escribe', async () => {
        const { alumno } = await conHabilitacionAnulada();
        const antes = await instantaneaTotal(esc);

        const respuesta = anotar(
          await registrarPosterior(
            ctx,
            en(ctx, esc, enLima('2026-12-15', '10:00')).secretaria,
            alumno.alumnoId,
            LUNES_14_DIC,
            '19:05',
            { motivo: MOTIVO_POSTERIOR },
          ),
        );

        rechazoDe(respuesta, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
        expect(await instantaneaTotal(esc)).toBe(antes);
        sin5xx();
      });

      it('la tarea de faltas no registra su falta', async () => {
        const { alumno } = await conHabilitacionAnulada();

        await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '20:30'));

        expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14_DIC)).toEqual([]);
      });
    });
  });
});
