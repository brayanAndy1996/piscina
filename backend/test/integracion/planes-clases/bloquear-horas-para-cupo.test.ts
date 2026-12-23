// spec: 004-planes-clases-aforo (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 20; D-43 punto 9, aprobada por Bryan el 22/12/2026): `bloquearClasesParaCupo(tx, claseIds)` pasa a ser `bloquearHorasParaCupo(tx, horas)` sobre `cupos_por_hora` (antes `bloquear-clases-para-cupo.test.ts`, criterio 23 de la 004). Las comprobaciones de una sola sentencia, orden, academia y cruce son las mismas, ahora por hora.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma } from '../../../src/generated/prisma/client';
import { crearAppDePruebas } from '../../utilidades/aplicacion';
import { ejecutarComo } from '../../utilidades/base-datos';
import { ponerCupos } from '../../utilidades/cupos-por-hora';
import {
  abrirRetenedor,
  cargarModuloDeCupos,
  conLimite,
  cuposDevueltos,
  esperarEspera,
  type ModuloCupos,
  observar,
} from '../../utilidades/planes-clases';
import {
  type BaseDatosPrueba,
  type ClientePrueba,
  obtenerBaseDatos,
  type TransaccionAcademiaPrueba,
} from '../../utilidades/modulos';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 20 (crítico): `bloquearHorasParaCupo(tx, horas)` bloquea con UNA sola sentencia `… WHERE academia_id = tx.academiaId AND
// hora_inicio = ANY(…) ORDER BY hora_inicio FOR UPDATE` y devuelve el cupo de cada hora pedida (0 si no hay fila o es nulo). Horas
// repetidas no cambian nada; una lista vacía no ejecuta ninguna sentencia. Dos transacciones con [07, 18] y [18, 07] terminan las dos.
// Las pruebas de espera son deterministas: la prueba retiene una fila con su propia transacción y mira `pg_blocking_pids`.

function textoDe(consulta: unknown): string {
  if (Array.isArray(consulta)) return (consulta as string[]).join(' ');
  if (consulta !== null && typeof consulta === 'object' && 'sql' in consulta) return String(consulta.sql);
  return '';
}

/** La misma transacción, pero anotando cada sentencia que se envía a la base. */
function contando(tx: TransaccionAcademiaPrueba): { tx: TransaccionAcademiaPrueba; sentencias: string[] } {
  const sentencias: string[] = [];
  const cliente: ClientePrueba = {
    $queryRaw<T = unknown>(consulta: TemplateStringsArray | Prisma.Sql, ...valores: unknown[]): Promise<T> {
      sentencias.push(textoDe(consulta));
      return tx.cliente.$queryRaw<T>(consulta, ...valores);
    },
    $executeRaw(consulta: TemplateStringsArray | Prisma.Sql, ...valores: unknown[]): Promise<number> {
      sentencias.push(textoDe(consulta));
      return tx.cliente.$executeRaw(consulta, ...valores);
    },
  };
  return { tx: { academiaId: tx.academiaId, cliente }, sentencias };
}

/** Sesiones cuya cadena de bloqueos llega al `pid` indicado. */
async function sesionesEsperandoA(pid: number): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `WITH RECURSIVE cadena(pid) AS (
       SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
       UNION
       SELECT a.pid FROM pg_stat_activity a JOIN cadena c ON c.pid = ANY(pg_blocking_pids(a.pid))
     )
     SELECT count(*)::int AS n FROM cadena`,
    [pid],
  );
  return (rows[0] as { n: number }).n;
}

