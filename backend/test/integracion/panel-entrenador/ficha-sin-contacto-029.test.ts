// spec: 029-ajustes-pruebas
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  fichaDelPersonalDe,
  prepararEscenarioDelEntrenador,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { pedirCrudo } from '../../utilidades/escenario-panel';

// Lote 029, criterio 4.4: un alumno cuya inscripción no trajo contacto de emergencia (las dos columnas en NULL) sale con `contactoEmergencia: null` en la ficha del personal. No protegida. Desde la 041a, la ficha del entrenador no lleva el contacto de emergencia (041, criterios 3 y 4).

describe('la ficha sin contacto de emergencia (lote 029, criterio 4.4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Elena', apellidos: 'SinContacto' });
    alumnoId = alumno.alumnoId;
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET contacto_emergencia_nombre = NULL, contacto_emergencia_telefono = NULL
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, alumnoId],
      { academiaId: esc.e.A.id },
    );
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('la ficha del entrenador trae fichaMedica sin contacto de emergencia', async () => {
    const respuesta = await pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumnoId), { cookie: sesiones.e1 });

    const ficha = fichaDelEntrenadorDe(respuesta);
    expect(ficha.fichaMedica).not.toBeNull();
    expect(ficha.fichaMedica).not.toHaveProperty('contactoEmergencia');
  });

  it('la ficha del personal trae fichaMedica con contactoEmergencia: null', async () => {
    const respuesta = await pedirCrudo(ctx.app, 'GET', rutaFichaDelPersonal(alumnoId), { cookie: sesiones.secretaria });

    const ficha = fichaDelPersonalDe(respuesta);
    expect(ficha.fichaMedica).not.toBeNull();
    expect(ficha.fichaMedica?.contactoEmergencia).toBeNull();
  });
});
