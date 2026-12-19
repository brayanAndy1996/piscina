// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el actor nuevo de cada caso abre su caja de hoy (el cobro entra a la caja de quien cobra). Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_016,
  autorizarClaseApi,
  cancelarClaseApi,
  type ClaseSembrada,
  cobrarEnEfectivoApi,
  codigoDe,
  crearClaseApi,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  datosDeComprobanteDeClase,
  editarClaseApi,
  type Escenario016,
  instantaneaCompleta,
  instantaneaSinActor,
  prepararEscenarioDe016,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type RespuestaApi, sinUuid } from '../../utilidades/inscripciones';
import {
  CLAVE_COMUN,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  leerUsuario,
  type RolUsuario,
} from '../../utilidades/usuarios';

// Criterio 6 (crítico, DT-5 de 002, AT-2 de 004): en las rutas con `{id}`, un id que no es UUID, que no existe o de otra academia responde el mismo 404 `NO_ENCONTRADO`, con el mismo cuerpo, sin escribir. Toda escritura llama a `bloquearActorVigente` como primera sentencia: un actor desactivado o con la versión de token cambiada
// responde 401 antes que cualquier 404 o 409, sin escribir.
// Cómo se prueba lo segundo (como el criterio 9 de 006): para cada escritura, la prueba retiene la fila del usuario X (el actor, creado para el caso) con un cambio sin confirmar (`desactivar` o `solo-version`), X envía su petición, que pasa el middleware (lo lee como estaba confirmado) y queda esperando el bloqueo; la prueba
// confirma y la respuesta es 401 `NO_AUTENTICADO`, sin escribir ni auditar ni dejar archivos. La petición es una de las que, con el actor vigente, responderían 404 o 409 (para probar que el 401 va antes que ellos). Un control con `bloquear-sin-cambiar` y `ROLLBACK` comprueba que la petición válida pasa por ese bloqueo y tiene éxito.
// Lecturas estrictas elegidas: (1) «el mismo cuerpo» es el mismo estado y el mismo texto de la respuesta sin contar los UUID (el id no UUID se compara con la misma sustitución); (2) las comparaciones de «sin escribir» excluyen la fila del propio actor X, que la prueba cambia a propósito; (3) las seis rutas con `{id}` son: `PATCH`, `…/autorizacion`, `…/reprogramacion`,
// `…/cancelacion`, `…/pago-efectivo` y `PUT …/comprobante`.

describe('los ids de las rutas con {id} (criterio 6)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let deB: ClaseSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    deB = await sembrarClase(esc, { academia: 'B', estado: 'AUTORIZADA' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const rutas: [string, (id: string) => Promise<RespuestaApi>][] = [
    ['PATCH /{id}', (id) => editarClaseApi(ctx, esc.cookies.admin, id, { precio: '60' })],
    ['POST /{id}/autorizacion', (id) => autorizarClaseApi(ctx, esc.cookies.admin, id)],
    [
      'POST /{id}/reprogramacion',
      (id) => reprogramarClaseApi(ctx, esc.cookies.admin, id, cuerpoReprogramacion(esc.e.entrenadorA.id)),
    ],
    ['POST /{id}/cancelacion', (id) => cancelarClaseApi(ctx, esc.cookies.admin, id, cuerpoCancelacion())],
    [
      'POST /{id}/pago-efectivo',
      (id) => cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, id, cuerpoCobroDeClase('50')),
    ],
    [
      'PUT /{id}/comprobante',
      (id) => subirComprobanteDeClase(ctx, id, { cookie: esc.cookies.secretaria, datos: datosDeComprobanteDeClase() }),
    ],
  ];

  it.each(rutas)(
    '%s: un id que no es UUID, que no existe o de la academia B responde el mismo 404 NO_ENCONTRADO con el mismo cuerpo, sin escribir',
    async (nombre, enviar) => {
      const antes = await instantaneaCompleta(ctx, esc);

      const noUuid = await enviar('no-es-un-uuid');
      const inexistente = await enviar(randomUUID());
      const ajena = await enviar(deB.id);

      for (const respuesta of [noUuid, inexistente, ajena]) {
        expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
      }
      const sinId = (texto: string) => sinUuid(texto).replaceAll('no-es-un-uuid', '<id>');
      expect(sinId(noUuid.texto)).toBe(sinId(inexistente.texto));
      expect(sinId(ajena.texto)).toBe(sinId(inexistente.texto));
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    },
  );

  it('un id con un carácter de más o con un espacio delante tampoco es el de una clase: 404 NO_ENCONTRADO, sin escribir', async () => {
    const clase = await sembrarClase(esc, { estado: 'CREADA' });
    const antes = await instantaneaCompleta(ctx, esc);

    for (const id of [`${clase.id}x`, `${clase.id}0`, `%20${clase.id}`]) {
      const respuesta = await autorizarClaseApi(ctx, esc.cookies.admin, id);

      expect([respuesta.status, codigoDe(respuesta)], id).toEqual([404, 'NO_ENCONTRADO']);
    }
    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
  });
});

