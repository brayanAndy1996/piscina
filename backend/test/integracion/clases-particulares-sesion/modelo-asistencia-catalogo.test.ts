// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterio 1; D-43 punto 15, aprobada por Bryan el 26/12/2026): el único `asistencias_un_dia_key` se reemplaza por `asistencias_una_por_hora_key` sobre `(academia_id, alumno_id, fecha, hora_inicio)`. No se quitó ni se cambió nada más.
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  triggersDe,
  POR_FILA,
} from '../../utilidades/catalogo-evaluaciones';
import { exigirModeloDeAsistenciaParticular } from '../../utilidades/escenario-sesion-particular';

// Criterio 29 (crítico, D-07, RN-16), parte del catálogo: la migración `<marca>_asistencia_particular`: en `asistencias`, `matricula_id` y `clase_id` admiten nulos; suma `clase_particular_id uuid` nulo con la llave compuesta
// `(academia_id, clase_particular_id, alumno_id)` → `clases_particulares (academia_id, id, alumno_id)`; `CHECK asistencias_particular_coherente`; el único parcial `asistencias_una_por_clase_particular_key` (`academia_id, clase_particular_id`)
// y el trigger diferido `clases_particulares_asistencia_coherente`. Los privilegios de la app no cambian (`INSERT` de la tabla). Las llaves, los únicos y los `CHECK` de la 009 siguen como estaban.
// Lecturas estrictas elegidas: (1) la llave no borra en cascada (`RESTRICT` o `NO ACTION`, como la de `pagos`); (2) el trigger diferido existe en las dos tablas (`clases_particulares` y `asistencias`: «una clase REALIZADA tiene su asistencia y una asistencia con
// `clase_particular_id` es de una clase REALIZADA»), es de restricción, por fila, `DEFERRABLE INITIALLY DEFERRED`, y cubre el `INSERT` de `asistencias` y el `INSERT` y el `UPDATE` de `clases_particulares`; su función es `SECURITY INVOKER`, con `search_path` fijo y sin
// `EXECUTE` para `PUBLIC` (como los de la 016a); (3) el comportamiento de cada restricción, como app y como dueño, está en `modelo-asistencia-filas.test.ts`; (4) el único parcial se reconoce por su predicado (`clase_particular_id IS NOT NULL`); el resto de índices y llaves de la 009 no se vuelve a fijar aquí.

async function restriccionesDe(tabla: string): Promise<{ nombre: string; definicion: string }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT c.conname AS nombre, pg_catalog.pg_get_constraintdef(c.oid) AS definicion
       FROM pg_catalog.pg_constraint c WHERE c.conrelid = ('public.' || $1)::regclass AND c.contype = 'c'`,
    [tabla],
  );
  return rows as { nombre: string; definicion: string }[];
}

async function triggersDiferidosDe(
  tabla: string,
): Promise<{ nombre: string; diferible: boolean; diferido: boolean; porFila: boolean; tipo: number }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.tgname AS nombre, t.tgdeferrable AS diferible, t.tginitdeferred AS diferido, (t.tgtype::int & 1) = 1 AS "porFila", t.tgtype::int AS tipo
       FROM pg_catalog.pg_trigger t WHERE t.tgrelid = ('public.' || $1)::regclass AND t.tgconstraint <> 0`,
    [tabla],
  );
  return rows as { nombre: string; diferible: boolean; diferido: boolean; porFila: boolean; tipo: number }[];
}

