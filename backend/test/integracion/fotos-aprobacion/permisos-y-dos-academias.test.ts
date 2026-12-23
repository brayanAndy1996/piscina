// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  archivosDelAlmacen,
  exigirFuncionalidadDe041b,
  multimediaDe,
  rutaAprobarFoto,
  rutaRechazarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, filaDeFoto, fotoDeE1 } from '../../utilidades/fotos-041b';
import { RUTA_APROBACIONES } from '../../utilidades/propuestas-041';
import { permisoDeLaRuta } from '../../utilidades/propuestas-041-d';

// Criterios 37 y 41 de la 041b (crítico, sección 2.1, D-29, D-23): las resoluciones de fotos piden `APROBAR_PROPUESTAS` (`ADMIN` y `SECRETARIA`; `ENTRENADOR`, también el autor, y `ALUMNO`, 403; sin sesión o con la del Superadmin, 401), en el orden permiso → cuerpo → recurso; la secretaria no sube (403 sin leer el cuerpo) y la academia B no toca nada de A.
// La matriz (`VER_MULTIMEDIA` y `SUBIR_MULTIMEDIA`) la prueba `packages/contratos/src/permisos.test.ts`.

const MOTIVO = 'La foto sale movida';

describe('permisos y dos academias de las fotos con aprobación (criterios 37 y 41 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirFuncionalidadDe041b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const B = () => e.esc.e.B.id;
  const pedir = (ruta: string, cookie: string | undefined, cuerpo: unknown) =>
    pedirCrudo(ctx.app, 'POST', ruta, { cookie, cuerpo });
  const rutas = (id: string): [string, unknown][] => [
    [rutaAprobarFoto(id), {}],
    [rutaRechazarFoto(id), { motivo: MOTIVO }],
  ];
  const instantanea = () => instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B]);
  const deB = () => ({ academiaId: B(), alumnoId: e.xB.alumnoId, subidoPor: e.EB.id });

  describe('quién resuelve', () => {
    it('las dos rutas declaran APROBAR_PROPUESTAS', () => {
      expect(permisoDeLaRuta(ctx.app, 'POST', '/api/aprobaciones/fotos/:p/aprobacion')).toBe('APROBAR_PROPUESTAS');
      expect(permisoDeLaRuta(ctx.app, 'POST', '/api/aprobaciones/fotos/:p/rechazo')).toBe('APROBAR_PROPUESTAS');
    });

    it('el entrenador (también el autor) y el alumno reciben 403 SIN_PERMISO, aunque el id o el cuerpo no sirvan, sin escribir', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
      const antes = await instantanea();

      for (const cookie of [e.sesiones.e1, e.sesiones.e2, e.x.cookie]) {
        for (const [ruta, cuerpo] of [
          ...rutas(foto.id),
          ...rutas('no-es-un-uuid'),
          [rutaAprobarFoto(foto.id), { estado: 'VISIBLE' }],
          [rutaRechazarFoto(foto.id), {}],
        ] as [string, unknown][]) {
          const respuesta = await pedir(ruta, cookie, cuerpo);
          expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('sin sesión y con la del superadministrador es 401 NO_AUTENTICADO, sin escribir', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
      const antes = await instantanea();

      for (const cookie of [undefined, e.sesiones.superadmin]) {
        for (const [ruta, cuerpo] of rutas(foto.id)) {
          const respuesta = await pedir(ruta, cookie, cuerpo);
          expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([401, 'NO_AUTENTICADO']);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('el administrador y la secretaria sí resuelven', async () => {
      const una = await fotoDeE1(ctx, e, 'PENDIENTE');
      const otra = await fotoDeE1(ctx, e, 'PENDIENTE');

      expect((await pedir(rutaAprobarFoto(una.id), e.sesiones.admin, {})).status).toBe(200);
      expect((await pedir(rutaRechazarFoto(otra.id), e.sesiones.secretaria, { motivo: MOTIVO })).status).toBe(200);
    });
  });

  describe('la secretaria ve pero no sube (criterio 37)', () => {
    it('subir es 403 sin leer el cuerpo (declarado de 10 MB o de otro tipo), sin filas ni archivos', async () => {
      for (const opciones of [{ largoDeclarado: 10_000_000, plazoMs: 5_000 }, { tipo: 'image/gif' }]) {
        const respuesta = await subirMultimedia(ctx, e.x.alumnoId, { cookie: e.sesiones.secretaria, ...opciones });

        expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      }
      expect(await multimediaDe(A(), e.x.alumnoId)).toEqual([]);
      expect(archivosDelAlmacen(ctx.raiz)).toEqual([]);
    });
  });

  describe('la academia B (criterio 41, D-23)', () => {
    it('el administrador y la secretaria de B no resuelven las pendientes de A, ni los de A las de B: 404 idéntico al de un id que no existe, sin escribir', async () => {
      const deA = await fotoDeE1(ctx, e, 'PENDIENTE');
      const delaB = await fotoDeE1(ctx, e, 'PENDIENTE', deB());
      const antes = await instantanea();

      for (const [cookie, id] of [
        [e.sesiones.adminB, deA.id],
        [e.sesiones.secretariaB, deA.id],
        [e.sesiones.admin, delaB.id],
        [e.sesiones.secretaria, delaB.id],
      ] as const) {
        const inexistentes = rutas(randomUUID());
        for (const [indice, [ruta, cuerpo]] of rutas(id).entries()) {
          const respuesta = await pedir(ruta, cookie, cuerpo);
          const referencia = await pedir(inexistentes[indice]![0], cookie, cuerpo);
          expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([404, 'NO_ENCONTRADO']);
          expect(respuesta.texto, ruta).toBe(referencia.texto);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('cada bandeja trae solo lo suyo y B puede aprobar la suya sin cambiar nada de A', async () => {
      const deA = await fotoDeE1(ctx, e, 'PENDIENTE');
      const delaB = await fotoDeE1(ctx, e, 'PENDIENTE', deB());
      const idsDeBandeja = async (cookie: string) => {
        const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_APROBACIONES, { cookie });
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        return (respuesta.body as unknown as { pendientes: { id: string }[] }).pendientes.map((p) => p.id);
      };
      expect(await idsDeBandeja(e.sesiones.secretaria)).toEqual([deA.id]);
      expect(await idsDeBandeja(e.sesiones.secretariaB)).toEqual([delaB.id]);

      expect((await pedir(rutaAprobarFoto(delaB.id), e.sesiones.adminB, {})).status).toBe(200);

      expect((await filaDeFoto(B(), delaB.id)).estado).toBe('VISIBLE');
      expect((await filaDeFoto(A(), deA.id)).estado).toBe('PENDIENTE');
      expect(await idsDeBandeja(e.sesiones.secretaria)).toEqual([deA.id]);
    });
  });
});
