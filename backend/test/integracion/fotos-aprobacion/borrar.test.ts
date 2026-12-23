// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  archivosDeMultimedia,
  type EstadoFoto,
  existeClave,
  exigirModeloDe041b,
  type FotoSembrada,
  rutaBorrar,
  sembrarFotosDelMes,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, filaDeFoto, fotoDeE1 } from '../../utilidades/fotos-041b';

// Criterio 44 de la 041b (crítico): el administrador borra cualquier `VISIBLE` o `PENDIENTE`; el entrenador, las que subió él, en los dos estados y sin aprobación, mientras el alumno sea visible (014 DR-4). La de otro, 404. Audita como hoy (`MULTIMEDIA_ELIMINADA`), con el estado anterior.
// Lecturas elegidas: el alumno X no es de las clases de E1; la `RECHAZADA` (sin imagen, queda como registro) no se borra ni la del autor: 404, como lo demás que no se puede borrar; la secretaria no borra (403, criterio 37).

describe('borrar una foto pendiente o visible (criterio 44 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirModeloDe041b();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const borrar = (id: string, cookie: string) => pedirCrudo(ctx.app, 'DELETE', rutaBorrar(id), { cookie });
  const archivos = () => archivosDeMultimedia(ctx.raiz, A(), e.x.alumnoId);
  const borradas = () => leerAuditoriaDeAcademia(A(), 'MULTIMEDIA_ELIMINADA');
  const sinSusArchivos = (foto: FotoSembrada) =>
    vi.waitFor(
      async () => {
        expect(existeClave(ctx.raiz, foto.archivoClave) || existeClave(ctx.raiz, foto.miniaturaClave)).toBe(false);
        expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).not.toBeNull();
      },
      { timeout: 3000, interval: 25 },
    );

  async function esperarBorrada(foto: FotoSembrada, cookie: string, actorId: string, antes: string): Promise<void> {
    const respuesta = await borrar(foto.id, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(204);
    expect(await filaDeFoto(A(), foto.id)).toMatchObject({ estado: 'ELIMINADA', eliminada_por: actorId });
    await sinSusArchivos(foto);
    const filas = await borradas();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ actor_tipo: 'USUARIO', actor_id: actorId });
    expect(filas[0]?.datos_antes).toMatchObject({ estado: antes, alumnoId: e.x.alumnoId });
    expect(filas[0]?.datos_despues).toMatchObject({ estado: 'ELIMINADA' });
  }

  it.each(['PENDIENTE', 'VISIBLE'] as const)(
    'el autor borra la suya %s de un alumno que no es de sus clases, sin aprobación, con su estado anterior en la auditoría',
    async (estado) => {
      const foto = await fotoDeE1(ctx, e, estado);

      await esperarBorrada(foto, e.sesiones.e1, e.esc.E1.id, estado);
    },
  );

  it.each(['PENDIENTE', 'VISIBLE'] as const)('el administrador borra la %s de cualquier autor', async (estado) => {
    const foto = await fotoDeE1(ctx, e, estado);

    await esperarBorrada(foto, e.sesiones.admin, e.esc.e.adminA.id, estado);
  });

  it('borrarla una segunda vez es 404 sin escribir', async () => {
    const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
    await borrar(foto.id, e.sesiones.e1);
    await sinSusArchivos(foto);
    const antes = await instantaneaDeTodasLasTablas([e.esc.e.A]);

    const respuesta = await borrar(foto.id, e.sesiones.e1);

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    expect(await instantaneaDeTodasLasTablas([e.esc.e.A])).toEqual(antes);
  });

  describe('lo que no se puede borrar es el mismo 404 y no escribe', () => {
    async function noSeBorra(foto: FotoSembrada, cookie: string, quien: string): Promise<void> {
      const referencia = await borrar(randomUUID(), cookie);
      const antes = {
        tablas: await instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B]),
        archivos: archivos().sort(),
      };

      const respuesta = await borrar(foto.id, cookie);

      expect([respuesta.status, codigoDe(respuesta)], `${quien}: ${respuesta.texto.slice(0, 200)}`).toEqual([
        404,
        'NO_ENCONTRADO',
      ]);
      expect(respuesta.texto, quien).toBe(referencia.texto);
      expect(await instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B]), quien).toEqual(antes.tablas);
      expect(archivos().sort(), quien).toEqual(antes.archivos);
    }

    it.each(['PENDIENTE', 'VISIBLE'] as const)(
      'otro entrenador (aunque tenga al alumno en su clase) y la academia B no borran la %s de E1',
      async (estado) => {
        const foto = await fotoDeE1(ctx, e, estado);

        await noSeBorra(foto, e.sesiones.e2, 'E2');
        await noSeBorra(foto, e.sesiones.e3, 'E3');
        await noSeBorra(foto, e.sesiones.adminB, 'administrador de B');
        await noSeBorra(foto, e.sesiones.eb, 'entrenador de B');
      },
    );

    it.each(['RECHAZADA', 'ELIMINADA', 'SUBIENDO', 'DESCARTADA'] as const)(
      'una %s no la borra ni el autor ni el administrador',
      async (estado: EstadoFoto) => {
        const foto = await fotoDeE1(ctx, e, estado);

        await noSeBorra(foto, e.sesiones.e1, 'E1');
        await noSeBorra(foto, e.sesiones.admin, 'administrador');
      },
    );

    it('con el alumno INACTIVO el autor no borra su pendiente; el administrador sí', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
      await cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' });

      await noSeBorra(foto, e.sesiones.e1, 'E1');
      await esperarBorrada(foto, e.sesiones.admin, e.esc.e.adminA.id, 'PENDIENTE');
    });
  });

  it('la secretaria y el alumno reciben 403 sin escribir', async () => {
    const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
    const antes = await instantaneaDeTodasLasTablas([e.esc.e.A]);

    for (const cookie of [e.sesiones.secretaria, e.x.cookie]) {
      const respuesta = await borrar(foto.id, cookie);
      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    }
    expect(await instantaneaDeTodasLasTablas([e.esc.e.A])).toEqual(antes);
  });

  it('borrar una pendiente libera su lugar en el límite del mes', async () => {
    await sembrarFotosDelMes(ctx, { academiaId: A(), alumnoId: e.x.alumnoId, subidoPor: e.esc.E2.id }, 19, {
      estado: 'PENDIENTE',
    });
    const foto = await fotoDeE1(ctx, e, 'PENDIENTE', { conArchivos: false });
    const lleno = await subirMultimedia(ctx, e.x.alumnoId, { cookie: e.sesiones.e1 });
    expect([lleno.status, codigoDe(lleno)]).toEqual([409, 'LIMITE_DE_MULTIMEDIA']);

    expect((await borrar(foto.id, e.sesiones.e1)).status).toBe(204);

    expect((await subirMultimedia(ctx, e.x.alumnoId, { cookie: e.sesiones.e1 })).status).toBe(201);
  });
});
