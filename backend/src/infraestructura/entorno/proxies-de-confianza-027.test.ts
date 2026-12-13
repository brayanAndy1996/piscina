// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { claveDeConexion } from '../../comun/http/conexion';
import { ErrorEntorno, validarEntorno } from './index';

// Criterios 1, 2 y 7 de la 027 (lista `PROXIES_DE_CONFIANZA`) y el recorrido de derecha a izquierda del criterio 4, que aquí se comprueba
// contra una aplicación de Express con la lista ya validada: así lo que acepta `validarEntorno` lo acepta de verdad `trust proxy`
// (garantía cruzada del plan, sección 1). Solo usan el contrato público: `validarEntorno(env).PROXIES_DE_CONFIANZA`.

const BASE = {
  DATABASE_URL_APP: 'postgresql://aquagestion_app:clave-inventada@localhost:5432/aquagestion',
  JWT_SECRETO: 'secreto-de-prueba-largo-con-muchos-caracteres-distintos-9876',
};

const MENSAJE =
  'La variable PROXIES_DE_CONFIANZA debe ser una lista de direcciones IP, rangos CIDR o los nombres loopback, linklocal o uniquelocal, separados por comas.';

function problemas(valor: string): readonly string[] {
  try {
    validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: valor });
  } catch (error) {
    if (error instanceof ErrorEntorno) return error.problemas;
    throw error;
  }
  throw new Error(`Se esperaba un ErrorEntorno con el valor "${valor}", pero la validación lo aceptó.`);
}

function lista(valor: string | undefined): readonly string[] {
  return validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: valor }).PROXIES_DE_CONFIANZA as readonly string[];
}

describe('criterio 1: la variable PROXIES_DE_CONFIANZA', () => {
  it('criterio 1: ausente, vacía o solo con espacios, la lista es vacía (el valor por defecto)', () => {
    expect(validarEntorno(BASE).PROXIES_DE_CONFIANZA).toEqual([]);
    expect(lista(undefined)).toEqual([]);
    expect(lista('')).toEqual([]);
    expect(lista('   ')).toEqual([]);
    expect(lista(' \t ')).toEqual([]);
  });

  it('criterio 1: una lista separada por comas, con los espacios de los lados de cada elemento quitados', () => {
    expect(lista('loopback')).toEqual(['loopback']);
    expect(lista(' loopback , 10.0.0.0/8 ')).toEqual(['loopback', '10.0.0.0/8']);
    expect(lista('loopback,linklocal,uniquelocal')).toEqual(['loopback', 'linklocal', 'uniquelocal']);
  });

  it.each([
    '192.0.2.10',
    '203.0.113.7',
    '2001:db8::1',
    '::1',
    '10.0.0.0/8',
    '192.0.2.0/24',
    '203.0.113.7/32',
    '0.0.0.0/8',
    '2001:db8::/32',
    '2001::/16',
    '2001:db8::1/128',
    'loopback',
    'linklocal',
    'uniquelocal',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.0/104',
    '::ffff:0:0/104',
  ])('criterio 1: %s es un elemento válido', (valor) => {
    expect(lista(valor)).toEqual([valor]);
  });

  it('criterio 1: la lista de Cloudflare delante de un proxy local (loopback más varios rangos) es válida', () => {
    const valor = 'loopback, 173.245.48.0/20, 103.21.244.0/22, 2400:cb00::/32, 2606:4700::/32';
    expect(lista(valor)).toEqual([
      'loopback',
      '173.245.48.0/20',
      '103.21.244.0/22',
      '2400:cb00::/32',
      '2606:4700::/32',
    ]);
  });

  it.each([
    ',',
    '  ,  ',
    'loopback,,10.0.0.0/8',
    ',loopback',
    'Loopback',
    'LOOPBACK',
    'uniqueLocal',
    'localhost',
    'proxy-inventado',
    'loopback 10.0.0.0/8',
    '10.0.0.0/33',
    '10.0.0.0/abc',
    '10.0.0.0/',
    '10.0.0.0/-8',
    '256.1.1.1',
    '1.2.3',
    '10.0.0.1:8080',
    '[2001:db8::1]',
    'fe80::1%eth0',
    '2001:db8::/129',
    '2001:db8::/15',
    '::ffff:10.0.0.0/105/1',
  ])(
    'criterio 1: el elemento no válido %j impide arrancar con el mensaje del criterio 1, sin repetir el valor',
    (valor) => {
      const lista = problemas(valor);

      expect(lista).toEqual([MENSAJE]);
      // El mensaje no repite el valor recibido (los espacios no cuentan: se compara el texto recortado).
      const recortado = valor.trim();
      if (recortado.length > 3) expect(lista.join('\n')).not.toContain(recortado);
    },
  );

  it('criterio 1: un elemento no válido junto a uno válido también impide arrancar, y el problema se suma a los demás', () => {
    expect(problemas('loopback, no-es-una-ip')).toEqual([MENSAJE]);
    let todos: readonly string[] = [];
    try {
      validarEntorno({ ...BASE, PUERTO_API: 'x', PROXIES_DE_CONFIANZA: 'no-es-una-ip' });
    } catch (error) {
      if (error instanceof ErrorEntorno) todos = error.problemas;
    }
    expect(todos).toHaveLength(2);
    expect(todos).toContain(MENSAJE);
  });
});

