// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearEscenarioInscripcion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import {
  type AppLimites,
  CLAVE_EQUIVOCADA,
  codigoDeLimites,
  cookieDeRespuesta,
  crearAppLimites,
  cuantos429,
  desdeIp,
  estadoDeUnFallo,
  fallarIngresos,
} from '../../utilidades/limites-proxy';
import { CLAVE_COMUN, dniInventado } from '../../utilidades/usuarios';

// Criterios 14, 15, 16, 19 y 20 de la 027 (crítico): conexiones separadas (D-23), fin del bloqueo por fallos, IPv6 por /64 en el ingreso,
// ingreso de la plataforma con la IP real y rutas públicas con la IP real. La lista de proxies de confianza es `loopback` salvo donde se
// indica; la «IP del cliente» va en `X-Forwarded-For` y cada caso usa la suya.

let e: EscenarioInscripcion;
beforeAll(async () => {
  e = await crearEscenarioInscripcion();
});

let api: AppLimites;
afterEach(async () => {
  vi.useRealTimers();
  await api?.cerrar();
});

function esLimite(respuesta: Awaited<ReturnType<AppLimites['ingresar']>>): void {
  expect(respuesta.status, respuesta.texto).toBe(429);
  expect(codigoDeLimites(respuesta)).toBe('DEMASIADAS_SOLICITUDES');
  expect(respuesta.headers['cache-control']).toBe('no-store');
  expect(cookieDeRespuesta(respuesta)).toBeUndefined();
}

describe('criterio 14: fin del bloqueo por fallos', () => {
  const T0 = new Date('2026-12-13T15:00:00.000Z').getTime();

  // El almacén en memoria usa el reloj del proceso (`Date.now()`): se adelanta con un reloj falso que solo cambia `Date` (el resto de los
  // temporizadores, que usan las conexiones y el servidor, siguen reales). Se hace con la aplicación completa y no con el limitador solo.
  beforeEach(async () => {
    api = await crearAppLimites();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
  });

  it('criterio 14: pasados 60 segundos sin nuevos fallos desde el 10.º, la conexión vuelve a ingresar', async () => {
    const fallos = await fallarIngresos(api, 10);
    expect(fallos).toEqual(Array<number>(10).fill(401));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN));

    vi.setSystemTime(T0 + 59_000);
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN));

    vi.setSystemTime(T0 + 61_000);
    const despues = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    expect(despues.status, despues.texto).toBe(200);
  });

  it('criterio 14: una petición rechazada por este límite no alarga el bloqueo ni cuenta como fallo', async () => {
    await fallarIngresos(api, 10);
    vi.setSystemTime(T0 + 30_000);
    for (let i = 0; i < 5; i++) esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN));
    vi.setSystemTime(T0 + 59_000);
    // Diez rechazos a los 59 s: si contaran como fallos, a los 61 s la conexión tendría 10 fallos vigentes y seguiría bloqueada.
    for (let i = 0; i < 10; i++) esLimite(await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA));

    vi.setSystemTime(T0 + 61_000);
    const despues = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);

    expect(despues.status, despues.texto).toBe(200);
  });

  it('criterio 14: después del fin del bloqueo, los fallos vuelven a contar desde cero (otros 10 fallos y el 11.º responde 429)', async () => {
    await fallarIngresos(api, 10);
    vi.setSystemTime(T0 + 61_000);

    const nuevos = await fallarIngresos(api, 10);
    const siguiente = await estadoDeUnFallo(api);

    expect(nuevos).toEqual(Array<number>(10).fill(401));
    expect(siguiente).toBe(429);
  });
});

