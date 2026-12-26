// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 039c (spec 039-cobro, criterio 37; aprobada por Bryan el 23/12/2026): cada hora del formulario suma `mesesSinCupo`.
// Actualizada por la 039c (spec 039-cobro, criterio 29; D-43 punto 6, aprobada por Bryan el 23/12/2026): la cotización, el envío y la renovación piden `meses`; los cuerpos llevan 1.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  AHORA_AGENDA,
  agendarApi,
  clasesDeLaOferta,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  LUNES_14_DIC,
  ofertaApi,
  prepararEscenarioDe018b,
} from '../../utilidades/escenario-agenda';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoInscripcion, rutaPublica } from '../../utilidades/inscripciones';
import { type ClaseDePrueba, crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import { RUTA_CUPOS } from './ayudantes';

// Criterios 24, 25, 29 y 31 (críticos; puntos 5, 8 y 9, P-2, P4): inscripción sin ninguna clase, una sola hora en la entrada pública, la agenda con el cupo de la hora y las clases, que no dan cupo.

const AHORA = enLima('2026-11-11', '10:00');
const MENSAJE_UNA_HORA = 'Elige una sola hora para todos los días.';

describe('las vías que escriben con el cupo por hora (criterios 24, 25, 29 y 31)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  const A = () => esc.e.A.id;
  const clase = async (dia: number, hora: string, nivel = 'BASICO') =>
    crearClaseDePrueba(A(), (await crearEntrenadorDePrueba(A())).id, { nivel, dia_semana: dia, hora_inicio: hora });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const enviar = (cuerpo: unknown, cookie?: string) =>
    ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo, cookie });

  it('criterio 24: sin ninguna clase creada, el formulario ofrece las horas y el envío es 201; queda sin entrenador asignado', async () => {
    const elegidas = [esc.e.lunes, esc.e.miercoles, esc.e.viernes];
    const cuerpo = await cuerpoInscripcion(esc.e, { clases: elegidas, ahora: AHORA });
    await ejecutarComo('propietario', 'UPDATE clases SET activo = false WHERE academia_id = $1::uuid', [A()], {
      academiaId: A(),
    });

    const formulario = await ctx.http.enviar('GET', rutaPublica('academia-a', '/inscripcion'));
    const respuesta = await enviar(cuerpo);

    expect(formulario.status, formulario.texto).toBe(200);
    expect(formulario.body?.['horas']).toContainEqual({
      diaSemana: 1,
      horaInicio: '18:00',
      cuposRestantes: 20,
      mesesSinCupo: [],
    });
    expect(respuesta.status, respuesta.texto).toBe(201);
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT dia_semana::int AS dia, to_char(hora_inicio, 'HH24:MI') AS hora, nivel::text AS nivel, clase_id
         FROM horarios_con_clase WHERE academia_id = $1::uuid ORDER BY dia_semana`,
      [A()],
      { academiaId: A() },
    );
    expect(rows).toEqual([1, 3, 5].map((dia) => ({ dia, hora: '18:00', nivel: 'BASICO', clase_id: null })));
  });

  describe('criterio 25: una sola hora en la entrada pública', () => {
    const dosHoras = () =>
      cuerpoInscripcion(esc.e, { clases: [esc.e.lunes17, esc.e.miercoles, esc.e.viernes], ahora: AHORA });
    const rechazo = async (cookie?: string) => {
      const respuesta = await enviar(await dosHoras(), cookie);
      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(respuesta.texto).toContain('inscripcion.horario');
      expect(respuesta.texto).toContain(MENSAJE_UNA_HORA);
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT count(*)::int AS n FROM solicitudes_inscripcion WHERE academia_id = $1::uuid',
        [A()],
        { academiaId: A() },
      );
      expect(rows).toEqual([{ n: 0 }]);
    };

    it('sin sesión: 409 en inscripcion.horario, sin escribir', async () => {
      await rechazo();
    });

    it('con sesión de otra academia, de un entrenador o de un alumno: 409 igual', async () => {
      await rechazo(cookieDeUsuario(esc.e.secretariaB, AHORA));
      await rechazo(cookieDeUsuario(esc.e.adminB, AHORA));
      await rechazo(cookieDeUsuario(esc.e.entrenadorA, AHORA));
      await rechazo(cookieDeUsuario(esc.e.alumnoA, AHORA));
    });

    it.each(['secretariaA', 'adminA'] as const)('con sesión de recepción (%s): 201', async (quien) => {
      const respuesta = await enviar(await dosHoras(), cookieDeUsuario(esc.e[quien], AHORA));

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('la cotización no lo comprueba', async () => {
      const cuerpo = (await dosHoras()) as { inscripcion: { planId: string; horario: unknown } };

      const respuesta = await ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion/cotizacion'), {
        cuerpo: { planId: cuerpo.inscripcion.planId, nivel: 'BASICO', horario: cuerpo.inscripcion.horario, meses: 1 },
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  describe('criterio 29: la agenda', () => {
    let avanzado18: ClaseDePrueba;
    let avanzado19: ClaseDePrueba;

    beforeEach(async () => {
      avanzado18 = await clase(1, '18:00', 'AVANZADO');
      avanzado19 = await clase(1, '19:00', 'AVANZADO');
    });

    /** Un alumno que ya subió a AVANZADO y conserva su fila BASICO del lunes a las 18:00 de diciembre (criterio 13). */
    async function alumnoQueSubio({ conDiciembre } = { conDiciembre: true }) {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre });
      await ejecutarComo(
        'propietario',
        `UPDATE alumnos SET nivel = 'AVANZADO' WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), alumno.alumnoId],
        { academiaId: A() },
      );
      ctx.reloj.fijar(AHORA_AGENDA);
      return alumno;
    }

    it('la oferta no ofrece un día y hora que ya están en el horario del alumno, aunque sea otra clase', async () => {
      const alumno = await alumnoQueSubio();

      const oferta = await ofertaApi(ctx, en(ctx, esc, AHORA_AGENDA).secretaria, alumno.h.id, LUNES_14_DIC);

      const ids = clasesDeLaOferta(oferta).map((c) => c.id);
      expect(ids).toContain(avanzado19.id);
      expect(ids).not.toContain(avanzado18.id);
    });

    it('en una clase cuya hora está cerrada: 409 SIN_CUPO con el día y la hora', async () => {
      const alumno = await alumnoQueSubio({ conDiciembre: false });
      await ponerCupo(A(), '19:00', null);

      const respuesta = await agendarApi(
        ctx,
        en(ctx, esc, AHORA_AGENDA).secretaria,
        alumno.h.id,
        cuerpoAgendar(avanzado19.id, LUNES_14_DIC),
      );

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(respuesta.body?.['detalles']).toEqual({ horas: [{ diaSemana: 1, horaInicio: '19:00' }] });
    });
  });

  describe('criterio 31: las clases no dan cupo', () => {
    it.each([
      ['cerrada', null],
      ['llena', 1],
    ])(
      'una clase se crea en una hora %s: 201, sin aforo en la respuesta y sin cambiar el cupo',
      async (_nombre, cupo) => {
        await ponerCupo(A(), '07:00', cupo);
        ctx.reloj.fijar(AHORA);
        const admin = cookieDeUsuario(esc.e.adminA, AHORA);

        const respuesta = await ctx.http.enviar('POST', '/api/clases', {
          cuerpo: { nivel: 'AVANZADO', diaSemana: 2, horaInicio: '07:00', entrenadorId: esc.e.entrenadorA.id },
          cookie: admin,
        });

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(respuesta.texto).not.toMatch(/aforo/i);
        const cupos = await ctx.http.enviar('GET', RUTA_CUPOS, { cookie: admin });
        expect(cupos.body?.['cupos']).toContainEqual({ horaInicio: '07:00', horaFin: '08:00', cupo, inscritos: 0 });
      },
    );
  });
});
