// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  archivosDeMultimedia,
  cuerpoConsentimiento,
  exigirFuncionalidadDe041b,
  galeriaDe,
  idsDe,
  multimediaDe,
  RUTA_MI_GALERIA,
  rutaAprobarFoto,
  rutaConsentimiento,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { type Escenario041b, escenario041b, filaDeFoto, fotoDeE1 } from '../../utilidades/fotos-041b';
import { conRetencion } from '../../utilidades/inscripciones';

// Criterio 43 de la 041b (crítico, 014 DR-6): revocar el consentimiento (014, criterio 24) también elimina las `PENDIENTE`; `multimediaEliminada` suma las dos. A la vez que una aprobación: si gana la revocación, aprobar es 409; si gana la aprobación, la revocación la elimina. Nunca queda una foto visible sin consentimiento.
// Lecturas elegidas: si gana la revocación, el 409 de la aprobación puede ser `SOLICITUD_YA_RESUELTA` (la foto ya está `ELIMINADA`) o `SIN_CONSENTIMIENTO_DE_IMAGEN`: la spec dice solo «409»; una `RECHAZADA` no cambia (ya no tiene archivos) y una `SUBIENDO` pasa a `DESCARTADA` como en la 014, sin contar.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
type Respuesta = Awaited<ReturnType<typeof pedirCrudo>>;

