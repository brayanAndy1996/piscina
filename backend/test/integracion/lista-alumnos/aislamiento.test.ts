// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  camposConError,
  codigoDe,
  grabarSentencias,
  instantaneaDeTodasLasTablas,
} from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import {
  exigirRutaDeLaLista,
  idsDeLaLista,
  listaDe,
  ordenados,
  pedirLista,
  RUTA_LISTA,
  textoCompleto,
} from '../../utilidades/lista-alumnos';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 3 (crítico, D-23, D-28): la academia sale solo de la sesión. Dadas A y B con alumnos, y la persona P con el mismo DNI en las dos (D-28), con nombres distintos en cada una: a) la lista de A nunca trae alumnos de B, con o sin filtros, en
// ninguna página, y `total` cuenta solo los de A; b) buscar en A el DNI de P trae solo la P de A y buscar en A un nombre que solo existe en B da `total: 0`; c) un cuerpo con `academiaId` (de A o de B) responde 400 sin leer nada y un `?academiaId=<B>` en la
// dirección se ignora; d) suspender B no cambia la respuesta de A; e) toda lectura corre con `conAcademia` (RLS): con la transacción de A, la lectura de la lista con el id de un alumno o de una matrícula de B no devuelve filas de B.
// Lecturas estrictas elegidas: las dos academias se distinguen por el apellido del alumno y por los ids; «no trae nada de B» es que ningún id, apellido, nombre de academia o id de academia de B aparece en el cuerpo ni en las cabeceras; la búsqueda del DNI de otra
// academia y la de un DNI que no existe dan el mismo cuerpo (no delatan que el DNI existe en B); «la lectura de la lista» es la consulta sobre `alumnos` y `matriculas` corrida con el rol de la aplicación y el contexto de A, con y sin el filtro de
// academia (la RLS es la segunda capa); con el contexto de B la misma consulta sí devuelve la fila de B (control); el reloj está en el 11/11/2026 a las 10:00 de Lima.

const DNI_DE_P = '35000001';
const DNI_SOLO_EN_B = '35000009';
const DNI_QUE_NO_EXISTE = '99999999';

