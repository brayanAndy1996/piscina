// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { crearEscenarioInscripcion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import {
  type AppLimites,
  CLAVE_EQUIVOCADA,
  codigoDeLimites,
  cookieDeRespuesta,
  crearAppLimites,
  cuantos429,
  desdeIp,
  fallarIngresos,
} from '../../utilidades/limites-proxy';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  contarAuditoria,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  dniInventado,
  fijarEstadoDeAcademia,
  leerUsuario,
} from '../../utilidades/usuarios';

// Criterios 11, 12, 13, 17, 18 y 25 de la 027 (crítico): el ingreso a una academia tiene dos límites por clave de conexión, sumando todas las
// academias: 60 peticiones por minuto (cuenta toda petición, antes de leer el cuerpo) y 10 fallos por minuto (un fallo es un ingreso que
// no termina en 200). Los ingresos con éxito no cuentan como fallos. El bloqueo de la cuenta (en la base) no cambia. La conexión es el socket
// de las pruebas (lista de proxies vacía), salvo donde se indica.

let e: EscenarioInscripcion;
beforeAll(async () => {
  e = await crearEscenarioInscripcion();
});

let api: AppLimites;
afterEach(async () => {
  await api?.cerrar();
});

const iniciar = (headers = {}) => api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, headers);

function esLimite(respuesta: Awaited<ReturnType<AppLimites['ingresar']>>): void {
  expect(respuesta.status, respuesta.texto).toBe(429);
  expect(codigoDeLimites(respuesta)).toBe('DEMASIADAS_SOLICITUDES');
  expect(respuesta.headers['cache-control']).toBe('no-store');
  expect(cookieDeRespuesta(respuesta)).toBeUndefined();
  expect(respuesta.headers['retry-after'], 'el 429 no lleva Retry-After (DT-12)').toBeUndefined();
}

describe('criterio 11: límite de peticiones de ingreso, 60 por minuto por conexión', () => {
  it('criterio 11: 60 ingresos con éxito seguidos responden 200 y el 61.º, 429 sin cookie, sin leer el cuerpo ni buscar la academia, y sin tocar la cuenta', async () => {
    api = await crearAppLimites();

    const estados: number[] = [];
    for (let i = 0; i < 60; i++) estados.push((await iniciar()).status);

    expect(estados, 'los 60 primeros ingresos con éxito').toEqual(Array<number>(60).fill(200));
    esLimite(await iniciar());
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_EQUIVOCADA));
    esLimite(await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN));
    esLimite(await api.ingresar('no-existe', '99999999', CLAVE_EQUIVOCADA));
    esLimite(await api.pedir('POST', '/api/a/academia-a/sesion', { crudo: '{"usuario": ' }));
    esLimite(await api.pedir('POST', '/api/a/academia-a/sesion', { crudo: 'hola', tipo: 'text/plain' }));
    esLimite(
      await api.pedir('POST', '/api/a/Academia-A/sesion/', {
        cuerpo: { usuario: e.secretariaA.dni, clave: CLAVE_COMUN },
      }),
    );
    const fila = await leerUsuario(e.A.id, e.secretariaA.id);
    expect(fila?.intentos_fallidos).toBe(0);
    expect(fila?.bloqueado_hasta).toBeNull();
  });

  it('criterio 11: el límite de 60 es por conexión: otra conexión (otra IP detrás del proxy) ingresa con normalidad', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    for (let i = 0; i < 60; i++) await iniciar(desdeIp('203.0.113.31'));

    esLimite(await iniciar(desdeIp('203.0.113.31')));
    expect((await iniciar(desdeIp('203.0.113.32'))).status).toBe(200);
  });
});

