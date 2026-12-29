// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 35, 37 y 38; D-43 punto 9, aprobada por Bryan el 22/12/2026): R11, el dashboard y la ocupación de la semana son por día y hora; los filtros de clase, nivel y entrenador son 400.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import { AHORA_034, MES_034 } from '../../utilidades/reportes-034';
import {
  type Academia034b,
  comprobarR11,
  exigirRutasDe034b,
  filaDeR11Json,
  R11,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
  totalesDeR11,
} from '../../utilidades/reportes-034b';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterios 37 y 38 (críticos; antes criterio 26 de la 034): R11 cuadra con el dashboard y con la ocupación de la semana. En el mismo instante, sin filtros, cada día y hora de R11 tiene el mismo `cupo`, `ocupados` y `libres` que en `ocupacion.horas` del dashboard y que las `horas` de
// `GET /api/clases/ocupacion`. Si la ocupación pasa el cupo, `libres` es 0 y `ocupados` se muestra tal cual. Las matrículas de M+1 y los lugares apartados para los titulares (D-06, D-40) no cuentan.
// Criterio 25 (parte crítica por la cifra): `pagados` (matrículas de M `VIGENTE`), `reservados` (`RESERVADA` que ocupan cupo: pago en verificación o reserva de 24 horas sin vencer, RN-28), `extras` (el mayor número de recuperaciones
// agendadas, asistencias en otro horario y afectados de recuperaciones de cierre de un mismo día de M, desde hoy), `ocupados` = `pagados` + `reservados` + `extras`, `libres` y `porcentajeOcupacion` = `ocupados` × 100 ÷ `cupo`; `desde` y `hasta` son M.
// Lecturas elegidas: (1) «ahora» es el 11/11/2026 a las 10:00 de Lima; las filas esperadas de A y de B están escritas aparte en `sembrar034b`; (2) se comprueban también contra las pantallas de las que salen; (3) el borde del mes se prueba con el 30/11/2026 a las 23:59:59.999 y
// el 01/12/2026 a las 00:00 de Lima: R11 y el dashboard cambian de mes a la vez.

type Cookies = ReturnType<typeof cookiesDePagos>;

interface HoraDelPanel {
  diaSemana: number;
  horaInicio: string;
  cupo: number | null;
  ocupados: number;
  libres: number;
}

const cifrasDeHora = (h: HoraDelPanel) => ({
  diaSemana: h.diaSemana,
  horaInicio: h.horaInicio,
  cupo: h.cupo,
  ocupados: h.ocupados,
  libres: h.libres,
});

