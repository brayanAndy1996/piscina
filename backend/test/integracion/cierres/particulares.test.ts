// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_ACTUALIZADA,
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_CREADA,
  ACCION_CLASE_REPROGRAMADA,
  autorizarClaseApi,
  claseDe,
  cobrarEnEfectivoApi,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  detallesDe,
  editarClaseApi,
  FECHA_CLASE,
  instantaneaCompleta,
  leerClasePorId,
  leerClases,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import {
  anularCierreComoDueno,
  type Escenario017,
  prepararEscenarioDe017,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { type Objeto } from '../../utilidades/inscripciones';

// Criterio 17 (crítico, DR-6): en la 016, crear, editar (si cambia el horario), autorizar y reprogramar una clase particular cuyo `[inicio, fin)` se cruza con un cierre vigente responde 409 `HORARIO_CERRADO` con `detalles.cierre`, decidido después de `HORARIO_NO_PERMITIDO` y antes de `ENTRENADOR_OCUPADO`, sin escribir. Una particular ya creada en esa franja no cambia sola: aparece en el detalle (criterio 12) para que
// el administrador la reprograme (DR-7 de 016); su cobro y el registro de su asistencia no cambian (DR-6). Sin cierres, las respuestas de la 016 son las de hoy.
// Lecturas estrictas elegidas: (1) `[inicio, fin)` de la clase y del cierre se cruzan cuando cada uno empieza antes de que termine el otro: una clase de 09:00 a 10:00 o de 11:00 a 12:00 no se cruza con un cierre de 10:00 a 11:00, y una de 09:15 a 10:15 o de 10:45 a 11:15 sí; (2) `detalles.cierre` se comprueba por su `id` y su `fecha` (la forma `{ id, fecha, todoElDia, horaInicio, horaFin }` es la de `CIERRE_SUPERPUESTO`);
// (3) editar solo mira los cierres si el horario cambia: un `PATCH` de otro campo sobre una clase que ya está en una franja cerrada responde 200; (4) autorizar una clase ya `AUTORIZADA` o `PAGADA` responde 200 sin comprobar nada (criterio 12 de la 016); (5) reprogramar una clase que está en una franja cerrada hacia fuera de ella es lo que la 016 y la 017 piden al administrador (200); (6) el cobro en efectivo se prueba con la clase `AUTORIZADA` dentro del cierre.

const CUALQUIER_ENTRENADOR = (esc: Escenario017) => esc.e.entrenadorA.id;

describe('las clases particulares y los cierres (criterio 17)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const entrenador = () => CUALQUIER_ENTRENADOR(esc);
  const cerrar = (sobre: Parameters<typeof sembrarCierre>[1] = {}) =>
    sembrarCierre(esc, { fecha: FECHA_CLASE, horaInicio: '10:00', horaFin: '11:00', ...sobre });
  const alta = async (sobre: Objeto = {}) => {
    const persona = await sembrarPersona(A());
    return crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, entrenador(), sobre));
  };
  const comoDe = (respuesta: { status: number; body: Objeto | null; texto: string }) =>
    [respuesta.status, codigoDe(respuesta)] as const;
  const cerradaPor = (respuesta: { status: number; body: Objeto | null; texto: string }, cierreId: string) => {
    expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
    expect(detallesDe(respuesta)['cierre']).toMatchObject({ id: cierreId, fecha: FECHA_CLASE });
  };

  describe('crear', () => {
    it('una clase dentro de una franja cerrada responde 409 HORARIO_CERRADO con el cierre, sin escribir ni auditar', async () => {
      const cierre = await cerrar();
      const persona = await sembrarPersona(A());
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(persona.id, entrenador(), { horaInicio: '10:00' }),
      );

      cerradaPor(respuesta, cierre.id);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA)).toEqual([]);
    });

    it.each([
      ['de 09:00 a 10:00 termina cuando empieza el cierre', { horaInicio: '09:00' }, 201],
      ['de 11:00 a 12:00 empieza cuando termina el cierre', { horaInicio: '11:00' }, 201],
      ['de 09:30 a 10:00 termina justo cuando empieza el cierre', { horaInicio: '09:30', duracionMinutos: 30 }, 201],
      ['de 09:15 a 10:15 entra un cuarto de hora en el cierre', { horaInicio: '09:15' }, 409],
      ['de 10:45 a 11:15 empieza dentro del cierre', { horaInicio: '10:45', duracionMinutos: 30 }, 409],
      ['de 10:15 a 10:45 queda dentro del cierre', { horaInicio: '10:15', duracionMinutos: 30 }, 409],
      ['de 09:00 a 12:00 cubre el cierre', { horaInicio: '09:00', duracionMinutos: 120 }, 409],
    ])('la clase %s', async (_nombre, sobre, estado) => {
      const cierre = await cerrar();

      const respuesta = await alta(sobre);

      if (estado === 201) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      else cerradaPor(respuesta, cierre.id);
    });

    it('un cierre de todo el día cierra cualquier hora de ese día y no los demás días', async () => {
      const cierre = await cerrar({ todoElDia: true });

      const temprano = await alta({ horaInicio: '08:00' });
      const tarde = await alta({ horaInicio: '19:00', duracionMinutos: 30 });
      const otroDia = await alta({ fecha: '2026-12-16' });
      const anterior = await alta({ fecha: '2026-12-14' });

      cerradaPor(temprano, cierre.id);
      cerradaPor(tarde, cierre.id);
      expect(otroDia.status, otroDia.texto.slice(0, 300)).toBe(201);
      expect(anterior.status, anterior.texto.slice(0, 300)).toBe(201);
    });

    it('un cierre anulado o de otra academia no cierra la franja', async () => {
      await cerrar({ estado: 'ANULADO' });
      await cerrar({ academia: 'B' });

      const respuesta = await alta({ horaInicio: '10:00' });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('con autorizar: true también responde 409 HORARIO_CERRADO y no nace nada', async () => {
      const cierre = await cerrar();

      const respuesta = await alta({ autorizar: true });

      cerradaPor(respuesta, cierre.id);
      expect(await leerClases(A())).toEqual([]);
    });

    it('se decide después de HORARIO_NO_PERMITIDO: un horario pasado o demasiado lejano responde ese código aunque haya un cierre', async () => {
      await cerrar({ fecha: '2026-11-10', todoElDia: true });
      await cerrar({ fecha: '2027-12-15', todoElDia: true });

      const pasado = await alta({ fecha: '2026-11-10', horaInicio: '10:00' });
      const lejano = await alta({ fecha: '2027-12-15', horaInicio: '10:00' });

      expect(comoDe(pasado), pasado.texto.slice(0, 300)).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(pasado)['motivo']).toBe('PASADO');
      expect(comoDe(lejano), lejano.texto.slice(0, 300)).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(lejano)['motivo']).toBe('DEMASIADO_LEJOS');
    });

    it('se decide antes de ENTRENADOR_OCUPADO: una clase que choca con la grupal de las 18:00 y cae en un cierre responde HORARIO_CERRADO', async () => {
      const cierre = await cerrar({ horaInicio: '17:00', horaFin: '19:00' });

      const respuesta = await alta({ horaInicio: '17:30' });

      cerradaPor(respuesta, cierre.id);
    });

    it('se decide antes de ENTRENADOR_OCUPADO también con otra particular del mismo entrenador', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const cierre = await cerrar();

      const respuesta = await alta({ horaInicio: '10:00' });

      cerradaPor(respuesta, cierre.id);
    });

    it('la clave de un intento rechazado no queda guardada: al anular el cierre, el mismo pedido se acepta', async () => {
      const cierre = await cerrar();
      const persona = await sembrarPersona(A());
      const cuerpo = cuerpoAlta(persona.id, entrenador(), { horaInicio: '10:00' });

      const rechazada = await crearClaseApi(ctx, esc.cookies.admin, cuerpo);
      await anularCierreComoDueno(A(), cierre.id);
      const aceptada = await crearClaseApi(ctx, esc.cookies.admin, { ...cuerpo });

      cerradaPor(rechazada, cierre.id);
      expect(aceptada.status, aceptada.texto.slice(0, 300)).toBe(201);
    });
  });

  describe('editar', () => {
    it('mover una clase creada hacia una franja cerrada responde 409 HORARIO_CERRADO, sin escribir ni auditar', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '14:00' });
      const cierre = await cerrar();
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '10:00' });

      cerradaPor(respuesta, cierre.id);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA)).toEqual([]);
    });

    it('alargar una clase hasta cruzar el cierre también cuenta como cambio de horario', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '09:00', duracionMinutos: 60 });
      const cierre = await cerrar();

      const respuesta = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { duracionMinutos: 90 });

      cerradaPor(respuesta, cierre.id);
    });

    it('sin cambiar el horario, un PATCH sobre una clase que ya está en la franja cerrada se acepta (el cierre no la cambia sola)', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      await cerrar();

      const precio = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { precio: '60' });
      const mismoHorario = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '10:00' });

      expect(precio.status, precio.texto.slice(0, 300)).toBe(200);
      expect((await leerClasePorId(A(), clase.id)).precio).toMatch(/^60/);
      expect(mismoHorario.status, mismoHorario.texto.slice(0, 300)).toBe(200);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CREADA');
    });

    it('mover una clase de la franja cerrada hacia fuera se acepta, y moverla dentro de la franja cerrada, no', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      const cierre = await cerrar();

      const dentro = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '10:15' });
      const fuera = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '12:00' });

      cerradaPor(dentro, cierre.id);
      expect(claseDe(fuera).horaInicio).toMatch(/^12:00/);
    });

    it('un cierre anulado o de otra academia no impide editar', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '14:00' });
      await cerrar({ estado: 'ANULADO' });
      await cerrar({ academia: 'B' });

      const respuesta = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '10:00' });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });
  });

  describe('autorizar', () => {
    it('una clase creada que cae en un cierre responde 409 HORARIO_CERRADO, sigue creada y no audita', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      const cierre = await cerrar();
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      cerradaPor(respuesta, cierre.id);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CREADA');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA)).toEqual([]);
    });

    it('al anular el cierre, la misma clase se autoriza; una fuera de la franja se autoriza con el cierre vigente', async () => {
      const dentro = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      const fuera = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '14:00' });
      const cierre = await cerrar();

      const rechazada = await autorizarClaseApi(ctx, esc.cookies.admin, dentro.id);
      const delOtroHorario = await autorizarClaseApi(ctx, esc.cookies.admin, fuera.id);
      await anularCierreComoDueno(A(), cierre.id);
      const aceptada = await autorizarClaseApi(ctx, esc.cookies.admin, dentro.id);

      cerradaPor(rechazada, cierre.id);
      expect(claseDe(delOtroHorario).estado).toBe('AUTORIZADA');
      expect(claseDe(aceptada).estado).toBe('AUTORIZADA');
    });

    it('una clase que ya estaba AUTORIZADA o PAGADA en la franja cerrada responde 200 sin cambios', async () => {
      const autorizada = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const pagada = await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '11:00' });
      await cerrar({ horaInicio: '10:00', horaFin: '12:00' });
      const antes = await instantaneaCompleta(ctx, esc);

      const a = await autorizarClaseApi(ctx, esc.cookies.admin, autorizada.id);
      const b = await autorizarClaseApi(ctx, esc.cookies.admin, pagada.id);

      expect([a.status, b.status], `${a.texto.slice(0, 200)} | ${b.texto.slice(0, 200)}`).toEqual([200, 200]);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('reprogramar', () => {
    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'mover una clase %s hacia una franja cerrada responde 409 HORARIO_CERRADO, sin escribir ni auditar',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado, horaInicio: '14:00' });
        const cierre = await cerrar();
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await reprogramarClaseApi(
          ctx,
          esc.cookies.admin,
          clase.id,
          cuerpoReprogramacion(entrenador(), { horaInicio: '10:30' }),
        );

        cerradaPor(respuesta, cierre.id);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_REPROGRAMADA)).toEqual([]);
      },
    );

    it('los bordes del cierre se aceptan: terminar a las 10:00 y empezar a las 11:00', async () => {
      const antes = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '14:00' });
      const despues = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '15:00' });
      await cerrar();

      const a = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        antes.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '09:00' }),
      );
      const b = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        despues.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '11:00' }),
      );

      expect([a.status, b.status], `${a.texto.slice(0, 200)} | ${b.texto.slice(0, 200)}`).toEqual([200, 200]);
    });

    it('una clase que ya estaba en la franja cerrada se reprograma hacia fuera (así la corrige el administrador), y a otra franja cerrada, no', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const cierre = await cerrar();

      const aOtraHoraCerrada = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '10:30' }),
      );
      const afuera = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '12:00' }),
      );

      cerradaPor(aOtraHoraCerrada, cierre.id);
      expect(claseDe(afuera).horaInicio).toMatch(/^12:00/);
    });

    it('cambiar de día a uno cerrado de todo el día responde 409 HORARIO_CERRADO', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const cierre = await cerrar({ fecha: '2026-12-22', todoElDia: true });

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(entrenador(), { fecha: '2026-12-22', horaInicio: '10:00' }),
      );

      expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(respuesta)['cierre']).toMatchObject({ id: cierre.id, fecha: '2026-12-22' });
    });

    it('se decide antes de ENTRENADOR_OCUPADO', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const otra = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '14:00' });
      const cierre = await cerrar();

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        otra.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '10:00' }),
      );

      cerradaPor(respuesta, cierre.id);
    });

    it('un cierre anulado o de otra academia no impide reprogramar', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '14:00' });
      await cerrar({ estado: 'ANULADO' });
      await cerrar({ academia: 'B' });

      const respuesta = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(entrenador(), { horaInicio: '10:00' }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });
  });

  describe('lo que no cambia con un cierre (DR-6)', () => {
    it('una clase ya creada en la franja cerrada sigue como estaba: el cierre no la toca ni la cancela', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const antes = await leerClasePorId(A(), clase.id);

      await cerrar();

      expect(await leerClasePorId(A(), clase.id)).toEqual(antes);
    });

    it('el cobro en efectivo de una clase AUTORIZADA dentro de la franja cerrada se acepta y la deja PAGADA', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      await cerrar();

      const respuesta = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpoCobroDeClase('50'));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });
  });
});
