// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, en, enLima, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaCompleta } from '../../utilidades/escenario-clases-particulares';
import {
  CLAVES_DEL_PANEL,
  FORMATO_UUID,
  pedirCrudo,
  RUTA_MI_PANEL,
  type RespuestaCruda,
} from '../../utilidades/escenario-panel';
import {
  AHORA_018,
  CLAVES_DE_MIS_RECUPERABLES,
  CLAVES_DE_UNA_DE_MIS_RECUPERABLES,
  crearAlumnoSoloConOrigen,
  prepararEscenarioDe018a,
  RUTA_MIS_RECUPERABLES,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';

// Criterio 13 (crítico, HU-35, D-14, RN-29): `GET /api/mi-panel/clases-recuperables`, con `@Permiso('VER_CARNET')` y alcance `PROPIO` (como `GET /api/mi-panel`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403), responde `{ hoy, claseRecuperables }`: las habilitaciones del alumno de la sesión con estado visible `VIGENTE`, `AGOTADA` o `VENCIDA` (no las `ANULADA`) cuya `fecha_limite` es de los últimos 60 días o posterior, con `mesOrigen`, `cantidad`, `usadas`, `disponibles`, `fechaLimite`, `motivo` y `estadoVisible`, por fecha límite. Sin ids ni quién autorizó. `?alumnoId=` no cambia nada; un hermano no ve las del otro. Solo lectura; `Cache-Control: no-store`. Criterio 3: solo muestran las del alumno de la sesión. Impacto en la 011: `miPanelSchema` no cambia.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima y la sesión del alumno se firma para ese instante; (2) «por fecha límite» es de la más próxima a la más lejana (ascendente), y las de la misma fecha, por mes de origen; (3) se prueban los dos lados del filtro de 60 días lejos de su borde exacto (una `VENCIDA` de hace 30 días entra y una de hace 90 días no); (4) «sin ids» es que el texto no trae ningún UUID, y «ni quién autorizó» que no aparece el nombre del administrador; (5) los hermanos son dos alumnos de A, cada uno con su cuenta y sus habilitaciones; (6) los métodos de escritura sobre la ruta no responden 2xx ni 5xx;
// (7) `GET /api/mi-panel` conserva exactamente sus claves de hoy aunque el alumno tenga habilitaciones.

describe('las clases recuperables que ve el alumno (criterio 13)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    ctx.reloj.fijar(AHORA_018);
    alumno = await crearAlumnoSoloConOrigen(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO' });
    ctx.reloj.fijar(AHORA_018);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (
    quien: Pick<AlumnoDeAsistencia, 'usuarioId' | 'academiaId'> = alumno,
    consulta = '',
  ): Promise<RespuestaCruda> => {
    ctx.reloj.fijar(AHORA_018);
    return pedirCrudo(ctx.app, 'GET', `${RUTA_MIS_RECUPERABLES}${consulta}`, {
      cookie: cookieDelAlumnoEn(quien, AHORA_018),
    });
  };
  interface ItemApi {
    mesOrigen: string;
    cantidad: number;
    usadas: number;
    disponibles: number;
    fechaLimite: string;
    motivo: string;
    estadoVisible: string;
  }
  const itemsDe = (respuesta: RespuestaCruda): ItemApi[] => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as unknown as { claseRecuperables: ItemApi[] }).claseRecuperables;
  };
  const sembrar = (a: Pick<AlumnoDeAsistencia, 'alumnoId' | 'matriculaId'>, sobre = {}) =>
    sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, ...sobre });
  const sembrarEnOtroMes = async (
    mes: { anio: number; mes: number },
    sobre: Partial<Parameters<typeof sembrarHabilitacion>[1]> = {},
    a: Pick<AlumnoDeAsistencia, 'alumnoId'> = alumno,
  ) => {
    const origen = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes });
    return sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: origen, ...sobre });
  };

  it('responde { hoy, claseRecuperables } con las claves exactas de cada habilitación, sin ids ni quién autorizó, y Cache-Control no-store', async () => {
    await sembrar(alumno, { cantidad: 3, usadas: 1, fechaLimite: '2026-12-20', motivo: 'Viaje por trabajo' });

    const respuesta = await pedir();

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_MIS_RECUPERABLES);
    expect(respuesta.body?.['hoy']).toBe('2026-12-09');
    const [item, ...resto] = itemsDe(respuesta);
    expect(resto).toEqual([]);
    expect(Object.keys(item ?? {}).sort()).toEqual(CLAVES_DE_UNA_DE_MIS_RECUPERABLES);
    expect(item).toEqual({
      mesOrigen: '2026-11',
      cantidad: 3,
      usadas: 1,
      disponibles: 2,
      fechaLimite: '2026-12-20',
      motivo: 'Viaje por trabajo',
      estadoVisible: 'VIGENTE',
    });
    expect(respuesta.texto).not.toMatch(FORMATO_UUID);
    for (const privado of [alumno.alumnoId, alumno.dni, alumno.token, esc.e.adminA.nombres, esc.e.adminA.apellidos]) {
      expect(respuesta.texto).not.toContain(privado);
    }
    expect(String(respuesta.headers['cache-control'])).toContain('no-store');
  });

  it('un alumno sin habilitaciones recibe una lista vacía', async () => {
    const respuesta = await pedir();

    expect(respuesta.body).toEqual({ hoy: '2026-12-09', claseRecuperables: [] });
  });

  describe('qué habilitaciones aparecen y en qué orden', () => {
    it('salen la VIGENTE, la AGOTADA y la VENCIDA reciente (hace 30 días), por fecha límite; no la ANULADA ni la VENCIDA de hace 90 días', async () => {
      await sembrar(alumno, { cantidad: 2, fechaLimite: '2026-12-31' });
      await sembrarEnOtroMes({ anio: 2026, mes: 10 }, { cantidad: 2, usadas: 2, fechaLimite: '2026-12-20' });
      await sembrarEnOtroMes(
        { anio: 2026, mes: 9 },
        { cantidad: 2, usadas: 1, fechaLimite: '2026-11-09', autorizadoEn: enLima('2026-10-25', '10:00') },
      );
      await sembrarEnOtroMes({ anio: 2026, mes: 8 }, { cantidad: 1, estado: 'ANULADA', fechaLimite: '2026-12-31' });
      await sembrarEnOtroMes(
        { anio: 2026, mes: 7 },
        { cantidad: 1, fechaLimite: '2026-09-10', autorizadoEn: enLima('2026-09-01', '10:00') },
      );

      const items = itemsDe(await pedir());

      expect(items.map((item) => [item.fechaLimite, item.estadoVisible, item.disponibles])).toEqual([
        ['2026-11-09', 'VENCIDA', 0],
        ['2026-12-20', 'AGOTADA', 0],
        ['2026-12-31', 'VIGENTE', 2],
      ]);
      expect(items.map((item) => item.mesOrigen)).toEqual(['2026-09', '2026-10', '2026-11']);
    });

    it('una habilitación cuya fecha límite es hoy sigue VIGENTE, y la de ayer ya es VENCIDA con 0 disponibles', async () => {
      await sembrar(alumno, { cantidad: 2, fechaLimite: '2026-12-09' });
      await sembrarEnOtroMes({ anio: 2026, mes: 10 }, { cantidad: 2, fechaLimite: '2026-12-08' });

      const items = itemsDe(await pedir());

      expect(items.map((item) => [item.fechaLimite, item.estadoVisible, item.disponibles])).toEqual([
        ['2026-12-08', 'VENCIDA', 0],
        ['2026-12-09', 'VIGENTE', 2],
      ]);
    });
  });

  describe('solo el alumno de la sesión', () => {
    it('?alumnoId= de otro alumno no cambia nada, y un hermano no ve las del otro', async () => {
      const hermano = await crearAlumnoSoloConOrigen(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO' });
      ctx.reloj.fijar(AHORA_018);
      await sembrar(alumno, { cantidad: 3, motivo: 'Motivo del primero' });
      await sembrar(hermano, { cantidad: 1, motivo: 'Motivo del hermano' });

      const sinParametro = await pedir();
      const conParametro = await pedir(alumno, `?alumnoId=${hermano.alumnoId}&academiaId=${esc.e.B.id}`);
      const delHermano = await pedir(hermano, `?alumnoId=${alumno.alumnoId}`);

      expect(conParametro.texto).toBe(sinParametro.texto);
      expect(itemsDe(sinParametro).map((item) => item.motivo)).toEqual(['Motivo del primero']);
      expect(itemsDe(delHermano).map((item) => item.motivo)).toEqual(['Motivo del hermano']);
      expect(delHermano.texto).not.toContain('Motivo del primero');
    });

    it('un alumno de B ve solo lo de B, y uno de A no ve lo de B', async () => {
      const deB = await crearAlumnoSoloConOrigen(ctx, esc, { academia: 'B', estadoDelAlumno: 'ALUMNO_VENCIDO' });
      ctx.reloj.fijar(AHORA_018);
      await sembrar(alumno, { motivo: 'Motivo de A' });
      await sembrarHabilitacion(esc, {
        academia: 'B',
        alumnoId: deB.alumnoId,
        matriculaOrigenId: deB.matriculaId,
        motivo: 'Motivo de B',
      });

      const delDeB = await pedir(deB);
      const delDeA = await pedir();

      expect(itemsDe(delDeB).map((item) => item.motivo)).toEqual(['Motivo de B']);
      expect(itemsDe(delDeA).map((item) => item.motivo)).toEqual(['Motivo de A']);
      expect(delDeB.texto).not.toContain('Motivo de A');
      expect(delDeA.texto).not.toContain('Motivo de B');
    });

    it('GET /api/mi-panel conserva exactamente sus claves de hoy con habilitaciones (miPanelSchema no cambia)', async () => {
      await sembrar(alumno, { cantidad: 3 });
      ctx.reloj.fijar(AHORA_018);

      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MI_PANEL, {
        cookie: cookieDelAlumnoEn(alumno, AHORA_018),
      });

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([...CLAVES_DEL_PANEL].sort());
      expect(respuesta.texto).not.toContain('recuperable');
    });
  });

  describe('permisos y solo lectura', () => {
    it('sin sesión responde 401', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_RECUPERABLES);

      expect(respuesta.status).toBe(401);
    });

    it.each(['admin', 'secretaria', 'entrenador'] as const)(
      'la sesión del rol %s responde 403 y no ve ninguna habilitación',
      async (quien) => {
        await sembrar(alumno, { motivo: 'Motivo secreto' });
        const cookie = en(ctx, esc, AHORA_018)[quien];

        const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_RECUPERABLES, { cookie });

        expect(respuesta.status).toBe(403);
        expect(respuesta.texto).not.toContain('Motivo secreto');
      },
    );

    it('la secretaria de otra academia tampoco entra: 403', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_RECUPERABLES, {
        cookie: en(ctx, esc, AHORA_018).secretariaB,
      });

      expect(respuesta.status).toBe(403);
    });

    it('los métodos de escritura no responden 2xx ni 5xx, y la consulta no cambia nada', async () => {
      await sembrar(alumno, { cantidad: 2 });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuestas = [];
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        respuestas.push(
          await pedirCrudo(ctx.app, metodo, RUTA_MIS_RECUPERABLES, {
            cookie: cookieDelAlumnoEn(alumno, AHORA_018),
            cuerpo: { cantidad: 50, fechaLimite: '2026-12-31', motivo: 'Quiero más clases' },
          }),
        );
      }
      await pedir();
      await pedir();

      for (const respuesta of respuestas) {
        expect(respuesta.status, `${respuesta.status} ${respuesta.texto.slice(0, 100)}`).toBeGreaterThanOrEqual(400);
        expect(respuesta.status).toBeLessThan(500);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });
});
