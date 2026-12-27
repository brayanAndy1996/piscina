// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { filaAsistenciaValida, insertarAsistencia } from '../../utilidades/escenario-asistencia';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  alas,
  anular,
  asistencias,
  crearClase,
  elDia,
  enLima,
  type Escenario035,
  faltas,
  forzarFalla,
  leer,
  LUNES,
  manual,
  MARTES,
  MIERCOLES,
  prepararEscenario,
  rechazo,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  SABADO,
  sembrarAlumno,
  sembrarCierre,
  sembrarRecuperacion,
  vuelta,
  ZONAS,
} from './utilidades';

// Criterio 17 (crítico, D-42 punto 5): la tarea `faltas` registra al terminar cada sesión de hoy o de ayer las seguidas y las faltas, sin duplicar, por academia.
// Criterio 18 (crítico): la falta no se borra, se lee con lo registrado; cambiar o desactivar después no cambia lo terminado.
// Nombres fijados por estas pruebas: el día (`GET /api/asistencias-entrenadores?fecha=`) responde `sesiones[]` con `clase.id` y `estado`.
// No se prueba: «con alumnos» por una clase extra o una recuperación agendada.

const ZONA_ORIGINAL = process.env['TZ'];
const LAS_TRES = [`e1 ${LUNES} 17:00`, `e1 ${LUNES} 18:00`, `e1 ${LUNES} 19:00`];

describe.each(ZONAS)('desde cuándo aparece la falta, con el proceso en TZ=%s (criterio 17)', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenario(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  it.each([
    ['17:59:59.999', 0],
    ['18:00:00.000', 1],
    ['19:59:59.999', 2],
    ['20:00:00.000', 3],
  ])('a las %s hay %i faltas', async (hora, cantidad) => {
    await vuelta(ctx, enLima(LUNES, hora));

    expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES.slice(0, cantidad));
  });

  it('la falta guarda el entrenador, la clase, la fecha, las horas de la sesión y cuándo se registró', async () => {
    await vuelta(ctx, enLima(LUNES, '18:02'));

    const [falta] = await faltas(esc.A.id);
    expect(falta).toMatchObject({
      entrenador_id: esc.e1.id,
      clase_id: esc.c1.id,
      fecha: LUNES,
      hora_inicio: '17:00',
      hora_fin: '18:00',
    });
    expect(falta?.registrada_en.toISOString()).toBe(enLima(LUNES, '18:02').toISOString());
  });
});

