// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { type AppReportes, codigoDe, crearAppReportes } from '../../utilidades/reportes';
import {
  AHORA_034,
  clavesDe,
  CLAVES_DE_PERSONA_034,
  CLAVES_OPCIONES_034,
  exigirRutasDe034a,
  OPCIONES_034,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 34 (crítico, 2.1, D-23): `GET /api/reportes/opciones-asistencia` (sin parámetros; cualquiera es 400) responde:
//   - `reportes`: los que puede ver, en el orden de la tabla del criterio 1 (AD, los siete; S, R4, R5 y R7; E, solo R4) (la lista exacta está en `permisos.test.ts`);
//   - `clases`: para `TODO`, las clases de la academia (activas o no) con `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `activa` y `entrenador`, en el orden de la grilla; para E, solo sus clases;
//   - `entrenadores`: para `TODO`, los de la academia (por apellidos); para E, solo él;
//   - `planes`: para `TODO`, los de la academia (como en la 033: id, nombre y si está activo, por nombre); para E, vacía.
// Nada de B; sin DNI ni alumnos. El alumno, 403.
// Lecturas elegidas: (1) las clases esperadas se leen de la base con SQL propio, en el orden día, hora, nivel e id; (2) «sus clases» de E1 son las activas con su `entrenador_id` (012 DR-4): una clase suya desactivada no le sale
// pero sigue en la lista del administrador con `activa: false`; (3) los entrenadores se ordenan por apellidos, nombres e id.

interface ClaseDeBase {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  activa: boolean;
  entrenador: { nombres: string; apellidos: string };
  entrenadorId: string;
}

describe('opciones-asistencia: clases, entrenadores y planes según el alcance (criterio 34)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cookieE2: string;
  let planInactivo: { id: string };

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
    cookieE2 = cookieDeUsuario(s.entrenador2, AHORA_034);
    planInactivo = await crearPlanDePrueba(e.A.id, { nombre: 'Aaa plan inactivo', activo: false });
    // Una clase de E1 desactivada (el lunes de las 08:00).
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET activo = false WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, e.lunes08.id],
      { academiaId: e.A.id },
    );
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const clasesDeBase = async (academiaId: string): Promise<ClaseDeBase[]> => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.id, c.nivel::text AS nivel, c.dia_semana AS "diaSemana", to_char(c.hora_inicio, 'HH24:MI') AS "horaInicio", to_char(c.hora_fin, 'HH24:MI') AS "horaFin",
              c.activo AS activa, c.entrenador_id AS "entrenadorId", u.nombres, u.apellidos
         FROM clases c JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
        WHERE c.academia_id = $1::uuid
        ORDER BY c.dia_semana, c.hora_inicio, c.nivel, c.id`,
      [academiaId],
      { academiaId },
    );
    return rows.map((r: Objeto) => ({
      id: r['id'] as string,
      nivel: r['nivel'] as string,
      diaSemana: Number(r['diaSemana']),
      horaInicio: r['horaInicio'] as string,
      horaFin: r['horaFin'] as string,
      activa: r['activa'] as boolean,
      entrenadorId: r['entrenadorId'] as string,
      entrenador: { nombres: r['nombres'] as string, apellidos: r['apellidos'] as string },
    }));
  };
  const comoJson = (c: ClaseDeBase) => ({
    id: c.id,
    nivel: c.nivel,
    diaSemana: c.diaSemana,
    horaInicio: c.horaInicio,
    horaFin: c.horaFin,
    activa: c.activa,
    entrenador: c.entrenador,
  });
  const opciones = async (cookie: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034(OPCIONES_034), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };
  const entrenadoresDeBase = async (academiaId: string) => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id, nombres, apellidos FROM usuarios WHERE academia_id = $1::uuid AND rol = 'ENTRENADOR'::rol_usuario`,
      [academiaId],
      { academiaId },
    );
    return (rows as { id: string; nombres: string; apellidos: string }[]).sort(
      (x, y) =>
        (x.apellidos < y.apellidos ? -1 : x.apellidos > y.apellidos ? 1 : 0) ||
        (x.nombres < y.nombres ? -1 : x.nombres > y.nombres ? 1 : 0) ||
        (x.id < y.id ? -1 : 1),
    );
  };

  it('criterio 34: la forma de las opciones es exacta para cada lector', async () => {
    for (const cookie of [cookies.admin, cookies.secretaria, cookies.entrenador]) {
      const o = await opciones(cookie);

      expect(clavesDe(o)).toEqual(CLAVES_OPCIONES_034);
      for (const lista of ['reportes', 'clases', 'entrenadores', 'planes'])
        expect(Array.isArray(o[lista]), lista).toBe(true);
    }
  });

  it('criterio 34: para TODO (administrador y secretaria), «clases» son todas las de A, activas o no, en el orden de la grilla, con su entrenador', async () => {
    const esperadas = (await clasesDeBase(e.A.id)).map(comoJson);

    for (const cookie of [cookies.admin, cookies.secretaria]) {
      const o = await opciones(cookie);

      expect(o['clases']).toEqual(esperadas);
      expect(
        (o['clases'] as Objeto[]).some((c) => c['activa'] === false),
        'la clase desactivada sigue, con activa: false',
      ).toBe(true);
    }
  });

  it('criterio 34: para TODO, «entrenadores» son todos los de A por apellidos (id, nombres y apellidos y nada más) y «planes» todos los planes de A por nombre (id, nombre y activo), también el inactivo', async () => {
    const entrenadores = await entrenadoresDeBase(e.A.id);

    for (const cookie of [cookies.admin, cookies.secretaria]) {
      const o = await opciones(cookie);

      expect(o['entrenadores']).toEqual(entrenadores);
      expect(entrenadores.length, 'E1, E2 y el entrenador del escenario').toBe(3);
      expect(o['planes']).toEqual([
        { id: planInactivo.id, nombre: 'Aaa plan inactivo', activo: false },
        { id: e.plan.id, nombre: 'Plan 3 por semana', activo: true },
      ]);
    }
  });

  it('criterio 34: para el entrenador, «clases» son solo las suyas y activas, «entrenadores» solo él y «planes» vacía', async () => {
    const todas = await clasesDeBase(e.A.id);
    const suyas = todas.filter((c) => c.entrenadorId === e.entrenadorA.id && c.activa).map(comoJson);

    const o = await opciones(cookies.entrenador);

    expect(o['clases']).toEqual(suyas);
    expect(suyas.length).toBeGreaterThanOrEqual(3);
    expect(
      (o['clases'] as Objeto[]).map((c) => c['id']),
      'la desactivada no le sale',
    ).not.toContain(e.lunes08.id);
    expect(o['entrenadores']).toEqual([
      { id: e.entrenadorA.id, nombres: e.entrenadorA.nombres, apellidos: e.entrenadorA.apellidos },
    ]);
    expect(o['planes']).toEqual([]);
  });

  it('criterio 34: el segundo entrenador recibe solo c3 y a sí mismo', async () => {
    const o = await opciones(cookieE2);

    expect((o['clases'] as Objeto[]).map((c) => c['id'])).toEqual([s.A.clases['c3']!.id]);
    expect(o['entrenadores']).toEqual([
      { id: s.entrenador2.id, nombres: s.entrenador2.nombres, apellidos: s.entrenador2.apellidos },
    ]);
    expect(o['planes']).toEqual([]);
  });

  it('criterio 34: el administrador de B recibe solo lo de B: su clase, su entrenador y su plan', async () => {
    const o = await opciones(cookies.adminB);

    expect(o['clases']).toEqual((await clasesDeBase(e.B.id)).map(comoJson));
    expect((o['entrenadores'] as Objeto[]).map((x) => x['id'])).toEqual([e.lunesB.entrenador_id]);
    expect((o['planes'] as Objeto[]).map((x) => x['id'])).toEqual([e.planB.id]);
  });

  it('criterio 34: ni DNI, ni alumnos, ni nada de B, ni el id de la academia, en ninguna de las respuestas', async () => {
    const dnis = [
      e.adminA,
      e.adminA2,
      e.secretariaA,
      e.secretariaA2,
      e.entrenadorA,
      e.alumnoA,
      e.adminB,
      e.secretariaB,
      e.alumnoB,
      s.entrenador2,
    ].map((u) => u.dni);
    for (const cookie of [cookies.admin, cookies.secretaria, cookies.entrenador, cookieE2]) {
      const respuesta = await ctx.http.get(rutaDe034(OPCIONES_034), cookie);

      for (const dni of dnis) expect(respuesta.texto, `el DNI ${dni}`).not.toContain(dni);
      expect(respuesta.texto).not.toContain(e.A.id);
      expect(respuesta.texto).not.toContain(e.B.id);
      for (const alumno of Object.values(s.A.alumnos))
        expect(respuesta.texto, alumno.apellidos).not.toContain(alumno.apellidos);
      for (const huella of [e.planB.id, ...s.B.huellas.filter((h) => h !== e.B.id)])
        expect(respuesta.texto, huella).not.toContain(huella);
    }
    for (const entrenador of (await opciones(cookies.admin))['entrenadores'] as Objeto[])
      expect(clavesDe(entrenador)).toEqual(['apellidos', 'id', 'nombres']);
    for (const clase of (await opciones(cookies.admin))['clases'] as Objeto[])
      expect(clavesDe(clase['entrenador'])).toEqual(CLAVES_DE_PERSONA_034);
  });

  it('criterio 34: el alumno recibe 403 SIN_PERMISO', async () => {
    const respuesta = await ctx.http.get(rutaDe034(OPCIONES_034), cookies.alumno);

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    expect(respuesta.cacheControl).toBe('no-store');
  });
});
