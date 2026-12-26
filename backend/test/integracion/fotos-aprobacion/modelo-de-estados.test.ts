// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  columnasDe,
  llavesCompuestasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
} from '../../utilidades/catalogo-evaluaciones';
import {
  actualizarMultimedia,
  type Columnas,
  type EstadoFoto,
  exigirModeloDe041b,
  filaMultimediaValida,
  insertarMultimedia,
  leerMultimedia,
  MOTIVO_DE_FOTO_RECHAZADA,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { filaDeFoto } from '../../utilidades/fotos-041b';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 36 de la 041b (crítico, D-23): `estado_multimedia` suma `PENDIENTE` y `RECHAZADA`, y `multimedia`, `resuelta_por`, `resuelta_en` y `motivo_rechazo`. El trigger acepta solo `SUBIENDO` → `PENDIENTE`, `VISIBLE` o `DESCARTADA`; `PENDIENTE` → `VISIBLE`,
// `RECHAZADA` o `ELIMINADA`; `VISIBLE` → `ELIMINADA`. Fallan con 23514, como app y como dueño: una `VISIBLE` sin quién y cuándo la aprobó, una `RECHAZADA` sin motivo, volver a `PENDIENTE` y resolver dos veces. RLS, llaves compuestas y privilegios por columna, como hoy.
// Lecturas elegidas (la spec no precisa la forma): «volver a PENDIENTE» y las demás transiciones prohibidas se prueban con todas las columnas compañeras en orden (la resolución y el motivo, a nulo; `eliminada_*` según el destino), para que el rechazo sea de la transición y no de un `CHECK` de otra columna;
// `motivo_rechazo` es `text` o `varchar`; `archivos_borrados_en` se puede poner en una `RECHAZADA` (como en una `ELIMINADA` o `DESCARTADA`) y no en una `PENDIENTE` ni en una `VISIBLE`; una `RECHAZADA` sigue ocupando su clave de idempotencia (criterio 39: el reintento es 409).
// No se exige nada sobre `resuelta_*` en una fila nueva `SUBIENDO` ni sobre quién y cuándo en una `RECHAZADA`: la spec no lo dice.

const ROLES = ['propietario', 'app'] as const;
const AHORA = new Date('2026-11-15T15:00:00.000Z');
const SIN_ALMACEN = { raiz: '' };
const ESTADOS: readonly EstadoFoto[] = ['SUBIENDO', 'PENDIENTE', 'VISIBLE', 'RECHAZADA', 'ELIMINADA', 'DESCARTADA'];
const PERMITIDAS: Readonly<Record<EstadoFoto, readonly EstadoFoto[]>> = {
  SUBIENDO: ['PENDIENTE', 'VISIBLE', 'DESCARTADA'],
  PENDIENTE: ['VISIBLE', 'RECHAZADA', 'ELIMINADA'],
  VISIBLE: ['ELIMINADA'],
  RECHAZADA: [],
  ELIMINADA: [],
  DESCARTADA: [],
};
const PARES = ESTADOS.flatMap((de) => ESTADOS.filter((a) => a !== de).map((a) => [de, a] as const));
const PROHIBIDOS = PARES.filter(([de, a]) => !PERMITIDAS[de].includes(a));
const VALIDOS = PARES.filter(([de, a]) => PERMITIDAS[de].includes(a));

describe('el modelo de la foto con aprobación (criterio 36 de la 041b)', () => {
  let e: EscenarioPagos;
  let entrenadoraB: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenadoraB = await crearUsuarioDePrueba({
      academiaId: e.B.id,
      rol: 'ENTRENADOR',
      nombres: 'Berta',
      apellidos: 'DeBZq',
    });
  });

  async function padres(academia: 'A' | 'B' = 'A') {
    const esA = academia === 'A';
    const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
      planId: esA ? e.plan.id : e.planB.id,
      claseIds: [esA ? e.lunes.id : e.lunesB.id],
    });
    return {
      academiaId: esA ? e.A.id : e.B.id,
      alumnoId: cliente.alumnoId,
      subidoPor: esA ? e.entrenadorA.id : entrenadoraB.id,
      resueltaPor: esA ? e.secretariaA.id : e.secretariaB.id,
    };
  }
  type Padres = Awaited<ReturnType<typeof padres>>;

  const sembrar = (p: Padres, estado: EstadoFoto) => sembrarFoto(SIN_ALMACEN, { ...p, estado, conArchivos: false });

  /** El cambio bien formado hacia `destino` (todas las columnas que ese estado pide, y las que no, a nulo). */
  function cambioHacia(destino: EstadoFoto, p: Padres): Columnas {
    const sinEliminar = { eliminada_en: null, eliminada_por: null };
    const sinResolver = { resuelta_por: null, resuelta_en: null, motivo_rechazo: null };
    switch (destino) {
      case 'PENDIENTE':
      case 'SUBIENDO':
      case 'DESCARTADA':
        return { estado: destino, ...sinResolver, ...sinEliminar };
      case 'VISIBLE':
        return {
          estado: destino,
          resuelta_por: p.resueltaPor,
          resuelta_en: AHORA,
          motivo_rechazo: null,
          ...sinEliminar,
        };
      case 'RECHAZADA':
        return {
          estado: destino,
          resuelta_por: p.resueltaPor,
          resuelta_en: AHORA,
          motivo_rechazo: MOTIVO_DE_FOTO_RECHAZADA,
          ...sinEliminar,
        };
      case 'ELIMINADA':
        return { estado: destino, eliminada_en: AHORA, eliminada_por: p.subidoPor };
    }
  }

  /** Lo que escribe la API en una transición permitida (solo sus columnas). */
  function cambioValido(destino: EstadoFoto, p: Padres): Columnas {
    if (destino === 'VISIBLE') return { estado: destino, resuelta_por: p.resueltaPor, resuelta_en: AHORA };
    if (destino === 'RECHAZADA') {
      return {
        estado: destino,
        resuelta_por: p.resueltaPor,
        resuelta_en: AHORA,
        motivo_rechazo: MOTIVO_DE_FOTO_RECHAZADA,
      };
    }
    if (destino === 'ELIMINADA') return { estado: destino, eliminada_en: AHORA, eliminada_por: p.subidoPor };
    return { estado: destino };
  }

  const rechazada = async (operacion: Promise<unknown>, codigo = '23514') =>
    expect(operacion).rejects.toMatchObject({ code: codigo });

  describe('el catálogo', () => {
    beforeEach(exigirModeloDe041b);

    it('estado_multimedia tiene exactamente los seis estados', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT e.enumlabel AS valor FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = 'estado_multimedia' ORDER BY e.enumlabel`,
      );

      expect((rows as { valor: string }[]).map((f) => f.valor)).toEqual([...ESTADOS].sort());
    });

    it('multimedia suma resuelta_por, resuelta_en y motivo_rechazo, los tres nulos por defecto', async () => {
      const columnas = await columnasDe('multimedia');

      expect(columnas.get('resuelta_por')).toMatchObject({ tipo: 'uuid', obligatoria: false, por_defecto: null });
      expect(columnas.get('resuelta_en')?.tipo).toBe('timestamp(3) with time zone');
      expect(columnas.get('resuelta_en')?.obligatoria).toBe(false);
      expect(columnas.get('motivo_rechazo')?.tipo).toMatch(/^(text|character varying(\(\d+\))?)$/);
      expect(columnas.get('motivo_rechazo')?.obligatoria).toBe(false);
    });

    it('resuelta_por es una llave compuesta a usuarios de su academia', async () => {
      expect(await llavesCompuestasDe('multimedia')).toContain('academia_id,resuelta_por->usuarios(academia_id,id)');
    });

    it('la app actualiza exactamente las columnas de antes más resuelta_por, resuelta_en y motivo_rechazo, sin privilegios de tabla', async () => {
      const { actualizables, conReferences } = await privilegiosDeColumna('multimedia');

      expect([...actualizables].sort()).toEqual(
        [
          'actualizado_en',
          'archivos_borrados_en',
          'eliminada_en',
          'eliminada_por',
          'estado',
          'motivo_rechazo',
          'resuelta_en',
          'resuelta_por',
        ].sort(),
      );
      expect(conReferences).toEqual([]);
      expect(await privilegiosDeTabla('multimedia')).toMatchObject({ UPDATE: false, DELETE: false, TRUNCATE: false });
      expect(await rlsDe('multimedia')).toEqual([{ activada: true, forzada: true }]);
    });
  });

  describe.each(ROLES)('transiciones, como %s', (rol: RolPruebas) => {
    beforeEach(exigirModeloDe041b);

    it.each(VALIDOS)('%s → %s se acepta', async (de, a) => {
      const p = await padres();
      const foto = await sembrar(p, de);

      expect(await actualizarMultimedia(rol, p.academiaId, foto.id, cambioValido(a, p))).toBe(1);

      expect((await filaDeFoto(p.academiaId, foto.id)).estado).toBe(a);
    });

    it.each(PROHIBIDOS)('%s → %s es 23514 y la fila no cambia', async (de, a) => {
      const p = await padres();
      const foto = await sembrar(p, de);
      const antes = await filaDeFoto(p.academiaId, foto.id);

      await rechazada(actualizarMultimedia(rol, p.academiaId, foto.id, cambioHacia(a, p)));

      expect(await filaDeFoto(p.academiaId, foto.id)).toEqual(antes);
    });

    it.each(['PENDIENTE', 'SUBIENDO'] as const)(
      'una %s no pasa a VISIBLE sin quién y cuándo la aprobó (23514)',
      async (de) => {
        const p = await padres();
        const foto = await sembrar(p, de);
        const antes = await filaDeFoto(p.academiaId, foto.id);

        for (const cambios of [
          { estado: 'VISIBLE' },
          { estado: 'VISIBLE', resuelta_por: p.resueltaPor },
          { estado: 'VISIBLE', resuelta_en: AHORA },
        ]) {
          await rechazada(actualizarMultimedia(rol, p.academiaId, foto.id, cambios));
        }
        expect(await filaDeFoto(p.academiaId, foto.id)).toEqual(antes);
      },
    );

    it('una PENDIENTE no pasa a RECHAZADA sin motivo (23514)', async () => {
      const p = await padres();
      const foto = await sembrar(p, 'PENDIENTE');

      await rechazada(
        actualizarMultimedia(rol, p.academiaId, foto.id, {
          estado: 'RECHAZADA',
          resuelta_por: p.resueltaPor,
          resuelta_en: AHORA,
        }),
      );

      expect((await filaDeFoto(p.academiaId, foto.id)).estado).toBe('PENDIENTE');
    });

    it.each(['VISIBLE', 'RECHAZADA', 'ELIMINADA'] as const)(
      'resolver dos veces una %s (cambiar quién, cuándo o el motivo) es 23514',
      async (estado) => {
        const p = await padres();
        const foto = await sembrar(p, estado);
        const antes = await filaDeFoto(p.academiaId, foto.id);
        const cambios: Columnas[] = [
          { resuelta_por: p.subidoPor },
          { resuelta_en: new Date(AHORA.getTime() + 3_600_000) },
          ...(estado === 'RECHAZADA' ? [{ motivo_rechazo: 'Otro motivo distinto' }] : []),
        ];

        for (const cambio of cambios) await rechazada(actualizarMultimedia(rol, p.academiaId, foto.id, cambio));

        expect(await filaDeFoto(p.academiaId, foto.id)).toEqual(antes);
      },
    );

    it('al borrar una VISIBLE no se puede reescribir quién la aprobó (23514)', async () => {
      const p = await padres();
      const foto = await sembrar(p, 'VISIBLE');

      await rechazada(
        actualizarMultimedia(rol, p.academiaId, foto.id, {
          ...cambioValido('ELIMINADA', p),
          resuelta_por: p.subidoPor,
        }),
      );

      expect((await filaDeFoto(p.academiaId, foto.id)).estado).toBe('VISIBLE');
    });

    it('archivos_borrados_en se anota una vez en una RECHAZADA y no en una PENDIENTE (23514)', async () => {
      const p = await padres();
      const rechazadaFoto = await sembrar(p, 'RECHAZADA');
      const pendiente = await sembrar(p, 'PENDIENTE');

      expect(
        await actualizarMultimedia(rol, p.academiaId, rechazadaFoto.id, { archivos_borrados_en: AHORA }),
        'una RECHAZADA pierde sus archivos',
      ).toBe(1);
      await rechazada(
        actualizarMultimedia(rol, p.academiaId, rechazadaFoto.id, {
          archivos_borrados_en: new Date(AHORA.getTime() + 60_000),
        }),
      );
      await rechazada(actualizarMultimedia(rol, p.academiaId, pendiente.id, { archivos_borrados_en: AHORA }));
    });

    it.each(['PENDIENTE', 'VISIBLE', 'RECHAZADA'] as const)('una fila nueva no nace %s (23514)', async (estado) => {
      const p = await padres();
      const antes = (await leerMultimedia(p.academiaId)).length;

      await rechazada(
        insertarMultimedia(
          rol,
          p.academiaId,
          filaMultimediaValida(p, {
            estado,
            ...(estado === 'PENDIENTE' ? {} : { resuelta_por: p.resueltaPor, resuelta_en: AHORA }),
            ...(estado === 'RECHAZADA' ? { motivo_rechazo: MOTIVO_DE_FOTO_RECHAZADA } : {}),
          }),
        ),
      );

      expect(await leerMultimedia(p.academiaId)).toHaveLength(antes);
    });

    it('resuelta_por de otra academia es 23503', async () => {
      const p = await padres();
      const foto = await sembrar(p, 'PENDIENTE');

      await rechazada(
        actualizarMultimedia(rol, p.academiaId, foto.id, {
          estado: 'VISIBLE',
          resuelta_por: e.secretariaB.id,
          resuelta_en: AHORA,
        }),
        '23503',
      );

      expect((await filaDeFoto(p.academiaId, foto.id)).estado).toBe('PENDIENTE');
    });

    it.each(['PENDIENTE', 'RECHAZADA'] as const)(
      'una %s sigue ocupando su clave de idempotencia: la misma clave del mismo autor es 23505',
      async (estado) => {
        const p = await padres();
        const clave = randomUUID();
        await sembrarFoto(SIN_ALMACEN, { ...p, estado, conArchivos: false, claveIdempotencia: clave });

        await rechazada(
          insertarMultimedia(rol, p.academiaId, filaMultimediaValida(p, { clave_idempotencia: clave })),
          '23505',
        );
      },
    );
  });

  describe('RLS: la academia A no ve ni toca las pendientes y rechazadas de B', () => {
    beforeEach(exigirModeloDe041b);

    it('como app con A en el contexto, leer las de B no da filas y actualizarlas no toca ninguna', async () => {
      const b = await padres('B');
      const pendiente = await sembrar(b, 'PENDIENTE');
      const rechazadaDeB = await sembrar(b, 'RECHAZADA');
      const antes = await leerMultimedia(b.academiaId);
      expect(antes.map((f) => f.estado).sort(), 'control: B tiene sus dos filas').toEqual(
        expect.arrayContaining(['PENDIENTE', 'RECHAZADA']),
      );

      const { rows } = await ejecutarComo(
        'app',
        'SELECT id FROM multimedia WHERE id = ANY($1::uuid[])',
        [[pendiente.id, rechazadaDeB.id]],
        { academiaId: e.A.id },
      );

      expect(rows).toEqual([]);
      expect(
        await actualizarMultimedia('app', e.A.id, pendiente.id, {
          estado: 'VISIBLE',
          resuelta_por: e.secretariaA.id,
          resuelta_en: AHORA,
        }),
      ).toBe(0);
      expect(await leerMultimedia(b.academiaId)).toEqual(antes);
    });
  });
});
