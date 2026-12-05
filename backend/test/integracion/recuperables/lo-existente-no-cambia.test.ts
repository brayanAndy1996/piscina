import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLAVES_DEL_RESULTADO, en, enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { registrarPosterior } from '../../utilidades/escenario-faltas';
import { leerMatriculas } from '../../utilidades/inscripciones';
import {
  crearAlumnoDeDiciembreConOrigen,
  cuerpoHabilitacion,
  habilitarApi,
  leerHabilitaciones,
  prepararEscenarioDe018a,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';

// Spec 018 (criterio 18, prueba no protegida): lo existente no cambia con las clases recuperables. Habilitar no cambia `clases_usadas`, `clases_totales` ni el estado de la matrícula de origen; el registro
// posterior de la 009b responde las claves de hoy (sin `recuperables`) aunque el alumno tenga una habilitación vigente, y no la gasta. El escaneo sin habilitaciones y la consulta del panel están en `escaneo.test.ts`
// y `panel-alumno.test.ts` (protegidas); el resto de la 009 y la 011 lo cubren sus propias pruebas, que corren sin habilitaciones.

const LUNES_14 = enLima('2026-12-14', '19:30');

describe('lo existente no cambia con las clases recuperables (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    ctx.reloj.fijar(LUNES_14);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('habilitar no cambia clases_usadas, clases_totales ni el estado de la matrícula de origen', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const antes = (await leerMatriculas(esc.e.A.id)).find((m) => m.id === alumno.origenId);

    const respuesta = await habilitarApi(
      ctx,
      en(ctx, esc, LUNES_14).admin,
      alumno.alumnoId,
      cuerpoHabilitacion({ cantidad: 2, fechaLimite: '2026-12-31' }),
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    const despues = (await leerMatriculas(esc.e.A.id)).find((m) => m.id === alumno.origenId);
    expect(antes).toBeDefined();
    expect(despues).toEqual(antes);
  });

  it('el registro posterior responde las claves de hoy, sin recuperables, y no gasta la habilitación vigente', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.origenId,
      cantidad: 2,
      fechaLimite: '2026-12-20',
    });

    const respuesta = await registrarPosterior(
      ctx,
      en(ctx, esc, LUNES_14).secretaria,
      alumno.alumnoId,
      '2026-12-14',
      '18:10',
      { motivo: 'La secretaria no estaba en la entrada' },
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
    expect(respuesta.texto).not.toContain('recuperables');
    const filas = await leerHabilitaciones(esc.e.A.id);
    expect(filas.find((h) => h.id === habilitacion.id)).toMatchObject({ usadas: 0, estado: 'VIGENTE' });
  });
});
