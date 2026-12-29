import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima, type Objeto } from '../../utilidades/caja';
import { consultar } from '../../utilidades/modulos';
import { NOVIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import {
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  instantaneaDeLaAcademia,
} from '../../utilidades/escenario-pagos';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { cargarModuloDeCupos, crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { type AppReportes, codigoDe, crearAppReportes } from '../../utilidades/reportes';
import {
  AHORA_034,
  consultaDe034,
  instantanea034,
  R4,
  R5,
  R7,
  rutaDe034,
  sembrar034,
  sembrarAlumnosEnMasa034,
  sembrarMensualidades034,
  type Sembrado034,
} from '../../utilidades/reportes-034';

// Spec 034, criterios 13 y 14 (pruebas obligatorias no protegidas, contra PostgreSQL real): el tope de 5 000 filas de detalle (200 con 5 000 y 422 con 5 001, también en los archivos) y la
// lectura que no espera a una clase ni a una matrícula bloqueadas por otra transacción.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 6 y 14): las faltas sembradas llevan `nivel` y `hora_inicio`, las 14 clases son de lunes a sábado y cada una a una hora distinta. No cambia ninguna comprobación.

const TOPE = 5000;
const NOMBRE_DE_RUTA = { 'asistencia-general': R4, 'asistencia-alumno': R5, mensualidades: R7 } as const;
const CLASES_DEL_TOPE = 14;

describe('el tope de 5 000 filas de detalle de R4 (criterio 13)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let ahora: Date;
  let alumnoId: string;
  let matriculaId: string;
  let claseIds: string[];

  /** Siembra, como dueño, `desde` a `hasta` (números de sesión, de 1 en adelante) como faltas de un alumno: cada sesión es un par (clase, día) distinto, así que cada falta es una sesión. */
  async function sembrarSesiones(desde: number, hasta: number): Promise<void> {
    await ejecutarComo(
      'propietario',
      `INSERT INTO inasistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, registrada_en, asistencia_id, cubierta_en, nivel, hora_inicio)
       SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, c.id, DATE '2026-01-01' + (g / $5::int)::int, TIMESTAMPTZ '2026-12-31 12:00:00-05', NULL, NULL, c.nivel, c.hora_inicio
         FROM generate_series($6::int, $7::int) AS g
         JOIN clases c ON c.academia_id = $1::uuid AND c.id = ($4::uuid[])[1 + (g % $5::int)]`,
      [e.A.id, alumnoId, matriculaId, claseIds, CLASES_DEL_TOPE, desde, hasta],
      { academiaId: e.A.id },
    );
  }

  beforeAll(async () => {
    ahora = enLima('2026-12-31', '10:00');
    ctx = await crearAppReportes({ ahora });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, ahora);
    const alumno = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        nombres: 'Masivo',
        apellidos: 'Del tope',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      },
    );
    alumnoId = alumno.alumnoId;
    matriculaId = alumno.matriculaIds[0] as string;
    claseIds = [];
    for (let i = 0; i < CLASES_DEL_TOPE; i += 1) {
      // Un entrenador por clase: una clase activa por entrenador y bloque (`clases_entrenador_bloque_activo_key`).
      const entrenador = await crearEntrenadorDePrueba(e.A.id);
      const clase = await crearClaseDePrueba(e.A.id, entrenador.id, {
        // Un nivel sin clases en el escenario: así ninguna de las 14 choca con las suyas.
        nivel: 'AVANZADO',
        // 038a: sin domingo (criterio 14) y una hora distinta por clase (una falta por alumno, fecha y hora, criterio 6).
        dia_semana: 1 + (i % 6),
        hora_inicio: `${String(6 + i).padStart(2, '0')}:00`,
      });
      claseIds.push(clase.id);
    }
    // 5 000 sesiones: 358 días de 14 clases (hasta el 24/12/2026), dentro de los 12 meses de 2026.
    await sembrarSesiones(0, TOPE - 1);
  }, 120_000);
  beforeEach(() => {
    ctx.reloj.fijar(ahora);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const consulta = (cuerpo = ''): string => `desde=2026-01-01&hasta=2026-12-31${cuerpo}`;
  const pedir = (formato?: 'xlsx' | 'pdf') => ctx.http.get(rutaDe034(R4, formato, consulta()), cookies.admin);

  it('con exactamente 5 000 sesiones, R4 responde 200 con las 5 000 (y el total de sus faltas) y el Excel sale', async () => {
    const json = await pedir();

    expect(json.status, json.texto.slice(0, 300)).toBe(200);
    expect(json.body?.['sesiones']).toHaveLength(TOPE);
    expect((json.body?.['totales'] as Objeto)['sesiones']).toBe(TOPE);
    expect((json.body?.['totales'] as Objeto)['faltas']).toBe(TOPE);
    expect(json.body?.['porClase']).toHaveLength(CLASES_DEL_TOPE);
    const excel = await pedir('xlsx');
    expect(excel.status, excel.texto.slice(0, 300)).toBe(200);
    expect(excel.cuerpo.length).toBeGreaterThan(50_000);
  }, 120_000);

  it('con 5 001 sesiones, R4 responde 422 REPORTE_DEMASIADO_GRANDE en JSON, Excel y PDF, sin cifras ni archivo, y nada cambia', async () => {
    await sembrarSesiones(TOPE, TOPE);
    const antes = await instantanea034(e);

    const respuestas = [await pedir(), await pedir('xlsx'), await pedir('pdf')];

    for (const respuesta of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
        422,
        'REPORTE_DEMASIADO_GRANDE',
      ]);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(respuesta.texto).not.toContain('"sesiones"');
    }
    expect(await instantanea034(e)).toEqual(antes);
  }, 120_000);

  it('un filtro que deja 5 000 o menos sesiones vuelve a responder 200 aunque el periodo entero se pase', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R4, undefined, consulta(`&claseId=${claseIds[0]}`)), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect((respuesta.body?.['sesiones'] as unknown[]).length).toBeGreaterThan(300);
  });
});

