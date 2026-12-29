// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012 } from '../../utilidades/escenario-entrenador';
import { crearRecomendacionPendiente } from '../../utilidades/escenario-evaluaciones';
import {
  archivosDeMultimedia,
  ejecutarLimpieza,
  existeClave,
  exigirFuncionalidadDe041b,
  galeriaDe,
  idsDe,
  RUTA_MI_GALERIA,
  rutaAprobarFoto,
  rutaBorrar,
  rutaMiArchivo,
  rutaRechazarFoto,
  sembrarConsentimientoImagen,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { type Escenario041b, escenario041b, filaDeFoto, fotoDeE1 } from '../../utilidades/fotos-041b';
import { conRetencion } from '../../utilidades/inscripciones';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';
import {
  insertarComentario,
  insertarPropuestaEvaluacion,
  rutaAprobacionDe,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';
import { actualizarUsuario } from '../../utilidades/usuarios';

// Criterios 41 y 42 de la 041b (crítico, D-43, RNF-05, Ley 29733), con las reglas 23 a 25 de la 041a.
// 41. `POST /api/aprobaciones/fotos/{id}/aprobacion`: `PENDIENTE` → `VISIBLE`, desde ahí la ve la familia. Con el alumno bloqueado vuelve a mirar el consentimiento: sin él, 409 `SIN_CONSENTIMIENTO_DE_IMAGEN`. Toda resolución de algo no `PENDIENTE` es 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`; una que el entrenador borró antes, `ELIMINADA`;
//     una `SUBIENDO` o `DESCARTADA`, un id que no es UUID, que no existe, de B o de otro tipo, 404; con el alumno `INACTIVO`, aprobar es 409 `ALUMNO_INACTIVO` y rechazar se puede; dos a la vez, exactamente una gana, con una sola auditoría (`MULTIMEDIA_APROBADA` y `MULTIMEDIA_RECHAZADA`: actor, IP, ids del alumno y del entrenador, estado antes y después y motivo en su columna).
// 42. `/rechazo` con motivo: `RECHAZADA`, y después de confirmar se borran la foto y la miniatura; si el almacén falla, la respuesta no cambia y la tarea de limpieza lo reintenta. Queda la fila con el motivo.
// Lecturas elegidas (la spec no precisa la forma): la resolución responde 200 `{ id, estado }` con el estado de la foto, `VISIBLE` o `RECHAZADA` (como `detalles.estado` del 409, que la spec da como `ELIMINADA`); el `estado` de la auditoría es `PENDIENTE` antes y `VISIBLE` o `RECHAZADA` después; el motivo es el de la columna `motivo`; el borrado de los archivos se espera hasta 3 segundos y después se anota `archivos_borrados_en` (como el criterio 21 de la 014).

const MOTIVO = 'MotivoDeRecepcionParaLaFotoZq';
const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
type Respuesta = Awaited<ReturnType<typeof pedirCrudo>>;

describe('aprobar y rechazar una foto (criterios 41 y 42 de la 041b)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirFuncionalidadDe041b(ctx);
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    fallos.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const resolver = (ruta: string, cuerpo: unknown = {}, cookie: string = e.sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'POST', ruta, { cookie, cuerpo });
  const aprobar = (id: string, cookie?: string) => resolver(rutaAprobarFoto(id), {}, cookie);
  const rechazar = (id: string, cookie?: string, motivo = MOTIVO) => resolver(rutaRechazarFoto(id), { motivo }, cookie);
  const auditoria = async () =>
    (await leerAuditoriaDeAcademia(A())).filter((fila) =>
      ['MULTIMEDIA_APROBADA', 'MULTIMEDIA_RECHAZADA', 'MULTIMEDIA_ELIMINADA'].includes(fila.accion),
    );
  const instantanea = () => instantaneaDeTodasLasTablas([e.esc.e.A, e.esc.e.B]);
  const archivos = () => archivosDeMultimedia(ctx.raiz, A(), e.x.alumnoId);
  const galeria = async () => idsDe(galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: e.x.cookie })));
  const pendiente = () => fotoDeE1(ctx, e, 'PENDIENTE');

  function esperarYaResuelta(respuesta: Respuesta, estado: string, contexto = ''): void {
    expect([respuesta.status, codigoDe(respuesta)], `${contexto} ${respuesta.texto.slice(0, 300)}`).toEqual([
      409,
      'SOLICITUD_YA_RESUELTA',
    ]);
    expect((respuesta.body?.['detalles'] as { estado?: string } | undefined)?.estado, contexto).toBe(estado);
  }

  describe('aprobar', () => {
    it('la secretaria aprueba: 200 { id, estado VISIBLE }, con quién y cuándo, y la familia la ve desde ese momento', async () => {
      const foto = await pendiente();
      expect(await galeria(), 'control: antes la familia no la ve').toEqual([]);

      const respuesta = await aprobar(foto.id);

      expect([respuesta.status, respuesta.body], respuesta.texto.slice(0, 300)).toEqual([
        200,
        { id: foto.id, estado: 'VISIBLE' },
      ]);
      const fila = await filaDeFoto(A(), foto.id);
      expect(fila).toMatchObject({ estado: 'VISIBLE', resuelta_por: e.esc.e.secretariaA.id, motivo_rechazo: null });
      expect(fila.resuelta_en?.toISOString()).toBe(AHORA_012.toISOString());
      expect(await galeria()).toEqual([foto.id]);
      const servida = await ctx.http.get(rutaMiArchivo(foto.id), { cookie: e.x.cookie });
      expect(servida.status).toBe(200);
      expect(servida.cuerpo.equals(foto.bytes)).toBe(true);
      expect(existeClave(ctx.raiz, foto.archivoClave) && existeClave(ctx.raiz, foto.miniaturaClave)).toBe(true);
    });

    it('el administrador también aprueba, sin cuerpo', async () => {
      const foto = await pendiente();

      const respuesta = await pedirCrudo(ctx.app, 'POST', rutaAprobarFoto(foto.id), { cookie: e.sesiones.admin });

      expect([respuesta.status, respuesta.body]).toEqual([200, { id: foto.id, estado: 'VISIBLE' }]);
      expect((await filaDeFoto(A(), foto.id)).resuelta_por).toBe(e.esc.e.adminA.id);
    });

    it('con el autor ya desactivado se puede aprobar', async () => {
      const foto = await pendiente();
      await actualizarUsuario(A(), e.esc.E1.id, { estado: 'INACTIVO' });

      expect((await aprobar(foto.id)).status).toBe(200);
      expect((await filaDeFoto(A(), foto.id)).estado).toBe('VISIBLE');
    });

    it('escribe una sola entrada MULTIMEDIA_APROBADA con actor, IP, ids, estado antes y después, sin claves ni datos del alumno', async () => {
      const foto = await pendiente();

      await aprobar(foto.id);

      const filas = await auditoria();
      expect(filas.map((f) => f.accion)).toEqual(['MULTIMEDIA_APROBADA']);
      const [fila] = filas as [FilaAuditoria];
      expect(fila).toMatchObject({ actor_tipo: 'USUARIO', actor_id: e.esc.e.secretariaA.id });
      expect(fila.ip).toMatch(/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/);
      expect(fila.datos_antes).toMatchObject({ estado: 'PENDIENTE' });
      expect(fila.datos_despues).toMatchObject({ estado: 'VISIBLE' });
      expect(fila.motivo).toBeNull();
      const todo = JSON.stringify(fila);
      for (const id of [foto.id, e.x.alumnoId, e.esc.E1.id]) expect(todo).toContain(id);
      for (const prohibido of [foto.archivoClave, 'multimedia/foto-', 'Xiomara', 'FotoPropuestaZq', e.x.dni]) {
        expect(todo).not.toContain(prohibido);
      }
    });

    it('sin consentimiento de imagen es 409 SIN_CONSENTIMIENTO_DE_IMAGEN, sin escribir ni auditar; rechazar se puede', async () => {
      const foto = await pendiente();
      await sembrarConsentimientoImagen(e.x, {
        origen: 'RECEPCION',
        registradoPor: e.esc.e.secretariaA.id,
        aceptado: false,
        aceptadoEn: AHORA_012,
      });
      const antes = await instantanea();

      const respuesta = await aprobar(foto.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'SIN_CONSENTIMIENTO_DE_IMAGEN',
      ]);
      expect(await instantanea()).toEqual(antes);
      expect((await rechazar(foto.id)).status).toBe(200);
    });

    it('con el alumno INACTIVO, aprobar es 409 ALUMNO_INACTIVO sin escribir ni auditar, y rechazar es 200', async () => {
      const foto = await pendiente();
      await cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' });
      const antes = await instantanea();

      const respuesta = await aprobar(foto.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'ALUMNO_INACTIVO']);
      expect(await instantanea()).toEqual(antes);
      const rechazo = await rechazar(foto.id);
      expect([rechazo.status, rechazo.body]).toEqual([200, { id: foto.id, estado: 'RECHAZADA' }]);
      expect((await auditoria()).map((f) => f.accion)).toEqual(['MULTIMEDIA_RECHAZADA']);
    });
  });

  describe('rechazar (criterio 42)', () => {
    it('200 { id, estado RECHAZADA }: queda la fila con el motivo y quién, se borran los dos archivos y la familia nunca la ve', async () => {
      const foto = await pendiente();

      const respuesta = await rechazar(foto.id);

      expect([respuesta.status, respuesta.body], respuesta.texto.slice(0, 300)).toEqual([
        200,
        { id: foto.id, estado: 'RECHAZADA' },
      ]);
      await vi.waitFor(async () => expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).not.toBeNull(), {
        timeout: 3000,
        interval: 25,
      });
      expect(await filaDeFoto(A(), foto.id)).toMatchObject({
        estado: 'RECHAZADA',
        motivo_rechazo: MOTIVO,
        resuelta_por: e.esc.e.secretariaA.id,
        eliminada_en: null,
      });
      expect(archivos()).toEqual([]);
      expect(await galeria()).toEqual([]);
    });

    it('los archivos se borran después de confirmar: cuando el almacén recibe el borrado, la fila ya está RECHAZADA', async () => {
      const foto = await pendiente();
      const vistos: string[] = [];
      fallos.alBorrar = async () => {
        vistos.push((await filaDeFoto(A(), foto.id)).estado);
      };

      await rechazar(foto.id);

      await vi.waitFor(() => expect(vistos).toHaveLength(2), { timeout: 3000, interval: 25 });
      expect(vistos).toEqual(['RECHAZADA', 'RECHAZADA']);
    });

    it('escribe una sola entrada MULTIMEDIA_RECHAZADA con el motivo en su columna, sin claves', async () => {
      const foto = await pendiente();

      await rechazar(foto.id, e.sesiones.admin);

      const filas = await auditoria();
      expect(filas.map((f) => f.accion)).toEqual(['MULTIMEDIA_RECHAZADA']);
      const [fila] = filas as [FilaAuditoria];
      expect(fila).toMatchObject({ actor_tipo: 'USUARIO', actor_id: e.esc.e.adminA.id, motivo: MOTIVO });
      expect(fila.datos_antes).toMatchObject({ estado: 'PENDIENTE' });
      expect(fila.datos_despues).toMatchObject({ estado: 'RECHAZADA' });
      const todo = JSON.stringify(fila);
      for (const id of [foto.id, e.x.alumnoId, e.esc.E1.id]) expect(todo).toContain(id);
      expect(todo).not.toContain('multimedia/foto-');
    });

    it('si el almacén falla, la respuesta no cambia, la fila queda sin anotar y la tarea de limpieza lo reintenta', async () => {
      const foto = await pendiente();
      fallos.fallarBorrar = true;

      const respuesta = await rechazar(foto.id);

      expect([respuesta.status, respuesta.body], respuesta.texto.slice(0, 300)).toEqual([
        200,
        { id: foto.id, estado: 'RECHAZADA' },
      ]);
      await vi.waitFor(() => expect(fallos.llamadas.some((l) => l.operacion === 'borrar')).toBe(true), {
        timeout: 3000,
        interval: 25,
      });
      expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).toBeNull();
      expect(archivos()).toHaveLength(2);

      fallos.fallarBorrar = false;
      await ejecutarLimpieza(ctx, new Date(AHORA_012.getTime() + 60_000));

      expect(archivos()).toEqual([]);
      expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).not.toBeNull();
      expect((await filaDeFoto(A(), foto.id)).motivo_rechazo).toBe(MOTIVO);
    });

    it('un rechazo que no vale (409 ya resuelta) no borra ningún archivo', async () => {
      const foto = await fotoDeE1(ctx, e, 'VISIBLE');

      esperarYaResuelta(await rechazar(foto.id), 'VISIBLE');

      expect(fallos.llamadas.filter((l) => l.operacion === 'borrar')).toEqual([]);
      expect(archivos()).toHaveLength(2);
    });
  });

  describe('una sola vez', () => {
    it.each(['VISIBLE', 'RECHAZADA', 'ELIMINADA'] as const)(
      'una %s: aprobar y rechazar son 409 SOLICITUD_YA_RESUELTA con ese estado, sin escribir ni auditar',
      async (estado) => {
        const foto = await fotoDeE1(ctx, e, estado);
        const antes = await instantanea();

        esperarYaResuelta(await aprobar(foto.id), estado, 'aprobar');
        esperarYaResuelta(await rechazar(foto.id, e.sesiones.admin), estado, 'rechazar');

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('una que el entrenador borró antes (con la API) responde SOLICITUD_YA_RESUELTA con estado ELIMINADA', async () => {
      const foto = await pendiente();
      const borrado = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), { cookie: e.sesiones.e1 });
      expect(borrado.status, borrado.texto.slice(0, 200)).toBe(204);

      esperarYaResuelta(await aprobar(foto.id), 'ELIMINADA');
      esperarYaResuelta(await rechazar(foto.id), 'ELIMINADA');
    });

    it('con el alumno INACTIVO, una ya resuelta responde SOLICITUD_YA_RESUELTA, no ALUMNO_INACTIVO', async () => {
      const foto = await fotoDeE1(ctx, e, 'RECHAZADA');
      await cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' });

      esperarYaResuelta(await aprobar(foto.id), 'RECHAZADA');
    });
  });

  describe('ids que no sirven', () => {
    it('no UUID, inexistente, de B, SUBIENDO, DESCARTADA o de otro tipo es 404 NO_ENCONTRADO en las dos resoluciones, sin escribir ni auditar', async () => {
      const deB = await fotoDeE1(ctx, e, 'PENDIENTE', {
        academiaId: e.esc.e.B.id,
        alumnoId: e.xB.alumnoId,
        subidoPor: e.EB.id,
      });
      const subiendo = await fotoDeE1(ctx, e, 'SUBIENDO');
      const descartada = await fotoDeE1(ctx, e, 'DESCARTADA');
      const padres = { academiaId: A(), alumnoId: e.x.alumnoId, entrenadorId: e.esc.E1.id };
      const comentario = await insertarComentario(padres);
      const evaluacion = await insertarPropuestaEvaluacion(padres);
      const nivel = await crearRecomendacionPendiente(A(), padres);
      const antes = await instantanea();

      for (const id of [
        'no-es-un-uuid',
        randomUUID(),
        deB.id,
        subiendo.id,
        descartada.id,
        comentario,
        evaluacion,
        nivel,
      ]) {
        for (const respuesta of [await aprobar(id), await rechazar(id)]) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('el id de una foto no resuelve un comentario ni una evaluación', async () => {
      const foto = await pendiente();
      const antes = await instantanea();

      for (const coleccion of ['comentarios', 'evaluaciones'] as const) {
        for (const respuesta of [
          await resolver(rutaAprobacionDe(coleccion, foto.id), {}),
          await resolver(rutaRechazoDe(coleccion, foto.id), { motivo: MOTIVO }),
        ]) {
          expect([respuesta.status, codigoDe(respuesta)], coleccion).toEqual([404, 'NO_ENCONTRADO']);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('el cuerpo (nadie cambia nada al aprobar)', () => {
    it('aprobar con un campo de más, o rechazar sin motivo, con motivo corto o con un campo de más, es 400 SOLICITUD_INVALIDA sin escribir', async () => {
      const foto = await pendiente();
      const antes = await instantanea();
      const casos: [string, unknown][] = [
        [rutaAprobarFoto(foto.id), { estado: 'VISIBLE' }],
        [rutaAprobarFoto(foto.id), { motivo: MOTIVO }],
        [rutaRechazarFoto(foto.id), {}],
        [rutaRechazarFoto(foto.id), { motivo: 'no' }],
        [rutaRechazarFoto(foto.id), { motivo: MOTIVO, alumnoId: e.otro.alumnoId }],
      ];

      for (const [ruta, cuerpo] of casos) {
        const respuesta = await resolver(ruta, cuerpo);
        expect([respuesta.status, codigoDe(respuesta)], `${JSON.stringify(cuerpo)}`).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
      }
      expect(await instantanea()).toEqual(antes);
      expect(archivos()).toHaveLength(2);
    });
  });

  describe('dos a la vez', () => {
    /** Retiene la fila de la foto (toda resolución y todo borrado la escriben), envía en orden, exige que las dos esperen y que no haya 5xx ni interbloqueo. */
    async function cruce(id: string, enviar: readonly (() => Promise<Respuesta>)[]): Promise<Respuesta[]> {
      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener: async (retenedor) => {
          await retenedor.consultar(
            'SELECT id FROM multimedia WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
            [A(), id],
          );
        },
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las dos debían quedar esperando la fila retenida').toBe(true);
      sinErroresDelServidor(resultados);
      expect(resultados.map((r) => r.texto).join('\n')).not.toMatch(INTERBLOQUEO);
      return resultados;
    }

    it.each([
      ['dos aprobaciones', 'aprobar', 'aprobar'],
      ['aprobar y rechazar', 'aprobar', 'rechazar'],
      ['rechazar y aprobar', 'rechazar', 'aprobar'],
      ['dos rechazos', 'rechazar', 'rechazar'],
    ] as const)(
      '%s: exactamente una gana (200) y la otra es 409, con una sola auditoría',
      async (_nombre, primera, segunda) => {
        const foto = await pendiente();
        const enviar = (accion: 'aprobar' | 'rechazar', cookie: string) => () =>
          accion === 'aprobar' ? aprobar(foto.id, cookie) : rechazar(foto.id, cookie);

        const resultados = await cruce(foto.id, [
          enviar(primera, e.sesiones.secretaria),
          enviar(segunda, e.sesiones.admin),
        ]);

        expect(resultados.filter((r) => r.status === 200)).toHaveLength(1);
        const ganadora = resultados[0]!.status === 200 ? primera : segunda;
        const estado = ganadora === 'aprobar' ? 'VISIBLE' : 'RECHAZADA';
        esperarYaResuelta(
          resultados.find((r) => r.status !== 200)!,
          estado,
        );
        expect((await filaDeFoto(A(), foto.id)).estado).toBe(estado);
        expect((await auditoria()).map((f) => f.accion)).toEqual([
          ganadora === 'aprobar' ? 'MULTIMEDIA_APROBADA' : 'MULTIMEDIA_RECHAZADA',
        ]);
        if (estado === 'VISIBLE') expect(archivos(), 'los archivos de una aprobada siguen').toHaveLength(2);
        else await vi.waitFor(() => expect(archivos()).toEqual([]), { timeout: 3000, interval: 25 });
      },
    );

    it.each([
      ['la aprobación llega primero', true],
      ['el borrado llega primero', false],
    ])(
      'aprobar y que el autor la borre a la vez (%s): sin 500, termina ELIMINADA y la aprobación es 200 o 409 ELIMINADA',
      async (_nombre, aprobarPrimero) => {
        const foto = await pendiente();
        const aprobacion = () => aprobar(foto.id);
        const borrado = () => pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), { cookie: e.sesiones.e1 });

        const resultados = await cruce(foto.id, aprobarPrimero ? [aprobacion, borrado] : [borrado, aprobacion]);

        const [delAprobar, delBorrar] = aprobarPrimero ? resultados : [resultados[1]!, resultados[0]!];
        expect(delBorrar!.status, delBorrar!.texto.slice(0, 200)).toBe(204);
        if (delAprobar!.status !== 200) esperarYaResuelta(delAprobar!, 'ELIMINADA');
        expect((await filaDeFoto(A(), foto.id)).estado).toBe('ELIMINADA');
        expect(await galeria()).toEqual([]);
      },
    );
  });
});