describe('criterio 15: conexiones separadas, academias separadas', () => {
  beforeEach(async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
  });

  it('criterio 15: 10 fallos desde 203.0.113.20 no impiden el ingreso con éxito de 203.0.113.21 ni el de 198.51.100.7 (otra academia)', async () => {
    const fallos = await fallarIngresos(api, 10, () => desdeIp('203.0.113.20'));

    const bloqueada = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.20'));
    const vecina = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.21'));
    const otraAcademia = await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN, desdeIp('198.51.100.7'));

    expect(fallos).toEqual(Array<number>(10).fill(401));
    esLimite(bloqueada);
    expect(vecina.status, vecina.texto).toBe(200);
    expect(otraAcademia.status, otraAcademia.texto).toBe(200);
  });

  it('criterio 15: la conexión bloqueada tampoco ingresa a las demás academias (cuenta todas juntas), pero sí lee las páginas públicas y la plataforma tiene su propio contador', async () => {
    await fallarIngresos(api, 10, () => desdeIp('203.0.113.22'));

    esLimite(await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN, desdeIp('203.0.113.22')));
    expect((await api.get('/api/a/academia-b', desdeIp('203.0.113.22'))).status).toBe(200);
    const plataforma = await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.22'));
    expect(plataforma.status, plataforma.texto).toBe(200);
  });

  it('criterio 15: 60 peticiones con éxito de una conexión bloquean la 61.ª y no a otra conexión (criterio 11)', async () => {
    const exitos: number[] = [];
    for (let i = 0; i < 60; i++) {
      exitos.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.24'))).status);
    }

    expect(exitos).toEqual(Array<number>(60).fill(200));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.24')));
    const otra = await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN, desdeIp('203.0.113.25'));
    expect(otra.status, otra.texto).toBe(200);
  });
});

describe('criterio 16: IPv6 por /64 en el ingreso', () => {
  beforeEach(async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
  });

  it('criterio 16: 10 fallos desde direcciones distintas de 2001:db8:1:2::/64 bloquean una 11.ª desde otra dirección del mismo bloque y no a 2001:db8:1:3::1', async () => {
    const fallos = await fallarIngresos(api, 10, (i) => desdeIp(`2001:db8:1:2::${(i + 1).toString(16)}`));

    const delMismoBloque = await api.ingresar(
      'academia-a',
      e.secretariaA.dni,
      CLAVE_COMUN,
      desdeIp('2001:db8:1:2:aaaa::1'),
    );
    const otroBloque = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('2001:db8:1:3::1'));

    expect(fallos).toEqual(Array<number>(10).fill(401));
    esLimite(delMismoBloque);
    expect(otroBloque.status, otroBloque.texto).toBe(200);
  });

  it('criterio 16: 203.0.113.1 y ::ffff:203.0.113.1 comparten contador', async () => {
    const mitad = await fallarIngresos(api, 5, () => desdeIp('203.0.113.1'));
    const otraMitad = await fallarIngresos(api, 5, () => desdeIp('::ffff:203.0.113.1'));

    expect([...mitad, ...otraMitad]).toEqual(Array<number>(10).fill(401));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.1')));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('::ffff:203.0.113.1')));
    const otra = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.2'));
    expect(otra.status).toBe(200);
  });
});

