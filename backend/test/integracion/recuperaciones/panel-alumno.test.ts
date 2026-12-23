// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreComoDueno,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaCompleta } from '../../utilidades/escenario-clases-particulares';
import { FORMATO_UUID, pedirCrudo, type RespuestaCruda } from '../../utilidades/escenario-panel';
import {
  hora,
  prepararEscenarioDe017b,
  RUTA_MIS_CIERRES,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
  sembrarRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';
import { en } from '../../utilidades/escenario-asistencia';
import { ejecutarComo } from '../../utilidades/base-datos';

// Criterio 36 (crítico, HU-41, D-14, RN-29): `GET /api/mi-panel/cierres`, con `@Permiso('VER_CARNET')` y alcance `PROPIO` (como `GET /api/mi-panel`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403), responde `{ hoy, cierres }`: cada ocurrencia cerrada de un cierre vigente con `fecha` desde el primer día del mes en curso, incluida en sus matrículas `VIGENTE` del mes en curso o del siguiente, con `fecha`, `todoElDia`, `horaInicio`, `horaFin`, `motivo`, `detalle`,
// `clase { diaSemana, horaInicio, horaFin, nivel }` y `recuperacion` (`{ fecha, horaInicio, horaFin }` o `null`), por fecha y hora. Sin ids. El alumno sale de la sesión: `?alumnoId=` y los agregados del criterio 2 de 011 no cambian nada; un hermano no ve los del otro. Solo lectura; `Cache-Control: no-store`.
// Lecturas estrictas elegidas: (1) el alumno es el de diciembre de 2026 (matrícula del 1 al 31/12) con la clase del lunes de las 19:00; el cierre es el del lunes 7/12 de 19:00 a 20:00 (`MANTENIMIENTO`, con detalle) y la recuperación, la del sábado 12/12 de 19:00 a 20:00; el reloj va en el miércoles 9/12 a las 10:00 (el cierre ya pasó pero es de este mes); (2) los elementos se ordenan por fecha y, a igual fecha, por la hora de la clase; (3) «sin ids» es que el texto no trae ningún UUID; (4)
// los métodos de escritura sobre la ruta no responden 2xx ni 5xx; (5) la sesión del alumno se firma para el instante de cada caso.

const HOY = enLima('2026-12-09', '10:00');
const CLAVES = ['cierres', 'hoy'];
const CLAVES_DEL_ELEMENTO = [
  'clase',
  'detalle',
  'fecha',
  'horaFin',
  'horaInicio',
  'motivo',
  'recuperacion',
  'todoElDia',
];
const CLAVES_DE_LA_CLASE = ['diaSemana', 'horaFin', 'horaInicio', 'nivel'];
const CLAVES_DE_LA_RECUPERACION_DEL_ALUMNO = ['fecha', 'horaFin', 'horaInicio'];

interface ElementoApi {
  fecha: string;
  todoElDia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
  motivo: string;
  detalle: string | null;
  clase: { diaSemana: number; horaInicio: string; horaFin: string; nivel: string };
  recuperacion: { fecha: string; horaInicio: string; horaFin: string } | null;
}

describe('los cierres y recuperaciones que ve el alumno (criterio 36)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let alumno: AlumnoDeAsistencia;
  let cierreId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    ctx.reloj.fijar(HOY);
    cierreId = (
      await sembrarCierreConRecuperacion(esc, {
        cierre: {
          fecha: LUNES_7_DIC,
          horaInicio: '19:00',
          horaFin: '20:00',
          motivo: 'MANTENIMIENTO',
          detalle: 'Revisión de la bomba',
        },
      })
    ).cierre.id;
    alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    ctx.reloj.fijar(HOY);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (quien: Pick<AlumnoDeAsistencia, 'usuarioId' | 'academiaId'> = alumno, consulta = '') => {
    ctx.reloj.fijar(HOY);
    return pedirCrudo(ctx.app, 'GET', `${RUTA_MIS_CIERRES}${consulta}`, { cookie: cookieDelAlumnoEn(quien, HOY) });
  };
  const elementosDe = (respuesta: RespuestaCruda): ElementoApi[] => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as unknown as { cierres: ElementoApi[] }).cierres;
  };

  it('responde { hoy, cierres } con la ocurrencia cerrada y su recuperación, con las claves exactas y sin ids', async () => {
    const respuesta = await pedir();

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES);
    expect(respuesta.body?.['hoy']).toBe('2026-12-09');
    const [elemento, ...resto] = elementosDe(respuesta);
    expect(resto).toEqual([]);
    expect(Object.keys(elemento ?? {}).sort()).toEqual(CLAVES_DEL_ELEMENTO);
    expect(elemento).toMatchObject({
      fecha: LUNES_7_DIC,
      todoElDia: false,
      motivo: 'MANTENIMIENTO',
      detalle: 'Revisión de la bomba',
    });
    expect(elemento?.horaInicio).toMatch(hora('19:00'));
    expect(elemento?.horaFin).toMatch(hora('20:00'));
    expect(Object.keys(elemento?.clase ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE);
    expect(elemento?.clase).toMatchObject({ diaSemana: 1 });
    expect(elemento?.clase.horaInicio).toMatch(hora('19:00'));
    expect(elemento?.clase.horaFin).toMatch(hora('20:00'));
    expect(typeof elemento?.clase.nivel).toBe('string');
    expect(Object.keys(elemento?.recuperacion ?? {}).sort()).toEqual(CLAVES_DE_LA_RECUPERACION_DEL_ALUMNO);
    expect(elemento?.recuperacion).toMatchObject({ fecha: SABADO_12_DIC });
    expect(elemento?.recuperacion?.horaInicio).toMatch(hora('19:00'));
    expect(elemento?.recuperacion?.horaFin).toMatch(hora('20:00'));
    expect(respuesta.texto).not.toMatch(FORMATO_UUID);
    for (const privado of [alumno.alumnoId, cierreId, esc.lunes19.id, alumno.dni, alumno.token]) {
      expect(respuesta.texto).not.toContain(privado);
    }
    expect(String(respuesta.headers['cache-control'])).toContain('no-store');
  });

  it('un cierre sin recuperación sale con recuperacion null; uno de todo el día, con todoElDia true y sin horas', async () => {
    const sinRecuperacion = await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true });
    expect(sinRecuperacion.id).toBeTruthy();

    const elementos = elementosDe(await pedir());

    expect(elementos.map((elemento) => elemento.fecha)).toEqual([LUNES_7_DIC, '2026-12-14']);
    expect(elementos[1]).toMatchObject({ todoElDia: true, horaInicio: null, horaFin: null, recuperacion: null });
  });

  it('con dos clases afectadas el mismo día salen por fecha y, a igual fecha, por la hora de la clase', async () => {
    const dos = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id, esc.e.lunes.id] });
    await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true });
    await sembrarCierre(esc, { fecha: '2026-12-21', todoElDia: true });

    const elementos = elementosDe(await pedir(dos));

    expect(elementos.map((elemento) => [elemento.fecha, elemento.clase.horaInicio.slice(0, 5)])).toEqual([
      [LUNES_7_DIC, '19:00'],
      ['2026-12-14', '18:00'],
      ['2026-12-14', '19:00'],
      ['2026-12-21', '18:00'],
      ['2026-12-21', '19:00'],
    ]);
  });

  describe('qué ocurrencias aparecen', () => {
    it('solo las de sus clases: un alumno de otra clase no ve ningún cierre', async () => {
      const deOtraClase = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.martes08.id] });

      expect(elementosDe(await pedir(deOtraClase))).toEqual([]);
    });

    it('el cierre anulado, el de otra academia y el que no se cruza con su clase no aparecen', async () => {
      await anularCierreComoDueno(esc.e.A.id, cierreId);
      await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true, estado: 'ANULADO' });
      await sembrarCierre(esc, { academia: 'B', fecha: '2026-12-14', todoElDia: true });
      await sembrarCierre(esc, { fecha: '2026-12-14', horaInicio: '08:00', horaFin: '12:00' });

      expect(elementosDe(await pedir())).toEqual([]);
    });

    it('si el alumno entró a la clase después de la ocurrencia cerrada (agregada_en), no la ve', async () => {
      await ejecutarComo(
        'propietario',
        'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
        [esc.e.A.id, alumno.matriculaId, enLima(LUNES_7_DIC, '19:30')],
        { academiaId: esc.e.A.id },
      );

      expect(elementosDe(await pedir())).toEqual([]);
    });

    it('un cierre de un mes que su matrícula no cubre (enero) no aparece', async () => {
      await sembrarCierre(esc, { fecha: '2027-01-04', todoElDia: true });

      const elementos = elementosDe(await pedir());

      expect(elementos.map((elemento) => elemento.fecha)).toEqual([LUNES_7_DIC]);
    });

    it('la recuperación de otra clase del alumno no se mezcla con la de esta', async () => {
      const dos = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id, esc.e.lunes.id] });
      const cierre = await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true });
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.e.lunes.id,
        fecha: '2026-12-19',
        horaInicio: '10:00',
      });

      const elementos = elementosDe(await pedir(dos));

      const del14 = elementos.filter((elemento) => elemento.fecha === '2026-12-14');
      expect(
        del14.map((elemento) => [elemento.clase.horaInicio.slice(0, 5), elemento.recuperacion?.fecha ?? null]),
      ).toEqual([
        ['18:00', '2026-12-19'],
        ['19:00', null],
      ]);
    });
  });

  describe('solo el alumno de la sesión', () => {
    it('?alumnoId= de otro alumno no cambia nada, y un hermano no ve los del otro', async () => {
      const hermano = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.martes08.id] });
      const martes = await sembrarCierre(esc, { fecha: '2026-12-08', todoElDia: true });
      expect(martes.id).toBeTruthy();

      const sinParametro = await pedir();
      const conParametro = await pedir(alumno, `?alumnoId=${hermano.alumnoId}`);
      const delHermano = await pedir(hermano, `?alumnoId=${alumno.alumnoId}`);

      expect(conParametro.texto).toBe(sinParametro.texto);
      expect(elementosDe(sinParametro).map((elemento) => elemento.fecha)).toEqual([LUNES_7_DIC]);
      expect(elementosDe(delHermano).map((elemento) => [elemento.fecha, elemento.clase.diaSemana])).toEqual([
        ['2026-12-08', 2],
      ]);
    });

    it('un alumno de B ve solo lo de B', async () => {
      await sembrarCierreConRecuperacion(esc, {
        claseId: esc.lunes19B.id,
        cierre: { academia: 'B', fecha: '2026-12-14', horaInicio: '19:00', horaFin: '20:00' },
        recuperacion: { fecha: '2026-12-19' },
      });
      const deB = await crearAlumnoDeDiciembre(ctx, esc, { academia: 'B', claseIds: [esc.lunes19B.id] });

      const elementos = elementosDe(await pedir(deB));

      expect(elementos.map((elemento) => elemento.fecha)).toEqual(['2026-12-14']);
      expect(elementos[0]?.recuperacion?.fecha).toBe('2026-12-19');
    });
  });

  describe('permisos y solo lectura', () => {
    it('sin sesión responde 401', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_CIERRES);

      expect(respuesta.status).toBe(401);
    });

    it.each(['admin', 'secretaria', 'entrenador'] as const)(
      'la sesión del rol %s responde 403 y no ve ningún cierre',
      async (quien) => {
        const cookie = en(ctx, esc, HOY)[quien];

        const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_CIERRES, { cookie });

        expect(respuesta.status).toBe(403);
        expect(respuesta.texto).not.toContain('MANTENIMIENTO');
      },
    );

    it('la secretaria de otra academia tampoco entra: 403', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_CIERRES, { cookie: en(ctx, esc, HOY).secretariaB });

      expect(respuesta.status).toBe(403);
    });

    it('los métodos de escritura no responden 2xx ni 5xx, y la consulta no cambia nada', async () => {
      const antes = await instantaneaCompleta(ctx, esc);

      const respuestas = [];
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        respuestas.push(
          await pedirCrudo(ctx.app, metodo, RUTA_MIS_CIERRES, {
            cookie: cookieDelAlumnoEn(alumno, HOY),
            cuerpo: { fecha: '2026-12-20' },
          }),
        );
      }
      await pedir();

      for (const respuesta of respuestas) {
        expect(respuesta.status, `${respuesta.status} ${respuesta.texto.slice(0, 100)}`).toBeGreaterThanOrEqual(400);
        expect(respuesta.status).toBeLessThan(500);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });
});
