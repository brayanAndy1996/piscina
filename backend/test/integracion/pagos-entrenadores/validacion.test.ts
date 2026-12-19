// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { camposConError, crearCajaDePrueba, type Objeto } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  estadoYCodigo,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  pagoDe,
  registrarPago,
  sinCampos,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 9 (crítico, HU-39; reglas de texto de los criterios 76 y 77 de 001; D-32): responden 400 SOLICITUD_INVALIDA con el campo, sin escribir ni auditar:
//   - `claveIdempotencia` o `entrenadorId` que no son UUID;
//   - `periodo` que no es `AAAA-MM` ('2026-13', '2026-1', '2026-11-01', '', 202611);
//   - `monto` que no cumple `montoSchema` ('0', '0.00', '-5', '5.555', 5, '1e2', ' 5', '100000', null);
//   - `concepto` que no cumple `textoVisibleSchema` de 3 a 200 en una línea (de 2 o 201 caracteres, con salto de línea, con U+202E, con U+2028 en medio,
//     solo espacios o solo U+200B);
//   - `origen` distinto de `DESDE_CAJA` o `EXTERNO`;
//   - con `EXTERNO`, `fechaPago` ausente o que no es una fecha real ('2026-02-30'); con `DESDE_CAJA`, `fechaPago` presente (la fecha la pone la caja, DR-5);
//   - cualquier campo de más (`academiaId`, `estado`, `cajaId`, `movimientoCajaId`, `metodo`, `registradoPor`).
// El concepto se guarda, se audita y se compara recortado. El cuerpo se valida antes que el entrenador, que la caja y que cualquier otra comprobación.
// Lecturas estrictas elegidas: (1) «con el campo» es el nombre del campo en `detalles.errores[].campo` (en los campos de más y en la `fechaPago` de un pago
// desde caja solo se exige el 400 SOLICITUD_INVALIDA, porque la spec no fija el nombre con el que se informa un campo no reconocido); (2) la validez de
// los bordes (concepto de 3 y de 200, monto de 0.01 y de 99999.99) se prueba con el pago externo.