describe('criterio 20: bloquearHorasParaCupo', () => {
  let app: NestExpressApplication;
  let baseDatos: BaseDatosPrueba;
  let cupo: ModuloCupos;
  let e: Escenario;

  beforeAll(async () => {
    app = await crearAppDePruebas({ nivelRegistro: 'silent' });
    baseDatos = await obtenerBaseDatos(app);
  });
  beforeEach(async () => {
    cupo = await cargarModuloDeCupos();
    e = await crearEscenario();
    // A: 07:00 con 30, 09:00 cerrada (nulo), 18:00 con 45; las 12:00 no tienen fila. B: las mismas horas con otros cupos.
    await ponerCupos(e.A.id, { '07:00': 30, '09:00': null, '18:00': 45 });
    await ponerCupos(e.B.id, { '07:00': 11, '12:00': 12, '18:00': 13 });
  });
  afterAll(async () => {
    await app?.close();
  });

  const bloquear = async (academiaId: string, horas: readonly string[]) =>
    cuposDevueltos(await baseDatos.conAcademia(academiaId, (tx) => cupo.bloquearHorasParaCupo(tx, horas)));

  /** ¿Otra transacción puede bloquear ya la fila de la hora? (`FOR UPDATE NOWAIT` falla con 55P03 si alguien la retiene). */
  async function estaBloqueada(academiaId: string, hora: string): Promise<boolean> {
    try {
      await ejecutarComo(
        'propietario',
        'SELECT cupo FROM cupos_por_hora WHERE academia_id = $1::uuid AND hora_inicio = $2::time(0) FOR UPDATE NOWAIT',
        [academiaId, hora],
        { academiaId },
      );
      return false;
    } catch (error) {
      if ((error as { code?: string }).code === '55P03') return true;
      throw error;
    }
  }

  describe('qué devuelve', () => {
    it('criterio 20: el cupo de cada hora pedida de la academia; 0 si está cerrada o no tiene fila', async () => {
      expect(await bloquear(e.A.id, ['07:00', '09:00', '12:00', '18:00'])).toEqual({
        '07:00': 30,
        '09:00': 0,
        '12:00': 0,
        '18:00': 45,
      });
    });

    it('criterio 20: en conAcademia(B) devuelve los de B', async () => {
      expect(await bloquear(e.B.id, ['07:00', '09:00', '12:00', '18:00'])).toEqual({
        '07:00': 11,
        '09:00': 0,
        '12:00': 12,
        '18:00': 13,
      });
    });

    it('criterio 20: las horas repetidas no cambian nada', async () => {
      expect(await bloquear(e.A.id, ['18:00', '07:00', '18:00', '18:00', '07:00'])).toEqual({
        '07:00': 30,
        '18:00': 45,
      });
    });

    it('criterio 20: lee el valor de ahora (sin caché)', async () => {
      expect(await bloquear(e.A.id, ['07:00'])).toEqual({ '07:00': 30 });
      await ponerCupos(e.A.id, { '07:00': 31 });
      expect(await bloquear(e.A.id, ['07:00'])).toEqual({ '07:00': 31 });
    });
  });

  describe('cuántas sentencias ejecuta', () => {
    it('criterio 20: con una lista vacía no ejecuta ninguna sentencia', async () => {
      const { resultado, sentencias } = await baseDatos.conAcademia(e.A.id, async (tx) => {
        const contada = contando(tx);
        return { resultado: await cupo.bloquearHorasParaCupo(contada.tx, []), sentencias: contada.sentencias };
      });

      expect(cuposDevueltos(resultado)).toEqual({});
      expect(sentencias).toEqual([]);
    });

    it.each([
      ['una hora', ['07:00']],
      ['varias horas, con repetidas y sin fila', ['18:00', '07:00', '12:00', '07:00']],
    ])('criterio 20: con %s ejecuta una sola sentencia', async (_nombre, horas) => {
      const sentencias = await baseDatos.conAcademia(e.A.id, async (tx) => {
        const contada = contando(tx);
        await cupo.bloquearHorasParaCupo(contada.tx, horas);
        return contada.sentencias;
      });

      expect(sentencias).toHaveLength(1);
    });
  });

  describe('qué bloquea', () => {
    it('criterio 20: las horas pedidas de la academia, hasta confirmar; no las demás ni las de otra academia', async () => {
      let durante: Record<string, boolean> = {};

      await baseDatos.conAcademia(e.A.id, async (tx) => {
        await cupo.bloquearHorasParaCupo(tx, ['07:00', '18:00']);
        durante = {
          a07: await estaBloqueada(e.A.id, '07:00'),
          a09: await estaBloqueada(e.A.id, '09:00'),
          a18: await estaBloqueada(e.A.id, '18:00'),
          b07: await estaBloqueada(e.B.id, '07:00'),
          b18: await estaBloqueada(e.B.id, '18:00'),
        };
      });

      expect(durante).toEqual({ a07: true, a09: false, a18: true, b07: false, b18: false });
      expect(await estaBloqueada(e.A.id, '07:00'), 'tras confirmar ya no está bloqueada').toBe(false);
    });

    it('criterio 20: bloquea en orden de hora (ORDER BY hora_inicio): con la del medio retenida, la anterior queda tomada y la posterior libre', async () => {
      const retenedor = await abrirRetenedor(e.A.id);
      let pedido: { terminada: () => boolean; resultado: Promise<Record<string, number>> } | undefined;
      try {
        await retenedor.consultar(
          "SELECT cupo FROM cupos_por_hora WHERE academia_id = $1::uuid AND hora_inicio = '09:00' FOR UPDATE",
          [e.A.id],
        );
        pedido = observar(bloquear(e.A.id, ['18:00', '07:00', '09:00']));
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [pedido],
          'la petición ni terminó ni quedó esperando la hora del medio.',
        );
        expect(espero, 'debía quedar esperando la hora que retiene la prueba').toBe(true);
        expect(await estaBloqueada(e.A.id, '07:00'), 'la de las 07:00 ya la tiene quien espera').toBe(true);
        expect(await estaBloqueada(e.A.id, '18:00'), 'la de las 18:00 todavía está libre').toBe(false);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
      expect(await conLimite(pedido?.resultado ?? Promise.resolve({}), 'no terminó')).toEqual({
        '07:00': 30,
        '09:00': 0,
        '18:00': 45,
      });
    });
  });

  describe('dos transacciones con las horas en orden cruzado', () => {
    it('criterio 20: [07, 18] y [18, 07] terminan las dos, sin 40P01; la segunda espera a la primera', async () => {
      let soltar: () => void = () => undefined;
      const compuerta = new Promise<void>((resolver) => {
        soltar = resolver;
      });
      let pidDeLaPrimera = 0;
      let primeraBloqueo!: () => void;
      const primeraYaBloqueo = new Promise<void>((resolver) => {
        primeraBloqueo = resolver;
      });
      const primera = observar(
        baseDatos.conAcademia(e.A.id, async (tx) => {
          const resultado = await cupo.bloquearHorasParaCupo(tx, ['07:00', '18:00']);
          const [fila] = await tx.cliente.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
          pidDeLaPrimera = fila?.pid ?? 0;
          primeraBloqueo();
          await compuerta;
          return cuposDevueltos(resultado);
        }),
      );
      try {
        await conLimite(primeraYaBloqueo, 'la primera transacción no llegó a bloquear');
        const segunda = observar(bloquear(e.A.id, ['18:00', '07:00']));
        const espero = await esperarEspera(
          async () => (await sesionesEsperandoA(pidDeLaPrimera)) >= 1,
          [segunda],
          'la segunda ni terminó ni quedó esperando a la primera.',
        );
        expect(espero).toBe(true);
        soltar();

        const [deLaPrimera, deLaSegunda] = await conLimite(
          Promise.all([primera.resultado, segunda.resultado]),
          'las dos debían terminar (sin interbloqueo)',
        );
        expect(deLaPrimera).toEqual({ '07:00': 30, '18:00': 45 });
        expect(deLaSegunda).toEqual({ '07:00': 30, '18:00': 45 });
      } finally {
        soltar();
        await primera.resultado.catch(() => undefined);
      }
    });
  });
});