describe('criterio 19: el ingreso del Superadmin, con la IP real', () => {
  beforeEach(async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
  });

  const intentoDePlataforma = (headers: Record<string, string | string[]>, i = 0) =>
    api.ingresarPlataforma(`nadie${i}@aquagestion.test`, CLAVE_EQUIVOCADA, headers);

  it('criterio 19: 10 peticiones por minuto por IP del cliente: la 11.ª responde 429 aunque la clave sea correcta, y otra IP del cliente ingresa', async () => {
    const estados: number[] = [];
    for (let i = 0; i < 10; i++)
      estados.push((await intentoDePlataforma(desdeIp('198.51.100.1', '203.0.113.70'), i)).status);

    const bloqueada = await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.70'));
    const otra = await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.71'));

    expect(estados).toEqual(Array<number>(10).fill(401));
    esLimite(bloqueada);
    expect(otra.status, otra.texto).toBe(200);
    expect(cookieDeRespuesta(otra)).toBeDefined();
  });

  it('criterio 19: cuenta toda petición antes de leer el cuerpo: la 11.ª con un JSON roto o un tipo que no es JSON responde 429', async () => {
    for (let i = 0; i < 10; i++) await intentoDePlataforma(desdeIp('203.0.113.72'), i);

    esLimite(
      await api.pedir('POST', '/api/plataforma/sesion', { crudo: '{"correo": ', headers: desdeIp('203.0.113.72') }),
    );
    esLimite(
      await api.pedir('POST', '/api/plataforma/sesion', {
        crudo: 'hola',
        tipo: 'text/plain',
        headers: desdeIp('203.0.113.72'),
      }),
    );
  });

  it('criterio 19: la clave es la clave de conexión: una IPv6 se cuenta por su bloque /64 y ::ffff:203.0.113.75 comparte contador con 203.0.113.75', async () => {
    for (let i = 0; i < 10; i++) await intentoDePlataforma(desdeIp(`2001:db8:5:5::${(i + 1).toString(16)}`), i);
    const delBloque = await api.ingresarPlataforma(
      e.superadmin.correo,
      e.superadmin.clave,
      desdeIp('2001:db8:5:5:ffff::9'),
    );
    const otroBloque = await api.ingresarPlataforma(
      e.superadmin.correo,
      e.superadmin.clave,
      desdeIp('2001:db8:5:6::1'),
    );
    esLimite(delBloque);
    expect(otroBloque.status, otroBloque.texto).toBe(200);

    for (let i = 0; i < 5; i++) await intentoDePlataforma(desdeIp('203.0.113.75'), i);
    for (let i = 0; i < 5; i++) await intentoDePlataforma(desdeIp('::ffff:203.0.113.75'), i);
    esLimite(await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.75')));
  });

  it('criterio 19: sin proxies de confianza, la cabecera no ayuda a saltarse el límite de la plataforma (cuenta el socket)', async () => {
    await api.cerrar();
    api = await crearAppLimites();
    const estados: number[] = [];
    for (let i = 0; i < 11; i++) estados.push((await intentoDePlataforma(desdeIp(`203.0.113.${i + 1}`), i)).status);

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados[10]).toBe(429);
  });

  it('criterio 19: los contadores de la plataforma y del ingreso a las academias no se mezclan', async () => {
    await fallarIngresos(api, 10, () => desdeIp('203.0.113.73'));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.73')));
    const plataforma = await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.73'));
    expect(plataforma.status, plataforma.texto).toBe(200);

    for (let i = 0; i < 10; i++) await intentoDePlataforma(desdeIp('203.0.113.74'), i);
    esLimite(await api.ingresarPlataforma(e.superadmin.correo, e.superadmin.clave, desdeIp('203.0.113.74')));
    const academia = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.74'));
    expect(academia.status, academia.texto).toBe(200);
  });
});

