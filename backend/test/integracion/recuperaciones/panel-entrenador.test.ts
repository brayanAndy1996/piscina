// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, en, enLima } from '../../utilidades/escenario-asistencia';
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
  prepararEscenarioDe017b,
  RUTA_CIERRES_DEL_ENTRENADOR,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 37 (crítico, HU-41, RN-18): `GET /api/mi-horario/cierres`, con `@Permiso('VER_FICHA_ALUMNO')` y alcance `SUS_ALUMNOS` (`exigirAlcanceDelEntrenador`), responde `{ hoy, cierres }`: los cierres vigentes con `fecha` desde el primer día del mes en curso que afectan a clases suyas (por el `entrenador_id` actual), cada clase con su hora, nivel, número de alumnos afectados y su recuperación o `null`. Sin nombres de alumnos (los ve en su lista, 012). `?entrenadorId=` se ignora. `Cache-Control: no-store`.
// Lecturas estrictas elegidas: (1) los nombres de las claves de las clases (`clases`, `alumnos…`) no están en la especificación: la prueba busca, dentro de cada cierre, los objetos que traen `nivel` (la clase) y de cada uno lee `horaInicio`, `recuperacion` (obligatoria, `null` u objeto con `fecha` y `horaInicio`) y el único número cuya clave contiene «alumno»; (2) el cierre es el del lunes 7/12/2026 de todo el día: afecta a la clase de las 18:00 (1 alumno) y a la de las 19:00 (2 alumnos; el tercero entró a las 19:30) del
// entrenador de A, y solo la de las 19:00 tiene la recuperación del sábado 12/12 a las 10:00; un tercer alumno que entró a la clase después del cierre (`agregada_en`) no cuenta; (3) el reloj va en el miércoles 9/12 a las 10:00; (4) «sin nombres» es que el texto no trae nombres, apellidos, DNI, tokens ni ningún UUID; (5) un entrenador sin clases afectadas recibe `cierres: []`; (6) el alcance `SUS_ALUMNOS` es el de 012: `ADMIN`, `SECRETARIA` y `ALUMNO` reciben 403 y sin sesión, 401.

const HOY = enLima('2026-12-09', '10:00');

type Clase = Record<string, unknown>;

/** Los objetos con `nivel` que cuelgan de un cierre: sus clases, estén donde estén. */
function clasesDe(valor: unknown): Clase[] {
  if (Array.isArray(valor)) return valor.flatMap(clasesDe);
  if (valor !== null && typeof valor === 'object') {
    const objeto = valor as Clase;
    return 'nivel' in objeto ? [objeto] : Object.values(objeto).flatMap(clasesDe);
  }
  return [];
}

function alumnosDe(clase: Clase): number {
  const claves = Object.keys(clase).filter((clave) => /alumno/i.test(clave) && typeof clase[clave] === 'number');
  expect(claves, `la clase debe traer un número de alumnos afectados: ${JSON.stringify(clase)}`).toHaveLength(1);
  return clase[claves[0] as string] as number;
}

const horaDe = (clase: Clase): string => String(clase['horaInicio']).slice(0, 5);

