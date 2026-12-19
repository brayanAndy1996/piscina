// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCaja, type CajaDePrueba, crearAppCaja, crearCajaDePrueba } from '../../utilidades/caja';
import { conLimiteCorto } from '../../utilidades/escenario-entrenador';
import { codigoDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  anularPagoSembrado,
  crearEntrenadorDePrueba,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
} from '../../utilidades/pagos-entrenadores';
import {
  type Escenario019,
  prepararEscenario019,
  RUTA_MIS_PAGOS,
  RUTA_PAGOS_ENTRENADORES,
} from '../../utilidades/pagos-entrenadores-api-2';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 21 (crítico, sección 2.1; como el criterio 8 de 012): después de llamar 20 veces a `GET /api/pagos-entrenadores` y a `GET /api/mis-pagos`, ninguna
// fila de `pagos_entrenadores`, `movimientos_caja`, `cajas`, `usuarios` ni `auditoria` cambia (comparación del contenido, como dueño). Cada lectura corre en una
// transacción de la academia, sin `FOR UPDATE`, `FOR SHARE` ni bloqueos consultivos. `POST`, `PUT`, `PATCH` y `DELETE` sobre `/api/mis-pagos` responden 404.
// Lecturas estrictas elegidas: se comparan todas las tablas del negocio de A y de B (un superconjunto de las cinco del criterio); «una transacción de la
// academia» es que las sentencias que leen `pagos_entrenadores` llegan todas dentro de una misma transacción, que empieza con BEGIN, termina con COMMIT y fija
// `app.academia_id` (la spec no fija el nivel de aislamiento: no se comprueba); «sin bloqueos» se prueba de dos maneras: ninguna sentencia lleva `FOR UPDATE`,
// `FOR SHARE`, `FOR NO KEY UPDATE`, `FOR KEY SHARE`, `LOCK` ni `advisory`, y con las filas de los pagos, de los usuarios y de la caja retenidas con `FOR UPDATE` las
// lecturas responden sin esperar; «404» es el mismo estado, código y texto que el mismo método sobre una dirección que no existe, con y sin cuerpo.

