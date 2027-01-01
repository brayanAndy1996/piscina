// spec: 049-limite-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  CODIGO_CERRADAS,
  exigirRutas049,
  exigirTabla049,
  MENSAJE_PUBLICO,
  MENSAJE_RECEPCION,
  MES_M,
  ponerLimite,
  sembrarPersona,
} from '../../utilidades/escenario-limite-alumnos';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  partesDeLaAcademia,
  rutaCancelar,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { enLima } from '../../utilidades/escenario-asistencia';
import {
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  cuerpoInscripcion,
  cuerpoInscripcionMenor,
  detallesDe,
  EnviadorDePrueba,
  leerAlumnos,
  llenarClase,
  type Objeto,
  rutaPublica,
  sembrarSolicitud,
  solicitudDe,
  VEINTICUATRO_HORAS,
} from '../../utilidades/inscripciones';
import { dniInventado } from '../../utilidades/usuarios';

// Criterios 10, 11, 12 y 15 (críticos, D-44.10, D-45.7, D-45.8): con la academia llena no entra ninguna persona nueva, en línea ni en recepción, antes de pagar y sin
// escribir nada; el borde del límite; el cliente que vuelve; y el orden de los errores.

describe('el bloqueo de la inscripción (criterios 10, 11, 12 y 15)', () => {
  let ctx: AppInscripciones;
  let correo: EnviadorDePrueba;
  let e: EscenarioPagos;

  beforeAll(async () => {
    correo = new EnviadorDePrueba();
    ctx = await crearAppInscripciones({ correo });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    correo.mensajes.length = 0;
    e = await crearEscenarioDePagos();
    exigirRutas049(ctx.app);
    await exigirTabla049();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => e.A.id;
  const cookies = () => cookiesDePagos(e, ctx.reloj.ahora());
  const enviar = (cuerpo: unknown, cookie?: string) =>
    ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie });
  const cuerpo = (opciones: Parameters<typeof cuerpoInscripcion>[1] = {}) =>
    cuerpoInscripcion(e, { ahora: ctx.reloj.ahora(), ...opciones });
  const activo = () => sembrarPersona(A(), e.plan.id, { matriculas: [MES_M] });

  /** Todo lo de A que un envío podría tocar, con los cobros (criterio 10). */
  async function foto(): Promise<string> {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT count(*)::int AS n FROM cobros WHERE academia_id = $1::uuid',
      [A()],
      { academiaId: A() },
    );
    return JSON.stringify({ partes: await partesDeLaAcademia(A()), cobros: (rows[0] as { n: number }).n });
  }

  /** Espera el 409 de academia llena, con el mensaje dado y sin `detalles`. */
  function exigirCerradas(respuesta: Awaited<ReturnType<typeof enviar>>, mensaje: string): void {
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, CODIGO_CERRADAS]);
    expect(respuesta.body).toEqual({ codigo: CODIGO_CERRADAS, mensaje });
  }

  async function llenar(): Promise<void> {
    await activo();
    await ponerLimite(A(), 1);
  }

  describe('criterio 10: bloqueo al enviar', () => {
    it('el público recibe 409 INSCRIPCIONES_CERRADAS y no se crea ni cambia nada, ni sale un correo', async () => {
      await llenar();
      const enviado = await cuerpo({ sobre: { alumno: { correo: 'familia@ejemplo.test' } } });
      const antes = await foto();

      const respuesta = await enviar(enviado);

      exigirCerradas(respuesta, MENSAJE_PUBLICO);
      expect(await foto()).toBe(antes);
      expect(correo.mensajes).toEqual([]);
      await ponerLimite(A(), 2);
      expect((await enviar(enviado)).status, 'el mismo envío entra con lugar').toBe(201);
    });

    it('una persona menor con su apoderado tampoco deja nada: ni alumno, ni consentimientos, ni solicitud', async () => {
      await llenar();
      const enviado = await cuerpoInscripcionMenor(e);
      const antes = await foto();

      exigirCerradas(await enviar(enviado), MENSAJE_PUBLICO);

      expect(await foto()).toBe(antes);
    });

    it.each(['secretaria', 'admin'] as const)(
      'la recepción (%s) recibe el mismo código con su mensaje, sin excepción por rol y sin escribir nada',
      async (rol) => {
        await llenar();
        const enviado = await cuerpo();
        const antes = await foto();

        const respuesta = await enviar(enviado, cookies()[rol]);

        exigirCerradas(respuesta, MENSAJE_RECEPCION);
        expect(await foto()).toBe(antes);
        expect(correo.mensajes).toEqual([]);
      },
    );

    it.each(['entrenador', 'alumno', 'secretariaB'] as const)(
      'con la sesión de %s se trata como el público (mensaje del público)',
      async (rol) => {
        await llenar();

        exigirCerradas(await enviar(await cuerpo(), cookies()[rol]), MENSAJE_PUBLICO);
      },
    );

    it.each([
      ['el mes en curso', '2026-11'],
      ['el mes siguiente', '2026-12'],
      ['dentro de doce meses (M+12)', '2027-11'],
    ])('vale para una inscripción en %s, en línea y en recepción', async (_nombre, mes) => {
      await llenar();
      const enviado = await cuerpo({ sobre: { inscripcion: { mes } } });
      const antes = await foto();

      exigirCerradas(await enviar(enviado), MENSAJE_PUBLICO);
      exigirCerradas(await enviar(enviado, cookies().secretaria), MENSAJE_RECEPCION);

      expect(await foto()).toBe(antes);
      await ponerLimite(A(), 2);
      expect((await enviar(enviado)).status, `con lugar, ${mes} sí se acepta`).toBe(201);
    });

    it('desde el día 15, la recepción en el mes en curso también se bloquea', async () => {
      await llenar();
      ctx.reloj.fijar(enLima('2026-11-20', '10:00'));

      exigirCerradas(await enviar(await cuerpo(), cookies().secretaria), MENSAJE_RECEPCION);
    });
  });

  describe('criterio 11: el borde', () => {
    it('con límite 3 y 2 tomados, entra una persona nueva y la siguiente recibe el 409', async () => {
      await activo();
      await sembrarCobrable(e);
      await ponerLimite(A(), 3);

      const entra = await enviar(await cuerpo());
      const no = await enviar(await cuerpo());

      expect(entra.status, entra.texto).toBe(201);
      exigirCerradas(no, MENSAJE_PUBLICO);
      expect(await leerAlumnos(A())).toHaveLength(3);
    });

    it('al subir el límite o quitarlo, el siguiente envío ya entra', async () => {
      await llenar();
      const primero = await cuerpo();
      exigirCerradas(await enviar(primero), MENSAJE_PUBLICO);

      await ponerLimite(A(), 2);
      expect((await enviar(primero)).status).toBe(201);
      const segundo = await cuerpo();
      exigirCerradas(await enviar(segundo), MENSAJE_PUBLICO);
      await ponerLimite(A(), null);
      expect((await enviar(segundo)).status).toBe(201);
    });

    it('al vencer una reserva, el siguiente envío ya entra, sin que corra ninguna tarea', async () => {
      await ponerLimite(A(), 1);
      expect((await enviar(await cuerpo())).status).toBe(201);
      const segundo = await cuerpo();
      exigirCerradas(await enviar(segundo), MENSAJE_PUBLICO);

      ctx.reloj.fijar(new Date(AHORA_007.getTime() + VEINTICUATRO_HORAS));

      expect((await enviar(await cuerpo())).status).toBe(201);
    });

    it('al cancelar una solicitud, el siguiente envío ya entra', async () => {
      const cliente = await sembrarCobrable(e);
      await ponerLimite(A(), 1);
      const enviado = await cuerpo();
      exigirCerradas(await enviar(enviado), MENSAJE_PUBLICO);

      const cancelada = await ctx.http.post(
        rutaCancelar(cliente.solicitudId),
        { motivo: 'Pidió que la cancelen por teléfono' },
        { cookie: cookies().admin },
      );
      expect(cancelada.status, cancelada.texto).toBe(200);

      expect((await enviar(enviado)).status).toBe(201);
    });

    it('sin límite (sin fila o con null) nunca hay 409 por esta causa', async () => {
      await llenarClase(A(), e.viernes.id, e.plan.id, 3);
      for (let i = 0; i < 3; i++) {
        const respuesta = await enviar(await cuerpo(), cookies().secretaria);
        expect(respuesta.status, respuesta.texto).toBe(201);
      }
      await ponerLimite(A(), null);
      for (let i = 0; i < 3; i++) {
        const respuesta = await enviar(await cuerpo(), cookies().secretaria);
        expect(respuesta.status, respuesta.texto).toBe(201);
      }
    });
  });

  describe('criterio 12: un cliente que vuelve es una persona nueva', () => {
    it.each([
      ['cancelada', 'CANCELADA'],
      ['vencida', 'PENDIENTE_PAGO_VENCIDA'],
      ['ya marcada como vencida', 'VENCIDA'],
    ] as const)(
      'con la reserva %s: con la academia llena recibe el 409; con un lugar libre entra y ocupa uno',
      async (_nombre, estado) => {
        const dni = dniInventado();
        await sembrarSolicitud(A(), { planId: e.plan.id, claseIds: [e.lunes.id], estado, dni });
        await llenar();
        const vuelve = await cuerpo({ sobre: { alumno: { dni } } });
        const antes = await foto();

        exigirCerradas(await enviar(vuelve), MENSAJE_PUBLICO);
        expect(await foto()).toBe(antes);

        await ponerLimite(A(), 2);
        const entra = await enviar(vuelve);
        expect(entra.status, entra.texto).toBe(201);
        exigirCerradas(await enviar(await cuerpo()), MENSAJE_PUBLICO);
      },
    );

    it('sus reservas viejas no suman: tras cancelar dos, vuelve a ocupar un solo lugar', async () => {
      await activo();
      await ponerLimite(A(), 2);
      const dni = dniInventado();
      for (let i = 0; i < 3; i++) {
        const respuesta = await enviar(await cuerpo({ sobre: { alumno: { dni } } }));
        expect(respuesta.status, `envío ${i + 1}: ${respuesta.texto}`).toBe(201);
        if (i < 2) {
          const [solicitud] = (
            await ejecutarComo(
              'propietario',
              'SELECT id FROM solicitudes_inscripcion WHERE academia_id = $1::uuid AND codigo = $2',
              [A(), solicitudDe(respuesta).codigo],
              { academiaId: A() },
            )
          ).rows as { id: string }[];
          const cancelada = await ctx.http.post(
            rutaCancelar(solicitud?.id as string),
            { motivo: 'Pidió que la cancelen por teléfono' },
            { cookie: cookies().admin },
          );
          expect(cancelada.status, cancelada.texto).toBe(200);
        }
      }

      exigirCerradas(await enviar(await cuerpo()), MENSAJE_PUBLICO);
    });
  });

  describe('criterio 15: el orden de los errores', () => {
    /** Con la academia llena, `INSCRIPCIONES_CERRADAS` no se adelanta a este error (y un envío correcto sí recibe el 409 de llena). */
    async function exigirPrimero(enviado: Objeto, codigo: string, opciones: { cookie?: string } = {}): Promise<void> {
      const respuesta = await enviar(enviado, opciones.cookie);
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, codigo]);
      exigirCerradas(await enviar(await cuerpo()), MENSAJE_PUBLICO);
    }

    it('SOLICITUD_YA_REGISTRADA va primero: repetir el envío que tomó el último lugar responde con su código', async () => {
      await ponerLimite(A(), 1);
      const enviado = await cuerpo();
      const primero = await enviar(enviado);
      expect(primero.status, primero.texto).toBe(201);

      const repetido = await enviar(enviado);

      expect([repetido.status, codigoDe(repetido)], repetido.texto).toEqual([409, 'SOLICITUD_YA_REGISTRADA']);
      expect(detallesDe(repetido)).toEqual({ codigo: solicitudDe(primero).codigo });
      exigirCerradas(await enviar(await cuerpo()), MENSAJE_PUBLICO);
    });

    it('TEXTOS_ACTUALIZADOS va antes', async () => {
      await llenar();

      await exigirPrimero(
        await cuerpo({ sobre: { consentimientos: { version: 'una-version-antigua' } } }),
        'TEXTOS_ACTUALIZADOS',
      );
    });

    it('MES_CAMBIO va antes', async () => {
      await llenar();

      await exigirPrimero(await cuerpo({ sobre: { inscripcion: { mes: '2026-10' } } }), 'MES_CAMBIO');
    });

    it('MES_SOLO_EN_RECEPCION va antes', async () => {
      await llenar();
      ctx.reloj.fijar(enLima('2026-11-20', '10:00'));
      const enviado = await cuerpo();

      const respuesta = await enviar(enviado);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MES_SOLO_EN_RECEPCION']);
      exigirCerradas(await enviar(await cuerpo({ sobre: { inscripcion: { mes: '2026-12' } } })), MENSAJE_PUBLICO);
    });

    it('PLAN_NO_DISPONIBLE va antes', async () => {
      await llenar();

      await exigirPrimero(await cuerpo({ sobre: { inscripcion: { planId: e.planB.id } } }), 'PLAN_NO_DISPONIBLE');
    });

    it('DNI_YA_REGISTRADO va antes: un alumno no ve el aviso de academia llena', async () => {
      const dni = dniInventado();
      await sembrarPersona(A(), e.plan.id, { dni, matriculas: [MES_M] });
      await ponerLimite(A(), 1);

      await exigirPrimero(await cuerpo({ sobre: { alumno: { dni } } }), 'DNI_YA_REGISTRADO');
    });

    it('DNI_YA_REGISTRADO va antes: quien tiene una solicitud activa no ve el aviso de academia llena', async () => {
      const dni = dniInventado();
      await sembrarCobrable(e, { dni });
      await ponerLimite(A(), 1);

      await exigirPrimero(await cuerpo({ sobre: { alumno: { dni } } }), 'DNI_YA_REGISTRADO');
    });

    it('va antes de LIMITE_DE_RESERVAS_PENDIENTES', async () => {
      for (let i = 0; i < 5; i++) expect((await enviar(await cuerpo())).status).toBe(201);
      await ponerLimite(A(), 5);
      const sexto = await cuerpo();

      exigirCerradas(await enviar(sexto), MENSAJE_PUBLICO);

      await ponerLimite(A(), 100);
      const control = await enviar(sexto);
      expect(codigoDe(control), 'control: con lugar es el límite por conexión').toBe('LIMITE_DE_RESERVAS_PENDIENTES');
    });

    it.each<[string, (base: EscenarioPagos) => Parameters<typeof cuerpoInscripcion>[1], string]>([
      ['SELECCION_NO_VALIDA', (base) => ({ clases: [base.lunes, base.martes, base.miercoles] }), 'SELECCION_NO_VALIDA'],
      ['MONTO_CAMBIO', () => ({ sobre: { inscripcion: { montoMostrado: '999.00' } } }), 'MONTO_CAMBIO'],
    ])('va antes de %s', async (_nombre, opciones, codigo) => {
      await llenar();
      const enviado = await cuerpo(opciones(e));

      exigirCerradas(await enviar(enviado), MENSAJE_PUBLICO);

      await ponerLimite(A(), 2);
      expect(codigoDe(await enviar(enviado)), 'control: con lugar').toBe(codigo);
    });

    it('va antes de SIN_CUPO', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 20);
      await ponerLimite(A(), 20);
      const enviado = await cuerpo();

      exigirCerradas(await enviar(enviado), MENSAJE_PUBLICO);

      await ponerLimite(A(), 100);
      expect(codigoDe(await enviar(enviado)), 'control: con lugar').toBe('SIN_CUPO');
    });

    it('un envío mal formado sigue respondiendo 400, con la academia llena', async () => {
      await llenar();

      const respuesta = await enviar({ claveIdempotencia: randomUUID() });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      exigirCerradas(await enviar(await cuerpo()), MENSAJE_PUBLICO);
    });
  });
});
