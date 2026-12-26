// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): cada matrícula sembrada lleva su cobro de un mes. No cambia lo que se comprueba.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sqlMatriculasConCobro } from '../../utilidades/cobros-sql';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  en,
  enLima,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  type AlumnoSembrado,
  DICIEMBRE,
  listadoDe,
  NOVIEMBRE,
  OCTUBRE,
  rutaListado,
  sembrarAlumno,
} from '../../utilidades/escenario-cierre';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
} from '../../utilidades/escenario-renovacion';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import {
  exigirRutaDeLaLista,
  idsDeLaLista,
  type ListaApi,
  listaDe,
  pedirLista,
  POR_PAGINA,
} from '../../utilidades/lista-alumnos';

// Pruebas no protegidas de la 025a: criterios 7 a 14 de la 025a y la medición con 3 000 alumnos del riesgo de DT-3: orden, paginación, el estado frente a GET /api/mensualidades,
// los bordes de Lima con el proceso en otra zona, filtros y combinaciones. Los criterios críticos (1 a 6) los cubren las pruebas protegidas de esta carpeta.

const ENERO = { anio: 2027, mes: 1 } as const;
const FEBRERO = { anio: 2027, mes: 2 } as const;
const ZONA_ORIGINAL = process.env['TZ'];

describe('la lista de alumnos (025a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieEn = (instante: Date) => en(ctx, esc, instante).secretaria;
  const pedir = (cuerpo?: unknown, instante: Date = INSTANTES.viernes27) =>
    pedirLista(ctx.app, cookieEn(instante), cuerpo);
  const sembrar = (spec: Partial<AlumnoSembrado> & { apellidos: string }) =>
    sembrarAlumno(esc, { estado: 'ALUMNO_ACTIVO', matriculas: [], ...spec });
  const actualizar = (alumnoId: string, asignacion: string, parametros: unknown[] = []) =>
    ejecutarComo(
      'propietario',
      `UPDATE alumnos SET ${asignacion} WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [A(), alumnoId, ...parametros],
      { academiaId: A() },
    );

  /** Una carga masiva recién hecha no tiene estadísticas: como en producción (donde el autovacuum las mantiene), se analizan para que el plan sea el real. */
  const analizarTablas = async (): Promise<void> => {
    await ejecutarComo('propietario', 'ANALYZE alumnos');
    await ejecutarComo('propietario', 'ANALYZE matriculas');
  };

  /** Inserta `cantidad` alumnos de A de un golpe (apellidos `Masa0001`, DNI `7xxxxxxx`), cada uno con su matrícula `VIGENTE` de noviembre si `conMatricula`. */
  async function sembrarEnMasa(cantidad: number, conMatricula: boolean): Promise<void> {
    const creado = new Date('2026-11-11T15:00:00.000Z');
    await ejecutarComo(
      'propietario',
      `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, '7' || lpad(n::text, 7, '0'), 'Nombre' || n, 'Masa' || lpad(n::text, 5, '0'), DATE '2000-01-15', '987654321',
              'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, $2, $2
         FROM generate_series(1, $3::int) AS n`,
      [A(), creado, cantidad],
      { academiaId: A() },
    );
    if (!conMatricula) {
      await analizarTablas();
      return;
    }
    await ejecutarComo(
      'propietario',
      (() => {
        const conCobro = sqlMatriculasConCobro(
          `SELECT gen_random_uuid() AS id, a.academia_id, a.id AS alumno_id, $2::uuid AS plan_id, NULL::uuid AS solicitud_id, 2026 AS anio,
                  11 AS mes, DATE '2026-11-01' AS fecha_inicio, DATE '2026-11-30' AS fecha_fin, 12 AS clases_totales, 0 AS clases_usadas,
                  120.00::numeric AS precio_plan, 120.00::numeric AS monto_calculado, 'VIGENTE'::estado_matricula AS estado,
                  NULL::timestamptz AS reserva_vence_en, $3::timestamptz AS creado_en, $3::timestamptz AS actualizado_en
             FROM alumnos a WHERE a.academia_id = $1::uuid AND a.apellidos LIKE 'Masa%'`,
        );
        return `WITH ${conCobro.ctes} ${conCobro.insertar}`;
      })(),
      [A(), esc.e.plan.id, creado],
      { academiaId: A() },
    );
    await analizarTablas();
  }

  describe('criterio 7: orden', () => {
    it('por apellidos y nombres con la ordenación del español (no la de la base), y por id si empatan, sin importar el orden de inserción', async () => {
      const apellidos = ['Ortiz', 'Núñez', 'Alvarez', 'Zúñiga', 'Álvarez', 'Nuñez', 'alvarado'];
      for (const apellido of apellidos) await sembrar({ apellidos: apellido, nombres: 'Ana' });
      const gemelos = [
        await sembrar({ apellidos: 'Gemelo', nombres: 'Dos' }),
        await sembrar({ apellidos: 'Gemelo', nombres: 'Dos' }),
      ];

      const lista = listaDe(await pedir({}));

      expect(lista.alumnos.map((fila) => fila.apellidos)).toEqual([
        'alvarado',
        'Alvarez',
        'Álvarez',
        'Gemelo',
        'Gemelo',
        'Nuñez',
        'Núñez',
        'Ortiz',
        'Zúñiga',
      ]);
      const idsGemelos = lista.alumnos.filter((fila) => fila.apellidos === 'Gemelo').map((fila) => fila.id);
      expect(idsGemelos).toEqual(gemelos.map((g) => g.alumnoId).sort());
    });

    it('los nombres desempatan los apellidos iguales', async () => {
      await sembrar({ apellidos: 'Mamani', nombres: 'Zoe' });
      await sembrar({ apellidos: 'Mamani', nombres: 'Ana' });

      const lista = listaDe(await pedir({}));

      expect(lista.alumnos.map((fila) => fila.nombres)).toEqual(['Ana', 'Zoe']);
    });
  });

  describe('criterio 8: paginación', () => {
    it('con 121 alumnos: la 1 y la 2 traen 50, la 3 trae 21, la 4 queda vacía con el total (200) y recorrer las páginas da a cada uno una sola vez', async () => {
      await sembrarEnMasa(121, false);
      const vistos: string[] = [];

      for (const [pagina, cantidad] of [
        [1, 50],
        [2, 50],
        [3, 21],
        [4, 0],
      ] as const) {
        const respuesta = await pedir({ pagina });
        const lista = listaDe(respuesta);
        expect([lista.pagina, lista.porPagina, lista.total, lista.alumnos.length], `página ${pagina}`).toEqual([
          pagina,
          POR_PAGINA,
          121,
          cantidad,
        ]);
        vistos.push(...idsDeLaLista(respuesta));
      }

      expect(new Set(vistos).size).toBe(121);
      const sinPagina = listaDe(await pedir({}));
      expect(sinPagina.pagina).toBe(1);
      expect(sinPagina.alumnos.map((fila) => fila.apellidos)).toEqual(
        Array.from({ length: 50 }, (_, i) => `Masa${String(i + 1).padStart(5, '0')}`),
      );
      expect(listaDe(await pedir({ pagina: 3 })).alumnos[0]?.apellidos).toBe('Masa00101');
    });

    it.each([0, -1, 1.5, '2', null, 10001])(
      'pagina %j responde 400 SOLICITUD_INVALIDA con el campo pagina',
      async (pagina) => {
        const respuesta = await pedir({ pagina });

        expect([respuesta.status, respuesta.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(JSON.stringify(respuesta.body)).toContain('pagina');
      },
    );

    it('la página 10 000 es válida y está vacía', async () => {
      const lista = listaDe(await pedir({ pagina: 10000 }));

      expect([lista.pagina, lista.alumnos]).toEqual([10000, []]);
    });
  });

  describe('criterio 9: el estado de la mensualidad es el de GET /api/mensualidades', () => {
    it('para cada alumno de la semilla, en tres instantes, la fila coincide con la del listado de mensualidades (o es null si ahí no sale)', async () => {
      const conM = await sembrar({
        apellidos: 'PagoM',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 2 }],
      });
      const conMyM1 = await sembrar({
        apellidos: 'PagoMyM1',
        matriculas: [
          { mes: NOVIEMBRE, estado: 'VIGENTE' },
          { mes: DICIEMBRE, estado: 'VIGENTE' },
        ],
      });
      const vencido = await sembrar({
        apellidos: 'Vencido',
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA' }],
      });
      const nada = await sembrar({
        apellidos: 'SinNada',
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: { anio: 2026, mes: 9 }, estado: 'FINALIZADA' }],
      });
      const inactivo = await sembrar({
        apellidos: 'Inactivo',
        estado: 'INACTIVO',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      });
      const sinMatriculas = await sembrar({ apellidos: 'SinMatriculas' });
      const enVerificacion = await crearAlumnoDeNoviembre(ctx, esc, {
        apellidos: 'EnVerificacion',
        nombres: 'Eva',
        dni: '38000001',
      });
      await abrirCajaPara(esc, INSTANTES.viernes27);
      const registro = await registrarRenovacion(
        ctx,
        esc,
        'YAPE',
        cookieEn(INSTANTES.viernes27),
        enVerificacion.alumnoId,
      );
      expect(registro.respuesta.status, registro.respuesta.texto.slice(0, 300)).toBe(201);

      const instantes = [enLima('2026-11-15', '10:00'), INSTANTES.viernes27, INSTANTES.primeroDeDiciembre];
      const vistos = new Set<string | null>();
      for (const instante of instantes) {
        const cookie = cookieEn(instante);
        const mensualidades = listadoDe(await ctx.http.get(rutaListado(), { cookie }));
        const deListado = new Map(mensualidades.alumnos.map((fila) => [fila.alumnoId, fila.estado]));
        const respuesta = await pedirLista(ctx.app, cookie, {});
        const lista = listaDe(respuesta);

        expect(lista.mes, instante.toISOString()).toBe(mensualidades.mes);
        expect(lista.alumnos.length, instante.toISOString()).toBe(7);
        for (const fila of lista.alumnos) {
          expect(fila.mensualidad, `${fila.apellidos} el ${instante.toISOString()}`).toBe(
            deListado.get(fila.id) ?? null,
          );
          vistos.add(fila.mensualidad);
        }
        expect(
          lista.alumnos.find((fila) => fila.id === inactivo.alumnoId)?.mensualidad,
          'un INACTIVO con la mensualidad pagada no tiene estado',
        ).toBeNull();
        expect(lista.alumnos.find((fila) => fila.id === sinMatriculas.alumnoId)?.mensualidad).toBeNull();
      }
      expect([...vistos].sort()).toEqual(['AL_DIA', 'PENDIENTE_VERIFICACION', 'POR_VENCER', 'VENCIDO', null].sort());
      // Con noviembre en curso, el 27/11: quien pagó noviembre está por vencer; con diciembre pagado, al día; octubre, vencido.
      const el27 = listaDe(await pedir({}));
      const estadoDe = (alumnoId: string) => el27.alumnos.find((fila) => fila.id === alumnoId)?.mensualidad;
      expect([
        estadoDe(conM.alumnoId),
        estadoDe(conMyM1.alumnoId),
        estadoDe(vencido.alumnoId),
        estadoDe(nada.alumnoId),
        estadoDe(enVerificacion.alumnoId),
      ]).toEqual(['POR_VENCER', 'AL_DIA', 'VENCIDO', null, 'PENDIENTE_VERIFICACION']);
    });
  });

  describe.each(['UTC', 'Asia/Tokyo'])('criterio 10: bordes de Lima con el proceso en TZ=%s', (zona) => {
    beforeEach(() => {
      process.env['TZ'] = zona;
    });
    afterAll(() => {
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const estadoEn = async (alumnoId: string, instante: Date): Promise<[string | null | undefined, string]> => {
      const lista = listaDe(await pedir({}, instante));
      return [lista.alumnos.find((fila) => fila.id === alumnoId)?.mensualidad, lista.mes];
    };

    it('diciembre pagado y enero no, con 5 días por vencer: AL_DIA hasta el 26/12 23:59:59.999, POR_VENCER desde el 27/12, el 31/12 a las 19:30 sigue en 2026-12 y el 01/01 a las 00:00 es VENCIDO de 2027-01', async () => {
      const alumno = await sembrar({ apellidos: 'Diciembre', matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }] });

      expect(await estadoEn(alumno.alumnoId, enLima('2026-12-26', '23:59:59.999'))).toEqual(['AL_DIA', '2026-12']);
      expect(await estadoEn(alumno.alumnoId, enLima('2026-12-27', '00:00:00.000'))).toEqual(['POR_VENCER', '2026-12']);
      const finDeAnio = enLima('2026-12-31', '19:30');
      expect(finDeAnio.toISOString()).toBe('2027-01-01T00:30:00.000Z');
      expect(await estadoEn(alumno.alumnoId, finDeAnio)).toEqual(['POR_VENCER', '2026-12']);
      expect(await estadoEn(alumno.alumnoId, enLima('2026-12-31', '23:59:59.999'))).toEqual(['POR_VENCER', '2026-12']);
      expect(await estadoEn(alumno.alumnoId, enLima('2027-01-01', '00:00:00.000'))).toEqual(['VENCIDO', '2027-01']);
    });

    it('quien pagó enero pasa a AL_DIA en ese instante (el 01/01 a las 00:00 de Lima)', async () => {
      const alumno = await sembrar({
        apellidos: 'Enero',
        matriculas: [
          { mes: DICIEMBRE, estado: 'VIGENTE' },
          { mes: ENERO, estado: 'VIGENTE' },
        ],
      });

      expect(await estadoEn(alumno.alumnoId, enLima('2026-12-31', '23:59:59.999'))).toEqual(['AL_DIA', '2026-12']);
      expect(await estadoEn(alumno.alumnoId, enLima('2027-01-01', '00:00:00.000'))).toEqual(['AL_DIA', '2027-01']);
    });

    it('con 15 días por vencer, en febrero de 2027 es POR_VENCER desde el 14/02; con 1, solo el 28/02; el cambio vale en la siguiente petición', async () => {
      const alumno = await sembrar({ apellidos: 'Febrero', matriculas: [{ mes: FEBRERO, estado: 'VIGENTE' }] });

      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-13', '12:00')))[0]).toBe('AL_DIA');
      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-27', '12:00')))[0]).toBe('POR_VENCER');
      await fijarConfiguracion(A(), { diasPorVencer: 15 });
      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-13', '23:59:59.999')))[0]).toBe('AL_DIA');
      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-14', '00:00:00.000')))[0]).toBe('POR_VENCER');
      await fijarConfiguracion(A(), { diasPorVencer: 1 });
      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-27', '23:59:59.999')))[0]).toBe('AL_DIA');
      expect((await estadoEn(alumno.alumnoId, enLima('2027-02-28', '00:00:00.000')))[0]).toBe('POR_VENCER');
    });
  });

  describe('criterios 11 a 14: filtros y combinaciones', () => {
    let ids: Record<string, string>;
    beforeEach(async () => {
      const ana = await sembrar({
        apellidos: 'Pérez Soto',
        nombres: 'Ana María',
        dni: '41000001',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      });
      const jose = await sembrar({ apellidos: 'Nuñez', nombres: 'José', dni: '41000002' });
      // El nombre guardado en NFD (la `e` con su tilde combinada).
      await actualizar(jose.alumnoId, `nombres = $3, apellidos = $4`, ['José', 'Nuñez']);
      const luis = await sembrar({
        apellidos: 'Gómez',
        nombres: 'Luis',
        dni: '41000003',
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA' }],
      });
      await actualizar(luis.alumnoId, `nivel = 'AVANZADO'::nivel_natacion, foto_clave = $3`, ['fotos/luis.jpg']);
      const rosa = await sembrar({ apellidos: 'Díaz', nombres: 'Rosa', dni: '41000004', estado: 'INACTIVO' });
      const raro = await sembrar({ apellidos: '100% Real_x', nombres: 'Teo', dni: '41000005' });
      await actualizar(raro.alumnoId, `nivel = 'INTERMEDIO'::nivel_natacion`);
      ids = { ana: ana.alumnoId, jose: jose.alumnoId, luis: luis.alumnoId, rosa: rosa.alumnoId, raro: raro.alumnoId };
    });

    const idsDe = async (cuerpo: unknown): Promise<string[]> => idsDeLaLista(await pedir(cuerpo));
    const totalDe = async (cuerpo: unknown): Promise<number> => listaDe(await pedir(cuerpo)).total;

    it('criterio 11: busca por parte del nombre sin tildes ni mayúsculas, en cualquier orden, y encuentra el nombre guardado en NFD', async () => {
      expect(await idsDe({ texto: 'perez ana' })).toEqual([ids['ana']]);
      expect(await idsDe({ texto: 'MARÍA PÉREZ' })).toEqual([ids['ana']]);
      expect(await idsDe({ texto: 'nuñez jose' })).toEqual([ids['jose']]);
      expect(await idsDe({ texto: 'JOSÉ NÚÑEZ' })).toEqual([ids['jose']]);
      expect(await idsDe({ texto: 'nunez' })).toEqual([ids['jose']]);
      expect(await idsDe({ texto: 'zzzz' })).toEqual([]);
    });

    it('criterio 11: con 8 dígitos busca ese DNI y solo ese; 7 dígitos no buscan por DNI; el DNI buscado no vuelve en la respuesta', async () => {
      const respuesta = await pedir({ texto: '41000003' });

      expect(idsDeLaLista(respuesta)).toEqual([ids['luis']]);
      expect(respuesta.texto).not.toContain('41000003');
      expect(await idsDe({ texto: '4100000' })).toEqual([]);
      expect(await idsDe({ texto: '41000009' })).toEqual([]);
    });

    it('criterio 11: %, _ y \\ se buscan como texto: %% no trae a todos', async () => {
      expect(await totalDe({ texto: '%%' })).toBe(0);
      expect(await idsDe({ texto: '100%' })).toEqual([ids['raro']]);
      expect(await idsDe({ texto: 'real_x' })).toEqual([ids['raro']]);
      expect(await totalDe({ texto: 'real_' })).toBe(1);
      expect(await totalDe({ texto: 're_l' })).toBe(0);
      expect(await totalDe({ texto: '\\' + '\\' })).toBe(0);
    });

    it('criterio 11: las palabras más allá de la quinta se ignoran y un texto vacío o en blanco no filtra', async () => {
      expect(await idsDe({ texto: 'ana maria perez soto a ninguna-palabra-existe' })).toEqual([ids['ana']]);
      expect(await totalDe({ texto: '   ' })).toBe(5);
      expect(await totalDe({ texto: '' })).toBe(5);
    });

    it.each([
      ['a'],
      ['x'.repeat(61)],
      ['ab\ncd'],
      [12345678],
      [null],
      ['\u200b\u200b'],
      ['a\u200b'],
      ['\u2800\u2800'],
      ['a\u202e'],
      ['a\u200e'],
      ['a\u3164'],
      ['a\u00ad'],
      ['\u00e1'],
    ])('criterio 11: texto %j responde 400 con el campo texto', async (texto) => {
      const respuesta = await pedir({ texto });

      expect([respuesta.status, respuesta.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(JSON.stringify(respuesta.body)).toContain('texto');
    });

    it('criterio 12: estado, nivel y foto filtran cada uno (INACTIVO sale en la lista y CLIENTE no es un valor)', async () => {
      expect(await idsDe({ estado: 'ALUMNO_VENCIDO' })).toEqual([ids['luis']]);
      expect(await idsDe({ estado: 'INACTIVO' })).toEqual([ids['rosa']]);
      expect(await totalDe({ estado: 'ALUMNO_ACTIVO' })).toBe(3);
      expect(await idsDe({ nivel: 'AVANZADO' })).toEqual([ids['luis']]);
      expect(await idsDe({ nivel: 'INTERMEDIO' })).toEqual([ids['raro']]);
      expect(await totalDe({ nivel: 'BASICO' })).toBe(3);
      expect(await idsDe({ conFoto: true })).toEqual([ids['luis']]);
      expect(await totalDe({ conFoto: false })).toBe(4);
    });

    it.each([
      ['estado', { estado: 'CLIENTE' }],
      ['nivel', { nivel: 'CROLL' }],
      ['conFoto', { conFoto: 'true' }],
      ['conFoto', { conFoto: null }],
      ['mensualidad', { mensualidad: 'VIGENTE' }],
    ])('criterios 12 y 13: un valor inválido de %s responde 400 con su campo', async (campo, cuerpo) => {
      const respuesta = await pedir(cuerpo);

      expect([respuesta.status, respuesta.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(JSON.stringify(respuesta.body)).toContain(campo);
    });

    it('criterio 13: la mensualidad filtra con los bordes de Lima y SIN_MENSUALIDAD deja a quienes tienen null (el INACTIVO también)', async () => {
      // El 27/11: Ana pagó noviembre (POR_VENCER); Luis pagó octubre y no noviembre (VENCIDO); el resto no tiene mensualidad.
      expect(await idsDe({ mensualidad: 'POR_VENCER' })).toEqual([ids['ana']]);
      expect(await idsDe({ mensualidad: 'VENCIDO' })).toEqual([ids['luis']]);
      expect(await totalDe({ mensualidad: 'AL_DIA' })).toBe(0);
      expect(await totalDe({ mensualidad: 'PENDIENTE_VERIFICACION' })).toBe(0);
      expect((await idsDe({ mensualidad: 'SIN_MENSUALIDAD' })).sort()).toEqual(
        [ids['jose'], ids['rosa'], ids['raro']].sort(),
      );
      // A mitad de mes, la misma Ana está al día.
      expect(
        listaDe(await pedir({ mensualidad: 'AL_DIA' }, enLima('2026-11-15', '10:00'))).alumnos.map((f) => f.id),
      ).toEqual([ids['ana']]);
    });

    it('criterio 14: los filtros se combinan con «y»; total y páginas cuentan solo a quienes cumplen todos', async () => {
      expect(await idsDe({ estado: 'ALUMNO_ACTIVO', mensualidad: 'SIN_MENSUALIDAD', nivel: 'BASICO' })).toEqual([
        ids['jose'],
      ]);
      expect(await totalDe({ texto: 'ana', nivel: 'AVANZADO' })).toBe(0);
      expect(
        await idsDe({
          texto: 'gomez',
          conFoto: true,
          estado: 'ALUMNO_VENCIDO',
          mensualidad: 'VENCIDO',
          nivel: 'AVANZADO',
        }),
      ).toEqual([ids['luis']]);
      const vacia = listaDe(await pedir({ conFoto: true, pagina: 2 }));
      expect([vacia.total, vacia.alumnos]).toEqual([1, []]);
    });

    it('criterio 14: {} y un cuerpo sin pagina dan la página 1 sin filtros', async () => {
      const sinNada = listaDe(await pedir({}));
      const conFiltro = listaDe(await pedir({ nivel: 'BASICO' }));

      expect([sinNada.pagina, sinNada.total, sinNada.porPagina]).toEqual([1, 5, 50]);
      expect(conFiltro.pagina).toBe(1);
    });

    it.each([
      ['academiaId', { academiaId: randomUUID() }],
      ['dni', { dni: '41000001' }],
      ['orden', { orden: 'nombres' }],
      ['porPagina', { porPagina: 10 }],
      ['limite', { limite: 10 }],
      ['un arreglo', []],
      ['null', null],
      ['un texto', 'ana'],
    ])('criterio 14: un cuerpo con %s se rechaza con 400 SOLICITUD_INVALIDA', async (_nombre, cuerpo) => {
      const respuesta = await pedirLista(ctx.app, cookieEn(INSTANTES.viernes27), cuerpo, {
        headers: { 'content-type': 'application/json' },
        cuerpoCrudo: JSON.stringify(cuerpo),
      });

      expect([respuesta.status, respuesta.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('medición con 3 000 alumnos (riesgo de DT-3)', () => {
    it('la primera página responde en menos de 1 s con 3 000 alumnos con su matrícula de noviembre, y el total es 3 000', async () => {
      await sembrarEnMasa(3000, true);
      await pedir({});

      const inicio = performance.now();
      const respuesta = await pedir({ mensualidad: 'POR_VENCER' });
      const duracion = performance.now() - inicio;

      const lista: ListaApi = listaDe(respuesta);
      expect([lista.total, lista.alumnos.length]).toEqual([3000, 50]);
      expect(duracion, `la lista tardó ${Math.round(duracion)} ms`).toBeLessThan(1000);
    });
  });
});
