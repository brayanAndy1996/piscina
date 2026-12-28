// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCambioDeNivel, rutaCambioDeNivel } from '../../utilidades/escenario-cambio-nivel';
import { MOTIVO_POR_DEFECTO as MOTIVO_DE_HORARIO, rutaHorario } from '../../utilidades/escenario-horario';
import {
  alas,
  type Alumno035,
  anular,
  type Clase,
  crearClase,
  elDia,
  enLima,
  type Escenario035,
  faltas,
  instantanea,
  leer,
  LUNES,
  LUNES_SIGUIENTE,
  manual,
  MARTES,
  PREFIJO,
  prepararEscenario,
  regenerar,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  sembrarAlumno,
  sembrarCierre,
  sembrarRecuperacion,
  validas,
  vuelta,
  ZONAS,
} from './utilidades';

// Ronda 2 adversarial de la 035a (specs/035-asistencia-entrenadores/rondas.md).
// Criterio 18, e) (R2-2: el alumno que pasó después a ese nivel o a esa hora), f) (R2-1: reactivar vale desde que se hace), g) (R2-3: un entrenador desactivado no
// recibe seguidas) y h) (dos sesiones a la misma hora). Criterio 3 (R2-9): un motivo con el prefijo `AQE1:` se rechaza.

interface SesionDelDia {
  clase: { id: string };
  estado: string;
}

const ZONA_ORIGINAL = process.env['TZ'];
const restaurarZona = (): void => {
  if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ZONA_ORIGINAL;
};

async function enZona(zona: string, prueba: () => Promise<void>): Promise<void> {
  process.env['TZ'] = zona;
  try {
    await prueba();
  } finally {
    restaurarZona();
  }
}

async function cambiarEstadoDe(
  ctx: AppCarnet,
  esc: Escenario035,
  accion: 'desactivar' | 'reactivar',
  usuarioId: string,
  hora: string,
  fecha = LUNES,
): Promise<void> {
  const cookie = alas(ctx, esc, hora, fecha).admin;
  const respuesta = await ctx.http.post(`/api/usuarios/${usuarioId}/${accion}`, {}, { cookie });
  expect(respuesta.status, respuesta.texto).toBe(200);
}

const desactivarE1 = (ctx: AppCarnet, esc: Escenario035, hora: string, fecha = LUNES) =>
  cambiarEstadoDe(ctx, esc, 'desactivar', esc.e1.id, hora, fecha);
const reactivarE1 = (ctx: AppCarnet, esc: Escenario035, hora: string, fecha = LUNES) =>
  cambiarEstadoDe(ctx, esc, 'reactivar', esc.e1.id, hora, fecha);

const tarea = (ctx: AppCarnet, hora: string, fecha = LUNES) => vuelta(ctx, enLima(fecha, hora));

/** Las faltas de una sola fecha, como texto `entrenador fecha hora`. */
const faltasDel = async (esc: Escenario035, fecha: string) =>
  (await resumenDeFaltas(esc)).filter((falta) => falta.includes(fecha));

