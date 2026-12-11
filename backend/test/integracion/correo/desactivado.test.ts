import { ThrottlerStorage } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENVIADOR_CORREO, EnviadorCorreoDesactivado } from '../../../src/infraestructura/correo';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { rutaAprobacion, rutaRechazo, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  cuerpoInscripcion,
  cuerpoInscripcionMenor,
  leerSolicitudes,
  rutaPublica,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { dejarPasarEventos } from '../../utilidades/inscripciones-ronda1';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { leerPagos } from '../../utilidades/pagos';
import { crearAppConReloj } from '../../utilidades/usuarios';

// Criterios 7 y 8 de 028 (D-37): con CORREO_PROVEEDOR=ninguno, la inscripción, la aprobación y el rechazo de un comprobante y el cobro en efectivo
// responden y escriben en la base como siempre, y el registro técnico, al nivel más detallado, no menciona plantillas, «Correo simulado», los
// correos, el token ni el enlace.

const SIN_LIMITES = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

describe('con CORREO_PROVEEDOR=ninguno nada se envía y todo lo demás sigue igual', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let app: NestExpressApplication;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj(AHORA_007, {
      variables: { CORREO_PROVEEDOR: 'ninguno' },
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      ajustar: (constructor) => constructor.overrideProvider(ThrottlerStorage).useValue(SIN_LIMITES),
    }));
  });
  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e);
    await abrirCajaDeHoy(e);
  });
  afterAll(async () => {
    await app?.close();
  });

  const ponerCorreo = (alumnoId: string, direccion: string) =>
    ejecutarComo(
      'propietario',
      'UPDATE alumnos SET correo = $3 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, alumnoId, direccion],
      { academiaId: e.A.id },
    );

  function textoDelRegistro(desde: number): string {
    return lineas.slice(desde).join('\n');
  }

  function sinRastroDelCorreo(texto: string, prohibidos: readonly string[]): void {
    for (const prohibido of [
      'Correo simulado',
      'SEGUIMIENTO_SOLICITUD',
      'PAGO_CONFIRMADO',
      'PAGO_RECHAZADO',
      ...prohibidos,
    ]) {
      expect(texto, `el registro no debe llevar ${prohibido}`).not.toContain(prohibido);
    }
  }

  it('el enviador inyectado es EnviadorCorreoDesactivado', () => {
    expect(app.get(ENVIADOR_CORREO)).toBeInstanceOf(EnviadorCorreoDesactivado);
  });

  it('inscripción con correo del alumno y del apoderado: 201 como siempre y sin rastro del correo', async () => {
    const antes = lineas.length;
    const DIRECCION = 'alumno.apagado@ejemplo.test';
    const DIRECCION_APODERADO = 'apoderado.apagado@ejemplo.test';

    const respuesta = await request(app.getHttpServer())
      .post(rutaPublica('academia-a', '/inscripcion'))
      .send(await cuerpoInscripcion(e, { sobre: { alumno: { correo: DIRECCION } } }));
    const menor = await request(app.getHttpServer())
      .post(rutaPublica('academia-a', '/inscripcion'))
      .send(
        await cuerpoInscripcionMenor(e, {
          sobre: { alumno: { correo: DIRECCION }, apoderado: { correo: DIRECCION_APODERADO } },
        }),
      );

    expect(respuesta.status, respuesta.text).toBe(201);
    const solicitud = solicitudDe({ body: respuesta.body as Record<string, unknown>, status: respuesta.status });
    expect(menor.status, menor.text).toBe(201);
    await dejarPasarEventos();
    expect(await leerSolicitudes(e.A.id)).toHaveLength(2);
    sinRastroDelCorreo(textoDelRegistro(antes), [
      DIRECCION,
      DIRECCION_APODERADO,
      'ejemplo.test',
      solicitud.token,
      solicitud.enlace,
    ]);
  });

  it('aprobar y rechazar un comprobante: 200 como siempre, el pago cambia de estado y el registro no trae rastro del correo', async () => {
    const aprobada = await sembrarEnVerificacion(e);
    const rechazada = await sembrarEnVerificacion(e);
    await ponerCorreo(aprobada.alumnoId, 'aprobada.apagado@ejemplo.test');
    await ponerCorreo(rechazada.alumnoId, 'rechazada.apagado@ejemplo.test');
    const antes = lineas.length;

    const aprobacion = await request(app.getHttpServer())
      .post(rutaAprobacion(aprobada.pagoId))
      .set('Cookie', cookies.secretaria)
      .send({});
    const rechazo = await request(app.getHttpServer())
      .post(rutaRechazo(rechazada.pagoId))
      .set('Cookie', cookies.secretaria)
      .send({ motivo: 'La imagen no se lee, sube otra foto' });

    expect(aprobacion.status, aprobacion.text).toBe(200);
    expect(rechazo.status, rechazo.text).toBe(200);
    await dejarPasarEventos();
    const pagos = await leerPagos(e.A.id);
    expect(pagos.find((pago) => pago.id === aprobada.pagoId)?.estado).toBe('CONFIRMADO');
    expect(pagos.find((pago) => pago.id === rechazada.pagoId)?.estado).toBe('RECHAZADO');
    sinRastroDelCorreo(textoDelRegistro(antes), ['ejemplo.test', aprobada.token, rechazada.token]);
  });

  it('cobrar en efectivo: 201 como siempre y sin rastro del correo', async () => {
    const cliente = await sembrarCobrable(e);
    await ponerCorreo(cliente.alumnoId, 'efectivo.apagado@ejemplo.test');
    const antes = lineas.length;

    const respuesta = await request(app.getHttpServer())
      .post(rutaCobro(cliente.solicitudId))
      .set('Cookie', cookies.secretaria)
      .send({ ...cuerpoCobro('42.00') });

    expect(respuesta.status, respuesta.text).toBe(201);
    await dejarPasarEventos();
    const pagos = await leerPagos(e.A.id);
    expect(pagos.filter((pago) => pago.estado === 'CONFIRMADO')).toHaveLength(1);
    sinRastroDelCorreo(textoDelRegistro(antes), ['ejemplo.test', cliente.token]);
  });
});
