// spec: 022-logo-academia (pruebas protegidas)
// Actualizada por la 037b (spec 037-ajustes-inscripcion-y-panel, criterio 6.6; D-43 punto 12, aprobado por Bryan el 22/12/2026): la lista de las demás reglas suma `qr-yape`. No se quitó ni se cambió nada más.
// Actualizada por la 039c (spec 039-cobro, criterio 41): `GET …/inscripcion/meses` ya no existe, así que las reglas `lectura` de la lista pasan de tres a dos.
// Actualizada por la 048b (spec 048-apariencia-academia, criterio 32; D-48): la lista de las demás reglas deja fuera la regla nueva `fondo`, que se comprueba en `apariencia/fondos-publica-limite.test.ts`. No se quitó ni se cambió nada más.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITES_PUBLICOS } from '../../../src/modulos/academias/limite-inicio-sesion';
import {
  type AppLogo,
  cabeceraDe,
  codigoDeLogo,
  crearAppLogo,
  type EscenarioLogo,
  leerLogoDeConfiguracion,
  pedirLogo,
  prepararEscenarioLogo,
  rutaLogoPublico,
  sembrarLogo,
  type LogoSembrado,
} from '../../utilidades/escenario-logo';
import { desde } from '../../utilidades/inscripciones-ronda1';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 18 (crítico, DT-10, 005a y 027): una regla nueva `logo` en `LIMITES_PUBLICOS`, `GET` (y `HEAD`, en el mismo contador) sobre `/{nombreCorto}/logo`, 120 por minuto por conexión, con la clave de conexión de la 005a y la 027. Cuenta cada petición antes de buscar la academia,
// también los 304 y los rechazos (404 y 403, de academias que existen o no); pasado el límite, 429 `DEMASIADAS_SOLICITUDES` con `Cache-Control: no-store`, sin leer el archivo. Tiene su propio contador (no comparte el de `lectura`, que es de 60), suma todas las academias, no distingue mayúsculas ni barra
// final, y cada IP tiene el suyo. Las demás reglas no cambian y las rutas de la configuración (`/api/configuracion/logo`) no lo consumen. Cada prueba arranca una aplicación nueva con el almacén real de límites, para que el contador empiece en cero.

const LIMITE = 120;