describe('R11 cuadra con el dashboard y con la ocupación de la semana (criterios 37 y 38)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: Cookies;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034b(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r11 = (cookie: string, consulta = '') => ctx.http.get(rutaDe034b(R11, undefined, consulta), cookie);
  const dashboard = async (cookie: string): Promise<{ mes: string; horas: HoraDelPanel[] }> => {
    const respuesta = await ctx.http.get('/api/dashboard', cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const cuerpo = respuesta.body as Objeto;
    return { mes: String(cuerpo['mes']), horas: (cuerpo['ocupacion'] as Objeto)['horas'] as HoraDelPanel[] };
  };
  const horasDeLaSemana = async (cookie: string): Promise<HoraDelPanel[]> => {
    const respuesta = await ctx.http.get('/api/clases/ocupacion', cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as Objeto)['horas'] as HoraDelPanel[];
  };

  /** R11 contra el dashboard y la ocupación de la semana del mismo instante, día y hora por día y hora y en el mismo orden. */
  async function compararConLasPantallas(cookie: string, contexto: string): Promise<Objeto> {
    const delReporte = await r11(cookie);
    const delDashboard = await dashboard(cookie);
    const semana = await horasDeLaSemana(cookie);

    expect(delReporte.status, `${contexto}: ${delReporte.texto.slice(0, 300)}`).toBe(200);
    const cuerpo = delReporte.body as Objeto;
    const filas = cuerpo['horas'] as Objeto[];
    const esperadas = delDashboard.horas.map(cifrasDeHora);
    expect(
      filas.map((fila) => cifrasDeHora(fila as unknown as HoraDelPanel)),
      `${contexto}: contra el dashboard`,
    ).toEqual(esperadas);
    expect(semana.map(cifrasDeHora), `${contexto}: contra GET /api/clases/ocupacion`).toEqual(esperadas);
    for (const fila of filas) {
      expect(
        Number(fila['pagados']) + Number(fila['reservados']) + Number(fila['extras']),
        `${contexto}: ${String(fila['diaSemana'])} ${String(fila['horaInicio'])}, ocupados = pagados + reservados + extras`,
      ).toBe(fila['ocupados']);
    }
    expect(cuerpo['desde'], `${contexto}: desde es M`).toBe(delDashboard.mes);
    expect(cuerpo['hasta'], `${contexto}: hasta es M`).toBe(delDashboard.mes);
    return cuerpo;
  }
  const filaDe = (cuerpo: Objeto, diaSemana: number, horaInicio: string): Objeto =>
    (cuerpo['horas'] as Objeto[]).find((f) => f['diaSemana'] === diaSemana && f['horaInicio'] === horaInicio) as Objeto;

  it('la premisa: la ocupación sembrada pasa por el dashboard y la grilla con las cifras esperadas de A y de B (el modelo está bien escrito)', async () => {
    for (const [cookie, m] of [
      [cookies.admin, s.A],
      [cookies.adminB, s.B],
    ] as [string, Academia034b][]) {
      const delDashboard = await dashboard(cookie);

      expect(delDashboard.horas.map(cifrasDeHora)).toEqual(
        m.ocupacion.map((o) => cifrasDeHora(filaDeR11Json(o) as HoraDelPanel)),
      );
    }
  });

  it('criterio 25: R11 de AD trae cada día y hora de noviembre con sus pagados, reservados y extras, `libres` y el porcentaje con un decimal, y los totales del conjunto; el de ADB, lo suyo', async () => {
    const deA = await r11(cookies.admin);
    const deB = await r11(cookies.adminB);

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    comprobarR11(deA.body as Objeto, s.A, MES_034, 'R11 de AD');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    comprobarR11(deB.body as Objeto, s.B, MES_034, 'R11 de ADB');
    expect((deA.body?.['totales'] as Objeto)['porcentajeOcupacion'], 'A: 42 (de las horas abiertas) × 100 ÷ 510').toBe(
      '8.2',
    );
    expect((deB.body?.['totales'] as Objeto)['porcentajeOcupacion'], 'B: 13 × 100 ÷ 120').toBe('10.8');
  });

  it('criterios 37 y 38: sin filtros, cada día y hora tiene el mismo cupo, ocupados y libres que en el dashboard y en GET /api/clases/ocupacion, en A y en B', async () => {
    await compararConLasPantallas(cookies.admin, 'A');
    await compararConLasPantallas(cookies.adminB, 'B');
  });

  it('criterio 37: la hora por encima del cupo (22 pagados con cupo 20) sale con `libres` 0, `ocupados` 22 tal cual y 110.0 %', async () => {
    const cuerpo = await compararConLasPantallas(cookies.admin, 'A');

    expect(filaDe(cuerpo, 4, '18:00')).toMatchObject({
      cupo: 20,
      pagados: 22,
      reservados: 0,
      extras: 0,
      ocupados: 22,
      libres: 0,
      porcentajeOcupacion: '110.0',
    });
  });

  it('criterio 37: las reservas cuentan solo si ocupan cupo: el lunes a las 18:00 tiene 2 reservados, y la matrícula de diciembre y la recuperación ya pasada no cuentan', async () => {
    const cuerpo = await compararConLasPantallas(cookies.admin, 'A');

    expect(filaDe(cuerpo, 1, '18:00')).toMatchObject({
      pagados: 4,
      reservados: 2,
      extras: 0,
      ocupados: 6,
      libres: 14,
    });
    expect(filaDe(cuerpo, 3, '18:00')).toMatchObject({
      pagados: 5,
      reservados: 0,
      extras: 2,
      ocupados: 7,
      libres: 13,
      porcentajeOcupacion: '35.0',
    });
  });

  it('criterios 30 y 37: la recuperación del cierre del 16/11 ocupa la hora a la que se movió (sábado 10:00, cerrada): sale con sus 6 extras, sin cupo ni porcentaje', async () => {
    const cuerpo = await compararConLasPantallas(cookies.admin, 'A');

    expect(filaDe(cuerpo, 6, '10:00')).toMatchObject({
      cupo: null,
      pagados: 0,
      reservados: 0,
      extras: 6,
      ocupados: 6,
      libres: 0,
      porcentajeOcupacion: null,
    });
  });

  it('criterio 37: los filtros diaSemana y horaInicio se combinan con «y» y los totales son los de las filas que quedan; uno que no coincide da 200 vacío y en cero', async () => {
    const casos: [string, (o: Academia034b['ocupacion'][number]) => boolean][] = [
      ['diaSemana=1', (o) => o.diaSemana === 1],
      ['horaInicio=18:00', (o) => o.horaInicio === '18:00'],
      ['diaSemana=3&horaInicio=18:00', (o) => o.diaSemana === 3 && o.horaInicio === '18:00'],
    ];

    for (const [consulta, pasa] of casos) {
      const respuesta = await r11(cookies.admin, consulta);

      expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const esperadas = s.A.ocupacion.filter(pasa);
      expect(esperadas.length, `premisa de ${consulta}`).toBeGreaterThan(0);
      expect(respuesta.body?.['horas'], consulta).toEqual(esperadas.map(filaDeR11Json));
      expect(respuesta.body?.['totales'], `${consulta}: los totales son los del conjunto`).toEqual(
        totalesDeR11(esperadas),
      );
    }
    const ninguna = await r11(cookies.admin, 'horaInicio=12:00');
    expect(ninguna.status).toBe(200);
    expect(ninguna.body?.['horas']).toEqual([]);
    expect(ninguna.body?.['totales']).toMatchObject({ horas: 0, cupo: 0, ocupados: 0, libres: 0 });
  });

  it('criterio 37: los filtros de clase, nivel y entrenador ya no existen: 400 SOLICITUD_INVALIDA', async () => {
    const c1 = s.base.A.clases['c1']!;
    for (const consulta of [`claseId=${c1.id}`, 'nivel=BASICO', `entrenadorId=${c1.entrenadorId}`]) {
      const respuesta = await r11(cookies.admin, consulta);

      expect([respuesta.status, respuesta.body?.['codigo']], consulta).toEqual([400, 'SOLICITUD_INVALIDA']);
    }
  });

  describe('en el borde del mes, en America/Lima (criterio 26)', () => {
    const casos: [string, Date, string][] = [
      ['el 30/11/2026 a las 23:59:59.999 (todavía noviembre)', INSTANTES.ultimoDeLaVentana, '2026-11'],
      ['el 01/12/2026 a las 00:00 (ya diciembre)', INSTANTES.primeroDeDiciembre, '2026-12'],
    ];

    it.each(casos)(
      'criterio 26: %s, R11 y el dashboard cuentan el mismo mes, hora por hora, y la ocupación de la semana coincide, en A y en B',
      async (_nombre, instante, mes) => {
        ctx.reloj.fijar(instante);
        const galletas = cookiesDePagos(e, instante);

        for (const [cookie, nombre] of [
          [galletas.admin, 'A'],
          [galletas.adminB, 'B'],
        ] as const) {
          const cuerpo = await compararConLasPantallas(cookie, `${nombre} ${mes}`);

          expect(cuerpo['desde']).toBe(mes);
          expect(cuerpo['hasta']).toBe(mes);
        }
      },
    );

    it('criterio 37: en diciembre cuenta la matrícula de diciembre del lunes a las 18:00 (y no las de noviembre); en noviembre, no cuenta la de diciembre', async () => {
      ctx.reloj.fijar(INSTANTES.primeroDeDiciembre);
      const galletas = cookiesDePagos(e, INSTANTES.primeroDeDiciembre);

      const diciembre = await compararConLasPantallas(galletas.admin, 'A diciembre');

      expect(filaDe(diciembre, 1, '18:00')).toMatchObject({ pagados: 1, reservados: 0, ocupados: 1, libres: 19 });
      ctx.reloj.fijar(INSTANTES.ultimoDeLaVentana);
      const noviembre = await compararConLasPantallas(
        cookiesDePagos(e, INSTANTES.ultimoDeLaVentana).admin,
        'A noviembre',
      );
      expect(filaDe(noviembre, 1, '18:00')['pagados'], 'en noviembre, sin la de diciembre').toBe(4);
    });
  });

  describe('las clases no cambian las filas (criterio 37)', () => {
    it('una clase inactiva y otras fuera de vigencia en horas abiertas no cambian R11 ni el dashboard', async () => {
      const inactiva = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        dia_semana: 6,
        hora_inicio: '08:00',
        activo: false,
      });
      const desdeDiciembre = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        dia_semana: 6,
        hora_inicio: '17:00',
      });
      await ejecutarComo(
        'propietario',
        `UPDATE clases SET vigencia_inicio = DATE '2026-12-01' WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [e.A.id, desdeDiciembre.id],
        { academiaId: e.A.id },
      );

      const cuerpo = await compararConLasPantallas(cookies.admin, 'A con clases de más');

      expect(cuerpo['horas']).toEqual(s.A.ocupacion.map(filaDeR11Json));
      expect(cuerpo['totales']).toEqual(totalesDeR11(s.A.ocupacion));
      expect(JSON.stringify(cuerpo)).not.toContain(inactiva.id);
      expect(JSON.stringify(cuerpo)).not.toContain(desdeDiciembre.id);
    });
  });
});
