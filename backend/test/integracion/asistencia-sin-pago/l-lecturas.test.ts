// spec: 043-pagos-pendientes (pruebas protegidas)
import { asistenciaDelMesSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type EscenarioDeAsistencia, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import type { Objeto } from '../../utilidades/inscripciones';
import { cuerpo200, fichaDeCuenta } from '../cuenta-pago/utilidades-a';
import { cookieDeAlumno, ir, irConCaja, pagarEnEfectivo, prepararB, seleccion } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  darPermiso,
  exigirOk,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_8,
  MIE_3,
  sinPago,
} from './utilidades';

// Criterio 37 (obligatoria, D-42): la asistencia del mes muestra estas asistencias con `sinPago: true`; R4 las cuenta como asistentes; la ocupación del dashboard y el cupo las cuentan en su día; R13 no las
// lista. Después de pagar, «Asistencia de hoy» del entrenador muestra la llegada. El estado de la mensualidad y «alumno activo» no cambian por tener permiso. No se registran faltas sin mensualidad ni
// anteriores al pago. `GET /api/alumnos/{id}/cuenta` suma `permiso` y `asistenciasSinPago` de M.

/** `asistenciasSinPago` como cantidad o como lista (la spec no fija la forma); ausente, cero. */
const cuantas = (valor: unknown): number =>
  Array.isArray(valor) ? valor.length : typeof valor === 'number' ? valor : 0;

