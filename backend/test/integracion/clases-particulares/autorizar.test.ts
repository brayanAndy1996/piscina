// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_AUTORIZADA,
  AHORA_016,
  autorizarClaseApi,
  claseDe,
  codigoDe,
  detallesDe,
  type Escenario016,
  FECHA_CLASE,
  fijarEstadoDeUsuario,
  instantaneaCompleta,
  leerClasePorId,
  prepararEscenarioDe016,
  sembrarClase,
} from '../../utilidades/escenario-clases-particulares';

// Criterio 12 (crítico, HU-23, RN-13): `POST /api/clases-particulares/{id}/autorizacion` con `{}` pasa una `CREADA` a `AUTORIZADA`, con `autorizada_por` el actor y `autorizada_en` «ahora», y responde 200 con `{ claseParticular }`. Una `AUTORIZADA`, `PAGADA` o `REALIZADA` responde 200 sin escribir ni auditar; una `CANCELADA`,
// 409 `CLASE_PARTICULAR_NO_AUTORIZABLE` con `detalles.estado`. Antes de escribir vuelve a comprobar, con el entrenador bloqueado, que el entrenador sigue activo (`ENTRENADOR_NO_VALIDO`), el horario (`HORARIO_NO_PERMITIDO`) y el choque (`ENTRENADOR_OCUPADO`). Desde ese momento el precio y la persona ya no cambian (criterio 2).
// Lecturas estrictas elegidas: (1) un 200 sin cambios devuelve la clase como está y no toca `actualizado_en`; (2) una clase `CREADA` se cruza con otra `CREADA` del mismo entrenador (el choque cuenta toda clase no `CANCELADA`), así que autorizar una de dos clases `CREADA` que se cruzan responde `ENTRENADOR_OCUPADO`; (3) las comprobaciones de
// entrenador, horario y choque no corren para el 200 sin cambios ni para el 409 por estado (el estado decide antes).

