// Pruebas de qué filas de multimedia lee `medir-tareas.ts` para crear sus archivos (spec 026, criterio 37 y DT-41, DT-47): las mismas que procesa una vuelta de
// `LimpiezaMultimediaService.limpiar`, que descarta las `SUBIENDO` vencidas y lee las `ELIMINADA`, `RECHAZADA` (041b) y `DESCARTADA` con archivos por borrar. Antes se leían las `SUBIENDO` y
// las `ELIMINADA` y el límite de 200 no cubría lo que la limpieza procesa.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { leerLasFotosQueLaLimpiezaProcesa, LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA } from './medir-tareas';

const SERVICIO = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'modulos', 'multimedia', 'limpieza.service.ts'),
  'utf8',
);
const limites = {
  limiteParaDescartar: new Date('2027-01-01T04:50:00.000Z'),
  limiteParaAnotarElBorrado: new Date('2027-01-01T04:35:00.000Z'),
};
const sinEspacios = (texto: string): string => texto.replace(/\s+/g, ' ').trim();

/** Lo que `$queryRaw` recibiría: el SQL con los valores como `$1`, `$2`… y la lista de valores. */
async function consultaDe(limite?: number): Promise<{ sql: string; valores: unknown[] }> {
  let recibido: { sql: string; valores: unknown[] } | null = null;
  const cliente = {
    $queryRaw: <R>(texto: TemplateStringsArray, ...valores: unknown[]): Promise<R> => {
      recibido = { sql: texto.reduce((sql, parte, i) => `${sql}${i > 0 ? `$${i}` : ''}${parte}`, ''), valores };
      return Promise.resolve([] as R);
    },
  };
  await leerLasFotosQueLaLimpiezaProcesa(cliente, 'academia-1', limites, limite);
  if (recibido === null) throw new Error('no se hizo la consulta');
  return recibido;
}

describe('leerLasFotosQueLaLimpiezaProcesa: lo mismo que procesa una vuelta de la limpieza', () => {
  it('lee ELIMINADA, RECHAZADA y DESCARTADA (pasado el margen), también las SUBIENDO que la vuelta descarta, y no todas las SUBIENDO', async () => {
    const plano = sinEspacios((await consultaDe()).sql);
    expect(plano).toContain("archivos_borrados_en IS NULL AND (estado IN ('ELIMINADA', 'RECHAZADA')");
    expect(plano).toMatch(/OR \(estado = 'DESCARTADA' AND creado_en < \$\d+::timestamptz\)/);
    // Las SUBIENDO solo si la vuelta las descarta (las más antiguas, hasta el límite) y además pasan el margen.
    expect(plano).toMatch(
      /WITH por_descartar AS \( SELECT id FROM multimedia WHERE academia_id = \$\d+::uuid AND estado = 'SUBIENDO' AND creado_en < \$\d+::timestamptz ORDER BY creado_en, id LIMIT \$\d+::int\)/,
    );
    expect(plano).toMatch(
      /OR \(estado = 'SUBIENDO' AND id IN \(SELECT id FROM por_descartar\) AND creado_en < \$\d+::timestamptz\)/,
    );
    expect(plano).toMatch(/ORDER BY id LIMIT \$\d+::int$/);
  });

  it('pasa la academia, los dos instantes de la limpieza y el límite de una vuelta, en su orden', async () => {
    expect((await consultaDe()).valores).toEqual([
      'academia-1',
      limites.limiteParaDescartar,
      LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA,
      'academia-1',
      limites.limiteParaAnotarElBorrado,
      limites.limiteParaAnotarElBorrado,
      LIMITE_DE_LA_VUELTA_DE_LA_LIMPIEZA,
    ]);
    expect((await consultaDe(3)).valores[2]).toBe(3);
  });

  it('ya no lee «SUBIENDO y ELIMINADA» sin más, que no es lo que procesa la limpieza', async () => {
    expect(sinEspacios((await consultaDe()).sql)).not.toContain("estado IN ('SUBIENDO', 'ELIMINADA')");
  });

  it('el servicio de la API sigue haciendo lo mismo (si cambia, esta lectura debe cambiar)', () => {
    const servicio = sinEspacios(SERVICIO);
    // Paso 2: las SUBIENDO vencidas pasan a DESCARTADA, las más antiguas primero y con el límite de la vuelta.
    expect(servicio).toContain(
      "estado = 'SUBIENDO' AND creado_en < ${limite}::timestamptz ORDER BY creado_en, id LIMIT ${LIMITE_DE_LA_VUELTA}::int",
    );
    // Paso 3: las filas con archivos por borrar, con el mismo límite.
    expect(servicio).toContain(
      "AND archivos_borrados_en IS NULL AND (estado IN ('ELIMINADA', 'RECHAZADA') OR (estado = 'DESCARTADA' AND creado_en < ${margen}::timestamptz))",
    );
    expect(servicio).toContain('LIMIT ${LIMITE_DE_LA_VUELTA}::int`;');
    // Los instantes: `limiteParaDescartar` para el paso 2 y `limiteParaAnotarElBorrado` para el 3.
    expect(servicio).toContain('const limite = limiteParaDescartar(ahora);');
    expect(servicio).toContain('const margen = limiteParaAnotarElBorrado(ahora);');
  });
});
