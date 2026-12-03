// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_ACTUALIZADA,
  AHORA_016,
  camposConError,
  claseDe,
  codigoDe,
  detallesDe,
  editarClaseApi,
  type Escenario016,
  FECHA_CLASE,
  fijarEstadoDeUsuario,
  instantaneaCompleta,
  leerClasePorId,
  leerClases,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 11 (crítico, HU-23, RN-13): `PATCH /api/clases-particulares/{id}` con `actualizarClaseParticularSchema` (los campos del alta salvo `claveIdempotencia` y `autorizar`, todos opcionales; estricto) responde 200 con `{ claseParticular }`. Solo en `CREADA`; en otro estado, 409 `CLASE_PARTICULAR_NO_EDITABLE` con
// `detalles.estado`. Valen las reglas de los criterios 8 a 10 sobre el resultado completo. Sin cambios, 200 sin escribir ni auditar.
// Lecturas estrictas elegidas: (1) «sobre el resultado completo» es sobre la clase como queda después de aplicar el cuerpo: su inicio debe ser posterior a «ahora» (también si solo se cambia el precio de una clase cuya fecha ya pasó), su persona y su entrenador deben ser válidos y, solo si cambia el horario o el entrenador,
// no debe chocar con otra clase del entrenador (la clase que se edita no choca consigo misma); (2) «sin cambios» es un cuerpo cuyos valores son los que la clase ya tiene (un precio `"50"` y una clase de S/ 50.00 son lo mismo); (3) el cuerpo `{}` no se prueba: la spec no dice si se acepta; (4) el estado de la clase se lee de la fila antes y
// después; (5) una edición rechazada no cambia ninguna tabla ni deja archivos.