/** Lo que se siembra antes de cada caso: una persona y una clase en cada estado, a horas que no chocan entre sí ni con la clase que crea el alta. */
interface Preparado {
  persona: Awaited<ReturnType<typeof sembrarPersona>>;
  creada: ClaseSembrada;
  autorizada: ClaseSembrada;
  cancelada: ClaseSembrada;
  pagada: ClaseSembrada;
}

async function preparar(esc: Escenario016): Promise<Preparado> {
  return {
    persona: await sembrarPersona(esc.e.A.id),
    creada: await sembrarClase(esc, { estado: 'CREADA', horaInicio: '08:00' }),
    autorizada: await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '12:00' }),
    cancelada: await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '14:00' }),
    pagada: await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '16:00' }),
  };
}

interface Peticion {
  nombre: string;
  /** El rol del actor X. */
  rol: Extract<RolUsuario, 'ADMIN' | 'SECRETARIA'>;
  /** La petición válida (con el actor vigente tendría éxito) y la que, con el actor vigente, respondería 404 o 409. */
  valida: (ctx: AppCarnet, esc: Escenario016, cookie: string, p: Preparado) => Promise<RespuestaApi>;
  alterna: (ctx: AppCarnet, esc: Escenario016, cookie: string, p: Preparado) => Promise<RespuestaApi>;
  estadoDeExito: number;
  alterno: [number, string];
  accion: string;
}

const PETICIONES: Peticion[] = [
  {
    nombre: 'POST /api/clases-particulares',
    rol: 'ADMIN',
    valida: (ctx, esc, cookie, p) => crearClaseApi(ctx, cookie, cuerpoAlta(p.persona.id, esc.e.entrenadorA.id)),
    alterna: (ctx, esc, cookie) => crearClaseApi(ctx, cookie, cuerpoAlta(randomUUID(), esc.e.entrenadorA.id)),
    estadoDeExito: 201,
    alterno: [409, 'PERSONA_NO_VALIDA'],
    accion: 'CLASE_PARTICULAR_CREADA',
  },
  {
    nombre: 'PATCH /api/clases-particulares/{id}',
    rol: 'ADMIN',
    valida: (ctx, _esc, cookie, p) => editarClaseApi(ctx, cookie, p.creada.id, { precio: '60' }),
    alterna: (ctx, _esc, cookie) => editarClaseApi(ctx, cookie, randomUUID(), { precio: '60' }),
    estadoDeExito: 200,
    alterno: [404, 'NO_ENCONTRADO'],
    accion: 'CLASE_PARTICULAR_ACTUALIZADA',
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/autorizacion',
    rol: 'ADMIN',
    valida: (ctx, _esc, cookie, p) => autorizarClaseApi(ctx, cookie, p.creada.id),
    alterna: (ctx, _esc, cookie, p) => autorizarClaseApi(ctx, cookie, p.cancelada.id),
    estadoDeExito: 200,
    alterno: [409, 'CLASE_PARTICULAR_NO_AUTORIZABLE'],
    accion: 'CLASE_PARTICULAR_AUTORIZADA',
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/reprogramacion',
    rol: 'ADMIN',
    valida: (ctx, esc, cookie, p) =>
      reprogramarClaseApi(ctx, cookie, p.autorizada.id, cuerpoReprogramacion(esc.e.entrenadorA.id)),
    alterna: (ctx, esc, cookie) =>
      reprogramarClaseApi(ctx, cookie, randomUUID(), cuerpoReprogramacion(esc.e.entrenadorA.id)),
    estadoDeExito: 200,
    alterno: [404, 'NO_ENCONTRADO'],
    accion: 'CLASE_PARTICULAR_REPROGRAMADA',
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/cancelacion',
    rol: 'ADMIN',
    valida: (ctx, _esc, cookie, p) => cancelarClaseApi(ctx, cookie, p.creada.id, cuerpoCancelacion()),
    alterna: (ctx, _esc, cookie, p) => cancelarClaseApi(ctx, cookie, p.pagada.id, cuerpoCancelacion()),
    estadoDeExito: 200,
    alterno: [409, 'CLASE_PARTICULAR_NO_CANCELABLE'],
    accion: 'CLASE_PARTICULAR_CANCELADA',
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/pago-efectivo',
    rol: 'SECRETARIA',
    valida: (ctx, _esc, cookie, p) => cobrarEnEfectivoApi(ctx, cookie, p.autorizada.id, cuerpoCobroDeClase('50')),
    alterna: (ctx, _esc, cookie, p) => cobrarEnEfectivoApi(ctx, cookie, p.creada.id, cuerpoCobroDeClase('50')),
    estadoDeExito: 201,
    alterno: [409, 'CLASE_PARTICULAR_NO_COBRABLE'],
    accion: 'PAGO_REGISTRADO',
  },
  {
    nombre: 'PUT /api/clases-particulares/{id}/comprobante',
    rol: 'SECRETARIA',
    valida: (ctx, _esc, cookie, p) =>
      subirComprobanteDeClase(ctx, p.autorizada.id, { cookie, datos: datosDeComprobanteDeClase(), plazoMs: 25_000 }),
    alterna: (ctx, _esc, cookie) =>
      subirComprobanteDeClase(ctx, randomUUID(), { cookie, datos: datosDeComprobanteDeClase(), plazoMs: 25_000 }),
    estadoDeExito: 201,
    alterno: [404, 'NO_ENCONTRADO'],
    accion: 'PAGO_COMPROBANTE_REGISTRADO',
  },
];

