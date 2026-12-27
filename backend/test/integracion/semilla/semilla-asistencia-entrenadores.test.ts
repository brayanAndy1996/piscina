import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Spec 035a, criterio 22 e (prueba no protegida): con la semilla, `delfines` tiene su QR de entrenadores y un día con puntual, tarde, falta y reemplazo, cualquier día en que se siembre. El día se lee con el reloj
// fijo en el instante en que se sembró; lo que se comprueba no depende de qué día sea.

const TIMEOUT = 180_000;

describe('semilla: la asistencia de los entrenadores (035a, criterio 22 e)', () => {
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

  const contar = async (): Promise<{ qr: number; asistencias: number; faltas: number }> => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT (SELECT count(*)::int FROM qr_entrenadores WHERE academia_id = $1::uuid) AS qr,
              (SELECT count(*)::int FROM asistencias_entrenador WHERE academia_id = $1::uuid) AS asistencias,
              (SELECT count(*)::int FROM faltas_entrenador WHERE academia_id = $1::uuid) AS faltas`,
      [delfinesId],
      { academiaId: delfinesId },
    );
    return rows[0] as { qr: number; asistencias: number; faltas: number };
  };

  it('cada entrenador tiene su QR y hay un lunes con puntual, tarde, falta y reemplazo', async () => {
    expect(await contar()).toEqual({ qr: 2, asistencias: 3, faltas: 1 });
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT u.id::text AS secretaria, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, (SELECT max(registrado_en) FROM asistencias_entrenador WHERE academia_id = $1::uuid) AS ultima,
              (SELECT creado_en FROM usuarios WHERE academia_id = $1::uuid AND dni = '10000002') AS sembrada_en
         FROM usuarios u, faltas_entrenador f
        WHERE u.academia_id = $1::uuid AND u.dni = '10000002' AND f.academia_id = $1::uuid`,
      [delfinesId],
      { academiaId: delfinesId },
    );
    const fila = rows[0] as { secretaria: string; fecha: string; sembrada_en: Date };
    ctx.reloj.fijar(fila.sembrada_en);
    await ejecutarComo(
      'propietario',
      `UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [delfinesId, fila.secretaria],
      { academiaId: delfinesId },
    );
    const cookie = cookieDeUsuario(
      { id: fila.secretaria, academiaId: delfinesId, rol: 'SECRETARIA' },
      fila.sembrada_en,
    );

    const respuesta = await ctx.http.get(`/api/asistencias-entrenadores?fecha=${fila.fecha}`, { cookie });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const sesiones = respuesta.body?.['sesiones'] as {
      estado: string;
      asistencia: { estadoLlegada: string | null; tipo: string } | null;
    }[];
    expect(
      sesiones.map((s) => `${s.estado} ${s.asistencia?.tipo} ${s.asistencia?.estadoLlegada ?? '-'}`).sort(),
    ).toEqual(['REEMPLAZADA REEMPLAZO -', 'REGISTRADA TITULAR PUNTUAL', 'REGISTRADA TITULAR TARDE']);
  });

  it(
    'repetir la semilla no la duplica',
    async () => {
      const antes = await contar();

      const segunda = ejecutarComando('db:semilla', { ALMACEN_DIRECTORIO: almacen });

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await contar()).toEqual(antes);
    },
    TIMEOUT,
  );
});