describe('criterio 2: nunca se confía en todo', () => {
  it.each([
    'true',
    'false',
    'TRUE',
    '*',
    'all',
    'ALL',
    '0',
    '1',
    '2',
    '3',
    '10',
    '0.0.0.0/0',
    '::/0',
    '0.0.0.0/7',
    '10.0.0.0/7',
    '128.0.0.0/1',
    '2000::/3',
    '2000::/15',
    '::ffff:0:0/96',
    '::ffff:0:0/103',
    '::ffff:0.0.0.0/96',
  ])('criterio 2: %j impide arrancar con el problema del criterio 1', (valor) => {
    expect(problemas(valor)).toEqual([MENSAJE]);
  });

  it('criterio 2: «true», un número o un rango demasiado amplio impiden arrancar también dentro de una lista con elementos válidos', () => {
    for (const valor of [
      'loopback, true',
      '1, loopback',
      'loopback, 0.0.0.0/0',
      '10.0.0.0/8, ::/0',
      'loopback, 2000::/3',
    ]) {
      expect(problemas(valor), valor).toEqual([MENSAJE]);
    }
  });

  it('criterio 2: los límites exactos (/8 de IPv4, /16 de IPv6 y /104 de IPv6 mapeada) sí se aceptan', () => {
    expect(lista('0.0.0.0/8, 2001::/16, ::ffff:0:0/104')).toEqual(['0.0.0.0/8', '2001::/16', '::ffff:0:0/104']);
  });
});

describe('criterio 7: formas del socket (la función que decide si una dirección es de confianza)', () => {
  /** La función de confianza que Express compila a partir de la lista validada. */
  function confianza(valor: string): (direccion: string, salto: number) => boolean {
    const app = express();
    const proxies = lista(valor);
    expect(proxies.length, 'la lista validada no debe estar vacía').toBeGreaterThan(0);
    app.set('trust proxy', [...proxies]);
    return app.get('trust proxy fn') as (direccion: string, salto: number) => boolean;
  }

  it('criterio 7: 127.0.0.1, ::ffff:127.0.0.1 y ::1 son de confianza con loopback; otras direcciones, no', () => {
    const esDeConfianza = confianza('loopback');

    for (const direccion of ['127.0.0.1', '::ffff:127.0.0.1', '::1', '127.8.9.10']) {
      expect(esDeConfianza(direccion, 0), direccion).toBe(true);
    }
    for (const direccion of ['128.0.0.1', '203.0.113.5', '::ffff:203.0.113.5', '2001:db8::1', '10.1.2.3']) {
      expect(esDeConfianza(direccion, 0), direccion).toBe(false);
    }
  });

  it('criterio 7: ::ffff:10.1.2.3 es de confianza con 10.0.0.0/8 (y 10.1.2.3 también); ::ffff:11.0.0.1 no', () => {
    const esDeConfianza = confianza('10.0.0.0/8');

    expect(esDeConfianza('::ffff:10.1.2.3', 0)).toBe(true);
    expect(esDeConfianza('10.1.2.3', 0)).toBe(true);
    expect(esDeConfianza('11.0.0.1', 0)).toBe(false);
    expect(esDeConfianza('::ffff:11.0.0.1', 0)).toBe(false);
    expect(esDeConfianza('127.0.0.1', 0)).toBe(false);
  });

  it('criterio 7: una dirección sola (192.0.2.10) confía solo en esa dirección, no en el loopback', () => {
    const esDeConfianza = confianza('192.0.2.10');

    expect(esDeConfianza('192.0.2.10', 0)).toBe(true);
    expect(esDeConfianza('::ffff:192.0.2.10', 0)).toBe(true);
    expect(esDeConfianza('192.0.2.11', 0)).toBe(false);
    expect(esDeConfianza('127.0.0.1', 0)).toBe(false);
    expect(esDeConfianza('::1', 0)).toBe(false);
  });

  it('criterio 7: uniquelocal y linklocal cubren sus rangos (IPv4 e IPv6)', () => {
    const local = confianza('uniquelocal');
    for (const direccion of ['10.20.30.40', '172.16.0.1', '172.31.255.255', '192.168.1.1', 'fc00::1', 'fd12:3456::1']) {
      expect(local(direccion, 0), direccion).toBe(true);
    }
    for (const direccion of ['172.32.0.1', '192.169.0.1', '203.0.113.5', '127.0.0.1']) {
      expect(local(direccion, 0), direccion).toBe(false);
    }
    const enlace = confianza('linklocal');
    for (const direccion of ['169.254.1.1', 'fe80::1']) expect(enlace(direccion, 0), direccion).toBe(true);
    for (const direccion of ['169.255.0.1', '10.0.0.1']) expect(enlace(direccion, 0), direccion).toBe(false);
  });
});

