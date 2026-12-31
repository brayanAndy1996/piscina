// spec: 049-limite-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cambiosDelLimite,
  CODIGO_CERRADAS,
  consumoDe,
  exigirRespuesta200,
  exigirRutas049,
  exigirTabla049,
  MENSAJE_PUBLICO,
  MENSAJE_RECEPCION,
  MES_M,
  MES_M1,
  pedirFormulario,
  ponerLimite,
  recibeInscripciones,
  RUTA_CONSUMO,
  rutaLimite,
  sembrarActivos,
  sembrarPersona,
} from '../../utilidades/escenario-limite-alumnos';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  partesDeLaAcademia,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  type AppInscripciones,
  codigoDe,
  conRetencion,
  crearAppInscripciones,
  cuerpoCotizacion,
  cuerpoInscripcion,
  llenarClase,
  retenerClases,
  rutaPublica,
  sinUuid,
} from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';

// Criterios 17, 18 y 19 (críticos, D-29, D-44.10, D-45.8): lo que sale por la API. El formulario dice solo si recibe inscripciones; ninguna respuesta pública lleva
// cifras; y el consumo y el aviso los ven solo el ADMIN y la SECRETARIA de su academia.

const CLAVES_DEL_FORMULARIO = [
  'academia',
  'consentimientos',
  'horas',
  'hoy',
  'mes',
  'mesEnCurso',
  'planes',
  'recibeInscripciones',
];

