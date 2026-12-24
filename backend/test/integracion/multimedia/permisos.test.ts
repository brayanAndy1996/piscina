// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 37 a 39; D-43 y P-4): la secretaria pasa a 200 en la lista, el archivo y la miniatura (sigue 403 en subir y borrar), y el alumno de otra clase deja de ser 404 para el entrenador; el 404 se comprueba con `CLIENTE` e `INACTIVO`.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDelAlmacen,
  cuerpoConsentimiento,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  type FotoSembrada,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
  rutaSubir,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { camposConError, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 3 (crítico, sección 2.1, HU-22, D-29): cada ruta nueva para el rol que dice la matriz, con el orden de las respuestas sesión → academia → cambio obligatorio → permiso → celda → cuerpo, cabeceras y parámetros → recurso. Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`; con
// el cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que `GET /api/mi-panel`. Además:
//   - `POST /api/multimedia/alumnos/{id}` y `DELETE /api/multimedia/{id}`: `ADMIN` (celda `TODO`) y `ENTRENADOR` (celda `CON_APROBACION` al subir); `SECRETARIA` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `GET /api/multimedia/alumnos/{id}`, `GET /api/multimedia/{id}/archivo` y `.../miniatura`: `ADMIN`, `SECRETARIA` (041b) y `ENTRENADOR`; `ALUMNO` (celda `PROPIO`), 403;
//   - `GET /api/mi-panel/multimedia`, `.../{id}/archivo` y `.../{id}/miniatura`: solo `ALUMNO`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403;
//   - `GET` y `POST /api/alumnos/{id}/consentimiento-imagen`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403.
// Un 401 o un 403 no escribe, no deja archivos ni auditoría, y en la subida no lee el cuerpo.
// Lecturas estrictas elegidas: los rechazos no escriben ni auditan nada (instantánea de todas las tablas de A y de B más los archivos del almacén); el rol se lee de la base en cada petición; el permiso y la celda van antes que el cuerpo, las cabeceras y el recurso (quien no tiene permiso recibe 403 con un cuerpo
// inválido o con el id de un recurso que no existe, no 400 ni 404) y el cuerpo y las cabeceras van antes que el recurso (quien sí tiene permiso, con un cuerpo o una cabecera inválidos y un id que no existe, recibe 400, no 404); «lo mismo que `GET /api/mi-panel`» es el mismo estado y el mismo cuerpo con la misma cookie;
// el éxito de `POST …/consentimiento-imagen` se prueba con un alumno sin consentimiento (201); el de `DELETE`, con una foto de E1 (204).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

interface Ids {
  alumnoId: string;
  sinImagenId: string;
  fotoId: string;
}

interface CasoDeRuta {
  nombre: string;
  metodo: 'GET' | 'POST' | 'DELETE';
  /** Qué recurso lleva la dirección: un alumno, un alumno sin consentimiento, una foto o ninguno. */
  recurso: 'alumno' | 'sinImagen' | 'foto' | 'ninguno';
  ruta: (id: string) => string;
  /** El cuerpo válido (ninguno en los `GET` y en el `DELETE`) y uno inválido (para probar que el permiso va antes que el cuerpo). */
  cuerpo?: () => unknown;
  cuerpoInvalido?: unknown;
  /** La subida lleva un cuerpo binario y una cabecera, no JSON. */
  subida?: boolean;
  permitidos: readonly Rol[];
  exito: number;
}

const PERSONAL: readonly Rol[] = ['admin', 'entrenador'];
/** La 041b (P-4): la secretaria también lee las fotos, pero no sube ni borra. */
const LECTORES: readonly Rol[] = ['admin', 'secretaria', 'entrenador'];

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'POST /api/multimedia/alumnos/{id}',
    metodo: 'POST',
    recurso: 'alumno',
    ruta: rutaSubir,
    subida: true,
    permitidos: PERSONAL,
    exito: 201,
  },
  {
    nombre: 'GET /api/multimedia/alumnos/{id}',
    metodo: 'GET',
    recurso: 'alumno',
    ruta: rutaLista,
    permitidos: LECTORES,
    exito: 200,
  },
  {
    nombre: 'GET /api/multimedia/{id}/archivo',
    metodo: 'GET',
    recurso: 'foto',
    ruta: rutaArchivo,
    permitidos: LECTORES,
    exito: 200,
  },
  {
    nombre: 'GET /api/multimedia/{id}/miniatura',
    metodo: 'GET',
    recurso: 'foto',
    ruta: rutaMiniatura,
    permitidos: LECTORES,
    exito: 200,
  },
  {
    nombre: 'DELETE /api/multimedia/{id}',
    metodo: 'DELETE',
    recurso: 'foto',
    ruta: rutaBorrar,
    cuerpoInvalido: { otraClave: 1 },
    permitidos: PERSONAL,
    exito: 204,
  },
  {
    nombre: 'GET /api/mi-panel/multimedia',
    metodo: 'GET',
    recurso: 'ninguno',
    ruta: () => RUTA_MI_GALERIA,
    permitidos: ['alumno'],
    exito: 200,
  },
  {
    nombre: 'GET /api/mi-panel/multimedia/{id}/archivo',
    metodo: 'GET',
    recurso: 'foto',
    ruta: rutaMiArchivo,
    permitidos: ['alumno'],
    exito: 200,
  },
  {
    nombre: 'GET /api/mi-panel/multimedia/{id}/miniatura',
    metodo: 'GET',
    recurso: 'foto',
    ruta: rutaMiMiniatura,
    permitidos: ['alumno'],
    exito: 200,
  },
  {
    nombre: 'GET /api/alumnos/{id}/consentimiento-imagen',
    metodo: 'GET',
    recurso: 'alumno',
    ruta: rutaConsentimiento,
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'POST /api/alumnos/{id}/consentimiento-imagen',
    metodo: 'POST',
    recurso: 'sinImagen',
    ruta: rutaConsentimiento,
    cuerpo: () => cuerpoConsentimiento(true),
    cuerpoInvalido: { aceptado: 'si' },
    permitidos: ['admin', 'secretaria'],
    exito: 201,
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas nuevas (criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let sinImagen: AlumnoDeAsistencia;
  let foto: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'PermisosFotosZq' });
    sinImagen = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      nombres: 'Sara',
      apellidos: 'SinImagenZq',
      imagen: 'ninguna',
    });
    await exigirFuncionalidadDe014(ctx);
    foto = await sembrarFoto(ctx, { academiaId: esc.e.A.id, alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string =>
    rol === 'alumno' ? alumno.cookie : rol === 'entrenador' ? sesiones.e1 : sesiones[rol];
  const usuarioDe = (rol: Rol): string =>
    rol === 'alumno'
      ? alumno.usuarioId
      : rol === 'entrenador'
        ? esc.E1.id
        : rol === 'admin'
          ? esc.e.adminA.id
          : esc.e.secretariaA.id;
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDelAlmacen(ctx.raiz),
  });

  describe.each(CASOS)('$nombre', (caso) => {
    const ids = (): Ids => ({ alumnoId: alumno.alumnoId, sinImagenId: sinImagen.alumnoId, fotoId: foto.id });
    const idReal = (): string =>
      caso.recurso === 'foto' ? ids().fotoId : caso.recurso === 'sinImagen' ? ids().sinImagenId : ids().alumnoId;
    const ruta = (id: string = idReal()) => caso.ruta(id);
    const pedirConCookie = (cookie: string | undefined, camino: string, invalido = false) =>
      caso.subida
        ? subirMultimedia(ctx, '', {
            cookie,
            ruta: camino,
            ...(invalido ? { cuerpo: Buffer.from('{"no":"es una imagen"}'), tipo: 'application/json' } : {}),
          })
        : pedirCrudo(ctx.app, caso.metodo, camino, {
            cookie,
            cuerpo: invalido ? caso.cuerpoInvalido : caso.cuerpo?.(),
          });
    const pedirComo = (rol: Rol, camino: string, invalido = false) => pedirConCookie(cookieDe(rol), camino, invalido);
    const CAMINOS_DE_PRUEBA = (): string[] =>
      caso.recurso === 'ninguno'
        ? [ruta(), `${ruta()}?alumnoId=${alumno.alumnoId}&usuarioId=${esc.E1.id}&academiaId=${esc.e.B.id}`]
        : [
            ruta(),
            ruta(randomUUID()),
            ruta('no-es-un-uuid'),
            `${ruta()}?alumnoId=${alumno.alumnoId}&usuarioId=${esc.E1.id}&academiaId=${esc.e.B.id}`,
          ];

    it.each(caso.permitidos)('el rol %s pasa el permiso y la celda: responde con el estado de éxito', async (rol) => {
      const respuesta = await pedirComo(rol, ruta());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('cada rol sin permiso recibe 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir, sin dejar archivos ni auditar', async () => {
      const sinPermiso = ROLES.filter((rol) => !caso.permitidos.includes(rol));
      const antes = await instantanea();

      for (const rol of sinPermiso) {
        for (const camino of CAMINOS_DE_PRUEBA()) {
          for (const invalido of [false, true]) {
            const respuesta = await pedirComo(rol, camino, invalido);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
            expect(respuesta.texto, 'ni un dato del alumno en el rechazo').not.toContain(alumno.dni);
            expect(respuesta.texto, 'ni su apellido').not.toContain('PermisosFotosZq');
          }
        }
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedirConCookie(undefined, ruta()),
        await pedirConCookie(cookieDeSesion(esc.e.superadmin, AHORA_012), ruta()),
        await pedirConCookie('aq_sesion=no-es-un-token', ruta()),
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
        for (const camino of CAMINOS_DE_PRUEBA()) {
          const respuesta = await pedirComo(rol, camino, true);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('con la academia suspendida responde lo mismo que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await pedirCrudo(ctx.app, 'GET', '/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await pedirComo(rol, ruta());

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401), y una sesión con la versión nueva vuelve a entrar', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { version_token: 3 });

      const antigua = await pedirComo(rol, ruta());
      const vigente = await pedirConCookie(
        cookieDeUsuario(
          {
            id: usuarioDe(rol),
            academiaId: A(),
            rol:
              rol === 'alumno'
                ? 'ALUMNO'
                : rol === 'entrenador'
                  ? 'ENTRENADOR'
                  : rol === 'admin'
                    ? 'ADMIN'
                    : 'SECRETARIA',
          },
          AHORA_012,
          {},
          3,
        ),
        ruta(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { estado: 'INACTIVO' });

      const respuesta = await pedirComo(rol, ruta());

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('el orden de las comprobaciones: permiso y celda → cuerpo y cabeceras → recurso', () => {
    it('DELETE con un cuerpo que no es vacío ni {}: E1 recibe 400 SOLICITUD_INVALIDA antes que el 404 de una foto que no existe; la secretaria, 403 antes que el cuerpo', async () => {
      const desconocida = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(randomUUID()), {
        cookie: sesiones.e1,
        cuerpo: { otraClave: 1 },
      });
      const real = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), {
        cookie: sesiones.e1,
        cuerpo: { otraClave: 1 },
      });
      const secretaria = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(randomUUID()), {
        cookie: sesiones.secretaria,
        cuerpo: { otraClave: 1 },
      });

      expect([desconocida.status, codigoDe(desconocida)], desconocida.texto.slice(0, 200)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect([real.status, codigoDe(real)], real.texto.slice(0, 200)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([secretaria.status, codigoDe(secretaria)]).toEqual([403, 'SIN_PERMISO']);
    });

    it('DELETE sin cuerpo o con {} no es un error de cuerpo: una foto que no existe es 404 NO_ENCONTRADO', async () => {
      for (const cuerpo of [undefined, {}]) {
        const respuesta = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(randomUUID()), {
          cookie: sesiones.e1,
          cuerpo,
        });

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([404, 'NO_ENCONTRADO']);
      }
    });

    it('POST del consentimiento: con un cuerpo inválido (aceptado no booleano, falta, o una clave de más) y un alumno que no existe, la secretaria recibe 400 con el campo, no 404', async () => {
      for (const cuerpo of [{ aceptado: 'si' }, {}, { aceptado: true, alumnoId: alumno.alumnoId }]) {
        const respuesta = await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(randomUUID()), {
          cookie: sesiones.secretaria,
          cuerpo,
        });

        expect(
          [respuesta.status, codigoDe(respuesta)],
          `${JSON.stringify(cuerpo)}: ${respuesta.texto.slice(0, 200)}`,
        ).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      const sinCampo = await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(randomUUID()), {
        cookie: sesiones.secretaria,
        cuerpo: { aceptado: 'si' },
      });
      expect(camposConError(sinCampo)).toContain('aceptado');
    });

    /** Un alumno `CLIENTE` y uno `INACTIVO`: los que el entrenador no ve (041b, criterio 38). */
    const noVisibles = async (): Promise<string[]> => {
      const ids: string[] = [];
      for (const estado of ['CLIENTE', 'INACTIVO'] as const) {
        const creado = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: estado });
        ids.push(creado.alumnoId);
      }
      return ids;
    };

    it('la subida: sin X-Clave-Idempotencia, con una que no es UUID o repetida, E1 recibe 400 SOLICITUD_INVALIDA con el campo antes que el 404 del alumno que no existe, no es visible o no es un UUID', async () => {
      for (const id of [randomUUID(), ...(await noVisibles()), 'no-es-un-uuid']) {
        for (const clave of [null, 'no-es-un-uuid', [randomUUID(), randomUUID()]] as const) {
          const respuesta = await subirMultimedia(ctx, id, { cookie: sesiones.e1, clave });

          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${id} ${JSON.stringify(clave)}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([400, 'SOLICITUD_INVALIDA']);
          expect(camposConError(respuesta)).toContain('X-Clave-Idempotencia');
        }
      }
    });

    it('con un cuerpo y una cabecera válidos, un alumno que no existe, no es visible o no es un UUID es 404 NO_ENCONTRADO (subida, lista, consentimiento y los archivos de una foto ajena)', async () => {
      for (const id of [randomUUID(), 'no-es-un-uuid', ...(await noVisibles())]) {
        const respuestas = [
          await subirMultimedia(ctx, id, { cookie: sesiones.e1 }),
          await pedirCrudo(ctx.app, 'GET', rutaLista(id), { cookie: sesiones.e1 }),
        ];
        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
      for (const id of [randomUUID(), 'no-es-un-uuid']) {
        const respuestas = [
          await pedirCrudo(ctx.app, 'GET', rutaConsentimiento(id), { cookie: sesiones.secretaria }),
          await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(id), {
            cookie: sesiones.secretaria,
            cuerpo: cuerpoConsentimiento(true),
          }),
          await pedirCrudo(ctx.app, 'GET', rutaArchivo(id), { cookie: sesiones.admin }),
          await pedirCrudo(ctx.app, 'GET', rutaMiniatura(id), { cookie: sesiones.admin }),
          await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(id), { cookie: sesiones.admin }),
          await pedirCrudo(ctx.app, 'GET', rutaMiArchivo(id), { cookie: alumno.cookie }),
        ];
        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
    });

    it('041b, criterio 39: un alumno de otra clase es visible para E1: la subida responde 201 y la lista 200', async () => {
      const deOtroEntrenador = await crearAlumnoDe014(esc, { claseIds: [esc.c2.id] });

      const subida = await subirMultimedia(ctx, deOtroEntrenador.alumnoId, { cookie: sesiones.e1 });
      const lista = await pedirCrudo(ctx.app, 'GET', rutaLista(deOtroEntrenador.alumnoId), { cookie: sesiones.e1 });

      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
      expect(lista.status, lista.texto.slice(0, 200)).toBe(200);
    });

    it('la sesión va antes que todo: una cookie de un usuario que ya no existe recibe 401 aunque la academia esté suspendida', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      for (const caso of CASOS) {
        const respuesta = caso.subida
          ? await subirMultimedia(ctx, alumno.alumnoId, { cookie: 'aq_sesion=no-es-un-token' })
          : await pedirCrudo(ctx.app, caso.metodo, caso.ruta(caso.recurso === 'foto' ? foto.id : alumno.alumnoId), {
              cookie: 'aq_sesion=no-es-un-token',
              cuerpo: caso.cuerpo === undefined ? undefined : caso.cuerpo(),
            });

        expect([respuesta.status, codigoDe(respuesta)], caso.nombre).toEqual([401, 'NO_AUTENTICADO']);
      }
    });
  });
});
