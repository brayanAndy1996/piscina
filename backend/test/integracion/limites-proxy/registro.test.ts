// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { Writable } from 'node:stream';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { crearEscenarioInscripcion, type EscenarioInscripcion } from '../../utilidades/inscripciones';
import {
  type AppLimites,
  CLAVE_EQUIVOCADA,
  crearAppLimites,
  desdeIp,
  fallarIngresos,
} from '../../utilidades/limites-proxy';
import { CLAVE_COMUN, contarAuditoria, dniInventado } from '../../utilidades/usuarios';

// Criterios 22, 23 y 24 de la 027 (prueba obligatoria; Ley 29733, D-21): el registro técnico. Una línea `warn` por bloqueo de una clave de
// conexión (no por cada 429), con `evento`, `regla`, `clave` y `ventanaSegundos` y sin datos sensibles; un aviso, como mucho una vez por
// minuto, cuando la dirección elegida no es una IP; y la línea de arranque con la cantidad de proxies de confianza. nestjs-pino crea un único
// registrador por proceso y el de la primera aplicación fija el nivel: todas las aplicaciones de este archivo piden `info`.

const NIVEL_INFO = 30;
const NIVEL_AVISO = 40;
const JWT_PRODUCCION = 'secreto-aleatorio-de-produccion-027-Zq8v3KmT9xLp2';

interface Entrada {
  level: number;
  msg?: string;
  evento?: string;
  regla?: string;
  clave?: string;
  ventanaSegundos?: number;
  [campo: string]: unknown;
}

function crearRegistro() {
  const lineas: string[] = [];
  const destino = new Writable({
    write(trozo: Buffer, _codificacion, listo) {
      lineas.push(...trozo.toString('utf8').split('\n').filter(Boolean));
      listo();
    },
  });
  const entradas = (): Entrada[] => lineas.map((linea) => JSON.parse(linea) as Entrada);
  return {
    destino,
    lineas,
    entradas,
    deEvento: (evento: string) => entradas().filter((entrada) => entrada.evento === evento),
    /** Las líneas de arranque de la 027: hablan de los proxies de confianza y de la memoria de la instancia. */
    deArranque: () =>
      entradas().filter(
        (entrada) => typeof entrada.msg === 'string' && /proxies/i.test(entrada.msg) && /memoria/i.test(entrada.msg),
      ),
  };
}

/** El contenido de una línea sin los campos que pino agrega siempre (nivel, hora, proceso y equipo), como texto. */
function contenido(entrada: Entrada | undefined): string {
  const campos = Object.entries(entrada ?? {}).filter(
    ([campo]) => !['level', 'time', 'pid', 'hostname'].includes(campo),
  );
  return JSON.stringify(Object.fromEntries(campos));
}

/** Una pausa corta para que el destino reciba las líneas escritas por la API. */
const esperar = () => new Promise<void>((resolver) => setTimeout(resolver, 50));

let e: EscenarioInscripcion;
beforeAll(async () => {
  e = await crearEscenarioInscripcion();
});

let api: AppLimites | undefined;
afterEach(async () => {
  await api?.cerrar();
  api = undefined;
});

