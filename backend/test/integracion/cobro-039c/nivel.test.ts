// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarPagoPendiente } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarNivel, cambiarNivelConHorario } from '../../utilidades/escenario-cambio-nivel';
import { crearRecomendacionPendiente, rutaAprobar } from '../../utilidades/escenario-evaluaciones';
import { leerMatriculas } from '../../utilidades/inscripciones';
import {
  alumnoCon,
  claseDe,
  codigoDe,
  type Escenario039c,
  irA,
  llenar,
  M,
  mesDe,
  planDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
  type Titular,
} from './escenario';

// Spec 039, criterio 43 (crítico, HU-21, HU-19; P-5): al cambiar de nivel (recomendación de la 013 o cambio directo de la 029), las filas del horario de las matrículas POSTERIORES a M pasan al nivel nuevo,
// con `nivel_desde`; las de M siguen la regla de hoy. No pide cupo. El 28/12/2026, con diciembre a marzo pagados el lunes 07:00.

const MESES = racha(M, 4);
const FUTUROS = MESES.slice(1);

describe('039c, el cambio de nivel con meses pagados por delante', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;
  let alumno: Titular;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-28');
    alumno = await alumnoCon(esc, { pagados: MESES });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  /** Las filas del horario del alumno por mes: `AAAA-MM` → [nivel, `nivel_desde` puesto]. */
  async function filas(meses: readonly string[] = MESES): Promise<Record<string, [string, boolean][]>> {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT m.anio, m.mes, h.nivel::text AS nivel, (h.nivel_desde IS NOT NULL) AS desde
         FROM matricula_horarios h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
        WHERE h.academia_id = $1::uuid AND m.alumno_id = $2::uuid AND m.estado <> 'CANCELADA'
        ORDER BY m.anio, m.mes, h.dia_semana, h.hora_inicio`,
      [A(), alumno.alumnoId],
      { academiaId: A() },
    );
    const salida: Record<string, [string, boolean][]> = Object.fromEntries(meses.map((mes) => [mes, []]));
    for (const f of rows as { anio: number; mes: number; nivel: string; desde: boolean }[]) {
      const texto = `${f.anio}-${String(f.mes).padStart(2, '0')}`;
      (salida[texto] ??= []).push([f.nivel, f.desde]);
    }
    return salida;
  }

  const nivelAlumno = async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT nivel::text AS nivel FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid',
      [A(), alumno.alumnoId],
      { academiaId: A() },
    );
    return (rows[0] as { nivel: string }).nivel;
  };

  const DIRECTO = 'cambio directo';
  const APROBADA = 'recomendación aprobada';

  async function cambiarAIntermedio(via: string) {
    if (via === DIRECTO) return cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);
    const solicitudId = await crearRecomendacionPendiente(
      A(),
      { alumnoId: alumno.alumnoId, entrenadorId: esc.e.entrenadorA.id },
      { nivel_actual: 'BASICO', nivel_propuesto: 'INTERMEDIO' },
    );
    return ctx.http.post(rutaAprobar(solicitudId), {}, { cookie: cookies.admin });
  }

  describe.each([DIRECTO, APROBADA])('por %s', (via) => {
    it('las filas de enero a marzo pasan a INTERMEDIO con `nivel_desde`; las de diciembre no cambian', async () => {
      const respuesta = await cambiarAIntermedio(via);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await nivelAlumno()).toBe('INTERMEDIO');
      expect(await filas()).toEqual({
        [M]: [['BASICO', false]],
        '2027-01': [['INTERMEDIO', true]],
        '2027-02': [['INTERMEDIO', true]],
        '2027-03': [['INTERMEDIO', true]],
      });
    });

    it('no pide cupo: con la hora llena en los tres meses, cambia igual y no se escribe en otra parte', async () => {
      for (const mes of FUTUROS) await llenar(esc, mesDe(mes), 19);
      const antes = await leerMatriculas(A());

      const respuesta = await cambiarAIntermedio(via);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await filas())['2027-02']).toEqual([['INTERMEDIO', true]]);
      expect(await leerMatriculas(A())).toEqual(antes);
    });

    it('el alumno queda en la clase del nivel nuevo de su misma hora si existe; si no, sin clase', async () => {
      const intermedia = await claseDe(A(), 1, '07:00', 'INTERMEDIO');

      const respuesta = await cambiarAIntermedio(via);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const clasesDe = async (mes: string) => {
        const { anio, mes: numero } = mesDe(mes);
        const { rows } = await ejecutarComo(
          'propietario',
          `SELECT h.clase_id FROM horarios_con_clase h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
            WHERE h.academia_id = $1::uuid AND m.alumno_id = $2::uuid AND m.anio = $3::int AND m.mes = $4::int`,
          [A(), alumno.alumnoId, anio, numero],
          { academiaId: A() },
        );
        return (rows as { clase_id: string | null }[]).map((f) => f.clase_id);
      };
      expect(await clasesDe('2027-02')).toEqual([intermedia.id]);
      expect(await clasesDe(M)).toEqual([esc.lunes07.id]);
    });

    it('vale aunque el plan pagado no sea del nivel nuevo; al renovar sí se exige', async () => {
      const soloBasico = await planDe(A(), { nombre: 'Solo básico', niveles_aplicables: ['BASICO'] });
      const otro = await alumnoCon(esc, { pagados: [M, '2027-01'], plan: soloBasico });
      alumno = otro;

      const respuesta = await cambiarAIntermedio(via);
      const renovacion = await renovar(ctx, esc, cookies.secretaria, otro.alumnoId, {
        mes: '2027-02',
        meses: 2,
        plan: soloBasico,
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await filas([M, '2027-01']))['2027-01']).toEqual([['INTERMEDIO', true]]);
      expect(codigoDe(renovacion), renovacion.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
    });

    it('las filas de un mes futuro en verificación también pasan; las de un mes cancelado no importan', async () => {
      const c = await sembrar(esc, {
        desde: mesDe('2027-05'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
      });
      await sembrarPagoPendiente(c);

      const respuesta = await cambiarAIntermedio(via);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await filas(['2027-05']))['2027-05']).toEqual([['INTERMEDIO', true]]);
    });
  });

  it('el cambio directo con horario en la matrícula de diciembre cambia diciembre (regla de hoy) y los meses siguientes', async () => {
    const todos = await planDe(A(), { nombre: 'Todos los niveles' });
    alumno = await alumnoCon(esc, { pagados: MESES, plan: todos });
    const intermediaLunes = await claseDe(A(), 1, '07:00', 'INTERMEDIO');
    const matriculaDeDiciembre = alumno.matriculaIds[0] as string;

    const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, matriculaDeDiciembre, [
      intermediaLunes.id,
    ]);

    expect(respuesta.status, respuesta.texto).toBe(200);
    const despues = await filas();
    for (const mes of MESES)
      expect(
        despues[mes]?.map(([nivel]) => nivel),
        mes,
      ).toEqual(['INTERMEDIO']);
    for (const mes of FUTUROS) expect(despues[mes]?.[0]?.[1], `${mes} lleva nivel_desde`).toBe(true);
  });
});
