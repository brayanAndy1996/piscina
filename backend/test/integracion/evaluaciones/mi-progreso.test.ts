// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  exigirFuncionalidadDe013,
  RUTA_MI_PROGRESO,
} from '../../utilidades/escenario-evaluaciones';
import { clavesDe, codigoDe, pedirCrudo, unirApoderado, type RespuestaCruda } from '../../utilidades/escenario-panel';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 21 (crítico, D-08, D-13, D-14, RN-29): `GET /api/mi-panel/progreso` responde 200 con `miProgresoSchema` (estricto): `mesEnCurso`, `nivel` (el nivel general), `estilos` (el nivel actual de cada estilo, criterio 13) y `evaluaciones` (todas las del alumno de la sesión, de la más reciente a la más antigua; cada una con `mes`, `entrenador` (`nombres`, `apellidos`) y los nueve campos),
// incluida la del mes en curso (DR-8). El alumno sale de la sesión con `leerAlumnoDeLaSesion` (011): la respuesta es idéntica con `?alumnoId=`, `?usuarioId=`, `?academiaId=`, un cuerpo JSON con esos campos o las cabeceras `X-Alumno-Id`, `X-Usuario-Id` y `X-Academia-Id` de otro alumno. Hermanos H1 y H2 (criterio 4 de 011) con evaluaciones únicas: con la sesión de H1 no aparece nada de H2.
// Sin alumno de la sesión, 404 (011). Un alumno `INACTIVO` ve su progreso (DR-4 de 011).
// Lecturas estrictas elegidas: las claves se comprueban a toda profundidad (la respuesta no lleva ninguna otra); el orden de las evaluaciones es por mes descendente (el desempate dentro del mes es `actualizadaEn`, que la respuesta no lleva); «el nivel actual de cada estilo» es el de la evaluación más reciente que lo evaluó: el mes manda y, dentro del mes, gana la de `actualizado_en` mayor, y un estilo que la última evaluación deja
// sin evaluar conserva el anterior (DR-5); la respuesta con agregados es idéntica (mismo estado y mismo texto) a la que no los lleva, con el reloj fijo; «sin alumno de la sesión» es una cuenta `ALUMNO` sin fila en `alumnos`, y el 404 es el mismo cuerpo que `GET /api/mi-carnet` de esa cuenta; un id en la dirección (`/api/mi-panel/progreso/{id}`) no es una ruta: 404; el reloj está en el 15/11/2026 a las 10:00 de Lima.

const APODERADO = {
  nombres: 'Apoderado Compartido',
  apellidos: 'Quispe Mamani',
  dni: '30000007',
  telefono: '955001122',
};