describe('criterio 18: límite por conexión de la dirección pública del logo', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;
  let logo: LogoSembrado;

  beforeEach(async () => {
    ctx = await crearAppLogo({ conLimites: true, ipPorCabecera: true });
    esc = await prepararEscenarioLogo(ctx);
    logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
  });
  afterEach(async () => {
    await ctx?.cerrarTodo();
  });

  const etag = (): string => `"${logo.version}"`;
  const IP = '203.0.113.7';

  /** Una petición del logo de A desde `ip`. Con `revalidar`, con `If-None-Match` vigente (304, no lee el archivo). */
  const pedir = (
    opciones: { ruta?: string; metodo?: string; ip?: string; revalidar?: boolean; cookie?: string } = {},
  ) =>
    pedirLogo(ctx, opciones.metodo ?? 'GET', opciones.ruta ?? rutaLogoPublico('academia-a'), {
      cookie: opciones.cookie,
      headers: { ...desde(opciones.ip ?? IP), ...(opciones.revalidar ? { 'if-none-match': etag() } : {}) },
    });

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

  it('120 peticiones desde una conexión (200 y 304) no reciben 429 y la 121.ª responde 429 DEMASIADAS_SOLICITUDES con no-store, sin leer el archivo', async () => {
    const estados = await repetir(LIMITE, (i) => pedir({ revalidar: i % 2 === 1 }));

    expect(estados.filter((estado) => estado === 429)).toEqual([]);
    expect(estados.filter((estado) => estado === 200)).toHaveLength(LIMITE / 2);
    expect(estados.filter((estado) => estado === 304)).toHaveLength(LIMITE / 2);
    const lecturas = ctx.almacenDeLogo.operaciones('leer').length;
    esLimite(await pedir(), 'la 121.ª, de un logo que existe');
    esLimite(await pedir({ revalidar: true }), 'la 122.ª, con la ETag vigente');
    expect(ctx.almacenDeLogo.operaciones('leer').length).toBe(lecturas);
  });

  it('el 429 llega antes de buscar la academia: con el límite agotado, una academia que no existe o suspendida y una dirección con mayúsculas también dan 429', async () => {
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    await repetir(LIMITE, () => pedir());

    esLimite(await pedir({ ruta: rutaLogoPublico('no-existe') }), 'academia inexistente');
    esLimite(await pedir({ ruta: rutaLogoPublico('academia-b') }), 'academia suspendida');
    esLimite(await pedir({ ruta: '/api/a/ACADEMIA-A/logo' }), 'mayúsculas');
    const cabeza = await pedir({ metodo: 'HEAD' });
    expect(cabeza.status).toBe(429);
    expect(cabeza.cuerpo.length).toBe(0);
  });

  it('cuenta cada petición sea cual sea su resultado: 404 de academias que no existen, 403 de una suspendida, 404 sin logo y 304 suman al mismo contador', async () => {
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    const estados = [
      ...(await repetir(30, () => pedir({ ruta: rutaLogoPublico('no-existe') }))),
      ...(await repetir(30, () => pedir({ ruta: rutaLogoPublico('academia-b') }))),
      ...(await repetir(30, () => pedir({ revalidar: true }))),
      ...(await repetir(30, () => pedir())),
    ];

    expect(estados.slice(0, 30).every((estado) => estado === 404)).toBe(true);
    expect(estados.slice(30, 60).every((estado) => estado === 403)).toBe(true);
    expect(estados.slice(60, 90).every((estado) => estado === 304)).toBe(true);
    expect(estados.slice(90).every((estado) => estado === 200)).toBe(true);
    esLimite(await pedir(), 'la 121.ª');
  });

  it('HEAD cuenta en el mismo contador que GET: 60 GET y 60 HEAD agotan el límite', async () => {
    await repetir(60, () => pedir());
    await repetir(60, () => pedir({ metodo: 'HEAD' }));

    expect((await pedir({ metodo: 'HEAD' })).status).toBe(429);
    esLimite(await pedir(), 'GET');
  });

  it('suma todas las academias: 60 peticiones a A y 60 a B agotan el contador, y la siguiente a cualquiera responde 429', async () => {
    await repetir(60, () => pedir());
    await repetir(60, () => pedir({ ruta: rutaLogoPublico('academia-b') }));

    esLimite(await pedir(), 'A');
    esLimite(await pedir({ ruta: rutaLogoPublico('academia-b') }), 'B');
  });

  it('no distingue mayúsculas ni barra final: 40 con /logo, 40 con /LOGO y 40 con /logo/ agotan el mismo contador', async () => {
    await repetir(40, () => pedir());
    await repetir(40, () => pedir({ ruta: '/api/a/academia-a/LOGO' }));
    await repetir(40, () => pedir({ ruta: '/api/a/Academia-A/logo/' }));

    esLimite(await pedir(), 'la 121.ª');
  });

  it('cada IP tiene su contador: agotar el de una no afecta a otra', async () => {
    await repetir(LIMITE, () => pedir({ ip: '203.0.113.1' }));

    esLimite(await pedir({ ip: '203.0.113.1' }));
    expect((await pedir({ ip: '203.0.113.2' })).status).toBe(200);
  });

  it('tiene su propio contador: agotar el del logo no afecta a la lectura de la academia ni al contador de 60 de lectura, y al revés', async () => {
    await repetir(LIMITE, () => pedir());
    const lecturaDeAcademia = await pedirLogo(ctx, 'GET', '/api/a/academia-a', { headers: desde(IP) });
    expect(lecturaDeAcademia.status).toBe(200);
    esLimite(await pedir(), 'el logo sigue agotado');

    const otra = '203.0.113.50';
    await repetir(60, () => pedirLogo(ctx, 'GET', '/api/a/academia-a', { headers: desde(otra) }));
    expect((await pedirLogo(ctx, 'GET', '/api/a/academia-a', { headers: desde(otra) })).status).toBe(429);
    const estados = await repetir(LIMITE, () => pedir({ ip: otra }));
    expect(estados.filter((estado) => estado === 429)).toEqual([]);
  });

  it('el logo cuenta 120 y no 60: las peticiones 61 a 120 no reciben 429', async () => {
    const estados = await repetir(LIMITE, () => pedir());

    expect(estados.slice(60).every((estado) => estado === 200)).toBe(true);
  });

  it('otros métodos sobre la dirección pública no cuentan: 125 POST no agotan el contador del GET', async () => {
    const estados = await repetir(125, () => pedir({ metodo: 'POST' }));

    expect(estados.every((estado) => estado !== 429)).toBe(true);
    expect((await pedir()).status).toBe(200);
  });

  it('las rutas de la configuración no lo consumen: 125 lecturas del administrador en /api/configuracion/logo no cambian el contador público', async () => {
    const estados = await repetir(125, () => leerLogoDeConfiguracion(ctx, esc.cookies.admin, { headers: desde(IP) }));

    expect(estados.every((estado) => estado === 200)).toBe(true);
    expect((await repetir(LIMITE, () => pedir())).filter((estado) => estado === 429)).toEqual([]);
    esLimite(await pedir());
  });

  it('la dirección pública del logo de una academia no consume el contador de otras rutas públicas (envío, consulta)', async () => {
    await repetir(LIMITE, () => pedir());

    const envio = await pedirLogo(ctx, 'POST', '/api/a/academia-a/inscripcion/cotizacion', {
      headers: { ...desde(IP), 'content-type': 'application/json' },
      cuerpo: Buffer.from('{}'),
    });

    expect(envio.status).not.toBe(429);
  });
});

