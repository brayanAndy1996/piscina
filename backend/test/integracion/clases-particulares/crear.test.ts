// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las particulares van de 06:00 a 21:00 (antes de 08:00 a 20:00). No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_CREADA,
  AHORA_016,
  CLAVES_DE_LA_CLASE,
  camposConError,
  claseDe,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  detallesDe,
  type Escenario016,
  FECHA_CLASE,
  fijarEstadoDeUsuario,
  instantaneaCompleta,
  leerClases,
  leerPersona,
  type PersonaSembrada,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPersona,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import { desactivarClase } from '../../utilidades/escenario-asistencia';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 8 (crítico, HU-23, RN-13): `POST /api/clases-particulares` con `crearClaseParticularSchema` (estricto: `claveIdempotencia`, `alumnoId`, `entrenadorId`, `fecha`, `horaInicio` `HH:MM`, `duracionMinutos`, `precio` —texto de soles enteros, de `"1"` a `"99999"`, sin ceros a la izquierda—, `autorizar` booleano opcional,
// por omisión `false`) responde 201 con `{ claseParticular }`. Un campo fuera de su forma o del horario permitido, 400 `SOLICITUD_INVALIDA` con el campo. En una transacción: `bloquearActorVigente` con `objetivoId` el entrenador, la persona (`FOR SHARE`), «ahora» y las decisiones, en este orden: la clave (la misma clave con el mismo pedido responde 200
// con la misma clase, sin escribir; con otro pedido, 409 `CLAVE_YA_USADA`) → 409 `PERSONA_NO_VALIDA` (no existe, es de otra academia o está `INACTIVO`; mismo cuerpo) → 409 `ENTRENADOR_NO_VALIDO` → 409 `HORARIO_NO_PERMITIDO` (criterio 9) → 409 `ENTRENADOR_OCUPADO` (criterio 10). Nace `CREADA`; con `autorizar: true`, nace `AUTORIZADA` con `autorizada_por` y `autorizada_en` del actor y «ahora» (DR-6).
// Lecturas estrictas elegidas: (1) el horario permitido (DR-4: de 06:00 a 20:30 en pasos de 15 minutos, duración de 30 a 120 en pasos de 15, fin hasta las 21:00) lo comprueba el esquema: lo que lo viola responde 400 `SOLICITUD_INVALIDA`; el 409 `HORARIO_NO_PERMITIDO` es solo del pasado y de más de 366 días (`detalles.motivo` `PASADO` o `DEMASIADO_LEJOS`); (2) «el mismo pedido»
// son los mismos alumno, entrenador, fecha, hora, duración, precio y `autorizar`; (3) un choque se detalla en `detalles.choque` con `{ tipo: 'CLASE' | 'CLASE_PARTICULAR', fecha, horaInicio, horaFin }` (criterio 10); (4) el entrenador debe ser un `ENTRENADOR` activo de la academia (el de la 004), también cuando la persona tampoco es válida (gana la persona, que va antes);
// (5) la respuesta no lleva el DNI de la persona; (6) «hoy» es el 11/11/2026 y la clase se programa para el martes 15/12/2026 a las 10:00; (7) los bordes del «ahora» de Lima se prueban con `RELOJ` (el proceso corre en UTC).

describe('crear una clase particular (criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let persona: PersonaSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    persona = await sembrarPersona(esc.e.A.id, { nombres: 'Valeria', apellidos: 'Mendoza Salas' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const alta = (sobre: Objeto = {}, cookie: string | undefined = esc.cookies.admin) =>
    crearClaseApi(ctx, cookie, cuerpoAlta(persona.id, esc.e.entrenadorA.id, sobre));

  describe('el alta correcta', () => {
    it('201 con { claseParticular }: la clase CREADA con la persona, el entrenador, el horario, la duración y el precio como texto con dos decimales, sin pago ni cancelación', async () => {
      const respuesta = await alta();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['claseParticular']);
      const clase = claseDe(respuesta);
      expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE);
      expect(clase).toMatchObject({
        alumno: { id: persona.id, nombres: 'Valeria', apellidos: 'Mendoza Salas', estado: 'CLIENTE' },
        entrenador: {
          id: esc.e.entrenadorA.id,
          nombres: esc.e.entrenadorA.nombres,
          apellidos: esc.e.entrenadorA.apellidos,
        },
        fecha: FECHA_CLASE,
        horaInicio: '10:00',
        horaFin: '11:00',
        duracionMinutos: 60,
        precio: '50.00',
        estado: 'CREADA',
        ultimoPago: null,
        autorizadaEn: null,
        cancelacion: null,
        creadaEn: AHORA_016.toISOString(),
      });
      expect(Object.keys(clase.alumno).sort()).toEqual(['apellidos', 'estado', 'id', 'nombres']);
      expect(Object.keys(clase.entrenador).sort()).toEqual(['apellidos', 'id', 'nombres']);
      expect(respuesta.texto, 'sin el DNI de la persona').not.toContain(persona.dni);
    });

    it('la fila queda con la clave, el actor, «ahora» y el precio como Decimal con dos decimales; sin autorización ni cancelación', async () => {
      const clave = randomUUID();

      const respuesta = await alta({ claveIdempotencia: clave, precio: '75' }, esc.cookies.admin2);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const fila = (await leerClases(A())).find((c) => c.id === claseDe(respuesta).id);
      expect(fila).toMatchObject({
        alumno_id: persona.id,
        entrenador_id: esc.e.entrenadorA.id,
        fecha: FECHA_CLASE,
        hora_inicio: '10:00',
        duracion_minutos: 60,
        precio: '75.00',
        estado: 'CREADA',
        creado_por: esc.e.adminA2.id,
        clave_idempotencia: clave,
        autorizada_por: null,
        autorizada_en: null,
        cancelada_por: null,
        cancelada_en: null,
        motivo_cancelacion: null,
      });
      expect(fila?.creado_en.getTime()).toBe(AHORA_016.getTime());
      expect(fila?.actualizado_en.getTime()).toBe(AHORA_016.getTime());
    });

    it('con autorizar: true nace AUTORIZADA con autorizada_por el actor y autorizada_en «ahora»; con autorizar: false (explícito) nace CREADA', async () => {
      const autorizada = await alta({ autorizar: true });
      const creada = await alta({ autorizar: false, horaInicio: '13:00' });

      expect(autorizada.status, autorizada.texto).toBe(201);
      expect(creada.status, creada.texto).toBe(201);
      expect(claseDe(autorizada)).toMatchObject({ estado: 'AUTORIZADA', autorizadaEn: AHORA_016.toISOString() });
      expect(claseDe(creada).estado).toBe('CREADA');
      const fila = (await leerClases(A())).find((c) => c.id === claseDe(autorizada).id);
      expect(fila).toMatchObject({ estado: 'AUTORIZADA', autorizada_por: esc.e.adminA.id });
      expect(fila?.autorizada_en?.getTime()).toBe(AHORA_016.getTime());
    });

    it.each(['CLIENTE', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO'] as const)(
      'una persona %s se acepta (DR-1)',
      async (estado) => {
        const otra = await sembrarPersona(A(), { estado });

        const respuesta = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(otra.id, esc.e.entrenadorA.id));

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(claseDe(respuesta).alumno.estado).toBe(estado);
      },
    );

    it.each([
      ['el precio mínimo', { precio: '1' }, '1.00'],
      ['el precio máximo', { precio: '99999' }, '99999.00'],
      ['la duración mínima', { duracionMinutos: 30 }, '50.00'],
      ['la duración máxima', { duracionMinutos: 120 }, '50.00'],
      ['una hora de inicio en punto de las 08:00', { horaInicio: '08:00' }, '50.00'],
      ['un cuarto de hora (08:15)', { horaInicio: '08:15', duracionMinutos: 45 }, '50.00'],
      ['la última hora de inicio (19:30 con 30 minutos)', { horaInicio: '19:30', duracionMinutos: 30 }, '50.00'],
      ['la clase de 19:00 a 20:00', { horaInicio: '19:00', duracionMinutos: 60 }, '50.00'],
    ])('los límites válidos: %s se acepta', async (_nombre, sobre, precio) => {
      const respuesta = await alta(sobre);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(claseDe(respuesta).precio).toBe(precio);
    });

    it('la hora de fin es la de inicio más la duración: 19:00 con 60 minutos termina a las 20:00 y 08:15 con 45, a las 09:00', async () => {
      const tarde = claseDe(await alta({ horaInicio: '19:00', duracionMinutos: 60 }));
      const temprano = claseDe(await alta({ horaInicio: '08:15', duracionMinutos: 45 }));

      expect([tarde.horaInicio, tarde.horaFin]).toEqual(['19:00', '20:00']);
      expect([temprano.horaInicio, temprano.horaFin]).toEqual(['08:15', '09:00']);
    });
  });

  describe('la forma del cuerpo: 400 SOLICITUD_INVALIDA con el campo', () => {
    it.each([
      ['un precio de 0', { precio: '0' }, 'precio'],
      ['un precio de 100000', { precio: '100000' }, 'precio'],
      ['un precio con céntimos', { precio: '50.50' }, 'precio'],
      ['un precio con ceros a la izquierda', { precio: '050' }, 'precio'],
      ['un precio negativo', { precio: '-5' }, 'precio'],
      ['un precio que no es un número', { precio: 'cincuenta' }, 'precio'],
      ['un precio vacío', { precio: '' }, 'precio'],
      ['una fecha escrita a la peruana', { fecha: '15/12/2026' }, 'fecha'],
      ['una fecha que no existe', { fecha: '2026-02-30' }, 'fecha'],
      ['una fecha con hora', { fecha: '2026-12-15T10:00:00Z' }, 'fecha'],
      ['una hora con segundos', { horaInicio: '10:00:00' }, 'horaInicio'],
      ['una hora sin cero a la izquierda', { horaInicio: '9:00' }, 'horaInicio'],
      ['una hora que no existe', { horaInicio: '25:00' }, 'horaInicio'],
      ['una hora antes de las 06:00 (05:45)', { horaInicio: '05:45' }, 'horaInicio'],
      ['una hora que no es múltiplo de 15 minutos (10:10)', { horaInicio: '10:10' }, 'horaInicio'],
      ['una hora después de las 20:30 (20:45)', { horaInicio: '20:45', duracionMinutos: 30 }, 'horaInicio'],
      ['una duración de 15 minutos', { duracionMinutos: 15 }, 'duracionMinutos'],
      ['una duración de 135 minutos', { duracionMinutos: 135 }, 'duracionMinutos'],
      ['una duración de 50 minutos', { duracionMinutos: 50 }, 'duracionMinutos'],
      ['una duración con decimales', { duracionMinutos: 60.5 }, 'duracionMinutos'],
      ['una duración como texto', { duracionMinutos: 'sesenta' }, 'duracionMinutos'],
      ['una clave que no es un UUID', { claveIdempotencia: 'abc' }, 'claveIdempotencia'],
      ['un alumnoId que no es un UUID', { alumnoId: '12345678' }, 'alumnoId'],
      ['un entrenadorId que no es un UUID', { entrenadorId: 'el-entrenador' }, 'entrenadorId'],
      ['un autorizar que no es booleano', { autorizar: 'si' }, 'autorizar'],
    ] as [string, Objeto, string][])('%s', async (_nombre, sobre, campo) => {
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await alta(sobre);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain(campo);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('una clase que termina después de las 20:00 (19:15 con 60 minutos, 18:15 con 120) responde 400 SOLICITUD_INVALIDA', async () => {
      for (const sobre of [
        { horaInicio: '19:15', duracionMinutos: 60 },
        { horaInicio: '18:15', duracionMinutos: 120 },
        { horaInicio: '19:30', duracionMinutos: 60 },
      ]) {
        const respuesta = await alta(sobre);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(sobre)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await leerClases(A())).toEqual([]);
    });

    it.each(['claveIdempotencia', 'alumnoId', 'entrenadorId', 'fecha', 'horaInicio', 'precio'])(
      'sin %s responde 400 con ese campo',
      async (campo) => {
        const respuesta = await alta({ [campo]: undefined });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toContain(campo);
      },
    );

    it.each([
      ['la academia', { academiaId: randomUUID() }],
      ['el estado', { estado: 'AUTORIZADA' }],
      ['quién la crea', { creadoPor: randomUUID() }],
      ['quién la autoriza', { autorizadaPor: randomUUID() }],
      ['un código de descuento (DR-7 de 015)', { codigoDescuento: 'VERANO10' }],
      ['el id', { id: randomUUID() }],
    ] as [string, Objeto][])('el cuerpo es estricto: %s es un campo de más y responde 400', async (_nombre, extra) => {
      const respuesta = await alta(extra);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await leerClases(A())).toEqual([]);
    });
  });

  describe('la clave de idempotencia', () => {
    it('la misma clave con el mismo pedido responde 200 con la misma clase, sin escribir ni auditar otra vez', async () => {
      const cuerpo = cuerpoAlta(persona.id, esc.e.entrenadorA.id);
      const primera = await crearClaseApi(ctx, esc.cookies.admin, cuerpo);
      const antes = await instantaneaCompleta(ctx, esc);

      const repetida = await crearClaseApi(ctx, esc.cookies.admin, cuerpo);

      expect(primera.status, primera.texto).toBe(201);
      expect(repetida.status, repetida.texto).toBe(200);
      expect(claseDe(repetida)).toEqual(claseDe(primera));
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerClases(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA)).toHaveLength(1);
    });

    it('con autorizar: true, la repetición responde 200 con la clase como está y no audita otra autorización', async () => {
      const cuerpo = cuerpoAlta(persona.id, esc.e.entrenadorA.id, { autorizar: true });
      await crearClaseApi(ctx, esc.cookies.admin, cuerpo);

      const repetida = await crearClaseApi(ctx, esc.cookies.admin, cuerpo);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(claseDe(repetida).estado).toBe('AUTORIZADA');
      expect(await leerClases(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_AUTORIZADA)).toHaveLength(1);
    });

    it.each([
      ['otro precio', { precio: '60' }],
      ['otra hora', { horaInicio: '11:00' }],
      ['otra fecha', { fecha: '2026-12-16' }],
      ['otra duración', { duracionMinutos: 90 }],
      ['autorizar', { autorizar: true }],
    ] as [string, Objeto][])(
      'la misma clave con otro pedido (%s) responde 409 CLAVE_YA_USADA y no cambia nada',
      async (_nombre, cambio) => {
        const clave = randomUUID();
        await alta({ claveIdempotencia: clave });
        const antes = await instantaneaCompleta(ctx, esc);

        const otra = await alta({ claveIdempotencia: clave, ...cambio });

        expect([otra.status, codigoDe(otra)], otra.texto).toEqual([409, 'CLAVE_YA_USADA']);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it('la misma clave con otra persona o con otro entrenador responde 409 CLAVE_YA_USADA, antes que cualquier otra decisión (aunque la persona o el entrenador no existan)', async () => {
      const clave = randomUUID();
      await alta({ claveIdempotencia: clave });

      const otraPersona = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(randomUUID(), esc.e.entrenadorA.id, { claveIdempotencia: clave }),
      );
      const otroEntrenador = await crearClaseApi(
        ctx,
        esc.cookies.admin,
        cuerpoAlta(persona.id, randomUUID(), { claveIdempotencia: clave }),
      );
      const pasado = await alta({ claveIdempotencia: clave, fecha: '2026-11-10' });

      for (const respuesta of [otraPersona, otroEntrenador, pasado]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      }
    });

    it('una clave usada en una academia no choca con la misma clave en otra', async () => {
      const clave = randomUUID();
      await alta({ claveIdempotencia: clave });
      const personaB = await sembrarPersona(esc.e.B.id);

      const deB = await crearClaseApi(
        ctx,
        esc.cookies.adminB,
        cuerpoAlta(personaB.id, esc.entrenadorB.id, { claveIdempotencia: clave }),
      );

      expect(deB.status, deB.texto).toBe(201);
    });
  });

  describe('el orden de las decisiones: clave → persona → entrenador → horario → choque', () => {
    const MALO = { fecha: '2026-11-10' };

    it('una persona que no existe, de otra academia o INACTIVA responde 409 PERSONA_NO_VALIDA con el mismo cuerpo, aunque el entrenador y el horario también sean inválidos', async () => {
      const inactiva = await sembrarPersona(A(), { estado: 'INACTIVO' });
      const deB = await sembrarPersona(esc.e.B.id);
      const antes = await instantaneaCompleta(ctx, esc);

      const respuestas = [
        await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(randomUUID(), randomUUID(), MALO)),
        await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(deB.id, randomUUID(), MALO)),
        await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(inactiva.id, randomUUID(), MALO)),
      ];

      for (const respuesta of respuestas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PERSONA_NO_VALIDA']);
      const sinId = (texto: string) =>
        texto.replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>');
      expect(sinId(respuestas[1]?.texto ?? '')).toBe(sinId(respuestas[0]?.texto ?? ''));
      expect(sinId(respuestas[2]?.texto ?? '')).toBe(sinId(respuestas[0]?.texto ?? ''));
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('un entrenador que no existe, de otra academia, inactivo o que no es entrenador responde 409 ENTRENADOR_NO_VALIDO, aunque el horario también sea inválido', async () => {
      await fijarEstadoDeUsuario(A(), esc.entrenadorA2.id, 'INACTIVO');
      const antes = await instantaneaCompleta(ctx, esc);

      for (const entrenadorId of [
        randomUUID(),
        esc.entrenadorB.id,
        esc.entrenadorA2.id,
        esc.e.secretariaA.id,
        esc.e.adminA.id,
        esc.e.alumnoA.id,
      ]) {
        const respuesta = await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, entrenadorId, MALO));

        expect([respuesta.status, codigoDe(respuesta)], `${entrenadorId}: ${respuesta.texto}`).toEqual([
          409,
          'ENTRENADOR_NO_VALIDO',
        ]);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('un horario en el pasado responde 409 HORARIO_NO_PERMITIDO (PASADO), aunque haya un choque', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-11-10', horaInicio: '10:00', alumnoId: persona.id });

      const respuesta = await alta({ fecha: '2026-11-10', horaInicio: '10:00' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe('PASADO');
    });

    it('un choque con otra clase del entrenador responde 409 ENTRENADOR_OCUPADO', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });

      const respuesta = await alta({ horaInicio: '10:30' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
    });
  });

  describe('el horario en America/Lima (criterio 9, en lo que decide el alta)', () => {
    it.each([
      ['ayer', '2026-11-10', '10:00', 'PASADO'],
      ['hoy, una hora antes de «ahora» (09:00 con «ahora» a las 10:00)', '2026-11-11', '09:00', 'PASADO'],
      ['hoy, exactamente a la hora de «ahora» (10:00)', '2026-11-11', '10:00', 'PASADO'],
      ['dentro de 367 días', '2027-11-13', '10:00', 'DEMASIADO_LEJOS'],
    ])(
      'la clase de %s (%s %s) responde 409 HORARIO_NO_PERMITIDO con motivo %s',
      async (_nombre, fecha, horaInicio, motivo) => {
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await alta({ fecha, horaInicio });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(detallesDe(respuesta)['motivo']).toBe(motivo);
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it.each([
      ['hoy, un cuarto de hora después de «ahora» (10:15)', '2026-11-11', '10:15'],
      ['dentro de 366 días (la fecha más lejana)', '2027-11-12', '10:00'],
    ])('la clase de %s se acepta', async (_nombre, fecha, horaInicio) => {
      const respuesta = await alta({ fecha, horaInicio });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it.each([
      ['la clase de las 09:00 del 1/12/2026', '09:00', '2026-12-01T13:59:59.999Z', '2026-12-01T14:00:00.000Z'],
      [
        'la clase de las 19:00 del 1/12/2026 (en UTC ya es el 2/12)',
        '19:00',
        '2026-12-01T23:59:59.999Z',
        '2026-12-02T00:00:00.000Z',
      ],
    ])(
      '%s se acepta un milisegundo antes de su inicio en Lima (%s → 201) y responde PASADO a la hora exacta (%s)',
      async (_nombre, horaInicio, antesDelInicio, enElInicio) => {
        const cuando = (instante: string) => sesionesEn(ctx, esc, new Date(instante));

        const aceptada = await crearClaseApi(
          ctx,
          cuando(antesDelInicio).admin,
          cuerpoAlta(persona.id, esc.e.entrenadorA.id, { fecha: '2026-12-01', horaInicio, duracionMinutos: 60 }),
        );
        const rechazada = await crearClaseApi(
          ctx,
          cuando(enElInicio).admin,
          cuerpoAlta(persona.id, esc.entrenadorA2.id, { fecha: '2026-12-01', horaInicio, duracionMinutos: 60 }),
        );

        expect(aceptada.status, aceptada.texto).toBe(201);
        expect([rechazada.status, codigoDe(rechazada)], rechazada.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(detallesDe(rechazada)['motivo']).toBe('PASADO');
      },
    );
  });

  describe('el choque del entrenador al crear (criterio 10, en lo que decide el alta)', () => {
    it('otra clase particular del mismo entrenador que se cruza responde 409 ENTRENADOR_OCUPADO con detalles.choque { tipo, fecha, horaInicio, horaFin }, sin escribir', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00', duracionMinutos: 60 });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await alta({ horaInicio: '10:45', duracionMinutos: 30 });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuesta)['choque']).toEqual({
        tipo: 'CLASE_PARTICULAR',
        fecha: FECHA_CLASE,
        horaInicio: '10:00',
        horaFin: '11:00',
      });
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('una clase grupal activa del mismo entrenador ese día de la semana (el martes a las 18:00) responde 409 ENTRENADOR_OCUPADO con tipo CLASE', async () => {
      const respuesta = await alta({ horaInicio: '17:30', duracionMinutos: 60 });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ENTRENADOR_OCUPADO']);
      expect(detallesDe(respuesta)['choque']).toMatchObject({
        tipo: 'CLASE',
        fecha: FECHA_CLASE,
        horaInicio: '18:00',
        horaFin: '19:00',
      });
    });

    it('los horarios que se tocan sin cruzarse no chocan: 10:00 a 11:00 y 11:00 a 12:00 se aceptan, y 17:00 a 18:00 con la clase grupal de las 18:00 también', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00', duracionMinutos: 60 });

      const despues = await alta({ horaInicio: '11:00' });
      const antes = await alta({ horaInicio: '09:00' });
      const grupal = await alta({ horaInicio: '17:00' });

      for (const respuesta of [despues, antes, grupal]) expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('una clase CANCELADA, otro día, otro entrenador o una clase grupal inactiva no chocan', async () => {
      await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '10:00' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00', fecha: '2026-12-16' });
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00', entrenadorId: esc.entrenadorA2.id });
      await desactivarClase(A(), esc.e.martes.id);

      const mismaHora = await alta({ horaInicio: '10:00' });
      const grupalInactiva = await alta({ horaInicio: '18:00' });

      expect(mismaHora.status, mismaHora.texto).toBe(201);
      expect(grupalInactiva.status, grupalInactiva.texto).toBe(201);
    });

    it('la persona de las dos clases puede ser la misma (no se valida su horario)', async () => {
      await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00', alumnoId: persona.id });

      const respuesta = await alta({ horaInicio: '10:00', entrenadorId: esc.entrenadorA2.id });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });
  });

  describe('lo que no se escribe', () => {
    it('ningún rechazo (400 o 409) escribe una clase, un pago, un movimiento ni una auditoría', async () => {
      const antes = await instantaneaCompleta(ctx, esc);

      const rechazos = [
        await alta({ precio: '0' }),
        await alta({ fecha: '2026-11-10' }),
        await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(randomUUID(), esc.e.entrenadorA.id)),
        await crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, randomUUID())),
      ];

      for (const respuesta of rechazos) expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('un alta correcta deja la auditoría con la IP y sin el DNI, y no toca la persona (sigue CLIENTE, sin cuenta ni QR)', async () => {
      await alta();

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_CREADA);
      expect(filas).toHaveLength(1);
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(JSON.stringify(filas[0])).not.toContain(persona.dni);
      expect(await leerPersona(A(), persona.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null, qr_token: null });
    });
  });
});
