// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): no hay recuperaciones ni particulares en domingo: las del domingo 13/12 pasan al sábado 19/12. No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreComoDueno,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_CREADA,
  autorizarClaseApi,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoReprogramacion,
  detallesDe,
  editarClaseApi,
  instantaneaCompleta,
  leerClasePorId,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import {
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 27 (crítico, DR-9, DR-5 de 016), la parte de la 016: el choque del entrenador es también «otra recuperación vigente de una de sus clases a esa fecha y hora». En la 016, crear, editar, autorizar o reprogramar una particular que se cruza con una recuperación vigente del mismo entrenador responde 409 `ENTRENADOR_OCUPADO` con `detalles.choque` de `tipo: 'RECUPERACION'`, sin escribir ni auditar. (La parte de la asignación contra las clases grupales
// y las particulares está en `asignar.test.ts`; la carrera entre la asignación y el alta, en `concurrencia.test.ts`.)
// Lecturas estrictas elegidas: (1) la recuperación es la de la clase del lunes de las 19:00 del entrenador de A, el sábado 12/12/2026 de 19:00 a 20:00 (cierre del lunes 7/12); (2) `detalles.choque` trae `{ tipo, fecha, horaInicio, horaFin }` como en la 016, con la fecha y la hora de la recuperación; (3) dos horas que solo se tocan (una particular de 18:00 a 19:00) no chocan; (4) otro entrenador de A y una recuperación de un cierre anulado no chocan (la de otra academia está en `asignar.test.ts`); (5) el orden de la 016 se mantiene: `HORARIO_CERRADO` va antes que `ENTRENADOR_OCUPADO`.

describe('las clases particulares y las recuperaciones del entrenador (criterio 27)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let cierreId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    cierreId = (
      await sembrarCierreConRecuperacion(esc, { cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' } })
    ).cierre.id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const entrenador = () => esc.e.entrenadorA.id;
  const alta = async (sobre: Objeto = {}, entrenadorId = entrenador(), personaId?: string) => {
    const persona = personaId === undefined ? await sembrarPersona(A()) : { id: personaId };
    return crearClaseApi(
      ctx,
      esc.cookies.admin,
      cuerpoAlta(persona.id, entrenadorId, { fecha: SABADO_12_DIC, ...sobre }),
    );
  };
  const comoDe = (respuesta: RespuestaApi) => [respuesta.status, codigoDe(respuesta)] as const;
  const ocupadoPorLaRecuperacion = (respuesta: RespuestaApi) => {
    expect(comoDe(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'ENTRENADOR_OCUPADO']);
    expect(detallesDe(respuesta)['choque']).toEqual({
      tipo: 'RECUPERACION',
      fecha: SABADO_12_DIC,
      horaInicio: '19:00',
      horaFin: '20:00',
    });
  };

  describe('crear', () => {
    it('una particular del mismo entrenador a la misma fecha y hora responde 409 ENTRENADOR_OCUPADO con tipo RECUPERACION, sin escribir ni auditar', async () => {
      const persona = await sembrarPersona(A());
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await alta({ horaInicio: '19:00' }, entrenador(), persona.id);

      ocupadoPorLaRecuperacion(respuesta);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA)).toEqual([]);
    });

    it.each([
      ['de 18:30 a 19:30 entra media hora en la recuperación', { horaInicio: '18:30' }, 409],
      ['de 19:30 a 20:00 empieza dentro de la recuperación', { horaInicio: '19:30', duracionMinutos: 30 }, 409],
      ['de 19:15 a 19:45 queda dentro', { horaInicio: '19:15', duracionMinutos: 30 }, 409],
      ['de 18:00 a 19:00 termina cuando empieza la recuperación', { horaInicio: '18:00' }, 201],
      ['de 18:30 a 19:00 termina justo cuando empieza', { horaInicio: '18:30', duracionMinutos: 30 }, 201],
    ])('la particular %s', async (_nombre, sobre, estado) => {
      const respuesta = await alta(sobre);

      if (estado === 201) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      else ocupadoPorLaRecuperacion(respuesta);
    });

    it('otro entrenador de A a la misma hora no choca', async () => {
      const respuesta = await alta({ horaInicio: '19:00' }, esc.entrenadorA2.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('otra fecha a la misma hora no choca: el sábado 19/12 a las 19:00', async () => {
      const respuesta = await alta({ fecha: '2026-12-19', horaInicio: '19:00' });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('la recuperación de un cierre anulado no choca', async () => {
      await anularCierreComoDueno(A(), cierreId);

      const respuesta = await alta({ horaInicio: '19:00' });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('una franja cerrada gana al choque: HORARIO_CERRADO va antes que ENTRENADOR_OCUPADO', async () => {
      await sembrarCierre(esc, { fecha: SABADO_12_DIC, horaInicio: '08:00', horaFin: '12:00' });

      const respuesta = await alta({ horaInicio: '10:00' });

      expect(comoDe(respuesta)).toEqual([409, 'HORARIO_CERRADO']);
    });
  });

  describe('editar, autorizar y reprogramar', () => {
    it('editar una particular creada para que se cruce con la recuperación responde 409 con tipo RECUPERACION y la deja como estaba', async () => {
      const clase = await sembrarClase(esc, {
        estado: 'CREADA',
        fecha: SABADO_12_DIC,
        horaInicio: '11:00',
        entrenadorId: entrenador(),
      });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '19:00' });

      ocupadoPorLaRecuperacion(respuesta);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('autorizar una particular creada que se cruza con la recuperación responde 409 con tipo RECUPERACION, sigue creada y no audita', async () => {
      const clase = await sembrarClase(esc, {
        estado: 'CREADA',
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
        entrenadorId: entrenador(),
      });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      ocupadoPorLaRecuperacion(respuesta);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('CREADA');
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA)).toEqual([]);
    });

    it('al anular el cierre, la misma particular se autoriza', async () => {
      const clase = await sembrarClase(esc, {
        estado: 'CREADA',
        fecha: SABADO_12_DIC,
        horaInicio: '19:00',
        entrenadorId: entrenador(),
      });
      await anularCierreComoDueno(A(), cierreId);

      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, clase.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });

    it('reprogramar una particular para que se cruce con la recuperación responde 409 con tipo RECUPERACION; reprogramarla con otro entrenador a esa hora, no', async () => {
      const clase = await sembrarClase(esc, {
        estado: 'AUTORIZADA',
        fecha: '2026-12-16',
        horaInicio: '11:00',
        entrenadorId: entrenador(),
      });
      const antes = await instantaneaCompleta(ctx, esc);

      const choca = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(entrenador(), { fecha: SABADO_12_DIC, horaInicio: '19:00' }),
      );
      const conOtro = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(esc.entrenadorA2.id, { fecha: SABADO_12_DIC, horaInicio: '19:00' }),
      );

      ocupadoPorLaRecuperacion(choca);
      expect(conOtro.status, conOtro.texto.slice(0, 300)).toBe(200);
      expect(antes).not.toBe(await instantaneaCompleta(ctx, esc));
    });
  });
});
