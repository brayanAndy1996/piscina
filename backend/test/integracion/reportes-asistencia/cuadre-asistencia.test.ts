// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { leerAsistencias } from '../../utilidades/escenario-asistencia';
import { leerInasistencias } from '../../utilidades/escenario-faltas';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import {
  AHORA_034,
  comprobarR4,
  cubrirFalta034,
  exigirRutasDe034a,
  insertarAsistencia034,
  R4,
  R5,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';
import { enLima } from '../../utilidades/caja';

// Criterio 17 (crítico, RN-14, RN-16, D-33, 009, 017b, 018b, 020): R4 cuadra con la asistencia. En el mismo instante y sin filtros, para A:
//   a) `totales.asistentes` es el número de asistencias de clase de A con fecha en el rango, y `totales.faltas`, el de faltas sin cubrir;
//   b) una falta que se cubre con un registro posterior (D-16) deja de contar como falta y pasa a contar como asistencia de la misma sesión, sin duplicarse;
//   c) para cada alumno y mes, sus asistencias y faltas en las sesiones de R4 son los `registros` de su R5 (y de `GET /api/alumnos/{id}/asistencias?mes=`, 009b) en esas clases: ni de más ni de menos;
//   d) una asistencia `PARTICULAR` no entra en R4; una recuperación de cierre (017b) es su propia sesión en la fecha de la recuperación; una asistencia en otro horario cuenta en la clase a la que vino; una recuperación agendada,
//      en la clase donde recuperó.
// Criterio 20 (crítico, RN-14, 009b, 011): R5 cuadra con la ficha y el panel. En el mismo instante, para cada mes, `matricula` y `registros` son exactamente los de `GET /api/alumnos/{id}/asistencias?mes=` (009b) y, para la cuenta del
// alumno, los de `GET /api/mi-panel/asistencias?mes=` (011). `clasesUsadas` es el número de asistencias de clase de esa matrícula (RN-14) y `clasesRestantes` = `clasesTotales` − `clasesUsadas`.
// Lecturas elegidas: (1) los conteos de 17 a se hacen con SQL propio (`leerAsistencias` y `leerInasistencias` de las utilidades de la 009), sin pasar por el modelo; (2) 17 c se prueba con la suma de los R5 de todos los alumnos de A
// (octubre y noviembre) contra los totales de R4 del mismo rango, y alumno por alumno contra el modelo y contra la 009b; (3) 20 se prueba con los ocho alumnos de A; solo AL1 tiene cuenta, así que la del panel se compara con él;
// (4) `clasesUsadas` se compara con las asistencias de la matrícula en la base, salvo las `PARTICULAR` y las de una recuperación agendada (esas se descuentan de las recuperables, 018b).

const RANGO = { desde: '2026-10-01', hasta: '2026-11-11' };
const CONSULTA_R4 = 'desde=2026-10-01&hasta=2026-11-11';
const MESES = ['2026-10', '2026-11'] as const;

describe('R4 y R5 cuadran con la asistencia, la ficha y el panel (criterios 17 y 20)', () => {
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
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r4 = async (cookie = cookies.admin): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034(R4, undefined, CONSULTA_R4), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };
  const r5 = async (alumnoId: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${alumnoId}&desde=2026-10&hasta=2026-11`),
      cookies.admin,
    );
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };
  const delMes = async (alumnoId: string, mes: string, cookie = cookies.admin) =>
    ctx.http.get(`/api/alumnos/${alumnoId}/asistencias?mes=${mes}`, cookie);

  describe('R4 contra la asistencia (criterio 17)', () => {
    it('criterio 17 a: sin filtros, totales.asistentes es el número de asistencias de clase de A con fecha en el rango y totales.faltas el de faltas sin cubrir (contado con SQL propio)', async () => {
      const asistencias = (await leerAsistencias(e.A.id)).filter(
        (a) => a.clase_id !== null && a.tipo !== 'PARTICULAR' && a.fecha >= RANGO.desde && a.fecha <= RANGO.hasta,
      );
      const faltas = (await leerInasistencias(e.A.id)).filter(
        (f) => f.asistencia_id === null && f.fecha >= RANGO.desde && f.fecha <= RANGO.hasta,
      );

      const cuerpo = await r4();

      const totales = cuerpo['totales'] as Objeto;
      expect(totales['asistentes']).toBe(asistencias.length);
      expect(totales['faltas']).toBe(faltas.length);
      expect(totales['puntuales']).toBe(asistencias.filter((a) => a.estado_llegada === 'PUNTUAL').length);
      expect(totales['tardes']).toBe(asistencias.filter((a) => a.estado_llegada === 'TARDE').length);
      expect(totales['deOtroHorario']).toBe(asistencias.filter((a) => a.tipo === 'FUERA_HORARIO').length);
      expect(totales['recuperando']).toBe(asistencias.filter((a) => a.tipo === 'RECUPERACION').length);
      expect(totales['asistentes']).toBe((totales['puntuales'] as number) + (totales['tardes'] as number));
      comprobarR4(cuerpo, s.A, RANGO, 'TODO', 'R4 de A sin filtros');
    });

    it('criterio 17 a: lo mismo para B con su administrador (sus cifras son otras)', async () => {
      const asistencias = (await leerAsistencias(e.B.id)).filter(
        (a) => a.clase_id !== null && a.tipo !== 'PARTICULAR' && a.fecha >= RANGO.desde && a.fecha <= RANGO.hasta,
      );
      const faltas = (await leerInasistencias(e.B.id)).filter(
        (f) => f.asistencia_id === null && f.fecha >= RANGO.desde && f.fecha <= RANGO.hasta,
      );

      const cuerpo = await r4(cookies.adminB);

      expect((cuerpo['totales'] as Objeto)['asistentes']).toBe(asistencias.length);
      expect((cuerpo['totales'] as Objeto)['faltas']).toBe(faltas.length);
      comprobarR4(cuerpo, s.B, RANGO, 'TODO', 'R4 de B');
    });

    it('criterio 17 b: la falta que se cubrió con un registro posterior (AL2, c1, 09/11) cuenta como asistencia de esa sesión, una sola vez, y no como falta', async () => {
      const faltasCubiertas = (await leerInasistencias(e.A.id)).filter((f) => f.asistencia_id !== null);
      expect(faltasCubiertas, 'la premisa: hay una falta cubierta').toHaveLength(1);

      const cuerpo = await r4();

      const sesion = (cuerpo['sesiones'] as Objeto[]).find(
        (x) => x['fecha'] === '2026-11-09' && (x['clase'] as Objeto)['id'] === s.A.clases['c1']!.id,
      ) as Objeto;
      expect(sesion['asistentes'], 'AL1 y AL2 (por registro posterior), sin duplicar').toBe(2);
      expect(sesion['faltas'], 'solo la falta de AL3: la de AL2 está cubierta').toBe(1);
      expect([sesion['puntuales'], sesion['tardes']]).toEqual([1, 1]);
    });

    it('criterio 17 d: la clase particular de AL1 (05/11) no entra en R4, la recuperación del cierre es su propia sesión del 07/11 con las horas de la recuperación, el otro horario cuenta en c1 y la recuperación agendada en c2', async () => {
      const cuerpo = await r4();

      const sesiones = cuerpo['sesiones'] as Objeto[];
      expect(
        sesiones.map((x) => x['fecha']),
        'ninguna sesión el 05/11 (la clase particular)',
      ).not.toContain('2026-11-05');
      const recuperacion = sesiones.find((x) => x['fecha'] === '2026-11-07') as Objeto;
      expect(recuperacion['tipo']).toBe('RECUPERACION_CIERRE');
      expect([recuperacion['horaInicio'], recuperacion['horaFin']]).toEqual(['10:00', '11:00']);
      expect((recuperacion['clase'] as Objeto)['id'], 'es la clase del martes').toBe(s.A.clases['c4']!.id);
      expect([recuperacion['asistentes'], recuperacion['recuperando'], recuperacion['faltas']]).toEqual([1, 1, 1]);
      const otroHorario = sesiones.find(
        (x) => x['fecha'] === '2026-11-02' && (x['clase'] as Objeto)['id'] === s.A.clases['c1']!.id,
      ) as Objeto;
      expect(otroHorario['deOtroHorario'], 'AL4 vino de otro horario a c1').toBe(1);
      const agendada = sesiones.find(
        (x) => x['fecha'] === '2026-11-04' && (x['clase'] as Objeto)['id'] === s.A.clases['c2']!.id,
      ) as Objeto;
      expect(agendada['tipo']).toBe('NORMAL');
      expect([agendada['asistentes'], agendada['recuperando']], 'AL8 recuperó en c2').toEqual([3, 1]);
    });

    it('criterio 17 c: la suma de las asistencias y de las faltas de los R5 de todos los alumnos (octubre y noviembre) es la de los totales de R4 del mismo rango', async () => {
      const totales = (await r4())['totales'] as Objeto;

      let asistencias = 0;
      let faltas = 0;
      for (const alumno of Object.values(s.A.alumnos)) {
        const cuerpo = await r5(alumno.id);
        asistencias += (cuerpo['totales'] as Objeto)['asistencias'] as number;
        faltas += (cuerpo['totales'] as Objeto)['faltas'] as number;
      }

      expect(asistencias, 'asistencias de todos los R5').toBe(totales['asistentes']);
      expect(faltas, 'faltas de todos los R5').toBe(totales['faltas']);
    });

    it('criterio 17 c: para cada alumno y mes, sus registros en R5 y en la 009b son sus asistencias y faltas del modelo: ni de más ni de menos', async () => {
      for (const alumno of Object.values(s.A.alumnos)) {
        const cuerpo = await r5(alumno.id);
        for (const bloque of cuerpo['meses'] as Objeto[]) {
          const mes = String(bloque['mes']);
          const registros = bloque['registros'] as Objeto[];
          const esperadas = s.A.eventos.filter((v) => v.alumno === alumno.clave && v.fecha.startsWith(mes)).length;
          const esperadasFaltas = s.A.faltas.filter((v) => v.alumno === alumno.clave && v.fecha.startsWith(mes)).length;
          expect(
            registros.filter((r) => r['tipo'] === 'ASISTENCIA'),
            `${alumno.clave} ${mes}: asistencias`,
          ).toHaveLength(esperadas);
          expect(
            registros.filter((r) => r['tipo'] === 'FALTA'),
            `${alumno.clave} ${mes}: faltas`,
          ).toHaveLength(esperadasFaltas);
          const deLaFicha = await delMes(alumno.id, mes);
          expect((deLaFicha.body as Objeto)['registros'], `${alumno.clave} ${mes}: lo mismo que la 009b`).toEqual(
            registros,
          );
        }
      }
    });
  });

  describe('R5 contra la ficha y el panel (criterio 20)', () => {
    it('criterio 20: para cada mes, matricula y registros de R5 son exactamente los de GET /api/alumnos/{id}/asistencias?mes= (009b), para los ocho alumnos', async () => {
      for (const alumno of Object.values(s.A.alumnos)) {
        const cuerpo = await r5(alumno.id);

        for (const mes of MESES) {
          const bloque = (cuerpo['meses'] as Objeto[]).find((m) => m['mes'] === mes) as Objeto;
          const ficha = await delMes(alumno.id, mes);

          expect(ficha.status, `${alumno.clave} ${mes}: ${ficha.texto.slice(0, 200)}`).toBe(200);
          expect(bloque['matricula'], `${alumno.clave} ${mes}: matrícula`).toEqual((ficha.body as Objeto)['matricula']);
          expect(bloque['registros'], `${alumno.clave} ${mes}: registros`).toEqual((ficha.body as Objeto)['registros']);
        }
      }
    });

    it('criterio 20: para la cuenta del alumno (AL1), matricula y registros son los de GET /api/mi-panel/asistencias?mes= (011)', async () => {
      const cuerpo = await r5(s.A.alumnos['AL1']!.id);

      for (const mes of MESES) {
        const bloque = (cuerpo['meses'] as Objeto[]).find((m) => m['mes'] === mes) as Objeto;
        const panel = await ctx.http.get(`/api/mi-panel/asistencias?mes=${mes}`, cookies.alumno);

        expect(panel.status, `${mes}: ${panel.texto.slice(0, 200)}`).toBe(200);
        expect(bloque['matricula'], `${mes}: matrícula`).toEqual((panel.body as Objeto)['matricula']);
        expect(bloque['registros'], `${mes}: registros`).toEqual((panel.body as Objeto)['registros']);
      }
    });

    it('criterio 20: clasesUsadas es el número de asistencias de clase de esa matrícula (RN-14) y clasesRestantes = clasesTotales − clasesUsadas', async () => {
      const asistencias = await leerAsistencias(e.A.id);

      for (const clave of ['AL1', 'AL2', 'AL3', 'AL4', 'AL5', 'AL6', 'AL7']) {
        const alumno = s.A.alumnos[clave]!;
        const cuerpo = await r5(alumno.id);
        for (const bloque of cuerpo['meses'] as Objeto[]) {
          const mes = String(bloque['mes']);
          const matriculaId = alumno.matriculas[mes];
          const matricula = bloque['matricula'] as Objeto | null;
          if (matriculaId === undefined) {
            expect(matricula, `${clave} ${mes}: sin matrícula del mes`).toBeNull();
            continue;
          }
          const usadas = asistencias.filter(
            (a) => a.matricula_id === matriculaId && a.clase_id !== null && a.tipo !== 'PARTICULAR',
          ).length;
          expect(matricula, `${clave} ${mes}`).not.toBeNull();
          const m = matricula as Objeto;
          expect(m['clasesUsadas'], `${clave} ${mes}: clasesUsadas`).toBe(usadas);
          expect(m['clasesRestantes'], `${clave} ${mes}: clasesRestantes`).toBe(
            (m['clasesTotales'] as number) - usadas,
          );
        }
      }
    });

    it('criterio 20: un mes sin matrícula (octubre de un alumno de noviembre) trae matricula null y sus registros, y los totales del periodo suman los meses', async () => {
      const cuerpo = await r5(s.A.alumnos['AL3']!.id);

      const octubre = (cuerpo['meses'] as Objeto[]).find((m) => m['mes'] === '2026-10') as Objeto;
      expect(octubre['matricula']).toBeNull();
      const t = cuerpo['totales'] as Objeto;
      const suma = (campo: string) =>
        (cuerpo['meses'] as Objeto[]).reduce((n, m) => n + ((m['totales'] as Objeto)[campo] as number), 0);
      for (const campo of ['asistencias', 'puntuales', 'tardes', 'faltas', 'qr', 'manuales'])
        expect(t[campo], campo).toBe(suma(campo));
    });
  });

  describe('después de un cambio (en el mismo instante todo cuadra otra vez)', () => {
    it('criterio 17 b: cubrir la falta de AL3 (c1, 09/11) con un registro posterior la quita de las faltas y la suma a las asistencias de la misma sesión, y R5 y la 009b lo ven igual', async () => {
      const antes = await r4();
      const falta = (await leerInasistencias(e.A.id)).find(
        (f) => f.fecha === '2026-11-09' && f.alumno_id === s.A.alumnos['AL3']!.id && f.asistencia_id === null,
      );
      expect(falta, 'la falta de AL3').toBeDefined();
      const al3 = s.A.alumnos['AL3']!;
      const registradoEn = enLima('2026-11-10', '11:00');
      const asistenciaId = await insertarAsistencia034({
        academiaId: e.A.id,
        alumnoId: al3.id,
        matriculaId: al3.matriculas['2026-11'] as string,
        claseId: s.A.clases['c1']!.id,
        fecha: '2026-11-09',
        hora: '18:40',
        estado: 'TARDE',
        metodo: 'MANUAL',
        tipo: 'NORMAL',
        registradoPor: e.secretariaA.id,
        posterior: { motivo: 'Olvidó marcar al salir', registradoEn },
      });
      await cubrirFalta034(e.A.id, (falta as { id: string }).id, asistenciaId, registradoEn);
      s.A.faltas = s.A.faltas.filter((f) => !(f.alumno === 'AL3' && f.fecha === '2026-11-09'));
      s.A.eventos.push({
        alumno: 'AL3',
        clase: 'c1',
        fecha: '2026-11-09',
        hora: '18:40',
        tipo: 'NORMAL',
        estado: 'TARDE',
        metodo: 'MANUAL',
        posterior: true,
      });

      const despues = await r4();

      const a = antes['totales'] as Objeto;
      const d = despues['totales'] as Objeto;
      expect(d['asistentes']).toBe((a['asistentes'] as number) + 1);
      expect(d['faltas']).toBe((a['faltas'] as number) - 1);
      expect(d['sesiones'], 'la sesión es la misma: no se duplica').toBe(a['sesiones']);
      comprobarR4(despues, s.A, RANGO, 'TODO', 'R4 con la falta cubierta');
      const cuerpo = await r5(al3.id);
      const noviembre = (cuerpo['meses'] as Objeto[]).find((m) => m['mes'] === '2026-11') as Objeto;
      const ficha = await delMes(al3.id, '2026-11');
      expect(noviembre['registros']).toEqual((ficha.body as Objeto)['registros']);
      expect((noviembre['registros'] as Objeto[]).filter((r) => r['fecha'] === '2026-11-09')).toHaveLength(1);
    });
  });
});