describe('los cierres que ve el entrenador (criterio 37)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let alumnos: AlumnoDeAsistencia[];
  let cierreId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    const sembrado = await sembrarCierreConRecuperacion(esc, {
      cierre: { fecha: LUNES_7_DIC, todoElDia: true, motivo: 'FERIADO', detalle: 'Feriado local' },
      recuperacion: { fecha: SABADO_12_DIC, horaInicio: '10:00' },
    });
    cierreId = sembrado.cierre.id;
    const datos = (nombres: string) => ({ nombres, apellidos: `${nombres}Apellido Reservado` });
    alumnos = [
      await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...datos('Valeria') }),
      await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...datos('Camila') }),
      await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.e.lunes.id], ...datos('Renata') }),
    ];
    const tardio = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...datos('Tardia') });
    await ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [esc.e.A.id, tardio.matriculaId, enLima(LUNES_7_DIC, '19:30')],
      { academiaId: esc.e.A.id },
    );
    alumnos.push(tardio);
    ctx.reloj.fijar(HOY);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const delEntrenador = () => cookieDeUsuario(esc.e.entrenadorA, HOY);
  const pedir = (cookie: string | undefined = delEntrenador(), consulta = '') => {
    ctx.reloj.fijar(HOY);
    return pedirCrudo(ctx.app, 'GET', `${RUTA_CIERRES_DEL_ENTRENADOR}${consulta}`, { cookie });
  };
  const cierresDe = (respuesta: RespuestaCruda): Clase[] => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as unknown as { cierres: Clase[] }).cierres;
  };

  it('responde { hoy, cierres } con el cierre y sus dos clases: la hora, el nivel, los alumnos afectados y la recuperación o null', async () => {
    const respuesta = await pedir();

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['cierres', 'hoy']);
    expect(respuesta.body?.['hoy']).toBe('2026-12-09');
    const cierres = cierresDe(respuesta);
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({
      fecha: LUNES_7_DIC,
      todoElDia: true,
      motivo: 'FERIADO',
      detalle: 'Feriado local',
    });
    const clases = clasesDe(cierres[0]).sort((a, b) => horaDe(a).localeCompare(horaDe(b)));
    expect(clases.map(horaDe)).toEqual(['18:00', '19:00']);
    for (const clase of clases) {
      expect(typeof clase['nivel']).toBe('string');
      expect(clase, 'cada clase trae su recuperación (null si no la tiene)').toHaveProperty('recuperacion');
    }
    expect(clases.map(alumnosDe)).toEqual([1, 2]);
    expect(clases[0]?.['recuperacion']).toBeNull();
    expect(clases[1]?.['recuperacion']).toMatchObject({ fecha: SABADO_12_DIC });
    expect(String((clases[1]?.['recuperacion'] as Clase)['horaInicio']).slice(0, 5)).toBe('10:00');
    expect(String(respuesta.headers['cache-control'])).toContain('no-store');
  });

  it('no trae nombres de alumnos, DNI, tokens ni ids', async () => {
    const respuesta = await pedir();

    for (const alumno of alumnos) {
      expect(respuesta.texto).not.toContain(alumno.dni);
      expect(respuesta.texto).not.toContain(alumno.token);
      expect(respuesta.texto).not.toContain(alumno.alumnoId);
    }
    for (const nombre of ['Valeria', 'Camila', 'Renata', 'Apellido Reservado']) {
      expect(respuesta.texto).not.toContain(nombre);
    }
    expect(respuesta.texto).not.toMatch(FORMATO_UUID);
  });

  it('solo las clases suyas: otro entrenador sin clases afectadas recibe cierres []; al pasar la clase de las 19:00 a él, ve solo esa', async () => {
    const delOtro = cookieDeUsuario(esc.entrenadorA2, HOY);

    expect(cierresDe(await pedir(delOtro))).toEqual([]);

    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [esc.e.A.id, esc.lunes19.id, esc.entrenadorA2.id],
      { academiaId: esc.e.A.id },
    );
    const delNuevo = clasesDe(cierresDe(await pedir(delOtro)));
    const delAnterior = clasesDe(cierresDe(await pedir()));

    expect(delNuevo.map(horaDe)).toEqual(['19:00']);
    expect(delAnterior.map(horaDe)).toEqual(['18:00']);
  });

  it('el cierre anulado, el de otra academia y el que no cruza sus clases no aparecen', async () => {
    await anularCierreComoDueno(esc.e.A.id, cierreId);
    await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true, estado: 'ANULADO' });
    await sembrarCierre(esc, { academia: 'B', fecha: '2026-12-14', todoElDia: true });
    await sembrarCierre(esc, { fecha: '2026-12-15', horaInicio: '10:00', horaFin: '12:00' });

    expect(cierresDe(await pedir())).toEqual([]);
  });

  it('un cierre posterior se suma, en orden de fecha', async () => {
    await sembrarCierre(esc, { fecha: '2026-12-14', horaInicio: '19:00', horaFin: '20:00' });

    const cierres = cierresDe(await pedir());

    expect(cierres.map((cierre) => cierre['fecha'])).toEqual([LUNES_7_DIC, '2026-12-14']);
    expect(clasesDe(cierres[1]).map(horaDe)).toEqual(['19:00']);
    expect(clasesDe(cierres[1]).map(alumnosDe)).toEqual([3]);
  });

  it('?entrenadorId= se ignora: pedir los del otro entrenador devuelve los de la sesión', async () => {
    const sin = await pedir();
    const con = await pedir(delEntrenador(), `?entrenadorId=${esc.entrenadorA2.id}`);

    expect(con.status).toBe(200);
    expect(con.texto).toBe(sin.texto);
  });

  describe('permisos y solo lectura', () => {
    it('sin sesión responde 401', async () => {
      expect((await pedirCrudo(ctx.app, 'GET', RUTA_CIERRES_DEL_ENTRENADOR)).status).toBe(401);
    });

    it.each(['admin', 'secretaria', 'alumno'] as const)(
      'la sesión del rol %s responde 403 y no trae cierres',
      async (quien) => {
        const cookie = en(ctx, esc, HOY)[quien];

        const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_CIERRES_DEL_ENTRENADOR, { cookie });

        expect(respuesta.status).toBe(403);
        expect(respuesta.texto).not.toContain('Feriado local');
      },
    );

    it('el entrenador de B no ve nada de A', async () => {
      const respuesta = await pedir(cookieDeUsuario(esc.entrenadorB, HOY));

      expect(cierresDe(respuesta)).toEqual([]);
    });

    it('los métodos de escritura no responden 2xx ni 5xx, y la consulta no cambia nada', async () => {
      const antes = await instantaneaCompleta(ctx, esc);

      const respuestas = [];
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        respuestas.push(
          await pedirCrudo(ctx.app, metodo, RUTA_CIERRES_DEL_ENTRENADOR, { cookie: delEntrenador(), cuerpo: {} }),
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
