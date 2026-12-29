// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { conLimiteCorto } from '../../utilidades/escenario-entrenador';
import { filaInasistenciaValida, insertarInasistencia } from '../../utilidades/escenario-faltas';
import { grabarSentencias, instantaneaDeTodasLasTablas, type RespuestaCruda } from '../../utilidades/escenario-panel';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import { exigirRutaDeLaLista, listaDe, pedirLista } from '../../utilidades/lista-alumnos';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 5 (crítico, RNF-05, regla de arquitectura «Un DNI … se busca con `POST`»): después de 20 llamadas con y sin filtros, ninguna fila de `alumnos`, `apoderados`, `fichas_medicas`, `matriculas`, `matricula_clases`, `pagos`, `asistencias`,
// `inasistencias`, `clases`, `usuarios` ni `auditoria` cambia (comparación del contenido, como dueño) y no se audita. La lectura corre en una sola transacción de la academia `REPEATABLE READ`, sin `FOR UPDATE`, `FOR SHARE` ni bloqueos consultivos. El texto
// buscado (un DNI o un nombre) no aparece en el registro de la aplicación (`pino`) ni en ninguna tabla, también cuando la petición falla con 400.
// Lecturas estrictas elegidas: se comparan todas las tablas del negocio de A y de B (un superconjunto de las del criterio); «una sola transacción» es que las sentencias de las tablas de la lectura (`clases`, `alumnos`, `matriculas`, `matricula_clases`, `pagos`,
// `planes`, `asistencias`, `inasistencias`, `fichas_medicas` y `apoderados`) llegan todas dentro de una misma transacción (la de la sesión, que lee `usuarios` y `academias`, es otra), que empieza con BEGIN, termina con COMMIT y declara `REPEATABLE READ` en alguna de sus
// sentencias (en `BEGIN ISOLATION LEVEL REPEATABLE READ` o en `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`); una petición que falla con 400 no lee ninguna de esas tablas; «sin bloqueos» se prueba de dos maneras: ninguna sentencia lleva `FOR UPDATE`, `FOR SHARE`, `FOR NO KEY
// UPDATE`, `FOR KEY SHARE`, `LOCK` ni `advisory`, y con las filas del alumno, de sus matrículas y de su clase retenidas con `FOR UPDATE` la ruta responde sin esperar; el registro técnico va en `debug` y se captura en memoria: ninguna línea lleva los textos buscados (un nombre
// único, el DNI de un alumno, un DNI que no existe, y los de las peticiones rechazadas con 400, 403 y 401); esos textos tampoco están en ninguna tabla después de las peticiones; el reloj está en el 11/11/2026 a las 10:00 de Lima.

const NOMBRE_BUSCADO = 'BuscadoUnicoQxZ';
const DNI_QUE_NO_EXISTE = '88776655';
const TEXTO_DEL_400 = `ErrorUnicoQxZ${'x'.repeat(60)}`;
const TEXTO_CON_CONTROL = 'ControlUnicoQxZ\u0007x';

