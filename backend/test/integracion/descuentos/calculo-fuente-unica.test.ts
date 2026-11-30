// spec: 015-codigos-descuento (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos, totalesDeCaja } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  aplicarEnMatricula,
  comprobarDescuentoAplicado,
  consultarSeguimiento,
  cotizarConCodigo,
  descuentoDe,
  detallesDe,
  type Escenario015,
  prepararEscenarioDe015,
  resumen,
  sembrarDescuento,
  solicitudDeRespuesta,
  vistaDeSeguimiento,
  type CodigoSembrado,
  CLAVES_DEL_DESCUENTO_APLICADO,
} from '../../utilidades/escenario-descuentos';
import { cuerpoCobro, rutaCobro, rutaTicket, sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  RUTA_PENDIENTES,
  pagosPendientesDe,
  sembrarEnVerificacion,
  subirComprobante,
} from '../../utilidades/escenario-pagos-007b';
import { actualizarFilas, type Objeto, type SolicitudSembrada } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { type DescuentoDeReferencia, totalesDeReferencia } from '../../utilidades/total-de-referencia';

// Criterio 11 (crítico, D-03, HU-34, RN-25): el total a cobrar aplica el descuento sobre la base sin redondear y redondea una sola vez, al final (los ejemplos unitarios están en `total-descuento-protegido.test.ts`; aquí, de punta a punta).
// Criterio 12 (crítico, D-03, RN-01, criterio 4 de 007): si el descuento deja el total en S/ 0 o menos, el total a cobrar es S/ 1 (DR-2): 5 clases con un monto fijo de S/ 50 → S/ 1, descontado S/ 41; mes completo de S/ 100 con S/ 100 fijo → S/ 1. Ningún flujo crea un pago de S/ 0
// ni un movimiento de caja de S/ 0.
// Criterio 13 (crítico, D-03, HU-19, criterio 10 de 007): `totalACobrar` es la única función que decide el total de una matrícula: el monto del pago, el de su movimiento de caja, el `montoMostrado` que compara el cobro (409 `MONTO_CAMBIO`), el `monto` que compara el
// comprobante (409 `MONTO_DISTINTO`), el seguimiento, el panel de solicitudes, la bandeja, el ticket y la auditoría salen de ella. Sin descuento, su resultado es el de hoy.
// Criterio 31 (prueba obligatoria, HU-10, DR-9): con un descuento aplicado, el seguimiento, el panel, la bandeja y el ticket suman `descuento` (`descuentoAplicadoSchema`) y su `monto` es el total a cobrar; sin descuento, ninguna de esas respuestas trae la clave nueva; no llevan el id
// del código, `usos_maximos`, los usos ni quién lo creó.
// Lecturas estrictas elegidas: (1) los totales esperados salen de `total-de-referencia.ts` (enteros, sin `number`); (2) el descuento se escribe en la matrícula como dueño de las tablas (la ruta `PUT …/descuento` se prueba aparte) para aislar el cálculo; (3) la «caja esperada» de
// efectivo es la suma de los movimientos de la caja de hoy; (4) el `descuento` de la vista de seguimiento, del panel, de la bandeja y del ticket es un objeto de `descuentoAplicadoSchema` en la propiedad `descuento` del elemento (del ticket: dentro de `ticket`).

interface Caso {
  nombre: string;
  precio: string;
  clasesTotales: number;
  ajustado?: string;
  descuento: DescuentoDeReferencia;
}

