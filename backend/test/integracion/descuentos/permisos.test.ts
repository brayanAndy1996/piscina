// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cuerpo de la cotización manda `horario` (antes `claseIds`).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  codigoDe,
  cuerpoDescuento,
  type Escenario015,
  prepararEscenarioDe015,
  rutaDescuento,
  rutaDescuentoDeSolicitud,
  RUTA_DESCUENTOS,
  sembrarDescuento,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  cotizarRenovacion,
  crearAlumnoDeNoviembre,
  cuerpoCotizacionRenovacion,
  INSTANTES,
  registrarRenovacion,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import type { Objeto, SolicitudSembrada } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 3 (crítico, sección 2.1, RN-12, HU-10, D-29): cada ruta nueva para el rol que dice la matriz, con el orden de las respuestas sesión → academia → cambio obligatorio → permiso → cuerpo y parámetros → recurso. Sin sesión, o con solo la sesión del
// Superadmin, 401 `NO_AUTENTICADO`; con el cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que cualquier otra ruta de la academia (`ACADEMIA_SUSPENDIDA`). Además:
//   - `GET`, `POST /api/descuentos` y `PATCH /api/descuentos/{id}`: `@Permiso('CREAR_CODIGOS_DESCUENTO')`, solo `ADMIN` (DR-1); `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `PUT` y `DELETE /api/solicitudes/{id}/descuento`: `@Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')` (administrador y secretaria); `ENTRENADOR` y `ALUMNO`, 403.
// Un 401 o un 403 no escribe ni audita (instantánea de todas las tablas de A y de B). `MATRIZ_PERMISOS` no cambia.
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403, no 400 ni 404) y el cuerpo va antes que
// el recurso (quien sí tiene permiso, con un cuerpo inválido y un id que no existe, recibe 400, no 404); (3) el éxito de `PUT` y de `DELETE` se prueba con una solicitud cobrable y un código vigente (200); el de `PATCH`, con un cambio de la descripción; el
// de `POST`, con un código nuevo (201); (4) «la academia suspendida» se compara con `GET /api/mi-panel`: las dos responden 403 `ACADEMIA_SUSPENDIDA`.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

interface Recursos {
  codigo: CodigoSembrado;
  solicitud: SolicitudSembrada;
}