describe('criterio 5: POST /api/alumnos/lista solo lee y no deja rastro de lo buscado', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let alumno: AlumnoDeAsistencia;
  let menor: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'debug', destinoRegistro: destino });
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
    const A = esc.e.A.id;
    alumno = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '37123456',
      nombres: 'Ana',
      apellidos: 'SoloLecturaListaZq',
    });
    menor = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '37123457',
      nombres: 'Beto',
      apellidos: 'MenorLecturaListaZq',
      fechaNacimiento: '2014-03-10',
      conApoderado: true,
    });
    await crearAlumnoDeNoviembre(undefined, esc, {
      academia: 'B',
      dni: '37123458',
      nombres: 'Cora',
      apellidos: 'DeBZq',
    });
    await sembrarEnVerificacion(esc.e, { nombres: 'Clara', apellidos: 'ClienteLecturaListaZq' });
    const llegada = enLima('2026-11-02', '18:03');
    await insertarAsistencia(
      'propietario',
      A,
      filaAsistenciaValida(
        {
          alumnoId: alumno.alumnoId,
          matriculaId: alumno.matriculaId,
          claseId: alumno.claseId,
          usuarioId: esc.e.secretariaA.id,
        },
        { fecha: '2026-11-02', llegada_en: llegada, registrado_en: llegada },
      ),
    );
    await insertarInasistencia(
      'propietario',
      A,
      filaInasistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
        { fecha: '2026-11-09', registrada_en: enLima('2026-11-09', '19:05') },
      ),
    );
    await insertarAuditoria(A, 'ACCION_PREVIA_A');
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const pedirComo = (cookie: string | undefined, cuerpo?: unknown) => pedirLista(ctx.app, cookie, cuerpo);
  const pedir = (cuerpo?: unknown) => pedirComo(esc.cookies.secretaria, cuerpo);

  /** Cuerpos con y sin filtros, para recorrerlos. */
  const CUERPOS: [string, () => unknown][] = [
    ['sin cuerpo', () => undefined],
    ['{}', () => ({})],
    ['por nombre', () => ({ texto: 'Ana' })],
    ['por el DNI de un alumno', () => ({ texto: alumno.dni })],
    ['por un nombre que no existe', () => ({ texto: NOMBRE_BUSCADO })],
    ['por un DNI que no existe', () => ({ texto: DNI_QUE_NO_EXISTE })],
    [
      'con todos los filtros',
      () => ({
        texto: 'Ana',
        estado: 'ALUMNO_ACTIVO',
        nivel: 'BASICO',
        mensualidad: 'AL_DIA',
        conFoto: false,
        pagina: 1,
      }),
    ],
    ['sin mensualidad', () => ({ mensualidad: 'SIN_MENSUALIDAD' })],
    ['una página más allá de la última', () => ({ pagina: 3 })],
  ];

  describe('20 llamadas con y sin filtros no cambian ninguna tabla ni dejan auditoría', () => {
    it('criterio 5: 20 llamadas (administrador y secretaria, con y sin filtros) responden 200 y dejan todas las tablas de A y de B idénticas, sin auditoría nueva', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (let vez = 0; vez < 20; vez += 1) {
        const [nombre, cuerpo] = CUERPOS[vez % CUERPOS.length] as [string, () => unknown];
        const respuesta = await pedirComo(vez % 2 === 0 ? esc.cookies.secretaria : esc.cookies.admin, cuerpo());

        expect(respuesta.status, `vez ${vez + 1} (${nombre}): ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });

    it('criterio 5: las peticiones rechazadas (400, 403 y 401) tampoco cambian ninguna tabla ni dejan auditoría', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (const [cookie, cuerpo, estado] of [
        [esc.cookies.secretaria, { texto: TEXTO_DEL_400 }, 400],
        [esc.cookies.secretaria, { academiaId: esc.e.B.id }, 400],
        [esc.cookies.secretaria, { pagina: 0 }, 400],
        [esc.cookies.entrenador, { texto: alumno.dni }, 403],
        [alumno.cookie, { texto: alumno.dni }, 403],
        [undefined, { texto: alumno.dni }, 401],
      ] as const) {
        const respuesta = await pedirComo(cookie, cuerpo);

        expect(respuesta.status, JSON.stringify(cuerpo)).toBe(estado);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });
  });

  describe('una sola transacción de la academia REPEATABLE READ, sin bloqueos', () => {
    const TABLAS_DE_LA_LECTURA =
      /\b(clases|alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|fichas_medicas|apoderados|pagos|planes)\b/i;
    const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
    const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

    it.each([
      ['sin filtros', {}],
      ['con la búsqueda por nombre', { texto: 'Ana' }],
      ['con la búsqueda por DNI', { texto: '37123456' }],
      [
        'con todos los filtros',
        { texto: 'Ana', estado: 'ALUMNO_ACTIVO', nivel: 'BASICO', mensualidad: 'AL_DIA', conFoto: false, pagina: 1 },
      ],
      ['con el filtro de SIN_MENSUALIDAD', { mensualidad: 'SIN_MENSUALIDAD' }],
    ])(
      'criterio 5: %s: las lecturas llegan todas en una misma transacción REPEATABLE READ, sin FOR UPDATE, FOR SHARE ni bloqueos consultivos y sin escribir',
      async (_nombre, cuerpo) => {
        await pedir(cuerpo);

        const { resultado, sentencias, transacciones } = await grabarSentencias(() => pedir(cuerpo));

        expect(resultado.status, resultado.texto.slice(0, 200)).toBe(200);
        const conTablasDeLaLectura = transacciones.filter((transaccion) =>
          transaccion.some((sentencia) => TABLAS_DE_LA_LECTURA.test(sentencia)),
        );
        expect(conTablasDeLaLectura, 'las lecturas ocurren en una sola transacción').toHaveLength(1);
        const unica = conTablasDeLaLectura[0] as string[];
        expect(unica[0], 'la transacción empieza con BEGIN').toMatch(/^begin\b/i);
        expect(unica.at(-1), 'y termina con COMMIT').toMatch(/^commit\b/i);
        expect(
          unica.some((sentencia) => /isolation\s+level\s+repeatable\s+read/i.test(sentencia)),
          `la transacción declara REPEATABLE READ: ${unica.slice(0, 3).join(' | ')}`,
        ).toBe(true);
        expect(
          unica.some((sentencia) => /\balumnos\b/i.test(sentencia)),
          'lee los alumnos en esa transacción',
        ).toBe(true);
        expect(
          unica.some((sentencia) => /\bmatriculas\b/i.test(sentencia)),
          'lee las matrículas en esa transacción (el estado de la mensualidad)',
        ).toBe(true);
        expect(
          sentencias.filter((sentencia) => BLOQUEOS.test(sentencia)),
          'sin bloqueos',
        ).toEqual([]);
        expect(
          sentencias.filter((sentencia) => ESCRITURAS.test(sentencia)),
          'sin escrituras',
        ).toEqual([]);
      },
    );

    it('criterio 5: un cuerpo inválido (400) no lee ninguna tabla del negocio: la validación va antes de la lectura', async () => {
      for (const cuerpo of [{ pagina: 0 }, { texto: TEXTO_DEL_400 }, { academiaId: esc.e.B.id }, { dni: alumno.dni }]) {
        const { resultado, transacciones } = await grabarSentencias(() => pedir(cuerpo));

        expect(resultado.status, JSON.stringify(cuerpo)).toBe(400);
        expect(
          transacciones.filter((transaccion) => transaccion.some((sentencia) => TABLAS_DE_LA_LECTURA.test(sentencia))),
          `${JSON.stringify(cuerpo).slice(0, 60)}: el 400 no lee las tablas del negocio`,
        ).toEqual([]);
      }
    });

    it('criterio 5: con la fila del alumno, la de sus matrículas y la de su clase retenidas con FOR UPDATE, la lista responde sin esperar (200 con los mismos alumnos)', async () => {
      const sinRetener = listaDe(await pedir({}));
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.alumnoId,
        ]);
        await retenedor.consultar(
          'SELECT id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
          [A(), alumno.alumnoId],
        );
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.claseId,
        ]);

        const respuestas = await conLimiteCorto(Promise.all(CUERPOS.map(([, cuerpo]) => pedir(cuerpo()))));

        for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        const sinCuerpoVacio = CUERPOS.findIndex(([nombre]) => nombre === '{}');
        expect(listaDe(respuestas[sinCuerpoVacio] as RespuestaCruda).alumnos).toEqual(sinRetener.alumnos);
        expect(await retenedor.sesionesEsperando(), 'ninguna lectura espera una fila').toBe(0);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('el texto buscado no queda en el registro ni en las tablas', () => {
    /** Las peticiones con un texto buscado: éxito (nombre, DNI existente, DNI inexistente) y fallos (400, 403 y 401). */
    const PETICIONES = (): [string, string | undefined, unknown, number][] => [
      ['un nombre que no existe', esc.cookies.secretaria, { texto: NOMBRE_BUSCADO }, 200],
      ['el DNI de un alumno', esc.cookies.secretaria, { texto: alumno.dni }, 200],
      [
        'el DNI del menor con todos los filtros',
        esc.cookies.admin,
        { texto: menor.dni, estado: 'ALUMNO_ACTIVO', pagina: 1 },
        200,
      ],
      ['un DNI que no existe', esc.cookies.secretaria, { texto: DNI_QUE_NO_EXISTE }, 200],
      ['un texto demasiado largo', esc.cookies.secretaria, { texto: TEXTO_DEL_400 }, 400],
      ['un texto con un carácter de control', esc.cookies.secretaria, { texto: TEXTO_CON_CONTROL }, 400],
      [
        'un nombre con la academia en el cuerpo',
        esc.cookies.secretaria,
        { texto: `${NOMBRE_BUSCADO}2`, academiaId: esc.e.B.id },
        400,
      ],
      ['un DNI con una clave de más', esc.cookies.secretaria, { texto: alumno.dni, dni: alumno.dni }, 400],
      ['un DNI con una página inválida', esc.cookies.secretaria, { texto: DNI_QUE_NO_EXISTE, pagina: 0 }, 400],
      ['un nombre del entrenador', esc.cookies.entrenador, { texto: NOMBRE_BUSCADO }, 403],
      ['un DNI del alumno', alumno.cookie, { texto: alumno.dni }, 403],
      ['un nombre sin sesión', undefined, { texto: NOMBRE_BUSCADO }, 401],
    ];

    it('criterio 5: ninguna línea del registro técnico (en debug) lleva el texto buscado, con 200, 400, 403 ni 401, ni el cuerpo de las respuestas', async () => {
      lineas.length = 0;
      const respuestas: RespuestaCruda[] = [];
      for (const [nombre, cookie, cuerpo, estado] of PETICIONES()) {
        const respuesta = await pedirComo(cookie, cuerpo);
        expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(estado);
        respuestas.push(respuesta);
      }

      expect(lineas.length, 'el registro técnico en debug debe tener líneas de estas peticiones').toBeGreaterThan(0);
      const registro = lineas.join('\n');
      for (const secreto of [
        NOMBRE_BUSCADO,
        alumno.dni,
        menor.dni,
        DNI_QUE_NO_EXISTE,
        'ErrorUnicoQxZ',
        'ControlUnicoQxZ',
        'SoloLecturaListaZq',
        'MenorLecturaListaZq',
      ]) {
        expect(registro, `el registro no puede llevar «${secreto}»`).not.toContain(secreto);
      }
      for (const respuesta of respuestas.filter((una) => una.status === 200)) {
        expect(registro, 'el registro no lleva el cuerpo de la respuesta').not.toContain(respuesta.texto);
      }
    });

    it('criterio 5: el texto buscado único no aparece en ninguna tabla después de las peticiones (con éxito o con 400) y no cambia ninguna fila', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (const [nombre, cookie, cuerpo, estado] of PETICIONES()) {
        const respuesta = await pedirComo(cookie, cuerpo);
        expect(respuesta.status, nombre).toBe(estado);
      }

      const despues = await instantanea();
      expect(despues).toEqual(antes);
      const todo = JSON.stringify(despues);
      for (const texto of [NOMBRE_BUSCADO, DNI_QUE_NO_EXISTE, 'ErrorUnicoQxZ', 'ControlUnicoQxZ']) {
        expect(todo, `«${texto}» no puede estar en ninguna tabla`).not.toContain(texto);
      }
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });
  });
});
