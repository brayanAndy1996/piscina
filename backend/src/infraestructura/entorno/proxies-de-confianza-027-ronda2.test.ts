// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import express from 'express';
import { describe, expect, it } from 'vitest';
import { ErrorEntorno, validarEntorno } from './index';

// Criterio 32 de la 027 (ataque ronda 1, F-2; DT-14), partes a y b: la lista `PROXIES_DE_CONFIANZA` solo puede dejar pasar lo que `trust proxy`
// de Express acepta. Una IPv6 con la IPv4 al final solo se acepta en la forma mapeada `::ffff:a.b.c.d` (con prefijo de 104 a 128 si es un
// rango); cualquier otra forma impide arrancar con el mensaje del criterio 1, sin repetir el valor. La parte c (la aplicación no cae con un
// `TypeError`) está en `backend/test/integracion/limites-proxy/ronda2.test.ts`.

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

const RECHAZADAS = [
  '::1.2.3.4',
  '::1.2.3.4/104',
  '64:ff9b::192.0.2.1/96',
  '64:ff9b::1.2.3.4/96',
  '::0:1.2.3.4/120',
  '1:2:3:4:5:6:1.2.3.4',
  '::ffff:0:1.2.3.4/120',
];

/** Elementos que las pruebas de los criterios 1, 2, 26 y 32 exigen aceptar (la IPv4 con puntos, solo en la forma mapeada). */
const ACEPTADAS = [
  '::ffff:1.2.3.4',
  '::ffff:1.2.3.4/128',
  '::ffff:1.2.3.4/120',
  '::ffff:1.2.3.4/104',
  '::FFFF:1.2.3.4/104',
  '::FfFf:1.2.3.4',
  '::ffff:255.255.255.255/104',
  '::ffff:10.0.0.0/104',
  '::ffff:127.0.0.1',
  // Las mismas direcciones escritas solo en hexadecimal siguen los criterios 1 y 2.
  '::102:304',
  '64:ff9b::c000:201/96',
  '::ffff:0102:0304',
  // Formas de los criterios 1, 2 y 26.
  'loopback',
  'linklocal',
  'uniquelocal',
  '192.0.2.10',
  '10.0.0.0/8',
  '0.0.0.0/8',
  '203.0.113.7/32',
  '2001:db8::1',
  '2001:db8::/32',
  '2001::/16',
  '2001:DB8::/32',
  '::1',
  '::1/128',
  'fe80::1/64',
  '::ffff:0:0/104',
  '173.245.48.0/20',
  '2400:cb00::/32',
];

describe('criterio 32 a: IPv6 con la IPv4 al final fuera de ::ffff:', () => {
  it.each(RECHAZADAS)(
    'criterio 32 a: %s impide arrancar con el mensaje del criterio 1, sin repetir el valor',
    (valor) => {
      const lista = problemas(valor);

      expect(lista).toEqual([MENSAJE]);
      expect(lista.join('\n')).not.toContain(valor);
    },
  );

  it.each(RECHAZADAS)(
    'criterio 32 a: %s impide arrancar también dentro de una lista con elementos válidos',
    (valor) => {
      const lista = problemas(`loopback, ${valor}, 10.0.0.0/8`);

      expect(lista).toEqual([MENSAJE]);
      expect(lista.join('\n')).not.toContain(valor);
    },
  );

  it.each(['::FFFF:1.2.3.4', '::ffff:1.2.3.4/128', '::FFFF:1.2.3.4/104', '::ffff:255.255.255.255/104'])(
    'criterio 32 a: la forma mapeada %s se acepta (y se devuelve tal cual)',
    (valor) => {
      expect(validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: valor }).PROXIES_DE_CONFIANZA).toEqual([valor]);
    },
  );

  it.each([
    '::ffff:1.2.3.4/103',
    '::ffff:1.2.3.4/96',
    '::ffff:1.2.3.4/129',
    '::ffff:1.2.3.4/0',
    '::ffff:1.2.3.999',
    '::ffff:1.2.3',
  ])('criterio 32 a: %s sigue rechazándose (prefijo fuera de 104 a 128 o IPv4 mal formada)', (valor) => {
    expect(problemas(valor)).toEqual([MENSAJE]);
  });
});

describe('criterio 32 b: garantía cruzada con Express', () => {
  it.each(ACEPTADAS)(
    'criterio 32 b: %s se acepta en validarEntorno y se aplica con trust proxy sin lanzar',
    (valor) => {
      const lista = validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: valor }).PROXIES_DE_CONFIANZA;

      expect(lista).toEqual([valor]);
      const app = express();
      expect(() => app.set('trust proxy', [...lista])).not.toThrow();
    },
  );

  it('criterio 32 b: todos los aceptados juntos en una sola lista también se aplican sin lanzar', () => {
    const lista = validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: ACEPTADAS.join(', ') }).PROXIES_DE_CONFIANZA;

    expect(lista).toEqual(ACEPTADAS);
    expect(() => express().set('trust proxy', [...lista])).not.toThrow();
  });

  it('criterio 32 b: ningún valor, aceptado o rechazado, llega a lanzar un TypeError: o ErrorEntorno, o Express lo aplica', () => {
    for (const caso of [
      ...RECHAZADAS,
      ...ACEPTADAS,
      '1:2:3:4:5:6:7:8/16',
      '0001::/16',
      '1::2:3:4:5:6:7',
      '1:0:0:0:0:0:0:0/16',
    ]) {
      let lista: readonly string[];
      try {
        lista = validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: caso }).PROXIES_DE_CONFIANZA;
      } catch (error) {
        expect(error, `«${caso}» solo puede rechazarse con ErrorEntorno`).toBeInstanceOf(ErrorEntorno);
        continue;
      }
      expect(() => express().set('trust proxy', [...lista]), `«${caso}» pasó la validación`).not.toThrow();
    }
  });
});
