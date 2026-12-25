// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { retenerHoras } from '../../utilidades/cupos-por-hora';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario, leerHorario } from '../../utilidades/escenario-horario';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { leerMatriculas, type Objeto, rutaPublica } from '../../utilidades/inscripciones';
import { dniInventado } from '../../utilidades/usuarios';
import { abrirRetenedor } from '../../utilidades/planes-clases';
import { textoDeMes } from '../../utilidades/cobros';
import {
  alumnoCon,
  codigoDe,
  cotizar,
  cuerpoDeEnvio,
  enviar,
  type Escenario039c,
  fijarCupo,
  formulario,
  horaDe,
  inscribir,
  irA,
  llenar,
  M,
  mesDe,
  oferta,
  planDe,
  prepararEscenario039c,
  racha,
  renovar,
} from './escenario';

// Spec 039, criterio 47 (crítico, D-23): con A y B, el mismo DNI, las mismas horas y meses, nada de B pesa en A ni al revés; un id de B se comporta como uno que no existe; B no espera los bloqueos de A;
// `?academiaId=` no cambia nada. «Ahora» es el 28/12/2026.

const INEXISTENTE = '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f';

describe('039c, aislamiento entre academias en los varios meses', () => {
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
  const B = () => esc.e.B.id;
  const foto = async () => ({ a: await instantaneaDeLaAcademia(A()), b: await instantaneaDeLaAcademia(B()) });
  const normalizado = (texto: string) => texto.replaceAll(/[0-9a-f-]{36}/g, '<id>');

  const enB = (pagados: readonly string[], sobre: Partial<Parameters<typeof alumnoCon>[1]> = {}) =>
    alumnoCon(esc, { pagados, academiaId: B(), plan: esc.planB, clases: [esc.lunes07B], ...sobre });

  it('el cupo y las reservas de A no cuentan titulares de B: 20 titulares de B llenan B y A queda libre en todo mes futuro', async () => {
    for (let i = 0; i < 20; i += 1) await enB([M]);

    const deA = await formulario(ctx, '?mes=2027-01&meses=12');
    const deB = await formulario(ctx, '?mes=2027-01&meses=12', 'academia-b');

    expect(horaDe(deA)).toMatchObject({ cuposRestantes: 20, mesesSinCupo: [] });
    expect(horaDe(deB)).toMatchObject({ cuposRestantes: 0, mesesSinCupo: racha('2027-01', 12) });
  });

  it('el mismo DNI con meses pagados en B no se hace titular ni ocupa en A', async () => {
    const dni = dniInventado();
    await enB([M, '2027-01'], { dni });
    await fijarCupo(A(), '07:00', 1);

    const respuesta = await inscribir(ctx, esc, {
      mes: '2027-01',
      meses: 3,
      cookie: cookies.secretaria,
      sobre: { alumno: { dni } },
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    // Los ids sembrados son al azar: se comparan los meses, no el orden en que salen.
    expect((await leerMatriculas(B())).map((m) => textoDeMes(m)).sort()).toEqual([M, '2027-01']);
  });

  it('un planId de B se comporta como uno que no existe: cotización, envío y renovación, con la misma respuesta, sin escribir', async () => {
    const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
    const antes = await foto();
    const respuestasCon = async (planId: string) => {
      const plan = { ...esc.plan100, id: planId };
      return [
        await cotizar(ctx, esc, { mes: '2027-01', meses: 3, plan }),
        await inscribir(ctx, esc, { mes: '2027-01', meses: 3, plan, cookie: cookies.secretaria }),
        await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, { mes: '2027-01', meses: 3, plan }),
      ];
    };

    const deB = await respuestasCon(esc.planB.id);
    const inexistente = await respuestasCon(INEXISTENTE);

    for (const [i, respuesta] of deB.entries()) {
      expect(codigoDe(respuesta), respuesta.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
      expect(normalizado(respuesta.texto)).toBe(normalizado(inexistente[i]!.texto));
    }
    expect(await foto()).toEqual(antes);
  });

  it('un alumno de B no se renueva, no muestra su oferta ni su «pagado hasta», ni se libera desde A: 404 igual que uno que no existe', async () => {
    const deB = await enB([M, '2027-01', '2027-02']);
    const antes = await foto();
    const respuestasCon = async (id: string) => [
      await oferta(ctx, cookies.secretaria, id),
      await renovar(ctx, esc, cookies.secretaria, id, { mes: '2027-03', meses: 2 }),
      await ctx.http.post(
        `/api/alumnos/${id}/meses-pagados/liberacion`,
        { desde: '2027-01', motivo: 'Se retira de la academia' },
        { cookie: cookies.admin },
      ),
      await leerHorario(ctx, cookies.secretaria, id),
    ];

    const ajeno = await respuestasCon(deB.alumnoId);
    const inexistente = await respuestasCon(INEXISTENTE);

    for (const [i, respuesta] of ajeno.entries()) {
      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(normalizado(respuesta.texto)).toBe(normalizado(inexistente[i]!.texto));
      expect(respuesta.texto).not.toContain('pagadoHasta');
    }
    expect(await foto()).toEqual(antes);
  });

  it('la matrícula de B no se cambia de horario desde A, ni «en adelante»: 404 sin escribir', async () => {
    const deB = await enB([M, '2027-01']);
    const antes = await foto();

    const respuesta = await cambiarHorario(ctx, cookies.secretaria, deB.matriculaIds[1] as string, [esc.lunes07.id], {
      aplicarA: 'DESDE_ESTE_MES',
    });

    expect(respuesta.status, respuesta.texto).toBe(404);
    expect(await foto()).toEqual(antes);
  });

  it('`pagadoHasta` de A solo mira los meses de A aunque el mismo DNI tenga más en B', async () => {
    const dni = dniInventado();
    const enA = await alumnoCon(esc, { pagados: [M], dni });
    await enB(racha(M, 6), { dni });

    const respuesta = await oferta(ctx, cookies.secretaria, enA.alumnoId);

    expect(respuesta.body?.['pagadoHasta'], respuesta.texto).toBe('2026-12-31');
    expect(respuesta.body?.['mes']).toBe('2027-01');
  });

  it('liberar en A no toca ninguna matrícula de B del mismo DNI', async () => {
    const dni = dniInventado();
    const enA = await alumnoCon(esc, { pagados: [M, '2027-01'], dni });
    await enB([M, '2027-01'], { dni });
    const antesB = await instantaneaDeLaAcademia(B());

    const respuesta = await ctx.http.post(
      `/api/alumnos/${enA.alumnoId}/meses-pagados/liberacion?academiaId=${B()}`,
      { desde: '2027-01', motivo: 'Se retira de la academia' },
      { cookie: cookies.admin },
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await instantaneaDeLaAcademia(B())).toBe(antesB);
  });

  it('`?academiaId=` no cambia nada en el formulario de la racha', async () => {
    await llenar(esc, mesDe('2027-02'), 20);
    for (let i = 0; i < 3; i += 1) await enB([M]);

    const conId = await formulario(ctx, `?mes=2027-01&meses=3&academiaId=${B()}`);
    const sin = await formulario(ctx, '?mes=2027-01&meses=3');

    expect(conId.status, conId.texto).toBe(200);
    expect(conId.body?.['horas']).toEqual(sin.body?.['horas']);
  });

  it('B no espera los bloqueos de A: con las 07:00 de A retenidas, el envío de B responde', async () => {
    const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 });
    const cuerpoB = {
      ...cuerpo,
      inscripcion: {
        ...(cuerpo['inscripcion'] as Objeto),
        planId: esc.planB.id,
        horario: [{ diaSemana: 1, horaInicio: '07:00' }],
      },
    };
    const retenedor = await abrirRetenedor(A());
    try {
      await retenerHoras(['07:00'], A())(retenedor);
      const respuesta = await ctx.http.post(rutaPublica('academia-b', '/inscripcion'), cuerpoB);

      expect(respuesta.status, respuesta.texto).toBe(201);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
    expect(await leerMatriculas(B())).toHaveLength(3);
    expect(await leerMatriculas(A())).toEqual([]);
    expect(await enviar(ctx, cuerpo, cookies.secretaria)).toMatchObject({ status: 201 });
  });

  it('los meses elegibles de un plan de B no salen en A', async () => {
    const deB = await planDe(B(), { nombre: 'Verano de B', vigencia_inicio: '2027-01-01' });

    const respuesta = await formulario(ctx);

    expect(respuesta.texto).not.toContain(deB.id);
  });
});