describe('autorizar una clase particular (criterio 12)', () => {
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

  it('una CREADA pasa a AUTORIZADA: 200 con { claseParticular }, autorizada_por el actor y autorizada_en «ahora»', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA' });

    const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin2, clase.id);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(Object.keys(respuesta.body ?? {})).toEqual(['claseParticular']);
    expect(claseDe(respuesta)).toMatchObject({
      id: clase.id,
      estado: 'AUTORIZADA',
      autorizadaEn: AHORA_016.toISOString(),
      precio: '50.00',
      cancelacion: null,
    });
    const fila = await leerClasePorId(A(), clase.id);
    expect(fila).toMatchObject({ estado: 'AUTORIZADA', autorizada_por: esc.e.adminA2.id, cancelada_por: null });
    expect(fila.autorizada_en?.getTime()).toBe(AHORA_016.getTime());
    expect(fila.actualizado_en.getTime()).toBe(AHORA_016.getTime());
    expect(fila).toMatchObject({
      alumno_id: clase.alumnoId,
      precio: '50.00',
      fecha: clase.fecha,
      hora_inicio: clase.horaInicio,
    });
  });

  it('audita CLASE_PARTICULAR_AUTORIZADA una vez, con el actor', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA' });

    await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

    const filas = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      entidad: 'clase_particular',
      entidad_id: clase.id,
      actor_tipo: 'USUARIO',
      actor_id: esc.e.adminA.id,
    });
  });

  describe.each(['AUTORIZADA', 'PAGADA', 'REALIZADA'] as const)('una clase %s', (estado) => {
    it('responde 200 con la clase como está, sin escribir ni auditar', async () => {
      const clase = await sembrarClase(esc, { estado });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(claseDe(respuesta)).toMatchObject({ id: clase.id, estado });
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA)).toEqual([]);
    });

    it('responde 200 aunque el entrenador ya no esté activo (no se vuelve a comprobar)', async () => {
      const clase = await sembrarClase(esc, { estado });
      await fijarEstadoDeUsuario(A(), clase.entrenadorId, 'INACTIVO');

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  it('una clase CANCELADA responde 409 CLASE_PARTICULAR_NO_AUTORIZABLE con detalles.estado y no cambia', async () => {
    const clase = await sembrarClase(esc, { estado: 'CANCELADA' });
    const antes = await instantaneaCompleta(ctx, esc);

    const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_PARTICULAR_NO_AUTORIZABLE']);
    expect(detallesDe(respuesta)['estado']).toBe('CANCELADA');
    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
  });

  it('autorizar dos veces seguidas deja una sola autorización y una sola auditoría; la segunda respuesta es 200 con la misma clase', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA' });

    const primera = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);
    const fila = await leerClasePorId(A(), clase.id);
    const segunda = await autorizarClaseApi(ctx, esc.cookies.admin2, clase.id);

    expect([primera.status, segunda.status]).toEqual([200, 200]);
    expect(claseDe(segunda)).toEqual(claseDe(primera));
    expect(await leerClasePorId(A(), clase.id)).toEqual(fila);
    expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA)).toHaveLength(1);
  });

  describe('antes de escribir vuelve a comprobar el entrenador, el horario y el choque', () => {
    it('si el entrenador se desactivó desde que se creó la clase: 409 ENTRENADOR_NO_VALIDO y la clase sigue CREADA', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', entrenadorId: esc.entrenadorA2.id });
      await fijarEstadoDeUsuario(A(), esc.entrenadorA2.id, 'INACTIVO');
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('si el inicio de la clase ya pasó: 409 HORARIO_NO_PERMITIDO (PASADO) y la clase sigue CREADA', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-11-11', horaInicio: '09:00' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe('PASADO');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('el inicio a la misma hora de «ahora» (10:00) también es PASADO; un cuarto de hora después (10:15) se autoriza', async () => {
      const ahora = await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-11-11', horaInicio: '10:00' });
      const despues = await sembrarClase(esc, {
        estado: 'CREADA',
        fecha: '2026-11-11',
        horaInicio: '10:15',
        entrenadorId: esc.entrenadorA2.id,
      });

      const rechazada = await autorizarClaseApi(ctx, esc.cookies.admin, ahora.id);
      const aceptada = await autorizarClaseApi(ctx, esc.cookies.admin, despues.id);

      expect([rechazada.status, codigoDe(rechazada)]).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(aceptada.status, aceptada.texto).toBe(200);
    });

    it('si hay un choque con otra clase del entrenador: 409 ENTRENADOR_OCUPADO con detalles.choque y la clase sigue CREADA', async () => {
      const otra = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:30' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuesta)['choque']).toEqual({
        tipo: 'CLASE_PARTICULAR',
        fecha: FECHA_CLASE,
        horaInicio: '10:00',
        horaFin: '11:00',
      });
      expect(otra.estado).toBe('AUTORIZADA');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('si hay un choque con una clase grupal activa del entrenador (el martes a las 18:00): 409 ENTRENADOR_OCUPADO con tipo CLASE', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '18:30' });

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuesta)['choque']).toMatchObject({ tipo: 'CLASE', horaInicio: '18:00', horaFin: '19:00' });
    });

    it('de dos clases CREADA que se cruzan, autorizar cualquiera de las dos responde 409 ENTRENADOR_OCUPADO y ambas siguen CREADA (una clase CREADA también cuenta)', async () => {
      const una = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      const otra = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:15' });
      const antes = await instantaneaCompleta(ctx, esc);

      const primera = await autorizarClaseApi(ctx, esc.cookies.admin, una.id);
      const segunda = await autorizarClaseApi(ctx, esc.cookies.admin, otra.id);

      expect([primera.status, codigoDe(primera)], primera.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect([segunda.status, codigoDe(segunda)], segunda.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect((await leerClasePorId(A(), una.id)).estado).toBe('CREADA');
      expect((await leerClasePorId(A(), otra.id)).estado).toBe('CREADA');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('la clase que se autoriza no choca consigo misma, y los horarios que se tocan sin cruzarse se autorizan', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '09:00' });
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('una clase CANCELADA del entrenador a la misma hora o una grupal inactiva no impiden autorizar', async () => {
      await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '10:00' });
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });
  });

  describe('el cuerpo y lo que cambia desde que se autoriza', () => {
    it('el cuerpo es estricto: un campo de más (el precio, la academia) responde 400 SOLICITUD_INVALIDA y no autoriza', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });

      for (const cuerpo of [{ precio: '10' }, { academiaId: esc.e.B.id }, { autorizadaPor: esc.e.adminA2.id }]) {
        const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CREADA');
    });

    it('autorizada la clase, la persona y el precio ya no cambian: editar responde 409 CLASE_PARTICULAR_NO_EDITABLE', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      const edicion = await ctx.http.enviar('PATCH', `/api/clases-particulares/${clase.id}`, {
        cookie: esc.cookies.admin,
        cuerpo: { precio: '1' },
      });

      expect([edicion.status, codigoDe(edicion)]).toEqual([409, 'CLASE_PARTICULAR_NO_EDITABLE']);
      expect((await leerClasePorId(A(), clase.id)).precio).toBe('50.00');
    });
  });
});
