// spec: 018-clases-recuperables (pruebas protegidas)
// A5 aprobado por Bryan el 06/12/2026 (lo esperado se alinea con la 005, la 009 y la 018a).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  CLAVES_DEL_RESULTADO,
  cambiarMatricula,
  clasesUsadasDe,
  en,
  enLima,
  marcar,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { LUNES_7_DIC, sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import {
  type AlumnoDeAgenda,
  agendadasDe,
  crearAlumnoDeAgenda,
  MIERCOLES_9_DIC,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import type { Objeto } from '../../utilidades/inscripciones';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 34 (crítico, RN-16, D-33, P-1 de 017): la asistencia de una agendada no cuenta para «una por día» ni la bloquea. Si un alumno termina con su clase normal y una agendada el mismo día (una renovación o un cambio de horario llegaron después de agendar), son dos sesiones: las dos se marcan, cada una descuenta de lo suyo (la normal de la matrícula, la agendada de la habilitación) y cada una a la que no va es una falta. A la misma hora vale P-1 de la 017
// con este orden: la clase normal incluida, después las recuperaciones de cierre y después las agendadas; a esa hora, una sola asistencia y como mucho una falta. Prueba por la API con `RELOJ` fijo y `TZ=Asia/Tokyo`: el 1/12/2026 se agenda el miércoles 9/12 a las 10:00; el 2/12 un cambio de horario (010c) le da la clase de los miércoles de las 18:00. El 9/12 a las 10:05, 201 con `recuperacionAgendada`; a las 18:05, 201 sin ella; `usadas` y `clases_usadas` suben 1 cada una;
// si no va a ninguna, dos faltas. Si en cambio el cambio de horario le da justo la clase de la agendada (miércoles a las 10:00), es la misma ocurrencia: a las 10:05 se registra una sola asistencia, `NORMAL` (descuenta del plan); otra lectura responde `ASISTENCIA_YA_REGISTRADA`; la agendada queda sin asistencia ni falta y `usadas` no cambia.
// Lecturas estrictas elegidas: (1) el alumno tiene su origen de noviembre `FINALIZADA` (12 clases, 8 usadas), una matrícula de diciembre `VIGENTE` con el plan de una clase por semana y la clase de los lunes de las 18:00, y una habilitación de 2 clases hasta el 31/12; la agendada se siembra con la tabla el 1/12 a las 11:00 y el cambio de horario va por la API el 2/12 a las 10:00; (2) el miércoles de las 10:00 es `miercoles10` y el de las 18:00 es la clase `miercoles` del
// escenario; (3) la tarea de faltas corre el 9/12 a las 19:00 (después de las dos clases) y a las 11:00 (después de la clase de las 10:00); (4) con la misma hora, la prueba de P-1 con la recuperación de un cierre usa el cierre del lunes 7/12 de 19:00 a 20:00 con su recuperación del sábado 12/12 a las 19:00 y una agendada del sábado de las 19:00: a las 19:05 se registra la asistencia de la recuperación del cierre (con la clave `recuperacion` y sin `recuperacionAgendada`) y la agendada queda sin
// asistencia ni falta.

const ZONA_ORIGINAL = process.env['TZ'];
const EL_2_DIC = enLima('2026-12-02', '10:00');
const SABADO_12_DIC = '2026-12-12';

describe.each(['UTC', 'Asia/Tokyo'])(
  'una agendada y la clase normal el mismo día, con el proceso en TZ=%s (criterio 34)',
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
    const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;
    const habilitacionDe = async (alumnoId: string) => (await habilitacionesDe(A(), alumnoId))[0];

    /** Un alumno de diciembre con el plan de una clase por semana y la agendada del miércoles 9/12 a las 10:00. */
    async function alumnoConAgendadaDelMiercoles(): Promise<AlumnoDeAgenda> {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.e.lunes.id] });
      await cambiarMatricula(A(), alumno.matriculaId, { plan_id: esc.planUnDia.id });
      await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.miercoles10.id,
        fecha: MIERCOLES_9_DIC,
      });
      return alumno;
    }
    const cambioDeHorario = async (alumno: AlumnoDeAgenda, claseId: string) => {
      const respuesta = await cambiarHorario(ctx, secretariaEn(EL_2_DIC), alumno.matriculaId, [claseId]);
      expect(respuesta.status, respuesta.texto).toBe(200);
    };

    it('el proceso corre en la zona de la prueba', () => {
      expect(process.env['TZ']).toBe(zona);
    });

    /** Lo que `recuperables` dice del alumno de estas pruebas: su habilitación de 2 clases hasta el 31/12/2026 con una unidad usada o apartada. */
    const RECUPERABLES_DEL_ALUMNO = { disponibles: 1, vencenEl: '2026-12-31' };

    describe('el cambio de horario le da la clase de los miércoles de las 18:00 (dos sesiones a horas distintas)', () => {
      it('a las 10:05 marca la agendada (201 con recuperacionAgendada) y a las 18:05 la clase normal (201 sin la clave); cada una descuenta de lo suyo', async () => {
        const alumno = await alumnoConAgendadaDelMiercoles();
        await cambioDeHorario(alumno, esc.e.miercoles.id);

        const deLaAgendada = await marcar(ctx, 'QR', secretariaEn(enLima(MIERCOLES_9_DIC, '10:05')), alumno);
        const normal = await marcar(ctx, 'QR', secretariaEn(enLima(MIERCOLES_9_DIC, '18:05')), alumno);

        const primera = resultadoDe(deLaAgendada, 201);
        expect(Object.keys(primera).sort()).toEqual([...CLAVES_DEL_RESULTADO, 'recuperacionAgendada'].sort());
        expect(primera.clase.id).toBe(esc.miercoles10.id);
        const segunda = resultadoDe(normal, 201);
        expect(Object.keys(segunda).sort()).toEqual([...CLAVES_DEL_RESULTADO, 'recuperables'].sort());
        expect((segunda as unknown as Record<string, unknown>)['recuperables']).toEqual(RECUPERABLES_DEL_ALUMNO);
        expect(segunda.clase.id).toBe(esc.e.miercoles.id);
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas.map((f) => [f.tipo, f.clase_id, f.matricula_id]).sort()).toEqual(
          [
            ['RECUPERACION', esc.miercoles10.id, alumno.origenId],
            ['NORMAL', esc.e.miercoles.id, alumno.matriculaId],
          ].sort(),
        );
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
        expect(await clasesUsadasDe(A(), alumno.origenId)).toBe(8);
      });

      it('si no va a ninguna, la tarea de faltas registra dos faltas ese miércoles: la de la agendada (matrícula de origen) y la de la clase normal (matrícula de diciembre)', async () => {
        const alumno = await alumnoConAgendadaDelMiercoles();
        await cambioDeHorario(alumno, esc.e.miercoles.id);

        await ejecutarFaltas(ctx, enLima(MIERCOLES_9_DIC, '19:00'));

        const faltas = (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === MIERCOLES_9_DIC);
        expect(faltas.map((f) => [f.clase_id, f.matricula_id]).sort()).toEqual(
          [
            [esc.miercoles10.id, alumno.origenId],
            [esc.e.miercoles.id, alumno.matriculaId],
          ].sort(),
        );
      });
    });

    describe('el cambio de horario le da justo la clase de la agendada (miércoles a las 10:00): es la misma ocurrencia', () => {
      it('a las 10:05 se registra una sola asistencia NORMAL de la matrícula de diciembre (descuenta del plan, sin recuperacionAgendada); otra lectura responde ASISTENCIA_YA_REGISTRADA; la agendada queda sin asistencia y usadas no cambia', async () => {
        const alumno = await alumnoConAgendadaDelMiercoles();
        await cambioDeHorario(alumno, esc.miercoles10.id);

        const primera = await marcar(ctx, 'QR', secretariaEn(enLima(MIERCOLES_9_DIC, '10:05')), alumno);
        const otra = await marcar(ctx, 'MANUAL', secretariaEn(enLima(MIERCOLES_9_DIC, '10:06')), alumno);

        const resultado = resultadoDe(primera, 201);
        // La agendada de esa misma ocurrencia sigue apartando una de las 2 unidades: `recuperables` dice que queda 1 (018a, criterio 12). No trae `recuperacionAgendada`: la asistencia es la normal.
        expect(Object.keys(resultado).sort()).toEqual([...CLAVES_DEL_RESULTADO, 'recuperables'].sort());
        expect((resultado as unknown as Record<string, unknown>)['recuperables']).toEqual(RECUPERABLES_DEL_ALUMNO);
        rechazoDe(otra, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          tipo: 'NORMAL',
          clase_id: esc.miercoles10.id,
          matricula_id: alumno.matriculaId,
          fecha: MIERCOLES_9_DIC,
        });
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
        const [agendada] = await agendadasDe(A(), alumno.alumnoId);
        expect(agendada?.asistencia_id).toBeNull();
        expect(agendada?.estado).toBe('AGENDADA');
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(0);
      });

      it('si no va, la tarea registra una sola falta (la de la clase normal) y la agendada queda sin falta', async () => {
        const alumno = await alumnoConAgendadaDelMiercoles();
        await cambioDeHorario(alumno, esc.miercoles10.id);

        await ejecutarFaltas(ctx, enLima(MIERCOLES_9_DIC, '11:00'));

        const faltas = (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === MIERCOLES_9_DIC);
        expect(faltas).toHaveLength(1);
        expect(faltas[0]).toMatchObject({ clase_id: esc.miercoles10.id, matricula_id: alumno.matriculaId });
      });

      it('si asistió a la normal, no hay falta ninguna (ni de la agendada)', async () => {
        const alumno = await alumnoConAgendadaDelMiercoles();
        await cambioDeHorario(alumno, esc.miercoles10.id);
        resultadoDe(await marcar(ctx, 'QR', secretariaEn(enLima(MIERCOLES_9_DIC, '10:05')), alumno), 201);

        await ejecutarFaltas(ctx, enLima(MIERCOLES_9_DIC, '11:00'));

        expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === MIERCOLES_9_DIC)).toEqual([]);
      });
    });

    describe('a la misma hora, la recuperación de un cierre va antes que la agendada (P-1 de la 017)', () => {
      it('a las 19:05 del sábado 12/12 se registra la asistencia de la recuperación del cierre (clave recuperacion, sin recuperacionAgendada) y la agendada queda sin asistencia ni falta', async () => {
        const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
        await sembrarRecuperacion(esc, {
          cierreId: cierre.id,
          claseId: esc.lunes19.id,
          fecha: SABADO_12_DIC,
          horaInicio: '19:00',
        });
        const sabado19 = await crearClaseDePrueba(
          A(),
          esc.e.entrenadorA.id,
          {
            nivel: 'BASICO',
            dia_semana: 6,
            hora_inicio: '19:00',
          },
          { cupo: 20 },
        );
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.lunes19.id] });
        await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: sabado19.id,
          fecha: SABADO_12_DIC,
        });

        const respuesta = await marcar(ctx, 'QR', secretariaEn(enLima(SABADO_12_DIC, '19:05')), alumno);
        await ejecutarFaltas(ctx, enLima(SABADO_12_DIC, '20:30'));

        const resultado = resultadoDe(respuesta, 201) as unknown as Objeto;
        expect(Object.keys(resultado)).toContain('recuperacion');
        expect(Object.keys(resultado)).not.toContain('recuperacionAgendada');
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({ tipo: 'RECUPERACION', clase_id: esc.lunes19.id, fecha: SABADO_12_DIC });
        const [agendada] = await agendadasDe(A(), alumno.alumnoId);
        expect(agendada?.asistencia_id).toBeNull();
        expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === SABADO_12_DIC)).toEqual([]);
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(0);
      });
    });
  },
);