describe('criterio 9: validación del cuerpo de POST /api/pagos-entrenadores', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    // Con la caja abierta y con efectivo, un cuerpo de pago desde caja que se aceptara no fallaría por la caja.
    await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const estado = () => instantaneaDeLasDos(e);
  const externo = (sobre: Objeto = {}) => registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id, sobre));

  /** El cuerpo con ese campo con ese valor responde 400 SOLICITUD_INVALIDA en ese campo sin escribir ni auditar. */
  async function rechaza(campo: string, valor: unknown, cuerpo: Objeto = cuerpoPagoExterno(e.e1.id)) {
    const antes = await estado();
    const enviado = valor === undefined ? sinCampos(cuerpo, campo) : { ...cuerpo, [campo]: valor };

    const respuesta = await registrarPago(ctx, cookies.admin, enviado);

    expect(estadoYCodigo(respuesta), `${campo} = ${JSON.stringify(valor)}: ${respuesta.texto}`).toEqual([
      400,
      'SOLICITUD_INVALIDA',
    ]);
    expect(camposConError(respuesta), `${campo} = ${JSON.stringify(valor)}`).toContain(campo);
    expect(await estado()).toEqual(antes);
    expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(0);
  }

  describe('claveIdempotencia y entrenadorId', () => {
    it.each([
      ['no es un UUID', 'no-es-un-uuid'],
      ['está vacía', ''],
      ['es nula', null],
      ['es un número', 42],
      ['falta', undefined],
    ])('criterio 9: si la claveIdempotencia %s responde 400 en claveIdempotencia', async (_nombre, valor) => {
      await rechaza('claveIdempotencia', valor);
    });

    it.each([
      ['no es un UUID', 'no-es-un-uuid'],
      ['está vacío', ''],
      ['es nulo', null],
      ['es un número', 42],
      ['falta', undefined],
    ])('criterio 9: si el entrenadorId %s responde 400 en entrenadorId', async (_nombre, valor) => {
      await rechaza('entrenadorId', valor);
    });
  });

  describe('periodo', () => {
    it.each([
      ['un mes 13', '2026-13'],
      ['un mes 00', '2026-00'],
      ['un mes de un dígito', '2026-1'],
      ['una fecha completa', '2026-11-01'],
      ['vacío', ''],
      ['un número', 202611],
      ['nulo', null],
      ['con barra', '2026/11'],
      ['ausente', undefined],
    ])('criterio 9: un periodo %s responde 400 en periodo', async (_nombre, valor) => {
      await rechaza('periodo', valor);
    });
  });

  describe('monto', () => {
    it.each([
      ['0', '0'],
      ['0.00', '0.00'],
      ['negativo', '-5'],
      ['con tres decimales', '5.555'],
      ['un número JSON', 5],
      ['en notación científica', '1e2'],
      ['con un espacio al inicio', ' 5'],
      ['sobre el máximo', '100000'],
      ['nulo', null],
      ['vacío', ''],
      ['con coma', '5,50'],
      ['ausente', undefined],
    ])('criterio 9: un monto %s responde 400 en monto', async (_nombre, valor) => {
      await rechaza('monto', valor);
    });

    it.each([
      ['0.01', '0.01'],
      ['99999.99', '99999.99'],
      ['1', '1.00'],
    ])('criterio 9: el monto límite "%s" se acepta', async (monto, guardado) => {
      const respuesta = await externo({ monto });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).monto).toBe(guardado);
    });
  });

  describe('concepto', () => {
    it.each([
      ['de 2 caracteres', 'ab'],
      ['de 2 caracteres con espacios alrededor', '  ab  '],
      ['vacío', ''],
      ['de 201 caracteres', 'a'.repeat(201)],
      ['de 201 caracteres con espacios alrededor', ` ${'a'.repeat(201)} `],
      ['con un salto de línea', 'Sueldo de\nnoviembre'],
      ['con U+202E (control bidireccional)', 'Sueldo‮noviembre'],
      ['con U+2028 en medio', 'Sueldo noviembre'],
      ['solo espacios', '       '],
      ['solo U+200B', '​​​​'],
      ['un número', 12345],
      ['nulo', null],
      ['ausente', undefined],
    ])('criterio 9: un concepto %s responde 400 en concepto', async (_nombre, valor) => {
      await rechaza('concepto', valor);
    });

    it.each([
      ['de 3 caracteres', 'abc'],
      ['de 3 caracteres con espacios alrededor', '   abc   '],
      ['de 200 caracteres', 'a'.repeat(200)],
      ['de 200 caracteres con espacios alrededor', ` ${'a'.repeat(200)} `],
    ])('criterio 9: un concepto %s se acepta (límites) y se guarda recortado', async (_nombre, concepto) => {
      const respuesta = await externo({ concepto });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).concepto).toBe(concepto.trim());
      expect((await leerPagosEntrenadores(e.A.id))[0]?.concepto).toBe(concepto.trim());
    });
  });

  describe('origen y fechaPago', () => {
    it.each([
      ['CAJA', 'CAJA'],
      ['en minúsculas', 'externo'],
      ['vacío', ''],
      ['nulo', null],
      ['un número', 1],
      ['ausente', undefined],
    ])('criterio 9: un origen %s (distinto de DESDE_CAJA y EXTERNO) responde 400 en origen', async (_nombre, valor) => {
      await rechaza('origen', valor);
    });

    it.each([
      ['ausente', undefined],
      ['una fecha que no existe (30 de febrero)', '2026-02-30'],
      ['un mes 13', '2026-13-01'],
      ['vacía', ''],
      ['un texto', 'ayer'],
      ['nula', null],
      ['un número', 20261110],
    ])('criterio 9: con EXTERNO, una fechaPago %s responde 400 en fechaPago', async (_nombre, valor) => {
      await rechaza('fechaPago', valor);
    });

    it('criterio 9: con DESDE_CAJA, una fechaPago presente responde 400 SOLICITUD_INVALIDA (la fecha la pone la caja) aunque haya caja abierta', async () => {
      const antes = await estado();

      for (const fechaPago of ['2026-11-10', '2026-11-11', '']) {
        const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id, { fechaPago }));

        expect(estadoYCodigo(respuesta), `fechaPago = ${JSON.stringify(fechaPago)}: ${respuesta.texto}`).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: con DESDE_CAJA y sin fechaPago, el cuerpo es válido y se acepta', async () => {
      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id));

      expect(respuesta.status, respuesta.texto).toBe(201);
    });
  });

  describe('campos de más', () => {
    const EXTRAS: [string, unknown][] = [
      ['academiaId', randomUUID()],
      ['estado', 'ANULADO'],
      ['cajaId', randomUUID()],
      ['movimientoCajaId', randomUUID()],
      ['metodo', 'YAPE'],
      ['registradoPor', randomUUID()],
      ['id', randomUUID()],
      ['anulacion', null],
    ];

    it.each(EXTRAS)(
      'criterio 9: el campo de más %s responde 400 SOLICITUD_INVALIDA sin escribir ni auditar, en el pago externo y en el pago desde caja',
      async (campo, valor) => {
        const antes = await estado();

        const delExterno = await registrarPago(ctx, cookies.admin, { ...cuerpoPagoExterno(e.e1.id), [campo]: valor });
        const delaCaja = await registrarPago(ctx, cookies.admin, { ...cuerpoPagoDesdeCaja(e.e1.id), [campo]: valor });

        for (const respuesta of [delExterno, delaCaja]) {
          expect(estadoYCodigo(respuesta), `${campo}: ${respuesta.texto}`).toEqual([400, 'SOLICITUD_INVALIDA']);
        }
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('el cuerpo se valida antes que todo lo demás', () => {
    it('criterio 9: un cuerpo inválido con un entrenador que no existe responde 400, no 409 ENTRENADOR_NO_VALIDO', async () => {
      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(randomUUID(), { monto: '0' }));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('criterio 9: un cuerpo inválido de pago desde caja sin caja abierta responde 400, no 409 SIN_CAJA_ABIERTA', async () => {
      const antes = await estado();

      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id, { monto: '5.555' }));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: un cuerpo vacío responde 400, y uno con solo el origen EXTERNO nombra todos los campos que faltan', async () => {
      const antes = await estado();

      const vacio = await registrarPago(ctx, cookies.admin, {});
      const soloOrigen = await registrarPago(ctx, cookies.admin, { origen: 'EXTERNO' });

      expect(estadoYCodigo(vacio), vacio.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(estadoYCodigo(soloOrigen), soloOrigen.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      const campos = camposConError(soloOrigen);
      for (const campo of ['claveIdempotencia', 'entrenadorId', 'periodo', 'monto', 'concepto', 'fechaPago']) {
        expect(campos, `falta ${campo}`).toContain(campo);
      }
      expect(await estado()).toEqual(antes);
    });
  });
});
