// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las franjas van de 06:00 a 21:00 (antes de 08:00 a 20:00) y la lista de tablas nombra `matricula_horarios` (P4). No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CIERRE_ANULADO,
  ACCION_CIERRE_REGISTRADO,
  cierreDe,
  CLAVES_DEL_CIERRE,
  camposConError,
  codigoDe,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  detallesDe,
  type Escenario017,
  leerCierres,
  LUNES_23,
  LUNES_30,
  prepararEscenarioDe017,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { enLima } from '../../utilidades/caja';
import { en } from '../../utilidades/escenario-asistencia';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 7 (crítico, HU-41, DR-2, DR-3): `POST /api/cierres` con `registrarCierreSchema` (estricto: `claveIdempotencia`, `fecha` `AAAA-MM-DD`, `todoElDia` booleano, `horaInicio` y `horaFin` `HH:MM` —obligatorias sin `todoElDia`, prohibidas con él—, `motivo`, `detalle` opcional de 3 a 200 caracteres visibles, obligatorio con `OTRO`;
// si no, 400 `SOLICITUD_INVALIDA` con el campo) responde 201 con `{ cierre }`. En una transacción: la clave (la misma clave con el mismo pedido, 200 con el mismo cierre sin escribir; con otro pedido, 409 `CLAVE_YA_USADA`) → «ahora» → 409 `CIERRE_NO_PERMITIDO` con `detalles.motivo` `PASADO` (el inicio del cierre no es posterior a «ahora») o
// `DEMASIADO_LEJOS` (más de 366 días después de hoy) → 409 `CIERRE_SUPERPUESTO` con `detalles.cierre` (`{ id, fecha, todoElDia, horaInicio, horaFin }` del que se cruza) → inserta `VIGENTE`. No toca asistencias, faltas, matrículas ni particulares. Criterio 10 (la parte del registro): `CIERRE_REGISTRADO` (entidad `cierre`, `datosDespues`
// con todos los campos), con la IP y sin DNI; un 200 de reintento o un rechazo no audita.
// Lecturas estrictas elegidas: (1) el «ahora» por defecto es el miércoles 11/11/2026 a las 10:00 de Lima; (2) el 400 de una franja que no vale (07:00–09:00, 19:00–21:00, 10:00–10:00, 12:00–10:00, 08:30) nombra `horaInicio` o `horaFin` en `detalles.errores`; (3) «con el campo» de las demás reglas es el campo que se nombra en la
// regla (`fecha`, `todoElDia`, `motivo`, `detalle`, `claveIdempotencia`) y, si el cuerpo trae un campo de más, ese campo; (4) los límites del tope son los del `DEMASIADO_LEJOS` de la 016 (366 días después de hoy: el 12/11/2027 se acepta y el 13/11/2027, no); (5) `datosDespues` trae, con los nombres del contrato en camelCase, `fecha`,
// `todoElDia`, `horaInicio`, `horaFin`, `motivo`, `detalle` y `estado`; (6) «no toca» se prueba con las tablas de asistencias, faltas, matrículas, sus clases y clases particulares, antes y después.

const ZONA_ORIGINAL = process.env['TZ'];
const HORA = (valor: string) => new RegExp(`^${valor}(:00)?$`);

describe('registrar un cierre (criterios 7 y 10)', () => {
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
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const registrar = (cuerpo: Objeto, cookie: string | undefined = esc.cookies.admin) =>
    registrarCierreApi(ctx, cookie, cuerpo);
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_CIERRE_REGISTRADO);
  const estadoDelNegocio = async () => {
    const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const reducido: Record<string, string[]> = {};
    for (const tabla of [
      'asistencias',
      'inasistencias',
      'matriculas',
      'matricula_horarios',
      'clases_particulares',
      'clases',
    ]) {
      reducido[tabla] = tablas[tabla] ?? [];
    }
    return JSON.stringify(reducido);
  };

  describe('el cierre registrado', () => {
    it('una franja: 201 con { cierre }, con las claves del contrato, VIGENTE, sin anulación, con las horas y el instante de «ahora»', async () => {
      const respuesta = await registrar(
        cuerpoCierre({
          fecha: LUNES_23,
          horaInicio: '18:00',
          horaFin: '19:00',
          motivo: 'MANTENIMIENTO',
          detalle: 'Cambio del filtro',
        }),
      );

      const cierre = cierreDe(respuesta, 201);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['cierre']);
      expect(Object.keys(cierre).sort()).toEqual(CLAVES_DEL_CIERRE);
      expect(cierre).toMatchObject({
        fecha: LUNES_23,
        todoElDia: false,
        motivo: 'MANTENIMIENTO',
        detalle: 'Cambio del filtro',
        estado: 'VIGENTE',
        anulacion: null,
        registradoEn: '2026-11-11T15:00:00.000Z',
      });
      expect(cierre.horaInicio).toMatch(HORA('18:00'));
      expect(cierre.horaFin).toMatch(HORA('19:00'));
      expect(cierre.id).toMatch(/^[0-9a-f-]{36}$/);
      const [fila] = await leerCierres(A());
      expect(fila).toMatchObject({
        id: cierre.id,
        fecha: LUNES_23,
        todo_el_dia: false,
        hora_inicio: '18:00',
        hora_fin: '19:00',
        motivo: 'MANTENIMIENTO',
        detalle: 'Cambio del filtro',
        estado: 'VIGENTE',
        registrado_por: esc.e.adminA.id,
        anulado_por: null,
        anulado_en: null,
        motivo_anulacion: null,
      });
      expect(fila?.registrado_en.toISOString()).toBe('2026-11-11T15:00:00.000Z');
      expect(await leerCierres(esc.e.B.id)).toEqual([]);
    });

    it('todo el día: 201 con las dos horas en null y sin detalle (feriado)', async () => {
      const cierre = cierreDe(await registrar(cuerpoCierreTodoElDia(LUNES_30)));

      expect(cierre).toMatchObject({
        fecha: LUNES_30,
        todoElDia: true,
        horaInicio: null,
        horaFin: null,
        motivo: 'FERIADO',
        detalle: null,
      });
      expect(await leerCierres(A())).toHaveLength(1);
    });

    it('un cierre OTRO con detalle y un cierre MANTENIMIENTO sin detalle se aceptan; los tres motivos valen', async () => {
      const otro = cierreDe(
        await registrar(cuerpoCierre({ fecha: '2026-11-24', motivo: 'OTRO', detalle: 'Visita de la municipalidad' })),
      );
      const mantenimiento = cierreDe(await registrar(cuerpoCierre({ fecha: '2026-11-25', motivo: 'MANTENIMIENTO' })));
      const feriado = cierreDe(await registrar(cuerpoCierre({ fecha: '2026-11-26', motivo: 'FERIADO' })));

      expect([otro.motivo, mantenimiento.motivo, feriado.motivo]).toEqual(['OTRO', 'MANTENIMIENTO', 'FERIADO']);
      expect(mantenimiento.detalle).toBeNull();
    });

    it('el detalle de 3 y de 200 caracteres se acepta y se guarda tal cual', async () => {
      const corto = cierreDe(await registrar(cuerpoCierre({ fecha: '2026-11-24', detalle: 'abc' })));
      const largo = cierreDe(await registrar(cuerpoCierre({ fecha: '2026-11-25', detalle: 'd'.repeat(200) })));

      expect([corto.detalle, largo.detalle]).toEqual(['abc', 'd'.repeat(200)]);
    });

    it('registrar un cierre no toca asistencias, faltas, matrículas, sus clases ni clases particulares', async () => {
      const antes = await estadoDelNegocio();

      cierreDe(await registrar(cuerpoCierreTodoElDia(LUNES_30)));

      expect(await estadoDelNegocio()).toBe(antes);
    });

    it('dos cierres seguidos (08:00–12:00 y 12:00–20:00) del mismo día se aceptan: no se cruzan', async () => {
      const primero = await registrar(cuerpoCierre({ fecha: LUNES_30, horaInicio: '08:00', horaFin: '12:00' }));
      const segundo = await registrar(cuerpoCierre({ fecha: LUNES_30, horaInicio: '12:00', horaFin: '20:00' }));

      expect([primero.status, segundo.status]).toEqual([201, 201]);
    });
  });

  describe('cuerpo inválido: 400 SOLICITUD_INVALIDA con el campo, sin escribir ni auditar', () => {
    const casos: [string, Objeto, string[]][] = [
      ['sin clave de idempotencia', { claveIdempotencia: undefined }, ['claveIdempotencia']],
      ['con una clave que no es UUID', { claveIdempotencia: 'no-es-un-uuid' }, ['claveIdempotencia']],
      ['sin fecha', { fecha: undefined }, ['fecha']],
      ['con una fecha que no es AAAA-MM-DD', { fecha: '23/11/2026' }, ['fecha']],
      ['con una fecha que no existe (30 de febrero)', { fecha: '2027-02-30' }, ['fecha']],
      ['con todoElDia que no es booleano', { todoElDia: 'si' }, ['todoElDia']],
      ['sin todoElDia', { todoElDia: undefined }, ['todoElDia']],
      ['una franja sin horas', { horaInicio: undefined, horaFin: undefined }, ['horaInicio', 'horaFin', 'todoElDia']],
      ['una franja sin hora de fin', { horaFin: undefined }, ['horaFin', 'horaInicio', 'todoElDia']],
      ['una franja sin hora de inicio', { horaInicio: undefined }, ['horaInicio', 'horaFin', 'todoElDia']],
      ['todo el día con horas', { todoElDia: true }, ['horaInicio', 'horaFin', 'todoElDia']],
      ['todo el día con hora de inicio', { todoElDia: true, horaFin: undefined }, ['horaInicio', 'todoElDia']],
      ['todo el día con hora de fin', { todoElDia: true, horaInicio: undefined }, ['horaFin', 'todoElDia']],
      ['una hora que no es HH:MM (8:00)', { horaInicio: '8:00' }, ['horaInicio']],
      ['una hora con segundos (18:00:00)', { horaInicio: '18:00:00' }, ['horaInicio']],
      [
        'una franja de 05:00 a 07:00',
        { horaInicio: '05:00', horaFin: '07:00' },
        ['horaInicio', 'horaFin', 'todoElDia'],
      ],
      [
        'una franja de 20:00 a 22:00',
        { horaInicio: '20:00', horaFin: '22:00' },
        ['horaInicio', 'horaFin', 'todoElDia'],
      ],
      [
        'una franja de 10:00 a 10:00',
        { horaInicio: '10:00', horaFin: '10:00' },
        ['horaInicio', 'horaFin', 'todoElDia'],
      ],
      [
        'una franja de 12:00 a 10:00',
        { horaInicio: '12:00', horaFin: '10:00' },
        ['horaInicio', 'horaFin', 'todoElDia'],
      ],
      ['una franja de 08:30 a 10:00 (no en punto)', { horaInicio: '08:30', horaFin: '10:00' }, ['horaInicio']],
      ['una franja de 10:00 a 10:30 (no en punto)', { horaInicio: '10:00', horaFin: '10:30' }, ['horaFin']],
      ['sin motivo', { motivo: undefined }, ['motivo']],
      ['con un motivo que no existe', { motivo: 'VACACIONES' }, ['motivo']],
      ['un cierre OTRO sin detalle', { motivo: 'OTRO' }, ['detalle']],
      ['un detalle de 2 caracteres', { detalle: 'ab' }, ['detalle']],
      ['un detalle de 201 caracteres', { detalle: 'd'.repeat(201) }, ['detalle']],
      ['un detalle de solo espacios', { detalle: '     ' }, ['detalle']],
      ['un campo de más (estado)', { estado: 'ANULADO' }, []],
      ['un campo de más (registradoPor)', { registradoPor: randomUUID() }, []],
    ];

    it.each(casos)('%s', async (_nombre, sobre, campos) => {
      const antes = await estadoDelNegocio();

      const respuesta = await registrar(cuerpoCierre(sobre));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      if (campos.length > 0) {
        expect(
          camposConError(respuesta).some((campo) => campos.includes(campo)),
          `se esperaba un error en ${campos.join(' o ')}: ${respuesta.texto.slice(0, 300)}`,
        ).toBe(true);
      }
      expect(await leerCierres(A())).toEqual([]);
      expect(await auditoria()).toEqual([]);
      expect(await estadoDelNegocio()).toBe(antes);
    });

    it('un cuerpo que no es un objeto (una lista, un texto) responde 400 SOLICITUD_INVALIDA', async () => {
      for (const cuerpo of [[], 'texto', 42, null]) {
        const respuesta = await registrarCierreApi(ctx, esc.cookies.admin, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await leerCierres(A())).toEqual([]);
    });
  });

  describe('idempotencia: la misma clave', () => {
    it('la misma clave con el mismo pedido responde 200 con el mismo cierre, sin escribir ni auditar de nuevo', async () => {
      const cuerpo = cuerpoCierre({ fecha: LUNES_23, motivo: 'OTRO', detalle: 'Visita de la municipalidad' });
      const primera = await registrar(cuerpo);
      const antes = await leerCierres(A());
      const auditadas = await auditoria();

      const repetida = await registrar({ ...cuerpo });

      expect(cierreDe(primera, 201).id).toBe(cierreDe(repetida, 200).id);
      expect(cierreDe(repetida, 200)).toEqual(cierreDe(primera, 201));
      expect(await leerCierres(A())).toEqual(antes);
      expect(await auditoria()).toHaveLength(auditadas.length);
      expect(auditadas).toHaveLength(1);
    });

    it.each([
      ['otra fecha', { fecha: '2026-11-30' }],
      ['otra franja', { horaInicio: '17:00', horaFin: '18:00' }],
      ['todo el día', { todoElDia: true, horaInicio: undefined, horaFin: undefined }],
      ['otro motivo', { motivo: 'MANTENIMIENTO' }],
      ['otro detalle', { detalle: 'Otro detalle distinto' }],
    ] as [string, Objeto][])(
      'la misma clave con otro pedido (%s) responde 409 CLAVE_YA_USADA y no escribe ni audita',
      async (_nombre, sobre) => {
        const clave = randomUUID();
        cierreDe(await registrar(cuerpoCierre({ claveIdempotencia: clave, detalle: 'El detalle original' })));
        const antes = await leerCierres(A());

        const respuesta = await registrar(
          cuerpoCierre({ claveIdempotencia: clave, detalle: 'El detalle original', ...sobre }),
        );

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
        expect(await leerCierres(A())).toEqual(antes);
        expect(await auditoria()).toHaveLength(1);
      },
    );

    it('la clave se decide antes que el resto: repetida, con la fecha ya pasada, no responde CIERRE_NO_PERMITIDO sino 200 (el mismo pedido) o 409 CLAVE_YA_USADA', async () => {
      const clave = randomUUID();
      const primera = await registrar(cuerpoCierre({ claveIdempotencia: clave, fecha: LUNES_23 }));
      cierreDe(primera, 201);
      const cookie = en(ctx, esc, enLima('2026-11-24', '10:00')).admin;

      const mismo = await registrar(cuerpoCierre({ claveIdempotencia: clave, fecha: LUNES_23 }), cookie);
      const otro = await registrar(cuerpoCierre({ claveIdempotencia: clave, fecha: LUNES_30 }), cookie);

      expect(mismo.status, mismo.texto.slice(0, 300)).toBe(200);
      expect([otro.status, codigoDe(otro)]).toEqual([409, 'CLAVE_YA_USADA']);
    });

    it('la misma clave en dos academias no choca', async () => {
      const clave = randomUUID();

      const deA = await registrar(cuerpoCierre({ claveIdempotencia: clave }));
      const deB = await registrar(cuerpoCierre({ claveIdempotencia: clave }), esc.cookies.adminB);

      expect([deA.status, deB.status]).toEqual([201, 201]);
      expect(await leerCierres(esc.e.B.id)).toHaveLength(1);
    });
  });

  describe('solo hacia adelante y hasta un año: CIERRE_NO_PERMITIDO', () => {
    const motivoDe = (respuesta: Parameters<typeof detallesDe>[0]) => detallesDe(respuesta)['motivo'];

    it.each([
      ['una fecha de ayer', { fecha: '2026-11-10' }],
      ['una fecha de hace un año', { fecha: '2025-11-11' }],
      [
        'hoy, todo el día (empezó a las 00:00)',
        { fecha: '2026-11-11', todoElDia: true, horaInicio: undefined, horaFin: undefined },
      ],
      ['hoy de 08:00 a 09:00 (la hora ya pasó)', { fecha: '2026-11-11', horaInicio: '08:00', horaFin: '09:00' }],
      [
        'hoy de 10:00 a 11:00 (empieza justo ahora: no es posterior)',
        { fecha: '2026-11-11', horaInicio: '10:00', horaFin: '11:00' },
      ],
      [
        'hoy de 09:00 a 12:00 (ya empezó, aunque siga abierto)',
        { fecha: '2026-11-11', horaInicio: '09:00', horaFin: '12:00' },
      ],
    ] as [string, Objeto][])(
      '%s responde 409 con detalles.motivo PASADO, sin escribir ni auditar',
      async (_nombre, sobre) => {
        const respuesta = await registrar(cuerpoCierre(sobre));

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CIERRE_NO_PERMITIDO',
        ]);
        expect(motivoDe(respuesta)).toBe('PASADO');
        expect(await leerCierres(A())).toEqual([]);
        expect(await auditoria()).toEqual([]);
      },
    );

    it.each([
      [
        'hoy de 11:00 a 12:00 (empieza después de ahora)',
        { fecha: '2026-11-11', horaInicio: '11:00', horaFin: '12:00' },
      ],
      ['mañana, todo el día', { fecha: '2026-11-12', todoElDia: true, horaInicio: undefined, horaFin: undefined }],
      ['hoy de 19:00 a 20:00', { fecha: '2026-11-11', horaInicio: '19:00', horaFin: '20:00' }],
    ] as [string, Objeto][])('%s se acepta', async (_nombre, sobre) => {
      const respuesta = await registrar(cuerpoCierre(sobre));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });

    it('hasta 366 días después de hoy (12/11/2027) se acepta; un día más (13/11/2027) responde 409 DEMASIADO_LEJOS, sin escribir ni auditar', async () => {
      const dentro = await registrar(cuerpoCierreTodoElDia('2027-11-12'));
      const fuera = await registrar(cuerpoCierreTodoElDia('2027-11-13'));

      expect(dentro.status, dentro.texto.slice(0, 300)).toBe(201);
      expect([fuera.status, codigoDe(fuera)], fuera.texto.slice(0, 300)).toEqual([409, 'CIERRE_NO_PERMITIDO']);
      expect(motivoDe(fuera)).toBe('DEMASIADO_LEJOS');
      expect(await leerCierres(A())).toHaveLength(1);
      expect(await auditoria()).toHaveLength(1);
    });

    it('PASADO se decide antes que CIERRE_SUPERPUESTO: un cierre de hoy ya empezado que se cruza con otro responde PASADO', async () => {
      await sembrarCierre(esc, { fecha: '2026-11-11', horaInicio: '08:00', horaFin: '12:00' });

      const respuesta = await registrar(cuerpoCierre({ fecha: '2026-11-11', horaInicio: '09:00', horaFin: '11:00' }));

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'CIERRE_NO_PERMITIDO']);
      expect(motivoDe(respuesta)).toBe('PASADO');
    });
  });

  describe('dos cierres que se cruzan: CIERRE_SUPERPUESTO con el que choca', () => {
    it.each([
      [
        '08:00–10:00 con 09:00–11:00',
        { horaInicio: '08:00', horaFin: '10:00' },
        { horaInicio: '09:00', horaFin: '11:00' },
      ],
      [
        '09:00–11:00 con 08:00–10:00',
        { horaInicio: '09:00', horaFin: '11:00' },
        { horaInicio: '08:00', horaFin: '10:00' },
      ],
      [
        '08:00–12:00 con 09:00–10:00',
        { horaInicio: '08:00', horaFin: '12:00' },
        { horaInicio: '09:00', horaFin: '10:00' },
      ],
      [
        '08:00–10:00 con 08:00–10:00',
        { horaInicio: '08:00', horaFin: '10:00' },
        { horaInicio: '08:00', horaFin: '10:00' },
      ],
      ['todo el día con 10:00–11:00', { todoElDia: true }, { horaInicio: '10:00', horaFin: '11:00' }],
      ['10:00–11:00 con todo el día', { horaInicio: '10:00', horaFin: '11:00' }, { todoElDia: true }],
      ['todo el día con todo el día', { todoElDia: true }, { todoElDia: true }],
    ] as [string, Objeto, Objeto][])(
      '%s: responde 409 con detalles.cierre del que se cruza, sin escribir ni auditar',
      async (_nombre, existente, nuevo) => {
        const yaEsta = await sembrarCierre(esc, {
          fecha: LUNES_30,
          ...(existente['todoElDia'] === true
            ? { todoElDia: true }
            : { horaInicio: existente['horaInicio'] as string, horaFin: existente['horaFin'] as string }),
        });
        const solicitud: Objeto =
          nuevo['todoElDia'] === true ? cuerpoCierreTodoElDia(LUNES_30) : cuerpoCierre({ fecha: LUNES_30, ...nuevo });

        const respuesta = await registrar(solicitud);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CIERRE_SUPERPUESTO',
        ]);
        const cierre = detallesDe(respuesta)['cierre'] as Objeto;
        expect(cierre).toMatchObject({ id: yaEsta.id, fecha: LUNES_30, todoElDia: yaEsta.todoElDia });
        expect(`${(cierre['horaInicio'] as string | null) ?? ''}`).toMatch(
          yaEsta.todoElDia ? /^$/ : new RegExp(`^${yaEsta.horaInicio}`),
        );
        expect(`${(cierre['horaFin'] as string | null) ?? ''}`).toMatch(
          yaEsta.todoElDia ? /^$/ : new RegExp(`^${yaEsta.horaFin}`),
        );
        expect(await leerCierres(A())).toHaveLength(1);
        expect(await auditoria()).toEqual([]);
      },
    );

    it('un cierre que empieza cuando termina el otro, el mismo horario otro día, un cierre anulado y el cierre de otra academia no se cruzan', async () => {
      await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '08:00', horaFin: '10:00' });
      await sembrarCierre(esc, { fecha: '2026-12-01', horaInicio: '08:00', horaFin: '10:00', estado: 'ANULADO' });
      await sembrarCierre(esc, { academia: 'B', fecha: '2026-12-02', todoElDia: true });

      const seguido = await registrar(cuerpoCierre({ fecha: LUNES_30, horaInicio: '10:00', horaFin: '12:00' }));
      const otroDia = await registrar(cuerpoCierre({ fecha: '2026-12-03', horaInicio: '08:00', horaFin: '10:00' }));
      const sobreAnulado = await registrar(
        cuerpoCierre({ fecha: '2026-12-01', horaInicio: '09:00', horaFin: '11:00' }),
      );
      const sobreElDeB = await registrar(cuerpoCierreTodoElDia('2026-12-02'));

      expect([seguido.status, otroDia.status, sobreAnulado.status, sobreElDeB.status]).toEqual([201, 201, 201, 201]);
    });
  });

  describe('auditoría del registro (criterio 10)', () => {
    it('CIERRE_REGISTRADO: entidad cierre, el actor, la IP y datosDespues con todos los campos, sin DNI', async () => {
      const respuesta = await registrar(
        cuerpoCierre({
          fecha: LUNES_23,
          horaInicio: '18:00',
          horaFin: '19:00',
          motivo: 'MANTENIMIENTO',
          detalle: 'Cambio del filtro',
        }),
        esc.cookies.admin2,
      );

      const cierre = cierreDe(respuesta, 201);
      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'cierre',
        entidad_id: cierre.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA2.id,
      });
      expect(fila?.ip).toMatch(IP_RE);
      const despues = fila?.datos_despues as Objeto;
      expect(despues).toMatchObject({
        fecha: LUNES_23,
        todoElDia: false,
        motivo: 'MANTENIMIENTO',
        detalle: 'Cambio del filtro',
        estado: 'VIGENTE',
      });
      expect(String(despues['horaInicio'])).toMatch(HORA('18:00'));
      expect(String(despues['horaFin'])).toMatch(HORA('19:00'));
      expect(JSON.stringify(fila)).not.toContain(esc.e.adminA2.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CIERRE_ANULADO)).toEqual([]);
    });

    it('un cierre de todo el día audita las horas en null; un reintento (200) y un rechazo no auditan', async () => {
      const cuerpo = cuerpoCierreTodoElDia(LUNES_30);
      const primera = cierreDe(await registrar(cuerpo));
      const [fila] = await auditoria();
      expect(fila?.datos_despues).toMatchObject({ fecha: LUNES_30, todoElDia: true, horaInicio: null, horaFin: null });

      cierreDe(await registrar({ ...cuerpo }), 200);
      const solapado = await registrar(cuerpoCierre({ fecha: LUNES_30 }));
      const pasado = await registrar(cuerpoCierre({ fecha: '2026-11-10' }));
      const invalido = await registrar(cuerpoCierre({ motivo: 'OTRO' }));

      expect(solapado.status).toBe(409);
      expect(pasado.status).toBe(409);
      expect(invalido.status).toBe(400);
      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      expect(filas[0]?.entidad_id).toBe(primera.id);
    });
  });
});
