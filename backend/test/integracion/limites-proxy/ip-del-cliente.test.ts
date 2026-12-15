// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configurarApp } from '../../../src/crear-app';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerCajas, cuerpoApertura } from '../../utilidades/caja';
import { crearEscenarioInscripcion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import {
  type AppLimites,
  type Cabeceras,
  cuantos429,
  CLAVE_EQUIVOCADA,
  crearAppLimites,
  desdeIp,
  estadoDeUnFallo,
  fallarIngresos,
} from '../../utilidades/limites-proxy';
import { AHORA_PRUEBAS, CLAVE_COMUN, cookieDeUsuario } from '../../utilidades/usuarios';

// Criterios 3 a 8 y 10 de la 027 (crítico): la IP del cliente es el socket salvo cuando el socket es un proxy de confianza de
// `PROXIES_DE_CONFIANZA`; solo entonces se lee `X-Forwarded-For`, de derecha a izquierda. Se mide con el límite de fallos del ingreso a una
// academia (criterio 12): 10 fallos de una misma conexión bloquean la siguiente petición con 429. Cada caso usa una IP distinta de cliente
// para no compartir contador. El socket de las pruebas es 127.0.0.1 (ver `utilidades/limites-proxy.ts`).

let e: EscenarioInscripcion;
beforeAll(async () => {
  e = await crearEscenarioInscripcion();
});

/** Hace 10 fallos con `cabeceras(i)`; después, una petición con `mismaIp` debe dar 429 y otra con `otraIp`, no. */
async function comprobarBloqueo(
  api: AppLimites,
  cabeceras: (i: number) => Cabeceras,
  mismaIp: Cabeceras,
  otraIp: Cabeceras,
): Promise<void> {
  const fallos = await fallarIngresos(api, 10, cabeceras);
  expect(fallos, 'los 10 primeros ingresos fallidos responden 401').toEqual(Array<number>(10).fill(401));
  expect(await estadoDeUnFallo(api, mismaIp), 'la 11.ª de la misma IP del cliente').toBe(429);
  expect(await estadoDeUnFallo(api, otraIp), 'otra IP del cliente, no bloqueada').toBe(401);
}

describe('criterio 3: sin proxies de confianza, todo como hoy', () => {
  let api: AppLimites;
  afterEach(async () => {
    await api?.cerrar();
  });

  /** Valores distintos de las cinco cabeceras en cada petición. */
  const cabecerasFalsas = (i: number): Cabeceras => ({
    'x-forwarded-for': `203.0.113.${i + 1}, 198.51.100.${i + 1}`,
    'x-real-ip': `198.51.100.${i + 20}`,
    'cf-connecting-ip': `198.51.100.${i + 40}`,
    'true-client-ip': `198.51.100.${i + 60}`,
    forwarded: `for=198.51.100.${i + 80};proto=https`,
  });

  it('criterio 3: con la lista ausente, 11 ingresos con clave equivocada y cabeceras distintas dan 10 × 401 y el 11.º 429', async () => {
    api = await crearAppLimites();

    const estados = await fallarIngresos(api, 11, cabecerasFalsas);

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 3: con la lista vacía o solo con espacios, igual', async () => {
    api = await crearAppLimites({ proxies: '   ' });

    const estados = await fallarIngresos(api, 11, cabecerasFalsas);

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 3: el límite del ingreso de la plataforma tampoco se salta con cabeceras: 11 ingresos, el 11.º responde 429', async () => {
    api = await crearAppLimites();
    const estados: number[] = [];
    for (let i = 0; i < 11; i++) {
      estados.push(
        (await api.ingresarPlataforma(`nadie${i}@aquagestion.test`, CLAVE_EQUIVOCADA, cabecerasFalsas(i))).status,
      );
    }

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 3: un envío público con X-Forwarded-For desde un socket que no es de confianza cuenta con el socket: el 11.º envío de la hora responde 429 aunque la cabecera cambie', async () => {
    api = await crearAppLimites();
    const estados: number[] = [];
    for (let i = 0; i < 11; i++) {
      estados.push((await api.post('/api/a/academia-a/inscripcion', {}, desdeIp(`203.0.113.${100 + i}`))).status);
    }

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(400));
    expect(estados[10]).toBe(429);
  });
});