describe('criterio 18: la regla en LIMITES_PUBLICOS', () => {
  it('existe una sola regla logo: GET, 60 000 ms, 120, sobre /{nombreCorto}/logo sin distinguir mayúsculas ni barra final, y las demás no cambian', () => {
    const reglas = LIMITES_PUBLICOS.filter((regla) => regla.nombre === 'logo');
    expect(reglas).toHaveLength(1);
    const [regla] = reglas;
    expect(regla?.metodo).toBe('GET');
    expect(regla?.ttl).toBe(60_000);
    expect(regla?.limite).toBe(120);
    for (const ruta of ['/academia-a/logo', '/ACADEMIA-A/LOGO', '/academia-a/logo/', '/a/Logo/'])
      expect(regla?.patron.test(ruta), ruta).toBe(true);
    for (const ruta of [
      '/logo',
      '/a/b/logo',
      '/academia-a/logo/x',
      '/academia-a/logo.png',
      '/academia-a/logos',
      '/academia-a/inscripcion',
      '/academia-a/logo/..',
      '/academia-a/logo;x',
    ]) {
      expect(regla?.patron.test(ruta), ruta).toBe(false);
    }
    const otras = LIMITES_PUBLICOS.filter((regla) => regla.nombre !== 'logo' && regla.nombre !== 'fondo').map(
      ({ nombre, metodo, ttl, limite }) => ({ nombre, metodo, ttl, limite }),
    );
    expect(otras).toEqual([
      { nombre: 'lectura', metodo: 'GET', ttl: 60_000, limite: 60 },
      { nombre: 'lectura', metodo: 'GET', ttl: 60_000, limite: 60 },
      { nombre: 'cotizacion', metodo: 'POST', ttl: 60_000, limite: 30 },
      { nombre: 'envio', metodo: 'POST', ttl: 3_600_000, limite: 10 },
      { nombre: 'consulta', metodo: 'POST', ttl: 60_000, limite: 10 },
      { nombre: 'foto', metodo: 'PUT', ttl: 3_600_000, limite: 10 },
      { nombre: 'comprobante', metodo: 'PUT', ttl: 3_600_000, limite: 10 },
      { nombre: 'qr-yape', metodo: 'GET', ttl: 60_000, limite: 30 },
    ]);
  });
});
