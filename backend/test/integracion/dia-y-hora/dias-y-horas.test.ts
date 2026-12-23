// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerHorario, sesionesAsistidas, sesionesFaltadas } from '../../utilidades/dia-y-hora';
import { en, enLima, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  camposConError,
  crearAlumnoDeDiciembre,
  cuerpoCierreTodoElDia,
  detalleCierreApi,
  detalleDe,
  type Escenario017,
  prepararEscenarioDe017,
  registrarCierreApi,
  resumen,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  crearClaseApi,
  cuerpoAlta,
  cuerpoReprogramacion,
  editarClaseApi,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  asignarRecuperacionApi,
  cuerpoRecuperacion,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';

// Criterio 14 (crítico en la base y la entrada pública, P3): una clase particular en domingo, 400 en `fecha`; una recuperación de cierre en domingo, 409 con `motivo: 'DOMINGO'`; un cierre de todo el día en domingo se
// acepta y no afecta nada. Criterio 6 (crítico): `nivel` y `hora_inicio` guardados son los de la sesión: los de la clase o, en una recuperación de cierre, la hora de la recuperación.
// Los bloques y días en contratos y base ya los fijan las protegidas adaptadas. El domingo 13/12/2026 es futuro y del mes del cierre (lunes 7/12) con «ahora» en el 11/11.

const DOMINGO = '2026-12-13';

describe('sin domingos (criterio 14)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_017);
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const todo = async () => JSON.stringify(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]));

  it('criterio 14: crear, editar o reprogramar una clase particular en domingo es 400 en `fecha`, sin escribir', async () => {
    const admin = en(ctx, esc, AHORA_017).admin;
    const persona = await sembrarPersona(esc.e.A.id);
    const creada = await sembrarClase(esc, { estado: 'CREADA' });
    const pagada = await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '15:00' });
    const antes = await todo();

    const respuestas = [
      await crearClaseApi(ctx, admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: DOMINGO })),
      await editarClaseApi(ctx, admin, creada.id, { fecha: DOMINGO }),
      await reprogramarClaseApi(ctx, admin, pagada.id, cuerpoReprogramacion(esc.e.entrenadorA.id, { fecha: DOMINGO })),
    ];

    for (const respuesta of respuestas) {
      expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toEqual(['fecha']);
    }
    expect(await todo()).toBe(antes);
  });

  it('criterio 14: una recuperación de cierre en domingo es 409 HORARIO_NO_PERMITIDO con motivo DOMINGO, sin escribir', async () => {
    const admin = en(ctx, esc, AHORA_017).admin;
    const cierre = await sembrarCierre(esc, { fecha: '2026-12-07', horaInicio: '19:00', horaFin: '20:00' });
    const antes = await todo();

    const respuesta = await asignarRecuperacionApi(
      ctx,
      admin,
      cierre.id,
      esc.lunes19.id,
      cuerpoRecuperacion({ fecha: DOMINGO }),
    );

    expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_NO_PERMITIDO']);
    expect((respuesta.body?.['detalles'] as { motivo?: string }).motivo).toBe('DOMINGO');
    expect(await todo()).toBe(antes);
  });

  it('criterio 14: un cierre de todo el día en domingo se acepta y no afecta clases, particulares ni horarios', async () => {
    const admin = en(ctx, esc, AHORA_017).admin;
    await crearAlumnoDeDiciembre(ctx, esc);

    const respuesta = await registrarCierreApi(ctx, admin, cuerpoCierreTodoElDia(DOMINGO));

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    const id = (respuesta.body?.['cierre'] as { id: string }).id;
    const detalle = detalleDe(await detalleCierreApi(ctx, admin, id)) as unknown as Record<string, unknown>;
    expect(detalle['clases']).toEqual([]);
    expect(detalle['clasesParticulares']).toEqual([]);
    expect(detalle['horariosSinClase']).toEqual([]);
  });
});

describe('la hora y el nivel guardados son los de la sesión (criterio 6)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_017);
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const SABADO = '2026-12-12';

  /** La clase de los lunes 19:00 cerrada el 7/12 se recupera el sábado 12/12 a las 10:00. */
  async function conRecuperacion() {
    const alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    await sembrarCierreConRecuperacion(esc, { recuperacion: { horaInicio: '10:00' } });
    return alumno;
  }

  it('criterio 6: en una recuperación de cierre, la asistencia guarda la hora de la recuperación y la clase', async () => {
    const alumno = await conRecuperacion();

    resultadoDe(await marcar(ctx, 'QR', en(ctx, esc, enLima(SABADO, '10:05')).secretaria, alumno));

    expect(await sesionesAsistidas(A())).toEqual([
      {
        alumno_id: alumno.alumnoId,
        clase_id: esc.lunes19.id,
        nivel: 'BASICO',
        hora: '10:00',
        fecha: SABADO,
        tipo: 'RECUPERACION',
      },
    ]);
  });

  it('criterio 6: en una recuperación de cierre, la falta guarda la hora de la recuperación', async () => {
    const alumno = await conRecuperacion();

    await ejecutarFaltas(ctx, enLima(SABADO, '12:00'));

    expect((await sesionesFaltadas(A())).filter((f) => f.fecha === SABADO)).toEqual([
      { alumno_id: alumno.alumnoId, clase_id: esc.lunes19.id, nivel: 'BASICO', hora: '10:00', fecha: SABADO },
    ]);
  });

  it('criterio 6: la asistencia posterior y la falta de una clase normal guardan el nivel y la hora de la clase', async () => {
    const asiste = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    const falta = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    const cookie = en(ctx, esc, enLima('2026-12-14', '20:30')).secretaria;
    resultadoDe(await registrarPosterior(ctx, cookie, asiste.alumnoId, '2026-12-14', '19:05'));

    await ejecutarFaltas(ctx, enLima('2026-12-14', '21:00'));

    const sesion = { clase_id: esc.lunes19.id, nivel: 'BASICO', hora: '19:00', fecha: '2026-12-14' };
    expect(await sesionesAsistidas(A())).toEqual([{ alumno_id: asiste.alumnoId, ...sesion, tipo: 'NORMAL' }]);
    expect((await sesionesFaltadas(A())).filter((f) => f.fecha === '2026-12-14')).toEqual([
      { alumno_id: falta.alumnoId, ...sesion },
    ]);
  });

  it('criterio 6: una sesión sin clase guarda el nivel del horario, no el del alumno', async () => {
    const alumno = await crearAlumnoDeDiciembre(ctx, esc);
    await ponerHorario(A(), alumno.matriculaId, [{ dia: 1, hora: '07:00', nivel: 'AVANZADO' }]);

    resultadoDe(await marcar(ctx, 'QR', en(ctx, esc, enLima('2026-12-14', '07:05')).secretaria, alumno));

    expect((await sesionesAsistidas(A())).map((s) => [s.clase_id, s.nivel, s.hora])).toEqual([
      [null, 'AVANZADO', '07:00'],
    ]);
  });
});