describe('criterio 12: límite de fallos de ingreso, 10 por minuto por conexión', () => {
  it('criterio 12 a: 30 ingresos con éxito, 9 fallos y otro ingreso con éxito, en ese orden: ninguno responde 429', async () => {
    api = await crearAppLimites();
    const estados: number[] = [];
    for (let i = 0; i < 30; i++) estados.push((await iniciar()).status);
    for (let i = 0; i < 9; i++)
      estados.push((await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA)).status);
    estados.push((await iniciar()).status);

    expect(cuantos429(estados), `estados: ${estados.join(',')}`).toBe(0);
    expect(estados.slice(0, 30)).toEqual(Array<number>(30).fill(200));
    expect(estados.slice(30, 39)).toEqual(Array<number>(9).fill(401));
    expect(estados[39]).toBe(200);
  });

  it('criterio 12 b: 10 fallos (credenciales inválidas, academia inexistente, suspendida y cuerpos inválidos) y después un ingreso con la clave correcta: 429', async () => {
    api = await crearAppLimites();
    await fijarEstadoDeAcademia(e.B.id, 'SUSPENDIDA');
    try {
      const estados: number[] = [];
      for (let i = 0; i < 3; i++)
        estados.push((await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA)).status);
      for (let i = 0; i < 2; i++)
        estados.push((await api.ingresar('no-existe', dniInventado(), CLAVE_EQUIVOCADA)).status);
      for (let i = 0; i < 2; i++)
        estados.push((await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN)).status);
      for (let i = 0; i < 3; i++)
        estados.push(
          (await api.pedir('POST', '/api/a/academia-a/sesion', { cuerpo: { usuario: 'no-es-un-dni' } })).status,
        );

      expect(
        estados.every((estado) => estado !== 429 && estado !== 200 && estado < 500),
        `estados: ${estados.join(',')}`,
      ).toBe(true);
      expect(estados).toHaveLength(10);
      const antes = await contarAuditoria(e.A.id);

      esLimite(await iniciar());
      esLimite(await api.ingresar('academia-b', e.secretariaB.dni, CLAVE_COMUN));
      esLimite(await api.ingresar('no-existe', '99999999', CLAVE_EQUIVOCADA));
      esLimite(await api.pedir('POST', '/api/a/academia-a/sesion', { crudo: '{"usuario": ' }));
      const fila = await leerUsuario(e.A.id, e.secretariaA.id);
      expect(fila?.intentos_fallidos, 'el rechazo no cuenta como intento en la cuenta').toBe(0);
      expect(fila?.bloqueado_hasta).toBeNull();
      expect(await contarAuditoria(e.A.id), 'los ingresos no van a la auditoría').toBe(antes);
    } finally {
      await fijarEstadoDeAcademia(e.B.id, 'ACTIVA');
    }
  });

  it('criterio 12: el décimo fallo todavía responde su propio estado (401) y la petición 11.ª siempre 429, aunque lleve la clave equivocada de una cuenta real y no cuente en ella', async () => {
    api = await crearAppLimites();
    const estados = await fallarIngresos(api, 10);

    const conCuentaReal = await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_EQUIVOCADA);

    expect(estados).toEqual(Array<number>(10).fill(401));
    esLimite(conCuentaReal);
    expect((await leerUsuario(e.A.id, e.secretariaA.id))?.intentos_fallidos).toBe(0);
  });

  it('criterio 12: la clave del límite es solo la conexión (no el DNI ni la academia): 10 DNI distintos en academias distintas bloquean al 11.º con otro DNI y otra academia', async () => {
    api = await crearAppLimites();
    const estados: number[] = [];
    for (let i = 0; i < 5; i++)
      estados.push((await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA)).status);
    for (let i = 0; i < 5; i++)
      estados.push((await api.ingresar('academia-b', dniInventado(), CLAVE_EQUIVOCADA)).status);

    expect(cuantos429(estados)).toBe(0);
    esLimite(await api.ingresar('academia-b', dniInventado(), CLAVE_EQUIVOCADA));
    esLimite(await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA));
  });
});

describe('criterio 13: fallos simultáneos', () => {
  it('criterio 13: 30 ingresos simultáneos con clave equivocada de una misma conexión: como mucho 10 llegan a verificar una clave (401 o 423), el resto 429 y ninguno 500; la cuenta no pasa de lo que permiten esas respuestas', async () => {
    api = await crearAppLimites();
    const usuario = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ALUMNO', clave: CLAVE_COMUN });

    const respuestas = await Promise.all(
      Array.from({ length: 30 }, () => api.ingresar('academia-a', usuario.dni, CLAVE_EQUIVOCADA)),
    );

    const estados = respuestas.map((respuesta) => respuesta.status);
    const verificadas = estados.filter((estado) => estado !== 429);
    expect(
      estados.filter((estado) => estado >= 500),
      `estados: ${estados.join(',')}`,
    ).toEqual([]);
    expect(verificadas.length, 'como mucho 10 verifican una clave').toBeLessThanOrEqual(10);
    expect(verificadas.length, 'las primeras sí llegan a verificar').toBeGreaterThanOrEqual(1);
    expect(verificadas.every((estado) => estado === 401 || estado === 423)).toBe(true);
    expect(cuantos429(estados)).toBe(30 - verificadas.length);
    const fila = await leerUsuario(e.A.id, usuario.id);
    expect(fila?.intentos_fallidos ?? 0).toBeLessThanOrEqual(verificadas.length);
    expect(fila?.intentos_fallidos ?? 0).toBeLessThanOrEqual(5);
  });

  it('criterio 13: 30 ingresos simultáneos con cuentas inexistentes: como mucho 10 verifican (401) y el resto responde 429', async () => {
    api = await crearAppLimites();

    const respuestas = await Promise.all(
      Array.from({ length: 30 }, () => api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA)),
    );

    const estados = respuestas.map((respuesta) => respuesta.status);
    expect(estados.filter((estado) => estado >= 500)).toEqual([]);
    const verificadas = estados.filter((estado) => estado === 401).length;
    expect(verificadas).toBeLessThanOrEqual(10);
    expect(verificadas).toBeGreaterThanOrEqual(1);
    expect(cuantos429(estados)).toBe(30 - verificadas);
  });
});

