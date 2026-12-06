// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { asistenciasDe, en, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cruce } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_AGENDADA,
  ACCION_AGENDADA_CANCELADA,
  agendadaDe,
  agendarApi,
  AHORA_AGENDA,
  agendadasDe,
  cancelarAgendadaApi,
  codigoDe,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  cuerpoCancelacionDeAgendada,
  detallesDe,
  INSTANTES_DEL_14,
  LUNES_14_DIC,
  leerAgendadaPorId,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import {
  cierreDe,
  leerCierres,
  registrarCierreApi,
  retenerConsultivoDeCierres,
} from '../../utilidades/escenario-cierres';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import { retenerAlumno } from '../../utilidades/escenario-renovacion';
import { comprobarUnidades, cuerpoCierreDel14, sinInterbloqueo } from '../../utilidades/escenario-ronda1-018b';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 43, punto 5, y criterio 35 (críticos, ataque ronda 1 de la 018b, F1): el registro de un cierre de la franja de una agendada, frente a una agenda, frente a un marcado y frente a la cancelación manual de esa agendada. Pruebas deterministas (la prueba retiene un bloqueo, envía las peticiones en orden de llegada, comprueba con `pg_blocking_pids` que todas esperan y recién entonces suelta), en los dos órdenes de llegada, sin `40P01` ni 5xx:
// una agenda y el registro del cierre de esa franja: o la agenda 201 y el cierre 201 con esa agendada ya `CANCELADA` y su auditoría, o el cierre 201 y la agenda `HORARIO_CERRADO` sin fila; el marcado de la agendada y el registro del cierre, con el reloj en el borde del inicio: o el cierre 201 con la agendada `CANCELADA` y el marcado un 409 sin asistencia, o el marcado 201 y el cierre 409 `CIERRE_NO_PERMITIDO` (`PASADO`); nunca una asistencia en una ocurrencia cerrada ni una agendada `CANCELADA` con asistencia;
// un cierre y la cancelación manual de la misma agendada: una sola cancelación y una sola auditoría, y la manual responde 200 en los dos órdenes.
// Cómo se prueba: (a) agenda y marcado contra el cierre retienen el consultivo exclusivo de cierres de A (la agenda y el marcado piden el compartido y el registro el exclusivo); (b) la cancelación manual no toma el consultivo y se ordena con el registro en la fila del alumno, así que se retiene la fila del alumno; (c) «ahora» se lee después de los bloqueos, así que el reloj fijo decide el borde.
// Lecturas estrictas elegidas: (1) «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima salvo en el marcado, que va con el reloj en el borde del inicio de la clase de los lunes de 19:00 a 20:00 (`2026-12-15T00:00:00.000Z`) y un milisegundo antes; (2) con el reloj en el borde del inicio el cierre responde `PASADO` (su inicio no es posterior a «ahora»), así que la rama «cierre 201» se prueba con el reloj un milisegundo antes:
// el cierre es 201 y el marcado, 409 (`FUERA_DE_HORARIO` si llegó antes del cierre; `MENSUALIDAD_NO_VIGENTE` si llegó después, porque la agendada ya no es sesión); (3) no se supone quién gana la agenda ni la cancelación manual: se comprueba el conjunto de resultados válidos y la coherencia del estado final con la auditoría; (4) la cancelación manual se prueba junto a otra agendada de la misma franja de otro alumno, que el cierre cancela siempre, para que la prueba falle si el
// registro no cancela, gane quien gane la agendada en disputa; (5) «sin 40P01» se comprueba también en el registro técnico y «usadas + agendadas que apartan ≤ cantidad» se lee como dueño al terminar.

const ZONA_ORIGINAL = process.env['TZ'];
const AHORA = AHORA_AGENDA;
const MOTIVO_DEL_CIERRE = 'Cierre del 14/12/2026: feriado';
const MOTIVO_MANUAL = 'La familia viaja ese día';