describe('las lecturas de pagos a entrenadores solo leen (criterio 21)', () => {
  let ctx: AppCaja;
  let x: Escenario019;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
    caja = await crearCajaDePrueba(x.e.A.id, x.e.adminA.id, { monto_inicial: '500.00' });
    const A = x.e.A.id;
    await sembrarPagoExterno(A, x.e1.id, x.e.adminA.id, { concepto: 'Sueldo de noviembre' });
    await sembrarPagoDesdeCaja(A, x.e1.id, x.e.adminA.id, caja);
    const anulado = await sembrarPagoExterno(A, x.e2.id, x.e.adminA.id, { concepto: 'Quincena anulada' });
    await anularPagoSembrado(A, anulado.id, x.e.adminA.id);
    const entrenadorB = await crearEntrenadorDePrueba(x.e.B.id, { nombres: 'Bruno', apellidos: 'Bravo Soto' });
    await sembrarPagoExterno(x.e.B.id, entrenadorB.id, x.e.adminB.id, { concepto: 'Sueldo de B' });
    await insertarAuditoria(A, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([x.e.A, x.e.B]);
  const pedir = (ruta: string, cookie: string, metodo = 'GET') => pedirCrudo(ctx.app, metodo, ruta, { cookie });

  /** Las rutas de lectura de la 019 con la cookie que las pide. */
  const CASOS: [string, () => string, () => string][] = [
    ['GET /api/pagos-entrenadores (administrador)', () => RUTA_PAGOS_ENTRENADORES, () => x.cookies.admin],
    [
      'GET /api/pagos-entrenadores?entrenadorId=<E1>',
      () => `${RUTA_PAGOS_ENTRENADORES}?entrenadorId=${x.e1.id}`,
      () => x.cookies.admin,
    ],
    [
      'GET /api/pagos-entrenadores?desde=2026-01&hasta=2026-12',
      () => `${RUTA_PAGOS_ENTRENADORES}?desde=2026-01&hasta=2026-12`,
      () => x.cookies.admin,
    ],
    ['GET /api/mis-pagos (entrenador)', () => RUTA_MIS_PAGOS, () => x.cookies.e1],
  ];

  describe('20 lecturas de cada ruta no cambian ninguna tabla ni dejan auditoría', () => {
    it.each(CASOS)('%s', async (_nombre, ruta, cookie) => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (let vez = 0; vez < 20; vez += 1) {
        const respuesta = await pedir(ruta(), cookie());
        expect(respuesta.status, `vez ${vez + 1}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(await leerAuditoriaDeAcademia(x.e.B.id)).toEqual([]);
    });
  });

  describe('una transacción de la academia, sin bloqueos', () => {
    const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
    const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

    it.each(CASOS)(
      '%s: las lecturas de los pagos llegan todas en una misma transacción de la academia, sin FOR UPDATE, FOR SHARE ni bloqueos consultivos y sin escribir',
      async (_nombre, ruta, cookie) => {
        await pedir(ruta(), cookie());

        const { resultado, sentencias, transacciones } = await grabarSentencias(() => pedir(ruta(), cookie()));

        expect(resultado.status, resultado.texto.slice(0, 200)).toBe(200);
        const conLosPagos = transacciones.filter((transaccion) =>
          transaccion.some((sentencia) => /\bpagos_entrenadores\b/i.test(sentencia)),
        );
        expect(conLosPagos, 'las lecturas de pagos_entrenadores ocurren en una sola transacción').toHaveLength(1);
        const unica = conLosPagos[0] as string[];
        expect(unica[0], 'la transacción empieza con BEGIN').toMatch(/^begin\b/i);
        expect(unica.at(-1), 'y termina con COMMIT').toMatch(/^commit\b/i);
        expect(
          unica.some((sentencia) => /app\.academia_id/i.test(sentencia)),
          `es una transacción de la academia (fija app.academia_id): ${unica.slice(0, 3).join(' | ')}`,
        ).toBe(true);
        expect(
          sentencias.filter((sentencia) => BLOQUEOS.test(sentencia)),
          'sin bloqueos',
        ).toEqual([]);
        expect(
          sentencias.filter((sentencia) => ESCRITURAS.test(sentencia)),
          'sin escrituras',
        ).toEqual([]);
      },
    );

    it('con las filas de los pagos, de los usuarios, de la caja y de sus movimientos retenidas con FOR UPDATE, las lecturas responden sin esperar', async () => {
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar(
          'SELECT id FROM pagos_entrenadores WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE',
          [A()],
        );
        await retenedor.consultar('SELECT id FROM usuarios WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE', [A()]);
        await retenedor.consultar('SELECT id FROM cajas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          caja.id,
        ]);
        await retenedor.consultar(
          'SELECT id FROM movimientos_caja WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE',
          [A()],
        );

        const respuestas = await conLimiteCorto(Promise.all(CASOS.map(([, ruta, cookie]) => pedir(ruta(), cookie()))));

        for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect(await retenedor.sesionesEsperando(), 'ninguna lectura espera una fila').toBe(0);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('POST, PUT, PATCH y DELETE sobre /api/mis-pagos responden 404 como una ruta inexistente', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s', async (metodo) => {
      const antes = await instantanea();
      for (const cookie of [x.cookies.e1, x.cookies.admin]) {
        const inexistente = await pedir('/api/ruta-que-no-existe-019', cookie, metodo);

        const sinCuerpo = await pedir(RUTA_MIS_PAGOS, cookie, metodo);
        const conCuerpo = await pedirCrudo(ctx.app, metodo, RUTA_MIS_PAGOS, { cookie, cuerpo: {} });

        for (const respuesta of [sinCuerpo, conCuerpo]) {
          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${metodo} ${RUTA_MIS_PAGOS}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([404, 'NO_ENCONTRADO']);
          expect(respuesta.texto, `${metodo} ${RUTA_MIS_PAGOS}`).toBe(inexistente.texto);
        }
      }

      expect(await instantanea()).toEqual(antes);
    });
  });
});