describe('criterio 20: rutas públicas, mismos límites con la IP real', () => {
  beforeEach(async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
  });

  it('criterio 20: 10 envíos del formulario con X-Forwarded-For: 203.0.113.50 responden 400 y el 11.º 429; con 198.51.100.3, 203.0.113.50 también 429; con 203.0.113.51 responde 400', async () => {
    const estados: number[] = [];
    for (let i = 0; i < 10; i++)
      estados.push((await api.post('/api/a/academia-a/inscripcion', {}, desdeIp('203.0.113.50'))).status);

    const onceava = await api.post('/api/a/academia-a/inscripcion', {}, desdeIp('203.0.113.50'));
    const conIzquierda = await api.post('/api/a/academia-a/inscripcion', {}, desdeIp('198.51.100.3', '203.0.113.50'));
    const otra = await api.post('/api/a/academia-a/inscripcion', {}, desdeIp('203.0.113.51'));

    expect(estados).toEqual(Array<number>(10).fill(400));
    esLimite(onceava);
    esLimite(conIzquierda);
    expect(otra.status).toBe(400);
  });

  it('criterio 20: las lecturas (60 por minuto) cuentan con la IP del cliente', async () => {
    const estados: number[] = [];
    for (let i = 0; i < 60; i++) estados.push((await api.get('/api/a/academia-a', desdeIp('203.0.113.54'))).status);

    expect(estados).toEqual(Array<number>(60).fill(200));
    esLimite(await api.get('/api/a/academia-a', desdeIp('203.0.113.54')));
    esLimite(await api.get('/api/a/academia-b', desdeIp('198.51.100.4', '203.0.113.54')));
    expect((await api.get('/api/a/academia-a', desdeIp('203.0.113.55'))).status).toBe(200);
  });

  it('criterio 20: la cotización (30 por minuto) y la consulta de seguimiento (10 por minuto) cuentan con la IP del cliente', async () => {
    const cotizaciones: number[] = [];
    for (let i = 0; i < 30; i++)
      cotizaciones.push(
        (await api.post('/api/a/academia-a/inscripcion/cotizacion', {}, desdeIp('203.0.113.56'))).status,
      );
    const consultas: number[] = [];
    for (let i = 0; i < 10; i++)
      consultas.push(
        (await api.post('/api/a/academia-a/solicitudes/consulta', { token: 'A'.repeat(43) }, desdeIp('203.0.113.57')))
          .status,
      );

    expect(cuantos429(cotizaciones), `cotizaciones: ${cotizaciones.join(',')}`).toBe(0);
    esLimite(await api.post('/api/a/academia-a/inscripcion/cotizacion', {}, desdeIp('203.0.113.56')));
    expect(cuantos429(consultas), `consultas: ${consultas.join(',')}`).toBe(0);
    esLimite(
      await api.post(
        '/api/a/academia-a/solicitudes/consulta',
        { token: 'A'.repeat(43) },
        desdeIp('198.51.100.5', '203.0.113.57'),
      ),
    );
    expect(
      (await api.post('/api/a/academia-a/solicitudes/consulta', { token: 'A'.repeat(43) }, desdeIp('203.0.113.58')))
        .status,
    ).not.toBe(429);
  });

  it('criterio 20: la foto y el comprobante (10 por hora cada uno) cuentan con la IP del cliente y con su propio contador', async () => {
    // Peticiones sin token ni datos: lo que respondan (400, 404...) no importa; lo que se mide es que cuentan antes de leer nada.
    const subir = (sufijo: string, headers: Record<string, string | string[]>) =>
      api.pedir('PUT', `/api/a/academia-a/solicitudes/${sufijo}`, { headers, crudo: '', tipo: 'image/png' });
    const fotos: number[] = [];
    for (let i = 0; i < 10; i++) fotos.push((await subir('foto', desdeIp('203.0.113.59'))).status);
    const comprobantes: number[] = [];
    for (let i = 0; i < 10; i++) comprobantes.push((await subir('comprobante', desdeIp('203.0.113.59'))).status);

    expect(cuantos429(fotos), `fotos: ${fotos.join(',')}`).toBe(0);
    expect(cuantos429(comprobantes), `comprobantes: ${comprobantes.join(',')}`).toBe(0);
    esLimite(await subir('foto', desdeIp('203.0.113.59')));
    esLimite(await subir('comprobante', desdeIp('198.51.100.6', '203.0.113.59')));
    expect((await subir('foto', desdeIp('203.0.113.60'))).status).not.toBe(429);
  });

  it('criterio 20: el ingreso a una academia no cuenta en los límites públicos de esa conexión y viceversa', async () => {
    await fallarIngresos(api, 10, () => desdeIp('203.0.113.61'));

    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, desdeIp('203.0.113.61')));
    expect((await api.get('/api/a/academia-a', desdeIp('203.0.113.61'))).status).toBe(200);
    expect(codigoDeLimites(await api.post('/api/a/academia-a/inscripcion', {}, desdeIp('203.0.113.61')))).not.toBe(
      'DEMASIADAS_SOLICITUDES',
    );
  });
});