describe('el registro de un cierre frente a la agenda, el marcado y la cancelación manual de su franja (criterios 35 y 43)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDe018b(ctx);
    ctx.reloj.fijar(AHORA);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const cancelaciones = () => leerAuditoriaDeAcademia(A(), ACCION_AGENDADA_CANCELADA);
  async function conAgendada(cantidad = 2) {
    const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad } });
    const agendada = await sembrarAgendada(esc, {
      habilitacionId: alumno.h.id,
      alumnoId: alumno.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });
    return { alumno, agendada };
  }

  describe('una agenda y el registro del cierre de esa franja', () => {
    it.each([
      ['la agenda llega primero', true],
      ['el cierre llega primero', false],
    ])(
      '%s: o la agenda 201 y el cierre 201 con la agendada ya CANCELADA y su auditoría, o el cierre 201 y la agenda HORARIO_CERRADO sin fila',
      async (_nombre, agendaPrimero) => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 } });
        const sesiones = en(ctx, esc, AHORA);
        const agendar = () =>
          agendarApi(ctx, sesiones.secretaria, alumno.h.id, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));
        const registrar = () => registrarCierreApi(ctx, sesiones.admin, cuerpoCierreDel14());

        const resultados = await cruce(
          A(),
          retenerConsultivoDeCierres(A(), 'EXCLUSIVO'),
          agendaPrimero ? [agendar, registrar] : [registrar, agendar],
        );

        const agenda = resultados[agendaPrimero ? 0 : 1] as RespuestaApi;
        const cierre = resultados[agendaPrimero ? 1 : 0] as RespuestaApi;
        const filas = await agendadasDe(A(), alumno.alumnoId);
        const cierreId = cierreDe(cierre, 201).id;
        expect(await leerCierres(A())).toHaveLength(1);
        if (agenda.status === 201) {
          expect(agendadaDe(agenda).fecha).toBe(LUNES_14_DIC);
          expect(filas).toHaveLength(1);
          expect(filas[0], 'la agendada ya quedó cancelada por el cierre').toMatchObject({
            estado: 'CANCELADA',
            cancelada_por: esc.e.adminA.id,
            motivo_cancelacion: MOTIVO_DEL_CIERRE,
            asistencia_id: null,
          });
          const auditoria = await cancelaciones();
          expect(auditoria).toHaveLength(1);
          expect(auditoria[0]?.datos_despues).toMatchObject({ cierreId });
          expect(JSON.stringify(auditoria[0])).toContain(filas[0]?.id ?? 'sin-fila');
          expect(await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA)).toHaveLength(1);
        } else {
          expect([agenda.status, codigoDe(agenda)], agenda.texto).toEqual([409, 'HORARIO_CERRADO']);
          expect(filas).toEqual([]);
          expect(await cancelaciones()).toEqual([]);
        }
        await comprobarUnidades(A(), alumno.h.id, AHORA);
        sinInterbloqueo(lineas, resultados);
      },
    );
  });

  describe('el marcado de la agendada y el registro del cierre, con el reloj en el borde del inicio', () => {
    it.each([
      ['el cierre llega primero', true],
      ['el marcado llega primero', false],
    ])(
      '%s, con el reloj en el inicio (19:00): o el cierre 201 con la agendada CANCELADA y el marcado un 409 sin asistencia, o el marcado 201 y el cierre 409 CIERRE_NO_PERMITIDO (PASADO)',
      async (_nombre, cierrePrimero) => {
        const { alumno, agendada } = await conAgendada();
        const sesiones = en(ctx, esc, INSTANTES_DEL_14.inicio);
        const registrar = () => registrarCierreApi(ctx, sesiones.admin, cuerpoCierreDel14());
        const marcarYa = () => marcar(ctx, 'QR', sesiones.secretaria, alumno);

        const resultados = await cruce(
          A(),
          retenerConsultivoDeCierres(A(), 'EXCLUSIVO'),
          cierrePrimero ? [registrar, marcarYa] : [marcarYa, registrar],
        );

        const cierre = resultados[cierrePrimero ? 0 : 1] as RespuestaApi;
        const marcado = resultados[cierrePrimero ? 1 : 0] as RespuestaApi;
        const asistencias = await asistenciasDe(A(), alumno.alumnoId);
        const fila = await leerAgendadaPorId(A(), agendada.id);
        if (cierre.status === 201) {
          expect(marcado.status, marcado.texto.slice(0, 300)).toBe(409);
          expect(asistencias, 'nunca una asistencia en una ocurrencia cerrada').toEqual([]);
          expect(fila.estado).toBe('CANCELADA');
          expect(fila.asistencia_id).toBeNull();
          expect(await cancelaciones()).toHaveLength(1);
        } else {
          expect([cierre.status, codigoDe(cierre), detallesDe(cierre)['motivo']], cierre.texto.slice(0, 300)).toEqual([
            409,
            'CIERRE_NO_PERMITIDO',
            'PASADO',
          ]);
          expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_14_DIC);
          expect(asistencias).toHaveLength(1);
          expect(fila.estado).toBe('AGENDADA');
          expect(fila.asistencia_id).toBe(asistencias[0]?.id);
          expect(await leerCierres(A())).toEqual([]);
          expect(await cancelaciones()).toEqual([]);
        }
        expect(fila.estado === 'CANCELADA' && fila.asistencia_id !== null, 'nunca CANCELADA con asistencia').toBe(
          false,
        );
        await comprobarUnidades(A(), alumno.h.id, INSTANTES_DEL_14.inicio);
        sinInterbloqueo(lineas, resultados);
      },
    );

    it.each([
      ['el cierre llega primero', true],
      ['el marcado llega primero', false],
    ])(
      '%s, con el reloj un milisegundo antes del inicio: el cierre 201 cancela la agendada y el marcado responde 409 sin asistencia (FUERA_DE_HORARIO o, si llegó después del cierre, MENSUALIDAD_NO_VIGENTE)',
      async (_nombre, cierrePrimero) => {
        const { alumno, agendada } = await conAgendada();
        const sesiones = en(ctx, esc, INSTANTES_DEL_14.unMsAntes);
        const registrar = () => registrarCierreApi(ctx, sesiones.admin, cuerpoCierreDel14());
        const marcarYa = () => marcar(ctx, 'QR', sesiones.secretaria, alumno);

        const resultados = await cruce(
          A(),
          retenerConsultivoDeCierres(A(), 'EXCLUSIVO'),
          cierrePrimero ? [registrar, marcarYa] : [marcarYa, registrar],
        );

        const cierre = resultados[cierrePrimero ? 0 : 1] as RespuestaApi;
        const marcado = resultados[cierrePrimero ? 1 : 0] as RespuestaApi;
        expect(cierre.status, cierre.texto).toBe(201);
        expect(marcado.status, marcado.texto.slice(0, 300)).toBe(409);
        expect(['FUERA_DE_HORARIO', 'MENSUALIDAD_NO_VIGENTE']).toContain(codigoDe(marcado));
        expect(await asistenciasDe(A(), alumno.alumnoId), 'ninguna asistencia en la ocurrencia cerrada').toEqual([]);
        const fila = await leerAgendadaPorId(A(), agendada.id);
        expect(fila).toMatchObject({ estado: 'CANCELADA', asistencia_id: null, motivo_cancelacion: MOTIVO_DEL_CIERRE });
        expect(await cancelaciones()).toHaveLength(1);
        expect((await habilitacionesDe(A(), alumno.alumnoId))[0]?.usadas).toBe(0);
        await comprobarUnidades(A(), alumno.h.id, INSTANTES_DEL_14.unMsAntes);
        sinInterbloqueo(lineas, resultados);
      },
    );
  });

  describe('el registro del cierre y la cancelación manual de la misma agendada', () => {
    it.each([
      ['el cierre llega primero', true],
      ['la cancelación llega primero', false],
    ])(
      '%s: el cierre 201 y la manual 200; la agendada queda CANCELADA una sola vez, con una sola auditoría, y la otra agendada de la franja la cancela el cierre',
      async (_nombre, cierrePrimero) => {
        const { alumno, agendada } = await conAgendada();
        const otro = await conAgendada();
        const sesiones = en(ctx, esc, AHORA);
        const registrar = () => registrarCierreApi(ctx, sesiones.admin, cuerpoCierreDel14());
        const cancelar = () =>
          cancelarAgendadaApi(
            ctx,
            sesiones.secretaria,
            agendada.id,
            cuerpoCancelacionDeAgendada({ motivo: MOTIVO_MANUAL }),
          );

        const resultados = await cruce(
          A(),
          retenerAlumno(A(), alumno.alumnoId),
          cierrePrimero ? [registrar, cancelar] : [cancelar, registrar],
        );

        const cierre = resultados[cierrePrimero ? 0 : 1] as RespuestaApi;
        const manual = resultados[cierrePrimero ? 1 : 0] as RespuestaApi;
        expect(cierre.status, cierre.texto).toBe(201);
        expect(manual.status, manual.texto).toBe(200);
        const fila = await leerAgendadaPorId(A(), agendada.id);
        const deLaOtra = await leerAgendadaPorId(A(), otro.agendada.id);
        expect(fila.estado).toBe('CANCELADA');
        expect(deLaOtra).toMatchObject({
          estado: 'CANCELADA',
          cancelada_por: esc.e.adminA.id,
          motivo_cancelacion: MOTIVO_DEL_CIERRE,
        });
        const auditoria = await cancelaciones();
        expect(auditoria, 'una auditoría por cada agendada cancelada').toHaveLength(2);
        const deLaDisputada = auditoria.filter((f) => JSON.stringify(f).includes(agendada.id));
        expect(deLaDisputada, 'una sola auditoría de la agendada en disputa').toHaveLength(1);
        expect(auditoria.filter((f) => JSON.stringify(f).includes(otro.agendada.id))).toHaveLength(1);
        // La cancelación y su auditoría cuentan la misma historia: o la hizo el cierre o la hizo la secretaria.
        if (fila.cancelada_por === esc.e.adminA.id) {
          expect(fila.motivo_cancelacion).toBe(MOTIVO_DEL_CIERRE);
          expect(deLaDisputada[0]).toMatchObject({ actor_id: esc.e.adminA.id, motivo: MOTIVO_DEL_CIERRE });
        } else {
          expect(fila.cancelada_por).toBe(esc.e.secretariaA.id);
          expect(fila.motivo_cancelacion).toBe(MOTIVO_MANUAL);
          expect(deLaDisputada[0]).toMatchObject({ actor_id: esc.e.secretariaA.id, motivo: MOTIVO_MANUAL });
        }
        await comprobarUnidades(A(), alumno.h.id, AHORA);
        sinInterbloqueo(lineas, resultados);
      },
    );
  });
});
