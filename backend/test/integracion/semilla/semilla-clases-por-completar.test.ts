import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { Objeto } from '../../utilidades/inscripciones';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Spec 045b, criterio 34 (prueba no protegida): con la semilla, `delfines` tiene a alguien en cada lista de «Clases por completar», cualquier día del mes en que se siembre. La semilla calcula desde hoy, así que
// la lista se lee con el reloj fijo en el instante en que se sembró; lo que se comprueba no depende de qué día sea.

const TIMEOUT = 180_000;
const DNI = '20000011';

describe('semilla: «Clases por completar» (045b, criterio 34)', () => {
  let ctx: AppCarnet;
  let almacen: string;
  let delfinesId: string;

  beforeAll(async () => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
    await limpiarBase();
    const resultado = ejecutarComando('db:semilla', { ALMACEN_DIRECTORIO: almacen });
    expect(resultado.estado, resultado.salida).toBe(0);
    const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === 'delfines');
    if (!academia) throw new Error('Falta la academia delfines.');
    delfinesId = academia.id;
    ctx = await crearAppCarnet();
  }, TIMEOUT);
  afterAll(async () => {
    await ctx?.cerrarTodo();
    fs.rmSync(almacen, { recursive: true, force: true });
  });

  it('la alumna de ejemplo sale en «Este mes» y en «Del mes pasado» con 3 sin usar', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT u.id::text AS usuario_id, a.id::text AS alumno_id, a.creado_en AS sembrada_en
         FROM usuarios u, alumnos a
        WHERE u.academia_id = $1::uuid AND u.dni = '10000002' AND a.academia_id = $1::uuid AND a.dni = $2`,
      [delfinesId, DNI],
      { academiaId: delfinesId },
    );
    const {
      usuario_id: secretaria,
      alumno_id: alumnoId,
      sembrada_en: ahora,
    } = rows[0] as { usuario_id: string; alumno_id: string; sembrada_en: Date };
    ctx.reloj.fijar(ahora);
    await ejecutarComo(
      'propietario',
      `UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [delfinesId, secretaria],
      { academiaId: delfinesId },
    );
    const cookie = cookieDeUsuario({ id: secretaria, academiaId: delfinesId, rol: 'SECRETARIA' }, ahora);

    const respuesta = await ctx.http.get('/api/clases-por-completar', { cookie });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const cuerpo = respuesta.body as { esteMes: { alumnos: Objeto[] }; mesPasado: { alumnos: Objeto[] } };
    const enEsteMes = cuerpo.esteMes.alumnos.find((fila) => fila['alumnoId'] === alumnoId);
    expect(enEsteMes?.['porAsignar']).toBeGreaterThanOrEqual(2);
    expect(cuerpo.mesPasado.alumnos.find((fila) => fila['alumnoId'] === alumnoId)).toMatchObject({ noUsadas: 3 });
  });

  it(
    'repetir la semilla no la duplica',
    async () => {
      const segunda = ejecutarComando('db:semilla', { ALMACEN_DIRECTORIO: almacen });
      expect(segunda.estado, segunda.salida).toBe(0);

      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT (SELECT count(*)::int FROM alumnos WHERE academia_id = $1::uuid AND dni = $2) AS alumnos,
                (SELECT count(*)::int FROM matriculas m JOIN alumnos a ON a.id = m.alumno_id WHERE a.academia_id = $1::uuid AND a.dni = $2) AS matriculas`,
        [delfinesId, DNI],
        { academiaId: delfinesId },
      );
      expect(rows[0]).toEqual({ alumnos: 1, matriculas: 2 });
    },
    TIMEOUT,
  );
});
