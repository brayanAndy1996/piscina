// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppCaja,
  AYER,
  cajaDe,
  camposConError,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoCierre,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  leerCierres,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { exigirContratoDelCierre } from '../../utilidades/cierre-040-b';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 8 (crítico, P8): `recibidoPor` es obligatorio siempre: también si cierra el administrador, si cuadra, si el efectivo contado es 0.00 y si el
// cierre es tardío. Usa `textoVisibleSchema` de 3 a 120 caracteres y se guarda recortado; sin él, vacío, de solo espacios, de solo caracteres
// invisibles, con saltos de línea o de 121 caracteres, 400 en `recibidoPor` sin escribir. Puede ser quien cierra: el sistema no lo compara con ningún
// usuario.

describe('criterio 8: quién recibió el dinero', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    exigirContratoDelCierre();
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const abierta = (sobre: Objeto = {}) =>
    crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00', ...sobre });
  const cerrar = (id: string, cuerpo: unknown, cookie = cookies.secretaria) =>
    ctx.http.post(rutaCaja(id, '/cierre'), cookie, cuerpo);
  const estado = async () => ({
    filas: await instantaneaDeCaja(e.A.id),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
  });

  async function rechaza(id: string, cuerpo: Objeto, cookie = cookies.secretaria) {
    const antes = await estado();

    const respuesta = await cerrar(id, cuerpo, cookie);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    expect(camposConError(respuesta)).toContain('recibidoPor');
    expect(await estado()).toEqual(antes);
  }

  const sinNombre = (sobre: Objeto = {}): Objeto => {
    const cuerpo = cuerpoCierre(sobre);
    delete cuerpo['recibidoPor'];
    return cuerpo;
  };

  it.each([
    ['la secretaria y todo cuadra', {}, '100.00', 'secretaria'],
    ['cierra el administrador', {}, '100.00', 'admin'],
    ['el efectivo contado es 0.00', { monto_inicial: '0.00' }, '0.00', 'secretaria'],
    ['el cierre es tardío (la caja es de ayer)', { fecha: AYER }, '100.00', 'secretaria'],
  ] as [string, Objeto, string, 'secretaria' | 'admin'][])(
    'criterio 8: es obligatorio también cuando %s: sin él, 400 en recibidoPor sin escribir; con él, 200',
    async (_nombre, deLaCaja, contado, quien) => {
      const caja = await abierta(deLaCaja);
      const cuerpo = sinNombre({ montoDeclarado: contado });

      await rechaza(caja.id, cuerpo, cookies[quien]);
      const respuesta = await cerrar(caja.id, { ...cuerpo, recibidoPor: 'Julio Vargas' }, cookies[quien]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerCierres(e.A.id))[0]?.recibido_por).toBe('Julio Vargas');
    },
  );

  it.each([
    ['nulo', null],
    ['vacío', ''],
    ['de solo espacios', '       '],
    ['de solo espacios de no separación', '\u00a0\u00a0\u00a0\u00a0'],
    ['de solo caracteres de ancho cero', '\u200b\u200b\u200b\u200b'],
    ['de solo rellenos en blanco (U+3164)', '\u3164\u3164\u3164'],
    ['de solo braille en blanco (U+2800)', '\u2800\u2800\u2800'],
    ['de dos caracteres', 'Al'],
    ['de dos caracteres con espacios alrededor', '   Al   '],
    ['de dos visibles y uno invisible', 'Al\u200b'],
    ['de 121 caracteres', 'a'.repeat(121)],
    ['de 121 caracteres con espacios alrededor', ` ${'a'.repeat(121)} `],
    ['con un salto de línea', 'Rosa\nAlvarez'],
    ['con un retorno de carro', 'Rosa\rAlvarez'],
    ['con un separador de línea (U+2028)', 'Rosa\u2028Alvarez'],
    ['con un control de dirección (U+202E)', 'Rosa\u202eAlvarez'],
    ['con un carácter nulo', 'Rosa\u0000Alvarez'],
    ['un número', 12345],
  ])('criterio 8: un nombre %s responde 400 en recibidoPor sin escribir', async (_nombre, recibidoPor) => {
    const caja = await abierta();

    await rechaza(caja.id, cuerpoCierre({ recibidoPor }));
  });

  it.each([
    ['de tres caracteres', 'Ana', 'Ana'],
    ['de 120 caracteres', 'a'.repeat(120), 'a'.repeat(120)],
    ['de 120 caracteres con espacios alrededor', `  ${'a'.repeat(120)}  `, 'a'.repeat(120)],
    ['con espacios alrededor, que se recorta', '   Rosa Alvarez   ', 'Rosa Alvarez'],
    ['con tildes y eñe', 'José Ñahui Cárdenas', 'José Ñahui Cárdenas'],
    ['igual al de quien cierra', 'Lucia Benites', 'Lucia Benites'],
    ['de alguien que no es usuario', 'El dueño de la academia', 'El dueño de la academia'],
  ])('criterio 8: un nombre %s se acepta y se guarda recortado', async (_nombre, enviado, guardado) => {
    const caja = await abierta();

    const respuesta = await cerrar(caja.id, cuerpoCierre({ recibidoPor: enviado }));

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(cajaDe(respuesta).cierres[0]?.recibidoPor).toBe(guardado);
    expect((await leerCierres(e.A.id))[0]?.recibido_por).toBe(guardado);
  });
});
