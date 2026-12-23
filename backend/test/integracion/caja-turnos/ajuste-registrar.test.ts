// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): los ajustes van de diez en diez céntimos, así que "100.01" y "50.01" pasan a "100.10" y "50.10", y el ajuste de ingreso más alto, a "99999.90". Cada borde del efectivo se sigue probando.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_AJUSTE,
  AYER,
  type AppCaja,
  type CajaDePrueba,
  type Objeto,
  cajaDe,
  camposConError,
  cerrarCajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  detallesDe,
  type EscenarioCaja,
  HOY,
  instantaneaDeCaja,
  IP_LOCAL,
  leerCajas,
  leerCierres,
  leerMovimientos,
  movimientoDe,
  rutaCaja,
} from '../../utilidades/caja';
import {
  crearCajaCerradaDePrueba,
  cuerpoAjuste,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
} from '../../utilidades/caja-turnos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 25 (crítico, D-39 punto 5, sección 11.4, RN-22): dada la caja abierta de hoy C del administrador y una caja cerrada K de A (de cualquier persona), POST /api/cajas/{C}/ajustes con
//   { claveIdempotencia, tipo, monto, motivo, cajaCorregidaId: K } responde 201 con { movimiento, caja }: el movimiento es AJUSTE en EFECTIVO (`tipo` INGRESO: aparece dinero; EGRESO: falta dinero o se
//   registró de más), con el monto, `descripcion` igual al motivo recortado, `comprobante: null`, `alumno: null`, el siguiente `numero` y `cajaCorregida: { id, fecha, abiertaPor }` de K; la caja trae el
//   resumen ya con el ajuste; registra CAJA_AJUSTE_REGISTRADO (entidad movimiento_caja) con `motivo` y `datosDespues: { cajaId, numero, tipo, monto, cajaCorregidaId }`. K y sus cierres no cambian.
// Criterio 26 (crítico): reglas del ajuste, en este orden, cada rechazo sin escribir ni auditar: 1. 400 SOLICITUD_INVALIDA por el esquema; 2. 401 por el actor (criterio 8, en `actor-vigente-carrera`);
//   3. 404 NO_ENCONTRADO si C no existe, es de B, no es UUID o no es de quien pide; 4. la clave (criterio 27); 5. 409 CAJA_CERRADA y CAJA_DE_OTRO_DIA sobre C; 6. 409 CAJA_CORREGIDA_NO_VALIDA si K no
//   existe en A (o es de B), no está CERRADA o es C; 7. con tipo EGRESO, 409 EFECTIVO_INSUFICIENTE con { disponible } si deja el esperado en efectivo de C por debajo de cero.
// Doble clic y simultáneos del ajuste: `ajuste-idempotencia.test.ts`; resumen, cierre y PDF: `ajuste-resumen-cierre.test.ts`.

const CLAVES_DEL_MOVIMIENTO = [
  'alumno',
  'cajaCorregida',
  'comprobante',
  'concepto',
  'descripcion',
  'id',
  'metodo',
  'monto',
  'numero',
  'registradoEn',
  'registradoPor',
  'tipo',
];