describe('el tope de 5 000 filas de detalle de R7 (criterio 13)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: INSTANTES.viernes27 });
    e = await crearEscenarioDePagos();
    await sembrarMensualidades034(e);
    // Los 6 alumnos de la siembra más 4 994 hacen 5 000 en el listado de noviembre.
    await sembrarAlumnosEnMasa034(e.A.id, e.plan.id, [e.lunes.id, e.miercoles.id, e.viernes.id], TOPE - 6);
    cookies = cookiesDePagos(e, INSTANTES.viernes27);
  }, 180_000);
  beforeEach(() => {
    ctx.reloj.fijar(INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con exactamente 5 000 alumnos, R7 responde 200 con los 5 000; con 5 001, 422 REPORTE_DEMASIADO_GRANDE en JSON, Excel y PDF', async () => {
    const con5000 = await ctx.http.get(rutaDe034(R7), cookies.admin);
    expect(con5000.status, con5000.texto.slice(0, 300)).toBe(200);
    expect(con5000.body?.['alumnos']).toHaveLength(TOPE);

    await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        nombres: 'Uno',
        apellidos: 'Mas',
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      },
    );

    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const respuesta = await ctx.http.get(rutaDe034(R7, formato), cookies.admin);
      expect([respuesta.status, codigoDe(respuesta)], `${formato ?? 'json'}: ${respuesta.texto.slice(0, 200)}`).toEqual(
        [422, 'REPORTE_DEMASIADO_GRANDE'],
      );
      expect(respuesta.headers.get('content-disposition')).toBeNull();
    }
    // Un filtro que baja de 5 000 vuelve a dar 200 (el tope es de las filas del reporte y no de los alumnos de la academia).
    const filtrado = await ctx.http.get(rutaDe034(R7, undefined, 'estado=VENCIDO'), cookies.admin);
    expect(filtrado.status, filtrado.texto.slice(0, 200)).toBe(200);
  }, 240_000);
});

describe('una foto de la base, sin bloqueos (criterio 13)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con las horas (bloquearHorasParaCupo) y las clases de A bloqueadas y las matrículas y las faltas tomadas por otra transacción, R4, R5, R7 y sus archivos responden sin esperar y sin escribir ni auditar', async () => {
    let liberar: () => void = () => undefined;
    const retenida = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    let avisarBloqueo: () => void = () => undefined;
    const bloqueado = new Promise<void>((resolver) => {
      avisarBloqueo = resolver;
    });
    const cupos = await cargarModuloDeCupos();
    const horas = [...new Set(Object.values(s.A.clases).map((clase) => clase.horaInicio))];
    const retenedor = ctx.baseDatos().conAcademia(e.A.id, async (tx) => {
      await cupos.bloquearHorasParaCupo(tx, horas);
      await consultar(tx.cliente, 'SELECT id FROM clases WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE', e.A.id);
      await consultar(
        tx.cliente,
        'SELECT id FROM matriculas WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE',
        e.A.id,
      );
      await consultar(
        tx.cliente,
        'SELECT id FROM inasistencias WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE',
        e.A.id,
      );
      avisarBloqueo();
      await retenida;
    });

    try {
      await bloqueado;
      const antes = await instantaneaDeLaAcademia(e.A.id);
      const rutas = (['asistencia-general', 'asistencia-alumno', 'mensualidades'] as const).flatMap((reporte) =>
        [undefined, 'xlsx', 'pdf'].map((formato) =>
          rutaDe034(
            reporte,
            formato as 'xlsx' | 'pdf' | undefined,
            consultaDe034(NOMBRE_DE_RUTA[reporte], (s.A.alumnos['AL1'] as { id: string }).id),
          ),
        ),
      );
      for (const ruta of rutas) {
        const limite = new Promise<'esperó'>((resolver) => setTimeout(() => resolver('esperó'), 8_000));
        const resultado = await Promise.race([ctx.http.get(ruta, cookies.admin), limite]);

        expect(resultado, `${ruta} esperó a las filas bloqueadas`).not.toBe('esperó');
        expect((resultado as { status: number }).status, ruta).toBe(200);
      }
      expect(await instantaneaDeLaAcademia(e.A.id), 'ningún reporte escribe ni audita').toEqual(antes);
    } finally {
      liberar();
      await retenedor;
    }
  }, 120_000);

  it('cada reporte abre una sola transacción de lectura REPEATABLE READ (una sola foto), también al descargar', async () => {
    const al1 = (s.A.alumnos['AL1'] as { id: string }).id;
    for (const reporte of [R4, R5, R7] as const) {
      for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(rutaDe034(reporte, formato, consultaDe034(reporte, al1)), cookies.admin);

        expect(respuesta.status, `${reporte} ${formato ?? 'json'}`).toBe(200);
        expect(ctx.lecturasAbiertas(), `${reporte} ${formato ?? 'json'}`).toBe(1);
      }
    }
  });
});
