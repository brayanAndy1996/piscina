// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ErrorEntorno } from '../../../src/infraestructura/entorno';
import {
  type AppLimites,
  CLAVE_EQUIVOCADA,
  codigoDeLimites,
  crearAppLimites,
  fallarIngresos,
} from '../../utilidades/limites-proxy';
import { CLAVE_COMUN, crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Ataque adversarial, ronda 1 de la 027 (criterios 31 y 32).
//
// Criterio 31 (F-1; criterios 11, 12 y 14): una petición rechazada por el límite de fallos (429) no cuenta como fallo, no alarga el bloqueo y tampoco
// suma al límite de 60 peticiones por minuto. Hoy los rechazos sí suman: 10 fallos y 51 reintentos con la clave correcta durante el
// bloqueo pasan las 60 peticiones y dejan a la conexión bloqueada otros 60 segundos. Se usa un reloj falso que solo cambia `Date` (el
// almacén en memoria usa el reloj del proceso), como en `conexiones.test.ts`.
//
// Criterio 32 c (F-2; criterios 1 y 2): una lista con una IPv6 con la IPv4 al final (`::1.2.3.4`) impide arrancar con un `ErrorEntorno`, y nunca con un
// `TypeError` de `proxy-addr` al configurar la aplicación.

const T0 = new Date('2026-12-13T15:00:00.000Z').getTime();

let e: Escenario;
beforeAll(async () => {
  e = await crearEscenario();
});

let api: AppLimites | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await api?.cerrar();
  api = undefined;
});

async function iniciarConRelojFalso(): Promise<AppLimites> {
  const creada = await crearAppLimites();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  return creada;
}

describe('criterio 31: un rechazo de un límite del ingreso no cuenta en el otro', () => {
  it('criterio 31 a: 10 fallos, 51 reintentos con la clave correcta a los 45 s (429) y, a los 63 s del 10.º fallo y sin fallos nuevos, el ingreso con la clave correcta responde 200', async () => {
    api = await iniciarConRelojFalso();
    const fallos = await fallarIngresos(api, 10);
    expect(fallos).toEqual(Array<number>(10).fill(401));

    vi.setSystemTime(T0 + 45_000);
    const rechazos: number[] = [];
    for (let i = 0; i < 51; i++)
      rechazos.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN)).status);
    expect(rechazos, 'los 51 reintentos durante el bloqueo').toEqual(Array<number>(51).fill(429));

    vi.setSystemTime(T0 + 63_000);
    const despues = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);

    expect(despues.status, `a los 63 s: ${despues.texto}`).toBe(200);
  });

  it('criterio 31 b: tras 51 rechazos del límite de fallos, la conexión conserva sus 60 ingresos con éxito por minuto (el 61.º responde 429)', async () => {
    api = await iniciarConRelojFalso();
    await fallarIngresos(api, 10);
    vi.setSystemTime(T0 + 30_000);
    for (let i = 0; i < 51; i++) {
      const rechazo = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
      expect(rechazo.status, `rechazo ${i + 1}`).toBe(429);
    }

    // Pasados 60 s del 10.º fallo ya no hay fallos vigentes; los 51 rechazos de hace 31 s no deben restar peticiones al minuto.
    vi.setSystemTime(T0 + 61_000);
    const estados: number[] = [];
    for (let i = 0; i < 60; i++)
      estados.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN)).status);
    const siguiente = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);

    expect(estados, 'los 60 ingresos con éxito').toEqual(Array<number>(60).fill(200));
    expect(siguiente.status).toBe(429);
    expect(codigoDeLimites(siguiente)).toBe('DEMASIADAS_SOLICITUDES');
  });

  it('criterio 31 c: los rechazos tampoco cuentan como fallos: tras 20 rechazos y el fin del bloqueo, hacen falta otros 10 fallos para volver a bloquear', async () => {
    api = await iniciarConRelojFalso();
    await fallarIngresos(api, 10);
    vi.setSystemTime(T0 + 30_000);
    for (let i = 0; i < 20; i++) await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_EQUIVOCADA);

    vi.setSystemTime(T0 + 61_000);
    const nuevos = await fallarIngresos(api, 10);
    const siguiente = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);

    expect(nuevos).toEqual(Array<number>(10).fill(401));
    expect(siguiente.status).toBe(429);
  });
});

