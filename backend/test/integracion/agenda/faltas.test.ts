// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { clasesUsadasDe, enLima, marcar, resultadoDe, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, instantaneaDeFaltas } from '../../utilidades/escenario-faltas';
import {
  crearAlumnoDeAgenda,
  LUNES_14_DIC,
  type OpcionesDeAlumnoDeAgenda,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';

// Criterio 31 (crítico, D-08, DR-10): la tarea de faltas registra la falta (`clase_id` de la agendada, `fecha`, `matricula_id` de origen) de cada agendada `AGENDADA`, sin asistencia, de una habilitación `VIGENTE`, cuya ventana ya terminó y cuya ocurrencia no está cerrada, de un alumno no `INACTIVO`, con la regla de la misma hora del criterio 34. La falta no descuenta nada: la unidad vuelve a estar disponible si la
// habilitación no venció. Una agendada `CANCELADA` no genera falta. Bordes del criterio 25 de la 009 con la clase de 19:00 a 20:00 (la falta aparece desde el fin exacto, 20:00:00.000 de Lima).
// Lecturas estrictas elegidas: (1) la agendada es la del lunes 14/12/2026 de 19:00 a 20:00 (`lunes19`); su fin es `2026-12-15T01:00:00.000Z`; (2) la tarea ve la ventana de ayer y hoy de Lima, como en la 009b y la 017 (la vuelta del 15/12 a las 08:00 todavía ve el 14/12, la del 16/12 a las 08:00 ya no); (3) la tarea es idempotente: volver a correrla no cambia la falta registrada;
// (4) «quien no tiene falta» se prueba con la agendada asistida por la API, cancelada, de un alumno inactivo, de una habilitación anulada y de una ocurrencia cerrada; (5) «la unidad vuelve a estar disponible» se lee en `disponibles` del detalle (`GET /api/clases-recuperables/{id}`) de la habilitación; (6) la falta de la agendada y la de la clase normal de otra hora el mismo lunes son dos faltas.

const ZONA_ORIGINAL = process.env['TZ'];
const AL_TERMINAR = '2026-12-15T01:00:00.000Z';

describe.each(['UTC', 'Asia/Tokyo'])(
  'la tarea de faltas y las recuperaciones agendadas con el proceso en TZ=%s (criterio 31)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe018b(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    async function conAgendada(sobre: OpcionesDeAlumnoDeAgenda = {}, estado: 'AGENDADA' | 'CANCELADA' = 'AGENDADA') {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, sobre);
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
        estado,
      });
      return { alumno, agendada };
    }
    const faltasDe = async (alumnoId: string) =>
      (await inasistenciasDe(A(), alumnoId)).filter((f) => f.fecha === LUNES_14_DIC);

    it('el proceso corre en la zona de la prueba y el fin de la agendada (20:00 de Lima) es 2026-12-15T01:00:00.000Z', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(LUNES_14_DIC, '20:00').toISOString()).toBe(AL_TERMINAR);
    });

    it('a las 20:00:00.000 registra la falta del alumno que no vino: la clase de la agendada, la fecha, la matrícula de origen, «ahora» y sin cubrir; no descuenta de la matrícula ni de la habilitación', async () => {
      const { alumno } = await conAgendada();

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      const faltas = await faltasDe(alumno.alumnoId);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({
        alumno_id: alumno.alumnoId,
        matricula_id: alumno.origenId,
        clase_id: esc.lunes19.id,
        fecha: LUNES_14_DIC,
        asistencia_id: null,
        cubierta_en: null,
      });
      expect(faltas[0]?.registrada_en.toISOString()).toBe(AL_TERMINAR);
      expect(await clasesUsadasDe(A(), alumno.origenId)).toBe(8);
      expect((await habilitacionesDe(A(), alumno.alumnoId))[0]?.usadas).toBe(0);
    });

    it('a las 19:59:59.999 todavía no hay falta y no se escribe nada', async () => {
      const { alumno } = await conAgendada();
      const antes = await instantaneaDeFaltas(esc.e);

      await ejecutarFaltas(ctx, new Date(new Date(AL_TERMINAR).getTime() - 1));

      expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
    });

    it('volver a correr la tarea, también más tarde, no crea otra falta ni cambia la registrada', async () => {
      const { alumno } = await conAgendada();
      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));
      const primera = await faltasDe(alumno.alumnoId);

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));
      await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '23:30'));

      expect(await faltasDe(alumno.alumnoId)).toEqual(primera);
    });

    it('la ventana de ayer y hoy: la vuelta del martes 15/12 a las 08:00 registra la falta del lunes', async () => {
      const { alumno } = await conAgendada();

      await ejecutarFaltas(ctx, enLima('2026-12-15', '08:00'));

      expect((await inasistenciasDe(A(), alumno.alumnoId)).map((f) => f.fecha)).toEqual([LUNES_14_DIC]);
    });

    it('la vuelta del miércoles 16/12 a las 08:00, sin que haya corrido antes, ya no registra la falta del lunes', async () => {
      const { alumno } = await conAgendada();

      await ejecutarFaltas(ctx, enLima('2026-12-16', '08:00'));

      expect(await faltasDe(alumno.alumnoId)).toEqual([]);
    });

    it('la falta no descuenta nada y la unidad vuelve a estar disponible: la habilitación sigue con usadas 0 y la agendada pasada ya no aparta', async () => {
      const { alumno } = await conAgendada({ habilitacion: { cantidad: 1 } });

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      const detalle = await ctx.http.get(`/api/clases-recuperables/${alumno.h.id}`, {
        cookie: en(ctx, esc, enLima(LUNES_14_DIC, '21:00')).secretaria,
      });
      expect(detalle.status, detalle.texto).toBe(200);
      const habilitacion = (detalle.body?.['claseRecuperable'] ?? detalle.body) as Record<string, unknown>;
      expect(habilitacion['usadas']).toBe(0);
      expect(habilitacion['disponibles']).toBe(1);
    });

    it('la falta de la agendada y la de la clase normal de otra hora el mismo lunes son dos faltas distintas, cada una con su matrícula', async () => {
      const { alumno } = await conAgendada({ conDiciembre: true });

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      const faltas = await faltasDe(alumno.alumnoId);
      expect(faltas.map((f) => [f.clase_id, f.matricula_id]).sort()).toEqual(
        [
          [alumno.claseId, alumno.matriculaId],
          [esc.lunes19.id, alumno.origenId],
        ].sort(),
      );
    });

    describe('quien no tiene falta', () => {
      it('quien marcó la agendada por la API, dentro de la ventana', async () => {
        const { alumno } = await conAgendada();
        const marcado = await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES_14_DIC, '19:05')).secretaria, alumno);
        expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_14_DIC);

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      });

      it('una agendada CANCELADA', async () => {
        const { alumno } = await conAgendada({}, 'CANCELADA');

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      });

      it('un alumno INACTIVO', async () => {
        const { alumno } = await conAgendada({ estadoDelAlumno: 'INACTIVO' });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      });

      it('una habilitación ANULADA', async () => {
        const { alumno } = await conAgendada();
        await ejecutarComo(
          'propietario',
          `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló para la prueba', actualizado_en = $4::timestamptz
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), alumno.h.id, esc.e.adminA.id, enLima('2026-12-10', '10:00')],
          { academiaId: A() },
        );

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      });

      it('una ocurrencia cerrada (el cierre llegó después de agendar)', async () => {
        const { alumno } = await conAgendada();
        await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno.alumnoId)).toEqual([]);
      });
    });
  },
);
