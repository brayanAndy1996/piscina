// spec: 027-limite-peticiones-proxy (pruebas protegidas)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cuerpoApertura } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_SOLICITUD_CREADA,
  codigoDe,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  IP_RE,
  leerConsentimientos,
  leerSolicitudes,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { type AppLimites, crearAppLimites, desdeIp } from '../../utilidades/limites-proxy';
import { AHORA_PRUEBAS, cookieDeUsuario, dniInventado } from '../../utilidades/usuarios';

// Criterios 3 y 9 de la 027 (crítico; D-07, RN-22): hay una sola IP del cliente en toda la API. La que los límites usan es la misma que
// se guarda como `ip_origen` de la solicitud, como IP de los consentimientos (evidencia de la Ley 29733), en la auditoría (con y sin sesión)
// y la que cuenta en el límite de 5 reservas sin pagar por conexión (005, criterios 25 y 60).

describe('criterios 3 y 9: la IP del cliente en los datos guardados', () => {
  let e: EscenarioInscripcion;
  let api: AppLimites | undefined;

  beforeEach(async () => {
    e = await crearEscenarioInscripcion();
  });
  afterEach(async () => {
    await api?.cerrar();
    api = undefined;
  });

  const enviar = async (cliente: AppLimites, cabeceras: Record<string, string | string[]>) =>
    cliente.post('/api/a/academia-a/inscripcion', await cuerpoInscripcion(e), cabeceras);

  it('criterio 3: sin proxies de confianza, una inscripción con X-Forwarded-For: 203.0.113.9 guarda el socket como ip_origen, en los consentimientos y en la auditoría', async () => {
    api = await crearAppLimites();

    const respuesta = await enviar(api, {
      ...desdeIp('203.0.113.9'),
      'x-real-ip': '203.0.113.9',
      'cf-connecting-ip': '203.0.113.9',
      'true-client-ip': '203.0.113.9',
      forwarded: 'for=203.0.113.9',
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    const [solicitud] = await leerSolicitudes(e.A.id);
    expect(solicitud?.ip_origen).toMatch(IP_RE);
    const consentimientos = await leerConsentimientos(e.A.id);
    expect(consentimientos.length).toBeGreaterThan(0);
    for (const consentimiento of consentimientos) expect(consentimiento.ip).toMatch(IP_RE);
    const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_SOLICITUD_CREADA);
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]?.ip).toMatch(IP_RE);
  });

  it('criterio 9: con la lista loopback y X-Forwarded-For: 198.51.100.1, 203.0.113.44, la IP es 203.0.113.44 en ip_origen, en los consentimientos y en la auditoría de la solicitud', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const respuesta = await enviar(api, desdeIp('198.51.100.1', '203.0.113.44'));

    expect(respuesta.status, respuesta.texto).toBe(201);
    const [solicitud] = await leerSolicitudes(e.A.id);
    expect(solicitud?.ip_origen).toBe('203.0.113.44');
    const consentimientos = await leerConsentimientos(e.A.id);
    expect(consentimientos.length).toBeGreaterThan(0);
    for (const consentimiento of consentimientos) expect(consentimiento.ip).toBe('203.0.113.44');
    const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_SOLICITUD_CREADA);
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]?.ip).toBe('203.0.113.44');
  });

  it('criterio 9: con una IPv6 en X-Forwarded-For, ip_origen guarda la dirección exacta (no el bloque)', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });

    const respuesta = await enviar(api, desdeIp('2001:db8:1:2::7'));

    expect(respuesta.status, respuesta.texto).toBe(201);
    const [solicitud] = await leerSolicitudes(e.A.id);
    expect(solicitud?.ip_origen).toBe('2001:db8:1:2::7');
  });

  it('criterio 9: con sesión, la auditoría de la apertura de caja guarda 203.0.113.44', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    const cookie = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);

    const respuesta = await api.pedir('POST', '/api/cajas', {
      cuerpo: cuerpoApertura(),
      headers: { ...desdeIp('198.51.100.1', '203.0.113.44'), cookie },
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    const auditoria = await leerAuditoriaDeAcademia(e.A.id, 'CAJA_ABIERTA');
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]?.ip).toBe('203.0.113.44');
  });

  it('criterio 3: sin proxies de confianza, la apertura de caja con X-Forwarded-For audita el socket', async () => {
    api = await crearAppLimites();
    const cookie = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);

    const respuesta = await api.pedir('POST', '/api/cajas', {
      cuerpo: cuerpoApertura(),
      headers: { ...desdeIp('203.0.113.44'), cookie },
    });

    expect(respuesta.status, respuesta.texto).toBe(201);
    const [fila] = await leerAuditoriaDeAcademia(e.A.id, 'CAJA_ABIERTA');
    expect(fila?.ip).toMatch(IP_RE);
  });

  it('criterio 9: el límite de 5 reservas sin pagar por conexión cuenta por la IP del cliente: con 5 activas desde 203.0.113.44, un envío con X-Forwarded-For: 198.51.100.2, 203.0.113.44 responde 409 LIMITE_DE_RESERVAS_PENDIENTES y desde 203.0.113.45 entra (201)', async () => {
    api = await crearAppLimites({ proxies: 'loopback' });
    for (let i = 0; i < 5; i++) {
      await sembrarSolicitud(e.A.id, {
        planId: e.plan.id,
        claseIds: [e.lunes.id],
        ipOrigen: '203.0.113.44',
        dni: dniInventado(),
      });
    }

    const frenada = await enviar(api, desdeIp('198.51.100.2', '203.0.113.44'));
    const otraConexion = await enviar(api, desdeIp('198.51.100.2', '203.0.113.45'));

    expect([frenada.status, codigoDe(frenada)], frenada.texto).toEqual([409, 'LIMITE_DE_RESERVAS_PENDIENTES']);
    expect(otraConexion.status, otraConexion.texto).toBe(201);
  });

  it('criterio 3: sin proxies de confianza, las 5 activas del socket frenan aunque la cabecera diga otra IP, y una cabecera con una IP "libre" no evade el límite', async () => {
    api = await crearAppLimites();
    for (let i = 0; i < 5; i++) {
      await sembrarSolicitud(e.A.id, {
        planId: e.plan.id,
        claseIds: [e.lunes.id],
        ipOrigen: '127.0.0.1',
        dni: dniInventado(),
      });
    }

    const respuesta = await enviar(api, desdeIp('203.0.113.200'));

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'LIMITE_DE_RESERVAS_PENDIENTES']);
  });
});
