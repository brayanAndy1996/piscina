// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITES_PUBLICOS } from '../../../src/modulos/academias/limite-inicio-sesion';
import { cabeceraDe, codigoDeLogo, pedirLogo } from '../../utilidades/escenario-logo';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  pedirQrPublico,
  prepararEscenarioQr,
  rutaQrPublico,
  sembrarQr,
} from '../../utilidades/escenario-qr-yape';
import { type SolicitudSembrada, tokenAleatorio } from '../../utilidades/inscripciones';
import { desde } from '../../utilidades/inscripciones-ronda1';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 6.6 (crítico, 005a y 027): regla nueva `qr-yape` en `LIMITES_PUBLICOS`, `GET` (y `HEAD`, en el mismo contador) sobre `/{nombreCorto}/solicitudes/qr-yape`, 30 por minuto por conexión, contada antes de resolver la academia. Contador propio. Cada prueba arranca una aplicación nueva con el
// almacén real de límites.

const LIMITE = 30;
const IP = '203.0.113.7';

describe('criterio 6.6: límite por conexión de la imagen pública del QR', () => {
  let ctx: AppQr;
  let esc: EscenarioQr;
  let cliente: SolicitudSembrada;

  beforeEach(async () => {
    ctx = await crearAppQr({ conLimites: true, ipPorCabecera: true });
    esc = await prepararEscenarioQr(ctx);
    await sembrarQr(ctx.raiz, esc.e.A.id);
    cliente = await sembrarCobrable(esc.e);
  });
  afterEach(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (
    opciones: { token?: string; nombreCorto?: string; metodo?: string; ip?: string; ruta?: string } = {},
  ) =>
    pedirQrPublico(ctx, opciones.token ?? cliente.token, {
      nombreCorto: opciones.nombreCorto,
      metodo: opciones.metodo,
      ruta: opciones.ruta,
      headers: desde(opciones.ip ?? IP),
    });

  async function repetir(n: number, hacer: () => Promise<{ status: number }>): Promise<number[]> {
    const estados: number[] = [];
    for (let i = 0; i < n; i++) estados.push((await hacer()).status);
    return estados;
  }

  function esLimite(respuesta: Awaited<ReturnType<typeof pedir>>, descripcion = ''): void {
    expect(respuesta.status, `${descripcion} ${respuesta.texto.slice(0, 80)}`).toBe(429);
    expect(codigoDeLogo(respuesta)).toBe('DEMASIADAS_SOLICITUDES');
    expect(cabeceraDe(respuesta, 'cache-control')).toBe('no-store');
  }

  it('criterio 6.6: 30 peticiones pasan y la 31.ª responde 429 sin leer el archivo', async () => {
    const estados = await repetir(LIMITE, () => pedir());

    expect(estados.every((estado) => estado === 200)).toBe(true);
    const lecturas = ctx.almacenDeLogo.operaciones('leer').length;
    esLimite(await pedir(), 'la 31.ª');
    expect(ctx.almacenDeLogo.operaciones('leer').length).toBe(lecturas);
  });

  it('criterio 6.6: cuentan también los 404 y los 403, y el 429 llega antes de resolver la academia', async () => {
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
    const estados = [
      ...(await repetir(10, () => pedir({ token: tokenAleatorio() }))),
      ...(await repetir(10, () => pedir({ nombreCorto: 'no-existe' }))),
      ...(await repetir(10, () => pedir({ nombreCorto: 'academia-b' }))),
    ];

    expect(estados.slice(0, 20).every((estado) => estado === 404)).toBe(true);
    expect(estados.slice(20).every((estado) => estado === 403)).toBe(true);
    esLimite(await pedir(), 'una solicitud válida');
    esLimite(await pedir({ nombreCorto: 'no-existe' }), 'academia inexistente');
    esLimite(await pedir({ nombreCorto: 'academia-b' }), 'academia suspendida');
  });

  it('criterio 6.6: HEAD suma en el mismo contador y no distingue mayúsculas ni barra final', async () => {
    await repetir(10, () => pedir());
    await repetir(10, () => pedir({ metodo: 'HEAD' }));
    await repetir(10, () => pedir({ ruta: '/api/a/ACADEMIA-A/solicitudes/QR-YAPE/' }));

    esLimite(await pedir(), 'la 31.ª');
    expect((await pedir({ metodo: 'HEAD' })).status).toBe(429);
  });

  it('criterio 6.6: cada IP tiene su contador', async () => {
    await repetir(LIMITE, () => pedir({ ip: '203.0.113.1' }));

    esLimite(await pedir({ ip: '203.0.113.1' }));
    expect((await pedir({ ip: '203.0.113.2' })).status).toBe(200);
  });

  it('criterio 6.6: tiene su propio contador: no gasta el de la lectura ni el de la consulta, y ellos no gastan el suyo', async () => {
    await repetir(LIMITE, () => pedir());
    const lectura = await pedirLogo(ctx, 'GET', '/api/a/academia-a', { headers: desde(IP) });
    const consulta = await ctx.http.post(
      '/api/a/academia-a/solicitudes/consulta',
      { token: cliente.token },
      { headers: desde(IP) },
    );
    expect(lectura.status).toBe(200);
    expect(consulta.status).toBe(200);

    const otra = '203.0.113.50';
    await repetir(60, () => pedirLogo(ctx, 'GET', '/api/a/academia-a', { headers: desde(otra) }));
    await repetir(10, () =>
      ctx.http.post('/api/a/academia-a/solicitudes/consulta', { token: cliente.token }, { headers: desde(otra) }),
    );
    const estados = await repetir(LIMITE, () => pedir({ ip: otra }));
    expect(estados.every((estado) => estado === 200)).toBe(true);
  });

  it('criterio 6.6: la regla qr-yape de LIMITES_PUBLICOS: GET, 60 000 ms, 30, solo sobre esa dirección', () => {
    const reglas = LIMITES_PUBLICOS.filter((regla) => regla.nombre === 'qr-yape');
    expect(reglas).toHaveLength(1);
    const [regla] = reglas;
    expect({ metodo: regla?.metodo, ttl: regla?.ttl, limite: regla?.limite }).toEqual({
      metodo: 'GET',
      ttl: 60_000,
      limite: LIMITE,
    });
    for (const ruta of ['/academia-a/solicitudes/qr-yape', '/ACADEMIA-A/Solicitudes/QR-Yape/']) {
      expect(regla?.patron.test(ruta), ruta).toBe(true);
    }
    for (const ruta of [
      rutaQrPublico('academia-a'),
      '/academia-a/qr-yape',
      '/academia-a/solicitudes/qr-yape/x',
      '/academia-a/solicitudes/qr-yape.png',
      '/academia-a/solicitudes/foto',
      '/a/b/solicitudes/qr-yape',
    ]) {
      expect(regla?.patron.test(ruta), ruta).toBe(false);
    }
  });
});