describe('criterio 4: la IP del cliente sale de X-Forwarded-For, de derecha a izquierda', () => {
  const servidores: http.Server[] = [];
  afterEach(async () => {
    await Promise.all(servidores.splice(0).map((servidor) => new Promise((resolver) => servidor.close(resolver))));
  });

  /** Una aplicación de Express con la lista validada, que responde `req.ip`; el socket de la prueba es 127.0.0.1. */
  async function ipDeCliente(
    valorDeLaLista: string,
    cabeceras: Record<string, string | string[]>,
  ): Promise<string | undefined> {
    const app = express();
    app.set('trust proxy', [...lista(valorDeLaLista)]);
    app.get('/ip', (solicitud, respuesta) => {
      respuesta.json({ ip: solicitud.ip ?? null });
    });
    const servidor = http.createServer(app);
    servidores.push(servidor);
    await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
    const { port } = servidor.address() as AddressInfo;
    const cuerpo = await new Promise<string>((resolver, rechazar) => {
      const peticion = http.request(
        { host: '127.0.0.1', port, path: '/ip', headers: cabeceras, agent: false },
        (respuesta) => {
          const trozos: Buffer[] = [];
          respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
          respuesta.on('end', () => resolver(Buffer.concat(trozos).toString('utf8')));
        },
      );
      peticion.on('error', rechazar);
      peticion.end();
    });
    return (JSON.parse(cuerpo) as { ip: string | null }).ip ?? undefined;
  }

  const LISTA = 'loopback, 10.0.0.0/8';

  it('criterio 4 a: un solo valor da esa dirección', async () => {
    expect(await ipDeCliente(LISTA, { 'x-forwarded-for': '203.0.113.5' })).toBe('203.0.113.5');
  });

  it('criterio 4 b: lo que el cliente escribió a la izquierda no cuenta', async () => {
    expect(await ipDeCliente(LISTA, { 'x-forwarded-for': '198.51.100.9, 203.0.113.5' })).toBe('203.0.113.5');
  });

  it('criterio 4 c: un salto de confianza a la derecha (10.1.2.3) se salta', async () => {
    expect(await ipDeCliente(LISTA, { 'x-forwarded-for': '203.0.113.5, 10.1.2.3' })).toBe('203.0.113.5');
  });

  it('criterio 4 d: el propio loopback a la derecha se salta', async () => {
    expect(await ipDeCliente(LISTA, { 'x-forwarded-for': '203.0.113.5, 127.0.0.1' })).toBe('203.0.113.5');
  });

  it('criterio 4 e: dos cabeceras X-Forwarded-For separadas se leen como una sola lista, en orden', async () => {
    expect(await ipDeCliente(LISTA, { 'x-forwarded-for': ['198.51.100.9', '203.0.113.5'] })).toBe('203.0.113.5');
  });

  it('criterio 4 f: una IPv6 da esa IPv6 y su clave de conexión es el bloque /64', async () => {
    const ip = await ipDeCliente(LISTA, { 'x-forwarded-for': '2001:db8:1:2::7' });

    expect(ip).toBe('2001:db8:1:2::7');
    expect(claveDeConexion(ip ?? '')).toBe('2001:db8:1:2::/64');
  });

  it('criterio 4 g: X-Real-IP, CF-Connecting-IP, True-Client-IP y Forwarded se ignoran también con proxies de confianza', async () => {
    expect(
      await ipDeCliente(LISTA, {
        'x-forwarded-for': '203.0.113.5',
        'cf-connecting-ip': '198.51.100.1',
        'x-real-ip': '198.51.100.2',
        'true-client-ip': '198.51.100.3',
        forwarded: 'for=198.51.100.4',
      }),
    ).toBe('203.0.113.5');
  });

  it('criterio 5: si el socket no está en la lista, la cabecera se ignora y la IP es el socket', async () => {
    expect(await ipDeCliente('192.0.2.10', { 'x-forwarded-for': '203.0.113.5' })).toBe('127.0.0.1');
  });

  it('criterio 6: un socket de confianza sin X-Forwarded-For da el socket', async () => {
    expect(await ipDeCliente(LISTA, {})).toBe('127.0.0.1');
  });

  it('criterio 3: con la lista vacía (valor por defecto), ninguna cabecera cambia nada: la IP es el socket', async () => {
    expect(
      await ipDeCliente('', {
        'x-forwarded-for': '203.0.113.5',
        'cf-connecting-ip': '198.51.100.1',
        'x-real-ip': '198.51.100.2',
        'true-client-ip': '198.51.100.3',
        forwarded: 'for=198.51.100.4',
      }),
    ).toBe('127.0.0.1');
  });
});
