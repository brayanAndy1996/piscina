// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { claveDeLimite } from './ip-del-cliente';

// Criterios 8 y 16 de la 027: la clave con la que cuentan todos los límites de peticiones es la clave de conexión de la IP del cliente
// (`req.ip`, criterio 59 de 005) o, si esa dirección no es una IP, la clave compartida `sin-ip-valida`: nunca el texto recibido, para que
// nadie pueda crear contadores nuevos a voluntad (DT-8). Contrato del plan (sección 3): `claveDeLimite(solicitud: Request): string`
// en `backend/src/comun/http/ip-del-cliente.ts`; lee solo `solicitud.ip`.

const solicitudCon = (ip: string | undefined): Request => ({ ip }) as unknown as Request;

describe('claveDeLimite (criterios 8 y 16)', () => {
  it.each([
    ['203.0.113.5', '203.0.113.5'],
    ['::ffff:203.0.113.5', '203.0.113.5'],
    ['2001:db8:1:2::7', '2001:db8:1:2::/64'],
    ['2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:db8:1:2::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
    ['::1', '::/64'],
  ])('criterio 16: la IP %s da la clave de conexión %s', (ip, esperada) => {
    expect(claveDeLimite(solicitudCon(ip))).toBe(esperada);
  });

  it('criterio 16: 203.0.113.1 y ::ffff:203.0.113.1 comparten clave; dos bloques /64 distintos, no', () => {
    expect(claveDeLimite(solicitudCon('203.0.113.1'))).toBe(claveDeLimite(solicitudCon('::ffff:203.0.113.1')));
    expect(claveDeLimite(solicitudCon('2001:db8:1:2::1'))).toBe(claveDeLimite(solicitudCon('2001:db8:1:2:aaaa::9')));
    expect(claveDeLimite(solicitudCon('2001:db8:1:2::1'))).not.toBe(claveDeLimite(solicitudCon('2001:db8:1:3::1')));
  });

  it('criterio 16: la zona de una IPv6 de enlace local no cambia la clave', () => {
    expect(claveDeLimite(solicitudCon('fe80::1%eth0'))).toBe(claveDeLimite(solicitudCon('fe80::1')));
  });

  it.each([
    undefined,
    '',
    'unknown',
    '_hidden',
    '203.0.113.5:4711',
    '[2001:db8::1]',
    '[2001:db8::1]:443',
    '203.0.113.5, 198.51.100.1',
    '999.1.1.1',
    '2001:db8::zz',
    'for=203.0.113.5',
    ' 203.0.113.5',
    'x'.repeat(500),
  ])('criterio 8: la dirección %j no es una IP y da la clave compartida sin-ip-valida', (ip) => {
    expect(claveDeLimite(solicitudCon(ip))).toBe('sin-ip-valida');
  });

  it('criterio 8: dos textos distintos que no son IP dan exactamente la misma clave (no se crean contadores nuevos a voluntad)', () => {
    const claves = new Set(
      ['unknown', 'otro-texto', '203.0.113.5:1', '[::1]', 'a'.repeat(40)].map((ip) => claveDeLimite(solicitudCon(ip))),
    );

    expect([...claves]).toEqual(['sin-ip-valida']);
  });
});
