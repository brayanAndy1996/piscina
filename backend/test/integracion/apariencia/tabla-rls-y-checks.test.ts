// spec: 048-apariencia-academia (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { type Contexto, ejecutarComo } from '../../utilidades/base-datos';
import { leerFila, sembrarColores, SQL_INSERTAR_FILA } from '../../utilidades/escenario-apariencia';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 9 (crítico, D-23, D-29), la base en ejecución. Como el rol de la API (`aquagestion_app`): con el contexto de A no lee, crea ni cambia la fila de B; sin contexto o con el de plataforma no ve ninguna; nunca puede borrar. La base rechaza un color
// que no sea `#` y seis hexadecimales en minúsculas, también al dueño de las tablas.

describe('criterio 9: RLS de apariencias_academia', () => {
  let e: Escenario;
  let C: AcademiaDePrueba;

  beforeEach(async () => {
    e = await crearEscenario();
    C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    await sembrarColores(e.A.id, '#111111', '#222222');
    await sembrarColores(e.B.id, '#333333', '#444444');
  });

  const idsDe = async (contexto: Contexto) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM apariencias_academia ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };
  const insertar = (academiaId: string, contexto: Contexto) =>
    ejecutarComo('app', SQL_INSERTAR_FILA, [academiaId, '#555555', '#666666'], contexto);
  const cambiar = async (academiaId: string, contexto: Contexto) =>
    (
      await ejecutarComo(
        'app',
        "UPDATE apariencias_academia SET color_botones = '#000000' WHERE academia_id = $1::uuid",
        [academiaId],
        contexto,
      )
    ).rowCount;

  it('en el contexto de A se lee solo la fila de A; en el de B, solo la de B', async () => {
    expect(await idsDe({ academiaId: e.A.id })).toEqual([e.A.id]);
    expect(await idsDe({ academiaId: e.B.id })).toEqual([e.B.id]);
  });

  it('en el contexto de plataforma, sin contexto o con la academia vacía no se ve ninguna', async () => {
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);
  });

  it('en el contexto de A, pedir la fila de B por su id no devuelve nada', async () => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id FROM apariencias_academia WHERE academia_id = $1::uuid',
      [e.B.id],
      { academiaId: e.A.id },
    );

    expect(rows).toEqual([]);
  });

  it('en el contexto de A no se crea la fila de otra academia, y en el de plataforma o sin contexto tampoco', async () => {
    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      await expect(insertar(C.id, contexto), JSON.stringify(contexto)).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFila(C.id)).toBeUndefined();
  });

  it('la propia academia sí crea y cambia su fila (control)', async () => {
    await insertar(C.id, { academiaId: C.id });

    expect(await cambiar(C.id, { academiaId: C.id })).toBe(1);
    expect((await leerFila(C.id))?.color_botones).toBe('#000000');
  });

  it('en el contexto de A, de plataforma o sin contexto, cambiar la fila de B afecta 0 filas', async () => {
    const antes = JSON.stringify(await leerFila(e.B.id));

    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      expect(await cambiar(e.B.id, contexto), JSON.stringify(contexto)).toBe(0);
    }
    expect(JSON.stringify(await leerFila(e.B.id))).toBe(antes);
  });

  it('mover la fila de A a otra academia desde el contexto de A falla con 42501', async () => {
    await expect(
      ejecutarComo(
        'app',
        'UPDATE apariencias_academia SET academia_id = $2::uuid WHERE academia_id = $1::uuid',
        [e.A.id, C.id],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('la API nunca puede borrar ni vaciar la tabla', async () => {
    for (const sql of ['DELETE FROM apariencias_academia', 'TRUNCATE apariencias_academia']) {
      await expect(ejecutarComo('app', sql, [], { academiaId: e.A.id }), sql).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFila(e.A.id)).toBeDefined();
    expect(await leerFila(e.B.id)).toBeDefined();
  });
});

describe('criterio 9: la base solo acepta # y seis hexadecimales en minúsculas', () => {
  let e: Escenario;

  beforeEach(async () => {
    e = await crearEscenario();
    await sembrarColores(e.A.id, null, null);
  });

  const escribir = (rol: 'propietario' | 'app', columna: string, valor: string | null) =>
    ejecutarComo(rol, `UPDATE apariencias_academia SET ${columna} = $2 WHERE academia_id = $1::uuid`, [e.A.id, valor], {
      academiaId: e.A.id,
    });

  describe.each(['color_botones', 'color_encabezados'])('%s', (columna) => {
    it.each(['#000000', '#abcdef', '#0b7a7e', null])('acepta %s', async (valor) => {
      await escribir('app', columna, valor);

      const fila = (await leerFila(e.A.id)) as unknown as Record<string, unknown>;
      expect(fila[columna]).toBe(valor);
    });

    it.each([
      '#ABCDEF',
      '#abc',
      '#abcdef12',
      'abcdef',
      'red',
      '#abcdeg',
      ' #abcdef',
      '#abcdef ',
      '#abcdef\n',
      '\n#abcdef',
      '#abcdef;',
      'url(x)',
      '',
    ])('rechaza %j con 23514, también al dueño de las tablas', async (valor) => {
      for (const rol of ['propietario', 'app'] as const) {
        await expect(escribir(rol, columna, valor), rol).rejects.toMatchObject({ code: '23514' });
      }
      const fila = (await leerFila(e.A.id)) as unknown as Record<string, unknown>;
      expect(fila[columna]).toBeNull();
    });
  });
});