const CASOS: Caso[] = [
  {
    nombre: '5 clases de 12, S/ 100, 10 %',
    precio: '100.00',
    clasesTotales: 5,
    descuento: { tipo: 'PORCENTAJE', valor: '10' },
  },
  {
    nombre: '1 clase de 12, S/ 100, 30 % (S/ 6 y no S/ 7)',
    precio: '100.00',
    clasesTotales: 1,
    descuento: { tipo: 'PORCENTAJE', valor: '30' },
  },
  {
    nombre: '5 clases de 12, S/ 100, S/ 5.50 fijo',
    precio: '100.00',
    clasesTotales: 5,
    descuento: { tipo: 'MONTO_FIJO', valor: '5.50' },
  },
  {
    nombre: '5 clases, ajuste de S/ 35 y 10 %',
    precio: '100.00',
    clasesTotales: 5,
    ajustado: '35.00',
    descuento: { tipo: 'PORCENTAJE', valor: '10' },
  },
  {
    nombre: '12 de 12, S/ 120.50, 10 %',
    precio: '120.50',
    clasesTotales: 12,
    descuento: { tipo: 'PORCENTAJE', valor: '10' },
  },
  {
    nombre: '12 de 12, S/ 100, 99 % (S/ 1)',
    precio: '100.00',
    clasesTotales: 12,
    descuento: { tipo: 'PORCENTAJE', valor: '99' },
  },
  {
    nombre: '5 clases de 12, S/ 100, S/ 50 fijo (S/ 1)',
    precio: '100.00',
    clasesTotales: 5,
    descuento: { tipo: 'MONTO_FIJO', valor: '50.00' },
  },
  {
    nombre: 'mes completo de S/ 100 con S/ 100 fijo (S/ 1)',
    precio: '100.00',
    clasesTotales: 12,
    descuento: { tipo: 'MONTO_FIJO', valor: '100.00' },
  },
];

