import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  autorizarClaseApi,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoReprogramacion,
  detallesDe,
  editarClaseApi,
  type Escenario016,
  leerClasePorId,
  type PersonaSembrada,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';

// Spec 016, criterio 9 (prueba obligatoria, no protegida; RNF-12, DR-4): al crear, editar, autorizar o reprogramar, el inicio debe ser posterior a «ahora» y la fecha, como mucho 366 días después de hoy en Lima. Con `RELOJ` fijo
// y el proceso en `TZ=Asia/Tokyo` (y en UTC), la clase del 1/12/2026 a las 09:00 se acepta a `2026-12-01T13:59:59.999Z` y responde `PASADO` a `2026-12-01T14:00:00.000Z`; la de las 19:00 de ese día se acepta a
// `2026-12-01T23:59:59.999Z` y responde `PASADO` a `2026-12-02T00:00:00.000Z` (ya 2/12 en UTC y en Tokyo, 19:00 en Lima). El tope de 366 días cambia de día a la medianoche de Lima (`2026-12-02T05:00:00.000Z`), no a la del proceso.

const ZONA_ORIGINAL = process.env['TZ'];

const INSTANTES = [
  {
    nombre: 'la clase de las 09:00 del 1/12/2026',
    horaInicio: '09:00',
    antes: '2026-12-01T13:59:59.999Z',
    enElInicio: '2026-12-01T14:00:00.000Z',
  },
  {
    nombre: 'la clase de las 19:00 del 1/12/2026 (ya es el 2/12 en UTC)',
    horaInicio: '19:00',
    antes: '2026-12-01T23:59:59.999Z',
    enElInicio: '2026-12-02T00:00:00.000Z',
  },
] as const;