describe('quien escribe sigue vigente dentro de la transacción (criterio 6)', () => {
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

  const nuevoActor = async (rol: RolUsuario) => {
    const x = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol, clave: CLAVE_COMUN });
    // Cada persona cobra con su caja (030): el actor nuevo abre la suya, de hoy.
    await crearCajaDePrueba(esc.e.A.id, x.id, { monto_inicial: '100.00' });
    return { x, cookie: cookieDeUsuario(x, AHORA_016) };
  };

  describe('X deja de estar vigente mientras la petición espera: 401 NO_AUTENTICADO y no se escribe nada', () => {
    const CASOS = PETICIONES.flatMap((peticion, indice) =>
      (
        [
          { cambio: 'desactivar' as const, estado: 'INACTIVO', variante: 'valida' as const },
          { cambio: 'solo-version' as const, estado: 'ACTIVO', variante: 'valida' as const },
          { cambio: 'desactivar' as const, estado: 'INACTIVO', variante: 'alterna' as const },
        ] as const
      ).map((caso) => ({ indice, nombre: peticion.nombre, ...caso })),
    );

    it.each(CASOS)(
      'criterio 6 ($nombre, $cambio, petición $variante): X espera el bloqueo de su fila y, al confirmar la prueba, responde 401, sin escribir, sin auditar y sin archivos',
      async ({ indice, cambio, estado, variante }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const { x, cookie } = await nuevoActor(peticion.rol);
        const p = await preparar(esc);
        const antes = await instantaneaSinActor(ctx, esc, x.id);
        const versionAntes = (await leerUsuario(esc.e.A.id, x.id))?.version_token ?? 0;

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: esc.e.A.id,
          actorId: x.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () =>
            variante === 'valida' ? peticion.valida(ctx, esc, cookie, p) : peticion.alterna(ctx, esc, cookie, p),
        });

        expect
          .soft(
            esperoElBloqueo,
            `${peticion.nombre}: la petición debía quedar esperando el bloqueo de la fila del actor`,
          )
          .toBe(true);
        expect
          .soft([resultado.status, codigoDe(resultado)], `${peticion.nombre}: ${resultado.texto.slice(0, 300)}`)
          .toEqual([401, 'NO_AUTENTICADO']);
        const fila = await leerUsuario(esc.e.A.id, x.id);
        expect(fila?.estado, 'X quedó como lo dejó la prueba').toBe(estado);
        expect(fila?.version_token, 'el que dejó la prueba').toBe(versionAntes + 1);
        expect(
          await instantaneaSinActor(ctx, esc, x.id),
          'ninguna fila, archivo ni auditoría cambia, en A ni en B',
        ).toBe(antes);
        expect(await leerAuditoriaDeAcademia(esc.e.A.id, peticion.accion), 'sin auditoría').toHaveLength(0);
      },
    );
  });

  describe('control: la prueba bloquea la fila sin cambiarla y hace ROLLBACK', () => {
    it.each(PETICIONES.map((peticion, indice) => ({ indice, nombre: peticion.nombre })))(
      'criterio 6 (control, $nombre): la petición válida espera el bloqueo de la fila del actor y, al liberarlo, tiene éxito y deja su auditoría',
      async ({ indice }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const { x, cookie } = await nuevoActor(peticion.rol);
        const p = await preparar(esc);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: esc.e.A.id,
          actorId: x.id,
          cambio: 'bloquear-sin-cambiar',
          liberar: 'ROLLBACK',
          enviar: () => peticion.valida(ctx, esc, cookie, p),
        });

        expect
          .soft(
            esperoElBloqueo,
            `${peticion.nombre} debía pasar por el bloqueo de la fila del actor (bloquearActorVigente)`,
          )
          .toBe(true);
        expect
          .soft(resultado.status, `${peticion.nombre}: ${resultado.texto.slice(0, 300)}`)
          .toBe(peticion.estadoDeExito);
        expect((await leerAuditoriaDeAcademia(esc.e.A.id, peticion.accion)).length).toBeGreaterThanOrEqual(1);
      },
    );

    it.each(PETICIONES.map((peticion, indice) => ({ indice, nombre: peticion.nombre })))(
      'criterio 6 (control, $nombre): sin carrera y con el actor vigente, la petición alterna responde su 404 o 409',
      async ({ indice }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const { cookie } = await nuevoActor(peticion.rol);
        const p = await preparar(esc);

        const respuesta = await peticion.alterna(ctx, esc, cookie, p);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual(peticion.alterno);
      },
    );
  });
});