describe('criterio 31 d y e: los rechazos del límite de 60 no cuentan como fallos y los rechazos no acumulan estado', () => {
  it('criterio 31 d: 60 ingresos con éxito y un 61.º (429) en el mismo instante; a los 30 s, 10 ingresos más (429); a los 61 s, un ingreso con la clave correcta responde 200', async () => {
    api = await iniciarConRelojFalso();
    const exitos: number[] = [];
    for (let i = 0; i < 60; i++) exitos.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN)).status);
    const primero = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    expect(exitos, 'los 60 ingresos con éxito').toEqual(Array<number>(60).fill(200));
    expect(primero.status, 'el 61.º').toBe(429);

    vi.setSystemTime(T0 + 30_000);
    for (let i = 0; i < 10; i++) {
      const rechazo = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
      expect(rechazo.status, `rechazo ${i + 1} a los 30 s`).toBe(429);
    }

    vi.setSystemTime(T0 + 61_000);
    const despues = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);

    expect(despues.status, `a los 61 s: ${despues.texto}`).toBe(200);
  });

  it('criterio 31 e: 1 000 reintentos de una conexión bloqueada por fallos, con el reloj detenido, responden 429 y el almacén recibe como mucho 2 llamadas a increment', async () => {
    // Contrato público: el almacén `ThrottlerStorage` (solo `increment`, DT-4) envuelto en un espía. Las marcas locales del limitador no
    // son observables desde fuera: se comprueba el efecto que importa, que el estado compartido no crece con cada reintento.
    const real = new ThrottlerStorageService();
    const llamadas: string[] = [];
    const espia = {
      increment: (...argumentos: Parameters<ThrottlerStorageService['increment']>) => {
        llamadas.push(argumentos[0]);
        return real.increment(...argumentos);
      },
    };
    api = await crearAppLimites({
      ajustar: (constructor) => constructor.overrideProvider(ThrottlerStorage).useValue(espia),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const fallos = await fallarIngresos(api, 10);
    expect(fallos).toEqual(Array<number>(10).fill(401));
    llamadas.length = 0;

    const estados: number[] = [];
    for (let i = 0; i < 1000; i++)
      estados.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN)).status);

    expect(
      estados.every((estado) => estado === 429),
      'los 1 000 reintentos responden 429',
    ).toBe(true);
    expect(llamadas.length, `llamadas a increment: ${llamadas.join(', ')}`).toBeLessThanOrEqual(2);
  });

  it('criterio 31 e: lo mismo con una conexión bloqueada por el límite de 60 peticiones', async () => {
    const real = new ThrottlerStorageService();
    const llamadas: string[] = [];
    const espia = {
      increment: (...argumentos: Parameters<ThrottlerStorageService['increment']>) => {
        llamadas.push(argumentos[0]);
        return real.increment(...argumentos);
      },
    };
    api = await crearAppLimites({
      ajustar: (constructor) => constructor.overrideProvider(ThrottlerStorage).useValue(espia),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    for (let i = 0; i < 60; i++) await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    const primero = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    expect(primero.status).toBe(429);
    llamadas.length = 0;

    const estados: number[] = [];
    for (let i = 0; i < 1000; i++)
      estados.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN)).status);

    expect(
      estados.every((estado) => estado === 429),
      'los 1 000 reintentos responden 429',
    ).toBe(true);
    expect(llamadas.length, `llamadas a increment: ${llamadas.join(', ')}`).toBeLessThanOrEqual(2);
  });
});

describe('criterio 32 c: la API no arranca con una IPv6 con la IPv4 al final, y nunca cae con un TypeError', () => {
  it.each(['::1.2.3.4', 'loopback, 64:ff9b::192.0.2.1/96', '::1.2.3.4/104'])(
    'criterio 32 c: crear la aplicación con PROXIES_DE_CONFIANZA=%s falla con ErrorEntorno, no con un TypeError de proxy-addr',
    async (valor) => {
      const error = await crearAppLimites({ proxies: valor }).then(
        async (creada) => {
          await creada.cerrar();
          return undefined;
        },
        (causa: unknown) => causa,
      );

      expect(error, 'la aplicación no debe arrancar').toBeInstanceOf(ErrorEntorno);
      expect(error).not.toBeInstanceOf(TypeError);
    },
  );
});