describe('035a, ronda 2: reactivar, desactivar, niveles y sesiones a la misma hora (criterio 18, e a h)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const soloC1 = () => prepararEscenario(ctx, { horas: ['17:00'] });

  describe('f) y R2-1: reactivar a un entrenador vale desde que se hace', () => {
    it.each<[string, string, string]>([
      ['el mismo lunes a las 18:30', '18:30', LUNES],
      ['el martes a las 09:00', '09:00', MARTES],
    ])(
      'desactivado el lunes a las 10:00 y reactivado %s: sin falta del lunes, ni ese día ni el martes',
      async (_nombre, hora, fecha) => {
        const esc = await soloC1();
        await desactivarE1(ctx, esc, '10:00');
        await tarea(ctx, '18:05');
        expect(await resumenDeFaltas(esc)).toEqual([]);

        await reactivarE1(ctx, esc, hora, fecha);
        await tarea(ctx, '18:35');
        await tarea(ctx, '09:05', MARTES);

        expect(await resumenDeFaltas(esc)).toEqual([]);
        expect(await resumenDeValidas(esc)).toEqual([]);
      },
    );

    it('reactivado a las 18:30: sin falta de las clases ya empezadas (17:00 y 18:00) y con la de la que empieza después', async () => {
      const esc = await prepararEscenario(ctx);
      await desactivarE1(ctx, esc, '10:00');

      await reactivarE1(ctx, esc, '18:30');
      await tarea(ctx, '19:05');
      await tarea(ctx, '20:05');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 19:00`]);
      expect(await resumenDeValidas(esc)).toEqual([]);
    });

    it('reactivado con la clase en curso (17:30) y sin marcar: sin falta de esa; las que empiezan después, sí', async () => {
      const esc = await prepararEscenario(ctx);
      await desactivarE1(ctx, esc, '10:00');

      await reactivarE1(ctx, esc, '17:30');
      await tarea(ctx, '18:05');
      await tarea(ctx, '19:05');
      await tarea(ctx, '20:05');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`, `e1 ${LUNES} 19:00`]);
    });

    it('control: reactivado con la clase en curso (17:30), puede marcarla', async () => {
      const esc = await soloC1();
      await desactivarE1(ctx, esc, '10:00');
      await reactivarE1(ctx, esc, '17:30');

      const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:40').secretaria, esc.qr.e1));
      await tarea(ctx, '18:05');

      expect(marcada.clase.id).toBe(esc.c1.id);
      expect(marcada.asistencia).toMatchObject({ tipo: 'TITULAR', estadoLlegada: 'TARDE' });
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    it('reactivado a las 18:30 el que había marcado a las 17:05: sin seguida ni falta en la clase de las 18:00', async () => {
      const esc = await prepararEscenario(ctx);
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      await desactivarE1(ctx, esc, '17:30');

      await reactivarE1(ctx, esc, '18:30');
      await tarea(ctx, '19:05');

      expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    describe.each(ZONAS)('en el borde del inicio, con el proceso en TZ=%s', (zona) => {
      it.each<[string, string, string[]]>([
        ['control: ', '16:59:59.999', [`e1 ${LUNES} 17:00`]],
        ['', '17:00:00.000', []],
      ])('%sreactivado a las %s sin venir: faltas %j', async (_etiqueta, hora, esperadas) => {
        await enZona(zona, async () => {
          const esc = await soloC1();
          await desactivarE1(ctx, esc, '10:00');

          await reactivarE1(ctx, esc, hora);
          await tarea(ctx, '18:05');

          expect(await resumenDeFaltas(esc)).toEqual(esperadas);
        });
      });
    });

    it('control: la falta guardada antes de la baja no cambia y la semana siguiente hay faltas normales', async () => {
      const esc = await soloC1();
      await desactivarE1(ctx, esc, '18:30');
      const antes = await faltas(esc.A.id);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);

      await reactivarE1(ctx, esc, '09:00', MARTES);
      await tarea(ctx, '09:05', MARTES);
      expect(await faltas(esc.A.id), 'la misma fila, sin cambios ni otra').toEqual(antes);

      await tarea(ctx, '18:05', LUNES_SIGUIENTE);
      expect(await faltasDel(esc, LUNES_SIGUIENTE)).toEqual([`e1 ${LUNES_SIGUIENTE} 17:00`]);
    });

    it('control: reactivar al titular no quita la falta de otro ni el reemplazo que lo cubrió', async () => {
      const esc = await soloC1();
      const deLas19 = await crearClase(esc.A.id, esc.e2.id, '19:00', { nivel: 'AVANZADO' });
      const delMartes = await crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'INTERMEDIO', dia: 2 });
      await sembrarAlumno(esc, [deLas19.id, delMartes.id]);
      await desactivarE1(ctx, esc, '10:00');
      resultado(
        await manual(ctx, alas(ctx, esc, '17:05').secretaria, {
          entrenadorId: esc.e2.id,
          claseId: esc.c1.id,
          reemplazo: true,
          motivo: 'Cubre',
        }),
      );

      await reactivarE1(ctx, esc, '18:30');
      await tarea(ctx, '20:05');
      await tarea(ctx, '18:05', MARTES);

      expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`]);
      expect((await resumenDeFaltas(esc)).filter((falta) => falta.startsWith('e2 '))).toEqual([
        `e2 ${LUNES} 19:00`,
        `e2 ${MARTES} 17:00`,
      ]);
    });
  });

  describe('g) y R2-3: un entrenador desactivado no recibe seguidas de las sesiones que empezaron después de su baja', () => {
    const C1_DE_E1 = `e1 ${LUNES} 17:00 TITULAR PUNTUAL`;
    const C2_DE_E1 = `e1 ${LUNES} 18:00 TITULAR PUNTUAL`;

    /** E1 marca c1 a las 17:05 (vale hasta las 20:00) y lo desactivan a `hora`. */
    async function marcadoYDeBaja(hora: string): Promise<Escenario035> {
      const esc = await prepararEscenario(ctx);
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      await desactivarE1(ctx, esc, hora);
      return esc;
    }

    const porE2 = (esc: Escenario035, clase: Clase, horaLlegada?: string) => ({
      entrenadorId: esc.e2.id,
      claseId: clase.id,
      reemplazo: true,
      motivo: 'Cubre',
      horaLlegada,
    });

    it('baja a las 17:30: c1 es suya; c2 y c3 quedan sin asistencia ni falta suya', async () => {
      const esc = await marcadoYDeBaja('17:30');

      await tarea(ctx, '18:05');
      const dia = await elDia(ctx, alas(ctx, esc, '18:05').secretaria);
      const c2 = (dia.body?.['sesiones'] as SesionDelDia[]).find((sesion) => sesion.clase.id === esc.c2.id);
      await tarea(ctx, '19:05');
      await tarea(ctx, '20:05');

      expect(c2?.estado, 'la clase en curso no está cubierta por su marca').not.toBe('SEGUIDA');
      expect(await resumenDeValidas(esc)).toEqual([C1_DE_E1]);
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    it.each<[string, string | undefined]>([
      ['con la clase en curso', undefined],
      ['con la clase terminada y la tarea ya corrida', '18:05'],
    ])('baja a las 17:30: E2 se registra como reemplazo en c2 %s, sin anular nada', async (_nombre, horaLlegada) => {
      const esc = await marcadoYDeBaja('17:30');
      const hora = horaLlegada === undefined ? '18:05' : '19:05';
      if (horaLlegada !== undefined) await tarea(ctx, hora);

      const registrada = resultado(await manual(ctx, alas(ctx, esc, hora).secretaria, porE2(esc, esc.c2, horaLlegada)));
      await tarea(ctx, '20:05');

      expect(registrada.asistencia.tipo).toBe('REEMPLAZO');
      expect(await resumenDeValidas(esc)).toEqual([C1_DE_E1, `e2 ${LUNES} 18:00 REEMPLAZO -`]);
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    it('baja a las 18:30: c2 sigue suya y c3 no; E2 se registra en c3 sin anular nada', async () => {
      const esc = await marcadoYDeBaja('18:30');
      await tarea(ctx, '19:05');
      await tarea(ctx, '20:05');
      expect(await resumenDeValidas(esc)).toEqual([C1_DE_E1, C2_DE_E1]);
      expect(await resumenDeFaltas(esc)).toEqual([]);

      resultado(await manual(ctx, alas(ctx, esc, '20:10').secretaria, porE2(esc, esc.c3, '19:05')));

      expect(await resumenDeValidas(esc)).toEqual([C1_DE_E1, C2_DE_E1, `e2 ${LUNES} 19:00 REEMPLAZO -`]);
    });

    describe.each(ZONAS)('en el borde del inicio de c2, con el proceso en TZ=%s', (zona) => {
      it.each<[string, string[]]>([
        ['17:59:59.999', [C1_DE_E1]],
        ['18:00:00.000', [C1_DE_E1, C2_DE_E1]],
      ])('baja a las %s: asistencias %j y ninguna falta', async (hora, esperadas) => {
        await enZona(zona, async () => {
          const esc = await marcadoYDeBaja(hora);

          await tarea(ctx, '19:05');
          await tarea(ctx, '20:05');

          expect(await resumenDeValidas(esc)).toEqual(esperadas);
          expect(await resumenDeFaltas(esc)).toEqual([]);
        });
      });
    });
  });

  describe('e) y R2-2: un alumno que pasó después a ese nivel o a esa hora no trae una falta hacia atrás', () => {
    const DIAS = [1, 3, 5] as const;

    interface Niveles {
      esc: Escenario035;
      alumno: Alumno035;
    }

    /**
     * Lunes, miércoles y viernes: BASICO de E1 a las 17:00 y a las 19:00, e INTERMEDIO de E2 a las 17:00. Un solo alumno BASICO con la mensualidad de marzo, en las
     * clases de `horaDelAlumno`.
     */
    async function conUnAlumno(horaDelAlumno: '17:00' | '19:00'): Promise<Niveles> {
      const esc = await prepararEscenario(ctx, { horas: [], conAlumnos: false });
      const delAlumno: string[] = [];
      for (const dia of DIAS) {
        const basico17 = await crearClase(esc.A.id, esc.e1.id, '17:00', { dia });
        const basico19 = await crearClase(esc.A.id, esc.e1.id, '19:00', { dia });
        await crearClase(esc.A.id, esc.e2.id, '17:00', { dia, nivel: 'INTERMEDIO' });
        delAlumno.push(horaDelAlumno === '17:00' ? basico17.id : basico19.id);
      }
      return { esc, alumno: await sembrarAlumno(esc, delAlumno) };
    }

    const a = (hora: string) => DIAS.map((diaSemana) => ({ diaSemana, horaInicio: hora }));

    async function pasarAIntermedio({ esc, alumno }: Niveles, hora: string, fecha: string): Promise<void> {
      const respuesta = await ctx.http.post(
        rutaCambioDeNivel(alumno.alumnoId),
        cuerpoCambioDeNivel({ horario: { matriculaId: alumno.matriculaId, horario: a('17:00') } }),
        { cookie: alas(ctx, esc, hora, fecha).secretaria },
      );
      expect(respuesta.status, respuesta.texto).toBe(200);
    }

    async function pasarALas17({ esc, alumno }: Niveles, hora: string, fecha: string): Promise<void> {
      const respuesta = await ctx.http.post(
        rutaHorario(alumno.matriculaId),
        { horario: a('17:00'), motivo: MOTIVO_DE_HORARIO },
        { cookie: alas(ctx, esc, hora, fecha).secretaria },
      );
      expect(respuesta.status, respuesta.texto).toBe(200);
    }

    const DESPUES = [
      ['con la clase en curso', '17:30', LUNES],
      ['al día siguiente', '09:00', MARTES],
    ] as const;

    /** La tarea del lunes si el cambio es posterior, el cambio, y las vueltas que podrían poner la falta hacia atrás. */
    async function cambiarYCorrer(cambio: () => Promise<void>, fecha: string): Promise<void> {
      if (fecha === MARTES) await tarea(ctx, '20:05');
      await cambio();
      if (fecha === LUNES) await tarea(ctx, '20:05');
      await tarea(ctx, '09:05', MARTES);
    }

    describe.each(DESPUES)('el cambio %s', (_momento, hora, fecha) => {
      it('de nivel, a la misma hora: sin falta para la clase del nivel nuevo, y la semana siguiente sí', async () => {
        const niveles = await conUnAlumno('17:00');
        const { esc } = niveles;
        resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));

        await cambiarYCorrer(() => pasarAIntermedio(niveles, hora, fecha), fecha);

        expect(await resumenDeFaltas(esc)).toEqual([]);
        await tarea(ctx, '18:05', LUNES_SIGUIENTE);
        expect(await faltasDel(esc, LUNES_SIGUIENTE)).toEqual([`e2 ${LUNES_SIGUIENTE} 17:00`]);
      });

      it('de nivel con una hora agregada (de las 19:00 a las 17:00): sin falta hacia atrás', async () => {
        const niveles = await conUnAlumno('19:00');

        await cambiarYCorrer(() => pasarAIntermedio(niveles, hora, fecha), fecha);

        expect(await faltasDel(niveles.esc, LUNES)).not.toContain(`e2 ${LUNES} 17:00`);
        await tarea(ctx, '18:05', LUNES_SIGUIENTE);
        expect(await faltasDel(niveles.esc, LUNES_SIGUIENTE)).toEqual([`e2 ${LUNES_SIGUIENTE} 17:00`]);
      });

      it('solo de hora (de las 19:00 a las 17:00): sin falta hacia atrás', async () => {
        const niveles = await conUnAlumno('19:00');

        await cambiarYCorrer(() => pasarALas17(niveles, hora, fecha), fecha);

        expect(await faltasDel(niveles.esc, LUNES)).not.toContain(`e1 ${LUNES} 17:00`);
        await tarea(ctx, '18:05', LUNES_SIGUIENTE);
        expect(await faltasDel(niveles.esc, LUNES_SIGUIENTE)).toEqual([`e1 ${LUNES_SIGUIENTE} 17:00`]);
      });
    });

    it.each<[string, '17:00' | '19:00', (n: Niveles) => Promise<void>, string]>([
      ['de nivel, a la misma hora', '17:00', (n) => pasarAIntermedio(n, '16:00', LUNES), 'e2'],
      ['de nivel con una hora agregada', '19:00', (n) => pasarAIntermedio(n, '16:00', LUNES), 'e2'],
      ['solo de hora', '19:00', (n) => pasarALas17(n, '16:00', LUNES), 'e1'],
    ])('control: el cambio %s antes de empezar, con su falta', async (_nombre, horaDelAlumno, cambio, titular) => {
      const niveles = await conUnAlumno(horaDelAlumno);

      await cambio(niveles);
      await tarea(ctx, '20:05');

      expect(await resumenDeFaltas(niveles.esc)).toEqual([`${titular} ${LUNES} 17:00`]);
    });
  });

  describe('h): nadie tiene falta en una sesión si a esa misma hora tiene una asistencia válida en otra', () => {
    /**
     * E1 tiene c1 (lunes 17:00) y otra clase de los martes, cuyo martes 2/03 se cerró y se recupera el lunes 8/03 a las 17:00: dos sesiones suyas a la misma hora.
     */
    async function conDosALaVez(): Promise<{ esc: Escenario035; recuperada: Clase }> {
      const esc = await soloC1();
      const recuperada = await crearClase(esc.A.id, esc.e1.id, '17:00', { dia: 2, nivel: 'INTERMEDIO' });
      await sembrarAlumno(esc, [recuperada.id]);
      const cierre = await sembrarCierre(esc, '2027-03-02');
      await sembrarRecuperacion(esc, cierre, recuperada, LUNES, '17:00');
      return { esc, recuperada };
    }

    it.each(['por QR', 'a mano en la clase del lunes', 'a mano en la recuperación'])(
      'marca una (%s): sin falta en la otra',
      async (como) => {
        const { esc, recuperada } = await conDosALaVez();
        const cookie = alas(ctx, esc, '17:05').secretaria;
        const marcada = resultado(
          como === 'por QR'
            ? await leer(ctx, cookie, esc.qr.e1)
            : await manual(ctx, cookie, {
                entrenadorId: esc.e1.id,
                claseId: como === 'a mano en la recuperación' ? recuperada.id : esc.c1.id,
              }),
        );

        await tarea(ctx, '18:05');
        await tarea(ctx, '09:05', MARTES);

        expect((await validas(esc.A.id)).map((fila) => fila.id)).toEqual([marcada.asistencia.id]);
        expect(await resumenDeFaltas(esc)).toEqual([]);
      },
    );

    it('control: si no marca ninguna, tiene falta', async () => {
      const { esc } = await conDosALaVez();

      await tarea(ctx, '18:05');

      const resumen = await resumenDeFaltas(esc);
      expect(resumen.length).toBeGreaterThan(0);
      expect(new Set(resumen)).toEqual(new Set([`e1 ${LUNES} 17:00`]));
    });
  });

  describe('criterio 3 y R2-9: un motivo que contiene `AQE1:` se rechaza', () => {
    const motivos: [string, (esc: Escenario035) => string][] = [
      ['el contenido del QR', (esc) => esc.qr.e1],
      ['el QR dentro de una frase', (esc) => `La lectora escribió ${esc.qr.e1} aquí`],
      ['el QR de otro entrenador', (esc) => `Cubre ${esc.qr.e2}`],
      ['solo el prefijo', () => 'Leyó AQE1: y nada más'],
    ];

    const operaciones = ['registrar a mano', 'anular', 'cambiar el QR'] as const;

    describe.each(operaciones)('al %s', (operacion) => {
      it.each(motivos)('con %s: 400, sin escribir ni auditar', async (_nombre, motivo) => {
        const esc = await prepararEscenario(ctx);
        let asistenciaId = '';
        if (operacion === 'anular') {
          asistenciaId = resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1)).asistencia.id;
        }
        const cookie = alas(ctx, esc, '17:10').secretaria;
        const antes = await instantanea(esc);
        const texto = motivo(esc);

        const respuesta =
          operacion === 'registrar a mano'
            ? await manual(ctx, cookie, { entrenadorId: esc.e1.id, claseId: esc.c1.id, motivo: texto })
            : operacion === 'anular'
              ? await anular(ctx, cookie, asistenciaId, { motivo: texto })
              : await regenerar(ctx, cookie, esc.e1.id, { motivo: texto });

        expect(respuesta.status, respuesta.texto).toBe(400);
        for (const qr of [esc.qr.e1, esc.qr.e2]) expect(respuesta.texto).not.toContain(qr.slice(PREFIJO.length));
        expect(await instantanea(esc)).toBe(antes);
      });
    });
  });
});