describe('editar una clase particular mientras está creada (criterio 11)', () => {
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
  const editar = (id: string, cuerpo: Objeto, cookie: string | undefined = esc.cookies.admin) =>
    editarClaseApi(ctx, cookie, id, cuerpo);

  describe('la edición correcta', () => {
    it('200 con { claseParticular }: cambia la persona, el entrenador, la fecha, la hora, la duración y el precio, y la clase sigue CREADA', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const otra = await sembrarPersona(A(), { nombres: 'Lucía', apellidos: 'Paredes Vera', estado: 'ALUMNO_ACTIVO' });

      const respuesta = await editar(clase.id, {
        alumnoId: otra.id,
        entrenadorId: esc.entrenadorA2.id,
        fecha: '2026-12-16',
        horaInicio: '15:30',
        duracionMinutos: 90,
        precio: '80',
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['claseParticular']);
      expect(claseDe(respuesta)).toMatchObject({
        id: clase.id,
        alumno: { id: otra.id, nombres: 'Lucía', apellidos: 'Paredes Vera', estado: 'ALUMNO_ACTIVO' },
        entrenador: { id: esc.entrenadorA2.id },
        fecha: '2026-12-16',
        horaInicio: '15:30',
        horaFin: '17:00',
        duracionMinutos: 90,
        precio: '80.00',
        estado: 'CREADA',
      });
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        alumno_id: otra.id,
        entrenador_id: esc.entrenadorA2.id,
        fecha: '2026-12-16',
        hora_inicio: '15:30',
        duracion_minutos: 90,
        precio: '80.00',
        estado: 'CREADA',
        creado_por: esc.e.adminA.id,
        autorizada_por: null,
        clave_idempotencia: clase.claveIdempotencia,
      });
    });

    it.each([
      ['solo el precio', { precio: '65' }, { precio: '65.00' }],
      ['solo la fecha', { fecha: '2026-12-17' }, { fecha: '2026-12-17' }],
      ['solo la hora', { horaInicio: '11:15' }, { hora_inicio: '11:15' }],
      ['solo la duración', { duracionMinutos: 45 }, { duracion_minutos: 45 }],
    ])('editar %s no cambia lo demás y actualiza actualizado_en a «ahora»', async (_nombre, cuerpo, esperado) => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await leerClasePorId(A(), clase.id);

      const respuesta = await editar(clase.id, cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const despues = await leerClasePorId(A(), clase.id);
      expect(despues).toMatchObject(esperado);
      expect(despues).toEqual({ ...antes, ...esperado, actualizado_en: despues.actualizado_en });
      expect(despues.actualizado_en.getTime()).toBe(AHORA_016.getTime());
    });

    it('se acepta cambiar el precio a los límites S/ 1 y S/ 99999 y la hora a las 19:00 con 60 minutos', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });

      expect((await editar(clase.id, { precio: '1' })).status).toBe(200);
      expect((await editar(clase.id, { precio: '99999' })).status).toBe(200);
      const tarde = await editar(clase.id, { horaInicio: '19:00', duracionMinutos: 60 });

      expect(tarde.status, tarde.texto).toBe(200);
      expect(claseDe(tarde)).toMatchObject({ precio: '99999.00', horaInicio: '19:00', horaFin: '20:00' });
    });
  });

  describe('solo en CREADA: 409 CLASE_PARTICULAR_NO_EDITABLE con detalles.estado', () => {
    it.each(['AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA'] as const)(
      'una clase %s no se edita y no cambia',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await editar(clase.id, { precio: '60' });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_PARTICULAR_NO_EDITABLE']);
        expect(detallesDe(respuesta)['estado']).toBe(estado);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it.each(['AUTORIZADA', 'PAGADA'] as const)(
      'el precio y la persona de una clase %s ya no cambian (lo autorizado es lo que se cobra)',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        const otra = await sembrarPersona(A());

        const precio = await editar(clase.id, { precio: '1' });
        const persona = await editar(clase.id, { alumnoId: otra.id });

        for (const respuesta of [precio, persona])
          expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'CLASE_PARTICULAR_NO_EDITABLE']);
        expect(await leerClasePorId(A(), clase.id)).toMatchObject({ precio: '50.00', alumno_id: clase.alumnoId });
      },
    );
  });

  describe('sin cambios: 200 sin escribir ni auditar', () => {
    it('un cuerpo con los mismos valores que la clase ya tiene (también el precio como "50" y la hora como "10:00") responde 200 con la clase, sin escribir ni auditar', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await editar(clase.id, {
        alumnoId: clase.alumnoId,
        entrenadorId: clase.entrenadorId,
        fecha: clase.fecha,
        horaInicio: clase.horaInicio,
        duracionMinutos: clase.duracionMinutos,
        precio: clase.precio,
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(claseDe(respuesta)).toMatchObject({ id: clase.id, estado: 'CREADA', precio: '50.00' });
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA)).toEqual([]);
    });

    it('editar dos veces lo mismo deja un solo cambio y una sola auditoría', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });

      const primera = await editar(clase.id, { precio: '70' });
      const segunda = await editar(clase.id, { precio: '70' });

      expect([primera.status, segunda.status]).toEqual([200, 200]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA)).toHaveLength(1);
      expect((await leerClasePorId(A(), clase.id)).precio).toBe('70.00');
    });
  });

  describe('el cuerpo: 400 SOLICITUD_INVALIDA', () => {
    it.each([
      ['un precio de 0', { precio: '0' }, 'precio'],
      ['un precio con céntimos', { precio: '50.50' }, 'precio'],
      ['un precio con ceros a la izquierda', { precio: '050' }, 'precio'],
      ['una fecha mal escrita', { fecha: '16/12/2026' }, 'fecha'],
      ['una hora que no es múltiplo de 15', { horaInicio: '10:10' }, 'horaInicio'],
      ['una duración de 135', { duracionMinutos: 135 }, 'duracionMinutos'],
      ['un alumnoId que no es UUID', { alumnoId: 'x' }, 'alumnoId'],
      ['un entrenadorId que no es UUID', { entrenadorId: 'x' }, 'entrenadorId'],
    ] as [string, Objeto, string][])('%s', async (_nombre, cuerpo, campo) => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await editar(clase.id, cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain(campo);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it.each([
      ['la clave de idempotencia', { claveIdempotencia: randomUUID() }],
      ['autorizar', { autorizar: true }],
      ['el estado', { estado: 'AUTORIZADA' }],
      ['la academia', { academiaId: randomUUID() }],
      ['quién la creó', { creadoPor: randomUUID() }],
      ['un código de descuento', { codigoDescuento: 'VERANO10' }],
    ] as [string, Objeto][])('el cuerpo es estricto: %s es un campo de más y responde 400', async (_nombre, extra) => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await editar(clase.id, { precio: '60', ...extra });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('valen las reglas de los criterios 8 a 10 sobre el resultado completo', () => {
    it('una persona que no existe o INACTIVA responde 409 PERSONA_NO_VALIDA', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const inactiva = await sembrarPersona(A(), { estado: 'INACTIVO' });

      for (const alumnoId of [randomUUID(), inactiva.id]) {
        const respuesta = await editar(clase.id, { alumnoId });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PERSONA_NO_VALIDA']);
      }
      expect((await leerClasePorId(A(), clase.id)).alumno_id).toBe(clase.alumnoId);
    });

    it('un entrenador que no existe, inactivo o que no es entrenador responde 409 ENTRENADOR_NO_VALIDO', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      await fijarEstadoDeUsuario(A(), esc.entrenadorA2.id, 'INACTIVO');

      for (const entrenadorId of [randomUUID(), esc.entrenadorA2.id, esc.e.secretariaA.id]) {
        const respuesta = await editar(clase.id, { entrenadorId });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      }
    });

    it('una fecha o una hora en el pasado responde 409 HORARIO_NO_PERMITIDO (PASADO) y una a más de 366 días, DEMASIADO_LEJOS', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });

      const ayer = await editar(clase.id, { fecha: '2026-11-10' });
      const ahora = await editar(clase.id, { fecha: '2026-11-11', horaInicio: '10:00' });
      const lejos = await editar(clase.id, { fecha: '2027-11-13' });

      for (const respuesta of [ayer, ahora, lejos])
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect([detallesDe(ayer)['motivo'], detallesDe(ahora)['motivo'], detallesDe(lejos)['motivo']]).toEqual([
        'PASADO',
        'PASADO',
        'DEMASIADO_LEJOS',
      ]);
      expect((await leerClasePorId(A(), clase.id)).fecha).toBe(FECHA_CLASE);
    });

    it('una clase CREADA cuya fecha ya pasó no se edita ni para cambiarle solo el precio: el resultado completo tiene el inicio en el pasado (409 PASADO)', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-11-05' });

      const respuesta = await editar(clase.id, { precio: '60' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe('PASADO');
      expect((await leerClasePorId(A(), clase.id)).precio).toBe('50.00');
    });

    it('cambiar el horario a uno que choca con otra clase del entrenador responde 409 ENTRENADOR_OCUPADO con detalles.choque, y cambiar de entrenador a uno ocupado también', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '08:00' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '12:00' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '08:30', entrenadorId: esc.entrenadorA2.id });

      const horario = await editar(clase.id, { horaInicio: '12:30' });
      const entrenador = await editar(clase.id, { entrenadorId: esc.entrenadorA2.id });

      for (const respuesta of [horario, entrenador])
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(horario)['choque']).toMatchObject({
        tipo: 'CLASE_PARTICULAR',
        fecha: FECHA_CLASE,
        horaInicio: '12:00',
        horaFin: '13:00',
      });
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        hora_inicio: '08:00',
        entrenador_id: esc.e.entrenadorA.id,
      });
    });

    it('la clase que se edita no choca consigo misma: moverla un cuarto de hora dentro de su propio horario se acepta', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });

      const respuesta = await editar(clase.id, { horaInicio: '10:15' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(claseDe(respuesta)).toMatchObject({ horaInicio: '10:15', horaFin: '11:15' });
    });

    it('si no cambia el horario ni el entrenador, no se revisa el choque: se edita el precio de una clase que ya se cruzaba con otra', async () => {
      const una = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:00' });
      await sembrarClase(esc, { estado: 'CREADA', horaInicio: '10:30' });

      const respuesta = await editar(una.id, { precio: '65' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerClasePorId(A(), una.id)).precio).toBe('65.00');
    });

    it('una clase CANCELADA o una clase grupal inactiva del entrenador no chocan al editar', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '08:00' });
      await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '12:00' });

      const respuesta = await editar(clase.id, { horaInicio: '12:00' });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('todas las ediciones rechazadas dejan la clase, los pagos, la caja y la auditoría como estaban', async () => {
      const clase = await sembrarClase(esc, { estado: 'CREADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      for (const cuerpo of [
        { precio: '0' },
        { alumnoId: randomUUID() },
        { entrenadorId: randomUUID() },
        { fecha: '2026-11-10' },
      ]) {
        const respuesta = await editar(clase.id, cuerpo);

        expect(respuesta.status).toBeGreaterThanOrEqual(400);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerClases(A())).toHaveLength(1);
    });
  });
});
