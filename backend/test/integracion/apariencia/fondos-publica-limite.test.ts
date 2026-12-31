// spec: 048-apariencia-academia (pruebas protegidas)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITES_PUBLICOS } from '../../../src/modulos/academias/limite-inicio-sesion';
import {
  crearAppFondos,
  type EscenarioFondos,
  prepararFondos,
  rutaFondoPublico,
  sembrarFondo,
  type FondoSembrado,
} from '../../utilidades/escenario-fondos';
import {
  type AppLogo,
  cabeceraDe,
  codigoDeLogo,
  pedirLogo,
  rutaLogoPublico,
  sembrarLogo,
} from '../../utilidades/escenario-logo';
import { desde } from '../../utilidades/inscripciones-ronda1';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 32 (crítico; evita repetir la deuda R1-1 de la 022): regla propia `fondo`, 120 por minuto por conexión, sumando las dos formas y `HEAD`, contada antes de buscar la academia; después, 429. Una cookie de sesión no la salta, tampoco la de
// recepción. Las demás reglas no cambian. Cada prueba arranca una aplicación nueva con el almacén real de límites.

const LIMITE = 120;
const IP = '203.0.113.7';

describe('criterio 32: límite por conexión de la dirección pública de los fondos', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;
  let escritorio: FondoSembrado;

  beforeEach(async () => {
    ctx = await crearAppFondos({ conLimites: true, ipPorCabecera: true });
    esc = await prepararFondos(ctx);
    escritorio = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular');
  });
  afterEach(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (opciones: { ruta?: string; metodo?: string; ip?: string; cookie?: string; etag?: string } = {}) =>
    pedirLogo(ctx, opciones.metodo ?? 'GET', opciones.ruta ?? rutaFondoPublico('academia-a', 'escritorio'), {
      cookie: opciones.cookie,
      headers: { ...desde(opciones.ip ?? IP), ...(opciones.etag ? { 'if-none-match': opciones.etag } : {}) },
    });
  const celular = () => rutaFondoPublico('academia-a', 'celular');

  async function repetir(n: number, hacer: (i: number) => Promise<{ status: number }>): Promise<number[]> {
    const estados: number[] = [];
    for (let i = 0; i < n; i++) estados.push((await hacer(i)).status);
    return estados;
  }

  function esLimite(respuesta: Awaited<ReturnType<typeof pedir>>, descripcion = ''): void {
    expect(respuesta.status, `${descripcion} ${respuesta.texto.slice(0, 80)}`).toBe(429);
    expect(codigoDeLogo(respuesta)).toBe('DEMASIADAS_SOLICITUDES');
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
  }

  it('120 entre las dos formas, HEAD y 304 pasan; la 121.ª responde 429 sin leer el archivo', async () => {
    const estados = await repetir(LIMITE, (i) => {
      if (i % 4 === 0) return pedir();
      if (i % 4 === 1) return pedir({ ruta: celular() });
      if (i % 4 === 2) return pedir({ metodo: 'HEAD' });
      return pedir({ etag: `"${escritorio.version}"` });
    });

    expect(estados.filter((estado) => estado === 429)).toEqual([]);
    const leidas = ctx.almacenDeLogo.operaciones('leer').length;
    esLimite(await pedir(), 'la 121.ª');
    esLimite(await pedir({ ruta: celular() }), 'la otra forma');
    esLimite(await pedir({ etag: `"${escritorio.version}"` }), 'con la ETag vigente');
    expect((await pedir({ metodo: 'HEAD' })).status).toBe(429);
    expect(ctx.almacenDeLogo.operaciones('leer')).toHaveLength(leidas);
  }, 120_000);

  it('se cuenta antes de buscar la academia: 404 y 403 suman, y agotado, todas dan 429', async () => {
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    const estados = [
      ...(await repetir(40, () => pedir({ ruta: rutaFondoPublico('no-existe', 'escritorio') }))),
      ...(await repetir(40, () => pedir({ ruta: rutaFondoPublico('academia-b', 'escritorio') }))),
      ...(await repetir(40, () => pedir())),
    ];

    expect(estados.slice(0, 40).every((estado) => estado === 404)).toBe(true);
    expect(estados.slice(40, 80).every((estado) => estado === 403)).toBe(true);
    expect(estados.slice(80).every((estado) => estado === 200)).toBe(true);
    for (const ruta of [
      rutaFondoPublico('no-existe', 'escritorio'),
      rutaFondoPublico('academia-b', 'celular'),
      '/api/a/ACADEMIA-A/FONDO/Escritorio',
      `${rutaFondoPublico('academia-a', 'escritorio')}/`,
    ]) {
      esLimite(await pedir({ ruta }), ruta);
    }
  }, 120_000);

  it.each([
    ['la secretaria', (x: EscenarioFondos) => x.cookies.secretaria],
    ['el administrador', (x: EscenarioFondos) => x.cookies.admin],
  ])(
    'la cookie de %s de esa academia no la salta',
    async (_nombre, cookieDe) => {
      const cookie = cookieDe(esc);
      const estados = await repetir(LIMITE, () => pedir({ cookie }));
      expect(estados.every((estado) => estado === 200)).toBe(true);

      esLimite(await pedir({ cookie }), 'con la cookie');
      esLimite(await pedir(), 'anónimo, mismo contador');
    },
    120_000,
  );

  it('cada conexión tiene su contador', async () => {
    await repetir(LIMITE, () => pedir({ ip: '203.0.113.1' }));

    esLimite(await pedir({ ip: '203.0.113.1' }));
    expect((await pedir({ ip: '203.0.113.2' })).status).toBe(200);
  }, 120_000);

  it('tiene su propio contador: agotar el fondo no gasta logo ni lectura, y agotar el logo no gasta el fondo', async () => {
    await sembrarLogo(ctx.raiz, esc.e.A.id);
    await repetir(LIMITE, () => pedir());

    expect((await pedir({ ruta: rutaLogoPublico('academia-a') })).status).toBe(200);
    expect((await pedir({ ruta: '/api/a/academia-a' })).status).toBe(200);

    const otra = '203.0.113.50';
    await repetir(LIMITE, () => pedir({ ip: otra, ruta: rutaLogoPublico('academia-a') }));
    const estados = await repetir(LIMITE, () => pedir({ ip: otra }));
    expect(estados.filter((estado) => estado === 429)).toEqual([]);
  }, 180_000);
});

describe('criterio 32: la regla en LIMITES_PUBLICOS', () => {
  it('hay una sola regla fondo: GET, 60 000 ms, 120, para las dos formas', () => {
    const reglas = LIMITES_PUBLICOS.filter((regla) => regla.nombre === 'fondo');
    expect(reglas).toHaveLength(1);
    const [regla] = reglas;
    expect({ metodo: regla?.metodo, ttl: regla?.ttl, limite: regla?.limite }).toEqual({
      metodo: 'GET',
      ttl: 60_000,
      limite: LIMITE,
    });
    for (const ruta of ['/academia-a/fondo/escritorio', '/academia-a/fondo/celular', '/ACADEMIA-A/Fondo/Celular/']) {
      expect(regla?.patron.test(ruta), ruta).toBe(true);
    }
    for (const ruta of [
      '/academia-a',
      '/academia-a/logo',
      '/academia-a/inscripcion',
      '/academia-a/solicitudes/qr-yape',
    ]) {
      expect(regla?.patron.test(ruta), ruta).toBe(false);
    }
  });
});
