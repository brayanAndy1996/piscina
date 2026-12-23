// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  ACCION_CAJA_CERRADA,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  leerCajas,
  leerCierres,
  rutaCaja,
} from '../../utilidades/caja';
import { escucharAplicacion } from '../../utilidades/carreras';
import { desglose } from '../../utilidades/cierre-040-c';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { AHORA_PRUEBAS, crearAppConReloj } from '../../utilidades/usuarios';

// Criterio 14 (crítico, RNF-05, RNF-06): ninguna línea del registro técnico lleva el nombre de quien recibió, tampoco en un 400 o un 500.
// Va en su propio archivo, con una sola aplicación y la primera del proceso: el registro técnico de pino es global del proceso y lo fija la
// primera aplicación que se crea (ver `pagos/comprobante-registro-tecnico-007b.test.ts`).

/** Palabras que no aparecen en ningún otro dato del escenario. */
const MARCAS = ['Zenobia', 'Quillahuaman'];
const NOMBRE = 'Zenobia Quillahuaman';

describe('el registro técnico del cierre no lleva el nombre de quien recibió (criterio 14)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let app: Awaited<ReturnType<typeof crearAppConReloj>>['app'];
  let escuchando: Awaited<ReturnType<typeof escucharAplicacion>>;
  let base: string;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaId: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj(AHORA_PRUEBAS, { nivelRegistro: 'trace', destinoRegistro: destino }));
    escuchando = await escucharAplicacion(app);
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
  });
  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    cajaId = caja.id;
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '88.00', metodo: 'YAPE' });
    lineas.length = 0;
  });
  afterEach(async () => {
    await ejecutarComo('propietario', 'DROP TRIGGER IF EXISTS prueba_040_falla ON cierres_caja');
    await ejecutarComo('propietario', 'DROP TRIGGER IF EXISTS prueba_040_falla ON auditoria');
    await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.prueba_040_falla_cierre()');
    await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.prueba_040_falla_auditoria()');
  });
  afterAll(async () => {
    await escuchando?.cerrar();
  });

  const cuerpo = (sobre: Record<string, unknown> = {}): Record<string, unknown> =>
    cuerpoCierre({
      claveIdempotencia: randomUUID(),
      desglose: desglose({ billete100: 1 }),
      declaradoYape: '88',
      declaradoTransferencia: '0',
      recibidoPor: NOMBRE,
      ultimoMovimientoVisto: 1,
      ...sobre,
    });

  async function cerrar(enviado: unknown, id = cajaId): Promise<{ status: number; texto: string }> {
    const respuesta = await fetch(`${base}${rutaCaja(id, '/cierre')}`, {
      method: 'POST',
      headers: { cookie: cookies.secretaria, 'content-type': 'application/json' },
      body: typeof enviado === 'string' ? enviado : JSON.stringify(enviado),
    });
    return { status: respuesta.status, texto: await respuesta.text() };
  }

  /** El registro llegó (hay líneas de la petición) y ninguna lleva el nombre. */
  async function comprobarSinNombre(): Promise<void> {
    await esperarHasta(() => lineas.some((linea) => linea.includes('/cierre')));
    expect(
      lineas.some((linea) => linea.includes('/cierre')),
      'el registro técnico anotó la petición',
    ).toBe(true);
    for (const marca of MARCAS) {
      const conElNombre = lineas.filter((linea) => linea.toLowerCase().includes(marca.toLowerCase()));
      expect(conElNombre, `líneas con «${marca}»`).toEqual([]);
    }
  }

  it('criterio 14: un cierre correcto (200) no deja el nombre en el registro', async () => {
    const respuesta = await cerrar(cuerpo());

    expect(respuesta.status, respuesta.texto).toBe(200);
    await comprobarSinNombre();
  });

  it.each([
    ['un nombre de más de 120 caracteres', { recibidoPor: `${NOMBRE} ${'z'.repeat(120)}` }, 400],
    ['un nombre con un salto de línea', { recibidoPor: `Zenobia\nQuillahuaman` }, 400],
    ['otro campo inválido', { declaradoYape: '-1' }, 400],
    ['un campo de más', { montoDeclarado: '100.00' }, 400],
    ['una diferencia sin observación', { declaradoYape: '80' }, 400],
    ['el último movimiento visto viejo', { ultimoMovimientoVisto: 0 }, 409],
  ] as const)('criterio 14: con %s no deja el nombre en el registro', async (_nombre, sobre, status) => {
    const respuesta = await cerrar(cuerpo(sobre));

    expect(respuesta.status, respuesta.texto).toBe(status);
    await comprobarSinNombre();
  });

  it('criterio 14: un JSON mal formado con el nombre (400) no lo deja en el registro', async () => {
    const respuesta = await cerrar(`{"recibidoPor": "${NOMBRE}", `);

    expect(respuesta.status, respuesta.texto).toBe(400);
    await comprobarSinNombre();
  });

  it('criterio 14: una clave repetida con otro nombre (409) y una caja que no existe (404) tampoco lo dejan', async () => {
    const clave = randomUUID();
    const primero = await cerrar(cuerpo({ claveIdempotencia: clave }));
    expect(primero.status, primero.texto).toBe(200);

    const repetido = await cerrar(cuerpo({ claveIdempotencia: clave, recibidoPor: `${NOMBRE} Segunda` }));
    const inexistente = await cerrar(cuerpo(), randomUUID());

    expect(repetido.status, repetido.texto).toBe(409);
    expect(inexistente.status, inexistente.texto).toBe(404);
    await comprobarSinNombre();
  });

  it.each([
    ['cierres_caja', 'prueba_040_falla_cierre', 'NEW.recibido_por'],
    ['auditoria', 'prueba_040_falla_auditoria', 'NEW.datos_despues::text'],
  ] as const)(
    'criterio 6 y 14: si la base falla al insertar en %s con el nombre en su mensaje, responde 500, no queda nada escrito y el registro no lleva el nombre',
    async (tabla, funcion, dato) => {
      await ejecutarComo(
        'propietario',
        `CREATE OR REPLACE FUNCTION public.${funcion}() RETURNS trigger LANGUAGE plpgsql AS
         $f$ BEGIN RAISE EXCEPTION 'falla forzada: %', ${dato} USING DETAIL = ${dato}; END $f$`,
      );
      await ejecutarComo(
        'propietario',
        `CREATE TRIGGER prueba_040_falla BEFORE INSERT ON ${tabla} FOR EACH ROW EXECUTE FUNCTION public.${funcion}()`,
      );

      const respuesta = await cerrar(cuerpo());

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(respuesta.texto).not.toContain('Zenobia');
      expect((await leerCajas(e.A.id))[0]?.estado).toBe('ABIERTA');
      expect(await leerCierres(e.A.id)).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_CERRADA)).toHaveLength(0);
      await comprobarSinNombre();
    },
  );
});
