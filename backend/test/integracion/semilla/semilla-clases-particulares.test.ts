import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarClase, leerClases } from '../../utilidades/escenario-clases-particulares';

// Spec 016, criterio 41 (prueba no protegida): la semilla deja en `delfines` una clase particular `AUTORIZADA` (la alumna de ejemplo, el entrenador de ejemplo, 15/01/2027 a las 10:00,
// 60 minutos, S/ 50) y una `CREADA` (un cliente de ejemplo, 16/01/2027 a las 11:00, 45 minutos, S/ 40), sin auditoría; repetirla no las duplica ni pisa lo editado; `tiburones` queda sin
// clases particulares.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function dniDe(academiaId: string, tabla: 'alumnos' | 'usuarios', id: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT dni FROM ${tabla} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  return (rows[0] as { dni: string }).dni;
}

describe('semilla: clases particulares de ejemplo (criterio 41)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con una clase AUTORIZADA y una CREADA con sus valores, creadas por la administradora y sin auditoría; tiburones sin clases particulares',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const clases = await leerClases(delfinesId);
      expect(clases.map((c) => c.estado).sort()).toEqual(['AUTORIZADA', 'CREADA']);
      const autorizada = clases.find((c) => c.estado === 'AUTORIZADA');
      const creada = clases.find((c) => c.estado === 'CREADA');
      expect(autorizada).toMatchObject({
        fecha: '2027-01-15',
        hora_inicio: '10:00',
        duracion_minutos: 60,
        precio: '50.00',
        cancelada_por: null,
      });
      expect(autorizada?.autorizada_por).not.toBeNull();
      expect(creada).toMatchObject({
        fecha: '2027-01-16',
        hora_inicio: '11:00',
        duracion_minutos: 45,
        precio: '40.00',
        autorizada_por: null,
      });
      expect(await dniDe(delfinesId, 'usuarios', autorizada?.creado_por ?? '')).toBe('10000001');
      expect(await dniDe(delfinesId, 'usuarios', autorizada?.entrenador_id ?? '')).toBe('10000003');
      expect(await dniDe(delfinesId, 'alumnos', autorizada?.alumno_id ?? '')).toBe('20000001');
      expect(await dniDe(delfinesId, 'alumnos', creada?.alumno_id ?? '')).toBe('20000002');
      for (const accion of ['CLASE_PARTICULAR_CREADA', 'CLASE_PARTICULAR_AUTORIZADA']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerClases(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no duplica las clases ni pisa una editada',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const creada = (await leerClases(delfinesId)).find((c) => c.estado === 'CREADA');
      await cambiarClase(delfinesId, creada?.id ?? '', { precio: '65', duracion_minutos: 30 });

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      const clases = await leerClases(delfinesId);
      expect(clases).toHaveLength(2);
      expect(clases.find((c) => c.estado === 'CREADA')).toMatchObject({ precio: '65.00', duracion_minutos: 30 });
    },
    TIMEOUT,
  );
});