describe('criterio 4: con proxies de confianza, la IP sale de X-Forwarded-For de derecha a izquierda', () => {
  // Una aplicación por prueba: así una prueba que falla no deja el contador agotado para las demás.
  let api: AppLimites;
  beforeEach(async () => {
    api = await crearAppLimites({ proxies: 'loopback, 10.0.0.0/8' });
  });
  afterEach(async () => {
    await api?.cerrar();
  });

  it('criterio 4 a: 203.0.113.11 da 203.0.113.11 (y no el socket: otra IP del cliente sigue pudiendo ingresar)', async () => {
    await comprobarBloqueo(api, () => desdeIp('203.0.113.11'), desdeIp('203.0.113.11'), desdeIp('203.0.113.111'));
  });

  it('criterio 4 b: 198.51.100.9, 203.0.113.12 da 203.0.113.12: lo que el cliente escribió a la izquierda no cuenta', async () => {
    await comprobarBloqueo(
      api,
      (i) => desdeIp(`198.51.100.${i + 1}`, '203.0.113.12'),
      desdeIp('198.51.100.200', '203.0.113.12'),
      desdeIp('198.51.100.1', '203.0.113.112'),
    );
  });

  it('criterio 4 c: 203.0.113.13, 10.1.2.3 da 203.0.113.13 (10.1.2.3 es un salto de confianza)', async () => {
    await comprobarBloqueo(
      api,
      () => desdeIp('203.0.113.13', '10.1.2.3'),
      desdeIp('203.0.113.13', '10.9.9.9'),
      desdeIp('203.0.113.113', '10.1.2.3'),
    );
  });

  it('criterio 4 d: 203.0.113.14, 127.0.0.1 da 203.0.113.14', async () => {
    await comprobarBloqueo(
      api,
      () => desdeIp('203.0.113.14', '127.0.0.1'),
      desdeIp('203.0.113.14'),
      desdeIp('203.0.113.114', '127.0.0.1'),
    );
  });

  it('criterio 4 e: dos cabeceras X-Forwarded-For separadas se leen como una sola lista, en orden', async () => {
    await comprobarBloqueo(
      api,
      (i) => ({ 'x-forwarded-for': [`198.51.100.${i + 1}`, '203.0.113.15'] }),
      { 'x-forwarded-for': ['198.51.100.250', '203.0.113.15'] },
      { 'x-forwarded-for': ['203.0.113.15', '203.0.113.115'] },
    );
  });

  it('criterio 4 f y 16: una IPv6 se cuenta por su bloque /64: 10 fallos de direcciones distintas del bloque bloquean otra del mismo bloque y no a otro bloque', async () => {
    await comprobarBloqueo(
      api,
      (i) => desdeIp(`2001:db8:1:2::${(i + 1).toString(16)}`),
      desdeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd'),
      desdeIp('2001:db8:1:3::1'),
    );
  });

  it('criterio 4 g: CF-Connecting-IP, X-Real-IP, True-Client-IP y Forwarded se ignoran: la IP es la de X-Forwarded-For', async () => {
    await comprobarBloqueo(
      api,
      (i) => ({
        'x-forwarded-for': '203.0.113.16',
        'cf-connecting-ip': `198.51.100.${i + 1}`,
        'x-real-ip': `198.51.100.${i + 30}`,
        'true-client-ip': `198.51.100.${i + 60}`,
        forwarded: `for=198.51.100.${i + 90}`,
      }),
      { 'x-forwarded-for': '203.0.113.16', 'cf-connecting-ip': '198.51.100.201' },
      // Otra IP de cliente, pero con los valores de las demás cabeceras que ya usó la que está bloqueada.
      { 'x-forwarded-for': '203.0.113.116', 'cf-connecting-ip': '198.51.100.1', forwarded: 'for=198.51.100.90' },
    );
  });

  it('criterio 4: el valor de la lista se reparte en todo el sistema: la misma IP del cliente no ingresa con éxito mientras está bloqueada, y otra sí (también en otra academia)', async () => {
    const fallos = await fallarIngresos(api, 10, () => desdeIp('203.0.113.17'));
    expect(fallos).toEqual(Array<number>(10).fill(401));

    const bloqueada = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.17'));
    const otraAcademiaMismaIp = await api.ingresar(
      'academia-b',
      e.secretariaB.dni,
      CLAVE_COMUN,
      desdeIp('203.0.113.17'),
    );
    const libre = await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN, desdeIp('203.0.113.117'));

    expect(bloqueada.status).toBe(429);
    expect(otraAcademiaMismaIp.status).toBe(429);
    expect(libre.status).toBe(200);
  });
});

describe('criterio 5: un cliente que llega directo no elige su IP', () => {
  let api: AppLimites;
  afterEach(async () => {
    await api?.cerrar();
  });

  it('criterio 5: con la lista 192.0.2.10 (que no incluye el socket), 11 ingresos con valores distintos de X-Forwarded-For dan 10 × 401 y el 11.º 429', async () => {
    api = await crearAppLimites({ proxies: '192.0.2.10' });

    const estados = await fallarIngresos(api, 11, (i) => desdeIp(`203.0.113.${i + 1}`));

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 5: tampoco con una cadena de varias direcciones, que incluye la de la lista', async () => {
    api = await crearAppLimites({ proxies: '192.0.2.10' });

    const estados = await fallarIngresos(api, 11, (i) => desdeIp(`198.51.100.${i + 1}`, '203.0.113.5', '192.0.2.10'));

    expect(cuantos429(estados.slice(0, 10))).toBe(0);
    expect(estados[10]).toBe(429);
  });
});

