// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { sembrarPagoRechazado, textoDeMes } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { leerCobros } from '../../utilidades/cobros';
import { leerMatriculas, leerSolicitudes } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { VIAS, volverAPagar } from '../cobro-039b/escenario';
import {
  alumnoCon,
  claseDe,
  codigoDe,
  detalles,
  DIC,
  ENE,
  enLimaDe,
  type Escenario039c,
  FEB,
  fijarCupo,
  formulario,
  horaDe,
  horasDe,
  horasSinCupo,
  inscribir,
  irA,
  llenar,
  MAR,
  mesDe,
  ocupacionDe,
  oferta,
  planDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
  sinCupo,
} from './escenario';

// Spec 039, criterios 31 y 37 (críticos; D-43 punto 6, RN-11): el cupo es el de cada mes de la racha, todo o nada; lo que se muestra es lo que se decide. Cupo 20 los lunes a las 07:00; «ahora» el 22/12/2026.

const RACHA = racha('2027-01', 3);

describe('039c, el cupo en todos los meses de la racha', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-22');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const ahora = () => ctx.reloj.ahora();
  const foto = () => instantaneaDeLaAcademia(A());
  const ocupados = () => ocupacionDe(esc, RACHA, ahora());

  describe('criterio 31: todos los meses o ninguno', () => {
    it.each([
      ['el primero', ['2027-01']],
      ['el del medio', ['2027-02']],
      ['el último', ['2027-03']],
      ['el primero y el último', ['2027-01', '2027-03']],
      ['los tres', ['2027-01', '2027-02', '2027-03']],
    ])(
      'con %s lleno, la inscripción de enero a marzo responde 409 SIN_CUPO con esos meses y no escribe alumno, solicitud, cobro ni matrícula',
      async (_nombre, llenos) => {
        for (const mes of llenos) await llenar(esc, mesDe(mes), 20);
        const antes = await foto();
        const ocupacionAntes = await ocupados();
        // La foto no trae los cobros; `llenar` ya sembró los suyos, así que se compara contra lo que había antes del envío.
        const registros = async () => ({ solicitudes: await leerSolicitudes(A()), cobros: await leerCobros(A()) });
        const registrosAntes = await registros();

        const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

        expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: llenos }]);
        expect(await foto(), 'no escribe nada').toBe(antes);
        expect(await ocupados()).toEqual(ocupacionAntes);
        expect(await registros()).toEqual(registrosAntes);
      },
    );

    it('con lugar en los tres (19 de 20 en cada mes) responde 201 y ocupa los tres; la siguiente, SIN_CUPO en los tres', async () => {
      for (const mes of RACHA) await llenar(esc, mesDe(mes), 19);

      const entra = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });
      const fuera = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

      expect(entra.status, entra.texto).toBe(201);
      expect(await ocupados()).toEqual([20, 20, 20]);
      expect(horasSinCupo(fuera)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: RACHA }]);
      expect(await leerMatriculas(A())).toHaveLength(19 * 3 + 3);
    });

    it('con dos horas llenas en meses distintos, `detalles.horas` trae cada una con sus meses', async () => {
      const dos = await planDe(A(), {
        nombre: 'Lunes y martes',
        veces_por_semana: 2,
        clases_por_mes: 8,
        precio: '200.00',
      });
      await llenar(esc, MAR, 20, esc.lunes07);
      await llenar(esc, ENE, 20, esc.martes07);
      const antes = await foto();

      const respuesta = await inscribir(ctx, esc, {
        mes: '2027-01',
        meses: 3,
        plan: dos,
        clases: [esc.lunes07, esc.martes07],
      });

      expect(horasSinCupo(respuesta)).toEqual([
        { diaSemana: 1, horaInicio: '07:00', meses: ['2027-03'] },
        { diaSemana: 2, horaInicio: '07:00', meses: ['2027-01'] },
      ]);
      expect(await foto()).toBe(antes);
    });

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'la renovación por %s con febrero lleno responde 409 SIN_CUPO con febrero y no escribe nada',
      async (via) => {
        const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });
        await llenar(esc, FEB, 20);
        const antes = await foto();

        const respuesta = await renovar(ctx, esc, cookies.secretaria, alumno.alumnoId, {
          mes: '2027-01',
          meses: 3,
          via,
        });

        expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }]);
        expect(await foto()).toBe(antes);
        expect(await ocupados()).toEqual([0, 20, 0]);
      },
    );

    it.each(VIAS)(
      'un nuevo intento por %s tras un rechazo, con el mes del medio lleno, responde 409 SIN_CUPO con febrero sin pago ni matrícula viva',
      async (via) => {
        // Las utilidades de la 039b declaran la operación del 28/12.
        const cookiesDel28 = await irA(ctx, esc, '2026-12-28');
        const c = await sembrar(esc, { desde: ENE, meses: 3, creadoEn: enLimaDe('2026-12-28') });
        await sembrarPagoRechazado(c, esc.e.secretariaA.id);
        await llenar(esc, FEB, 20);
        const pagos = (await leerPagos(A())).length;

        const respuesta = await volverAPagar(ctx, cookiesDel28.secretaria, c, via);

        expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }]);
        expect(await leerPagos(A())).toHaveLength(pagos);
        expect(await ocupados()).toEqual([0, 20, 0]);
      },
    );

    it('una reserva vencida no ocupa; una en verificación y una de 24 horas vigente, sí', async () => {
      await fijarCupo(A(), '07:00', 2);
      await sembrar(esc, { desde: FEB, meses: 1, reservaVenceEn: enLimaDe('2026-12-21') });
      await sembrar(esc, { desde: FEB, meses: 1, reservaVenceEn: null });
      const antesDeLaUltima = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });
      expect(antesDeLaUltima.status, antesDeLaUltima.texto).toBe(201);
      await sembrar(esc, { desde: FEB, meses: 1, reservaVenceEn: enLimaDe('2026-12-23') });

      const respuesta = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

      expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }]);
    });

    it('nunca pasa del cupo: cuatro envíos de enero a marzo a la vez con un lugar en febrero dejan febrero en 20', async () => {
      await llenar(esc, FEB, 19);
      const cuerpos = [];
      for (let i = 0; i < 4; i += 1) cuerpos.push({ mes: '2027-01', meses: 3, cookie: cookies.secretaria });

      const respuestas = await Promise.all(cuerpos.map((c) => inscribir(ctx, esc, c)));

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
      expect(respuestas.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await ocupacionDe(esc, RACHA, ahora())).toEqual([1, 20, 1]);
    });
  });

  describe('criterio 37: el cupo que se muestra es el que se decide', () => {
    /** Enero con 5 ocupados, febrero lleno y marzo con 3; el martes, 2 en enero. */
    async function preparar() {
      await llenar(esc, ENE, 5);
      await llenar(esc, FEB, 20);
      await llenar(esc, MAR, 3);
      await llenar(esc, ENE, 2, esc.martes07);
    }

    it.each([
      ['?mes=2027-01&meses=3', 0, ['2027-02']],
      ['?mes=2027-01&meses=1', 15, []],
      ['?mes=2027-01', 15, []],
      ['?mes=2027-02', 0, ['2027-02']],
      ['?mes=2027-03&meses=2', 17, []],
      ['?mes=2027-02&meses=2', 0, ['2027-02']],
    ])('el formulario %s muestra %i cupos del lunes y mesesSinCupo %j', async (consulta, libres, sin) => {
      await preparar();

      const respuesta = await formulario(ctx, consulta);

      expect(horaDe(respuesta, 1)).toMatchObject({ cuposRestantes: libres, mesesSinCupo: sin });
    });

    it('cada hora de la respuesta trae su menor cupo: el martes, 18 en tres meses', async () => {
      await preparar();

      const respuesta = await formulario(ctx, '?mes=2027-01&meses=3');

      expect(horaDe(respuesta, 2)).toMatchObject({ cuposRestantes: 18, mesesSinCupo: [] });
    });

    it('sin `mes` es M (diciembre) y sin `meses`, uno', async () => {
      await llenar(esc, DIC, 7);

      const sinNada = await formulario(ctx);
      const conM = await formulario(ctx, '?mes=2026-12&meses=1');

      expect(horaDe(sinNada)).toMatchObject({ cuposRestantes: 13, mesesSinCupo: [] });
      expect(horaDe(conM)).toEqual(horaDe(sinNada));
    });

    it.each(['?mes=2026-11', '?mes=2028-01', '?mes=2027-12&meses=2', '?mes=2028-01&meses=3'])(
      'un rango fuera de lo elegible (%s) responde 200 sin horas',
      async (consulta) => {
        const respuesta = await formulario(ctx, consulta);

        expect(horasDe(respuesta)).toEqual([]);
      },
    );

    it.each([['0'], ['13'], ['1.5'], ['tres'], ['']])('`?meses=%s` responde 400 SOLICITUD_INVALIDA', async (meses) => {
      const respuesta = await formulario(ctx, `?mes=2027-01&meses=${meses}`);

      expect(codigoDe(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('lo que se muestra es lo que pasa al enviar: con 0 es SIN_CUPO con esos meses, con 1 o más es 201', async () => {
      await preparar();
      const muestraCero = horaDe(await formulario(ctx, '?mes=2027-01&meses=3'));
      const muestraLibre = horaDe(await formulario(ctx, '?mes=2027-03&meses=2'));

      const lleno = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });
      const libre = await inscribir(ctx, esc, { mes: '2027-03', meses: 2 });

      expect(muestraCero.cuposRestantes).toBe(0);
      expect(horasSinCupo(lleno)[0]?.meses).toEqual(muestraCero.mesesSinCupo);
      expect(muestraLibre.cuposRestantes).toBeGreaterThan(0);
      expect(libre.status, libre.texto).toBe(201);
    });

    it.each(RACHA)(
      'el mes que se muestra es el que se cobra: pedir %s crea la matrícula de ese mes y ninguno más',
      async (mes) => {
        const respuesta = await inscribir(ctx, esc, { mes, meses: 1 });

        expect(respuesta.status, respuesta.texto).toBe(201);
        const matriculas = await leerMatriculas(A());
        expect(matriculas.map((m) => textoDeMes(m))).toEqual([mes]);
      },
    );

    it('la oferta de la renovación trae el menor cupo libre de la racha y mesesSinCupo, igual que el formulario', async () => {
      await preparar();
      const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });

      const respuesta = await oferta(ctx, cookies.secretaria, alumno.alumnoId, 'mes=2027-01&meses=3');

      expect(horaDe(respuesta, 1)).toMatchObject({ cuposRestantes: 0, mesesSinCupo: ['2027-02'] });
      expect(horaDe(respuesta, 2)).toMatchObject({ cuposRestantes: 18, mesesSinCupo: [] });
    });

    it('la oferta de la renovación de un solo mes (sin `meses`) da el cupo de ese mes', async () => {
      await preparar();
      const alumno = await alumnoCon(esc, { pagados: ['2026-11'] });

      const enero = await oferta(ctx, cookies.secretaria, alumno.alumnoId, 'mes=2027-01');

      expect(horaDe(enero, 1)).toMatchObject({ cuposRestantes: 15, mesesSinCupo: [] });
    });

    it('una clase nueva en una hora de otro nivel cuenta en el cupo: la ocupación es por día y hora', async () => {
      const intermedio = await claseDe(A(), 1, '07:00', 'INTERMEDIO');
      await llenar(esc, FEB, 20, intermedio);

      const respuesta = await formulario(ctx, '?mes=2027-01&meses=3');
      const envio = await inscribir(ctx, esc, { mes: '2027-01', meses: 3 });

      expect(horaDe(respuesta)).toMatchObject({ cuposRestantes: 0, mesesSinCupo: ['2027-02'] });
      sinCupo(envio);
      expect(detalles(envio)).toBeDefined();
    });
  });
});
