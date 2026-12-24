// spec: 004-planes-clases-aforo (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 31, 32 y 33; D-43 punto 9, aprobada por Bryan el 22/12/2026): la clase ya no tiene aforo. Lo que la 004 ordenaba con la fila de la clase se ordena con la fila de su hora en `cupos_por_hora` y después con la de la clase; las carreras se prueban cambiando el entrenador.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirRetenedor,
  ACCION_CLASE_ACTUALIZADA,
  type ClaseDePrueba,
  type ClientePC,
  conClaseRetenida,
  conHorasRetenidas,
  conLimite,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  escucharParaPlanesClases,
  esperarEspera,
  exigirRutasDePlanesYClases,
  leerClase,
  observar,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type Escenario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterios 31 y 33 (críticos): un PATCH /api/clases/{id} toma primero la fila de la hora de la clase (`bloquearHorasParaCupo`) y
// después la fila de la clase, siempre (cambie lo que cambie, o nada), y lee la clase después de bloquearla. Pruebas deterministas: la
// prueba retiene una de las dos filas en una transacción propia, comprueba con `pg_blocking_pids` que la petición quedó esperando y solo
// entonces confirma o revierte. Dos PATCH a la vez responden 200 los dos (nunca 500 ni 40P01) con las auditorías encadenadas.

describe('criterios 31 y 33: el PATCH de una clase se ordena con el cupo de su hora', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let cookieX: string;
  let cookieY: string;
  let adminY: UsuarioDePrueba;
  let clase: ClaseDePrueba;
  let entrenador2: UsuarioDePrueba;
  let entrenador3: UsuarioDePrueba;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutasDePlanesYClases(app);
    e = await crearEscenario();
    adminY = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', clave: CLAVE_COMUN });
    cookieX = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    cookieY = cookieDeUsuario(adminY, AHORA_PRUEBAS);
    entrenador2 = await crearEntrenadorDePrueba(e.A.id);
    entrenador3 = await crearEntrenadorDePrueba(e.A.id);
    clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id);
    await ponerCupo(e.A.id, clase.hora_inicio, 30);
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const patch =
    (cookie: string, cuerpo: unknown, id = clase.id) =>
    () =>
      http.patch(`/api/clases/${id}`, cookie, cuerpo);

  const CUERPOS: [string, () => Record<string, unknown>][] = [
    ['cambiar el entrenador', () => ({ entrenadorId: entrenador2.id })],
    ['desactivar', () => ({ activo: false })],
    ['no cambiar nada', () => ({ activo: true })],
  ];

  it.each(CUERPOS)(
    'criterio 31: %s espera a quien tiene la fila de la hora y, al liberarla, responde 200',
    async (_nombre, cuerpo) => {
      const { resultados, todasEsperaron } = await conHorasRetenidas({
        academiaId: e.A.id,
        horas: [clase.hora_inicio],
        liberar: 'ROLLBACK',
        enviar: [patch(cookieX, cuerpo())],
      });

      expect.soft(todasEsperaron, 'el PATCH debía quedar esperando la fila de la hora').toBe(true);
      expect(resultados[0]?.status, JSON.stringify(resultados[0]?.body)).toBe(200);
    },
  );

  it.each(CUERPOS)(
    'criterio 33: %s toma la hora antes que la clase: mientras espera la fila de la clase, ya tiene la de la hora',
    async (_nombre, cuerpo) => {
      const retenedor = await abrirRetenedor(e.A.id);
      try {
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          e.A.id,
          clase.id,
        ]);
        const peticion = observar(patch(cookieX, cuerpo())());
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [peticion],
          'el PATCH ni respondió ni quedó esperando la fila de la clase.',
        );
        expect(espero, 'el PATCH debía quedar esperando la fila de la clase').toBe(true);
        await expect(
          ejecutarComo(
            'propietario',
            'SELECT cupo FROM cupos_por_hora WHERE academia_id = $1::uuid AND hora_inicio = $2::time(0) FOR UPDATE NOWAIT',
            [e.A.id, clase.hora_inicio],
            { academiaId: e.A.id },
          ),
          'la fila de la hora ya está tomada por quien espera la clase',
        ).rejects.toMatchObject({ code: '55P03' });
        await retenedor.liberar('ROLLBACK');
        const respuesta = await conLimite(peticion.resultado, 'el PATCH no terminó tras liberar la clase');
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    },
  );

  it('criterio 31: la clase se lee después de bloquearla: con el entrenador cambiado y confirmado mientras espera, datosAntes es el nuevo', async () => {
    const retenedor = await abrirRetenedor(e.A.id);
    try {
      await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        e.A.id,
        clase.id,
      ]);
      await retenedor.consultar(
        'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
        [e.A.id, clase.id, entrenador2.id],
      );
      const peticion = observar(patch(cookieX, { entrenadorId: entrenador3.id })());
      const espero = await esperarEspera(
        async () => (await retenedor.sesionesEsperando()) >= 1,
        [peticion],
        'el PATCH ni respondió ni quedó esperando la fila de la clase.',
      );
      expect(espero).toBe(true);
      await retenedor.liberar('COMMIT');
      const respuesta = await conLimite(peticion.resultado, 'el PATCH no terminó');
      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
    const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_ACTUALIZADA);
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]?.datos_antes).toEqual({ entrenadorId: entrenador2.id });
    expect(auditoria[0]?.datos_despues).toEqual({ entrenadorId: entrenador3.id });
  });

  it('criterio 31: dos PATCH a la vez sobre la misma clase responden 200 los dos (ni 500 ni 40P01) y las auditorías encadenan', async () => {
    const { resultados, todasEsperaron } = await conClaseRetenida({
      academiaId: e.A.id,
      claseId: clase.id,
      liberar: 'ROLLBACK',
      enviar: [patch(cookieX, { entrenadorId: entrenador2.id }), patch(cookieY, { entrenadorId: entrenador3.id })],
    });

    expect.soft(todasEsperaron, 'los dos PATCH debían quedar esperando').toBe(true);
    for (const respuesta of resultados) expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const filas = await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_ACTUALIZADA);
    expect(filas).toHaveLength(2);
    const pasos = filas.map((fila) => ({
      antes: (fila.datos_antes as { entrenadorId: string }).entrenadorId,
      despues: (fila.datos_despues as { entrenadorId: string }).entrenadorId,
    }));
    const primero = pasos.find((paso) => paso.antes === e.entrenadorA.id);
    const segundo = pasos.find((paso) => paso !== primero);
    expect(segundo?.antes, 'el antes de la segunda es el después de la primera').toBe(primero?.despues);
    expect((await leerClase(e.A.id, clase.id))?.entrenador_id).toBe(segundo?.despues);
  });

  it('criterio 31: dos clases distintas de la misma hora se ordenan por la hora y ninguna falla', async () => {
    const otra = await crearClaseDePrueba(e.A.id, entrenador2.id, { dia_semana: 2 });

    const { resultados, todasEsperaron } = await conHorasRetenidas({
      academiaId: e.A.id,
      horas: [clase.hora_inicio],
      liberar: 'ROLLBACK',
      enviar: [patch(cookieX, { activo: false }), patch(cookieY, { activo: false }, otra.id)],
    });

    expect.soft(todasEsperaron).toBe(true);
    for (const respuesta of resultados) expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  });
});