describe('lo que sale por la API (criterios 17 a 19)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioDePagos();
    exigirRutas049(ctx.app);
    await exigirTabla049();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => e.A.id;
  const cookies = () => cookiesDePagos(e);
  const activos = (n: number, academiaId = A()) =>
    sembrarActivos(
      academiaId,
      academiaId === A() ? e.lunes.id : e.lunesB.id,
      academiaId === A() ? e.plan.id : e.planB.id,
      n,
    );

  describe('criterio 17: `recibeInscripciones` en el formulario público', () => {
    it('es true sin límite y con lugar, y false con la academia llena, con la misma regla del envío', async () => {
      expect(await recibeInscripciones(ctx)).toBe(true);
      await activos(2);
      await ponerLimite(A(), 3);
      expect(await recibeInscripciones(ctx)).toBe(true);
      await ponerLimite(A(), 2);
      expect(await recibeInscripciones(ctx)).toBe(false);
      await ponerLimite(A(), null);
      expect(await recibeInscripciones(ctx)).toBe(true);
    });

    it('la reserva de una persona nueva lo vuelve false, y vuelve a true al vencer', async () => {
      await sembrarCobrable(e);
      await ponerLimite(A(), 1);
      expect(await recibeInscripciones(ctx)).toBe(false);

      ctx.reloj.fijar(new Date(AHORA_007.getTime() + 24 * 60 * 60 * 1000));

      expect(await recibeInscripciones(ctx)).toBe(true);
    });

    it.each([
      ['sin consulta', ''],
      ['con ?mes= del mes siguiente', '?mes=2026-12'],
      ['con ?mes= y ?meses=', '?mes=2026-12&meses=3'],
      ['con un mes que no es de inscripción', '?mes=2025-01'],
    ])('no depende del mes ni de la cantidad de meses (%s), ni de si hay sesión', async (_nombre, consulta) => {
      await activos(1);
      await ponerLimite(A(), 1);

      for (const cookie of [undefined, cookies().secretaria, cookies().admin, cookies().adminB]) {
        expect(await recibeInscripciones(ctx, { consulta, cookie })).toBe(false);
      }
    });

    it('el resto de la respuesta no cambia, y la academia B sigue recibiendo', async () => {
      await activos(1);
      const sinLimite = exigirRespuesta200(await pedirFormulario(ctx));
      await ponerLimite(A(), 1);
      const llena = exigirRespuesta200(await pedirFormulario(ctx));

      expect(Object.keys(llena).sort()).toEqual(CLAVES_DEL_FORMULARIO);
      expect(llena['recibeInscripciones']).toBe(false);
      expect({ ...llena, recibeInscripciones: true }).toEqual(sinLimite);
      expect(await recibeInscripciones(ctx, { nombreCorto: 'academia-b' })).toBe(true);
    });

    it('no escribe ni audita', async () => {
      await activos(1);
      await ponerLimite(A(), 1);
      const antes = JSON.stringify(await partesDeLaAcademia(A()));

      expect(await recibeInscripciones(ctx)).toBe(false);

      expect(JSON.stringify(await partesDeLaAcademia(A()))).toBe(antes);
      expect(await cambiosDelLimite(A())).toEqual([]);
    });

    it('no bloquea: se lee mientras un envío de la academia está en curso', async () => {
      await ponerLimite(A(), 5);
      const enviado = await cuerpoInscripcion(e);
      let durante: unknown = 'sin leer';

      const { resultados } = await conRetencion({
        academiaId: A(),
        retener: retenerClases([e.lunes.id, e.miercoles.id, e.viernes.id], A()),
        enviar: [
          () => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), enviado),
          async () => {
            const respuesta = await ctx.http.get(rutaPublica('academia-a', '/inscripcion'));
            durante = respuesta.body?.['recibeInscripciones'];
            return respuesta;
          },
        ],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(durante).toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([201, 200]);
    });
  });

  describe('criterio 18: sin cifras en público', () => {
    beforeEach(async () => {
      await activos(137);
      await ponerLimite(A(), 137);
    });

    it('el 409 no lleva `detalles` ni ninguna cifra: el mensaje del público y el de la recepción son los de la spec', async () => {
      const enviado = await cuerpoInscripcion(e);

      const publico = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), enviado);
      const recepcion = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), enviado, {
        cookie: cookies().secretaria,
      });

      expect(publico.body).toEqual({ codigo: CODIGO_CERRADAS, mensaje: MENSAJE_PUBLICO });
      expect(recepcion.body).toEqual({ codigo: CODIGO_CERRADAS, mensaje: MENSAJE_RECEPCION });
      for (const respuesta of [publico, recepcion]) expect(respuesta.texto).not.toMatch(/137|detalles|\d/);
    });

    it('el formulario, la cotización y los datos de la academia no llevan el límite, el consumo ni los lugares que faltan', async () => {
      const formulario = await pedirFormulario(ctx);
      const cotizacion = await ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), cuerpoCotizacion(e));
      const academia = await ctx.http.get(rutaPublica('academia-a'));

      expect(Object.keys(formulario.body ?? {}).sort()).toEqual(CLAVES_DEL_FORMULARIO);
      expect(formulario.body?.['recibeInscripciones']).toBe(false);
      expect(cotizacion.status, 'la cotización no cambia: no reserva ni bloquea').toBe(200);
      for (const respuesta of [formulario, cotizacion, academia]) {
        // Sin los UUID, que pueden traer «137» por azar.
        expect(sinUuid(respuesta.texto)).not.toMatch(/137|"limite"|"activos"|"tomados"|"restantes"/);
      }
    });
  });

  describe('criterio 19: el consumo de la academia', () => {
    it.each(['admin', 'secretaria'] as const)('%s recibe { limite, activos, aviso } de su academia', async (rol) => {
      await activos(2);
      await ponerLimite(A(), 150);

      const consumo = await consumoDe(ctx, cookies()[rol]);

      expect(consumo).toEqual({ limite: 150, activos: 2, aviso: 'NINGUNO' });
    });

    it.each(['entrenador', 'alumno'] as const)('%s recibe 403 sin cifras', async (rol) => {
      await activos(2);
      await ponerLimite(A(), 150);

      const respuesta = await ctx.http.get(RUTA_CONSUMO, { cookie: cookies()[rol] });

      expect(respuesta.status, respuesta.texto).toBe(403);
      expect(respuesta.texto).not.toMatch(/150|activos|aviso/);
    });

    it('sin sesión, o con la sesión de plataforma, 401', async () => {
      const sinSesion = await ctx.http.get(RUTA_CONSUMO);
      const plataforma = await ctx.http.get(RUTA_CONSUMO, { cookie: cookieDeSesion(e.superadmin, AHORA_007) });

      expect([sinSesion.status, plataforma.status], `${sinSesion.texto} | ${plataforma.texto}`).toEqual([401, 401]);
    });

    it('sin límite responde { limite: null, activos, aviso: NINGUNO }, sea cual sea el consumo', async () => {
      await activos(5);

      expect(await consumoDe(ctx, cookies().admin)).toEqual({ limite: null, activos: 5, aviso: 'NINGUNO' });
      await ponerLimite(A(), null);
      expect(await consumoDe(ctx, cookies().admin)).toEqual({ limite: null, activos: 5, aviso: 'NINGUNO' });
    });

    it.each([
      [150, 134, 'NINGUNO'],
      [150, 135, 'CERCA'],
      [150, 149, 'CERCA'],
      [150, 150, 'COMPLETO'],
      [150, 152, 'COMPLETO'],
      [10, 8, 'NINGUNO'],
      [10, 9, 'CERCA'],
      [11, 9, 'NINGUNO'],
      [11, 10, 'CERCA'],
      [1, 0, 'NINGUNO'],
      [1, 1, 'COMPLETO'],
    ])(
      'con límite %i y %i activos, el aviso es %s (el 90 por ciento, con enteros)',
      async (limite, cantidad, aviso) => {
        await activos(cantidad);
        await ponerLimite(A(), limite);

        expect(await consumoDe(ctx, cookies().secretaria)).toEqual({ limite, activos: cantidad, aviso });
      },
    );

    it('140 activos y 10 reservas con límite 150: COMPLETO mostrando 140 (DR-6)', async () => {
      await activos(140);
      await llenarClase(A(), e.viernes.id, e.plan.id, 10, {
        mes: MES_M,
        estado: 'RESERVADA',
        reservaVenceEn: new Date(AHORA_007.getTime() + 60 * 60 * 1000),
      });
      await ponerLimite(A(), 150);

      expect(await consumoDe(ctx, cookies().admin)).toEqual({ limite: 150, activos: 140, aviso: 'COMPLETO' });
    });

    it('las reservas sin llenar la academia no acercan el aviso: el 90 % se mide con los activos', async () => {
      await activos(8);
      await llenarClase(A(), e.viernes.id, e.plan.id, 1, { mes: MES_M, estado: 'RESERVADA' });
      await ponerLimite(A(), 10);

      expect(await consumoDe(ctx, cookies().admin)).toEqual({ limite: 10, activos: 8, aviso: 'NINGUNO' });
    });

    it('cada academia ve solo lo suyo, y el Superadmin ve de cada una solo { limite, activos }', async () => {
      await activos(9);
      await ponerLimite(A(), 10);
      await sembrarPersona(e.B.id, e.planB.id, { matriculas: [MES_M, MES_M1] });
      await ponerLimite(e.B.id, 5);

      expect(await consumoDe(ctx, cookies().admin)).toEqual({ limite: 10, activos: 9, aviso: 'CERCA' });
      expect(await consumoDe(ctx, cookies().adminB)).toEqual({ limite: 5, activos: 1, aviso: 'NINGUNO' });
      const superadmin = cookieDeSesion(e.superadmin, AHORA_007);
      const deA = await ctx.http.get(rutaLimite(A()), { cookie: superadmin });
      expect(deA.body).toEqual({ limite: 10, activos: 9 });
      const respuestaDeB = await ctx.http.get(rutaLimite(e.B.id), { cookie: superadmin });
      expect(respuestaDeB.body).toEqual({ limite: 5, activos: 1 });
    });

    it('quien no tiene el permiso tampoco aprende el consumo por el error', async () => {
      await activos(1);
      await ponerLimite(A(), 1);

      const respuesta = await ctx.http.get(RUTA_CONSUMO, { cookie: cookies().alumno });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
    });
  });
});