describe('la tarea y lo que ya terminó (criterios 17 y 18)', () => {
  let ctx: AppCarnet;
  let otraInstancia: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    otraInstancia = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    await otraInstancia?.cerrarTodo();
  });

  const preparar = (opciones: Parameters<typeof prepararEscenario>[1] = {}) => prepararEscenario(ctx, opciones);
  const tarea = (hora: string, fecha = LUNES) => vuelta(ctx, enLima(fecha, hora));
  const sql = (esc: Escenario035, consulta: string, parametros: unknown[]) =>
    ejecutarComo('propietario', consulta, parametros, { academiaId: esc.A.id });

  describe('criterio 17', () => {
    it('registra las de A y las de B, cada una en su academia', async () => {
      const esc = await preparar();

      await tarea('20:00');

      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
      expect((await faltas(esc.B.id)).map((f) => [f.entrenador_id, f.clase_id])).toEqual([[esc.e1B.id, esc.claseB.id]]);
    });

    it('las de ayer se registran; las de anteayer, no', async () => {
      const esc = await preparar();
      await tarea('00:00', MIERCOLES);
      expect(await faltas(esc.A.id)).toEqual([]);

      await tarea('10:00', MARTES);

      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
    });

    it('repetirla, o correr dos a la vez, no duplica', async () => {
      const esc = await preparar();
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretariaB, esc.qr.e1B));
      const instante = enLima(LUNES, '20:00');

      await Promise.all([vuelta(ctx, instante), vuelta(otraInstancia, instante)]);
      await tarea('20:00');
      await tarea('20:05');
      await tarea('09:00', MARTES);

      expect((await asistencias(esc.A.id)).map((f) => f.hora_inicio)).toEqual(['17:00', '18:00', '19:00']);
      expect(await faltas(esc.A.id)).toEqual([]);
      expect(await faltas(esc.B.id)).toEqual([]);
    });

    it('dos a la vez con faltas dejan una por sesión', async () => {
      const esc = await preparar();
      const instante = enLima(LUNES, '20:00');

      await Promise.all([vuelta(ctx, instante), vuelta(otraInstancia, instante)]);
      await vuelta(ctx, instante);

      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
      expect(await faltas(esc.B.id)).toHaveLength(1);
    });

    it('un error en A no frena a B, y la vuelta siguiente recupera A', async () => {
      const esc = await preparar();
      const quitar = await forzarFalla('faltas_entrenador', esc.A.id);
      try {
        await tarea('20:00');
      } finally {
        await quitar();
      }
      expect(await faltas(esc.A.id)).toEqual([]);
      expect(await faltas(esc.B.id)).toHaveLength(1);

      await tarea('20:05');

      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
    });

    it('una academia suspendida no se procesa', async () => {
      const esc = await preparar();
      await fijarEstadoDeAcademia(esc.B.id, 'SUSPENDIDA');

      await tarea('20:00');

      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
      expect(await faltas(esc.B.id)).toEqual([]);
    });

    it('no hay falta en una sesión cerrada', async () => {
      const esc = await preparar();
      await sembrarCierre(esc, LUNES, { desde: '18:00', hasta: '19:00' });

      await tarea('20:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`, `e1 ${LUNES} 19:00`]);
    });

    it('un cierre registrado después de marcar: sin falta, y la marca no se toca', async () => {
      const esc = await preparar({ horas: ['17:00'] });
      resultado(await leer(ctx, alas(ctx, esc, '16:40').secretaria, esc.qr.e1));
      await sembrarCierre(esc, LUNES, { desde: '17:00', hasta: '18:00' });

      await tarea('20:00');

      expect(await faltas(esc.A.id)).toEqual([]);
      expect(await asistencias(esc.A.id)).toHaveLength(1);
    });

    it.each(['sin alumnos', 'RESERVADA', 'CANCELADA'] as const)('no hay falta con %s', async (caso) => {
      const esc = await preparar({ horas: ['17:00'], conAlumnos: false });
      if (caso !== 'sin alumnos') await sembrarAlumno(esc, [esc.c1.id], { estado: caso });

      await tarea('20:00');

      expect(await faltas(esc.A.id)).toEqual([]);
    });

    it.each(['VIGENTE', 'FINALIZADA'] as const)(
      'hay falta con una mensualidad %s que cubre la fecha',
      async (estado) => {
        const esc = await preparar({ horas: ['17:00'], conAlumnos: false });
        await sembrarAlumno(esc, [esc.c1.id], { estado });

        await tarea('20:00');

        expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      },
    );

    it('la mensualidad de otro mes no cuenta', async () => {
      const esc = await preparar({ horas: ['17:00'], conAlumnos: false });
      await sembrarAlumno(esc, [esc.c1.id], { mes: 2, estado: 'FINALIZADA' });

      await tarea('20:00');

      expect(await faltas(esc.A.id)).toEqual([]);
    });

    it('hay falta si ese día la clase tiene alguna asistencia de un alumno (aunque no sea de su horario)', async () => {
      const esc = await preparar({ horas: ['17:00'], conAlumnos: false });
      const otra = await crearClase(esc.A.id, esc.e2.id, '10:00', { dia: 2 });
      const alumno = await sembrarAlumno(esc, [otra.id]);
      await insertarAsistencia(
        'propietario',
        esc.A.id,
        filaAsistenciaValida(
          {
            alumnoId: alumno.alumnoId,
            matriculaId: alumno.matriculaId,
            claseId: esc.c1.id,
            usuarioId: esc.secretaria.id,
          },
          {
            tipo: 'FUERA_HORARIO',
            fecha: LUNES,
            llegada_en: enLima(LUNES, '17:02'),
            registrado_en: enLima(LUNES, '17:02'),
          },
        ),
      );

      await tarea('20:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    it.each<[string, string, (esc: Escenario035) => [string, unknown[]]]>([
      [
        'el titular está inactivo',
        'usuarios',
        (esc) => [`UPDATE usuarios SET estado = 'INACTIVO' WHERE id = $1::uuid`, [esc.e1.id]],
      ],
      [
        'el titular se creó después de empezar',
        'usuarios',
        (esc) => [
          `UPDATE usuarios SET creado_en = TIMESTAMPTZ '2027-03-08 17:01:00-05' WHERE id = $1::uuid`,
          [esc.e1.id],
        ],
      ],
      [
        'la clase se creó después de empezar',
        'clases',
        (esc) => [
          `UPDATE clases SET creado_en = TIMESTAMPTZ '2027-03-08 17:01:00-05' WHERE id = $1::uuid`,
          [esc.c1.id],
        ],
      ],
      [
        'la clase está inactiva',
        'clases',
        (esc) => [`UPDATE clases SET activo = false WHERE id = $1::uuid`, [esc.c1.id]],
      ],
    ])('no hay falta si %s', async (_nombre, _tabla, cambio) => {
      const esc = await preparar({ horas: ['17:00'] });
      const [consulta, parametros] = cambio(esc);
      await sql(esc, consulta, parametros);

      await tarea('20:00');

      expect(await faltas(esc.A.id)).toEqual([]);
    });

    it('una recuperación de un cierre es una sesión: se marca y, sin marca, deja falta con su fecha y hora', async () => {
      const esc = await preparar({ horas: ['17:00'] });
      const cierre = await sembrarCierre(esc, LUNES);
      await sembrarRecuperacion(esc, cierre, esc.c1, SABADO, '10:00');

      await tarea('20:00');
      expect(await faltas(esc.A.id)).toEqual([]);
      await tarea('10:59:59.999', SABADO);
      expect(await faltas(esc.A.id)).toEqual([]);
      await tarea('11:00', SABADO);

      const [falta] = await faltas(esc.A.id);
      expect(falta).toMatchObject({ clase_id: esc.c1.id, fecha: SABADO, hora_inicio: '10:00', hora_fin: '11:00' });
    });

    it('en la recuperación se marca desde 30 minutos antes de su hora', async () => {
      const esc = await preparar({ horas: ['17:00'] });
      const cierre = await sembrarCierre(esc, LUNES);
      await sembrarRecuperacion(esc, cierre, esc.c1, SABADO, '10:00');

      const marcada = resultado(await leer(ctx, alas(ctx, esc, '09:35', SABADO).secretaria, esc.qr.e1));

      expect(marcada.clase).toMatchObject({ id: esc.c1.id, horaInicio: '10:00', horaFin: '11:00' });
      expect(marcada.asistencia).toMatchObject({ fecha: SABADO, estadoLlegada: 'PUNTUAL' });
    });

    it('clase reasignada sin que nadie marcara: vale el nuevo', async () => {
      const esc = await preparar({ horas: ['17:00'] });
      const patch = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: alas(ctx, esc, '16:00').admin,
        cuerpo: { entrenadorId: esc.e2.id },
      });
      expect(patch.status, patch.texto).toBe(200);

      await tarea('18:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e2 ${LUNES} 17:00`]);
    });

    it('clase reasignada mientras se dicta: sigue siendo de quien ya marcó', async () => {
      const esc = await preparar({ horas: ['17:00'] });
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      const patch = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: alas(ctx, esc, '17:10').admin,
        cuerpo: { entrenadorId: esc.e2.id },
      });
      expect(patch.status, patch.texto).toBe(200);

      rechazo(await leer(ctx, alas(ctx, esc, '17:20').secretaria, esc.qr.e2), 'SIN_CLASE_AHORA');
      await tarea('18:00');

      expect(await faltas(esc.A.id)).toEqual([]);
      expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
    });
  });

  describe('criterio 18: la falta no se borra y se lee con lo registrado', () => {
    async function estadoDeC1(esc: Escenario035): Promise<string | undefined> {
      const respuesta = await elDia(ctx, alas(ctx, esc, '10:00', MARTES).secretaria, `?fecha=${LUNES}`);
      expect(respuesta.status, respuesta.texto).toBe(200);
      const sesiones = respuesta.body?.['sesiones'] as { clase: { id: string }; estado: string }[];
      return sesiones.find((sesion) => sesion.clase.id === esc.c1.id)?.estado;
    }

    const alDiaSiguiente = (esc: Escenario035, sobre: { entrenadorId?: string; reemplazo?: boolean } = {}) =>
      manual(ctx, alas(ctx, esc, '09:00', MARTES).secretaria, {
        entrenadorId: esc.e1.id,
        claseId: esc.c1.id,
        horaLlegada: '17:05',
        ...sobre,
      });

    it.each([
      ['del titular', 'REGISTRADA'],
      ['de un reemplazo', 'REEMPLAZADA'],
    ])(
      'con la asistencia %s la sesión se lee %s, la fila de la falta sigue, y al anularla vuelve a ser FALTA',
      async (quien, estado) => {
        const esc = await preparar({ horas: ['17:00'] });
        await tarea('18:00');
        expect(await estadoDeC1(esc)).toBe('FALTA');
        const antes = JSON.stringify(await faltas(esc.A.id));

        const marcada = resultado(
          await alDiaSiguiente(esc, quien === 'de un reemplazo' ? { entrenadorId: esc.e2.id, reemplazo: true } : {}),
        );

        expect(await estadoDeC1(esc)).toBe(estado);
        expect(JSON.stringify(await faltas(esc.A.id))).toBe(antes);
        expect((await anular(ctx, alas(ctx, esc, '09:10', MARTES).secretaria, marcada.asistencia.id)).status).toBe(200);
        expect(await estadoDeC1(esc)).toBe('FALTA');
        expect(JSON.stringify(await faltas(esc.A.id))).toBe(antes);
      },
    );

    const patch = async (esc: Escenario035, hora: string, claseId: string, cuerpo: Record<string, unknown>) => {
      const respuesta = await ctx.http.enviar('PATCH', `/api/clases/${claseId}`, {
        cookie: alas(ctx, esc, hora).admin,
        cuerpo,
      });
      expect(respuesta.status, respuesta.texto).toBe(200);
    };
    const desactivar = async (esc: Escenario035, hora: string) => {
      const respuesta = await ctx.http.post(
        `/api/usuarios/${esc.e1.id}/desactivar`,
        {},
        { cookie: alas(ctx, esc, hora).admin },
      );
      expect(respuesta.status, respuesta.texto).toBe(200);
    };

    it('cambiar el entrenador de una clase terminada: antes se registra la falta de quien la tenía', async () => {
      const esc = await preparar();

      await patch(esc, '18:05', esc.c1.id, { entrenadorId: esc.e2.id });

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      expect(await faltas(esc.B.id), 'solo lo de esa academia').toEqual([]);
      await tarea('20:00');
      expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
    });

    it('con la marca ya hecha, antes del cambio se guarda la seguida de quien la dictó', async () => {
      const esc = await preparar();
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));

      await patch(esc, '19:05', esc.c2.id, { entrenadorId: esc.e2.id });

      expect(await resumenDeValidas(esc)).toEqual([
        `e1 ${LUNES} 17:00 TITULAR PUNTUAL`,
        `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
      ]);
    });

    it.each([
      ['desactivar la clase', { activo: false }],
      ['quitarle la vigencia del mes', { vigenciaFin: '2027-02' }],
    ])('%s después de terminada no le quita la falta', async (_nombre, cuerpo) => {
      // Con mensualidades `FINALIZADA` la clase tiene alumnos (P-4) y se puede desactivar (004, DR-5).
      const esc = await preparar({ horas: ['17:00'], conAlumnos: false });
      await sembrarAlumno(esc, [esc.c1.id], { estado: 'FINALIZADA' });

      await patch(esc, '18:05', esc.c1.id, cuerpo);

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      await tarea('20:00');
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    it('desactivar al entrenador: antes se registra lo terminado, y lo que falta por terminar no le da falta', async () => {
      const esc = await preparar();

      await desactivar(esc, '18:05');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      await tarea('20:00');
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    it('desactivar al entrenador que marcó: se guardan las seguidas ya terminadas', async () => {
      const esc = await preparar();
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));

      await desactivar(esc, '20:05');

      expect((await asistencias(esc.A.id)).map((f) => f.hora_inicio)).toEqual(['17:00', '18:00', '19:00']);
      expect(await faltas(esc.A.id)).toEqual([]);
    });
  });
});
