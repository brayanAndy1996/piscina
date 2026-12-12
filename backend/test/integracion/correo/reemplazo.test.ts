import { ThrottlerStorage } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENVIADOR_CORREO } from '../../../src/infraestructura/correo';
import { crearAppConReloj } from '../../utilidades/usuarios';
import {
  AHORA_005,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  EnviadorDePrueba,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  rutaPublica,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { dejarPasarEventos } from '../../utilidades/inscripciones-ronda1';
import { esperarHasta } from '../../utilidades/modulos';

// Criterio 6 de 028 (D-37): con CORREO_PROVEEDOR=ninguno, un enviador de prueba puesto con `overrideProvider(ENVIADOR_CORREO)` recibe los mismos
// mensajes de siempre: el interruptor solo elige qué clase se inyecta por defecto y no toca a los servicios.

const SIN_LIMITES = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

describe('un enviador de prueba reemplaza al desactivado (criterio 6)', () => {
  const correo = new EnviadorDePrueba();
  let app: NestExpressApplication;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj(AHORA_005, {
      variables: { CORREO_PROVEEDOR: 'ninguno' },
      ajustar: (constructor) =>
        constructor
          .overrideProvider(ThrottlerStorage)
          .useValue(SIN_LIMITES)
          .overrideProvider(ENVIADOR_CORREO)
          .useValue(correo),
    }));
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    correo.mensajes.length = 0;
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('la inscripción con correo entrega el mismo SEGUIMIENTO_SOLICITUD de siempre', async () => {
    const DIRECCION = 'familia.reemplazo@ejemplo.test';

    const respuesta = await request(app.getHttpServer())
      .post(rutaPublica('academia-a', '/inscripcion'))
      .send(await cuerpoInscripcion(e, { sobre: { alumno: { correo: DIRECCION } } }));

    expect(respuesta.status, respuesta.text).toBe(201);
    const solicitud = solicitudDe({ body: respuesta.body as Record<string, unknown>, status: respuesta.status });
    await esperarHasta(() => correo.mensajes.length >= 1);
    await dejarPasarEventos();
    expect(correo.mensajes).toHaveLength(1);
    expect(correo.mensajes[0]).toMatchObject({
      academiaId: e.A.id,
      para: DIRECCION,
      plantilla: 'SEGUIMIENTO_SOLICITUD',
    });
    const valores = Object.values(correo.mensajes[0]?.datos ?? {});
    expect(valores.some((valor) => valor.includes(solicitud.enlace))).toBe(true);
  });
});
