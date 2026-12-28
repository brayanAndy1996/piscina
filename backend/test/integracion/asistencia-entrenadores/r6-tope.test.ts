import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseDatos, type TransaccionAcademia } from '../../../src/infraestructura/prisma';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  codigo,
  crearClase,
  crearUsuario,
  en,
  enLima,
  type Escenario035,
  prepararEscenario,
  sembrarCierre,
} from './utilidades';

// Spec 035b, ronda 1 (R1-1): con más de 5 000 registros, R6 responde 422 sin leer el periodo entero; lo que se descarta después de leer (cubiertos, a la misma hora, cerrados, sin terminar, anulados) no cuenta.
// Los registros se siembran como filas guardadas, que es lo que lee R6 (DT-8): 30 clases (15 horas, dos entrenadores), una sesión por clase y fecha.

const AHORA = enLima('2027-03-15', '10:00');
const DESDE = '2026-03-16';
const AYER = '2027-03-14';
const HOY = '2027-03-15';
const CERRADO_CON_ASISTENCIAS = '2026-05-05';
const CERRADO_CON_FALTAS = '2026-05-07';
const MISMA_HORA = '2026-05-06';
const APARTE = [CERRADO_CON_ASISTENCIAS, CERRADO_CON_FALTAS, MISMA_HORA];
const TODO_EL_PERIODO = `?desde=${DESDE}&hasta=${HOY}`;
/** Como mucho, lo que trae un tramo de 31 días con las 30 clases. */
const UN_TRAMO = 31 * 30;

/** Las sesiones sembrables: `n` numera, por fecha, hora y grupo, las de las fechas del rango que no se apartaron. */
const SESIONES = `
  WITH grupo AS (
    SELECT id, entrenador_id, hora_inicio, hora_fin, (dia_semana = 3)::int AS b FROM clases WHERE academia_id = $1::uuid AND id = ANY($2::uuid[])),
  sesiones AS (
    SELECT d::date AS fecha, g.*, row_number() OVER (ORDER BY d, g.hora_inicio, g.b) AS n
      FROM generate_series($3::date, $4::date, interval '1 day') AS d CROSS JOIN grupo g
     WHERE d::date <> ALL($5::date[]))`;