describe('retirar la autorización con pendientes (criterio 43 de la 041b)', () => {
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
  const revocar = (): Promise<Respuesta> =>
    pedirCrudo(ctx.app, 'POST', rutaConsentimiento(e.x.alumnoId), {
      cookie: e.sesiones.secretaria,
      cuerpo: cuerpoConsentimiento(false),
    });
  const aprobar = (id: string): Promise<Respuesta> =>
    pedirCrudo(ctx.app, 'POST', rutaAprobarFoto(id), { cookie: e.sesiones.admin, cuerpo: {} });
  const archivos = () => archivosDeMultimedia(ctx.raiz, A(), e.x.alumnoId);
  const sinArchivos = () => vi.waitFor(() => expect(archivos()).toEqual([]), { timeout: 3000, interval: 25 });
  const galeria = async () => idsDe(galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: e.x.cookie })));
  const eliminadasEnLaAuditoria = async () =>
    (await leerAuditoriaDeAcademia(A(), 'CONSENTIMIENTO_IMAGEN_REGISTRADO')).map(
      (fila) => (fila.datos_despues as { multimediaEliminada?: number }).multimediaEliminada,
    );

  it('elimina las visibles y las pendientes, las cuenta juntas, borra sus archivos y no toca las rechazadas ni las de otro alumno', async () => {
    const visible = await fotoDeE1(ctx, e, 'VISIBLE');
    const pendiente1 = await fotoDeE1(ctx, e, 'PENDIENTE');
    const pendiente2 = await fotoDeE1(ctx, e, 'PENDIENTE', { subidoPor: e.esc.E2.id });
    const rechazada = await fotoDeE1(ctx, e, 'RECHAZADA', { conArchivos: false });
    const subiendo = await fotoDeE1(ctx, e, 'SUBIENDO', { conArchivos: false });
    const deOtro = await fotoDeE1(ctx, e, 'PENDIENTE', { alumnoId: e.otro.alumnoId });

    const respuesta = await revocar();

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    for (const foto of [visible, pendiente1, pendiente2]) {
      expect(await filaDeFoto(A(), foto.id)).toMatchObject({
        estado: 'ELIMINADA',
        eliminada_por: e.esc.e.secretariaA.id,
      });
    }
    expect((await filaDeFoto(A(), rechazada.id)).estado).toBe('RECHAZADA');
    expect((await filaDeFoto(A(), subiendo.id)).estado).toBe('DESCARTADA');
    expect((await filaDeFoto(A(), deOtro.id)).estado).toBe('PENDIENTE');
    expect(await eliminadasEnLaAuditoria()).toEqual([3]);
    await sinArchivos();
    await vi.waitFor(
      async () => {
        for (const foto of [visible, pendiente1, pendiente2]) {
          expect((await filaDeFoto(A(), foto.id)).archivos_borrados_en).not.toBeNull();
        }
      },
      { timeout: 3000, interval: 25 },
    );
  });

  it('después de la revocación, aprobar la que estaba pendiente es 409 y la familia no ve nada; autorizar de nuevo no la recupera', async () => {
    const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE');
    await revocar();

    const aprobacion = await aprobar(pendiente.id);

    expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(409);
    expect(['SOLICITUD_YA_RESUELTA', 'SIN_CONSENTIMIENTO_DE_IMAGEN']).toContain(codigoDe(aprobacion));
    expect((await filaDeFoto(A(), pendiente.id)).estado).toBe('ELIMINADA');

    const otraVez = await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(e.x.alumnoId), {
      cookie: e.sesiones.secretaria,
      cuerpo: cuerpoConsentimiento(true),
    });
    expect(otraVez.status, otraVez.texto.slice(0, 300)).toBe(201);
    expect((await aprobar(pendiente.id)).status).toBe(409);
    expect(await galeria()).toEqual([]);
  });

  describe('a la vez que una aprobación', () => {
    /** El invariante: la revocación gana o pierde, pero nunca queda una foto visible ni sus archivos, y la cuenta de eliminadas es 1. */
    async function comprobar(aprobacion: Respuesta, revocacion: Respuesta, id: string, ronda = ''): Promise<void> {
      sinErroresDelServidor([aprobacion, revocacion]);
      expect(`${aprobacion.texto}${revocacion.texto}`).not.toMatch(INTERBLOQUEO);
      expect(revocacion.status, `${ronda} ${revocacion.texto.slice(0, 200)}`).toBe(201);
      expect([200, 409], `${ronda} ${aprobacion.texto.slice(0, 200)}`).toContain(aprobacion.status);
      if (aprobacion.status === 409) {
        expect(['SOLICITUD_YA_RESUELTA', 'SIN_CONSENTIMIENTO_DE_IMAGEN']).toContain(codigoDe(aprobacion));
      }
      expect((await filaDeFoto(A(), id)).estado, `${ronda} nunca queda visible sin consentimiento`).toBe('ELIMINADA');
      expect((await multimediaDe(A(), e.x.alumnoId)).filter((f) => f.estado === 'VISIBLE')).toEqual([]);
      expect(await galeria()).toEqual([]);
      await sinArchivos();
    }

    it.each([
      ['la aprobación llega primero a la cola', true],
      ['la revocación llega primero a la cola', false],
    ])('con la fila del alumno retenida, %s', async (_nombre, aprobarPrimero) => {
      const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE');
      const enviar = [() => aprobar(pendiente.id), () => revocar()];

      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener: retenerAlumno(A(), e.x.alumnoId),
        enviar: aprobarPrimero ? enviar : [...enviar].reverse(),
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'la aprobación y la revocación debían bloquear la fila del alumno').toBe(true);
      const [aprobacion, revocacion] = aprobarPrimero ? resultados : [resultados[1]!, resultados[0]!];
      await comprobar(aprobacion!, revocacion!, pendiente.id);
      expect(await eliminadasEnLaAuditoria()).toEqual([1]);
    });

    it('en 6 rondas sin retener nada tampoco queda una visible ni hay 500', async () => {
      for (let ronda = 1; ronda <= 6; ronda += 1) {
        await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(e.x.alumnoId), {
          cookie: e.sesiones.secretaria,
          cuerpo: cuerpoConsentimiento(true),
        });
        const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE');

        const [aprobacion, revocacion] = await Promise.all([aprobar(pendiente.id), revocar()]);

        await comprobar(aprobacion, revocacion, pendiente.id, `ronda ${ronda}`);
      }
    });
  });
});
