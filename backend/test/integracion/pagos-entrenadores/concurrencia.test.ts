// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterios 17, 18 y 21 y «Pruebas protegidas existentes que cambian»; D-39 puntos 3 y 6): el pago desde caja y el egreso menor son de la caja de quien los hace, así que la caja de las pruebas es la del administrador, los pagos y los egresos
// que compiten por ella salen de él, y el cierre lo hace el otro administrador (puede cerrar la de otra persona, P1). Un pago desde caja del segundo administrador sale de la suya y ya no compite por esta. Lo que comprueban (una fila, 201 y 200, 409, sin 500) no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_CERRADA,
  ACCION_CAJA_EGRESO,
  type AppCaja,
  type CajaDePrueba,
  cajaDe,
  codigoDe,
  crearAppCaja,
  crearCajaDePrueba,
  cuerpoCierre,
  cuerpoEgreso,
  detallesDe,
  leerCajas,
  leerCierres,
  leerMovimientos,
  type Objeto,
  type RespuestaCaja,
  retenerCaja,
  retenerUsuarios,
  rutaCaja,
} from '../../utilidades/caja';
import { conRetencion } from '../../utilidades/inscripciones';
import { leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  comprobarCoherenciaDeCaja019,
  cuerpoDesdeCaja,
  cuerpoExterno,
  type Escenario019,
  pagoDe,
  prepararEscenario019,
  RUTA_PAGOS_ENTRENADORES,
} from '../../utilidades/pagos-entrenadores-api-2';
import { leerUsuario } from '../../utilidades/usuarios';

// Criterios 14 (parte simultánea) y 15 (críticos, RN-17, criterio 33 de 006, «aforo y caja en transacciones sin carreras» de `CLAUDE.md`). Pruebas
// deterministas, sin tiempos ni esperas fijas: la prueba retiene con `FOR UPDATE` la fila de la caja (o la del entrenador), en una transacción propia sin
// confirmar; envía las peticiones una tras otra (cada una cuando la anterior ya quedó esperando, comprobado con `pg_blocking_pids`, que sale de
// `pg_locks`) y suelta. El orden de bloqueos es el de DT-8: usuarios (actor y entrenador) → … → la caja al final.
//  14. Dos envíos simultáneos con la misma clave dejan un pago, un movimiento (si es desde caja) y una auditoría de cada acción; uno responde 201 y el otro
//      200; nunca 500 ni `40P01`. Con la misma clave y datos distintos: 201 y 409 CLAVE_YA_USADA.
//  15. a) el cierre primero: el cierre responde 200 y el pago 409 SIN_CAJA_ABIERTA, sin pago, movimiento ni auditoría;
//      b) el pago primero (con el `ultimoMovimientoVisto` de antes del pago): el pago responde 201 y el cierre 409 CAJA_CAMBIO;
//      c) con S/ 500.00 disponibles, dos pagos desde caja de «300.00» con claves distintas (y también un pago y un egreso menor de «300.00»): uno responde
//         201 y el otro 409 EFECTIVO_INSUFICIENTE;
//      d) un pago a E1 y la desactivación de E1 (`POST /api/usuarios/{id}/desactivar`) terminan los dos, y el pago responde 201 (DR-9);
//      e) en ningún caso hay 500 ni `40P01`; nunca queda un movimiento en una caja CERRADA, ni un pago desde caja sin su movimiento, ni un movimiento
//         `PAGO_ENTRENADOR` sin su pago; el esperado guardado en el cierre es la suma de los movimientos hasta `movimientosHasta`.
// Elecciones: las dos peticiones salen de administradores distintos cuando no compiten por la caja (así las dos llegan a esperar la fila retenida y no la del actor); las que compiten por la caja del administrador salen de él (030); el cierre declara los S/ 500.00 del monto inicial (diferencia 0, sin observación).

const estados = (respuestas: readonly RespuestaCaja[]) => respuestas.map((r) => r.status).sort((a, b) => a - b);
const resumen = (respuestas: readonly RespuestaCaja[]) => respuestas.map((r) => `${r.status} ${r.texto}`).join(' | ');