describe('R6 corta al pasar de 5 000 registros (035b, R1-1)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;
  let clases: string[];
  let cookie: string;
  let restaurar: (() => void) | undefined;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx, { horas: [], conAlumnos: false });
    const e2 = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Rosa', 'Tito');
    clases = [];
    for (let h = 6; h <= 20; h += 1) {
      const hora = `${String(h).padStart(2, '0')}:00`;
      clases.push((await crearClase(esc.A.id, esc.e1.id, hora, { dia: 2 })).id);
      clases.push((await crearClase(esc.A.id, e2.id, hora, { dia: 3 })).id);
    }
    cookie = en(ctx, esc, AHORA).admin;
  });
  afterEach(() => {
    restaurar?.();
    restaurar = undefined;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  interface Cuales {
    desde?: string;
    hasta?: string;
    donde?: string;
    apartadas?: readonly string[];
  }

  const parametros = ({ desde = DESDE, hasta = AYER, apartadas = APARTE }: Cuales) => [
    esc.A.id,
    clases,
    desde,
    hasta,
    [...apartadas],
  ];

  async function sembrarAsistencias(cuales: Cuales, anulada = false): Promise<void> {
    await ejecutarComo(
      'propietario',
      `${SESIONES}
       INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, estado_llegada, metodo, registrado_por, registrado_en,
                                           clave_idempotencia, anulada_en, anulada_por, motivo_anulacion)
       SELECT gen_random_uuid(), $1::uuid, entrenador_id, id, fecha, hora_inicio, hora_fin, 'TITULAR', (fecha + hora_inicio) AT TIME ZONE 'America/Lima', 'PUNTUAL', 'QR', $6::uuid, now(), gen_random_uuid(),
              CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN $6::uuid END, CASE WHEN $7 THEN 'Se leyó a otra persona' END
         FROM sesiones WHERE ${cuales.donde ?? 'true'}`,
      [...parametros(cuales), esc.admin.id, anulada],
      { academiaId: esc.A.id },
    );
  }

  async function sembrarFaltas(cuales: Cuales): Promise<void> {
    await ejecutarComo(
      'propietario',
      `${SESIONES}
       INSERT INTO faltas_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, registrada_en)
       SELECT gen_random_uuid(), $1::uuid, entrenador_id, id, fecha, hora_inicio, hora_fin, now() FROM sesiones WHERE ${cuales.donde ?? 'true'}`,
      parametros(cuales),
      { academiaId: esc.A.id },
    );
  }

  /** En cada hora de `MISMA_HORA`, el primer entrenador tiene falta en su clase y cubre la del otro: solo cuenta el reemplazo (18, h). */
  async function sembrarMismaHora(): Promise<void> {
    await sembrarFaltas({ desde: MISMA_HORA, hasta: MISMA_HORA, apartadas: [], donde: 'b = 0' });
    await ejecutarComo(
      'propietario',
      `INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, metodo, motivo, registrado_por, registrado_en, clave_idempotencia)
       SELECT gen_random_uuid(), academia_id, $3::uuid, id, $4::date, hora_inicio, hora_fin, 'REEMPLAZO', now(), 'MANUAL', 'Cubre', $5::uuid, now(), gen_random_uuid()
         FROM clases WHERE academia_id = $1::uuid AND id = ANY($2::uuid[]) AND dia_semana = 3`,
      [esc.A.id, clases, esc.e1.id, MISMA_HORA, esc.admin.id],
      { academiaId: esc.A.id },
    );
  }

  /** De lo que se descarta, con asistencias: un día cerrado, lo de hoy que no terminó y anuladas. */
  async function sembrarDescartadas(): Promise<void> {
    await sembrarCierre(esc, CERRADO_CON_ASISTENCIAS);
    await sembrarAsistencias({ desde: CERRADO_CON_ASISTENCIAS, hasta: CERRADO_CON_ASISTENCIAS, apartadas: [] });
    await sembrarAsistencias({ desde: HOY, hasta: HOY, donde: `hora_fin > '10:00'` });
    await sembrarAsistencias({ donde: 'n <= 1000' }, true);
  }

  /** Cuenta las filas que la API trae de las dos tablas de registros y mira si leyó las particulares. */
  function espiar() {
    const leido = { filas: 0, particulares: false };
    const baseDatos = ctx.app.get(BaseDatos, { strict: false });
    // Del prototipo: el espía de una prueba anterior queda puesto en la instancia aunque se restaure.
    const original: BaseDatos['conAcademia'] = BaseDatos.prototype.conAcademia.bind(baseDatos);
    const espia = vi
      .spyOn(baseDatos, 'conAcademia')
      .mockImplementation((academiaId, trabajo, opciones) =>
        original(academiaId, (tx) => trabajo({ academiaId: tx.academiaId, cliente: contando(tx, leido) }), opciones),
      );
    restaurar = () => espia.mockRestore();
    return leido;
  }

  function contando(tx: TransaccionAcademia, leido: { filas: number; particulares: boolean }) {
    return new Proxy({} as TransaccionAcademia['cliente'], {
      get(_, nombre) {
        if (nombre !== '$queryRaw') return Reflect.get(tx.cliente, nombre) as unknown;
        return async (partes: TemplateStringsArray, ...valores: unknown[]) => {
          const filas = await tx.cliente.$queryRaw<unknown[]>(partes, ...valores);
          const sql = Array.isArray(partes) ? partes.join(' ') : JSON.stringify(partes);
          // Las que traen filas enteras; la cuenta del piso (`SELECT count`) no.
          if (/SELECT (id|entrenador_id)::text[^]*FROM (asistencias|faltas)_entrenador/.test(sql)) {
            leido.filas += filas.length;
          }
          if (sql.includes('clases_particulares')) leido.particulares = true;
          return filas;
        };
      },
    });
  }

  const r6 = (consulta = '') =>
    ctx.http.get(`/api/reportes/asistencia-entrenadores${TODO_EL_PERIODO}${consulta}`, { cookie });

  async function exigir200(consulta = '') {
    const respuesta = await r6(consulta);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as unknown as { registros: unknown[]; totales: Record<string, number> };
  }

  async function exigir422(consulta = ''): Promise<void> {
    const respuesta = await r6(consulta);
    expect([respuesta.status, codigo(respuesta)]).toEqual([422, 'REPORTE_DEMASIADO_GRANDE']);
    expect(respuesta.body?.['detalles']).toEqual({ tope: 5000 });
  }

  it('5 000 registros con descartados de toda clase de sobra: 200 sin recortar; con uno más, 422', async () => {
    // 4 977 de las sesiones corrientes (dos de cada tres, asistencia; la otra, falta), 15 reemplazos a la misma hora y las 8 de hoy ya terminadas: 5 000.
    await sembrarAsistencias({ donde: 'n <= 4977 AND n % 3 <> 0' });
    await sembrarFaltas({ donde: 'n <= 4977 AND n % 3 = 0' });
    await sembrarFaltas({ donde: 'n <= 1500 AND n % 3 <> 0' }); // cubiertas
    await sembrarMismaHora();
    await sembrarAsistencias({ desde: HOY, hasta: HOY, donde: `hora_fin <= '10:00'` });
    await sembrarDescartadas();
    await sembrarCierre(esc, CERRADO_CON_FALTAS);
    await sembrarFaltas({ desde: CERRADO_CON_FALTAS, hasta: CERRADO_CON_FALTAS, apartadas: [] });
    await sembrarFaltas({ desde: HOY, hasta: HOY, donde: `hora_fin > '10:00'` });

    const cuerpo = await exigir200();
    expect(cuerpo.registros).toHaveLength(5000);
    expect(cuerpo.totales).toMatchObject({ dictadas: 3326, reemplazos: 15, faltas: 1659 });

    await sembrarFaltas({ donde: 'n = 4980' });
    await exigir422();
    const excel = await ctx.http.get(`/api/reportes/asistencia-entrenadores/xlsx${TODO_EL_PERIODO}`, { cookie });
    expect([excel.status, codigo(excel)]).toEqual([422, 'REPORTE_DEMASIADO_GRANDE']);
  });

  it('5 000 asistencias y muchas descartadas: 200; con 5 001, 422 sin traer ni una fila', async () => {
    await sembrarAsistencias({ donde: 'n <= 5000' });
    await sembrarDescartadas();
    expect((await exigir200()).registros).toHaveLength(5000);

    await sembrarAsistencias({ donde: 'n = 5001' });
    const leido = espiar();
    await exigir422();
    expect(leido).toEqual({ filas: 0, particulares: false });
  });

  it('con 10 000 faltas y nadie que marque: 422 leyendo como mucho un tramo de más', async () => {
    await sembrarFaltas({});
    const leido = espiar();
    await exigir422();
    expect(leido.filas).toBeGreaterThan(5000);
    expect(leido.filas).toBeLessThanOrEqual(5000 + UN_TRAMO);
    expect(leido.particulares).toBe(false);
  });

  it('el tope es de lo filtrado: 6 000 entre dos entrenadores dan 422, y 3 000 de cada uno, 200', async () => {
    await sembrarAsistencias({ donde: 'n <= 6000' });
    await exigir422();
    expect((await exigir200(`&entrenadorId=${esc.e1.id}`)).registros).toHaveLength(3000);
    expect((await exigir200(`&entrenadorId=${esc.e1.id.toUpperCase()}`)).registros).toHaveLength(3000);
    expect((await exigir200(`&entrenadorId=${randomUUID()}`)).registros).toEqual([]);
  });
});
