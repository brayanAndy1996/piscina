import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';

// Spec 019, criterio 26 (prueba no protegida; DT-18): la semilla deja en `delfines` tres pagos externos a Mario Castro Vega (entrenador 10000003), registrados por la administradora de ejemplo (10000001):
// dos `CANCELADO` (periodos 2026-10 y 2026-11) y uno `ANULADO` (2026-11, motivo «Monto equivocado»); ninguno desde caja, sin auditoría y sin cambiar la caja de ejemplo (criterio 45 de 006). Repetir la
// semilla no los duplica ni pisa lo editado; `tiburones` queda sin pagos.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

interface FilaPago {
  id: string;
  periodo: string;
  monto: string;
  fecha_pago: string;
  concepto: string;
  origen: string;
  movimiento_caja_id: string | null;
  estado: string;
  entrenador_dni: string;
  entrenador: string;
  registrado_por_dni: string;
  anulado_por_dni: string | null;
  motivo_anulacion: string | null;
}

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function leerPagos(academiaId: string): Promise<FilaPago[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT p.id::text AS id, to_char(p.periodo, 'YYYY-MM') AS periodo, p.monto::text AS monto, to_char(p.fecha_pago, 'YYYY-MM-DD') AS fecha_pago,
            p.concepto, p.origen::text AS origen, p.movimiento_caja_id::text AS movimiento_caja_id, p.estado::text AS estado,
            e.dni AS entrenador_dni, e.nombres || ' ' || e.apellidos AS entrenador, r.dni AS registrado_por_dni, a.dni AS anulado_por_dni,
            p.motivo_anulacion
       FROM pagos_entrenadores p
       JOIN usuarios e ON e.academia_id = p.academia_id AND e.id = p.entrenador_id
       JOIN usuarios r ON r.academia_id = p.academia_id AND r.id = p.registrado_por
       LEFT JOIN usuarios a ON a.academia_id = p.academia_id AND a.id = p.anulado_por
      WHERE p.academia_id = $1::uuid ORDER BY p.fecha_pago, p.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaPago[];
}

describe('semilla: pagos a entrenadores de ejemplo (criterio 26)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con dos pagos externos CANCELADO (2026-10 y 2026-11) y uno ANULADO (2026-11, «Monto equivocado») a Mario Castro Vega, de la administradora y sin auditoría; tiburones sin pagos',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const pagos = await leerPagos(delfinesId);
      expect(pagos).toHaveLength(3);
      for (const pago of pagos) {
        expect(pago).toMatchObject({
          origen: 'EXTERNO',
          movimiento_caja_id: null,
          entrenador_dni: '10000003',
          entrenador: 'Mario Castro Vega',
          registrado_por_dni: '10000001',
        });
      }
      const cancelados = pagos.filter((pago) => pago.estado === 'CANCELADO');
      expect(cancelados.map((pago) => pago.periodo).sort()).toEqual(['2026-10', '2026-11']);
      for (const pago of cancelados) {
        expect(pago).toMatchObject({ anulado_por_dni: null, motivo_anulacion: null });
      }
      const anulados = pagos.filter((pago) => pago.estado === 'ANULADO');
      expect(anulados).toEqual([
        expect.objectContaining({
          periodo: '2026-11',
          anulado_por_dni: '10000001',
          motivo_anulacion: 'Monto equivocado',
        }),
      ]);
      for (const accion of ['PAGO_ENTRENADOR_REGISTRADO', 'PAGO_ENTRENADOR_ANULADO']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerPagos(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'la caja de ejemplo no cambia: sigue con su único egreso menor y sin movimientos de pago a entrenadores (DT-18); los otros movimientos son el ajuste de ejemplo de la 030 la renovación con rebaja de la 039 y el pago de la cuenta por reactivar de la 043a',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');

      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT concepto::text AS concepto FROM movimientos_caja WHERE academia_id = $1::uuid`,
        [delfinesId],
        { academiaId: delfinesId },
      );

      expect((rows as { concepto: string }[]).map((fila) => fila.concepto).sort()).toEqual([
        'AJUSTE',
        'EGRESO_MENOR',
        'MENSUALIDAD',
        // 043a, criterio 21: el efectivo de la cuenta de ejemplo por reactivar.
        'MENSUALIDAD',
      ]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no los duplica ni pisa lo que el administrador haya hecho (un pago anulado después)',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const [cancelado] = (await leerPagos(delfinesId)).filter((pago) => pago.estado === 'CANCELADO');
      await ejecutarComo(
        'propietario',
        `UPDATE pagos_entrenadores
            SET estado = 'ANULADO'::estado_pago_entrenador, anulado_por = registrado_por, anulado_en = registrado_en + INTERVAL '1 hour',
                motivo_anulacion = 'Se anuló en la prueba', actualizado_en = registrado_en + INTERVAL '1 hour'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [delfinesId, cancelado?.id],
        { academiaId: delfinesId },
      );
      const antes = await leerPagos(delfinesId);

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerPagos(delfinesId)).toEqual(antes);
      expect(antes.filter((pago) => pago.estado === 'ANULADO')).toHaveLength(2);
    },
    TIMEOUT,
  );
});
