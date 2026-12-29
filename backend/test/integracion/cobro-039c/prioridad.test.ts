// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarPagoPendiente } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alumnoCon,
  DIC,
  type Escenario039c,
  fijarCupo,
  formulario,
  horaDe,
  horasSinCupo,
  inscribir,
  irA,
  llenar,
  M,
  planDe,
  prepararEscenario039c,
  renovar,
  sembrar,
  type Titular,
} from './escenario';

// Spec 039, criterios 32 a 34 (críticos; D-06, P5, P-1, P-2): la prioridad vale en todos los meses futuros. El titular de (d, h) en X es el alumno (no CLIENTE) cuya última matrícula VIGENTE anterior a X tiene
// (d, h), con M VIGENTE, y cuyo plan es elegible en X (para M+1 el plan no se mira). Cupo 20 los lunes a las 07:00; «ahora» el 22/12/2026.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])('039c, la prioridad en todos los meses con TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-22');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;

  /** `cantidad` alumnos con esos meses pagados en el lunes 07:00. */
  async function titulares(cantidad: number, opciones: Partial<Parameters<typeof alumnoCon>[1]> = {}) {
    const salida: Titular[] = [];
    for (let i = 0; i < cantidad; i += 1) {
      salida.push(await alumnoCon(esc, { pagados: [M], ...opciones }));
    }
    return salida;
  }

  const libres = async (mes: string, dia = 1, hora = '07:00') =>
    horaDe(await formulario(ctx, `?mes=${mes}`), dia, hora).cuposRestantes;

  describe('criterio 32: prioridad en meses lejanos', () => {
    it('18 alumnos con diciembre pagado: para junio de 2027 entran dos personas nuevas y la tercera recibe SIN_CUPO', async () => {
      await titulares(18);
      expect(await libres('2027-06')).toBe(2);

      const una = await inscribir(ctx, esc, { mes: '2027-06' });
      const dos = await inscribir(ctx, esc, { mes: '2027-06' });
      const tres = await inscribir(ctx, esc, { mes: '2027-06' });

      expect([una.status, dos.status], `${una.texto} ${dos.texto}`).toEqual([201, 201]);
      expect(horasSinCupo(tres)).toMatchObject([{ diaSemana: 1, horaInicio: '07:00' }]);
    });

    it.each(['2027-01', '2027-02', '2027-06', '2027-11', '2027-12'])(
      'aparta los 18 lugares en %s (todo mes futuro hasta M+12)',
      async (mes) => {
        await titulares(18);

        expect(await libres(mes)).toBe(2);
      },
    );

    it('no aparta lugar en M: diciembre muestra cupo − ocupación', async () => {
      await titulares(18);
      await llenar(esc, DIC, 1);

      expect(await libres(M)).toBe(1);
    });

    it('si el plan de 10 de ellos vence el 31/03/2027, para junio solo se apartan 8 (en abril, igual; en marzo, los 18)', async () => {
      const deVerano = await planDe(A(), { nombre: 'Hasta marzo', vigencia_fin: '2027-03-31' });
      await titulares(10, { plan: deVerano });
      await titulares(8);

      expect(await libres('2027-03')).toBe(2);
      expect(await libres('2027-04')).toBe(12);
      expect(await libres('2027-06')).toBe(12);
    });

    it('si 5 ya pagaron junio, cuentan como ocupados y no como reservas: quedan 2 lugares', async () => {
      await titulares(13);
      await titulares(5, { pagados: [M, '2027-06'] });

      expect(await libres('2027-06')).toBe(2);
    });

    it('un titular con junio en verificación ocupa y no aparta además', async () => {
      await titulares(17);
      const [otro] = await titulares(1);
      const c = await sembrar(esc, {
        desde: { anio: 2027, mes: 6 },
        meses: 1,
        conSolicitud: false,
        alumnoId: otro!.alumnoId,
        reservaVenceEn: null,
        estadoAlumno: 'ALUMNO_ACTIVO',
      });
      await sembrarPagoPendiente(c);

      expect(await libres('2027-06')).toBe(2);
    });

    it('un pago en verificación de diciembre no aparta ningún lugar', async () => {
      const pendiente = await sembrar(esc, { desde: DIC, meses: 1, reservaVenceEn: null });
      await sembrarPagoPendiente(pendiente);

      expect(await libres('2027-06')).toBe(20);
      expect(await libres(M)).toBe(19);
    });

    it('un CLIENTE con diciembre VIGENTE no aparta (solo un alumno)', async () => {
      await titulares(3, { estadoAlumno: 'CLIENTE' });

      expect(await libres('2027-06')).toBe(20);
    });

    it('la prioridad es por día y hora: el titular del lunes no aparta el martes', async () => {
      await titulares(4);

      expect(await libres('2027-06', 1)).toBe(16);
      expect(await libres('2027-06', 2)).toBe(20);
    });

    it('quien tiene marzo pagado pero no diciembre no aparta nada', async () => {
      await alumnoCon(esc, { pagados: ['2027-03'] });

      expect(await libres('2027-06')).toBe(20);
      expect(await libres('2027-03')).toBe(19);
    });
  });

  describe('criterio 33: el plan que termina (P-1) y la hora del último mes pagado (P-2)', () => {
    it('a) con un plan que vence el 31/12, su lunes 07:00 sigue apartado para enero y no para febrero', async () => {
      const deDiciembre = await planDe(A(), { nombre: 'Solo diciembre', vigencia_fin: '2026-12-31' });
      await titulares(3, { plan: deDiciembre });

      expect(await libres('2027-01')).toBe(17);
      expect(await libres('2027-02')).toBe(20);
      expect(await libres('2027-12')).toBe(20);
    });

    it('b) quien pagó enero a las 07:00 y febrero a las 08:00 tiene apartado, desde marzo, el 08:00 y no el 07:00', async () => {
      const lunes08 = esc.e.lunes08;
      await fijarCupo(A(), '08:00', 20);
      const primero = await alumnoCon(esc, { pagados: [M, '2027-01'] });
      await alumnoCon(esc, { pagados: ['2027-02'], alumnoId: primero.alumnoId, clases: [lunes08], dni: primero.dni });

      expect(await libres('2027-03', 1, '07:00')).toBe(20);
      expect(await libres('2027-03', 1, '08:00')).toBe(19);
      expect(await libres('2027-12', 1, '08:00')).toBe(19);
      // Enero y febrero son suyos, cada uno a su hora, sin apartar de más.
      expect(await libres('2027-01', 1, '07:00')).toBe(19);
      expect(await libres('2027-02', 1, '07:00')).toBe(20);
      expect(await libres('2027-02', 1, '08:00')).toBe(19);
    });

    it('b) la base de un mes es la última matrícula VIGENTE anterior a él: con marzo pagado a las 08:00, febrero mira enero', async () => {
      const lunes08 = esc.e.lunes08;
      await fijarCupo(A(), '08:00', 20);
      const primero = await alumnoCon(esc, { pagados: [M, '2027-01'] });
      await alumnoCon(esc, { pagados: ['2027-03'], alumnoId: primero.alumnoId, clases: [lunes08], dni: primero.dni });

      expect(await libres('2027-02', 1, '07:00')).toBe(19);
      expect(await libres('2027-02', 1, '08:00')).toBe(20);
      expect(await libres('2027-04', 1, '08:00')).toBe(19);
      expect(await libres('2027-04', 1, '07:00')).toBe(20);
    });

    it('c) quien solo tiene pagado de marzo en adelante no aparta nada hasta el 1 de marzo', async () => {
      await alumnoCon(esc, { pagados: ['2027-03', '2027-04'] });

      expect(await libres('2027-01')).toBe(20);
      expect(await libres('2027-02')).toBe(20);
      expect(await libres('2027-06')).toBe(20);

      await irA(ctx, esc, '2027-03-01', '00:00');
      expect(await libres('2027-06')).toBe(19);
    });
  });

  describe('criterio 34: el titular y el día 1', () => {
    it('un titular que renueva una racha usa su lugar en cada mes en que es titular, aunque la hora esté llena de reservas', async () => {
      const [yo] = await titulares(1);
      await titulares(19);

      const respuesta = await renovar(ctx, esc, cookies.secretaria, yo!.alumnoId, { mes: '2027-01', meses: 3 });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('un titular compite como alguien nuevo en los meses en que no es titular (su plan venció: solo enero)', async () => {
      const deDiciembre = await planDe(A(), { nombre: 'Solo diciembre', vigencia_fin: '2026-12-31' });
      const [yo] = await titulares(1, { plan: deDiciembre });
      await titulares(19);
      // Enero: 20 titulares. Febrero y marzo: 19 titulares más uno nuevo que llena.
      await llenar(esc, { anio: 2027, mes: 2 }, 1);

      const respuesta = await renovar(ctx, esc, cookies.secretaria, yo!.alumnoId, { mes: '2027-01', meses: 3 });

      expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }]);
    });

    it('quien no es titular en un mes no toma un lugar apartado en el medio de la racha', async () => {
      const otro = await alumnoCon(esc, { pagados: ['2026-11'] });
      await titulares(20);

      const respuesta = await renovar(ctx, esc, cookies.secretaria, otro.alumnoId, { mes: '2027-01', meses: 3 });

      expect(horasSinCupo(respuesta)).toEqual([
        { diaSemana: 1, horaInicio: '07:00', meses: ['2027-01', '2027-02', '2027-03'] },
      ]);
    });

    it('con más titulares que lugares, gana el primero', async () => {
      const dos = await titulares(2);
      await ejecutarComo(
        'propietario',
        "UPDATE cupos_por_hora SET cupo = 1 WHERE academia_id = $1::uuid AND hora_inicio = '07:00'",
        [A()],
        { academiaId: A() },
      );

      const primero = await renovar(ctx, esc, cookies.secretaria, dos[0]!.alumnoId, { mes: '2027-01', meses: 3 });
      const segundo = await renovar(ctx, esc, cookies.secretaria, dos[1]!.alumnoId, { mes: '2027-01', meses: 3 });

      expect(primero.status, primero.texto).toBe(201);
      expect(horasSinCupo(segundo)).toEqual([
        { diaSemana: 1, horaInicio: '07:00', meses: ['2027-01', '2027-02', '2027-03'] },
      ]);
    });

    it('el 31/12 a las 23:59:59.999 de Lima todavía aparta en todos los meses; el 1/1 a las 00:00 quien no pagó enero deja de apartar en todos', async () => {
      await titulares(5);

      await irA(ctx, esc, '2026-12-31', '23:59:59.999');
      expect([await libres('2027-01'), await libres('2027-06'), await libres('2027-12')]).toEqual([15, 15, 15]);

      await irA(ctx, esc, '2027-01-01', '00:00:00.000');
      expect([await libres('2027-01'), await libres('2027-02'), await libres('2027-06')]).toEqual([20, 20, 20]);
    });

    it('quien tiene pagado el mes que empieza conserva su lugar en los meses siguientes', async () => {
      await titulares(5, { pagados: [M, '2027-01'] });

      await irA(ctx, esc, '2027-01-01', '00:00:00.000');

      expect([await libres('2027-02'), await libres('2027-06'), await libres('2028-01')]).toEqual([15, 15, 15]);
    });

    it('nada se guarda ni se borra: volver a mirar con el reloj antes del día 1 devuelve lo mismo que antes', async () => {
      await titulares(5);
      await irA(ctx, esc, '2027-01-01', '00:00:00.000');
      expect(await libres('2027-06')).toBe(20);

      await irA(ctx, esc, '2026-12-31', '23:59:59.999');

      expect(await libres('2027-06')).toBe(15);
    });
  });
});