describe('criterio 6: un proxy de confianza sin cabecera', () => {
  let api: AppLimites;
  afterEach(async () => {
    await api?.cerrar();
  });

  it('criterio 6: sin X-Forwarded-For, la IP del cliente es el socket: 10 fallos sin cabecera bloquean al socket y no a un cliente que sí llega con su cabecera', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const fallos = await fallarIngresos(api, 10);
    const delSocket = await estadoDeUnFallo(api);
    const conCabecera = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.60'));

    expect(fallos).toEqual(Array<number>(10).fill(401));
    expect(delSocket).toBe(429);
    expect(conCabecera.status).toBe(200);
  });

  it('criterio 6: las otras cabeceras (CF-Connecting-IP, X-Real-IP…) no cambian la IP del socket aunque el proxy sea de confianza', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const estados = await fallarIngresos(api, 11, (i) => ({
      'cf-connecting-ip': `198.51.100.${i + 1}`,
      'x-real-ip': `198.51.100.${i + 30}`,
      'true-client-ip': `198.51.100.${i + 60}`,
      forwarded: `for=198.51.100.${i + 90}`,
    }));

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });
});

describe('criterio 8: una dirección elegida que no es una IP', () => {
  let api: AppLimites;
  // Cada caso usa su propia aplicación: la clave `sin-ip-valida` es una sola por aplicación.
  afterEach(async () => {
    await api?.cerrar();
  });

  const NO_IP = [
    'unknown',
    '203.0.113.5:4711',
    '[2001:db8::1]',
    'para-nadie',
    'unknown',
    '203.0.113.5:80',
    '[::1]',
    'x',
    '_oculto',
    'unknown',
  ];

  it('criterio 8: en el ingreso, todas las direcciones que no son IP cuentan con una sola clave: 10 fallos con textos distintos bloquean al 11.º con otro texto, sin 5xx, y un cliente con IP válida no se ve afectado', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const fallos = await fallarIngresos(api, 10, (i) => desdeIp(NO_IP[i] ?? 'unknown'));
    const onceava = await estadoDeUnFallo(api, desdeIp('texto-que-nunca-se-uso'));
    const conIpValida = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.80'));

    expect(fallos, 'ningún 5xx ni 429 en los 10 primeros').toEqual(Array<number>(10).fill(401));
    expect(onceava).toBe(429);
    expect(conIpValida.status).toBe(200);
  });

  it('criterio 8: la clave compartida no depende del texto recibido: con textos siempre nuevos, el 11.º también responde 429', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const estados = await fallarIngresos(api, 11, (i) => desdeIp(`no-soy-una-ip-${i}`));

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 8: en las rutas públicas (consulta de seguimiento, 10 por minuto) también cuentan con la clave compartida', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const estados: number[] = [];
    for (let i = 0; i < 11; i++) {
      estados.push(
        (
          await api.post(
            '/api/a/academia-a/solicitudes/consulta',
            { token: 'A'.repeat(43) },
            desdeIp(NO_IP[i % NO_IP.length] ?? 'unknown'),
          )
        ).status,
      );
    }
    const conIpValida = await api.post(
      '/api/a/academia-a/solicitudes/consulta',
      { token: 'A'.repeat(43) },
      desdeIp('203.0.113.81'),
    );

    expect(cuantos429(estados.slice(0, 10)), 'las 10 primeras no reciben 429').toBe(0);
    expect(estados.every((estado) => estado < 500)).toBe(true);
    expect(estados[10]).toBe(429);
    expect(conIpValida.status).not.toBe(429);
  });

  it('criterio 8: la operación que audita falla y no escribe nada (criterio 152 de 001): abrir una caja con una dirección que no es IP no deja caja ni auditoría', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const cookie = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);

    const respuesta = await api.pedir('POST', '/api/cajas', {
      cuerpo: cuerpoApertura(),
      headers: { ...desdeIp('unknown'), cookie },
    });

    expect(respuesta.status, respuesta.texto).toBeGreaterThanOrEqual(400);
    expect(await leerCajas(e.A.id)).toEqual([]);
    expect(await leerAuditoriaDeAcademia(e.A.id, 'CAJA_ABIERTA')).toEqual([]);
  });
});

describe('criterio 10: la configuración se aplica a la aplicación real, sin cambiar la firma de configurarApp', () => {
  let api: AppLimites;
  afterEach(async () => {
    await api?.cerrar();
  });

  it('criterio 10: configurarApp recibe solo la aplicación', () => {
    expect(configurarApp.length).toBe(1);
  });

  it('criterio 10: una prueba que después pone app.set("trust proxy", "loopback") (como crearAppConIpPorCabecera) sigue leyendo X-Forwarded-For', async () => {
    api = await crearAppLimites();
    api.app.set('trust proxy', 'loopback');

    await comprobarBloqueo(api, () => desdeIp('203.0.113.18'), desdeIp('203.0.113.18'), desdeIp('203.0.113.118'));
  });

  it('criterio 10: con la lista de la variable, la aplicación real ya lee la cabecera sin que nadie toque trust proxy', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    await comprobarBloqueo(api, () => desdeIp('203.0.113.19'), desdeIp('203.0.113.19'), desdeIp('203.0.113.119'));
  });
});