describe('criterio 3: aislamiento de POST /api/alumnos/lista entre academias', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let pEnA: AlumnoDeAsistencia;
  let pEnB: AlumnoDeAsistencia;
  let deA: AlumnoDeAsistencia[];
  let deB: AlumnoDeAsistencia[];
  let soloEnB: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
    pEnA = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: DNI_DE_P,
      nombres: 'Paula',
      apellidos: 'PersonaEnAZq',
    });
    pEnB = await crearAlumnoDeNoviembre(undefined, esc, {
      academia: 'B',
      dni: DNI_DE_P,
      nombres: 'Paola',
      apellidos: 'PersonaEnBZq',
    });
    deA = [
      pEnA,
      await crearAlumnoDeNoviembre(undefined, esc, { nombres: 'Alma', apellidos: 'DeAcademiaAZq', dni: '35000002' }),
      await crearAlumnoDeNoviembre(undefined, esc, { nombres: 'Aldo', apellidos: 'DeAcademiaAZq', dni: '35000003' }),
      await crearAlumnoDeNoviembre(undefined, esc, { nombres: 'Aura', apellidos: 'DeAcademiaAZq', dni: '35000004' }),
    ];
    soloEnB = await crearAlumnoDeNoviembre(undefined, esc, {
      academia: 'B',
      nombres: 'Soledad',
      apellidos: 'SoloEnBeZq',
      dni: DNI_SOLO_EN_B,
    });
    deB = [
      pEnB,
      soloEnB,
      await crearAlumnoDeNoviembre(undefined, esc, {
        academia: 'B',
        nombres: 'Bruno',
        apellidos: 'DeAcademiaBZq',
        dni: '35000005',
      }),
      await crearAlumnoDeNoviembre(undefined, esc, {
        academia: 'B',
        nombres: 'Berta',
        apellidos: 'DeAcademiaBZq',
        dni: '35000006',
      }),
    ];
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const idsDe = (alumnos: readonly AlumnoDeAsistencia[]) => alumnos.map((alumno) => alumno.alumnoId);
  const pedirComoA = (cuerpo?: unknown, opciones?: Parameters<typeof pedirLista>[3]) =>
    pedirLista(ctx.app, esc.cookies.secretaria, cuerpo, opciones);
  const pedirComoB = (cuerpo?: unknown, opciones?: Parameters<typeof pedirLista>[3]) =>
    pedirLista(ctx.app, esc.cookies.secretariaB, cuerpo, opciones);
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  /** Lo que no puede aparecer en una respuesta de A: nada de B (apellidos, ids, DNI de solo B, la academia). */
  const DE_B = () => [
    'PersonaEnBZq',
    'SoloEnBeZq',
    'DeAcademiaBZq',
    DNI_SOLO_EN_B,
    esc.e.B.id,
    'Academia B',
    'academia-b',
    ...idsDe(deB),
  ];
  const DE_A = () => ['PersonaEnAZq', 'DeAcademiaAZq', esc.e.A.id, 'Academia A', 'academia-a', ...idsDe(deA)];
  const sinNingunoDe = (
    respuesta: Parameters<typeof textoCompleto>[0],
    valores: readonly string[],
    contexto: string,
  ) => {
    const texto = textoCompleto(respuesta);
    for (const valor of valores) expect(texto, `${contexto}: no puede aparecer «${valor}»`).not.toContain(valor);
  };

  /** Quiénes esperan: todos los de la academia, salvo con el texto parcial, que deja solo a los de nombre completo con «deacademia» (no la persona P ni el alumno solo de B). */
  type Esperados = (alumnos: readonly AlumnoDeAsistencia[]) => readonly AlumnoDeAsistencia[];
  const TODOS: Esperados = (alumnos) => alumnos;
  const SOLO_LOS_DE_ACADEMIA: Esperados = (alumnos: readonly AlumnoDeAsistencia[]) =>
    alumnos.filter((alumno) => alumno !== pEnA && alumno !== pEnB && alumno !== soloEnB);
  const CUERPOS_CON_FILTROS: [
    string,
    unknown,
    ((alumnos: readonly AlumnoDeAsistencia[]) => readonly AlumnoDeAsistencia[])?,
  ][] = [
    ['sin filtros', {}],
    ['estado', { estado: 'ALUMNO_ACTIVO' }],
    ['nivel', { nivel: 'BASICO' }],
    ['mensualidad al día', { mensualidad: 'AL_DIA' }],
    ['sin foto', { conFoto: false }],
    ['texto que está en las dos academias', { texto: 'Zq' }],
    ['texto parcial', { texto: 'DeAcademia' }, SOLO_LOS_DE_ACADEMIA],
    [
      'todos los filtros juntos',
      { texto: 'Zq', estado: 'ALUMNO_ACTIVO', nivel: 'BASICO', mensualidad: 'AL_DIA', conFoto: false, pagina: 1 },
    ],
  ];

  describe('a) la lista de cada academia trae solo a sus alumnos', () => {
    it('criterio 3 a: la lista de A, con o sin filtros, trae exactamente a los 4 alumnos de A, `total` cuenta solo los de A y no sale nada de B', async () => {
      for (const [nombre, cuerpo, esperados = TODOS] of CUERPOS_CON_FILTROS) {
        const respuesta = await pedirComoA(cuerpo);

        const lista = listaDe(respuesta);
        const deLaAcademia = esperados(deA);
        expect(ordenados(idsDeLaLista(respuesta)), nombre).toEqual(ordenados(idsDe(deLaAcademia)));
        expect(lista.total, nombre).toBe(deLaAcademia.length);
        sinNingunoDe(respuesta, DE_B(), `A con ${nombre}`);
      }
    });

    it('criterio 3 a: la lista de B, con o sin filtros, trae exactamente a los 4 alumnos de B y nada de A', async () => {
      for (const [nombre, cuerpo, esperados = TODOS] of CUERPOS_CON_FILTROS) {
        const respuesta = await pedirComoB(cuerpo);

        const lista = listaDe(respuesta);
        const deLaAcademia = esperados(deB);
        expect(ordenados(idsDeLaLista(respuesta)), nombre).toEqual(ordenados(idsDe(deLaAcademia)));
        expect(lista.total, nombre).toBe(deLaAcademia.length);
        sinNingunoDe(respuesta, DE_A(), `B con ${nombre}`);
      }
    });

    it('criterio 3 a: en ninguna página sale un alumno de B: la página 2 de A es vacía con el total de A, y la 10000 también', async () => {
      for (const pagina of [2, 3, 10000]) {
        const respuesta = await pedirComoA({ pagina });

        const lista = listaDe(respuesta);
        expect(lista.alumnos, `pagina ${pagina}`).toEqual([]);
        expect(lista.total, `pagina ${pagina}`).toBe(deA.length);
        expect(lista.pagina).toBe(pagina);
        sinNingunoDe(respuesta, DE_B(), `pagina ${pagina}`);
      }
    });

    it('criterio 3 a: un alumno que existe en las dos academias (la persona P) sale una sola vez en cada lista, con el nombre de esa academia', async () => {
      const deAlA = listaDe(await pedirComoA()).alumnos.filter((fila) => fila.apellidos.startsWith('PersonaEn'));
      const deAlB = listaDe(await pedirComoB()).alumnos.filter((fila) => fila.apellidos.startsWith('PersonaEn'));

      expect(deAlA.map((fila) => [fila.id, fila.nombres, fila.apellidos])).toEqual([
        [pEnA.alumnoId, 'Paula', 'PersonaEnAZq'],
      ]);
      expect(deAlB.map((fila) => [fila.id, fila.nombres, fila.apellidos])).toEqual([
        [pEnB.alumnoId, 'Paola', 'PersonaEnBZq'],
      ]);
    });
  });

  describe('b) la búsqueda no cruza academias', () => {
    it('criterio 3 b: buscar en A el DNI de P trae solo a la P de A, y en B solo a la P de B', async () => {
      const enA = await pedirComoA({ texto: DNI_DE_P });
      const enB = await pedirComoB({ texto: DNI_DE_P });

      const listaA = listaDe(enA);
      const listaB = listaDe(enB);
      expect([listaA.total, listaA.alumnos.map((fila) => [fila.id, fila.apellidos])]).toEqual([
        1,
        [[pEnA.alumnoId, 'PersonaEnAZq']],
      ]);
      expect([listaB.total, listaB.alumnos.map((fila) => [fila.id, fila.apellidos])]).toEqual([
        1,
        [[pEnB.alumnoId, 'PersonaEnBZq']],
      ]);
      sinNingunoDe(enA, ['PersonaEnBZq', pEnB.alumnoId, esc.e.B.id, DNI_DE_P], 'DNI de P en A');
      sinNingunoDe(enB, ['PersonaEnAZq', pEnA.alumnoId, esc.e.A.id, DNI_DE_P], 'DNI de P en B');
    });

    it('criterio 3 b: buscar en A un nombre o un apellido que solo existe en B da total: 0 y alumnos: [] (y al revés)', async () => {
      for (const texto of ['SoloEnBeZq', 'Soledad', 'DeAcademiaBZq', 'Soledad SoloEnBeZq', 'PersonaEnBZq', 'Paola']) {
        const respuesta = await pedirComoA({ texto });

        const lista = listaDe(respuesta);
        expect([lista.total, lista.alumnos], `A busca «${texto}»`).toEqual([0, []]);
        sinNingunoDe(respuesta, DE_B(), `A busca «${texto}»`);
      }
      for (const texto of ['DeAcademiaAZq', 'Alma', 'PersonaEnAZq', 'Paula']) {
        const respuesta = await pedirComoB({ texto });

        const lista = listaDe(respuesta);
        expect([lista.total, lista.alumnos], `B busca «${texto}»`).toEqual([0, []]);
        sinNingunoDe(respuesta, DE_A(), `B busca «${texto}»`);
      }
    });

    it('criterio 3 b: buscar en A un DNI que solo existe en B da total: 0 y exactamente el mismo cuerpo que un DNI que no existe en ninguna academia', async () => {
      const deOtraAcademia = await pedirComoA({ texto: DNI_SOLO_EN_B });
      const inexistente = await pedirComoA({ texto: DNI_QUE_NO_EXISTE });

      expect([listaDe(deOtraAcademia).total, listaDe(deOtraAcademia).alumnos]).toEqual([0, []]);
      expect(deOtraAcademia.texto, 'no delata que el DNI existe en otra academia').toBe(inexistente.texto);
      sinNingunoDe(deOtraAcademia, DE_B(), 'DNI de B buscado en A');
    });

    it('criterio 3 b: la búsqueda por nombre en A que coincide con alumnos de las dos academias trae solo los de A', async () => {
      const respuesta = await pedirComoA({ texto: 'Persona' });

      expect(idsDeLaLista(respuesta)).toEqual([pEnA.alumnoId]);
      sinNingunoDe(respuesta, DE_B(), 'búsqueda parcial');
    });
  });

  describe('c) la academia no se pide: ni en el cuerpo ni en la dirección ni en las cabeceras', () => {
    it.each([
      ['academiaId de A', (e: EscenarioDeAsistencia) => ({ academiaId: e.e.A.id })],
      ['academiaId de B', (e: EscenarioDeAsistencia) => ({ academiaId: e.e.B.id })],
      ['academia_id de B', (e: EscenarioDeAsistencia) => ({ academia_id: e.e.B.id })],
    ])(
      'criterio 3 c: un cuerpo con %s responde 400 SOLICITUD_INVALIDA sin leer nada ni escribir',
      async (_nombre, extra) => {
        const TABLAS =
          /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|fichas_medicas|apoderados)\b/i;
        const antes = await instantanea();

        for (const cuerpo of [{ ...extra(esc) }, { texto: 'Zq', ...extra(esc) }, { pagina: 1, ...extra(esc) }]) {
          const { resultado, sentencias } = await grabarSentencias(() => pedirComoA(cuerpo));

          expect([resultado.status, codigoDe(resultado)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
          expect(resultado.body?.['alumnos'], 'sin lista en el 400').toBeUndefined();
          expect(
            sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
            `${JSON.stringify(cuerpo)}: el 400 no lee ninguna tabla del negocio`,
          ).toEqual([]);
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each([
      ['?academiaId=<id de B>', (id: string) => `?academiaId=${id}`],
      ['?academia_id=<id de B>&academiaId=<id de B>', (id: string) => `?academia_id=${id}&academiaId=${id}`],
      ['?texto=SoloEnBeZq&pagina=9', () => '?texto=SoloEnBeZq&pagina=9'],
    ])(
      'criterio 3 c: con %s en la dirección la respuesta es idéntica a la de la misma petición sin ella',
      async (_nombre, consulta) => {
        for (const cuerpo of [{}, { texto: 'Zq' }]) {
          const sin = await pedirComoA(cuerpo);
          const con = await pedirComoA(cuerpo, { ruta: `${RUTA_LISTA}${consulta(esc.e.B.id)}` });

          expect(sin.status, sin.texto.slice(0, 200)).toBe(200);
          expect([con.status, con.texto], JSON.stringify(cuerpo)).toEqual([200, sin.texto]);
          sinNingunoDe(con, DE_B(), 'con la dirección de B');
        }
      },
    );

    it('criterio 3 c: las cabeceras X-Academia-Id, X-Usuario-Id y Host con datos de B no cambian la respuesta de A', async () => {
      const sin = await pedirComoA({ texto: 'Zq' });

      const con = await pedirComoA(
        { texto: 'Zq' },
        {
          headers: {
            'x-academia-id': esc.e.B.id,
            'x-usuario-id': esc.e.secretariaB.id,
            'x-academia': 'academia-b',
          },
        },
      );

      expect([con.status, con.texto]).toEqual([200, sin.texto]);
    });

    it('criterio 3 c: la sesión de A pide la lista con el id de un alumno de B como texto y no encuentra nada', async () => {
      for (const texto of [pEnB.alumnoId, esc.e.B.id, pEnB.matriculaId]) {
        const respuesta = await pedirComoA({ texto });

        const lista = listaDe(respuesta);
        expect([lista.total, lista.alumnos], texto).toEqual([0, []]);
      }
    });
  });

  describe('d) suspender B no cambia la respuesta de A', () => {
    it('criterio 3 d: la lista de A es idéntica con B suspendida (con y sin filtros) y la sesión de B recibe 403 ACADEMIA_SUSPENDIDA', async () => {
      const cuerpos: unknown[] = [{}, { texto: 'Zq' }, { texto: DNI_DE_P }, { estado: 'ALUMNO_ACTIVO', pagina: 1 }];
      const antes = await Promise.all(cuerpos.map((cuerpo) => pedirComoA(cuerpo)));

      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const despues = await Promise.all(cuerpos.map((cuerpo) => pedirComoA(cuerpo)));
      const deB = await pedirComoB({});

      antes.forEach((respuesta, indice) => {
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect([despues[indice]?.status, despues[indice]?.texto]).toEqual([200, respuesta.texto]);
      });
      expect([deB.status, codigoDe(deB)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    });
  });

  describe('e) la seguridad a nivel de fila: con la transacción de A no se ven las filas de B', () => {
    const SQL_ALUMNO_POR_ID = `SELECT a.id::text AS id FROM alumnos a WHERE a.academia_id = $1::uuid AND a.id = $2::uuid`;
    const SQL_ALUMNO_SIN_FILTRO_DE_ACADEMIA = `SELECT a.id::text AS id FROM alumnos a WHERE a.id = $1::uuid`;
    const SQL_MATRICULA_POR_ID = `SELECT m.id::text AS id FROM matriculas m WHERE m.academia_id = $1::uuid AND m.id = $2::uuid`;
    const SQL_MATRICULA_SIN_FILTRO_DE_ACADEMIA = `SELECT m.id::text AS id FROM matriculas m WHERE m.id = $1::uuid`;
    /** La lectura de la lista: los alumnos que no son clientes con sus matrículas, sin filtro de academia (la RLS es la que filtra). */
    const SQL_LECTURA_DE_LA_LISTA = `SELECT a.id::text AS id FROM alumnos a
        LEFT JOIN matriculas m ON m.academia_id = a.academia_id AND m.alumno_id = a.id
       WHERE a.estado <> 'CLIENTE'::estado_alumno AND (a.id = $1::uuid OR m.id = $2::uuid)`;
    const SQL_TODOS_LOS_ALUMNOS = `SELECT a.id::text AS id FROM alumnos a WHERE a.estado <> 'CLIENTE'::estado_alumno`;
    const SQL_POR_DNI_SIN_FILTRO_DE_ACADEMIA = `SELECT a.id::text AS id FROM alumnos a WHERE a.dni = $1`;

    it('criterio 3 e: con el rol de la aplicación y el contexto de A, el alumno y la matrícula de B no devuelven filas (con y sin el filtro de academia); con el contexto de B sí (control)', async () => {
      const contextoA = { academiaId: esc.e.A.id };
      const contextoB = { academiaId: esc.e.B.id };
      const alumnoDeB = soloEnB.alumnoId;
      const matriculaDeB = soloEnB.matriculaId;

      const resultados = {
        alumnoConFiltroDeB: await ejecutarComo('app', SQL_ALUMNO_POR_ID, [esc.e.B.id, alumnoDeB], contextoA),
        alumnoConFiltroDeA: await ejecutarComo('app', SQL_ALUMNO_POR_ID, [esc.e.A.id, alumnoDeB], contextoA),
        alumnoSinFiltro: await ejecutarComo('app', SQL_ALUMNO_SIN_FILTRO_DE_ACADEMIA, [alumnoDeB], contextoA),
        matriculaConFiltroDeB: await ejecutarComo('app', SQL_MATRICULA_POR_ID, [esc.e.B.id, matriculaDeB], contextoA),
        matriculaConFiltroDeA: await ejecutarComo('app', SQL_MATRICULA_POR_ID, [esc.e.A.id, matriculaDeB], contextoA),
        matriculaSinFiltro: await ejecutarComo('app', SQL_MATRICULA_SIN_FILTRO_DE_ACADEMIA, [matriculaDeB], contextoA),
        lecturaDeLaLista: await ejecutarComo('app', SQL_LECTURA_DE_LA_LISTA, [alumnoDeB, matriculaDeB], contextoA),
      };
      for (const [nombre, resultado] of Object.entries(resultados)) {
        expect(resultado.rows, nombre).toEqual([]);
      }

      const control = {
        alumno: await ejecutarComo('app', SQL_ALUMNO_POR_ID, [esc.e.B.id, alumnoDeB], contextoB),
        matricula: await ejecutarComo('app', SQL_MATRICULA_POR_ID, [esc.e.B.id, matriculaDeB], contextoB),
        lecturaDeLaLista: await ejecutarComo('app', SQL_LECTURA_DE_LA_LISTA, [alumnoDeB, matriculaDeB], contextoB),
      };
      expect(control.alumno.rows).toEqual([{ id: alumnoDeB }]);
      expect(control.matricula.rows).toEqual([{ id: matriculaDeB }]);
      expect(control.lecturaDeLaLista.rows).toEqual([{ id: alumnoDeB }]);
    });

    it('criterio 3 e: la lectura de todos los alumnos con el contexto de A devuelve solo a los de A, sin filtro de academia, y lo mismo con B', async () => {
      const enA = await ejecutarComo('app', SQL_TODOS_LOS_ALUMNOS, [], { academiaId: esc.e.A.id });
      const enB = await ejecutarComo('app', SQL_TODOS_LOS_ALUMNOS, [], { academiaId: esc.e.B.id });

      expect(ordenados((enA.rows as { id: string }[]).map((fila) => fila.id))).toEqual(ordenados(idsDe(deA)));
      expect(ordenados((enB.rows as { id: string }[]).map((fila) => fila.id))).toEqual(ordenados(idsDe(deB)));
    });

    it('criterio 3 e: el DNI de P sin filtro de academia devuelve solo la P de la academia del contexto', async () => {
      const enA = await ejecutarComo('app', SQL_POR_DNI_SIN_FILTRO_DE_ACADEMIA, [DNI_DE_P], { academiaId: esc.e.A.id });
      const enB = await ejecutarComo('app', SQL_POR_DNI_SIN_FILTRO_DE_ACADEMIA, [DNI_DE_P], { academiaId: esc.e.B.id });

      expect(enA.rows).toEqual([{ id: pEnA.alumnoId }]);
      expect(enB.rows).toEqual([{ id: pEnB.alumnoId }]);
    });
  });

  it('criterio 3: una petición de A, una rechazada y una de B no cambian ninguna fila de ninguna academia', async () => {
    const antes = await instantanea();

    await pedirComoA({ texto: DNI_DE_P });
    await pedirComoA({ academiaId: esc.e.B.id });
    await pedirComoB({ texto: DNI_SOLO_EN_B });
    await pedirComoA({ texto: 'x' });

    expect(await instantanea()).toEqual(antes);
  });

  it('criterio 3 (400): el campo de cada rechazo es el del cuerpo, no un dato de otra academia', async () => {
    const respuesta = await pedirComoA({ texto: 'x', academiaId: esc.e.B.id });

    expect(respuesta.status).toBe(400);
    expect(camposConError(respuesta).length).toBeGreaterThan(0);
    sinNingunoDe(respuesta, DE_B(), 'el 400');
  });
});