describe('criterio 22: un aviso por bloqueo, sin datos sensibles', () => {
  it('criterio 22: 15 ingresos seguidos con clave equivocada (10 fallos y 5 rechazos) dejan exactamente una línea warn con evento, regla, clave y ventana, y ninguna línea del registro contiene el DNI ni la clave usados', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ nivelRegistro: 'info', destinoRegistro: registro.destino });
    const dni = dniInventado();
    const clave = 'clave-secreta-de-prueba-027-XYZ';
    const antes = await contarAuditoria(e.A.id);
    const cabeceras = { 'x-forwarded-for': 'valor-crudo-de-xff-027', cookie: 'aq_sesion=cookie-secreta-027' };

    const estados: number[] = [];
    for (let i = 0; i < 15; i++) estados.push((await api.ingresar('academia-a', dni, clave, cabeceras)).status);
    await esperar();

    expect(estados.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(estados.slice(10)).toEqual(Array<number>(5).fill(429));
    const lineas = registro.deEvento('limite_de_peticiones');
    expect(lineas, 'exactamente una línea por bloqueo, no una por cada 429').toHaveLength(1);
    expect(lineas[0]).toMatchObject({
      level: NIVEL_AVISO,
      evento: 'limite_de_peticiones',
      regla: 'ingreso-fallos',
      clave: '127.0.0.1',
      ventanaSegundos: 60,
    });
    const textoDelAviso = contenido(lineas[0]);
    for (const secreto of [dni, clave, 'academia-a', 'valor-crudo-de-xff-027', 'cookie-secreta-027']) {
      expect(textoDelAviso, `el aviso no lleva «${secreto}»`).not.toContain(secreto);
    }
    const todo = registro.lineas.join('\n');
    expect(todo, 'ninguna línea lleva el DNI').not.toContain(dni);
    expect(todo, 'ninguna línea lleva la clave').not.toContain(clave);
    expect(await contarAuditoria(e.A.id), 'los ingresos solo van al registro técnico, no a la auditoría').toBe(antes);
  });

  it('criterio 22: con proxies de confianza, la línea lleva la clave de conexión de la IP del cliente (la IP o su bloque /64), no la cabecera cruda', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ proxies: 'loopback', nivelRegistro: 'info', destinoRegistro: registro.destino });

    await fallarIngresos(api, 11, () => desdeIp('198.51.100.9', '203.0.113.81'));
    await fallarIngresos(api, 11, (i) => desdeIp(`2001:db8:7:8::${(i + 1).toString(16)}`));
    await esperar();

    const lineas = registro.deEvento('limite_de_peticiones');
    expect(lineas.map((linea) => [linea.regla, linea.clave]).sort()).toEqual(
      [
        ['ingreso-fallos', '203.0.113.81'],
        ['ingreso-fallos', '2001:db8:7:8::/64'],
      ].sort(),
    );
    expect(JSON.stringify(lineas)).not.toContain('198.51.100.9');
  });

  it('criterio 22: el límite de 60 peticiones del ingreso avisa una vez, con la regla ingreso', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ nivelRegistro: 'info', destinoRegistro: registro.destino });

    for (let i = 0; i < 60; i++) await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    for (let i = 0; i < 3; i++) await api.ingresar('academia-a', e.secretariaA.dni, CLAVE_COMUN);
    await esperar();

    const lineas = registro.deEvento('limite_de_peticiones');
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({ level: NIVEL_AVISO, regla: 'ingreso', clave: '127.0.0.1', ventanaSegundos: 60 });
    expect(registro.lineas.join('\n')).not.toContain(e.secretariaA.dni);
  });

  it('criterio 22: el límite del ingreso de la plataforma avisa una vez, con la regla plataforma, sin el correo ni la clave', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ nivelRegistro: 'info', destinoRegistro: registro.destino });

    for (let i = 0; i < 13; i++) await api.ingresarPlataforma(`quien-sea-${i}@aquagestion.test`, CLAVE_EQUIVOCADA);
    await esperar();

    const lineas = registro.deEvento('limite_de_peticiones');
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({
      level: NIVEL_AVISO,
      regla: 'plataforma',
      clave: '127.0.0.1',
      ventanaSegundos: 60,
    });
    expect(registro.lineas.join('\n')).not.toContain('quien-sea-');
    expect(registro.lineas.join('\n')).not.toContain(CLAVE_EQUIVOCADA);
  });

  it('criterio 22: un límite de las rutas públicas avisa una vez, con el nombre de la regla pública (lectura), y sin la dirección ni el nombre corto', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ nivelRegistro: 'info', destinoRegistro: registro.destino });

    for (let i = 0; i < 65; i++) await api.get('/api/a/academia-a');
    await esperar();

    const lineas = registro.deEvento('limite_de_peticiones');
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({ level: NIVEL_AVISO, regla: 'lectura', clave: '127.0.0.1', ventanaSegundos: 60 });
    expect(contenido(lineas[0])).not.toContain('academia-a');
  });
});

