// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { archivosBajo, png } from '../../utilidades/inscripciones-005b';
import type { Retenedor } from '../../utilidades/planes-clases';
import { sinErrores } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_FOTO_ENTRENADOR,
  claveDeFoto,
  codigoDe,
  crearApp047,
  type Escenario047,
  fotosDe,
  prepararEscenario047,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 13 (crítico): subidas a la vez. E1 y la secretaria suben la primera foto de E1 a la vez, o dos fotos seguidas: las dos responden 204, sin 500 ni
// `40P01`, y queda un solo archivo, el de la fila. Si el administrador desactiva a E1 mientras la foto espera, E1 recibe 401 y la secretaria 404, sin archivo
// nuevo. Cómo se cruzan: la prueba retiene la fila de E1 en `usuarios` (la que toma `bloquearActorVigente`) hasta ver a las peticiones esperando.

describe('subidas a la vez de la foto del entrenador (criterio 13)', () => {
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const propia = (lado = 100) =>
    subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, sesiones(ctx, esc).e1, { cuerpo: png(lado, lado) });
  const delPersonal = (lado = 130, quien: 'secretaria' | 'admin' = 'secretaria') =>
    subirFotoDeEntrenador(ctx, rutaFotoEntrenador(esc.e1.id), sesiones(ctx, esc)[quien], { cuerpo: png(lado, lado) });

  const retenerAE1 = async (retenedor: Retenedor) => {
    await retenedor.consultar('SELECT id FROM usuarios WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
      esc.A.id,
      esc.e1.id,
    ]);
  };
  const retenerYDesactivarAE1 = async (retenedor: Retenedor) => {
    await retenerAE1(retenedor);
    await retenedor.consultar(
      `UPDATE usuarios SET estado = 'INACTIVO'::estado_usuario, version_token = version_token + 1
        WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.A.id, esc.e1.id],
    );
  };

  const juntas = (
    enviar: (() => Promise<RespuestaApi>)[],
    retener = retenerAE1,
    liberar: 'COMMIT' | 'ROLLBACK' = 'ROLLBACK',
  ) => conRetencion<RespuestaApi>({ academiaId: esc.A.id, retener, enviar, liberar });

  async function unSoloArchivo(): Promise<string> {
    const clave = await claveDeFoto(esc.A.id, esc.e1.id);
    expect(clave, 'falta la fila de la foto').not.toBeNull();
    expect(archivosBajo(ctx.raiz), 'queda un solo archivo, el de la fila').toEqual([clave]);
    expect(await fotosDe(esc.A.id)).toHaveLength(1);
    return clave as string;
  }

  function todas204(resultados: RespuestaApi[]): void {
    sinErrores(resultados);
    expect(
      resultados.map((r) => r.status),
      resultados.map((r) => r.texto.slice(0, 200)).join(' | '),
    ).toEqual(resultados.map(() => 204));
  }

  it('E1 y la secretaria suben la primera foto de E1 a la vez: las dos 204 y queda un solo archivo, el de la fila', async () => {
    const { resultados, todasEsperaron } = await juntas([() => propia(), () => delPersonal()]);

    expect(todasEsperaron, 'las dos subidas debían esperar la fila de E1').toBe(true);
    todas204(resultados);
    await unSoloArchivo();
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).toHaveLength(2);
  });

  it('dos fotos seguidas de E1 sin esperar la primera: las dos 204 y queda un solo archivo', async () => {
    const { resultados, todasEsperaron } = await juntas([() => propia(100), () => propia(140)]);

    expect(todasEsperaron).toBe(true);
    todas204(resultados);
    await unSoloArchivo();
  });

  it('con una foto anterior, dos subidas a la vez la borran y dejan una sola', async () => {
    expect((await propia()).status).toBe(204);
    const anterior = await unSoloArchivo();

    const { resultados, todasEsperaron } = await juntas([() => delPersonal(150, 'admin'), () => propia(170)]);

    expect(todasEsperaron).toBe(true);
    todas204(resultados);
    expect(await unSoloArchivo()).not.toBe(anterior);
  });

  it('seis subidas a la vez (E1, la secretaria y el administrador), sin retener nada: todas 204, sin interbloqueos y queda un solo archivo', async () => {
    for (let vuelta = 0; vuelta < 3; vuelta++) {
      const respuestas = await Promise.all([
        propia(100),
        delPersonal(110),
        delPersonal(120, 'admin'),
        propia(130),
        delPersonal(140),
        delPersonal(150, 'admin'),
      ]);

      todas204(respuestas);
      await unSoloArchivo();
    }
  });

  it.each([false, true])(
    'si desactivan a E1 mientras la foto espera (con foto anterior: %s), E1 recibe 401 y la secretaria 404, sin archivo nuevo ni auditoría',
    async (conAnterior) => {
      if (conAnterior) expect((await propia()).status).toBe(204);
      const archivos = archivosBajo(ctx.raiz);
      const clave = await claveDeFoto(esc.A.id, esc.e1.id);
      const auditorias = (await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).length;
      const { e1, secretaria } = sesiones(ctx, esc);

      const { resultados, todasEsperaron } = await juntas(
        [
          () => subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, e1, { cuerpo: png(140, 140) }),
          () => subirFotoDeEntrenador(ctx, rutaFotoEntrenador(esc.e1.id), secretaria, { cuerpo: png(160, 160) }),
        ],
        retenerYDesactivarAE1,
        'COMMIT',
      );

      expect(todasEsperaron, 'las dos subidas debían esperar la fila de E1').toBe(true);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resultados.map((r) => r.texto.slice(0, 200)).join(' | '),
      ).toEqual([
        [401, 'NO_AUTENTICADO'],
        [404, 'NO_ENCONTRADO'],
      ]);
      expect(await claveDeFoto(esc.A.id, esc.e1.id)).toBe(clave);
      expect(archivosBajo(ctx.raiz)).toEqual(archivos);
      expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).toHaveLength(auditorias);
    },
  );
});
