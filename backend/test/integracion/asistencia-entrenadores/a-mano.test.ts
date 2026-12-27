// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { IP_RE } from '../../utilidades/inscripciones';
import {
  ACCION_REGISTRADA,
  alas,
  anular,
  asistencias,
  CLAVES_DEL_RESULTADO,
  codigo,
  conflicto,
  crearClase,
  type DatosManual,
  en,
  enLima,
  type Escenario035,
  filaDeAsistencia,
  insertar,
  instantanea,
  LUNES,
  LUNES_SIGUIENTE,
  manual,
  MARTES,
  MOTIVO,
  prepararEscenario,
  resultado,
  sembrarCierre,
} from './utilidades';

// Criterio 13 (crítico, D-42 punto 4, RN-22): registro a mano, sus horas, sus errores en orden y su auditoría.
// Criterio 14 (crítico, P-6): se registra y se anula en fechas del mes en curso y del anterior, hasta hoy.
// Lecturas de estas pruebas: los errores del registro a mano son 409 (contrato: «201 o 200; 404; 409») y la entrada mal formada, 400; no se prueba el borde de `CLASE_NO_INICIADA`
// entre 30 minutos antes y el inicio, ni la hora de llegada igual al fin de la clase (ambiguos en la especificación).

describe('el registro a mano (criterios 13 y 14)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (hora = '17:20', fecha = LUNES) => alas(ctx, esc, hora, fecha).secretaria;
  const deE1 = (sobre: Partial<DatosManual> = {}): DatosManual => ({
    entrenadorId: esc.e1.id,
    claseId: esc.c1.id,
    ...sobre,
  });
  const inactivar = (id: string) =>
    ejecutarComo('propietario', `UPDATE usuarios SET estado = 'INACTIVO' WHERE id = $1::uuid`, [id], {
      academiaId: esc.A.id,
    });
  /** E2 con su propia clase a las 17:00 (otro nivel): está en el agua a la hora de c1. */
  const e2Ocupado = () => crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'INTERMEDIO' });
  const registrarC1 = () => insertar('propietario', 'asistencias_entrenador', esc.A.id, filaDeAsistencia(esc, esc.c1));

  /** El 409 esperado, sin escribir ni auditar. */
  async function rechazada(cookie: string, datos: DatosManual, esperado: string): Promise<void> {
    const antes = await instantanea(esc);
    conflicto(await manual(ctx, cookie, datos), esperado);
    expect(await instantanea(esc), 'un rechazo no escribe ni audita').toBe(antes);
  }

  describe('registrar (criterio 13)', () => {
    it.each(['secretaria', 'admin'] as const)(
      'la %s registra a las 17:20 que llegó a las 16:55: puntual, a mano, con motivo y auditado',
      async (quien) => {
        const cookie = alas(ctx, esc, '17:20')[quien];
        const clave = randomUUID();

        const respuesta = await manual(ctx, cookie, deE1({ horaLlegada: '16:55', claveIdempotencia: clave }));

        const marcada = resultado(respuesta);
        expect(Object.keys(marcada).sort()).toEqual(CLAVES_DEL_RESULTADO);
        expect(marcada.asistencia).toMatchObject({
          fecha: LUNES,
          horaLlegada: '16:55',
          tipo: 'TITULAR',
          estadoLlegada: 'PUNTUAL',
          metodo: 'MANUAL',
        });
        expect(marcada.continuaHasta).toBe('20:00');
        const actor = quien === 'admin' ? esc.admin.id : esc.secretaria.id;
        const [fila] = await asistencias(esc.A.id);
        expect(fila).toMatchObject({
          id: marcada.asistencia.id,
          entrenador_id: esc.e1.id,
          clase_id: esc.c1.id,
          fecha: LUNES,
          hora_inicio: '17:00',
          hora_fin: '18:00',
          metodo: 'MANUAL',
          motivo: MOTIVO,
          registrado_por: actor,
          clave_idempotencia: clave,
        });
        expect(fila?.llegada_en.toISOString()).toBe(enLima(LUNES, '16:55').toISOString());
        expect(fila?.registrado_en.toISOString()).toBe(enLima(LUNES, '17:20').toISOString());
        const [auditada, ...resto] = await leerAuditoriaDeAcademia(esc.A.id, ACCION_REGISTRADA);
        expect(resto).toEqual([]);
        expect(auditada?.actor_id).toBe(actor);
        expect(auditada?.ip).toMatch(IP_RE);
        expect(auditada?.fecha_hora.toISOString()).toBe(enLima(LUNES, '17:20').toISOString());
        expect(JSON.stringify(auditada)).toContain(MOTIVO);
      },
    );

    it('sin hora de llegada y con la clase en curso, llegó ahora (tarde)', async () => {
      const marcada = resultado(await manual(ctx, secretaria(), deE1()));

      expect(marcada.asistencia).toMatchObject({ horaLlegada: '17:20', estadoLlegada: 'TARDE' });
    });

    it.each([
      ['16:30', 'PUNTUAL'],
      ['17:10', 'PUNTUAL'],
      ['17:11', 'TARDE'],
      ['17:20', 'TARDE'],
    ])('a las 17:20, «llegó a las %s» queda %s', async (hora, estado) => {
      const marcada = resultado(await manual(ctx, secretaria(), deE1({ horaLlegada: hora })));

      expect(marcada.asistencia).toMatchObject({ horaLlegada: hora, estadoLlegada: estado });
    });

    it.each(['16:29', '17:21'])(
      'a las 17:20, «llegó a las %s» (antes de 30 minutos o después de ahora): HORA_FUERA_DE_LA_CLASE',
      async (hora) => {
        await rechazada(secretaria(), deE1({ horaLlegada: hora }), 'HORA_FUERA_DE_LA_CLASE');
      },
    );

    it('con la clase terminada la hora es obligatoria y va hasta el fin de la clase', async () => {
      const cookie = secretaria('21:00');

      await rechazada(cookie, deE1(), 'HORA_FUERA_DE_LA_CLASE');
      await rechazada(cookie, deE1({ horaLlegada: '18:01' }), 'HORA_FUERA_DE_LA_CLASE');
      await rechazada(cookie, deE1({ horaLlegada: '16:29' }), 'HORA_FUERA_DE_LA_CLASE');
      expect(resultado(await manual(ctx, cookie, deE1({ horaLlegada: '17:59' }))).asistencia.estadoLlegada).toBe(
        'TARDE',
      );
    });

    it('en la tercera clase del bloque, la hora va desde 30 minutos antes del bloque', async () => {
      const cookie = secretaria('21:00');

      const marcada = resultado(await manual(ctx, cookie, deE1({ claseId: esc.c3.id, horaLlegada: '16:35' })));

      expect(marcada.asistencia).toMatchObject({ horaLlegada: '16:35', estadoLlegada: 'PUNTUAL' });
    });

    it('la misma clave responde 200 sin escribir; con otros datos, CLAVE_YA_USADA', async () => {
      const cookie = secretaria();
      const datos = deE1({ horaLlegada: '16:55', claveIdempotencia: randomUUID() });
      const primera = resultado(await manual(ctx, cookie, datos));
      const antes = await instantanea(esc);

      const repetida = resultado(await manual(ctx, cookie, datos), 200);

      expect(repetida.asistencia).toEqual(primera.asistencia);
      expect(repetida.repetida).toBe(true);
      conflicto(await manual(ctx, cookie, { ...datos, claseId: esc.c2.id }), 'CLAVE_YA_USADA');
      conflicto(await manual(ctx, cookie, { ...datos, entrenadorId: esc.e2.id }), 'CLAVE_YA_USADA');
      expect(await instantanea(esc)).toBe(antes);
    });

    it('un entrenador o una clase de B o inventados, o quien no es entrenador: 404, sin escribir', async () => {
      const cookie = secretaria();
      const antes = await instantanea(esc);

      for (const datos of [
        deE1({ entrenadorId: esc.e1B.id }),
        deE1({ entrenadorId: esc.secretaria.id }),
        deE1({ entrenadorId: esc.alumnoUsuario.id }),
        deE1({ entrenadorId: randomUUID() }),
        deE1({ claseId: esc.claseB.id }),
        deE1({ claseId: randomUUID() }),
      ]) {
        const respuesta = await manual(ctx, cookie, datos);
        expect(respuesta.status, `${JSON.stringify(datos)} ${respuesta.texto}`).toBe(404);
      }
      expect(await instantanea(esc)).toBe(antes);
    });

    it.each<[string, Record<string, unknown>]>([
      ['sin motivo', { motivo: undefined }],
      ['con un motivo de 2 caracteres', { motivo: 'no' }],
      ['con un motivo de 201 caracteres', { motivo: 'a'.repeat(201) }],
      ['con una hora mal escrita', { horaLlegada: '5 pm' }],
      ['con una fecha mal escrita', { fecha: '08/03/2027' }],
      ['con la academia en el cuerpo', { academiaId: randomUUID() }],
    ])('%s responde 400 y no escribe', async (_nombre, sobre) => {
      const antes = await instantanea(esc);

      const respuesta = await manual(ctx, secretaria(), { ...deE1(), ...sobre });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await instantanea(esc)).toBe(antes);
    });
  });

  describe('los errores, en orden (criterio 13)', () => {
    it('ENTRENADOR_INACTIVO', async () => {
      await inactivar(esc.e1.id);
      await rechazada(secretaria(), deE1(), 'ENTRENADOR_INACTIVO');
    });

    it('FECHA_NO_PERMITIDA: una fecha futura', async () => {
      await rechazada(secretaria(), deE1({ fecha: LUNES_SIGUIENTE, horaLlegada: '17:00' }), 'FECHA_NO_PERMITIDA');
    });

    it('CLASE_CERRADA', async () => {
      await sembrarCierre(esc, LUNES);
      await rechazada(secretaria(), deE1(), 'CLASE_CERRADA');
    });

    it('SIN_CLASE_ESE_DIA: otro día de la semana, o antes de que la clase existiera', async () => {
      await rechazada(secretaria('17:20', MARTES), deE1({ fecha: MARTES }), 'SIN_CLASE_ESE_DIA');
      await ejecutarComo(
        'propietario',
        `UPDATE clases SET creado_en = TIMESTAMPTZ '2027-03-08 17:01:00-05' WHERE id = $1::uuid`,
        [esc.c1.id],
        { academiaId: esc.A.id },
      );
      await rechazada(secretaria(), deE1(), 'SIN_CLASE_ESE_DIA');
    });

    it('CLASE_NO_INICIADA', async () => {
      await rechazada(secretaria('15:00'), deE1(), 'CLASE_NO_INICIADA');
    });

    it('TITULAR_DISTINTO', async () => {
      await rechazada(secretaria(), deE1({ entrenadorId: esc.e2.id }), 'TITULAR_DISTINTO');
    });

    it('CLASE_YA_REGISTRADA', async () => {
      await registrarC1();
      await rechazada(secretaria(), deE1(), 'CLASE_YA_REGISTRADA');
    });

    it('ENTRENADOR_OCUPADO', async () => {
      await e2Ocupado();
      await rechazada(secretaria(), deE1({ entrenadorId: esc.e2.id, reemplazo: true }), 'ENTRENADOR_OCUPADO');
    });

    it('el 404 gana a la clave: una clave usada con una clase de B responde 404', async () => {
      const cookie = secretaria();
      const clave = randomUUID();
      resultado(await manual(ctx, cookie, deE1({ claveIdempotencia: clave })));

      const respuesta = await manual(ctx, cookie, deE1({ claseId: esc.claseB.id, claveIdempotencia: clave }));

      expect(respuesta.status, respuesta.texto).toBe(404);
    });

    it('la clave gana a ENTRENADOR_INACTIVO: repetir responde 200; con la clave de otro, CLAVE_YA_USADA', async () => {
      const cookie = secretaria();
      const datos = deE1({ claveIdempotencia: randomUUID() });
      resultado(await manual(ctx, cookie, datos));
      await inactivar(esc.e1.id);
      await inactivar(esc.e2.id);

      resultado(await manual(ctx, cookie, datos), 200);
      conflicto(await manual(ctx, cookie, { ...datos, entrenadorId: esc.e2.id }), 'CLAVE_YA_USADA');
    });

    it('ENTRENADOR_INACTIVO gana a FECHA_NO_PERMITIDA', async () => {
      await inactivar(esc.e1.id);
      await rechazada(secretaria(), deE1({ fecha: LUNES_SIGUIENTE }), 'ENTRENADOR_INACTIVO');
    });

    it('FECHA_NO_PERMITIDA gana a CLASE_CERRADA y a SIN_CLASE_ESE_DIA', async () => {
      await sembrarCierre(esc, '2027-01-25');
      await rechazada(secretaria(), deE1({ fecha: '2027-01-25', horaLlegada: '17:00' }), 'FECHA_NO_PERMITIDA');
      await rechazada(secretaria(), deE1({ fecha: '2027-03-16', horaLlegada: '17:00' }), 'FECHA_NO_PERMITIDA');
    });

    it('CLASE_CERRADA gana a TITULAR_DISTINTO', async () => {
      await sembrarCierre(esc, LUNES);
      await rechazada(secretaria(), deE1({ entrenadorId: esc.e2.id }), 'CLASE_CERRADA');
    });

    it('SIN_CLASE_ESE_DIA gana a CLASE_NO_INICIADA', async () => {
      await rechazada(secretaria('15:00', MARTES), deE1({ fecha: MARTES }), 'SIN_CLASE_ESE_DIA');
    });

    it('CLASE_NO_INICIADA gana a TITULAR_DISTINTO', async () => {
      await rechazada(secretaria('15:00'), deE1({ entrenadorId: esc.e2.id }), 'CLASE_NO_INICIADA');
    });

    it('TITULAR_DISTINTO gana a CLASE_YA_REGISTRADA', async () => {
      await registrarC1();
      await rechazada(secretaria(), deE1({ entrenadorId: esc.e2.id }), 'TITULAR_DISTINTO');
    });

    it('CLASE_YA_REGISTRADA gana a ENTRENADOR_OCUPADO', async () => {
      await registrarC1();
      await e2Ocupado();
      await rechazada(secretaria(), deE1({ entrenadorId: esc.e2.id, reemplazo: true }), 'CLASE_YA_REGISTRADA');
    });

    it('ENTRENADOR_OCUPADO gana a HORA_FUERA_DE_LA_CLASE', async () => {
      await e2Ocupado();
      await rechazada(
        secretaria(),
        deE1({ entrenadorId: esc.e2.id, reemplazo: true, horaLlegada: '15:00' }),
        'ENTRENADOR_OCUPADO',
      );
    });
  });

  describe('hasta cuándo (criterio 14)', () => {
    it('el 01/04 a las 00:00 se corrige la clase del 31/03 de 20:00 a 21:00; el 28/02 ya no', async () => {
      const noche = await crearClase(esc.A.id, esc.e1.id, '20:00', { dia: 3 });
      const cookie = en(ctx, esc, enLima('2027-04-01', '00:00')).secretaria;
      const datos = deE1({ claseId: noche.id, horaLlegada: '20:05' });

      await rechazada(cookie, { ...datos, fecha: '2027-02-28' }, 'FECHA_NO_PERMITIDA');
      const marcada = resultado(await manual(ctx, cookie, { ...datos, fecha: '2027-03-31' }));

      expect(marcada.asistencia).toMatchObject({ fecha: '2027-03-31', horaLlegada: '20:05' });
      resultado(await manual(ctx, cookie, deE1({ fecha: '2027-03-01', horaLlegada: '17:05' })));
    });

    it('el 31/03 a las 23:59 de Lima (en UTC ya es abril) vale febrero, y no enero ni el 1/04', async () => {
      const cookie = en(ctx, esc, enLima('2027-03-31', '23:59:59.999')).secretaria;

      await rechazada(cookie, deE1({ fecha: '2027-01-25', horaLlegada: '17:05' }), 'FECHA_NO_PERMITIDA');
      await rechazada(cookie, deE1({ fecha: '2027-04-05', horaLlegada: '17:05' }), 'FECHA_NO_PERMITIDA');
      resultado(await manual(ctx, cookie, deE1({ fecha: '2027-02-01', horaLlegada: '17:05' })));
    });

    it('anular: vale en el mes en curso y el anterior; antes, 409 FECHA_NO_PERMITIDA sin escribir', async () => {
      const antigua = filaDeAsistencia(esc, esc.c1, {
        fecha: '2027-01-25',
        llegada_en: enLima('2027-01-25', '16:55'),
      });
      const anterior = filaDeAsistencia(esc, esc.c1, {
        fecha: '2027-02-01',
        llegada_en: enLima('2027-02-01', '16:55'),
      });
      await insertar('propietario', 'asistencias_entrenador', esc.A.id, antigua);
      await insertar('propietario', 'asistencias_entrenador', esc.A.id, anterior);
      const cookie = en(ctx, esc, enLima('2027-03-31', '23:59:59.999')).secretaria;
      const antes = await instantanea(esc);

      const rechazo = await anular(ctx, cookie, antigua['id'] as string);

      expect([rechazo.status, codigo(rechazo)]).toEqual([409, 'FECHA_NO_PERMITIDA']);
      expect(await instantanea(esc)).toBe(antes);
      expect((await anular(ctx, cookie, anterior['id'] as string)).status).toBe(200);
    });
  });
});
