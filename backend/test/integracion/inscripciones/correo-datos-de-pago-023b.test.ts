import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { fijarFilaConfiguracion } from '../../utilidades/configuracion';
import { sembrarDescuento } from '../../utilidades/escenario-descuentos';
import {
  type AppInscripciones,
  AHORA_005,
  cotizacionEsperada,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoCotizacion,
  cuerpoInscripcion,
  EnviadorDePrueba,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  type Objeto,
  rutaPublica,
  solicitudDe,
} from '../../utilidades/inscripciones';

// Criterio 30 de la 023b (prueba obligatoria, no protegida; D-05, D-19, DT-10 del plan): el correo `SEGUIMIENTO_SOLICITUD` suma a sus `datos`, solo los
// que tienen valor, `monto` (el total a pagar con dos decimales, con el descuento si lo hay), `yapeNumero`, `yapeTitular` y `whatsappComprobantes`. Las
// claves de siempre (`nombreAcademia`, `codigo`, `enlace`) no cambian, el correo sale después de confirmar y el registro del envío simulado sigue
// sin el destinatario, el enlace ni el token. Los datos de una academia nunca viajan en el correo de otra.

const DIRECCION = 'familia.reservada@ejemplo.test';
const CLAVES_DE_SIEMPRE = ['codigo', 'enlace', 'nombreAcademia'];