describe('043b: las lecturas (criterio 37)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const permitir = () => darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, ana.alumnoId, 4);
  const pagarFebrero = async (dia: string, hora: string) => {
    const cookies = await irConCaja(ctx, esc, dia, hora);
    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
    expect(pago.status, pago.texto).toBe(201);
  };
  const leer = async (ruta: string, cookie: string): Promise<Objeto> =>
    exigirOk(await ctx.http.get(ruta, { cookie }), ruta);

  it.each(['recepción', 'el panel del alumno', 'R5'] as const)(
    'en %s, la asistencia del mes lleva sinPago: true, antes y después de pagar',
    async (quien) => {
      await permitir();
      await asistir(ctx, esc, ana, LUN_1);

      const registros = async (dia: string): Promise<Objeto[]> => {
        const cookies = ir(ctx, esc, dia, '20:00');
        if (quien === 'recepción') {
          const cuerpo = await leer(`/api/alumnos/${ana.alumnoId}/asistencias?mes=${FEBRERO}`, cookies.secretaria);
          expect(asistenciaDelMesSchema.safeParse(cuerpo).success, JSON.stringify(cuerpo)).toBe(true);
          return cuerpo['registros'] as Objeto[];
        }
        if (quien === 'R5') {
          const cuerpo = await leer(
            `/api/reportes/asistencia-alumno?alumnoId=${ana.alumnoId}&desde=${FEBRERO}&hasta=${FEBRERO}`,
            cookies.admin,
          );
          return (cuerpo['meses'] as Objeto[])[0]?.['registros'] as Objeto[];
        }
        const cuerpo = await leer(`/api/mi-panel/asistencias?mes=${FEBRERO}`, cookieDeAlumno(ctx, ana));
        return cuerpo['registros'] as Objeto[];
      };

      expect(await registros(LUN_1)).toMatchObject([{ tipo: 'ASISTENCIA', fecha: LUN_1, sinPago: true }]);
      await pagarFebrero(MIE_3, '10:00');
      await asistirNormal(MIE_3);

      const despues = await registros(MIE_3);
      expect(despues).toMatchObject([
        { fecha: LUN_1, sinPago: true },
        { fecha: MIE_3, tipo: 'ASISTENCIA' },
      ]);
      expect(despues[1], 'una asistencia normal no lleva la marca').not.toHaveProperty('sinPago');
    },
  );

  async function asistirNormal(dia: string) {
    const lectura = await marcar(ctx, 'QR', ir(ctx, esc, dia, '18:05').secretaria, ana);
    expect(lectura.status, lectura.texto).toBe(201);
  }

  it('R4 la cuenta como asistente', async () => {
    await permitir();
    await asistir(ctx, esc, ana, LUN_1);
    const cookies = ir(ctx, esc, LUN_1, '20:00');

    const cuerpo = await leer(`/api/reportes/asistencia-general?desde=${LUN_1}&hasta=${LUN_1}`, cookies.admin);

    expect(cuerpo['totales']).toMatchObject({ sesiones: 1, asistentes: 1, puntuales: 1 });
    expect(cuerpo['sesiones']).toMatchObject([{ fecha: LUN_1, horaInicio: '18:00', asistentes: 1 }]);
  });

  it('la ocupación del dashboard la cuenta en su día', async () => {
    await permitir();
    const cookies = ir(ctx, esc, LUN_1, '17:00');
    const ocupados = async () => {
      const cuerpo = await leer('/api/dashboard', cookies.admin);
      const horas = (cuerpo['ocupacion'] as { horas: Objeto[] }).horas;
      return (horas.find((h) => h['diaSemana'] === 1 && h['horaInicio'] === '18:00')?.['ocupados'] ?? 0) as number;
    };
    const antes = await ocupados();

    await asistir(ctx, esc, ana, LUN_1);
    ir(ctx, esc, LUN_1, '18:30');

    expect(await ocupados()).toBe(antes + 1);
  });

  it('R13 no la lista', async () => {
    await permitir();
    await asistir(ctx, esc, ana, LUN_1);
    const cookies = ir(ctx, esc, LUN_1, '20:00');

    const cuerpo = await leer(`/api/reportes/excepciones?desde=${LUN_1}&hasta=${LUN_1}`, cookies.admin);

    expect(cuerpo['excepciones']).toEqual([]);
  });

  it('después de pagar, «Asistencia de hoy» del entrenador muestra la llegada de ese día', async () => {
    await permitir();
    await asistir(ctx, esc, ana, LUN_1);
    await pagarFebrero(LUN_1, '19:30');
    const cookies = ir(ctx, esc, LUN_1, '20:00');

    const cuerpo = await leer('/api/mi-horario/asistencia-de-hoy', cookies.entrenador);

    const clase = (cuerpo['clases'] as { claseId: string; alumnos: Objeto[] }[]).find(
      (c) => c.claseId === esc.e.lunes.id,
    );
    expect(clase?.alumnos).toEqual(
      expect.arrayContaining([{ alumnoId: ana.alumnoId, estado: 'PUNTUAL', horaLlegada: '18:05' }]),
    );
    // Que asistió sin pagar es un dato de cobranza: el entrenador ve la asistencia del mes, sin la marca.
    const delMes = await leer(`/api/mis-alumnos/${ana.alumnoId}/asistencias?mes=${FEBRERO}`, cookies.entrenador);
    const registros = delMes['registros'] as Objeto[];
    expect(registros).toMatchObject([{ tipo: 'ASISTENCIA', fecha: LUN_1 }]);
    expect(registros[0]).not.toHaveProperty('sinPago');
  });

  it('tener permiso y asistir no cambia el estado de la mensualidad, el del alumno ni las cifras de «alumno activo»', async () => {
    const cookies = ir(ctx, esc, LUN_1, '17:00');
    const fotografia = async () => {
      const lista = await leer(`/api/mensualidades?mes=${FEBRERO}`, cookies.admin);
      const tablero = await leer('/api/dashboard', cookies.admin);
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT estado::text AS estado FROM alumnos WHERE id = $1::uuid',
        [ana.alumnoId],
        { academiaId: ana.academiaId },
      );
      const sinOcupacion = Object.fromEntries(Object.entries(tablero).filter(([clave]) => clave !== 'ocupacion'));
      return { totales: lista['totales'], alumnos: lista['alumnos'], tablero: sinOcupacion, estado: rows };
    };
    const antes = await fotografia();

    await permitir();
    await asistir(ctx, esc, ana, LUN_1);
    ir(ctx, esc, LUN_1, '17:00');

    expect(await fotografia()).toEqual(antes);
  });

  it('no se registran faltas sin mensualidad, ni, al pagar, de las clases anteriores al pago', async () => {
    await permitir();
    await ejecutarFaltas(ctx, instante(LUN_1, '20:00'));
    expect(await inasistenciasDe(ana.academiaId, ana.alumnoId)).toEqual([]);

    await pagarFebrero(LUN_8, '10:00');
    await ejecutarFaltas(ctx, instante(LUN_8, '10:30'));

    expect(await inasistenciasDe(ana.academiaId, ana.alumnoId)).toEqual([]);
    expect(await sinPago(ana)).toEqual([]);
  });

  function instante(dia: string, hora: string): Date {
    ir(ctx, esc, dia, hora);
    return ctx.reloj.ahora();
  }

  it('la cuenta de la ficha suma el permiso y las asistencias sin pago de M', async () => {
    const sinNada = cuerpo200(await fichaDeCuenta(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, ana.alumnoId));
    expect(sinNada['permiso'] ?? null).toBeNull();
    expect(cuantas(sinNada['asistenciasSinPago'])).toBe(0);

    await permitir();
    await asistir(ctx, esc, ana, LUN_1);
    await asistir(ctx, esc, ana, MIE_3);
    const cookie = ir(ctx, esc, MIE_3, '20:00').secretaria;

    const ficha = cuerpo200(await fichaDeCuenta(ctx, cookie, ana.alumnoId));

    expect(ficha['permiso']).toMatchObject({ tope: 4, usadas: 2 });
    expect(cuantas(ficha['asistenciasSinPago'])).toBe(2);
  });
});