describe('el ajuste del administrador (criterios 25 y 26)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutaDeAjustes(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    // La caja que se corrige: cerrada, de S1, de ayer. La del administrador: abierta hoy con S/ 100.00.
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER, montoInicial: '100.00' });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ajustar = (cuerpo: unknown, cookie = cookies.admin, id = cajaAdmin.id) =>
    ctx.http.post(rutaAjusteDeCaja(id), cookie, cuerpo);
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_AJUSTE);
  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  describe('criterio 25: registrar un ajuste', () => {
    it('criterio 25: un ajuste INGRESO de S/ 20 responde 201 con { movimiento, caja } y Cache-Control: no-store; el movimiento es AJUSTE en efectivo con el motivo recortado y la caja que corrige', async () => {
      const clave = randomUUID();

      const respuesta = await ajustar(
        cuerpoAjuste(corregida.id, { claveIdempotencia: clave, monto: '20', motivo: '  Faltó registrar un sobre  ' }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['caja', 'movimiento']);
      const movimiento = movimientoDe(respuesta);
      expect(Object.keys(movimiento).sort()).toEqual(CLAVES_DEL_MOVIMIENTO);
      expect(movimiento).toMatchObject({
        numero: 1,
        tipo: 'INGRESO',
        concepto: 'AJUSTE',
        metodo: 'EFECTIVO',
        monto: '20.00',
        descripcion: 'Faltó registrar un sobre',
        comprobante: null,
        alumno: null,
        registradoPor: { id: e.adminA.id, nombres: 'Rosa', apellidos: 'Alvarez' },
        cajaCorregida: {
          id: corregida.id,
          fecha: AYER,
          abiertaPor: { id: e.secretariaA.id, nombres: 'Lucia', apellidos: 'Benites' },
        },
      });
      expect(Date.parse(movimiento.registradoEn)).toBe(AHORA_PRUEBAS.getTime());
      const deLaCaja = cajaDe(respuesta);
      expect(deLaCaja.id).toBe(cajaAdmin.id);
      expect(deLaCaja.movimientos.map((m) => m.id)).toEqual([movimiento.id]);
      expect(deLaCaja.resumen).toEqual({
        ingresos: { efectivo: '20.00', yape: '0.00', transferencia: '0.00' },
        egresos: { efectivo: '0.00' },
        esperado: { efectivo: '120.00', yape: '0.00', transferencia: '0.00' },
        ultimoMovimiento: 1,
      });
      expect(respuesta.texto, 'el DNI nunca sale').not.toContain(e.secretariaA.dni);
      const filas = await leerMovimientos(e.A.id);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        id: movimiento.id,
        caja_id: cajaAdmin.id,
        concepto: 'AJUSTE',
        tipo: 'INGRESO',
        metodo: 'EFECTIVO',
        monto: '20.00',
        descripcion: 'Faltó registrar un sobre',
        comprobante: null,
        alumno_id: null,
        pago_id: null,
        registrado_por: e.adminA.id,
        clave_idempotencia: clave,
        caja_corregida_id: corregida.id,
      });
    });

    it('criterio 25: un ajuste EGRESO de S/ 5.50 responde 201: tipo EGRESO, el resumen con el egreso y el esperado de la caja con S/ 5.50 menos', async () => {
      const respuesta = await ajustar(
        cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '5.5', motivo: 'Se registró de más un cobro' }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(movimientoDe(respuesta)).toMatchObject({
        tipo: 'EGRESO',
        concepto: 'AJUSTE',
        metodo: 'EFECTIVO',
        monto: '5.50',
      });
      expect(cajaDe(respuesta).resumen).toEqual({
        ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
        egresos: { efectivo: '5.50' },
        esperado: { efectivo: '94.50', yape: '0.00', transferencia: '0.00' },
        ultimoMovimiento: 1,
      });
    });

    it('criterio 25: registra CAJA_AJUSTE_REGISTRADO (entidad movimiento_caja) con el motivo y datosDespues { cajaId, numero, tipo, monto, cajaCorregidaId }, el actor y su IP', async () => {
      const respuesta = await ajustar(
        cuerpoAjuste(corregida.id, { monto: '20.00', motivo: '  Faltó registrar un sobre  ' }),
      );

      const filas = await auditorias();
      expect(filas).toHaveLength(1);
      const fila = filas[0];
      expect(fila?.entidad).toBe('movimiento_caja');
      expect(fila?.entidad_id).toBe(movimientoDe(respuesta).id);
      expect(fila?.actor_tipo).toBe('USUARIO');
      expect(fila?.actor_id).toBe(e.adminA.id);
      expect(fila?.ip).toMatch(IP_LOCAL);
      expect(fila?.motivo).toBe('Faltó registrar un sobre');
      expect(fila?.datos_despues).toEqual({
        cajaId: cajaAdmin.id,
        numero: 1,
        tipo: 'INGRESO',
        monto: '20.00',
        cajaCorregidaId: corregida.id,
      });
      expect((await leerAuditoriaDeAcademia(e.B.id)).length, 'B no recibe nada').toBe(0);
    });

    it('criterio 25: la caja corregida y sus cierres no cambian (sus filas son iguales antes y después), tampoco sus movimientos', async () => {
      const antesCajas = JSON.stringify((await leerCajas(e.A.id)).filter((c) => c.id === corregida.id));
      const antesCierres = JSON.stringify((await leerCierres(e.A.id)).filter((c) => c.caja_id === corregida.id));

      const respuesta = await ajustar(cuerpoAjuste(corregida.id));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(JSON.stringify((await leerCajas(e.A.id)).filter((c) => c.id === corregida.id))).toBe(antesCajas);
      expect(JSON.stringify((await leerCierres(e.A.id)).filter((c) => c.caja_id === corregida.id))).toBe(antesCierres);
      expect((await leerMovimientos(e.A.id)).filter((m) => m.caja_id === corregida.id)).toEqual([]);
    });

    it('criterio 25: el número es el siguiente de la caja del administrador, y los ajustes se suman al resumen uno tras otro', async () => {
      await crearEgresoDePrueba(e.A.id, cajaAdmin.id, e.adminA.id, { monto: '10.00' });

      const primero = await ajustar(cuerpoAjuste(corregida.id, { monto: '20.00' }));
      const segundo = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '5.50' }));

      expect(movimientoDe(primero).numero).toBe(2);
      expect(movimientoDe(segundo).numero).toBe(3);
      expect(cajaDe(segundo).resumen).toMatchObject({
        ingresos: { efectivo: '20.00' },
        egresos: { efectivo: '15.50' },
        esperado: { efectivo: '104.50' },
        ultimoMovimiento: 3,
      });
    });

    it('criterio 25: la caja corregida puede ser de cualquier persona (también del propio administrador, de otro día o de hoy) mientras esté cerrada, y el mismo ajuste en el mismo sentido dos veces con claves distintas son dos ajustes', async () => {
      const deS2 = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA2.id, { fecha: '2026-11-05' });
      const deAdmin2 = await crearCajaCerradaDePrueba(e.A.id, e.adminA2.id, { fecha: HOY });

      for (const caja of [deS2, deAdmin2, corregida]) {
        const respuesta = await ajustar(cuerpoAjuste(caja.id, { monto: '1.00' }));
        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(movimientoDe(respuesta).cajaCorregida?.id).toBe(caja.id);
      }
      const repetido = await ajustar(cuerpoAjuste(corregida.id, { monto: '1.00' }));
      expect(repetido.status, repetido.texto).toBe(201);
      expect(await leerMovimientos(e.A.id)).toHaveLength(4);
    });

    it('criterio 25: solo los movimientos AJUSTE llevan cajaCorregida: un egreso de la misma caja sigue con las claves de siempre', async () => {
      await ajustar(cuerpoAjuste(corregida.id));
      const egreso = await ctx.http.post(rutaCaja(cajaAdmin.id, '/egresos'), cookies.admin, {
        claveIdempotencia: randomUUID(),
        descripcion: 'Compra de útiles',
        monto: '3.00',
      });

      expect(egreso.status, egreso.texto).toBe(201);
      const movimientos = cajaDe(egreso).movimientos;
      expect(movimientos.map((m) => m.concepto)).toEqual(['AJUSTE', 'EGRESO_MENOR']);
      expect(Object.keys(movimientos[0] ?? {}).sort()).toEqual(CLAVES_DEL_MOVIMIENTO);
      expect(Object.keys(movimientos[1] ?? {})).not.toContain('cajaCorregida');
    });
  });

  describe('criterio 26 (1): el esquema, 400 SOLICITUD_INVALIDA sin escribir ni auditar', () => {
    it.each([
      ['tipo distinto de INGRESO o EGRESO', { tipo: 'AJUSTE' }, 'tipo'],
      ['tipo en minúsculas', { tipo: 'ingreso' }, 'tipo'],
      ['sin tipo', { tipo: undefined }, 'tipo'],
      ['monto cero', { monto: '0' }, 'monto'],
      ['monto negativo', { monto: '-5.00' }, 'monto'],
      ['monto con tres decimales', { monto: '5.001' }, 'monto'],
      ['monto en notación científica', { monto: '1e2' }, 'monto'],
      ['monto como número JSON', { monto: 20 }, 'monto'],
      ['monto sobre el máximo', { monto: '100000' }, 'monto'],
      ['sin monto', { monto: undefined }, 'monto'],
      ['motivo de 2 caracteres', { motivo: 'ab' }, 'motivo'],
      ['motivo vacío', { motivo: '' }, 'motivo'],
      ['motivo solo espacios', { motivo: '    ' }, 'motivo'],
      ['motivo de 201 caracteres', { motivo: 'a'.repeat(201) }, 'motivo'],
      ['motivo con un salto de línea', { motivo: 'Faltó\nun sobre' }, 'motivo'],
      ['sin motivo', { motivo: undefined }, 'motivo'],
      ['cajaCorregidaId que no es UUID', { cajaCorregidaId: 'no-es-uuid' }, 'cajaCorregidaId'],
      ['sin cajaCorregidaId', { cajaCorregidaId: undefined }, 'cajaCorregidaId'],
      ['claveIdempotencia que no es UUID', { claveIdempotencia: 'no-es-uuid' }, 'claveIdempotencia'],
      ['sin claveIdempotencia', { claveIdempotencia: undefined }, 'claveIdempotencia'],
    ] as [string, Objeto, string][])('criterio 26: %s responde 400 en %s', async (_nombre, sobre, campo) => {
      const antes = await estado();
      const cuerpo = cuerpoAjuste(corregida.id, sobre);
      for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];

      const respuesta = await ajustar(cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      expect(camposConError(respuesta)).toContain(campo);
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['metodo', { metodo: 'YAPE' }],
      ['concepto', { concepto: 'AJUSTE' }],
      ['comprobante', { comprobante: 'Boleta 1' }],
      ['alumnoId', { alumnoId: randomUUID() }],
      ['academiaId', { academiaId: randomUUID() }],
      ['abiertaPor', { abiertaPor: randomUUID() }],
      ['usuarioId', { usuarioId: randomUUID() }],
      ['un campo cualquiera', { cualquiera: 1 }],
    ] as [string, Objeto][])(
      'criterio 26 y 9: un cuerpo con %s (fuera del contrato) responde 400 sin escribir ni auditar',
      async (_nombre, sobre) => {
        const antes = await estado();

        const respuesta = await ajustar(cuerpoAjuste(corregida.id, sobre));

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 26: un cuerpo vacío, una lista o ausente responde 400 sin escribir', async () => {
      const antes = await estado();

      for (const cuerpo of [{}, [], undefined]) {
        const respuesta = await ajustar(cuerpo);
        expect(respuesta.status, JSON.stringify(cuerpo)).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      }
      expect(await estado()).toEqual(antes);
    });
  });

  describe('criterio 26 (3): 404 NO_ENCONTRADO sobre C', () => {
    it('criterio 26: una caja C que no existe, que no es UUID, de B o de otra persona responde el mismo 404 sin escribir ni auditar', async () => {
      const deAdmin2 = await crearCajaDePrueba(e.A.id, e.adminA2.id);
      const deB = await crearCajaDePrueba(e.B.id, e.adminB.id);
      const antes = await estado();

      const respuestas = [
        await ajustar(cuerpoAjuste(corregida.id), cookies.admin, randomUUID()),
        await ajustar(cuerpoAjuste(corregida.id), cookies.admin, 'no-es-un-uuid'),
        await ajustar(cuerpoAjuste(corregida.id), cookies.admin, deB.id),
        await ajustar(cuerpoAjuste(corregida.id), cookies.admin, deAdmin2.id),
        await ajustar(cuerpoAjuste(corregida.id), cookies.admin2, cajaAdmin.id),
      ];

      for (const respuesta of respuestas) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      }
      expect(new Set(respuestas.map((r) => JSON.stringify(r.body))).size, 'el mismo cuerpo en los cinco').toBe(1);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 26: la caja de otra persona cerrada (ni siquiera abierta) tampoco recibe ajustes: 404', async () => {
      const antes = await estado();

      const respuesta = await ajustar(cuerpoAjuste(cajaAdmin.id), cookies.admin, corregida.id);

      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(await estado()).toEqual(antes);
    });
  });

  describe('criterio 26 (5): el estado de C', () => {
    it('criterio 26: con la caja C cerrada, 409 CAJA_CERRADA sin escribir ni auditar', async () => {
      await cerrarCajaDePrueba(e.A.id, cajaAdmin.id, e.adminA.id);
      const antes = await estado();

      const respuesta = await ajustar(cuerpoAjuste(corregida.id));

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 26: con la caja C de otro día, 409 CAJA_DE_OTRO_DIA con { cajaId, fecha } sin escribir ni auditar', async () => {
      await cerrarCajaDePrueba(e.A.id, cajaAdmin.id, e.adminA.id);
      const pendiente = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: '2026-11-09' });
      const antes = await estado();

      const respuesta = await ajustar(cuerpoAjuste(corregida.id), cookies.admin, pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_DE_OTRO_DIA');
      expect(detallesDe(respuesta)).toEqual({ cajaId: pendiente.id, fecha: '2026-11-09' });
      expect(await estado()).toEqual(antes);
    });
  });

  describe('criterio 26 (6): la caja corregida', () => {
    it('criterio 26 y 9: una caja corregida que no existe o es de B responde 409 CAJA_CORREGIDA_NO_VALIDA, y es la misma respuesta en los dos casos (no revela cajas de B)', async () => {
      const cerradaDeB = await crearCajaCerradaDePrueba(e.B.id, e.secretariaB.id, { fecha: AYER });
      const antes = await estado();

      const inexistente = await ajustar(cuerpoAjuste(randomUUID()));
      const deB = await ajustar(cuerpoAjuste(cerradaDeB.id));

      for (const respuesta of [inexistente, deB]) {
        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CAJA_CORREGIDA_NO_VALIDA');
      }
      expect(deB.body).toEqual(inexistente.body);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 26: una caja corregida que está ABIERTA (la de otra persona) o es la propia C responde 409 CAJA_CORREGIDA_NO_VALIDA sin escribir ni auditar', async () => {
      const abiertaDeS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      const antes = await estado();

      const ajena = await ajustar(cuerpoAjuste(abiertaDeS2.id));
      const propia = await ajustar(cuerpoAjuste(cajaAdmin.id));

      for (const respuesta of [ajena, propia]) {
        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CAJA_CORREGIDA_NO_VALIDA');
      }
      expect(await estado()).toEqual(antes);
    });
  });

  describe('criterio 26 (7): el egreso no deja el efectivo en negativo', () => {
    it('criterio 26: un ajuste EGRESO mayor que el efectivo esperado de C responde 409 EFECTIVO_INSUFICIENTE con { disponible } sin escribir ni auditar', async () => {
      const antes = await estado();

      const respuesta = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '100.10' }));

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('EFECTIVO_INSUFICIENTE');
      expect(detallesDe(respuesta)).toEqual({ disponible: '100.00' });
      expect(await estado()).toEqual(antes);
    });

    it('criterio 26: un ajuste EGRESO exactamente igual al efectivo esperado se acepta y deja la caja en 0.00; un ajuste INGRESO nunca se rechaza por el efectivo', async () => {
      const exacto = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '100.00' }));
      expect(exacto.status, exacto.texto).toBe(201);
      expect(cajaDe(exacto).resumen.esperado.efectivo).toBe('0.00');

      const ingreso = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'INGRESO', monto: '99999.90' }));
      expect(ingreso.status, ingreso.texto).toBe(201);
    });

    it('criterio 26: el efectivo disponible suma lo que ya entró y lo que ya salió de C, incluidos los ajustes anteriores', async () => {
      await crearEgresoDePrueba(e.A.id, cajaAdmin.id, e.adminA.id, { monto: '60.00' });
      await ajustar(cuerpoAjuste(corregida.id, { tipo: 'INGRESO', monto: '10.00' }));

      const demasiado = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '50.10' }));
      const justo = await ajustar(cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '50.00' }));

      expect(demasiado.status, demasiado.texto).toBe(409);
      expect(detallesDe(demasiado)).toEqual({ disponible: '50.00' });
      expect(justo.status, justo.texto).toBe(201);
    });
  });

  describe('criterio 26: el orden de los rechazos', () => {
    it('criterio 26: el esquema gana sobre el 404 (cuerpo inválido sobre una caja inexistente: 400)', async () => {
      const respuesta = await ajustar(cuerpoAjuste(corregida.id, { monto: '0' }), cookies.admin, randomUUID());

      expect(respuesta.status).toBe(400);
    });

    it('criterio 26: el 404 de C gana sobre la caja corregida inválida y sobre el efectivo (una caja ajena con una corregida inexistente y un egreso enorme: 404)', async () => {
      const respuesta = await ajustar(
        cuerpoAjuste(randomUUID(), { tipo: 'EGRESO', monto: '99999.00' }),
        cookies.admin,
        randomUUID(),
      );

      expect(respuesta.status).toBe(404);
    });

    it('criterio 26: la caja C cerrada gana sobre la caja corregida inválida (CAJA_CERRADA y no CAJA_CORREGIDA_NO_VALIDA)', async () => {
      await cerrarCajaDePrueba(e.A.id, cajaAdmin.id, e.adminA.id);

      const respuesta = await ajustar(cuerpoAjuste(randomUUID()));

      expect(respuesta.status).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
    });

    it('criterio 26: la caja corregida inválida gana sobre el efectivo insuficiente (CAJA_CORREGIDA_NO_VALIDA y no EFECTIVO_INSUFICIENTE)', async () => {
      const respuesta = await ajustar(cuerpoAjuste(randomUUID(), { tipo: 'EGRESO', monto: '99999.00' }));

      expect(respuesta.status).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_CORREGIDA_NO_VALIDA');
    });
  });
});