describe('pagos a entrenadores contra la caja y contra otras operaciones a la vez (criterios 14 y 15)', () => {
  let ctx: AppCaja;
  let x: Escenario019;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
    caja = await crearCajaDePrueba(x.e.A.id, x.e.adminA.id, { monto_inicial: '500.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  const pago = (cuerpo: Objeto, cookie: string) => () => ctx.http.post(RUTA_PAGOS_ENTRENADORES, cookie, cuerpo);
  const cierre =
    (cookie: string, visto = 0) =>
    () =>
      ctx.http.post(
        rutaCaja(caja.id, '/cierre'),
        cookie,
        cuerpoCierre({ montoDeclarado: '500.00', ultimoMovimientoVisto: visto }),
      );
  const egresoMenor = (monto: string, cookie: string) => () =>
    ctx.http.post(rutaCaja(caja.id, '/egresos'), cookie, cuerpoEgreso({ monto }));
  const desactivar = (id: string, cookie: string) => () => ctx.http.post(`/api/usuarios/${id}/desactivar`, cookie, {});

  /** Ninguna respuesta de la carrera es un error del servidor (un interbloqueo `40P01` saldría como 500). */
  function sinErroresDelServidor(respuestas: readonly RespuestaCaja[]): void {
    for (const respuesta of respuestas) {
      expect(respuesta.status, `error del servidor o interbloqueo: ${resumen(respuestas)}`).toBeLessThan(500);
    }
  }

  describe('criterio 14: dos envíos simultáneos con la misma clave', () => {
    const CASOS: [string, 'EXTERNO' | 'DESDE_CAJA', 'admin' | 'admin2', 'admin' | 'admin2'][] = [
      ['pago externo, dos administradores', 'EXTERNO', 'admin', 'admin2'],
      ['pago externo, el mismo administrador', 'EXTERNO', 'admin', 'admin'],
      ['pago desde caja, el mismo administrador', 'DESDE_CAJA', 'admin', 'admin'],
    ];
    /** Retiene la fila del entrenador (pago externo, que no toca la caja) o la de la caja (pago desde caja). */
    const retener = (origen: 'EXTERNO' | 'DESDE_CAJA') =>
      origen === 'EXTERNO' ? retenerUsuarios(A(), [x.e1.id]) : retenerCaja(A(), caja.id);
    const cuerpoDe = (origen: 'EXTERNO' | 'DESDE_CAJA', sobre: Objeto = {}) =>
      origen === 'EXTERNO' ? cuerpoExterno(x.e1.id, sobre) : cuerpoDesdeCaja(x.e1.id, sobre);

    it.each(CASOS)(
      'criterio 14: %s con los mismos datos: uno responde 201 y el otro 200 con el mismo pago; queda un pago, un movimiento (si es desde caja) y una auditoría de cada acción',
      async (_nombre, origen, primero, segundo) => {
        const cuerpo = cuerpoDe(origen);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retener(origen),
          enviar: [pago(cuerpo, x.cookies[primero]), pago(cuerpo, x.cookies[segundo])],
          liberar: 'ROLLBACK',
          enOrden: true,
        });

        expect(todasEsperaron, 'los dos envíos no quedaron esperando lo que retuvo la prueba').toBe(true);
        sinErroresDelServidor(resultados);
        expect(estados(resultados), resumen(resultados)).toEqual([200, 201]);
        expect(pagoDe(resultados[0] as RespuestaCaja).id, 'el mismo pago').toBe(
          pagoDe(resultados[1] as RespuestaCaja).id,
        );
        expect(await leerPagosEntrenadores(A())).toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
        expect(await leerMovimientos(A())).toHaveLength(origen === 'DESDE_CAJA' ? 1 : 0);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(origen === 'DESDE_CAJA' ? 1 : 0);
        await comprobarCoherenciaDeCaja019(A(), 'misma clave');
      },
    );

    it.each(CASOS)(
      'criterio 14: %s con la misma clave y datos distintos: uno responde 201 y el otro 409 CLAVE_YA_USADA; queda un solo pago',
      async (_nombre, origen, primero, segundo) => {
        const clave = cuerpoDe(origen)['claveIdempotencia'];

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retener(origen),
          enviar: [
            pago(cuerpoDe(origen, { claveIdempotencia: clave, monto: '200.00' }), x.cookies[primero]),
            pago(cuerpoDe(origen, { claveIdempotencia: clave, monto: '201.00' }), x.cookies[segundo]),
          ],
          liberar: 'ROLLBACK',
          enOrden: true,
        });

        expect(todasEsperaron).toBe(true);
        sinErroresDelServidor(resultados);
        expect(estados(resultados), resumen(resultados)).toEqual([201, 409]);
        expect(codigoDe(resultados.find((r) => r.status === 409) as RespuestaCaja)).toBe('CLAVE_YA_USADA');
        const filas = await leerPagosEntrenadores(A());
        expect(filas).toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
        await comprobarCoherenciaDeCaja019(A(), 'misma clave, datos distintos');
      },
    );
  });

  describe('criterio 15 a: el cierre primero', () => {
    it('criterio 15 a: la prueba retiene la caja; el cierre y después el pago desde caja quedan esperando; al soltar, el cierre responde 200 y el pago 409 SIN_CAJA_ABIERTA, sin pago, movimiento ni auditoría', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [cierre(x.cookies.admin2), pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'el cierre y el pago no quedaron esperando la fila de la caja').toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resumen(resultados),
      ).toEqual([
        [200, undefined],
        [409, 'SIN_CAJA_ABIERTA'],
      ]);
      expect(await leerPagosEntrenadores(A()), 'ningún pago').toHaveLength(0);
      expect(await leerMovimientos(A()), 'ningún movimiento').toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_CERRADA)).toHaveLength(1);
      expect((await leerCajas(A()))[0]?.estado).toBe('CERRADA');
      await comprobarCoherenciaDeCaja019(A(), 'el cierre primero');
    });

    it('criterio 15 a: el mismo administrador cierra y paga: el cierre responde 200 y el pago 409 SIN_CAJA_ABIERTA, sin escribir nada del pago', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [cierre(x.cookies.admin), pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron).toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resumen(resultados),
      ).toEqual([
        [200, undefined],
        [409, 'SIN_CAJA_ABIERTA'],
      ]);
      expect(await leerPagosEntrenadores(A())).toHaveLength(0);
      expect(await leerMovimientos(A())).toHaveLength(0);
      await comprobarCoherenciaDeCaja019(A(), 'el cierre primero, mismo administrador');
    });
  });

  describe('criterio 15 b: el pago primero', () => {
    it('criterio 15 b: el pago responde 201 y el cierre (con el ultimoMovimientoVisto de antes del pago) 409 CAJA_CAMBIO, sin cierre ni auditoría de cierre', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin), cierre(x.cookies.admin2, 0)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'el pago y el cierre no quedaron esperando la fila de la caja').toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resumen(resultados),
      ).toEqual([
        [201, undefined],
        [409, 'CAJA_CAMBIO'],
      ]);
      expect(await leerCierres(A()), 'ningún cierre').toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_CERRADA)).toHaveLength(0);
      expect((await leerCajas(A()))[0]?.estado).toBe('ABIERTA');
      expect(await leerPagosEntrenadores(A())).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(1);
      await comprobarCoherenciaDeCaja019(A(), 'el pago primero');
    });
  });

  describe('criterio 15 c: dos salidas a la vez sobre el mismo efectivo', () => {
    it('criterio 15 c: con S/ 500.00, dos pagos desde caja de "300.00" con claves distintas: uno responde 201 y el otro 409 EFECTIVO_INSUFICIENTE con { disponible: "200.00" }; queda un pago y el esperado es "200.00"', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin), pago(cuerpoDesdeCaja(x.e2.id), x.cookies.admin)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'los dos pagos no quedaron esperando la fila de la caja').toBe(true);
      sinErroresDelServidor(resultados);
      expect(estados(resultados), resumen(resultados)).toEqual([201, 409]);
      const rechazado = resultados.find((r) => r.status === 409) as RespuestaCaja;
      expect(codigoDe(rechazado)).toBe('EFECTIVO_INSUFICIENTE');
      expect(detallesDe(rechazado)).toEqual({ disponible: '200.00' });
      expect(await leerPagosEntrenadores(A()), 'nunca quedan los dos').toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_EGRESO)).toHaveLength(1);
      const actual = await ctx.http.get('/api/cajas/actual', x.cookies.admin);
      expect(cajaDe(actual).resumen.esperado.efectivo).toBe('200.00');
      await comprobarCoherenciaDeCaja019(A(), 'dos pagos');
    });

    it('criterio 15 c: con S/ 500.00, un pago desde caja de "300.00" y después un egreso menor de "300.00": el pago responde 201 y el egreso 409 EFECTIVO_INSUFICIENTE', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin), egresoMenor('300.00', x.cookies.admin)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron).toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resumen(resultados),
      ).toEqual([
        [201, undefined],
        [409, 'EFECTIVO_INSUFICIENTE'],
      ]);
      expect(detallesDe(resultados[1] as RespuestaCaja)).toEqual({ disponible: '200.00' });
      expect(await leerPagosEntrenadores(A())).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      await comprobarCoherenciaDeCaja019(A(), 'pago y egreso menor');
    });

    it('criterio 15 c: con S/ 500.00, un egreso menor de "300.00" y después un pago desde caja de "300.00": el egreso responde 201 y el pago 409 EFECTIVO_INSUFICIENTE, sin pago ni auditoría del pago', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [egresoMenor('300.00', x.cookies.admin), pago(cuerpoDesdeCaja(x.e1.id), x.cookies.admin)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron).toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resumen(resultados),
      ).toEqual([
        [201, undefined],
        [409, 'EFECTIVO_INSUFICIENTE'],
      ]);
      expect(detallesDe(resultados[1] as RespuestaCaja)).toEqual({ disponible: '200.00' });
      expect(await leerPagosEntrenadores(A()), 'el pago rechazado no deja nada').toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(0);
      expect(await leerMovimientos(A())).toHaveLength(1);
      await comprobarCoherenciaDeCaja019(A(), 'egreso menor y pago');
    });

    it('criterio 15 c (control): dos pagos desde caja de "200.00" que caben en los S/ 500.00 responden los dos 201, también al mismo entrenador, y el esperado queda en "100.00"', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerCaja(A(), caja.id),
        enviar: [
          pago(cuerpoDesdeCaja(x.e1.id, { monto: '200.00' }), x.cookies.admin),
          pago(cuerpoDesdeCaja(x.e1.id, { monto: '200.00' }), x.cookies.admin),
        ],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron).toBe(true);
      sinErroresDelServidor(resultados);
      expect(estados(resultados), resumen(resultados)).toEqual([201, 201]);
      expect(await leerPagosEntrenadores(A())).toHaveLength(2);
      expect(await leerMovimientos(A())).toHaveLength(2);
      const actual = await ctx.http.get('/api/cajas/actual', x.cookies.admin);
      expect(cajaDe(actual).resumen.esperado.efectivo).toBe('100.00');
      await comprobarCoherenciaDeCaja019(A(), 'dos pagos que caben');
    });
  });

  describe('criterio 15 d: el pago a un entrenador y su desactivación a la vez', () => {
    const CASOS: ['EXTERNO' | 'DESDE_CAJA', string, 'pago' | 'desactivacion'][] = [
      ['EXTERNO', 'el pago llega primero', 'pago'],
      ['EXTERNO', 'la desactivación llega primero', 'desactivacion'],
      ['DESDE_CAJA', 'el pago llega primero', 'pago'],
      ['DESDE_CAJA', 'la desactivación llega primero', 'desactivacion'],
    ];

    describe.each([
      ['otro administrador desactiva', 'admin2'],
      ['el mismo administrador desactiva', 'admin'],
    ] as [string, 'admin' | 'admin2'][])('%s', (_quien, quienDesactiva) => {
      it.each(CASOS)(
        'criterio 15 d: pago %s, %s: los dos terminan, el pago responde 201 (DR-9) y E1 queda inactivo',
        async (origen, _orden, primero) => {
          const cuerpo = origen === 'EXTERNO' ? cuerpoExterno(x.e1.id) : cuerpoDesdeCaja(x.e1.id);
          const delPago = pago(cuerpo, x.cookies.admin);
          const deLaDesactivacion = desactivar(x.e1.id, x.cookies[quienDesactiva]);

          const { resultados, todasEsperaron } = await conRetencion({
            academiaId: A(),
            retener: retenerUsuarios(A(), [x.e1.id]),
            enviar: primero === 'pago' ? [delPago, deLaDesactivacion] : [deLaDesactivacion, delPago],
            liberar: 'ROLLBACK',
            enOrden: true,
          });

          expect(todasEsperaron, 'las dos peticiones no quedaron esperando la fila del entrenador').toBe(true);
          sinErroresDelServidor(resultados);
          const [respuestaDelPago, respuestaDeLaDesactivacion] =
            primero === 'pago' ? [resultados[0], resultados[1]] : [resultados[1], resultados[0]];
          expect(respuestaDelPago?.status, resumen(resultados)).toBe(201);
          expect(respuestaDeLaDesactivacion?.status, resumen(resultados)).toBe(200);
          expect((await leerUsuario(A(), x.e1.id))?.estado).toBe('INACTIVO');
          expect(await leerPagosEntrenadores(A())).toHaveLength(1);
          expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
          expect(await leerMovimientos(A())).toHaveLength(origen === 'DESDE_CAJA' ? 1 : 0);
          await comprobarCoherenciaDeCaja019(A(), 'el entrenador a la vez');
        },
      );
    });
  });
});
