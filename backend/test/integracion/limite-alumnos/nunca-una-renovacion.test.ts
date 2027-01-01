// spec: 049-limite-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  exigirAcademiaLlena,
  exigirRutas049,
  exigirTabla049,
  MES_M,
  ponerLimite,
  sembrarPersona,
} from '../../utilidades/escenario-limite-alumnos';
import { cambiarMatricula, en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  crearAlumnoVencido,
  estadoDelAlumno,
  INSTANTES,
  MES_NOVIEMBRE,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
  renovacionDe,
  type Via,
} from '../../utilidades/escenario-renovacion';

// Criterio 14 e (crítico, D-44.10, D-45.7): con la academia llena y pasada del límite, un `ALUMNO_ACTIVO` o `ALUMNO_VENCIDO` renueva, en efectivo o con comprobante,
// también después de meses sin pagar. Cada caso comprueba primero que la academia está llena, para que no pase en vacío.

const VIAS: readonly Via[] = ['EFECTIVO', 'YAPE', 'TRANSFERENCIA'];

describe('con la academia llena, renovar sigue igual (criterio 14 e)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    exigirRutas049(ctx.app);
    await exigirTabla049();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Dos activos con límite 1: llena y pasada del límite (aparte del alumno que renueva). */
  async function pasarDelLimite(): Promise<void> {
    for (let i = 0; i < 2; i++) await sembrarPersona(esc.e.A.id, esc.e.plan.id, { matriculas: [MES_M] });
    await ponerLimite(esc.e.A.id, 1);
  }

  async function enViernes(): Promise<ReturnType<typeof en>> {
    await abrirCajaPara(esc, INSTANTES.viernes27);
    const cookies = en(ctx, esc, INSTANTES.viernes27);
    await exigirAcademiaLlena(ctx);
    return cookies;
  }

  it.each(VIAS)('un ALUMNO_ACTIVO renueva diciembre (%s)', async (via) => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);
    await pasarDelLimite();
    const cookies = await enViernes();

    const { respuesta } = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId, {
      fechaOperacion: '2026-11-27',
    });

    renovacionDe(respuesta, 201);
  });

  it.each(VIAS)('un ALUMNO_VENCIDO renueva noviembre (%s)', async (via) => {
    const alumno = await crearAlumnoVencido(ctx, esc);
    await pasarDelLimite();
    const cookies = await enViernes();

    const { respuesta } = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId, {
      seleccion: { mes: MES_NOVIEMBRE },
      fechaOperacion: '2026-11-27',
    });

    renovacionDe(respuesta, 201);
  });

  it('quien lleva meses sin pagar renueva y pasa de ALUMNO_VENCIDO a ALUMNO_ACTIVO', async () => {
    const alumno = await crearAlumnoVencido(ctx, esc);
    await cambiarMatricula(alumno.academiaId, alumno.matriculaId, {
      anio: 2026,
      mes: 6,
      fecha_inicio: '2026-06-01',
      fecha_fin: '2026-06-30',
    });
    await pasarDelLimite();
    const cookies = await enViernes();

    const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
      seleccion: { mes: MES_NOVIEMBRE },
    });

    renovacionDe(respuesta, 201);
    expect(await estadoDelAlumno(esc.e.A.id, alumno.alumnoId)).toBe('ALUMNO_ACTIVO');
  });
});
