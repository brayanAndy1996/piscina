// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { conClienteComo, limpiarBase } from '../../utilidades/base-datos';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  exigirTablasDePlanesYClases,
} from '../../utilidades/planes-clases';
import { leerVigencia } from '../../utilidades/vigencia-clases';

// Criterio 1 (crítico, RN-11, D-40), ataque ronda 1 de 031a, F4: el CHECK `clases_vigencia_por_mes` no depende de la zona horaria de la sesión: calcula el último día del mes sin pasar por `timestamptz`. Como dueño, los casos del CHECK del criterio 1 y un `vigencia_fin` histórico
// (1900-12-31 se acepta; 1900-12-30, 23514) dan el mismo resultado con `SET TIME ZONE` en `UTC`, `America/Lima` y `Asia/Tokyo`.
// Lecturas elegidas: (1) además de las tres zonas de la spec se prueban `Pacific/Kiritimati` y `Pacific/Kanton`, que son las zonas donde un `date` histórico (1900-12-31) o el 1994-12-31 (día que esas islas se saltaron) cambian de día al pasar por `timestamptz`; (2) el CHECK se prueba con `UPDATE`
// de una clase existente (sin vigencia) y como dueño, con la zona fijada en la transacción con `set_config('TimeZone', …, true)`; (3) el 1994-12-31 es un último día de mes y se acepta, y el 1994-12-30 no lo es y da 23514.

const ZONAS = ['UTC', 'America/Lima', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Kanton'] as const;

type Caso = [nombre: string, inicio: string | null, fin: string | null];

const INVALIDAS: Caso[] = [
  ['un inicio que no es el día 1 (2027-01-15)', '2027-01-15', null],
  ['un fin que no es el último día (2027-03-30)', null, '2027-03-30'],
  ['un fin del día 1 (2027-03-01)', null, '2027-03-01'],
  ['un fin del 28 de febrero de un año bisiesto (2028-02-28)', null, '2028-02-28'],
  ['un inicio posterior al fin (2027-04-01 y 2027-03-31)', '2027-04-01', '2027-03-31'],
  ['un fin histórico que no es el último día (1900-12-30)', null, '1900-12-30'],
  ['un fin histórico que no es el último día (1900-12-01)', null, '1900-12-01'],
  ['un fin del 30 de diciembre de 1994 (no es el último día)', null, '1994-12-30'],
  ['un inicio histórico que no es el día 1 (1900-12-31)', '1900-12-31', null],
];
const VALIDAS: Caso[] = [
  ['de 2027-01 a 2027-03', '2027-01-01', '2027-03-31'],
  ['solo fin (2027-03-31)', null, '2027-03-31'],
  ['inicio y fin del mismo mes (febrero de 2027)', '2027-02-01', '2027-02-28'],
  ['un fin del 29 de febrero de un año bisiesto', null, '2028-02-29'],
  ['de 2026-12 a 2026-12 (cambio de año)', '2026-12-01', '2026-12-31'],
  ['un fin histórico del último día del mes (1900-12-31)', null, '1900-12-31'],
  ['un fin del 31 de diciembre de 1994', null, '1994-12-31'],
  ['un fin del 31 de enero de 1994', null, '1994-01-31'],
  ['un inicio histórico del día 1 (1900-12-01)', '1900-12-01', null],
  ['de 1900-12 a 1900-12', '1900-12-01', '1900-12-31'],
];

describe('criterio 1 (F4): el CHECK clases_vigencia_por_mes da lo mismo con cualquier zona horaria de la sesión', () => {
  let A: AcademiaDePrueba;
  let claseId: string;

  beforeAll(exigirTablasDePlanesYClases);
  beforeEach(async () => {
    await limpiarBase();
    A = await crearAcademiaDePrueba();
    const entrenadorId = (await crearEntrenadorDePrueba(A.id)).id;
    claseId = (await crearClaseDePrueba(A.id, entrenadorId, { dia_semana: 2, hora_inicio: '10:00' })).id;
  });

  /** Edita la vigencia de la clase como dueño con la zona de la sesión dada; propaga el error de PostgreSQL (con su `code`) después de revertir. */
  async function editar(zona: string, inicio: string | null, fin: string | null): Promise<void> {
    await conClienteComo('propietario', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [A.id]);
        await cliente.query("SELECT set_config('TimeZone', $1, true)", [zona]);
        await cliente.query(
          'UPDATE clases SET vigencia_inicio = $3::date, vigencia_fin = $4::date WHERE academia_id = $1::uuid AND id = $2::uuid',
          [A.id, claseId, inicio, fin],
        );
        await cliente.query('COMMIT');
      } catch (error) {
        await cliente.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  describe.each(ZONAS)('con la zona de la sesión en %s', (zona) => {
    it.each(INVALIDAS)('criterio 1: %s falla con 23514 y la clase no cambia', async (_n, inicio, fin) => {
      await expect(editar(zona, inicio, fin)).rejects.toMatchObject({ code: '23514' });

      expect(await leerVigencia(A.id, claseId)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
    });

    it.each(VALIDAS)('criterio 1: %s se acepta', async (_n, inicio, fin) => {
      await editar(zona, inicio, fin);

      expect(await leerVigencia(A.id, claseId)).toEqual({ vigencia_inicio: inicio, vigencia_fin: fin });
    });
  });
});
