// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  AHORA_005,
  type AppInscripciones,
  camposConError,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  type EscenarioInscripcion,
  llenarClase,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { listaDe, pedirLista } from '../../utilidades/lista-alumnos';
import { type ClaseDePrueba, crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterios 35 (crítico), 36 (su ejemplo) y 39 (crítico el aislamiento; prueba obligatoria lo demás): el dashboard por día y hora y la lista de alumnos de una hora. Las demás formas de R4 (36) y R11 (37) se prueban en las protegidas de reportes reescritas.

interface HoraDelDashboard {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  cupo: number | null;
  ocupados: number;
  libres: number;
}

describe('lecturas por hora (criterios 35 y 39)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  let lunes07: ClaseDePrueba;
  let intermedio07: ClaseDePrueba;
  const alumnos: Record<'basico' | 'intermedio' | 'martes' | 'deB', string> = {
    basico: '',
    intermedio: '',
    martes: '',
    deB: '',
  };

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    e = await crearEscenarioInscripcion();
    ctx.reloj.fijar(AHORA_005);
    const clase = async (dia: number, hora: string, nivel = 'BASICO') =>
      crearClaseDePrueba(e.A.id, (await crearEntrenadorDePrueba(e.A.id)).id, {
        nivel,
        dia_semana: dia,
        hora_inicio: hora,
      });
    lunes07 = await clase(1, '07:00');
    intermedio07 = await clase(1, '07:00', 'INTERMEDIO');
    const martes07 = await clase(2, '07:00');
    const lunes07B = await crearClaseDePrueba(e.B.id, e.lunesB.entrenador_id, { dia_semana: 1, hora_inicio: '07:00' });
    const sembrar = async (academiaId: string, planId: string, claseId: string, nivel = 'BASICO') =>
      (await sembrarSolicitud(academiaId, { planId, claseIds: [claseId], nivel })).alumnoId;
    alumnos.basico = await sembrar(e.A.id, e.plan.id, lunes07.id);
    alumnos.intermedio = await sembrar(e.A.id, e.plan.id, intermedio07.id, 'INTERMEDIO');
    alumnos.martes = await sembrar(e.A.id, e.plan.id, martes07.id);
    alumnos.deB = await sembrar(e.B.id, e.planB.id, lunes07B.id);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function horasDelDashboard(): Promise<HoraDelDashboard[]> {
    const respuesta = await ctx.http.get('/api/dashboard', { cookie: cookieDeUsuario(e.adminA, AHORA_005) });
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const ocupacion = respuesta.body?.['ocupacion'] as { horas: HoraDelDashboard[] };
    expect(Object.keys(ocupacion)).toEqual(['horas']);
    return ocupacion.horas;
  }
  const delLunes = (horas: HoraDelDashboard[], horaInicio: string) =>
    horas.find((h) => h.diaSemana === 1 && h.horaInicio === horaInicio);

  it('criterio 35: una hora abierta por debajo de sus inscritos sale con libres 0 y los ocupados tal cual', async () => {
    await ponerCupo(e.A.id, '07:00', 1);

    expect(delLunes(await horasDelDashboard(), '07:00')).toEqual({
      diaSemana: 1,
      horaInicio: '07:00',
      horaFin: '08:00',
      cupo: 1,
      ocupados: 2,
      libres: 0,
    });
  });

  it('criterio 35: una hora cerrada sale solo donde tiene gente, con cupo null; la academia B no cuenta', async () => {
    await ponerCupo(e.A.id, '07:00', null);

    const horas = await horasDelDashboard();

    expect(horas.filter((h) => h.horaInicio === '07:00')).toEqual([
      { diaSemana: 1, horaInicio: '07:00', horaFin: '08:00', cupo: null, ocupados: 2, libres: 0 },
      { diaSemana: 2, horaInicio: '07:00', horaFin: '08:00', cupo: null, ocupados: 1, libres: 0 },
    ]);
    const orden = horas.map((h) => `${h.diaSemana}@${h.horaInicio}`);
    expect(orden).toEqual([...orden].sort());
  });

  const lista = (cuerpo: unknown, academia: 'A' | 'B' = 'A') =>
    pedirLista(ctx.app, cookieDeUsuario(academia === 'A' ? e.secretariaA : e.secretariaB, AHORA_005), cuerpo);
  const ids = async (cuerpo: unknown, academia: 'A' | 'B' = 'A') => {
    const respuesta = listaDe(await lista(cuerpo, academia));
    expect(respuesta.total).toBe(respuesta.alumnos.length);
    return respuesta.alumnos.map((a) => a.id).sort();
  };
  const lunes7 = { diaSemana: 1, horaInicio: '07:00' };

  it('criterio 39: sin nivel, la lista trae toda la hora de ese día; con nivel, solo su clase', async () => {
    expect(await ids({ horario: lunes7 })).toEqual([alumnos.basico, alumnos.intermedio].sort());
    expect(await ids({ horario: { ...lunes7, nivel: 'INTERMEDIO' } })).toEqual([alumnos.intermedio]);
    expect(await ids({ horario: { ...lunes7, nivel: 'AVANZADO' } })).toEqual([]);
    expect(await ids({ horario: { diaSemana: 2, horaInicio: '07:00' } })).toEqual([alumnos.martes]);
  });

  it('criterio 39: con nivel sin clase, el grupo sin entrenador; también se ve en una hora cerrada', async () => {
    const avanzado = await crearClaseDePrueba(e.A.id, (await crearEntrenadorDePrueba(e.A.id)).id, {
      nivel: 'AVANZADO',
      dia_semana: 1,
      hora_inicio: '07:00',
      activo: false,
    });
    await llenarClase(e.A.id, avanzado.id, e.plan.id, 2);
    await ponerCupo(e.A.id, '07:00', null);

    const respuesta = listaDe(await lista({ horario: { ...lunes7, nivel: 'BASICO' } }));
    expect(respuesta.alumnos.map((a) => a.id)).toEqual([alumnos.basico]);
    expect(listaDe(await lista({ horario: lunes7 })).total).toBe(4);
  });

  it('criterio 39: cada academia ve solo su hora', async () => {
    expect(await ids({ horario: lunes7 }, 'B')).toEqual([alumnos.deB]);
    expect(await ids({ horario: lunes7 })).not.toContain(alumnos.deB);
  });

  it.each<[string, unknown]>([
    ['junto con claseId', { horario: lunes7, claseId: '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f' }],
    ['sin hora', { horario: { diaSemana: 1 } }],
    ['en domingo', { horario: { diaSemana: 7, horaInicio: '07:00' } }],
    ['a las 21:00', { horario: { diaSemana: 1, horaInicio: '21:00' } }],
    ['con una clave de más', { horario: { ...lunes7, academiaId: 'x' } }],
  ])('criterio 39: `horario` %s responde 400', async (_nombre, cuerpo) => {
    // El control: el filtro existe.
    expect((await lista({ horario: lunes7 })).status).toBe(200);

    const respuesta = await lista(cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(camposConError(respuesta).length).toBeGreaterThan(0);
  });
});

describe('R4 por hora: el ejemplo del criterio 36', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    e = await crearEscenarioInscripcion();
    ctx.reloj.fijar(AHORA_005);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Marca como asistentes del lunes `fecha` a `cantidad` alumnos de la clase. */
  async function asistieron(claseId: string, fecha: string, cantidad: number): Promise<void> {
    const sembrada = await ejecutarComo(
      'propietario',
      `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada,
                                registrado_por, registro_posterior, motivo, clave_idempotencia, nivel, hora_inicio)
       SELECT gen_random_uuid(), m.academia_id, m.alumno_id, m.id, c.id, $3::date, ($3::date + TIME '07:05') AT TIME ZONE 'America/Lima',
              ($3::date + TIME '07:05') AT TIME ZONE 'America/Lima', 'QR', 'NORMAL', 'PUNTUAL', $5::uuid, false, NULL, gen_random_uuid(), h.nivel, h.hora_inicio
         FROM matricula_horarios h
         JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
         JOIN clases c ON c.academia_id = h.academia_id AND c.nivel = h.nivel AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio
        WHERE h.academia_id = $1::uuid AND c.id = $2::uuid
        ORDER BY m.alumno_id
        LIMIT $4::int`,
      [e.A.id, claseId, fecha, cantidad, e.secretariaA.id],
      { academiaId: e.A.id },
    );
    expect(sembrada.rowCount).toBe(cantidad);
  }

  it('criterio 36: cupo 50 y dos lunes con 30 y 20 asistentes a las 07:00, en tres clases: fechas 2, promedio 25.0 y 50.0 % de ocupación', async () => {
    await ponerCupo(e.A.id, '07:00', 50);
    const clases: ClaseDePrueba[] = [];
    for (const nivel of ['BASICO', 'INTERMEDIO', 'AVANZADO']) {
      const entrenador = await crearEntrenadorDePrueba(e.A.id);
      const clase = await crearClaseDePrueba(e.A.id, entrenador.id, { nivel, dia_semana: 1, hora_inicio: '07:00' });
      await llenarClase(e.A.id, clase.id, e.plan.id, 10);
      clases.push(clase);
    }
    for (const clase of clases) await asistieron(clase.id, '2026-11-02', 10);
    await asistieron((clases[0] as ClaseDePrueba).id, '2026-11-09', 10);
    await asistieron((clases[1] as ClaseDePrueba).id, '2026-11-09', 10);

    const respuesta = await ctx.http.get('/api/reportes/asistencia-general?desde=2026-11-01&hasta=2026-11-11', {
      cookie: cookieDeUsuario(e.adminA, AHORA_005),
    });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body?.['porHora']).toEqual([
      {
        diaSemana: 1,
        horaInicio: '07:00',
        fechas: 2,
        cupo: 50,
        asistentes: 50,
        promedioPorFecha: '25.0',
        porcentajeOcupacion: '50.0',
      },
    ]);
    expect(respuesta.body?.['totales']).toMatchObject({ asistentes: 50, porcentajeOcupacion: '50.0' });
  });
});
