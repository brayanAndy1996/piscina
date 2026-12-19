// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el administrador abre su caja de hoy (cada persona cobra con la suya) para que el éxito del cobro de una clase particular sea 201. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_016,
  type ClaseSembrada,
  codigoDe,
  cuerpoAlta,
  cuerpoCancelacion,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  datosDeComprobanteDeClase,
  type Escenario016,
  instantaneaCompleta,
  type PersonaSembrada,
  prepararEscenarioDe016,
  rutaAutorizacion,
  rutaCancelacion,
  rutaClase,
  rutaComprobanteDeClase,
  RUTA_CLASES,
  rutaPagoEfectivoDeClase,
  rutaReprogramacion,
  RUTA_PERSONAS,
  RUTA_POR_COBRAR,
  sembrarClase,
  sembrarPersona,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 4 (crítico, sección 2.1, RN-13, D-29): cada ruta nueva para el rol que dice la matriz, con el orden de las respuestas sesión → academia → cambio obligatorio → permiso → cuerpo y parámetros → recurso. Sin sesión, o con solo la sesión del Superadmin, 401 `NO_AUTENTICADO`; con el
// cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que cualquier otra ruta de la academia (`ACADEMIA_SUSPENDIDA`). Además:
//   - `POST /api/clases-particulares/personas`, `GET /api/clases-particulares`, `POST /api/clases-particulares`, `PATCH /api/clases-particulares/{id}` y `POST …/{id}/autorizacion`, `…/reprogramacion` y `…/cancelacion`: `@Permiso('AUTORIZAR_CLASES_PARTICULARES')`, solo `ADMIN`; `SECRETARIA`,
//     `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `GET /api/clases-particulares/por-cobrar`, `POST …/{id}/pago-efectivo` y `PUT …/{id}/comprobante`: `@Permiso('COBRAR_CLASE_PARTICULAR')`, `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403.
// Un 401 o un 403 no escribe ni audita. `MATRIZ_PERMISOS` no cambia (las dos filas ya existen). Los inventarios de escrituras del alumno y del entrenador no cambian: con sus sesiones, las escrituras nuevas responden 403. `/clases-particulares` va en `PREFIJOS_SIN_HEAD` (HEAD, 404).
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403, no 400 ni 404) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo
// inválido y un id que no existe, recibe 400, no 404); (3) el éxito de cada ruta se prueba con una clase en el estado que la admite (`CREADA` para editar, autorizar y cancelar; `AUTORIZADA` para reprogramar y cobrar) y la caja de hoy abierta; (4) en `PUT …/comprobante` el «cuerpo inválido» es la cabecera
// `X-Pago-Datos` (`{}`); (5) «la academia suspendida» se compara con `GET /api/mi-panel`: las dos responden 403 `ACADEMIA_SUSPENDIDA`; (6) un `GET` no lleva cuerpo: su variante inválida manda un parámetro mal escrito (`desde` que no es una fecha).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

interface Recursos {
  persona: PersonaSembrada;
  creada: ClaseSembrada;
  autorizada: ClaseSembrada;
}

interface CasoDeRuta {
  nombre: string;
  /** Qué clase lleva la dirección: una `CREADA`, una `AUTORIZADA` o ninguna. */
  recurso: 'creada' | 'autorizada' | 'ninguno';
  ruta: (id: string) => string;
  /** Envía la petición a `ruta` con la sesión `cookie`; `invalido` manda un cuerpo (o parámetros) inválido. */
  enviar: (
    ctx: AppCarnet,
    esc: Escenario016,
    r: Recursos,
    cookie: string | undefined,
    ruta: string,
    invalido: boolean,
  ) => Promise<RespuestaApi>;
  permitidos: readonly Rol[];
  exito: number;
}

