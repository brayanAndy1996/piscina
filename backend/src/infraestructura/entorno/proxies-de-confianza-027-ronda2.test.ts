// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import express from 'express';
import { describe, expect, it } from 'vitest';
import { ErrorEntorno, validarEntorno } from './index';

// Ataque adversarial, ronda 2, F-2 (027, criterios 1 y 2): la lista `PROXIES_DE_CONFIANZA` solo puede dejar pasar lo que `trust proxy` de
// Express acepta. Una IPv6 con la IPv4 al final fuera de `::ffff:` (`::1.2.3.4`, `64:ff9b::192.0.2.1/96`) hacía que `validarEntorno` la
// aceptara y que `configurarApp` cayera después con un `TypeError` de `proxy-addr`: la API debe negarse a arrancar con el mensaje del
// criterio 1, sin repetir el valor.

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

describe('ronda 2, F-2: IPv6 con la IPv4 al final fuera de ::ffff:', () => {
  it.each(['::1.2.3.4', '64:ff9b::192.0.2.1/96', '::1.2.3.4/104'])(
    'ronda 2, F-2: %s impide arrancar con el mensaje del criterio 1, sin repetir el valor',
    (valor) => {
      const lista = problemas(valor);

      expect(lista).toEqual([MENSAJE]);
      expect(lista.join('\n')).not.toContain(valor);
    },
  );

  it('ronda 2, F-2: también impide arrancar dentro de una lista con elementos válidos', () => {
    expect(problemas('loopback, 64:ff9b::192.0.2.1/96')).toEqual([MENSAJE]);
    expect(problemas('::1.2.3.4, 10.0.0.0/8')).toEqual([MENSAJE]);
  });

  it('ronda 2, F-2: lo que acepta validarEntorno lo acepta trust proxy de Express: ninguna forma rara llega a lanzar un TypeError', () => {
    const casos = [
      '::1.2.3.4',
      '::1.2.3.4/104',
      '::0:1.2.3.4/120',
      '1:2:3:4:5:6:1.2.3.4',
      '64:ff9b::1.2.3.4/96',
      '64:ff9b::192.0.2.1/96',
      '1:2:3:4:5:6:7:8/16',
      '0001::/16',
      '::ffff:1.2.3.4',
      '::ffff:1.2.3.4/128',
      '::ffff:0:1.2.3.4/120',
      '::ffff:255.255.255.255/104',
      '::FFFF:1.2.3.4/104',
      '2001:DB8::/32',
      '1::2:3:4:5:6:7',
      '::1/128',
      'fe80::1/64',
      '1:0:0:0:0:0:0:0/16',
    ];
    for (const caso of casos) {
      let lista: readonly string[];
      try {
        lista = validarEntorno({ ...BASE, PROXIES_DE_CONFIANZA: caso }).PROXIES_DE_CONFIANZA;
      } catch (error) {
        expect(error, `«${caso}» solo puede rechazarse con ErrorEntorno`).toBeInstanceOf(ErrorEntorno);
        continue;
      }
      const app = express();
      expect(() => app.set('trust proxy', [...lista]), `«${caso}» pasó la validación`).not.toThrow();
    }
  });
});