describe('criterio 17: el bloqueo de la cuenta no cambia', () => {
  it('criterio 17: el bloqueo por usuario (5 intentos) vale para todas las conexiones: 5 fallos desde cinco conexiones distintas bloquean la cuenta y una sexta conexión, con la clave correcta, recibe 423', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const usuario = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ALUMNO', clave: CLAVE_COMUN });

    const estados: number[] = [];
    for (let i = 0; i < 5; i++)
      estados.push(
        (await api.ingresar('academia-a', usuario.dni, CLAVE_EQUIVOCADA, desdeIp(`203.0.113.${40 + i}`))).status,
      );
    const conLaClave = await api.ingresar('academia-a', usuario.dni, CLAVE_COMUN, desdeIp('203.0.113.99'));

    expect(estados).toEqual([401, 401, 401, 401, 423]);
    expect(conLaClave.status).toBe(423);
    expect(codigoDeLimites(conLaClave)).toBe('CUENTA_BLOQUEADA');
    const fila = await leerUsuario(e.A.id, usuario.id);
    expect(fila?.intentos_fallidos).toBe(5);
    expect(fila?.bloqueado_hasta).not.toBeNull();
  });

  it('criterio 17: los límites de la conexión no cambian las respuestas 401, 403 ni 423: las dos primeras de una cuenta real siguen siendo 401 y la quinta 423', async () => {
    api = await crearAppLimites();
    const usuario = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ALUMNO', clave: CLAVE_COMUN });

    const estados: number[] = [];
    for (let i = 0; i < 5; i++) estados.push((await api.ingresar('academia-a', usuario.dni, CLAVE_EQUIVOCADA)).status);

    expect(estados).toEqual([401, 401, 401, 401, 423]);
    // Las cinco respuestas (401 y 423) ya eran fallos de la conexión: faltan otros 5 para el límite de 10.
    const mas = await fallarIngresos(api, 5);
    expect(mas).toEqual(Array<number>(5).fill(401));
    esLimite(await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA));
  });
});

describe('criterio 18: los límites no se apagan con una cookie', () => {
  it('criterio 18: con la cookie de una secretaria o de un administrador de la academia, 10 fallos bloquean la 11.ª petición (no vale la excepción de la recepción)', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const cookieSecretaria = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);
    const cookieAdmin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);

    const estados: number[] = [];
    for (let i = 0; i < 10; i++) {
      const cookie = i % 2 === 0 ? cookieSecretaria : cookieAdmin;
      estados.push(
        (await api.ingresar('academia-a', dniInventado(), CLAVE_EQUIVOCADA, { ...desdeIp('203.0.113.51'), cookie }))
          .status,
      );
    }

    expect(estados).toEqual(Array<number>(10).fill(401));
    esLimite(
      await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, {
        ...desdeIp('203.0.113.51'),
        cookie: cookieSecretaria,
      }),
    );
    esLimite(
      await api.ingresar('academia-a', e.adminA.dni, CLAVE_COMUN, { ...desdeIp('203.0.113.51'), cookie: cookieAdmin }),
    );
  });

  it('criterio 18: con la cookie, las 60 peticiones por minuto también cuentan', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const cookie = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);
    const headers = { ...desdeIp('203.0.113.52'), cookie };

    const estados: number[] = [];
    for (let i = 0; i < 60; i++)
      estados.push((await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, headers)).status);

    expect(estados).toEqual(Array<number>(60).fill(200));
    esLimite(await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN, headers));
  });
});

describe('criterio 25: contadores en memoria con el almacén ThrottlerStorage', () => {
  it('criterio 25: reemplazar ThrottlerStorage por uno que nunca bloquea apaga los límites de peticiones y de fallos del ingreso, el de la plataforma y los públicos', async () => {
    api = await crearAppLimites({ sinLimites: true });

    const fallos = await fallarIngresos(api, 25);
    const plataforma: number[] = [];
    for (let i = 0; i < 15; i++)
      plataforma.push((await api.ingresarPlataforma(`nadie${i}@aquagestion.test`, CLAVE_EQUIVOCADA)).status);
    const lecturas: number[] = [];
    for (let i = 0; i < 70; i++) lecturas.push((await api.get('/api/a/academia-a')).status);
    const exito = await iniciar();

    expect(fallos, 'ni el límite de fallos ni el de peticiones').toEqual(Array<number>(25).fill(401));
    expect(plataforma).toEqual(Array<number>(15).fill(401));
    expect(lecturas).toEqual(Array<number>(70).fill(200));
    expect(exito.status).toBe(200);
  });

  it('criterio 25: lo mismo con una lista de proxies de confianza', async () => {
    api = await crearAppLimites({ sinLimites: true, proxies: 'loopback' });

    const fallos = await fallarIngresos(api, 25, () => desdeIp('203.0.113.53'));

    expect(fallos).toEqual(Array<number>(25).fill(401));
  });
});