describe('correo SEGUIMIENTO_SOLICITUD con el monto y los datos de pago (criterio 30)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  const correo = new EnviadorDePrueba();
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones({ correo, nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    correo.mensajes.length = 0;
    correo.fallar = false;
    correo.alEnviar = undefined;
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const enviar = (cuerpo: unknown) => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);
  const conCorreo = (sobre: Objeto = {}) =>
    cuerpoInscripcion(e, { sobre: { alumno: { correo: DIRECCION }, ...sobre } });
  const datosDelCorreo = (): Record<string, string> => {
    expect(correo.mensajes).toHaveLength(1);
    return { ...correo.mensajes[0]?.datos };
  };

  it('sin datos de pago configurados, suma solo el monto con dos decimales y conserva las claves de siempre', async () => {
    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    const solicitud = solicitudDe(respuesta);
    const datos = datosDelCorreo();
    expect(Object.keys(datos).sort()).toEqual([...CLAVES_DE_SIEMPRE, 'monto'].sort());
    expect(datos['monto']).toMatch(/^[0-9]+\.[0-9]{2}$/);
    expect(datos['monto']).toBe(cotizacionEsperada(e.plan, [e.lunes, e.miercoles, e.viernes], AHORA_005).monto);
    expect(datos).toMatchObject({ nombreAcademia: 'Academia A', codigo: solicitud.codigo, enlace: solicitud.enlace });
  });

  it('con Yape y WhatsApp configurados los suma; el titular, la cuenta y el teléfono de la academia no', async () => {
    await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
    await fijarFilaConfiguracion(e.A.id, 'yape_titular', 'Academia Delfines SAC');
    await fijarFilaConfiguracion(e.A.id, 'whatsapp_comprobantes', '955512345');
    await fijarFilaConfiguracion(e.A.id, 'transferencia_cuenta', '191-0000000-0-00');
    await fijarFilaConfiguracion(e.A.id, 'telefono', '(01) 555-0199');

    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    const datos = datosDelCorreo();
    expect(Object.keys(datos).sort()).toEqual(
      [...CLAVES_DE_SIEMPRE, 'monto', 'whatsappComprobantes', 'yapeNumero', 'yapeTitular'].sort(),
    );
    expect(datos).toMatchObject({
      yapeNumero: '987654321',
      yapeTitular: 'Academia Delfines SAC',
      whatsappComprobantes: '955512345',
    });
  });

  it('solo suma lo que tiene valor: con solo el WhatsApp, no hay claves del Yape ni valores vacíos', async () => {
    await fijarFilaConfiguracion(e.A.id, 'whatsapp_comprobantes', '955512345');
    await fijarFilaConfiguracion(e.A.id, 'yape_titular', null);

    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    const datos = datosDelCorreo();
    expect(Object.keys(datos).sort()).toEqual([...CLAVES_DE_SIEMPRE, 'monto', 'whatsappComprobantes'].sort());
    expect(Object.values(datos).every((valor) => valor.length > 0)).toBe(true);
  });

  it('un valor guardado que no es válido se ignora como en la configuración (no viaja en el correo)', async () => {
    await fijarFilaConfiguracion(e.A.id, 'whatsapp_comprobantes', '855512345');
    await fijarFilaConfiguracion(e.A.id, 'yape_numero', 987654321);

    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(Object.keys(datosDelCorreo()).sort()).toEqual([...CLAVES_DE_SIEMPRE, 'monto'].sort());
  });

  it('la configuración es la de la academia de la inscripción: los datos de B no viajan en el correo de A', async () => {
    await fijarFilaConfiguracion(e.B.id, 'yape_numero', '966698765');
    await fijarFilaConfiguracion(e.B.id, 'whatsapp_comprobantes', '966698765');
    await fijarFilaConfiguracion(e.A.id, 'whatsapp_comprobantes', '955512345');

    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    const datos = datosDelCorreo();
    expect(datos['whatsappComprobantes']).toBe('955512345');
    expect(datos).not.toHaveProperty('yapeNumero');
    expect(JSON.stringify(datos)).not.toContain('966698765');
  });

  it('no se guarda en caché: un cambio de la configuración se ve en la inscripción siguiente', async () => {
    await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
    expect((await enviar(await conCorreo())).status).toBe(201);
    expect(correo.mensajes[0]?.datos['yapeNumero']).toBe('987654321');

    await fijarFilaConfiguracion(e.A.id, 'yape_numero', '912345678');
    expect((await enviar(await conCorreo())).status).toBe(201);

    expect(correo.mensajes[1]?.datos['yapeNumero']).toBe('912345678');
  });

  it('con un código de descuento, el monto es el total con descuento', async () => {
    const codigo = await sembrarDescuento(e.A.id, e.adminA.id, { tipo: 'PORCENTAJE', valor: '10' });
    const cotizada = await ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), {
      ...cuerpoCotizacion(e),
      codigoDescuento: codigo.codigo,
    });
    expect(cotizada.status, cotizada.texto).toBe(200);
    const total = (cotizada.body?.['descuento'] as Objeto)['total'] as string;
    const sinDescuento = cotizacionEsperada(e.plan, [e.lunes, e.miercoles, e.viernes], AHORA_005).monto;
    expect(total).not.toBe(sinDescuento);

    const respuesta = await enviar(
      await conCorreo({ inscripcion: { codigoDescuento: codigo.codigo, montoMostrado: total } }),
    );

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(datosDelCorreo()['monto']).toBe(total);
  });

  it('sin correo en el formulario no se llama al enviador; el correo sale después de confirmar y sin esperar', async () => {
    expect((await enviar(await cuerpoInscripcion(e))).status).toBe(201);
    expect(correo.mensajes).toEqual([]);

    let enviado = false;
    correo.alEnviar = async () => {
      await new Promise((resolver) => setTimeout(resolver, 300));
      enviado = true;
    };
    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(enviado, 'la respuesta no espera al proveedor').toBe(false);
    await esperarHasta(() => enviado);
  });

  it('el registro técnico no lleva el destinatario, el enlace, el token ni los datos de pago', async () => {
    await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
    await fijarFilaConfiguracion(e.A.id, 'whatsapp_comprobantes', '955512345');
    correo.fallar = true;

    const respuesta = await enviar(await conCorreo());

    expect(respuesta.status, respuesta.texto).toBe(201);
    const solicitud = solicitudDe(respuesta);
    await esperarHasta(() => correo.mensajes.length === 1);
    await new Promise((resolver) => setTimeout(resolver, 150));
    const registro = lineas.join('\n');
    for (const secreto of [DIRECCION, solicitud.token, solicitud.enlace, '987654321', '955512345']) {
      expect(registro, secreto).not.toContain(secreto);
    }
  });
});
