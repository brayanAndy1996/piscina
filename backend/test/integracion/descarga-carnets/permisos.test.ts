// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { esperarHasta } from '../../utilidades/caja-pdf-concurrencia';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { grabarSentencias } from '../../utilidades/escenario-panel';
import { conLimite, observar } from '../../utilidades/planes-clases';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, rutasRegistradas } from '../../utilidades/usuarios';
import { crearUsuario, type Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_DESCARGA,
  AHORA,
  type AppLote,
  codigoDe,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  PDF_FALSO,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  rutaPdf,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 32 (crítico; D-44.9, 2.1, D-29): quién pide la descarga y el resumen.

describe('quién pide el resumen y la descarga (criterio 32)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    await sembrarAlumnos(ctx, enA(esc), [{ apellidos: 'Caso A' }]);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const RUTAS = [RUTA_RESUMEN, RUTA_PDF];

  async function sinNadaQueContar(): Promise<void> {
    expect(generador.llamadas, 'no llegó al generador').toEqual([]);
    expect(ctx.almacen.lecturas, 'no leyó archivos').toEqual([]);
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toEqual([]);
  }

  it.each(['admin', 'secretaria'] as const)('criterio 32: %s, 200 en las dos, con no-store', async (rol) => {
    const cookie = sesiones(ctx, esc)[rol];

    const resumen = await ctx.get(RUTA_RESUMEN, cookie);
    const pdf = await ctx.get(RUTA_PDF, cookie);

    expect(resumen.status, contexto(resumen)).toBe(200);
    expect(pdf.status, contexto(pdf)).toBe(200);
    for (const respuesta of [resumen, pdf]) expect(respuesta.cacheControl).toBe('no-store');
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toBe('attachment; filename="carnets.pdf"');
    expect(pdf.cuerpo.equals(PDF_FALSO)).toBe(true);
  });

  /** Las consultas que tocan datos de alumnos o de entrenadores. */
  const deDatos = (sentencias: string[]) =>
    sentencias.filter((s) => /\b(alumnos|matriculas|fotos_entrenadores|qr_entrenadores|logos_academia)\b/i.test(s));

  async function rechazos(cookie: string | undefined, status: number, codigo: string): Promise<void> {
    // La comprobación de la sesión ya consulta algunas de esas tablas (la cuenta de un alumno): se compara con una ruta de carnets que esa persona
    // tampoco puede usar, de modo que la descarga no lea nada más que ella.
    const { sentencias: deLaSesion } = await grabarSentencias(() => ctx.get('/api/carnets/entrenadores', cookie));
    for (const ruta of [...RUTAS, rutaPdf('0'), `${RUTA_PDF}?academiaId=${esc.A.id}`]) {
      const { resultado: respuesta, sentencias } = await grabarSentencias(() => ctx.get(ruta, cookie));

      expect([respuesta.status, codigoDe(respuesta)], `${ruta} -> ${contexto(respuesta)}`).toEqual([status, codigo]);
      expect(respuesta.cacheControl, ruta).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(deDatos(sentencias), `${ruta}: un rechazo no lee alumnos ni entrenadores`).toEqual(deDatos(deLaSesion));
    }
    await sinNadaQueContar();
  }

  it.each(['e1', 'alumno'] as const)(
    'criterio 32: %s, 403 SIN_PERMISO antes que cualquier 400, sin leer ni auditar',
    async (rol) => {
      await rechazos(sesiones(ctx, esc)[rol], 403, 'SIN_PERMISO');
    },
  );

  it('criterio 32: sin sesión, con una cookie inválida o con la del Superadmin, 401', async () => {
    const superadmin = cookieDeSesion(await crearSuperadminDePrueba(), AHORA);

    for (const cookie of [undefined, 'aq_sesion=no-es-un-token', superadmin]) {
      await rechazos(cookie, 401, 'NO_AUTENTICADO');
    }
  });

  it('criterio 32: con la contraseña por cambiar, 403 CAMBIO_DE_CLAVE_OBLIGATORIO', async () => {
    const usuario = await crearUsuario(esc.A.id, 'SECRETARIA', 'Nueva', 'Persona');
    await actualizarUsuario(esc.A.id, usuario.id, { debe_cambiar_clave: true });

    await rechazos(cookieDeUsuario(usuario, AHORA), 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO');
  });

  it('criterio 32: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA', async () => {
    const cookie = sesiones(ctx, esc).secretaria;
    await fijarEstadoDeAcademia(esc.A.id, 'SUSPENDIDA');

    await rechazos(cookie, 403, 'ACADEMIA_SUSPENDIDA');
  });

  it('criterio 32: un usuario desactivado, 401', async () => {
    const cookie = sesiones(ctx, esc).secretaria;
    await actualizarUsuario(esc.A.id, esc.secretaria.id, { estado: 'INACTIVO' });

    await rechazos(cookie, 401, 'NO_AUTENTICADO');
  });

  it('criterio 32: con el único turno ocupado, el rechazo responde enseguida: no toma turno', async () => {
    const cookies = sesiones(ctx, esc);
    generador.retener();
    const primera = observar(ctx.get(RUTA_PDF, cookies.adminB));
    expect(await esperarCondicion(() => generador.llamadas.length === 1, 10_000), 'B está armando').toBe(true);

    for (const [ruta, cookie, status] of [
      [RUTA_PDF, cookies.e1, 403],
      [RUTA_PDF, undefined, 401],
      [rutaPdf('0'), cookies.secretaria, 400],
    ] as const) {
      const respuesta = await esperarHasta(ctx.get(ruta, cookie), 5_000);
      expect(respuesta?.status, `${ruta}: esperó el turno`).toBe(status);
    }

    generador.liberar();
    expect((await conLimite(primera.resultado, 'la de B no terminó')).status).toBe(200);
  });

  it.each(['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])('criterio 32: %s responde 404 en las dos', async (metodo) => {
    for (const ruta of RUTAS) {
      const conSesion = await ctx.enviar(metodo, ruta, sesiones(ctx, esc).secretaria);
      expect(conSesion.status, `${metodo} ${ruta}`).toBe(404);
      expect(conSesion.headers.get('content-disposition')).toBeNull();
      // Sin sesión, la protección de la academia responde antes (401), como en el resto de la API.
      const sinSesion = await ctx.enviar(metodo, ruta);
      expect([401, 404], `${metodo} ${ruta} sin sesión`).toContain(sinSesion.status);
      expect(sinSesion.headers.get('content-disposition')).toBeNull();
    }
    await sinNadaQueContar();
  });

  it('contrato: ninguna de las dos existe bajo `/api/plataforma` ni `/api/a`', () => {
    const rutas = rutasRegistradas(ctx.app).map(([, ruta]) => ruta);

    expect(rutas.filter((ruta) => /^\/api\/(plataforma|a)\/.*carnets/.test(ruta))).toEqual([]);
  });
});
