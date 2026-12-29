// spec: 038-cupo-por-hora (pruebas protegidas)
import { misCierresSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import type { AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  prepararEscenarioDe017b,
  RUTA_MIS_CIERRES,
  sembrarRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 13 b (crítico, DT-15, P-1 de 017b; ronda 3, R3-F1): el panel del alumno sigue mostrando el cierre de una clase de su horario cuando la recuperación no le toca, con `recuperacion: null`, y para no decir que está por definir
// lleva `recuperacionNoLeToca: true` (`cierreDelAlumnoSchema`). El campo no va cuando todavía falta definir la recuperación ni cuando la recuperación es suya.
// El cierre es el lunes 7/12 de 19:00 a 20:00 (la clase del alumno); la recuperación, el sábado 5/12 a las 10:00; «ahora», el 6/12 a las 12:00. No le toca porque su `nivel_desde` es posterior al comienzo de la recuperación.

const AHORA = enLima('2026-12-06', '12:00');
const SABADO_5 = { fecha: '2026-12-05', horaInicio: '10:00', horaFin: '11:00' };

describe('el panel del alumno y la recuperación que no le toca (criterio 13 b)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let alumno: AlumnoDeAsistencia;
  let cierreId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    cierreId = (await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' })).id;
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const recuperar = (claseId: string) =>
    sembrarRecuperacion(esc, { cierreId, claseId, fecha: SABADO_5.fecha, horaInicio: SABADO_5.horaInicio });
  const nivelDesde = (instante: Date) =>
    ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET nivel_desde = $3::timestamptz WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [alumno.academiaId, alumno.matriculaId, instante.toISOString()],
      { academiaId: alumno.academiaId },
    );

  async function elCierre(): Promise<Record<string, unknown>> {
    ctx.reloj.fijar(AHORA);
    const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_CIERRES, { cookie: cookieDelAlumnoEn(alumno, AHORA) });
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(misCierresSchema.safeParse(respuesta.body).success, respuesta.texto.slice(0, 500)).toBe(true);
    const { cierres } = respuesta.body as unknown as { cierres: Record<string, unknown>[] };
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({ fecha: LUNES_7_DIC });
    return cierres[0] as Record<string, unknown>;
  }

  it('sin recuperación definida: `recuperacion: null` y sin el campo (falta definirla)', async () => {
    const cierre = await elCierre();

    expect(cierre['recuperacion']).toBeNull();
    expect(Object.keys(cierre)).not.toContain('recuperacionNoLeToca');
  });

  it.each([
    ['sin cambio de nivel', undefined],
    ['con un cambio de nivel anterior a la recuperación', enLima('2026-12-01', '09:00')],
  ])('la recuperación es suya (%s): la trae y sin el campo', async (_nombre, instante) => {
    await recuperar(esc.lunes19.id);
    if (instante) await nivelDesde(instante);

    const cierre = await elCierre();

    expect(cierre['recuperacion']).toEqual(SABADO_5);
    expect(Object.keys(cierre)).not.toContain('recuperacionNoLeToca');
  });

  it('la recuperación empieza antes de su cambio de nivel: no le toca, y lo dice con `recuperacionNoLeToca: true`', async () => {
    await recuperar(esc.lunes19.id);
    await nivelDesde(enLima('2026-12-06', '09:00'));

    const cierre = await elCierre();

    expect(cierre['recuperacion']).toBeNull();
    expect(cierre['recuperacionNoLeToca']).toBe(true);
  });

  it('solo tiene recuperación otra clase de la misma hora (de otro nivel): la suya falta definirla, sin el campo', async () => {
    const entrenador = await crearEntrenadorDePrueba(esc.e.A.id);
    const otra = await crearClaseDePrueba(esc.e.A.id, entrenador.id, {
      nivel: 'INTERMEDIO',
      dia_semana: 1,
      hora_inicio: '19:00',
    });
    await recuperar(otra.id);
    await nivelDesde(enLima('2026-12-06', '09:00'));

    const cierre = await elCierre();

    expect(cierre['recuperacion']).toBeNull();
    expect(Object.keys(cierre)).not.toContain('recuperacionNoLeToca');
  });
});