describe('el total con descuento sale de una sola fuente (criterios 11 a 13 y 31)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const totales = (caso: Caso) =>
    totalesDeReferencia({
      precioPlan: caso.precio,
      clasesPorMes: 12,
      clasesTotales: caso.clasesTotales,
      ...(caso.ajustado === undefined ? {} : { montoAjustado: caso.ajustado }),
      descuento: caso.descuento,
    });

  /** Una solicitud cobrable con el descuento del caso ya aplicado (escrito como dueño), y su código. */
  async function solicitudDelCaso(caso: Caso): Promise<{ cliente: SolicitudSembrada; codigo: CodigoSembrado }> {
    const sin = totalesDeReferencia({
      precioPlan: caso.precio,
      clasesPorMes: 12,
      clasesTotales: caso.clasesTotales,
    }).sinDescuento;
    const cliente = await sembrarCobrable(esc.e, {
      precioPlan: caso.precio,
      clasesPorMesPlan: 12,
      clasesTotales: caso.clasesTotales,
      monto: sin,
    });
    if (caso.ajustado !== undefined) {
      await actualizarFilas(
        'propietario',
        'matriculas',
        A(),
        { id: cliente.matriculaId },
        { monto_ajustado: caso.ajustado, motivo_ajuste: 'Ajuste de la prueba' },
      );
    }
    const codigo = await sembrarDescuento(A(), esc.e.adminA.id, {
      tipo: caso.descuento.tipo,
      valor: caso.descuento.valor,
    });
    await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
    return { cliente, codigo };
  }

  const delPanel = async (cliente: SolicitudSembrada): Promise<Objeto> => {
    const respuesta = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: esc.cookies.admin });
    expect(respuesta.status, respuesta.texto).toBe(200);
    const encontrada = (respuesta.body?.['solicitudes'] as Objeto[]).find((s) => s['id'] === cliente.solicitudId);
    expect(encontrada, 'la solicitud aparece en el panel').toBeDefined();
    return encontrada as Objeto;
  };

  describe.each(CASOS)('$nombre', (caso) => {
    it('el seguimiento, el panel y el MONTO_CAMBIO del cobro muestran el mismo total con descuento y el descuento aplicado', async () => {
      const { cliente, codigo } = await solicitudDelCaso(caso);
      const esperado = totales(caso);

      const seguimiento = vistaDeSeguimiento(await consultarSeguimiento(ctx, cliente.token));
      const panel = await delPanel(cliente);
      const desactualizado = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('1000.00'), {
        cookie: esc.cookies.secretaria,
      });

      const aplicado = {
        codigo: codigo.codigo,
        tipo: caso.descuento.tipo,
        valor: caso.descuento.valor,
        totalSinDescuento: esperado.sinDescuento,
        montoDescontado: esperado.descontado,
        total: esperado.total,
      };
      expect(seguimiento['monto']).toBe(esperado.total);
      comprobarDescuentoAplicado(descuentoDe(seguimiento), aplicado);
      expect(panel['monto']).toBe(esperado.total);
      comprobarDescuentoAplicado(descuentoDe(panel), aplicado);
      expect(resumen(desactualizado)).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(desactualizado)['total'], 'el cobro compara con el total con descuento').toBe(esperado.total);
    });

    it('el cobro en efectivo con ese total crea el pago, el movimiento de caja y el ticket con el mismo total, y la caja de hoy suma ese total', async () => {
      const { cliente, codigo } = await solicitudDelCaso(caso);
      const esperado = totales(caso);
      const efectivoAntes = (await totalesDeCaja(A(), esc.cajaA)).ingresosEfectivo;

      const cobro = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro(esperado.total), {
        cookie: esc.cookies.secretaria,
      });

      expect(cobro.status, cobro.texto).toBe(201);
      const pago = cobro.body?.['pago'] as Objeto;
      expect(pago['monto']).toBe(esperado.total);
      const pagos = await leerPagos(A());
      expect(pagos.map((p) => p.monto)).toEqual([esperado.total]);
      const movimientos = await leerMovimientos(A());
      expect(movimientos.filter((m) => m.pago_id === pago['id']).map((m) => m.monto)).toEqual([esperado.total]);
      const efectivoDespues = (await totalesDeCaja(A(), esc.cajaA)).ingresosEfectivo;
      expect(efectivoDespues, 'el efectivo esperado del cierre suma el total con descuento').toBe(
        sumarMontos(efectivoAntes, esperado.total),
      );
      const solicitudRespuesta = solicitudDeRespuesta(cobro);
      expect(solicitudRespuesta['monto']).toBe(esperado.total);
      const ticket = await ctx.http.get(rutaTicket(pago['id'] as string), { cookie: esc.cookies.secretaria });
      expect(ticket.status, ticket.texto).toBe(200);
      const delTicket = ticket.body?.['ticket'] as Objeto;
      expect(delTicket['monto']).toBe(esperado.total);
      comprobarDescuentoAplicado(descuentoDe(delTicket), {
        codigo: codigo.codigo,
        tipo: caso.descuento.tipo,
        valor: caso.descuento.valor,
        totalSinDescuento: esperado.sinDescuento,
        montoDescontado: esperado.descontado,
        total: esperado.total,
      });
      expect(ticket.texto, 'el ticket no lleva el id del código').not.toContain(codigo.id);
      expect(Number(esperado.total), 'ningún total es cero').toBeGreaterThanOrEqual(1);
    });

    it('un comprobante con el monto sin descuento responde 409 MONTO_DISTINTO con el total con descuento, y con el total correcto crea el pago por ese total', async () => {
      const { cliente } = await solicitudDelCaso(caso);
      const esperado = totales(caso);
      const sinDescuento = esperado.sinDescuento;

      const mal = await subirComprobante(ctx, 'academia-a', {
        token: cliente.token,
        datos: datosDeComprobante({ monto: sinDescuento === esperado.total ? '999.00' : sinDescuento }),
      });
      const bien = await subirComprobante(ctx, 'academia-a', {
        token: cliente.token,
        datos: datosDeComprobante({ monto: esperado.total }),
      });

      expect(resumen(mal), mal.texto).toEqual([409, 'MONTO_DISTINTO']);
      expect(detallesDe(mal)['total']).toBe(esperado.total);
      expect(bien.status, bien.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => [p.estado, p.monto])).toEqual([
        ['PENDIENTE_VERIFICACION', esperado.total],
      ]);
    });
  });

  describe('la bandeja de pagos', () => {
    it('muestra el monto del pago (el total con descuento) y el descuento aplicado, sin el id del código', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'BANDEJA10',
        tipo: 'PORCENTAJE',
        valor: '10',
      });
      const cliente = await sembrarEnVerificacion(esc.e, { monto: '42.00', sobrePago: { monto: '38.00' } });
      await aplicarEnMatricula(A(), cliente.matriculaId, codigo);

      const respuesta = await ctx.http.get(RUTA_PENDIENTES, { cookie: esc.cookies.secretaria });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const [pago] = pagosPendientesDe(respuesta);
      expect(pago?.monto).toBe('38.00');
      comprobarDescuentoAplicado(descuentoDe(pago), {
        codigo: 'BANDEJA10',
        tipo: 'PORCENTAJE',
        valor: '10',
        totalSinDescuento: '42.00',
        montoDescontado: '4.00',
        total: '38.00',
      });
      expect(respuesta.texto).not.toContain(codigo.id);
    });
  });

  describe('sin descuento, nada cambia (criterios 13 y 31)', () => {
    it('el seguimiento, el panel, el cobro y el ticket de una solicitud sin código no traen la clave descuento y dan el total de hoy', async () => {
      const cliente = await sembrarCobrable(esc.e);

      const seguimiento = vistaDeSeguimiento(await consultarSeguimiento(ctx, cliente.token));
      const panel = await delPanel(cliente);
      const cobro = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), {
        cookie: esc.cookies.secretaria,
      });
      const ticket = await ctx.http.get(rutaTicket((cobro.body?.['pago'] as Objeto)['id'] as string), {
        cookie: esc.cookies.secretaria,
      });

      expect(seguimiento['monto']).toBe('42.00');
      expect('descuento' in seguimiento, 'el seguimiento no trae `descuento`').toBe(false);
      expect(panel['monto']).toBe('42.00');
      expect('descuento' in panel, 'el panel no trae `descuento`').toBe(false);
      expect(cobro.status, cobro.texto).toBe(201);
      expect(Object.keys(cobro.body ?? {}).sort()).toEqual(['pago', 'solicitud']);
      expect('descuento' in solicitudDeRespuesta(cobro)).toBe(false);
      expect(ticket.status, ticket.texto).toBe(200);
      expect('descuento' in (ticket.body?.['ticket'] as Objeto)).toBe(false);
      expect((ticket.body?.['ticket'] as Objeto)['monto']).toBe('42.00');
    });

    it('la bandeja de una solicitud sin código no trae la clave descuento', async () => {
      await sembrarEnVerificacion(esc.e);

      const respuesta = await ctx.http.get(RUTA_PENDIENTES, { cookie: esc.cookies.secretaria });

      const [pago] = pagosPendientesDe(respuesta);
      expect(pago?.monto).toBe('42.00');
      expect('descuento' in (pago ?? {})).toBe(false);
    });

    it('la cotización pública sin código responde solo { cotizacion } (las mismas claves de hoy)', async () => {
      const respuesta = await cotizarConCodigo(ctx, esc);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['cotizacion']);
    });
  });

  describe('el descuento aplicado muestra solo lo que debe (criterio 31)', () => {
    it('el descuento de cada vista tiene exactamente las seis claves de descuentoAplicadoSchema y ningún dato interno del código', async () => {
      const { cliente, codigo } = await solicitudDelCaso(CASOS[0] as Caso);

      const seguimiento = await consultarSeguimiento(ctx, cliente.token);
      const panel = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: esc.cookies.admin });

      for (const texto of [seguimiento.texto, panel.texto]) {
        expect(texto).not.toContain(codigo.id);
        expect(texto).not.toContain(esc.e.adminA.id);
        expect(texto).not.toMatch(
          /usosMaximos|usos_maximos|usosPorAlumno|usosConfirmados|creadoPor|creado_por|planIds/,
        );
      }
      expect(Object.keys(descuentoDe(vistaDeSeguimiento(seguimiento)) ?? {}).sort()).toEqual(
        CLAVES_DEL_DESCUENTO_APLICADO,
      );
    });
  });

  describe('criterio 12: el tope de S/ 1 también vale en la cotización pública', () => {
    it('la cotización pública con un monto fijo que supera el total responde total 1.00 y descontado igual al total sin descuento menos 1', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'ENORME99', tipo: 'MONTO_FIJO', valor: '99999.99' });

      const respuesta = await cotizarConCodigo(ctx, esc, 'ENORME99');

      expect(respuesta.status, respuesta.texto).toBe(200);
      comprobarDescuentoAplicado(descuentoDe(respuesta.body), {
        codigo: 'ENORME99',
        tipo: 'MONTO_FIJO',
        valor: '99999.99',
        totalSinDescuento: '90.00',
        montoDescontado: '89.00',
        total: '1.00',
      });
    });
  });
});

/** Suma dos montos de texto con dos decimales, con céntimos enteros. */
function sumarMontos(a: string, b: string): string {
  const centimos = (texto: string): bigint => {
    const [enteros = '0', decimales = ''] = texto.split('.');
    return BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2));
  };
  const suma = centimos(a) + centimos(b);
  return `${suma / 100n}.${(suma % 100n).toString().padStart(2, '0')}`;
}
