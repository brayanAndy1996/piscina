// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_REPROGRAMADA,
  AHORA_016,
  camposConError,
  claseDe,
  codigoDe,
  cuerpoReprogramacion,
  detallesDe,
  type Escenario016,
  FECHA_CLASE,
  fijarEstadoDeUsuario,
  instantaneaCompleta,
  leerClasePorId,
  leerIngresosDeClases,
  leerPagosDeClases,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPagoDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 13 (crítico, DR-7): `POST /api/clases-particulares/{id}/reprogramacion` con `{ fecha, horaInicio, duracionMinutos, entrenadorId, motivo }` (estricto; motivo de 3 a 200 caracteres visibles) cambia el horario o el entrenador de una `AUTORIZADA` (también con un pago en verificación) o una `PAGADA` y responde 200 con `{ claseParticular }`.
// Otro estado, 409 `CLASE_PARTICULAR_NO_REPROGRAMABLE` con `detalles.estado`. `precio` o `alumnoId` en el cuerpo, 400 (campo de más). Valen los criterios 9 y 10 con el horario nuevo; el mismo horario y el mismo entrenador, 200 sin escribir. No toca pagos, caja ni tickets.
// Lecturas estrictas elegidas: (1) los cinco campos del cuerpo son obligatorios; (2) «el mismo horario y el mismo entrenador» es la misma fecha, hora, duración y entrenador (el motivo no cuenta); (3) un entrenador inactivo, también el mismo que ya tenía la clase, responde `ENTRENADOR_NO_VALIDO` cuando la reprogramación cambia algo (el caso límite de la spec: «al reprogramar hay que elegir uno activo»);
// (4) «no toca pagos, caja ni tickets» se comprueba con las tablas `pagos`, `movimientos_caja`, `cajas` y `cierres_caja` antes y después; (5) la clase queda en el mismo estado (`AUTORIZADA` o `PAGADA`) y con el mismo precio y la misma persona.