describe('criterio 29: lo que cambia en asistencias (catálogo)', () => {
  beforeEach(exigirModeloDeAsistenciaParticular);

  it('criterio 29: matricula_id y clase_id admiten nulos y clase_particular_id es un uuid nulo', async () => {
    const columnas = await columnasDe('asistencias');

    expect(columnas.get('matricula_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(columnas.get('clase_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(columnas.get('clase_particular_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
  });

  it('criterio 29: lo demás de asistencias sigue obligatorio: alumno, fecha, llegada, método, estado de llegada, quien registra y la clave', async () => {
    const columnas = await columnasDe('asistencias');

    for (const columna of [
      'academia_id',
      'alumno_id',
      'fecha',
      'llegada_en',
      'registrado_en',
      'metodo',
      'tipo',
      'estado_llegada',
      'registrado_por',
      'registro_posterior',
      'clave_idempotencia',
    ]) {
      expect(columnas.get(columna)?.obligatoria, `${columna} sigue obligatoria`).toBe(true);
    }
  });

  it('criterio 29: la llave (academia_id, clase_particular_id, alumno_id) apunta a clases_particulares (academia_id, id, alumno_id) y no borra en cascada', async () => {
    const llave = (await llavesForaneasDe('asistencias')).find((l) => l.destino === 'clases_particulares');

    expect(llave, 'falta la llave compuesta a clases_particulares').toBeDefined();
    expect(llave?.columnas).toEqual(['academia_id', 'clase_particular_id', 'alumno_id']);
    expect(llave?.destinos).toEqual(['academia_id', 'id', 'alumno_id']);
    expect(['a', 'r'], `ON DELETE ${llave?.al_borrar}`).toContain(llave?.al_borrar);
  });

  it('criterio 29: las otras llaves compuestas de asistencias siguen y la nueva se suma: alumno, matrícula, clase, usuario y clase particular', async () => {
    expect(await llavesCompuestasDe('asistencias')).toEqual(
      [
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,matricula_id,alumno_id->matriculas(academia_id,id,alumno_id)',
        'academia_id,clase_id->clases(academia_id,id)',
        'academia_id,registrado_por->usuarios(academia_id,id)',
        'academia_id,clase_particular_id,alumno_id->clases_particulares(academia_id,id,alumno_id)',
      ].sort(),
    );
  });

  it('criterio 29: asistencias_una_por_clase_particular_key es un único parcial sobre (academia_id, clase_particular_id) de las filas con clase_particular_id', async () => {
    const indice = (await indicesDe('asistencias')).find(
      (i) => i.nombre === 'asistencias_una_por_clase_particular_key',
    );

    expect(indice, 'falta el índice asistencias_una_por_clase_particular_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'clase_particular_id']);
    expect(indice?.parcial).toMatch(/clase_particular_id IS NOT NULL/);
  });

  it('criterio 29: los únicos de la 009 siguen: (academia_id, id), (academia_id, id, alumno_id, fecha), la clave y el de una por hora de la 045a (sin las PARTICULAR)', async () => {
    const indices = await indicesDe('asistencias');
    const unicos = indices.filter((i) => i.unico && i.parcial === null).map((i) => i.columnas.join(','));
    const porHora = indices.find((i) => i.nombre === 'asistencias_una_por_hora_key');

    expect(unicos).toEqual(
      expect.arrayContaining(['academia_id,id', 'academia_id,id,alumno_id,fecha', 'academia_id,clave_idempotencia']),
    );
    expect(porHora?.columnas).toEqual(['academia_id', 'alumno_id', 'fecha', 'hora_inicio']);
    expect(porHora?.parcial).toMatch(/PARTICULAR/);
  });

  it('criterio 29: existe el CHECK asistencias_particular_coherente y los tres de la 009 siguen', async () => {
    const nombres = (await restriccionesDe('asistencias')).map((restriccion) => restriccion.nombre);

    for (const nombre of [
      'asistencias_particular_coherente',
      'asistencias_fecha_de_lima',
      'asistencias_registro_despues',
      'asistencias_posterior_coherente',
    ]) {
      expect(nombres, `falta el CHECK ${nombre}`).toContain(nombre);
    }
  });

  it.each(['clases_particulares', 'asistencias'])(
    'criterio 29: %s tiene el trigger de restricción clases_particulares_asistencia_coherente, por fila y DEFERRABLE INITIALLY DEFERRED',
    async (tabla) => {
      const trigger = (await triggersDiferidosDe(tabla)).find(
        (t) => t.nombre === 'clases_particulares_asistencia_coherente',
      );

      expect(trigger, `falta clases_particulares_asistencia_coherente en ${tabla}`).toBeDefined();
      expect(trigger!.diferible, 'DEFERRABLE').toBe(true);
      expect(trigger!.diferido, 'INITIALLY DEFERRED').toBe(true);
      expect(trigger!.porFila, 'por fila').toBe(true);
      expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
      expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
      if (tabla === 'clases_particulares') expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    },
  );

  it('criterio 29: la función del trigger diferido es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    for (const tabla of ['clases_particulares', 'asistencias']) {
      const trigger = (await triggersDe(tabla)).find((t) => t.nombre === 'clases_particulares_asistencia_coherente');

      expect(trigger, `falta el trigger en ${tabla}`).toBeDefined();
      expect(trigger!.es_restriccion).toBe(true);
      expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
      expect((trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor))).toBe(true);
      expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
      expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    }
  });

  it('criterio 29: los privilegios de aquagestion_app sobre asistencias no cambian: SELECT e INSERT de la tabla, sin UPDATE ni DELETE', async () => {
    expect(await privilegiosDeTabla('asistencias')).toMatchObject({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
    });
    expect([...(await privilegiosDeColumna('asistencias')).actualizables]).toEqual([]);
  });
});