describe.each(['UTC', 'Asia/Tokyo'])(
  'el horario de las clases particulares con el proceso en TZ=%s (criterio 9)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario016;
    let persona: PersonaSembrada;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe016(ctx);
      persona = await sembrarPersona(esc.e.A.id);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const cuando = (instante: string) => sesionesEn(ctx, esc, new Date(instante)).admin;
    const motivoDe = (respuesta: Parameters<typeof detallesDe>[0]) => detallesDe(respuesta)['motivo'];
    const rechazoPorPasado = (respuesta: Parameters<typeof codigoDe>[0] & { status: number; texto: string }) => {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(motivoDe(respuesta)).toBe('PASADO');
    };

    it('el proceso corre en la zona de la prueba, y en Tokyo el 2/12 ya empezó cuando en Lima todavía es 1/12', () => {
      const instante = new Date('2026-12-01T23:59:59.999Z');

      expect(process.env['TZ']).toBe(zona);
      expect(instante.getDate()).toBe(zona === 'UTC' ? 1 : 2);
    });

    describe.each(INSTANTES)('$nombre', ({ horaInicio, antes, enElInicio }) => {
      const horario = { fecha: '2026-12-01', horaInicio, duracionMinutos: 60 };

      it('crear: se acepta un milisegundo antes de su inicio en Lima y responde PASADO a la hora exacta', async () => {
        const aceptada = await crearClaseApi(ctx, cuando(antes), cuerpoAlta(persona.id, esc.e.entrenadorA.id, horario));
        const rechazada = await crearClaseApi(
          ctx,
          cuando(enElInicio),
          cuerpoAlta(persona.id, esc.entrenadorA2.id, horario),
        );

        expect(aceptada.status, aceptada.texto).toBe(201);
        rechazoPorPasado(rechazada);
      });

      it('editar (una clase CREADA): se acepta antes y responde PASADO a la hora exacta, y la clase rechazada no cambia', async () => {
        const paraAceptar = await sembrarClase(esc, { estado: 'CREADA', alumnoId: persona.id });
        const paraRechazar = await sembrarClase(esc, {
          estado: 'CREADA',
          alumnoId: persona.id,
          entrenadorId: esc.entrenadorA2.id,
        });

        const aceptada = await editarClaseApi(ctx, cuando(antes), paraAceptar.id, {
          fecha: horario.fecha,
          horaInicio,
        });
        const rechazada = await editarClaseApi(ctx, cuando(enElInicio), paraRechazar.id, {
          fecha: horario.fecha,
          horaInicio,
        });

        expect(aceptada.status, aceptada.texto).toBe(200);
        rechazoPorPasado(rechazada);
        expect((await leerClasePorId(esc.e.A.id, paraRechazar.id)).fecha).not.toBe('2026-12-01');
      });

      it('autorizar (una CREADA con ese horario): se autoriza antes y responde PASADO a la hora exacta, y sigue CREADA', async () => {
        const paraAceptar = await sembrarClase(esc, { estado: 'CREADA', alumnoId: persona.id, ...horario });
        const paraRechazar = await sembrarClase(esc, {
          estado: 'CREADA',
          alumnoId: persona.id,
          entrenadorId: esc.entrenadorA2.id,
          ...horario,
        });

        const aceptada = await autorizarClaseApi(ctx, cuando(antes), paraAceptar.id);
        const rechazada = await autorizarClaseApi(ctx, cuando(enElInicio), paraRechazar.id);

        expect(aceptada.status, aceptada.texto).toBe(200);
        rechazoPorPasado(rechazada);
        expect((await leerClasePorId(esc.e.A.id, paraRechazar.id)).estado).toBe('CREADA');
      });

      it('reprogramar (una AUTORIZADA): se acepta antes y responde PASADO a la hora exacta, y la clase rechazada conserva su horario', async () => {
        const paraAceptar = await sembrarClase(esc, { estado: 'AUTORIZADA', alumnoId: persona.id });
        const paraRechazar = await sembrarClase(esc, {
          estado: 'AUTORIZADA',
          alumnoId: persona.id,
          entrenadorId: esc.entrenadorA2.id,
        });

        const aceptada = await reprogramarClaseApi(
          ctx,
          cuando(antes),
          paraAceptar.id,
          cuerpoReprogramacion(esc.e.entrenadorA.id, horario),
        );
        const rechazada = await reprogramarClaseApi(
          ctx,
          cuando(enElInicio),
          paraRechazar.id,
          cuerpoReprogramacion(esc.entrenadorA2.id, horario),
        );

        expect(aceptada.status, aceptada.texto).toBe(200);
        rechazoPorPasado(rechazada);
        expect((await leerClasePorId(esc.e.A.id, paraRechazar.id)).fecha).not.toBe('2026-12-01');
      });
    });

    describe('el tope de 366 días cambia de día a la medianoche de Lima', () => {
      const ultimoInstanteDelDia = '2026-12-02T04:59:59.999Z'; // 23:59:59.999 del 1/12 en Lima (ya 13:59 del 2/12 en Tokyo)
      const primerInstanteDelDia = '2026-12-02T05:00:00.000Z'; // 00:00:00.000 del 2/12 en Lima

      it('el 1/12 a las 23:59:59.999 de Lima la fecha más lejana es el 2/12/2027 y la del 3/12/2027 es DEMASIADO_LEJOS', async () => {
        const ultima = await crearClaseApi(
          ctx,
          cuando(ultimoInstanteDelDia),
          cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2027-12-02', horaInicio: '10:00' }),
        );
        const lejos = await crearClaseApi(
          ctx,
          cuando(ultimoInstanteDelDia),
          cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2027-12-03', horaInicio: '10:00' }),
        );

        expect(ultima.status, ultima.texto).toBe(201);
        expect([lejos.status, codigoDe(lejos)], lejos.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(motivoDe(lejos)).toBe('DEMASIADO_LEJOS');
      });

      it('el 2/12 a las 00:00:00.000 de Lima la fecha más lejana pasa a ser el 3/12/2027', async () => {
        const respuesta = await crearClaseApi(
          ctx,
          cuando(primerInstanteDelDia),
          cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2027-12-03', horaInicio: '10:00' }),
        );
        const siguiente = await crearClaseApi(
          ctx,
          cuando(primerInstanteDelDia),
          cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2027-12-04', horaInicio: '10:00' }),
        );

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect([siguiente.status, codigoDe(siguiente)], siguiente.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(motivoDe(siguiente)).toBe('DEMASIADO_LEJOS');
      });

      it.each([
        ['editar', '2027-12-03'],
        ['reprogramar', '2027-12-03'],
      ])(
        '%s a una fecha de más de 366 días a esa hora responde DEMASIADO_LEJOS y la clase no cambia',
        async (operacion, fecha) => {
          const clase = await sembrarClase(esc, {
            estado: operacion === 'editar' ? 'CREADA' : 'AUTORIZADA',
            alumnoId: persona.id,
          });

          const respuesta =
            operacion === 'editar'
              ? await editarClaseApi(ctx, cuando(ultimoInstanteDelDia), clase.id, { fecha })
              : await reprogramarClaseApi(
                  ctx,
                  cuando(ultimoInstanteDelDia),
                  clase.id,
                  cuerpoReprogramacion(esc.e.entrenadorA.id, { fecha, horaInicio: '10:00' }),
                );

          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
          expect(motivoDe(respuesta)).toBe('DEMASIADO_LEJOS');
          expect((await leerClasePorId(esc.e.A.id, clase.id)).fecha).not.toBe(fecha);
        },
      );
    });
  },
);
