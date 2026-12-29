// spec: 043-pagos-pendientes (pruebas protegidas)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Criterio 12 (crítico, DT-11; falla F1 de la ronda 1): para reactivar, a la cuenta no le debe tocar estar bloqueada SIN CONTAR los pagos en revisión. Esta prueba fija, con la firma pública de `estadoDeLaCuenta`, la pregunta que responde eso: sin bloqueo guardado y con
// `pagoEnRevision: false`, `BLOQUEADA` desde el día 16. Con `pagoEnRevision: true` la misma cuenta da `EN_REVISION` cualquier día, así que ese resultado no sirve para decidir la reactivación. La función ya se comporta así (la prueba pasa antes y después de corregir F1): la falla está en quien
// reactiva y lee, y la cubre `test/integracion/cuenta-pago/c-reactivar-con-pago-en-revision.test.ts`.

type Funcion = (entrada: {
  hoy: string;
  ultimoDiaCubierto: string | null;
  pagoEnRevision: boolean;
  permisoVigente: boolean;
  bloqueoGuardado: null;
  inactivo: boolean;
}) => { estado: string };

async function cargar(): Promise<Funcion> {
  const ruta = path.join(__dirname, 'cuenta.ts');
  const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  const funcion = modulo['estadoDeLaCuenta'];
  if (typeof funcion !== 'function') {
    throw new Error('Falta la funcionalidad de la 043a: "cuentas/dominio/cuenta.ts" no exporta estadoDeLaCuenta.');
  }
  return funcion as Funcion;
}

async function estado(hoy: string, ultimoDiaCubierto: string, pagoEnRevision: boolean): Promise<string> {
  return (await cargar())({
    hoy,
    ultimoDiaCubierto,
    pagoEnRevision,
    permisoVigente: false,
    bloqueoGuardado: null,
    inactivo: false,
  }).estado;
}

describe.each(['UTC', 'Asia/Tokyo'])('043, lo que decide la reactivación con TZ=%s', (zona) => {
  const original = process.env['TZ'];
  beforeEach(() => {
    process.env['TZ'] = zona;
  });
  afterEach(() => {
    if (original === undefined) delete process.env['TZ'];
    else process.env['TZ'] = original;
  });

  // Febrero pagado y sin reactivar (L = 28/02) y un Yape de marzo sin aprobar.
  it.each([
    ['2027-03-10', 'RENUEVA'],
    ['2027-03-15', 'POR_BLOQUEAR'],
    ['2027-03-16', 'BLOQUEADA'],
    ['2027-03-20', 'BLOQUEADA'],
  ])('el %s, sin contar el pago en revisión: %s; contándolo: EN_REVISION', async (hoy, sinContarlo) => {
    expect(await estado(hoy, '2027-02-28', false)).toBe(sinContarlo);
    expect(await estado(hoy, '2027-02-28', true)).toBe('EN_REVISION');
  });

  it('con marzo aprobado (L = 31/03), el 20/03 ya no le toca estar bloqueada', async () => {
    expect(await estado('2027-03-20', '2027-03-31', false)).toBe('SIN_AVISO');
  });
});