describe('criterio 23: aviso de dirección no válida', () => {
  it('criterio 23: una dirección que no es IP en X-Forwarded-For deja una línea warn ip_de_cliente_no_valida, sin el valor recibido, y solo una por minuto aunque lleguen varias', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ proxies: 'loopback', nivelRegistro: 'info', destinoRegistro: registro.destino });

    const respuestas = [
      await api.get('/api/a/academia-a', desdeIp('unknown')),
      await api.get('/api/a/academia-a', desdeIp('203.0.113.5:4711')),
      await api.get('/api/a/academia-a', desdeIp('[2001:db8::1]')),
      await api.get('/api/a/academia-a', desdeIp('valor-raro-de-prueba-027')),
    ];
    await esperar();

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([200, 200, 200, 200]);
    const lineas = registro.deEvento('ip_de_cliente_no_valida');
    expect(lineas, 'como mucho una línea por minuto por instancia').toHaveLength(1);
    expect(lineas[0]?.level).toBe(NIVEL_AVISO);
    const texto = contenido(lineas[0]);
    for (const valor of ['unknown', '4711', '2001:db8::1', 'valor-raro-de-prueba-027']) {
      expect(texto, `el aviso no repite «${valor}»`).not.toContain(valor);
    }
  });

  it('criterio 23: con IP válidas no hay aviso de dirección no válida', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ proxies: 'loopback', nivelRegistro: 'info', destinoRegistro: registro.destino });

    await api.get('/api/a/academia-a', desdeIp('203.0.113.5'));
    await api.get('/api/a/academia-a');
    await esperar();

    expect(registro.deEvento('ip_de_cliente_no_valida')).toEqual([]);
  });
});

describe('criterio 24: línea de arranque', () => {
  const produccion = { NODE_ENV: 'production', JWT_SECRETO: JWT_PRODUCCION };

  it('criterio 24: al arrancar con una lista, una línea info con cuántos proxies de confianza hay (no la lista) y que los contadores están en la memoria de la instancia', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({
      proxies: 'loopback, 10.0.0.0/8',
      nivelRegistro: 'info',
      destinoRegistro: registro.destino,
    });
    await esperar();

    const lineas = registro.deArranque();
    expect(lineas, 'una línea de arranque sobre los proxies de confianza y la memoria de la instancia').toHaveLength(1);
    expect(lineas[0]?.level).toBe(NIVEL_INFO);
    const texto = contenido(lineas[0]);
    expect(texto, 'lleva la cantidad de proxies (2)').toMatch(/\b2\b/);
    expect(texto, 'no lleva la lista').not.toMatch(/loopback|10\.0\.0\.0/);
  });

  it('criterio 24: con la lista vacía fuera de producción, la línea es info y dice que no hay proxies (0)', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ nivelRegistro: 'info', destinoRegistro: registro.destino });
    await esperar();

    const lineas = registro.deArranque();
    expect(lineas).toHaveLength(1);
    expect(lineas[0]?.level).toBe(NIVEL_INFO);
    expect(contenido(lineas[0]), 'lleva la cantidad de proxies (0)').toMatch(/\b0\b/);
    expect(registro.lineas.join('\n')).not.toMatch(/"level":40[^\n]*PROXIES_DE_CONFIANZA/);
  });

  it('criterio 24: con NODE_ENV=production y la lista vacía, la línea es warn: la API usa la dirección de la conexión y, detrás de un proxy, hay que configurar PROXIES_DE_CONFIANZA', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({ variables: produccion, nivelRegistro: 'info', destinoRegistro: registro.destino });
    await esperar();

    const avisos = registro
      .entradas()
      .filter((entrada) => entrada.level === NIVEL_AVISO && /PROXIES_DE_CONFIANZA/.test(JSON.stringify(entrada)));
    expect(avisos).toHaveLength(1);
    expect(JSON.stringify(avisos[0])).toMatch(/conexi[oó]n/i);
  });

  it('criterio 24: con NODE_ENV=production y una lista, la línea es info (no hay aviso)', async () => {
    const registro = crearRegistro();
    api = await crearAppLimites({
      variables: produccion,
      proxies: 'loopback',
      nivelRegistro: 'info',
      destinoRegistro: registro.destino,
    });
    await esperar();

    const lineas = registro.deArranque();
    expect(lineas).toHaveLength(1);
    expect(lineas[0]?.level).toBe(NIVEL_INFO);
    expect(
      registro
        .entradas()
        .filter((entrada) => entrada.level === NIVEL_AVISO && /PROXIES_DE_CONFIANZA/.test(JSON.stringify(entrada))),
    ).toEqual([]);
  });
});
