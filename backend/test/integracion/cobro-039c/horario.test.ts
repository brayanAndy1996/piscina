// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerCobros, sembrarPagoPendiente } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ACCION_HORARIO, cambiarHorario, clasesDeLaMatricula, leerHorario } from '../../utilidades/escenario-horario';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { leerMatriculas, type Objeto } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import type { ClaseDePrueba } from '../../utilidades/planes-clases';
import {
  alumnoCon,
  codigoDe,
  detalles,
  type Escenario039c,
  fijarCupo,
  irA,
  llenar,
  M,
  mesDe,
  ocupacionDe,
  planDe,
  prepararEscenario039c,
  racha,
  sembrar,
  sinCupo,
  type Titular,
} from './escenario';

// Spec 039, criterio 42 (crítico, HU-03, RN-08, RN-22; P-5): se cambia cualquier matrícula desde M; `aplicarA` es `SOLO_ESTE_MES` (por defecto) o `DESDE_ESTE_MES`, todo o nada. «Ahora» es el 28/12/2026.

describe('039c, cambiar el horario de un mes futuro', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-28');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const ahora = () => ctx.reloj.ahora();

  /** La matrícula del alumno del mes `AAAA-MM`. */
  async function matricula(alumnoId: string, mes: string): Promise<string> {
    const { anio, mes: numero } = mesDe(mes);
    const fila = (await leerMatriculas(A())).find(
      (m) => m.alumno_id === alumnoId && m.anio === anio && m.mes === numero && m.estado !== 'CANCELADA',
    );
    if (!fila) throw new Error(`El alumno no tiene matrícula de ${mes}.`);
    return fila.id;
  }

  /** La clase de cada mes del alumno: `AAAA-MM` → id de la clase. */
  async function clasesPorMes(alumnoId: string, meses: readonly string[]): Promise<Record<string, string[]>> {
    const salida: Record<string, string[]> = {};
    for (const mes of meses) salida[mes] = await clasesDeLaMatricula(A(), await matricula(alumnoId, mes));
    return salida;
  }

  const enMartes = (mes: string[]) => Object.fromEntries(mes.map((x) => [x, [esc.martes07.id]]));
  const enLunes = (mes: string[]) => Object.fromEntries(mes.map((x) => [x, [esc.lunes07.id]]));

  const cambiar = async (
    alumno: Titular,
    mes: string,
    clase: ClaseDePrueba,
    aplicarA?: unknown,
    cookie = cookies.secretaria,
  ) =>
    cambiarHorario(
      ctx,
      cookie,
      await matricula(alumno.alumnoId, mes),
      [clase.id],
      aplicarA === undefined ? {} : { aplicarA },
    );

  /** Diciembre a marzo en un cobro y mayo en otro, todo el martes 07:00. */
  const seisMeses = () => alumnoCon(esc, { pagados: [...racha(M, 4), '2027-05'], clases: [esc.martes07] });
  const MESES = [...racha(M, 4), '2027-05'];

  describe('la lectura', () => {
    it('lista todos los meses registrados desde M, `VIGENTE` o en verificación, en orden', async () => {
      const alumno = await seisMeses();
      const c = await sembrar(esc, {
        desde: mesDe('2027-07'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
      });
      await sembrarPagoPendiente(c);
      await sembrar(esc, {
        desde: mesDe('2027-09'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
        estado: 'CANCELADA',
      });

      const respuesta = await leerHorario(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const filas = respuesta.body?.['matriculas'] as { mes: string; estado: string }[];
      expect(filas.map((f) => [f.mes, f.estado])).toEqual([
        ...MESES.map((mes) => [mes, 'VIGENTE']),
        ['2027-07', 'EN_VERIFICACION'],
      ]);
    });
  });

  describe('SOLO_ESTE_MES (por defecto)', () => {
    it.each([
      ['sin `aplicarA`', undefined],
      ['con `SOLO_ESTE_MES`', 'SOLO_ESTE_MES'],
    ])('%s cambia solo ese mes (M+2) y `mesesCambiados` trae ese mes', async (_nombre, aplicarA) => {
      const alumno = await seisMeses();

      const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, aplicarA);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['mesesCambiados']).toEqual(['2027-02']);
      expect(await clasesPorMes(alumno.alumnoId, MESES)).toEqual({
        ...enMartes(MESES),
        '2027-02': [esc.lunes07.id],
      });
    });

    it('se puede cambiar una matrícula de M+5 (mayo), de otro cobro', async () => {
      const alumno = await seisMeses();

      const respuesta = await cambiar(alumno, '2027-05', esc.lunes07);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await clasesDeLaMatricula(A(), await matricula(alumno.alumnoId, '2027-05'))).toEqual([esc.lunes07.id]);
    });
  });

  describe('DESDE_ESTE_MES', () => {
    it('desde febrero cambia febrero, marzo y mayo (de cualquier cobro) y deja diciembre y enero', async () => {
      const alumno = await seisMeses();

      const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, 'DESDE_ESTE_MES');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['mesesCambiados']).toEqual(['2027-02', '2027-03', '2027-05']);
      expect((respuesta.body?.['matricula'] as Objeto)['mes']).toBe('2027-02');
      expect(await clasesPorMes(alumno.alumnoId, MESES)).toEqual({
        ...enMartes([M, '2027-01']),
        ...enLunes(['2027-02', '2027-03', '2027-05']),
      });
    });

    it('incluye los meses en verificación', async () => {
      const alumno = await alumnoCon(esc, { pagados: [M, '2027-01'], clases: [esc.martes07] });
      const c = await sembrar(esc, {
        desde: mesDe('2027-02'),
        meses: 1,
        conSolicitud: false,
        alumnoId: alumno.alumnoId,
        claseIds: [esc.martes07.id],
      });
      await sembrarPagoPendiente(c);

      const respuesta = await cambiar(alumno, '2027-01', esc.lunes07, 'DESDE_ESTE_MES');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['mesesCambiados']).toEqual(['2027-01', '2027-02']);
    });

    it('no cambia el dinero, las clases ni los pagos, y audita una vez por matrícula', async () => {
      const alumno = await seisMeses();
      const antes = {
        cobros: await leerCobros(A()),
        pagos: await leerPagos(A()),
        clases: (await leerMatriculas(A())).map((m) => [m.id, m.clases_totales, m.clases_usadas, m.estado]),
      };

      const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, 'DESDE_ESTE_MES');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerCobros(A())).toEqual(antes.cobros);
      expect(await leerPagos(A())).toEqual(antes.pagos);
      expect((await leerMatriculas(A())).map((m) => [m.id, m.clases_totales, m.clases_usadas, m.estado])).toEqual(
        antes.clases,
      );
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_HORARIO);
      expect(auditoria.map((f) => f.entidad_id).sort()).toEqual(
        (await Promise.all(['2027-02', '2027-03', '2027-05'].map((mes) => matricula(alumno.alumnoId, mes)))).sort(),
      );
    });

    it.each(['2027-02', '2027-03', '2027-05'])(
      'todo o nada: sin cupo en %s responde SIN_CUPO con ese mes y no cambia ningún mes',
      async (lleno) => {
        const alumno = await seisMeses();
        await llenar(esc, mesDe(lleno), 20);
        const antes = await instantaneaDeLaAcademia(A());

        const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, 'DESDE_ESTE_MES');

        sinCupo(respuesta);
        expect((detalles(respuesta)['horas'] as Objeto[])[0]).toEqual({
          diaSemana: 1,
          horaInicio: '07:00',
          meses: [lleno],
        });
        expect(await instantaneaDeLaAcademia(A())).toBe(antes);
        expect(await clasesPorMes(alumno.alumnoId, MESES)).toEqual(enMartes(MESES));
      },
    );

    it('el lleno de enero, que no se cambia, no estorba', async () => {
      const alumno = await seisMeses();
      await llenar(esc, mesDe('2027-01'), 20);

      const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, 'DESDE_ESTE_MES');

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('todo o nada: si el horario no vale en el plan de uno de esos meses, SELECCION_NO_VALIDA y no cambia ninguno', async () => {
      const soloMartes = await planDe(A(), { nombre: 'Solo martes', dias_permitidos: [2] });
      const alumno = await alumnoCon(esc, { pagados: [M, '2027-01'], clases: [esc.martes07] });
      await alumnoCon(esc, {
        pagados: ['2027-02'],
        clases: [esc.martes07],
        plan: soloMartes,
        alumnoId: alumno.alumnoId,
        dni: alumno.dni,
      });
      const antes = await instantaneaDeLaAcademia(A());

      const respuesta = await cambiar(alumno, '2027-01', esc.lunes07, 'DESDE_ESTE_MES');

      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it('un `aplicarA` que no existe es 400 SOLICITUD_INVALIDA sin escribir', async () => {
      const alumno = await seisMeses();
      const antes = await instantaneaDeLaAcademia(A());

      for (const malo of ['TODOS', 'solo_este_mes', '', null, 1]) {
        const respuesta = await cambiar(alumno, '2027-02', esc.lunes07, malo);
        expect(codigoDe(respuesta), `${String(malo)}: ${respuesta.texto}`).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it('una matrícula anterior a M no se puede cambiar (MATRICULA_NO_MODIFICABLE)', async () => {
      const alumno = await alumnoCon(esc, { pagados: ['2026-11', M], clases: [esc.martes07] });

      const respuesta = await cambiar(alumno, '2026-11', esc.lunes07, 'DESDE_ESTE_MES');

      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'MATRICULA_NO_MODIFICABLE']);
    });

    it('el lugar apartado se mueve con el cambio desde M: en adelante se aparta el lunes, no el martes', async () => {
      const alumno = await alumnoCon(esc, { pagados: [M], clases: [esc.martes07] });
      const cambio = await cambiar(alumno, M, esc.lunes07, 'DESDE_ESTE_MES');
      expect(cambio.status, cambio.texto).toBe(200);
      await fijarCupo(A(), '07:00', 1);

      expect(await ocupacionDe(esc, [M, '2027-06'], ahora())).toEqual([1, 0]);
      const oferta = await ctx.http.get('/api/a/academia-a/inscripcion?mes=2027-06');
      const horas = oferta.body?.['horas'] as { diaSemana: number; horaInicio: string; cuposRestantes: number }[];
      expect(horas.find((h) => h.diaSemana === 1 && h.horaInicio === '07:00')?.cuposRestantes, oferta.texto).toBe(0);
      expect(horas.find((h) => h.diaSemana === 2 && h.horaInicio === '07:00')?.cuposRestantes).toBe(1);
    });

    it.each([
      ['un titular del lunes (diciembre pagado el lunes) no resta las reservas y entra', [M, '2027-03'], 200],
      ['quien no es titular del lunes (diciembre el martes) sí las resta: SIN_CUPO', ['2027-03'], 409],
    ])('%s', async (_nombre, enLunesPagados, estado) => {
      // Otra persona tiene apartado el único lugar del lunes en marzo.
      await alumnoCon(esc, { pagados: [M] });
      const alumno = await alumnoCon(esc, { pagados: enLunesPagados, clases: [esc.lunes07] });
      if (!enLunesPagados.includes(M)) {
        await alumnoCon(esc, {
          pagados: [M],
          clases: [esc.martes07],
          alumnoId: alumno.alumnoId,
          dni: alumno.dni,
        });
      }
      const aMartes = await cambiar(alumno, '2027-03', esc.martes07);
      expect(aMartes.status, aMartes.texto).toBe(200);
      await fijarCupo(A(), '07:00', 1);

      const vuelta = await cambiar(alumno, '2027-03', esc.lunes07);

      expect(vuelta.status, vuelta.texto).toBe(estado);
      if (estado === 409) sinCupo(vuelta);
    });
  });
});