const json =
  (
    metodo: 'GET' | 'POST' | 'PATCH',
    valido: (esc: Escenario016, r: Recursos) => Objeto | undefined,
    invalido: Objeto,
  ): CasoDeRuta['enviar'] =>
  (ctx, esc, r, cookie, ruta, esInvalido) =>
    metodo === 'GET'
      ? ctx.http.enviar('GET', esInvalido ? `${ruta}${ruta.includes('?') ? '&' : '?'}desde=no-es-una-fecha` : ruta, {
          cookie,
        })
      : ctx.http.enviar(metodo, ruta, { cookie, cuerpo: esInvalido ? invalido : valido(esc, r) });

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'POST /api/clases-particulares/personas',
    recurso: 'ninguno',
    ruta: () => RUTA_PERSONAS,
    enviar: json('POST', () => ({ texto: 'Mendoza' }), { texto: 12 }),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'GET /api/clases-particulares',
    recurso: 'ninguno',
    ruta: () => RUTA_CLASES,
    enviar: json('GET', () => undefined, {}),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'POST /api/clases-particulares',
    recurso: 'ninguno',
    ruta: () => RUTA_CLASES,
    // A las 12:00: la CREADA del escenario ocupa 10:00-11:00 y la AUTORIZADA 15:00-16:00, así que no hay choque (DR-5).
    enviar: json('POST', (esc, r) => cuerpoAlta(r.persona.id, esc.e.entrenadorA.id, { horaInicio: '12:00' }), {
      fecha: 'ayer',
      precio: '0',
    }),
    permitidos: ['admin'],
    exito: 201,
  },
  {
    nombre: 'PATCH /api/clases-particulares/{id}',
    recurso: 'creada',
    ruta: rutaClase,
    enviar: json('PATCH', () => ({ precio: '60' }), { precio: '0' }),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/autorizacion',
    recurso: 'creada',
    ruta: rutaAutorizacion,
    enviar: json('POST', () => ({}), { precio: '1' }),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/reprogramacion',
    recurso: 'autorizada',
    ruta: rutaReprogramacion,
    enviar: json('POST', (esc) => cuerpoReprogramacion(esc.e.entrenadorA.id), { motivo: 'no' }),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/cancelacion',
    recurso: 'creada',
    ruta: rutaCancelacion,
    enviar: json('POST', () => cuerpoCancelacion(), { motivo: 'no' }),
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'GET /api/clases-particulares/por-cobrar',
    recurso: 'ninguno',
    ruta: () => RUTA_POR_COBRAR,
    enviar: json('GET', () => undefined, {}),
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'POST /api/clases-particulares/{id}/pago-efectivo',
    recurso: 'autorizada',
    ruta: rutaPagoEfectivoDeClase,
    enviar: json('POST', () => cuerpoCobroDeClase('50'), { montoMostrado: 'x' }),
    permitidos: ['admin', 'secretaria'],
    exito: 201,
  },
  {
    nombre: 'PUT /api/clases-particulares/{id}/comprobante',
    recurso: 'autorizada',
    ruta: rutaComprobanteDeClase,
    enviar: (ctx, _esc, _r, cookie, ruta, invalido) =>
      subirComprobanteDeClase(ctx, '', { cookie, ruta, datos: invalido ? '{}' : datosDeComprobanteDeClase() }),
    permitidos: ['admin', 'secretaria'],
    exito: 201,
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas nuevas (criterio 4)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let recursos: Recursos;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    // Cada persona cobra con su caja (030): el administrador abre la suya, además de la de la secretaria de la escena.
    await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, { monto_inicial: '100.00' });
    const persona = await sembrarPersona(esc.e.A.id);
    recursos = {
      persona,
      creada: await sembrarClase(esc, { estado: 'CREADA' }),
      autorizada: await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '15:00' }),
    };
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string => esc.cookies[rol];
  const usuarioDe = (rol: Rol): string =>
    ({ admin: esc.e.adminA, secretaria: esc.e.secretariaA, entrenador: esc.e.entrenadorA, alumno: esc.e.alumnoA })[rol]
      .id;
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe.each(CASOS)('$nombre', (caso) => {
    const idReal = (): string => (caso.recurso === 'creada' ? recursos.creada.id : recursos.autorizada.id);
    const pedir = (cookie: string | undefined, ruta: string, invalido = false) =>
      caso.enviar(ctx, esc, recursos, cookie, ruta, invalido);
    const pedirComo = (rol: Rol, ruta: string, invalido = false) => pedir(cookieDe(rol), ruta, invalido);
    const rutaDelCaso = () => caso.ruta(caso.recurso === 'ninguno' ? '' : idReal());
    const caminos = (): string[] =>
      caso.recurso === 'ninguno'
        ? [caso.ruta(''), `${caso.ruta('')}?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminA.id}`]
        : [
            caso.ruta(idReal()),
            caso.ruta(randomUUID()),
            caso.ruta('no-es-un-uuid'),
            `${caso.ruta(idReal())}?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminA.id}`,
          ];

    it.each(caso.permitidos)('el rol %s pasa el permiso: responde con el estado de éxito', async (rol) => {
      const respuesta = await pedirComo(rol, rutaDelCaso());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('cada rol sin permiso recibe 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir ni auditar ni guardar archivos', async () => {
      const sinPermiso = ROLES.filter((rol) => !caso.permitidos.includes(rol));
      const antes = await instantanea();

      for (const rol of sinPermiso) {
        for (const camino of caminos()) {
          for (const invalido of [false, true]) {
            const respuesta = await pedirComo(rol, camino, invalido);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
          }
        }
      }

      expect(await instantanea()).toBe(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedir(undefined, caminos()[0] as string),
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_016), caminos()[0] as string),
        await pedir('aq_sesion=no-es-un-token', caminos()[0] as string),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles, y nada se escribe', async () => {
      for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
      const antes = await instantanea();

      for (const rol of ROLES) {
        for (const camino of caminos()) {
          const respuesta = await pedirComo(rol, camino, true);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, igual que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await pedirComo(rol, rutaDelCaso());

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401), y una sesión con la versión nueva vuelve a entrar', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { version_token: 3 });

      const antigua = await pedirComo(rol, rutaDelCaso());
      const vigente = await pedir(
        cookieDeUsuario({ id: usuarioDe(rol), academiaId: A(), rol: ROL_DE_USUARIO[rol] }, AHORA_016, {}, 3),
        rutaDelCaso(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO y nada se escribe', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { estado: 'INACTIVO' });
      const antes = await instantanea();

      const respuesta = await pedirComo(rol, rutaDelCaso());

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(await instantanea()).toBe(antes);
    });

    if (caso.recurso !== 'ninguno') {
      it('quien tiene permiso y manda un cuerpo inválido a un recurso que no existe recibe 400 SOLICITUD_INVALIDA, no 404 (el cuerpo va antes que el recurso), y nada se escribe', async () => {
        const rol = caso.permitidos[0] as Rol;
        const antes = await instantanea();

        const respuesta = await pedirComo(rol, caso.ruta(randomUUID()), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toBe(antes);
      });
    } else if (caso.nombre === 'GET /api/clases-particulares') {
      it('quien tiene permiso y manda un parámetro inválido recibe 400 SOLICITUD_INVALIDA, y nada se escribe', async () => {
        const rol = caso.permitidos[0] as Rol;
        const antes = await instantanea();

        const respuesta = await pedirComo(rol, rutaDelCaso(), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toBe(antes);
      });
    }
  });

  describe('HEAD y lo que no cambia', () => {
    it('HEAD sobre /api/clases-particulares y lo que cuelga de él responde 404 con la sesión del administrador (/clases-particulares está en PREFIJOS_SIN_HEAD) y 401 sin sesión', async () => {
      const rutas = [
        RUTA_CLASES,
        RUTA_POR_COBRAR,
        rutaClase(recursos.creada.id),
        rutaComprobanteDeClase(recursos.autorizada.id),
      ];

      // Con sesión el prefijo está en PREFIJOS_SIN_HEAD (404); sin sesión el guard de autenticación va antes (401), como en la 007b.
      for (const [cookie, esperado] of [
        [esc.cookies.admin, 404],
        [undefined, 401],
      ] as const) {
        for (const ruta of rutas) {
          const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie });

          expect(respuesta.status, `HEAD ${ruta}`).toBe(esperado);
        }
      }
    });

    it('la bandeja, la aprobación, el rechazo, el comprobante y el ticket de siempre conservan su permiso: el entrenador y el alumno reciben 403', async () => {
      for (const cookie of [esc.cookies.entrenador, esc.cookies.alumno]) {
        for (const [metodo, ruta, cuerpo] of [
          ['GET', '/api/pagos/pendientes', undefined],
          ['POST', `/api/pagos/${randomUUID()}/aprobacion`, {}],
          ['POST', `/api/pagos/${randomUUID()}/rechazo`, { motivo: 'La imagen no se lee' }],
          ['GET', `/api/pagos/${randomUUID()}/ticket`, undefined],
        ] as const) {
          const respuesta = await ctx.http.enviar(metodo, ruta, { cookie, cuerpo });

          expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}`).toEqual([403, 'SIN_PERMISO']);
        }
      }
    });
  });
});