interface CasoDeRuta {
  nombre: string;
  metodo: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Qué recurso lleva la dirección: un código, una solicitud o ninguno. */
  recurso: 'codigo' | 'solicitud' | 'ninguno';
  ruta: (id: string) => string;
  cuerpo?: (r: Recursos) => Objeto;
  cuerpoInvalido?: Objeto;
  permitidos: readonly Rol[];
  exito: number;
}

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'GET /api/descuentos',
    metodo: 'GET',
    recurso: 'ninguno',
    ruta: () => RUTA_DESCUENTOS,
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'POST /api/descuentos',
    metodo: 'POST',
    recurso: 'ninguno',
    ruta: () => RUTA_DESCUENTOS,
    cuerpo: () => cuerpoDescuento(),
    cuerpoInvalido: { codigo: 'ab', tipo: 'GRATIS' },
    permitidos: ['admin'],
    exito: 201,
  },
  {
    nombre: 'PATCH /api/descuentos/{id}',
    metodo: 'PATCH',
    recurso: 'codigo',
    ruta: rutaDescuento,
    cuerpo: () => ({ descripcion: 'Promoción de verano' }),
    cuerpoInvalido: { usosMaximos: 0 },
    permitidos: ['admin'],
    exito: 200,
  },
  {
    nombre: 'PUT /api/solicitudes/{id}/descuento',
    metodo: 'PUT',
    recurso: 'solicitud',
    ruta: rutaDescuentoDeSolicitud,
    cuerpo: (r) => ({ codigo: r.codigo.codigo }),
    cuerpoInvalido: { codigo: 12 },
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'DELETE /api/solicitudes/{id}/descuento',
    metodo: 'DELETE',
    recurso: 'solicitud',
    ruta: rutaDescuentoDeSolicitud,
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas nuevas (criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let recursos: Recursos;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    recursos = {
      codigo: await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, { codigo: 'PERMISOS10' }),
      solicitud: await sembrarCobrable(esc.e),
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
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe.each(CASOS)('$nombre', (caso) => {
    const idReal = (): string => (caso.recurso === 'codigo' ? recursos.codigo.id : recursos.solicitud.solicitudId);
    // Un GET no puede llevar cuerpo (fetch lanza TypeError): su variante «inválida» manda un parámetro de consulta
    // que la ruta no admite; el resto de las rutas mandan el cuerpo inválido.
    const pedir = (cookie: string | undefined, ruta: string, invalido = false) =>
      caso.metodo === 'GET'
        ? ctx.http.enviar(
            caso.metodo,
            invalido ? `${ruta}${ruta.includes('?') ? '&' : '?'}filtroInexistente=1` : ruta,
            {
              cookie,
            },
          )
        : ctx.http.enviar(caso.metodo, ruta, {
            cookie,
            cuerpo: invalido ? (caso.cuerpoInvalido ?? { otraClave: 1 }) : caso.cuerpo?.(recursos),
          });
    const pedirComo = (rol: Rol, ruta: string, invalido = false) => pedir(cookieDe(rol), ruta, invalido);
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
      const respuesta = await pedirComo(rol, caso.ruta(caso.recurso === 'ninguno' ? '' : idReal()));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('cada rol sin permiso recibe 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir ni auditar', async () => {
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

      expect(await instantanea()).toEqual(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedir(undefined, caminos()[0] as string),
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_015), caminos()[0] as string),
        await pedir('aq_sesion=no-es-un-token', caminos()[0] as string),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toEqual(antes);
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
      expect(await instantanea()).toEqual(antes);
    });

    it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, igual que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await pedirComo(rol, caso.ruta(caso.recurso === 'ninguno' ? '' : idReal()));

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401), y una sesión con la versión nueva vuelve a entrar', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { version_token: 3 });
      const ruta = caso.ruta(caso.recurso === 'ninguno' ? '' : idReal());

      const antigua = await pedirComo(rol, ruta);
      const vigente = await pedir(
        cookieDeUsuario({ id: usuarioDe(rol), academiaId: A(), rol: ROL_DE_USUARIO[rol] }, AHORA_015, {}, 3),
        ruta,
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO y nada se escribe', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { estado: 'INACTIVO' });
      const antes = await instantanea();

      const respuesta = await pedirComo(rol, caso.ruta(caso.recurso === 'ninguno' ? '' : idReal()));

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(await instantanea()).toEqual(antes);
    });

    if (caso.cuerpo !== undefined) {
      it('quien tiene permiso y manda un cuerpo inválido a un recurso que no existe recibe 400 SOLICITUD_INVALIDA, no 404 (el cuerpo va antes que el recurso)', async () => {
        const rol = caso.permitidos[0] as Rol;
        const antes = await instantanea();

        const respuesta = await pedirComo(rol, caso.ruta(caso.recurso === 'ninguno' ? '' : randomUUID()), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toEqual(antes);
      });
    }
  });

  describe('los campos nuevos conservan el acceso de sus rutas', () => {
    it('la cotización y el registro de la renovación con codigoDescuento siguen pidiendo REGISTRAR_INSCRIPCION_Y_COBRO: el entrenador y el alumno reciben 403 SIN_PERMISO', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      await abrirCajaPara(esc, INSTANTES.viernes27);
      const cookies = en(ctx, esc, INSTANTES.viernes27);
      const antes = await instantanea();

      for (const cookie of [cookies.entrenador, cookies.alumno]) {
        const cotizacion = await cotizarRenovacion(
          ctx,
          cookie,
          alumno.alumnoId,
          cuerpoCotizacionRenovacion(seleccionDeDiciembre(esc), { codigoDescuento: 'PERMISOS10' }),
        );
        const registro = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookie, alumno.alumnoId, {
          total: '108.00',
          sobre: { codigoDescuento: 'PERMISOS10' },
        });

        expect([cotizacion.status, codigoDe(cotizacion)]).toEqual([403, 'SIN_PERMISO']);
        expect([registro.respuesta.status, codigoDe(registro.respuesta)]).toEqual([403, 'SIN_PERMISO']);
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('la cotización del formulario con codigoDescuento sigue siendo pública (sin sesión)', async () => {
      const cotizacion = await ctx.http.post('/api/a/academia-a/inscripcion/cotizacion', {
        planId: esc.e.plan.id,
        nivel: 'BASICO',
        horario: horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
        codigoDescuento: 'PERMISOS10',
      });

      expect(cotizacion.status, cotizacion.texto).toBe(200);
    });
  });

  describe('lo que no cambia con la 015', () => {
    it('el cobro en efectivo y la lista de solicitudes conservan sus permisos: la secretaria cobra una solicitud y el entrenador no', async () => {
      const entrenador = await ctx.http.post(rutaCobro(recursos.solicitud.solicitudId), cuerpoCobro('42.00'), {
        cookie: esc.cookies.entrenador,
      });
      const secretaria = await ctx.http.post(rutaCobro(recursos.solicitud.solicitudId), cuerpoCobro('42.00'), {
        cookie: esc.cookies.secretaria,
      });

      expect([entrenador.status, codigoDe(entrenador)]).toEqual([403, 'SIN_PERMISO']);
      expect(secretaria.status, secretaria.texto).toBe(201);
    });
  });
});