describe('reprogramar una clase particular (criterio 13)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const reprogramar = (id: string, sobre: Objeto = {}, cookie: string | undefined = esc.cookies.admin) =>
    reprogramarClaseApi(ctx, cookie, id, cuerpoReprogramacion(esc.e.entrenadorA.id, sobre));
  const dinero = async () => {
    const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    return JSON.stringify({
      pagos: tablas['pagos'],
      movimientos: tablas['movimientos_caja'],
      cajas: tablas['cajas'],
      cierres: tablas['cierres_caja'],
    });
  };

  describe('lo que se reprograma', () => {
    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'una clase %s cambia de fecha, hora, duración y entrenador: 200 con { claseParticular }, en el mismo estado, con el mismo precio y la misma persona',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });

        const respuesta = await reprogramarClaseApi(ctx, esc.cookies.admin, clase.id, {
          fecha: '2026-12-17',
          horaInicio: '16:15',
          duracionMinutos: 90,
          entrenadorId: esc.entrenadorA2.id,
          motivo: 'La persona pidió otro horario',
        });

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(Object.keys(respuesta.body ?? {})).toEqual(['claseParticular']);
        expect(claseDe(respuesta)).toMatchObject({
          id: clase.id,
          estado,
          fecha: '2026-12-17',
          horaInicio: '16:15',
          horaFin: '17:45',
          duracionMinutos: 90,
          entrenador: { id: esc.entrenadorA2.id },
          precio: '50.00',
          alumno: { id: clase.alumnoId },
        });
        const fila = await leerClasePorId(A(), clase.id);
        expect(fila).toMatchObject({
          estado,
          fecha: '2026-12-17',
          hora_inicio: '16:15',
          duracion_minutos: 90,
          entrenador_id: esc.entrenadorA2.id,
          precio: '50.00',
          alumno_id: clase.alumnoId,
        });
        expect(fila.actualizado_en.getTime()).toBe(AHORA_016.getTime());
      },
    );

    it('una AUTORIZADA con un pago en verificación también se reprograma, y su pago sigue pendiente', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const pago = await sembrarPagoDeClase(esc, clase);

      const respuesta = await reprogramar(clase.id, { horaInicio: '14:00' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(claseDe(respuesta)).toMatchObject({
        estado: 'AUTORIZADA',
        horaInicio: '14:00',
        ultimoPago: { id: pago.id, estado: 'PENDIENTE_VERIFICACION' },
      });
    });

    it.each([
      ['solo la hora', { horaInicio: '15:00' }, { hora_inicio: '15:00' }],
      ['solo la fecha', { fecha: '2026-12-22' }, { fecha: '2026-12-22' }],
      ['solo la duración', { duracionMinutos: 45 }, { duracion_minutos: 45 }],
    ])('se puede cambiar %s', async (_nombre, sobre, esperado) => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });

      const respuesta = await reprogramar(clase.id, { horaInicio: '10:00', ...sobre });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerClasePorId(A(), clase.id)).toMatchObject(esperado);
    });

    it('una clase pagada reprogramada sigue pagada: no toca pagos, caja ni tickets', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA' });
      const antes = await dinero();
      const pagosAntes = await leerPagosDeClases(A());
      const ingresosAntes = await leerIngresosDeClases(A());

      const respuesta = await reprogramar(clase.id, { horaInicio: '15:00' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await dinero()).toBe(antes);
      expect(await leerPagosDeClases(A())).toEqual(pagosAntes);
      expect(await leerIngresosDeClases(A())).toEqual(ingresosAntes);
    });

    it('los límites del horario se aceptan: 08:00, 19:00 con 60 minutos y 19:30 con 30 minutos', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });

      for (const sobre of [
        { horaInicio: '08:00' },
        { horaInicio: '19:00', duracionMinutos: 60 },
        { horaInicio: '19:30', duracionMinutos: 30 },
      ]) {
        const respuesta = await reprogramar(clase.id, sobre);

        expect(respuesta.status, `${JSON.stringify(sobre)}: ${respuesta.texto}`).toBe(200);
      }
    });
  });

  describe('solo una AUTORIZADA o una PAGADA: 409 CLASE_PARTICULAR_NO_REPROGRAMABLE con detalles.estado', () => {
    it.each(['CREADA', 'REALIZADA', 'CANCELADA'] as const)(
      'una clase %s no se reprograma y no cambia',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await reprogramar(clase.id);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([
          409,
          'CLASE_PARTICULAR_NO_REPROGRAMABLE',
        ]);
        expect(detallesDe(respuesta)['estado']).toBe(estado);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );
  });

  describe('el mismo horario y el mismo entrenador: 200 sin escribir', () => {
    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'una clase %s reprogramada a lo que ya tiene responde 200, sin escribir ni auditar, aunque el motivo sea otro',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await reprogramarClaseApi(ctx, esc.cookies.admin, clase.id, {
          fecha: clase.fecha,
          horaInicio: clase.horaInicio,
          duracionMinutos: clase.duracionMinutos,
          entrenadorId: clase.entrenadorId,
          motivo: 'Un motivo cualquiera',
        });

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(claseDe(respuesta)).toMatchObject({ id: clase.id, estado, horaInicio: clase.horaInicio });
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_REPROGRAMADA)).toEqual([]);
      },
    );

    it('reprogramar dos veces lo mismo deja un solo cambio y una sola auditoría', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

      const primera = await reprogramar(clase.id, { horaInicio: '15:00' });
      const segunda = await reprogramar(clase.id, { horaInicio: '15:00', motivo: 'Otro motivo escrito después' });

      expect([primera.status, segunda.status]).toEqual([200, 200]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_REPROGRAMADA)).toHaveLength(1);
    });
  });

  describe('el cuerpo: 400 SOLICITUD_INVALIDA', () => {
    it.each(['fecha', 'horaInicio', 'duracionMinutos', 'entrenadorId', 'motivo'])(
      'sin %s responde 400 con ese campo',
      async (campo) => {
        const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await reprogramar(clase.id, { [campo]: undefined });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toContain(campo);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it.each([
      ['un motivo de 2 caracteres', { motivo: 'ab' }],
      ['un motivo de solo espacios', { motivo: '        ' }],
      ['un motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
      ['una hora que no es múltiplo de 15', { horaInicio: '10:10' }],
      ['una duración de 135', { duracionMinutos: 135 }],
      ['una fecha mal escrita', { fecha: '17/12/2026' }],
      ['un entrenadorId que no es UUID', { entrenadorId: 'x' }],
    ] as [string, Objeto][])('%s', async (_nombre, sobre) => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

      const respuesta = await reprogramar(clase.id, sobre);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('el motivo de 3 y de 200 caracteres se acepta', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

      expect((await reprogramar(clase.id, { horaInicio: '15:00', motivo: 'abc' })).status).toBe(200);
      expect((await reprogramar(clase.id, { horaInicio: '16:00', motivo: 'm'.repeat(200) })).status).toBe(200);
    });

    it.each([
      ['el precio', { precio: '10' }],
      ['la persona', { alumnoId: randomUUID() }],
      ['el estado', { estado: 'CREADA' }],
      ['la academia', { academiaId: randomUUID() }],
      ['la clave de idempotencia', { claveIdempotencia: randomUUID() }],
    ] as [string, Objeto][])(
      '%s en el cuerpo es un campo de más y responde 400, sin cambiar nada',
      async (_nombre, extra) => {
        const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await reprogramar(clase.id, extra);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );
  });

  describe('valen los criterios 9 y 10 con el horario nuevo', () => {
    it('un horario nuevo en el pasado o a más de 366 días responde 409 HORARIO_NO_PERMITIDO (PASADO o DEMASIADO_LEJOS) y la clase no cambia', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const ayer = await reprogramar(clase.id, { fecha: '2026-11-10' });
      const ahora = await reprogramar(clase.id, { fecha: '2026-11-11', horaInicio: '10:00' });
      const lejos = await reprogramar(clase.id, { fecha: '2027-11-13' });

      for (const respuesta of [ayer, ahora, lejos])
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect([detallesDe(ayer)['motivo'], detallesDe(ahora)['motivo'], detallesDe(lejos)['motivo']]).toEqual([
        'PASADO',
        'PASADO',
        'DEMASIADO_LEJOS',
      ]);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('el horario nuevo a las 10:15 de hoy se acepta (un cuarto de hora después de «ahora») y la clase de hoy a las 10:00 es PASADO', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA' });

      const aceptada = await reprogramar(clase.id, { fecha: '2026-11-11', horaInicio: '10:15' });
      const rechazada = await reprogramar(clase.id, { fecha: '2026-11-11', horaInicio: '10:00' });

      expect(aceptada.status, aceptada.texto).toBe(200);
      expect([rechazada.status, codigoDe(rechazada)]).toEqual([409, 'HORARIO_NO_PERMITIDO']);
    });

    it('un choque con otra clase del entrenador nuevo responde 409 ENTRENADOR_OCUPADO con detalles.choque, y no choca consigo misma', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '12:00', entrenadorId: esc.entrenadorA2.id });

      const choque = await reprogramar(clase.id, { entrenadorId: esc.entrenadorA2.id, horaInicio: '12:30' });
      const sola = await reprogramar(clase.id, { horaInicio: '10:15' });

      expect([choque.status, codigoDe(choque)], choque.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(choque)['choque']).toEqual({
        tipo: 'CLASE_PARTICULAR',
        fecha: FECHA_CLASE,
        horaInicio: '12:00',
        horaFin: '13:00',
      });
      expect(sola.status, sola.texto).toBe(200);
    });

    it('un choque con una clase grupal activa del entrenador (el martes a las 18:00) responde 409 ENTRENADOR_OCUPADO con tipo CLASE', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA' });

      const respuesta = await reprogramar(clase.id, { horaInicio: '17:30' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuesta)['choque']).toMatchObject({ tipo: 'CLASE', horaInicio: '18:00', horaFin: '19:00' });
    });

    it('un entrenador que no existe, de otra academia o que no es entrenador responde 409 ENTRENADOR_NO_VALIDO', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

      for (const entrenadorId of [randomUUID(), esc.entrenadorB.id, esc.e.secretariaA.id]) {
        const respuesta = await reprogramar(clase.id, { entrenadorId });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      }
    });

    it('si el entrenador de la clase se desactivó, hay que elegir uno activo: con el mismo (inactivo) responde ENTRENADOR_NO_VALIDO y con otro activo, 200; la clase sigue autorizada hasta entonces', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', entrenadorId: esc.entrenadorA2.id });
      await fijarEstadoDeUsuario(A(), esc.entrenadorA2.id, 'INACTIVO');

      const mismo = await reprogramar(clase.id, { entrenadorId: esc.entrenadorA2.id, horaInicio: '15:00' });
      const otro = await reprogramar(clase.id, { entrenadorId: esc.e.entrenadorA.id, horaInicio: '15:00' });

      expect([mismo.status, codigoDe(mismo)], mismo.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(otro.status, otro.texto).toBe(200);
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        estado: 'AUTORIZADA',
        entrenador_id: esc.e.entrenadorA.id,
      });
    });

    it('una clase CANCELADA del entrenador nuevo a la misma hora no choca', async () => {
      await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '15:00', entrenadorId: esc.entrenadorA2.id });
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });

      const respuesta = await reprogramar(clase.id, { entrenadorId: esc.entrenadorA2.id, horaInicio: '15:00' });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });
});