describe('mi progreso: el alumno de la sesión y nadie más (criterio 21)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let a1: AlumnoDeAsistencia;
  let a2: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesionesDe012(ctx, esc);
    a1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id], nombres: 'Alma', apellidos: 'ProgresoUnoZq' });
    a2 = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id], nombres: 'Bruno', apellidos: 'ProgresoDosZq' });
    const A = esc.e.A.id;
    // A1: dos evaluaciones de noviembre (la de E2 corregida después) y una de octubre que evaluó la espalda.
    await crearEvaluacionSembrada(
      A,
      { alumnoId: a1.alumnoId, entrenadorId: esc.E1.id },
      {
        nivel_crol: 'INTERMEDIO',
        tiempo_25m_cs: 1845,
        observaciones: 'ObsDeE1NoviembreZq',
        actualizado_en: new Date('2026-11-10T15:00:00.000Z'),
      },
    );
    await crearEvaluacionSembrada(
      A,
      { alumnoId: a1.alumnoId, entrenadorId: esc.E2.id },
      {
        nivel_crol: 'AVANZADO',
        resistencia: 'BASICO',
        observaciones: 'ObsDeE2NoviembreZq',
        actualizado_en: new Date('2026-11-12T15:00:00.000Z'),
      },
    );
    await crearEvaluacionSembrada(
      A,
      { alumnoId: a1.alumnoId, entrenadorId: esc.E1.id },
      { mes: 10, nivel_crol: null, nivel_espalda: 'BASICO', observaciones: 'ObsDeE1OctubreZq' },
    );
    // A2: una sola evaluación, única.
    await crearEvaluacionSembrada(
      A,
      { alumnoId: a2.alumnoId, entrenadorId: esc.E1.id },
      { observaciones: 'ObsDeA2UnicaZq', nivel_crol: 'BASICO' },
    );
    await exigirFuncionalidadDe013(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (
    cookie: string,
    ruta = RUTA_MI_PROGRESO,
    opciones: { cuerpo?: unknown; headers?: Record<string, string> } = {},
  ) => pedirCrudo(ctx.app, 'GET', ruta, { cookie, ...opciones });

  const CLAVES_DE_LA_EVALUACION = [
    'entrenador',
    'mes',
    'crol',
    'espalda',
    'pecho',
    'mariposa',
    'resistencia',
    'respiracion',
    'tiempo25m',
    'tiempo50m',
    'observaciones',
  ].sort();

  describe('lo que trae', () => {
    it('200 con exactamente mesEnCurso, nivel, estilos y evaluaciones; cada evaluación con su mes, el entrenador (nombres y apellidos) y los nueve campos, y ninguna clave más a ninguna profundidad', async () => {
      const respuesta = await pedir(a1.cookie);

      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      const cuerpo = respuesta.body as Record<string, unknown>;
      expect(Object.keys(cuerpo).sort()).toEqual(['estilos', 'evaluaciones', 'mesEnCurso', 'nivel']);
      expect(cuerpo['mesEnCurso']).toBe('2026-11');
      expect(cuerpo['nivel']).toBe('AVANZADO');
      expect(Object.keys(cuerpo['estilos'] as object).sort()).toEqual(['crol', 'espalda', 'mariposa', 'pecho']);
      const evaluaciones = cuerpo['evaluaciones'] as Record<string, unknown>[];
      expect(evaluaciones).toHaveLength(3);
      for (const evaluacion of evaluaciones) {
        expect(Object.keys(evaluacion).sort()).toEqual(CLAVES_DE_LA_EVALUACION);
        expect(Object.keys(evaluacion['entrenador'] as object).sort()).toEqual(['apellidos', 'nombres']);
      }
      expect(clavesDe(cuerpo), 'sin ningún id ni ninguna otra clave').toEqual(
        [
          ...CLAVES_DE_LA_EVALUACION,
          'apellidos',
          'nombres',
          'estilos',
          'evaluaciones',
          'mesEnCurso',
          'nivel',
          'crol',
          'espalda',
          'mariposa',
          'pecho',
        ]
          .filter((clave, indice, todas) => todas.indexOf(clave) === indice)
          .sort(),
      );
    });

    it('trae todas las evaluaciones del alumno, de cualquier entrenador y mes, de la más reciente a la más antigua, incluida la del mes en curso, con el nombre de quien la hizo', async () => {
      const respuesta = await pedir(a1.cookie);

      const evaluaciones = (respuesta.body?.['evaluaciones'] ?? []) as {
        mes: string;
        entrenador: { nombres: string; apellidos: string };
        observaciones: string | null;
      }[];
      expect(evaluaciones.map((evaluacion) => evaluacion.mes)).toEqual(['2026-11', '2026-11', '2026-10']);
      expect(
        evaluaciones
          .slice(0, 2)
          .map((evaluacion) => evaluacion.observaciones)
          .sort(),
      ).toEqual(['ObsDeE1NoviembreZq', 'ObsDeE2NoviembreZq']);
      expect(evaluaciones[2]?.observaciones).toBe('ObsDeE1OctubreZq');
      const deE1 = evaluaciones.find((evaluacion) => evaluacion.observaciones === 'ObsDeE1NoviembreZq');
      const deE2 = evaluaciones.find((evaluacion) => evaluacion.observaciones === 'ObsDeE2NoviembreZq');
      expect(deE1?.entrenador).toEqual({ nombres: esc.E1.nombres, apellidos: esc.E1.apellidos });
      expect(deE2?.entrenador).toEqual({ nombres: esc.E2.nombres, apellidos: esc.E2.apellidos });
    });

    it('el nivel de cada estilo es el de la evaluación más reciente que lo evaluó: en el mismo mes gana la corregida después, y un estilo sin evaluar en noviembre conserva el de octubre', async () => {
      const respuesta = await pedir(a1.cookie);

      expect(respuesta.body?.['estilos']).toEqual({ crol: 'AVANZADO', espalda: 'BASICO', pecho: null, mariposa: null });
    });

    it('un alumno sin evaluaciones recibe 200 con los cuatro estilos en null y la lista vacía', async () => {
      const sinEvaluar = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Carla',
        apellidos: 'SinEvaluarZq',
      });

      const respuesta = await pedir(sinEvaluar.cookie);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.body).toEqual({
        mesEnCurso: '2026-11',
        nivel: 'AVANZADO',
        estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
        evaluaciones: [],
      });
    });
  });

  describe('el alumno sale de la sesión y nunca de lo que manda quien pide', () => {
    const agregadosDe = (otro: AlumnoDeAsistencia) => ({
      id: otro.alumnoId,
      alumnoId: otro.alumnoId,
      usuarioId: otro.usuarioId,
      academiaId: esc.e.B.id,
      nombreCorto: 'academia-b',
    });
    const conConsulta = (extra: Record<string, string>): string =>
      `${RUTA_MI_PROGRESO}?${Object.entries(extra)
        .map(([clave, valor]) => `${clave}=${encodeURIComponent(valor)}`)
        .join('&')}`;

    it('con la sesión de A1, la respuesta es la misma con y sin ?id, ?alumnoId, ?usuarioId, ?academiaId, un cuerpo JSON o las cabeceras X-Alumno-Id, X-Usuario-Id y X-Academia-Id de otro alumno, y es la de A1', async () => {
      const base = await pedir(a1.cookie);
      expect(base.status, base.texto.slice(0, 300)).toBe(200);
      const delOtro = await pedir(a2.cookie);
      expect(delOtro.texto, 'control: A2 recibe otra respuesta').not.toBe(base.texto);
      const otros = agregadosDe(a2);
      const variantes: [string, () => Promise<RespuestaCruda>][] = [
        ...Object.entries(otros).map(([clave, valor]): [string, () => Promise<RespuestaCruda>] => [
          `?${clave}=`,
          () => pedir(a1.cookie, conConsulta({ [clave]: valor })),
        ]),
        ['todos los parámetros de la dirección', () => pedir(a1.cookie, conConsulta(otros))],
        ['un cuerpo JSON con esos campos', () => pedir(a1.cookie, RUTA_MI_PROGRESO, { cuerpo: otros })],
        [
          'las cabeceras X-Alumno-Id, X-Usuario-Id y X-Academia-Id',
          () =>
            pedir(a1.cookie, RUTA_MI_PROGRESO, {
              headers: { 'x-alumno-id': a2.alumnoId, 'x-usuario-id': a2.usuarioId, 'x-academia-id': esc.e.B.id },
            }),
        ],
        [
          'la dirección, el cuerpo y las cabeceras a la vez',
          () =>
            pedir(a1.cookie, conConsulta(otros), {
              cuerpo: otros,
              headers: { 'x-alumno-id': a2.alumnoId, 'x-usuario-id': a2.usuarioId, 'x-academia-id': esc.e.B.id },
            }),
        ],
      ];

      for (const [nombre, enviar] of variantes) {
        const respuesta = await enviar();

        expect([respuesta.status, respuesta.texto], nombre).toEqual([base.status, base.texto]);
      }
      sinNinguno(
        base.texto,
        ['ObsDeA2UnicaZq', 'Bruno', 'ProgresoDosZq', a2.dni, a2.alumnoId, a2.usuarioId],
        'progreso de A1',
      );
    });

    it('un id en la dirección no es una ruta: /api/mi-panel/progreso/{id} responde 404 como cualquier ruta inexistente', async () => {
      const inexistente = await pedir(a1.cookie, '/api/ruta-que-no-existe-013');

      for (const camino of [
        `${RUTA_MI_PROGRESO}/${a2.alumnoId}`,
        `${RUTA_MI_PROGRESO}/${a1.alumnoId}`,
        `/api/mi-panel/${a2.alumnoId}/progreso`,
      ]) {
        const respuesta = await pedir(a1.cookie, camino);

        expect([respuesta.status, respuesta.texto], camino).toEqual([404, inexistente.texto]);
        expect(respuesta.texto).not.toContain(a2.alumnoId);
      }
    });
  });

  describe('hermanos: con la sesión de uno no aparece nada del otro', () => {
    it('H1 y H2, con el mismo apoderado, cada uno con sus evaluaciones únicas: cada sesión ve solo lo suyo', async () => {
      const A = esc.e.A.id;
      const h1 = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        conApoderado: true,
        fechaNacimiento: '2014-03-10',
        dni: '31000001',
        nombres: 'Hugo',
        apellidos: 'HermanoUnoZq',
      });
      const h2 = await crearAlumnoDe012(esc, {
        claseIds: [esc.c2.id],
        conApoderado: true,
        fechaNacimiento: '2016-08-25',
        dni: '31000002',
        nombres: 'Irene',
        apellidos: 'HermanaDosZq',
        nivel: 'INTERMEDIO',
      });
      await unirApoderado(A, [h1.alumnoId, h2.alumnoId], APODERADO);
      await crearEvaluacionSembrada(
        A,
        { alumnoId: h1.alumnoId, entrenadorId: esc.E1.id },
        { observaciones: 'ObsSoloDeH1Zq', nivel_crol: 'BASICO' },
      );
      await crearEvaluacionSembrada(
        A,
        { alumnoId: h2.alumnoId, entrenadorId: esc.E2.id },
        { observaciones: 'ObsSoloDeH2Zq', nivel_pecho: 'AVANZADO' },
      );

      const deH1 = await pedir(h1.cookie);
      const deH2 = await pedir(h2.cookie);

      expect(deH1.status, deH1.texto.slice(0, 300)).toBe(200);
      expect(deH1.texto).toContain('ObsSoloDeH1Zq');
      sinNinguno(
        deH1.texto,
        ['ObsSoloDeH2Zq', 'Irene', 'HermanaDosZq', h2.dni, h2.alumnoId, esc.E2.apellidos],
        'progreso de H1',
      );
      expect(deH1.body?.['nivel']).toBe('AVANZADO');
      expect(deH2.status, deH2.texto.slice(0, 300)).toBe(200);
      expect(deH2.texto).toContain('ObsSoloDeH2Zq');
      sinNinguno(
        deH2.texto,
        ['ObsSoloDeH1Zq', 'Hugo', 'HermanoUnoZq', h1.dni, h1.alumnoId, esc.E1.apellidos],
        'progreso de H2',
      );
      expect(deH2.body?.['nivel']).toBe('INTERMEDIO');
    });
  });

  describe('casos de la sesión', () => {
    it('un alumno INACTIVO ve su progreso (DR-4 de 011): 200 con sus evaluaciones', async () => {
      const inactivo = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        estadoDelAlumno: 'INACTIVO',
        nombres: 'Dario',
        apellidos: 'InactivoZq',
      });
      await crearEvaluacionSembrada(
        esc.e.A.id,
        { alumnoId: inactivo.alumnoId, entrenadorId: esc.E1.id },
        { observaciones: 'ObsDelInactivoZq' },
      );

      const respuesta = await pedir(inactivo.cookie);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.texto).toContain('ObsDelInactivoZq');
    });

    it('una cuenta ALUMNO sin alumno de la sesión recibe 404 NO_ENCONTRADO, el mismo cuerpo que GET /api/mi-carnet de esa cuenta', async () => {
      const huerfana = await crearUsuarioDePrueba({
        academiaId: esc.e.A.id,
        rol: 'ALUMNO',
        nombres: 'Sin',
        apellidos: 'AlumnoZq',
      });
      const cookie = cookieDeUsuario(huerfana, ctx.reloj.ahora());

      const delProgreso = await pedir(cookie);
      const delCarnet = await pedir(cookie, RUTA_MI_CARNET);

      expect([delCarnet.status, codigoDe(delCarnet)], 'control: el 404 del carnet (008)').toEqual([
        404,
        'NO_ENCONTRADO',
      ]);
      expect([delProgreso.status, delProgreso.texto]).toEqual([404, delCarnet.texto]);
    });
  });
});
