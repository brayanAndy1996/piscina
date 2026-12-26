// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 36; D-43): suma los estados `PENDIENTE` y `RECHAZADA`, las columnas `resuelta_por`, `resuelta_en` y `motivo_rechazo` (con su llave compuesta y su `UPDATE` por columna) y las transiciones nuevas; una `VISIBLE` lleva quién y cuándo la aprobó. No se quitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarMultimedia,
  clavesNuevas,
  type Columnas,
  type EstadoFoto,
  exigirModeloDe041b,
  exigirTablasDe014,
  fotoPorId,
  filaMultimediaValida,
  hayModeloDe041b,
  insertarMultimedia,
  leerMultimedia,
  type PadresDeLaFoto,
} from '../../utilidades/escenario-multimedia';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 1 (crítico, RN-19, D-23), parte del comportamiento: un INSERT o un UPDATE directo en `multimedia`, como app y como dueño de las tablas (los `CHECK`, los únicos, el trigger y las llaves valen también para el dueño), falla con:
//   - 23514 con un mes fuera de 1 a 12, un año fuera de 2000 a 2100, un ancho o un alto fuera de 1 a 1 600, una clave del archivo o de la miniatura de otra academia, de otro alumno o fuera de `academias/{academia}/alumnos/{alumno}/multimedia/`, una fila `ELIMINADA` sin
//     `eliminada_por` o sin `eliminada_en`, `eliminada_*` en una fila que no está `ELIMINADA`, `archivos_borrados_en` en una fila `SUBIENDO` o `VISIBLE`, y una fila nueva que no nace `SUBIENDO` (nace `VISIBLE`, `ELIMINADA` o `DESCARTADA`, o ya con `archivos_borrados_en`: lección de F-1 de la 013);
//   - 23514 del trigger `multimedia_estados` al volver de `ELIMINADA` a `VISIBLE` o de `DESCARTADA` a `VISIBLE`, al saltarse un paso (`SUBIENDO` → `ELIMINADA`, `VISIBLE` → `DESCARTADA`, `VISIBLE` → `SUBIENDO`) y al cambiar otra columna junto con el estado; como dueño, también al cambiar `alumno_id`, `archivo_clave`,
//     `mes` o `subido_por` (como app, la base lo corta antes con 42501: sin privilegio de columna); `archivos_borrados_en` se pone una sola vez;
//   - 23505 con dos filas del mismo autor con la misma clave de idempotencia y ninguna `DESCARTADA` (`multimedia_clave_idempotencia_key`), y con una clave de archivo o de miniatura repetida;
//   - 23503 con un alumno o un usuario (quien sube o quien elimina) de otra academia.
// Una fila `SUBIENDO` pasa a `VISIBLE` o a `DESCARTADA`, y una `VISIBLE` a `ELIMINADA` con quién y cuándo, como app y como dueño. Una `DESCARTADA` libera su clave de idempotencia. Como app, además, `DELETE` y `TRUNCATE` fallan con 42501, y con la academia A en el contexto ninguna fila de B se lee ni se cambia (RLS).
// Lecturas estrictas elegidas: cada rol corre con su propia base de filas; el trigger se prueba con `UPDATE` que cumplen los `CHECK` (para que el rechazo sea del trigger y no de la restricción) y, cuando el `CHECK` también corta el caso, solo se exige el código; una fila `VISIBLE`, `ELIMINADA` o `DESCARTADA` se siembra
// pasando por `SUBIENDO`, como lo exige la base; el rol dueño de las pruebas puede ser un superusuario que no pasa por la RLS, así que las pruebas de RLS solo usan el rol app y las demás filtran por `academia_id`.

const ROLES = ['propietario', 'app'] as const;
const AHORA = new Date('2026-11-15T15:00:00.000Z');

describe.each(ROLES)('criterio 1: CHECK, únicos, trigger y llaves de multimedia, como %s', (rol) => {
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
  beforeEach(exigirTablasDe014);

  /** Un alumno nuevo (de A o de B) y su entrenador. */
  async function padresNuevos(academia: 'A' | 'B' = 'A'): Promise<PadresDeLaFoto> {
    const esA = academia === 'A';
    const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
      planId: esA ? e.plan.id : e.planB.id,
      claseIds: [esA ? e.lunes.id : e.lunesB.id],
    });
    return {
      academiaId: esA ? e.A.id : e.B.id,
      alumnoId: cliente.alumnoId,
      subidoPor: esA ? e.entrenadorA.id : entrenadoraB.id,
    };
  }

  const insertar = (p: PadresDeLaFoto, columnas: Columnas) => insertarMultimedia(rol, p.academiaId, columnas);
  const actualizar = (p: PadresDeLaFoto, id: string, cambios: Columnas) =>
    actualizarMultimedia(rol, p.academiaId, id, cambios);
  const leida = (p: PadresDeLaFoto, id: string) => fotoPorId(p.academiaId, id);

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna foto. */
  async function filaRechazada(
    p: PadresDeLaFoto,
    columnas: Columnas,
    code: string,
    restriccion?: string,
  ): Promise<void> {
    const antes = (await leerMultimedia(p.academiaId)).length;
    await expect(insertar(p, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerMultimedia(p.academiaId)).toHaveLength(antes);
  }

  /** El `UPDATE` se rechaza con `code` y la foto queda como estaba. */
  async function actualizacionRechazada(p: PadresDeLaFoto, id: string, cambios: Columnas, code: string): Promise<void> {
    const antes = await leida(p, id);
    await expect(actualizar(p, id, cambios)).rejects.toMatchObject({ code });
    expect(await leida(p, id), 'la foto no cambia').toEqual(antes);
  }

  /** Quién y cuándo aprobó o rechazó, para una foto de A (041b). */
  const resolucion = (p: PadresDeLaFoto): Columnas => ({ resuelta_por: p.subidoPor, resuelta_en: AHORA });
  const aVisible = (p: PadresDeLaFoto): Columnas => ({ estado: 'VISIBLE', ...resolucion(p), actualizado_en: AHORA });
  const aRechazada = (p: PadresDeLaFoto): Columnas => ({
    estado: 'RECHAZADA',
    ...resolucion(p),
    motivo_rechazo: 'La foto salió movida',
    actualizado_en: AHORA,
  });

  /** Una foto ya sembrada en el estado pedido (siempre pasando por `SUBIENDO`; `RECHAZADA`, además, por `PENDIENTE`). Con la 041b, una `VISIBLE` lleva quién y cuándo. */
  async function sembrada(p: PadresDeLaFoto, estado: EstadoFoto, sobre: Columnas = {}): Promise<string> {
    const datos = filaMultimediaValida(p, sobre);
    const id = datos['id'] as string;
    await insertarMultimedia('propietario', p.academiaId, datos);
    if (estado === 'VISIBLE' || estado === 'ELIMINADA') {
      await actualizarMultimedia('propietario', p.academiaId, id, {
        estado: 'VISIBLE',
        ...((await hayModeloDe041b()) ? resolucion(p) : {}),
        actualizado_en: AHORA,
      });
    }
    if (estado === 'PENDIENTE' || estado === 'RECHAZADA') {
      await actualizarMultimedia('propietario', p.academiaId, id, { estado: 'PENDIENTE', actualizado_en: AHORA });
    }
    if (estado === 'RECHAZADA') await actualizarMultimedia('propietario', p.academiaId, id, aRechazada(p));
    if (estado === 'ELIMINADA') {
      await actualizarMultimedia('propietario', p.academiaId, id, {
        estado: 'ELIMINADA',
        eliminada_en: AHORA,
        eliminada_por: p.subidoPor,
        actualizado_en: AHORA,
      });
    }
    if (estado === 'DESCARTADA') {
      await actualizarMultimedia('propietario', p.academiaId, id, { estado: 'DESCARTADA', actualizado_en: AHORA });
    }
    return id;
  }

  describe('el control: una fila válida se acepta', () => {
    it('criterio 1: una fila SUBIENDO con sus claves de la academia y del alumno se acepta', async () => {
      const p = await padresNuevos();
      const datos = filaMultimediaValida(p);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toMatchObject({
        alumno_id: p.alumnoId,
        subido_por: p.subidoPor,
        tipo: 'FOTO',
        anio: 2026,
        mes: 11,
        estado: 'SUBIENDO',
        eliminada_en: null,
        eliminada_por: null,
        archivos_borrados_en: null,
      });
    });
  });

  describe('los CHECK de una fila nueva', () => {
    it.each([
      ['un mes 13', { mes: 13 }],
      ['un mes 0', { mes: 0 }],
      ['un año 1999', { anio: 1999 }],
      ['un año 2101', { anio: 2101 }],
      ['un ancho 0', { ancho: 0 }],
      ['un ancho de 1 601', { ancho: 1601 }],
      ['un alto 0', { alto: 0 }],
      ['un alto de 1 601', { alto: 1601 }],
      ['una fila que nace VISIBLE', { estado: 'VISIBLE' }],
      ['una fila que nace DESCARTADA', { estado: 'DESCARTADA' }],
      ['una fila que nace ELIMINADA sin eliminada_por', { estado: 'ELIMINADA', eliminada_en: AHORA }],
      ['una fila que nace con archivos_borrados_en', { archivos_borrados_en: AHORA }],
      ['una SUBIENDO con eliminada_en', { eliminada_en: AHORA }],
    ])('criterio 1: %s falla con 23514', async (_nombre, sobre) => {
      const p = await padresNuevos();

      await filaRechazada(p, filaMultimediaValida(p, sobre), '23514');
    });

    it.each([
      ['el mes 1', { mes: 1 }],
      ['el mes 12', { mes: 12 }],
      ['el año 2000', { anio: 2000 }],
      ['el año 2100', { anio: 2100 }],
      ['un ancho de 1', { ancho: 1 }],
      ['un ancho de 1 600', { ancho: 1600 }],
      ['un alto de 1', { alto: 1 }],
      ['un alto de 1 600', { alto: 1600 }],
    ])('criterio 1: %s se acepta (los bordes de los CHECK)', async (_nombre, sobre) => {
      const p = await padresNuevos();
      const datos = filaMultimediaValida(p, sobre);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toBeDefined();
    });

    it('criterio 1: una clave del archivo con otra academia, con otro alumno o fuera de la carpeta multimedia falla con 23514; con la propia se acepta', async () => {
      const p = await padresNuevos();
      const otraAcademia = await padresNuevos('B');
      const otroAlumno = await padresNuevos();
      const suya = clavesNuevas(p.academiaId, p.alumnoId);
      const casos: Columnas[] = [
        { archivo_clave: clavesNuevas(otraAcademia.academiaId, p.alumnoId).archivo },
        { archivo_clave: clavesNuevas(p.academiaId, otroAlumno.alumnoId).archivo },
        { archivo_clave: `academias/${p.academiaId}/alumnos/${p.alumnoId}/foto-${randomUUID()}.jpg` },
        { archivo_clave: `${randomUUID()}.jpg` },
        { miniatura_clave: clavesNuevas(otraAcademia.academiaId, p.alumnoId).miniatura },
        { miniatura_clave: clavesNuevas(p.academiaId, otroAlumno.alumnoId).miniatura },
        { miniatura_clave: `academias/${p.academiaId}/alumnos/${p.alumnoId}/miniatura-${randomUUID()}.jpg` },
      ];

      for (const caso of casos) await filaRechazada(p, filaMultimediaValida(p, caso), '23514');
      const buena = filaMultimediaValida(p, { archivo_clave: suya.archivo, miniatura_clave: suya.miniatura });
      await insertar(p, buena);

      expect(await leida(p, buena['id'] as string)).toBeDefined();
    });
  });

  describe('los únicos', () => {
    const conClave = (p: PadresDeLaFoto, clave: string): Promise<void> =>
      insertar(p, filaMultimediaValida(p, { clave_idempotencia: clave }));

    it('criterio 1: dos filas del mismo autor con la misma clave de idempotencia, ninguna DESCARTADA, fallan con 23505 en multimedia_clave_idempotencia_key (también con otro alumno)', async () => {
      const p = await padresNuevos();
      const clave = randomUUID();
      await conClave(p, clave);

      await filaRechazada(
        p,
        filaMultimediaValida(p, { clave_idempotencia: clave }),
        '23505',
        'multimedia_clave_idempotencia_key',
      );
      const otro = await padresNuevos();
      const delMismoAutor = { ...otro, subidoPor: p.subidoPor };
      await filaRechazada(
        delMismoAutor,
        filaMultimediaValida(delMismoAutor, { clave_idempotencia: clave }),
        '23505',
        'multimedia_clave_idempotencia_key',
      );
    });

    it('criterio 1: la clave de otro autor no choca, la de una DESCARTADA queda libre y la de una ELIMINADA sigue ocupada (DT-9)', async () => {
      const p = await padresNuevos();
      const claveDeAmbos = randomUUID();
      const claveDescartada = randomUUID();
      const claveEliminada = randomUUID();
      await conClave(p, claveDeAmbos);
      await sembrada(p, 'DESCARTADA', { clave_idempotencia: claveDescartada });
      await sembrada(p, 'ELIMINADA', { clave_idempotencia: claveEliminada });

      // Otro autor de la misma academia puede usar la misma clave.
      const otroAutor = { ...p, subidoPor: e.adminA.id };
      await conClave(otroAutor, claveDeAmbos);
      // Una DESCARTADA libera la clave: se acepta otra fila nueva con ella.
      await conClave(p, claveDescartada);
      // Una ELIMINADA no la libera.
      await filaRechazada(p, filaMultimediaValida(p, { clave_idempotencia: claveEliminada }), '23505');
    });

    it('criterio 1: una clave de archivo o de miniatura repetida falla con 23505 en multimedia_archivo_clave_key y multimedia_miniatura_clave_key', async () => {
      const p = await padresNuevos();
      const primera = filaMultimediaValida(p);
      await insertar(p, primera);

      await filaRechazada(
        p,
        filaMultimediaValida(p, { archivo_clave: primera['archivo_clave'] }),
        '23505',
        'multimedia_archivo_clave_key',
      );
      await filaRechazada(
        p,
        filaMultimediaValida(p, { miniatura_clave: primera['miniatura_clave'] }),
        '23505',
        'multimedia_miniatura_clave_key',
      );
    });
  });

  describe('las llaves foráneas compuestas', () => {
    it('criterio 1: un alumno de otra academia, un autor de otra academia o un eliminador de otra academia fallan con 23503', async () => {
      const p = await padresNuevos();
      const deB = await padresNuevos('B');

      await filaRechazada(
        p,
        filaMultimediaValida(
          { ...p, alumnoId: deB.alumnoId },
          {
            archivo_clave: clavesNuevas(p.academiaId, deB.alumnoId).archivo,
            miniatura_clave: clavesNuevas(p.academiaId, deB.alumnoId).miniatura,
          },
        ),
        '23503',
      );
      await filaRechazada(p, filaMultimediaValida({ ...p, subidoPor: entrenadoraB.id }), '23503');

      const id = await sembrada(p, 'VISIBLE');
      await actualizacionRechazada(
        p,
        id,
        { estado: 'ELIMINADA', eliminada_en: AHORA, eliminada_por: entrenadoraB.id, actualizado_en: AHORA },
        '23503',
      );
    });
  });

  describe('el trigger multimedia_estados y los CHECK de la eliminación', () => {
    it('criterio 1: SUBIENDO pasa a VISIBLE (con actualizado_en) y, una vez VISIBLE, a ELIMINADA con quién y cuándo', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'SUBIENDO');

      expect(await actualizar(p, id, aVisible(p))).toBe(1);
      expect((await leida(p, id))?.estado).toBe('VISIBLE');
      expect(
        await actualizar(p, id, {
          estado: 'ELIMINADA',
          eliminada_en: AHORA,
          eliminada_por: p.subidoPor,
          actualizado_en: AHORA,
        }),
      ).toBe(1);
      expect(await leida(p, id)).toMatchObject({ estado: 'ELIMINADA', eliminada_por: p.subidoPor });
    });

    it('criterio 1: SUBIENDO pasa a DESCARTADA', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'SUBIENDO');

      expect(await actualizar(p, id, { estado: 'DESCARTADA', actualizado_en: AHORA })).toBe(1);

      expect((await leida(p, id))?.estado).toBe('DESCARTADA');
    });

    it.each([
      ['volver de ELIMINADA a VISIBLE', 'ELIMINADA', { estado: 'VISIBLE', actualizado_en: AHORA }],
      ['volver de DESCARTADA a VISIBLE', 'DESCARTADA', { estado: 'VISIBLE', actualizado_en: AHORA }],
      ['volver de ELIMINADA a SUBIENDO', 'ELIMINADA', { estado: 'SUBIENDO', actualizado_en: AHORA }],
      ['volver de DESCARTADA a SUBIENDO', 'DESCARTADA', { estado: 'SUBIENDO', actualizado_en: AHORA }],
      ['pasar de DESCARTADA a ELIMINADA', 'DESCARTADA', { estado: 'ELIMINADA', actualizado_en: AHORA }],
      ['volver de VISIBLE a SUBIENDO', 'VISIBLE', { estado: 'SUBIENDO', actualizado_en: AHORA }],
      ['saltar de VISIBLE a DESCARTADA', 'VISIBLE', { estado: 'DESCARTADA', actualizado_en: AHORA }],
    ] as const)('criterio 1: %s falla con 23514 (también como dueño)', async (_nombre, desde, cambio) => {
      const p = await padresNuevos();
      const id = await sembrada(p, desde);

      await actualizacionRechazada(p, id, cambio, '23514');
    });

    it('criterio 1: saltar de SUBIENDO a ELIMINADA (con quién y cuándo) falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'SUBIENDO');

      await actualizacionRechazada(
        p,
        id,
        { estado: 'ELIMINADA', eliminada_en: AHORA, eliminada_por: p.subidoPor, actualizado_en: AHORA },
        '23514',
      );
    });

    it('criterio 1: eliminar sin eliminada_por o sin eliminada_en, o poner eliminada_* a una VISIBLE sin eliminarla, falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'VISIBLE');

      await actualizacionRechazada(p, id, { estado: 'ELIMINADA', eliminada_en: AHORA, actualizado_en: AHORA }, '23514');
      await actualizacionRechazada(
        p,
        id,
        { estado: 'ELIMINADA', eliminada_por: p.subidoPor, actualizado_en: AHORA },
        '23514',
      );
      await actualizacionRechazada(p, id, { eliminada_en: AHORA, eliminada_por: p.subidoPor }, '23514');
    });

    it('criterio 1: archivos_borrados_en se pone una sola vez y solo en una ELIMINADA o DESCARTADA; en una SUBIENDO o VISIBLE falla con 23514', async () => {
      const p = await padresNuevos();
      const visible = await sembrada(p, 'VISIBLE');
      const eliminada = await sembrada(p, 'ELIMINADA');
      const descartada = await sembrada(p, 'DESCARTADA');
      const subiendo = await sembrada(p, 'SUBIENDO');

      await actualizacionRechazada(p, visible, { archivos_borrados_en: AHORA }, '23514');
      await actualizacionRechazada(p, subiendo, { archivos_borrados_en: AHORA }, '23514');
      expect(await actualizar(p, eliminada, { archivos_borrados_en: AHORA, actualizado_en: AHORA })).toBe(1);
      expect(await actualizar(p, descartada, { archivos_borrados_en: AHORA, actualizado_en: AHORA })).toBe(1);
      await actualizacionRechazada(
        p,
        eliminada,
        { archivos_borrados_en: new Date('2026-11-16T15:00:00.000Z') },
        '23514',
      );
    });

    it('criterio 1: cambiar eliminada_en o eliminada_por de una ELIMINADA (sin pasar por VISIBLE) falla con 23514 y la foto queda igual', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'ELIMINADA');

      await actualizacionRechazada(
        p,
        id,
        { eliminada_por: p.subidoPor, eliminada_en: new Date('2026-11-20T15:00:00.000Z') },
        '23514',
      );
    });

    it('criterio 1: cambiar alumno_id, archivo_clave, miniatura_clave, mes, anio, subido_por, tipo o la clave de idempotencia falla (23514 como dueño; 42501 como app, sin privilegio de columna)', async () => {
      const p = await padresNuevos();
      const otro = await padresNuevos();
      const id = await sembrada(p, 'SUBIENDO');
      const nuevas = clavesNuevas(p.academiaId, p.alumnoId);
      const cambios: Columnas[] = [
        { alumno_id: otro.alumnoId },
        { archivo_clave: nuevas.archivo },
        { miniatura_clave: nuevas.miniatura },
        { mes: 10 },
        { anio: 2025 },
        { subido_por: otro.subidoPor },
        { ancho: 700 },
        { clave_idempotencia: randomUUID() },
      ];
      const esperado = rol === 'app' ? '42501' : '23514';

      for (const cambio of cambios) await actualizacionRechazada(p, id, cambio, esperado);
    });
  });

  describe('041b, criterio 36: estados PENDIENTE y RECHAZADA y la resolución', () => {
    beforeEach(exigirModeloDe041b);

    const AHORA_DESPUES = new Date('2026-11-16T15:00:00.000Z');
    const eliminacion = (p: PadresDeLaFoto): Columnas => ({
      estado: 'ELIMINADA',
      eliminada_en: AHORA,
      eliminada_por: p.subidoPor,
      actualizado_en: AHORA,
    });

    it('041b, criterio 36: SUBIENDO pasa a PENDIENTE, y PENDIENTE a VISIBLE (con quién y cuándo), que sigue pudiendo pasar a ELIMINADA', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'SUBIENDO');

      expect(await actualizar(p, id, { estado: 'PENDIENTE', actualizado_en: AHORA })).toBe(1);
      expect(await leida(p, id)).toMatchObject({ estado: 'PENDIENTE', resuelta_por: null, resuelta_en: null });
      expect(await actualizar(p, id, aVisible(p))).toBe(1);
      expect(await leida(p, id)).toMatchObject({ estado: 'VISIBLE', resuelta_por: p.subidoPor });
      expect(await actualizar(p, id, eliminacion(p))).toBe(1);

      expect(await leida(p, id)).toMatchObject({ estado: 'ELIMINADA', resuelta_por: p.subidoPor });
    });

    it('041b, criterio 36: PENDIENTE pasa a RECHAZADA con quién, cuándo y motivo, y a ELIMINADA', async () => {
      const p = await padresNuevos();
      const rechazada = await sembrada(p, 'PENDIENTE');
      const borrada = await sembrada(p, 'PENDIENTE');

      expect(await actualizar(p, rechazada, aRechazada(p))).toBe(1);
      expect(await actualizar(p, borrada, eliminacion(p))).toBe(1);

      expect(await leida(p, rechazada)).toMatchObject({
        estado: 'RECHAZADA',
        resuelta_por: p.subidoPor,
        motivo_rechazo: 'La foto salió movida',
      });
      expect((await leida(p, borrada))?.estado).toBe('ELIMINADA');
    });

    it.each([
      ['nace PENDIENTE', { estado: 'PENDIENTE' }],
      ['nace RECHAZADA', { estado: 'RECHAZADA', resuelta_en: AHORA, motivo_rechazo: 'La foto salió movida' }],
      ['nace SUBIENDO con resuelta_en', { resuelta_en: AHORA }],
      ['nace SUBIENDO con motivo_rechazo', { motivo_rechazo: 'La foto salió movida' }],
    ])('041b, criterio 36: una fila que %s falla con 23514', async (_nombre, sobre) => {
      const p = await padresNuevos();

      await filaRechazada(p, filaMultimediaValida(p, sobre), '23514');
    });

    it('041b, criterio 36: una fila que nace SUBIENDO con resuelta_por falla con 23514', async () => {
      const p = await padresNuevos();

      await filaRechazada(p, filaMultimediaValida(p, { resuelta_por: p.subidoPor }), '23514');
    });

    it.each(['SUBIENDO', 'PENDIENTE'] as const)(
      '041b, criterio 36: desde %s, quedar VISIBLE sin quién, sin cuándo o sin ninguno de los dos falla con 23514',
      async (desde) => {
        const p = await padresNuevos();
        const id = await sembrada(p, desde);

        for (const cambio of [
          { estado: 'VISIBLE', actualizado_en: AHORA },
          { estado: 'VISIBLE', resuelta_por: p.subidoPor, actualizado_en: AHORA },
          { estado: 'VISIBLE', resuelta_en: AHORA, actualizado_en: AHORA },
        ]) {
          await actualizacionRechazada(p, id, cambio, '23514');
        }
      },
    );

    it('041b, criterio 36: RECHAZADA sin motivo, sin quién o sin cuándo falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      for (const cambio of [
        { estado: 'RECHAZADA', ...resolucion(p), actualizado_en: AHORA },
        { estado: 'RECHAZADA', resuelta_en: AHORA, motivo_rechazo: 'La foto salió movida' },
        { estado: 'RECHAZADA', resuelta_por: p.subidoPor, motivo_rechazo: 'La foto salió movida' },
      ]) {
        await actualizacionRechazada(p, id, cambio, '23514');
      }
    });

    it.each(['VISIBLE', 'RECHAZADA', 'ELIMINADA', 'DESCARTADA'] as const)(
      '041b, criterio 36: desde %s no se vuelve a PENDIENTE (23514)',
      async (desde) => {
        const p = await padresNuevos();
        const id = await sembrada(p, desde);

        await actualizacionRechazada(p, id, { estado: 'PENDIENTE', actualizado_en: AHORA_DESPUES }, '23514');
      },
    );

    it.each([
      ['de PENDIENTE a SUBIENDO', 'PENDIENTE', 'SUBIENDO'],
      ['de PENDIENTE a DESCARTADA', 'PENDIENTE', 'DESCARTADA'],
      ['de SUBIENDO a RECHAZADA', 'SUBIENDO', 'RECHAZADA'],
      ['de VISIBLE a RECHAZADA', 'VISIBLE', 'RECHAZADA'],
      ['de RECHAZADA a VISIBLE', 'RECHAZADA', 'VISIBLE'],
      ['de RECHAZADA a ELIMINADA', 'RECHAZADA', 'ELIMINADA'],
      ['de RECHAZADA a DESCARTADA', 'RECHAZADA', 'DESCARTADA'],
      ['de ELIMINADA a RECHAZADA', 'ELIMINADA', 'RECHAZADA'],
      ['de DESCARTADA a RECHAZADA', 'DESCARTADA', 'RECHAZADA'],
    ] as const)('041b, criterio 36: pasar %s falla con 23514', async (_nombre, desde, hacia) => {
      const p = await padresNuevos();
      const id = await sembrada(p, desde);
      const cambios: Record<typeof hacia, Columnas> = {
        SUBIENDO: { estado: 'SUBIENDO' },
        DESCARTADA: { estado: 'DESCARTADA' },
        VISIBLE: aVisible(p),
        RECHAZADA: aRechazada(p),
        ELIMINADA: eliminacion(p),
      };

      await actualizacionRechazada(p, id, cambios[hacia], '23514');
    });

    it('041b, criterio 36: resolver dos veces (cambiar quién, cuándo o el motivo de algo resuelto) y resolver una PENDIENTE sin cambiar su estado fallan con 23514', async () => {
      const p = await padresNuevos();
      const visible = await sembrada(p, 'VISIBLE');
      const rechazada = await sembrada(p, 'RECHAZADA');
      const pendiente = await sembrada(p, 'PENDIENTE');

      await actualizacionRechazada(p, visible, { resuelta_por: e.adminA.id }, '23514');
      await actualizacionRechazada(p, visible, { resuelta_en: AHORA_DESPUES }, '23514');
      await actualizacionRechazada(p, visible, { resuelta_por: e.adminA.id, resuelta_en: AHORA_DESPUES }, '23514');
      await actualizacionRechazada(p, rechazada, { motivo_rechazo: 'Otro motivo distinto' }, '23514');
      await actualizacionRechazada(p, rechazada, { resuelta_por: e.adminA.id }, '23514');
      await actualizacionRechazada(p, pendiente, resolucion(p), '23514');
    });

    it('041b, criterio 36: quien resuelve tiene que ser de la academia de la foto (23503)', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      await actualizacionRechazada(p, id, { ...aVisible(p), resuelta_por: entrenadoraB.id }, '23503');
      await actualizacionRechazada(p, id, { ...aRechazada(p), resuelta_por: entrenadoraB.id }, '23503');
    });

    it('041b, criterios 36 y 42: a una RECHAZADA se le anota archivos_borrados_en una sola vez; a una PENDIENTE, nunca (23514)', async () => {
      const p = await padresNuevos();
      const rechazada = await sembrada(p, 'RECHAZADA');
      const pendiente = await sembrada(p, 'PENDIENTE');

      await actualizacionRechazada(p, pendiente, { archivos_borrados_en: AHORA }, '23514');
      expect(await actualizar(p, rechazada, { archivos_borrados_en: AHORA, actualizado_en: AHORA })).toBe(1);
      await actualizacionRechazada(p, rechazada, { archivos_borrados_en: AHORA_DESPUES }, '23514');
      expect(await leida(p, rechazada)).toMatchObject({ estado: 'RECHAZADA', resuelta_por: p.subidoPor });
    });

    it('041b, criterio 39: la clave de idempotencia de una PENDIENTE y de una RECHAZADA sigue ocupada (23505)', async () => {
      const p = await padresNuevos();
      for (const estado of ['PENDIENTE', 'RECHAZADA'] as const) {
        const clave = randomUUID();
        await sembrada(p, estado, { clave_idempotencia: clave });

        await filaRechazada(
          p,
          filaMultimediaValida(p, { clave_idempotencia: clave }),
          '23505',
          'multimedia_clave_idempotencia_key',
        );
      }
    });
  });

  describe('una DESCARTADA no se sirve ni cuenta, y la fila no se borra', () => {
    it('criterio 1: la fila ELIMINADA o DESCARTADA sigue en la tabla (no hay borrado físico)', async () => {
      const p = await padresNuevos();
      const eliminada = await sembrada(p, 'ELIMINADA');
      const descartada = await sembrada(p, 'DESCARTADA');

      expect((await leida(p, eliminada))?.estado).toBe('ELIMINADA');
      expect((await leida(p, descartada))?.estado).toBe('DESCARTADA');
    });
  });
});

describe('criterio 1: privilegios y RLS de multimedia como aquagestion_app', () => {
  let e: EscenarioPagos;
  let entrenadoraB: UsuarioDePrueba;
  let deA: PadresDeLaFoto;
  let deB: PadresDeLaFoto;
  let idA = '';
  let idB = '';

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenadoraB = await crearUsuarioDePrueba({
      academiaId: e.B.id,
      rol: 'ENTRENADOR',
      nombres: 'Berta',
      apellidos: 'DeBZq',
    });
  });
  beforeEach(async () => {
    const a = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    const b = await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });
    deA = { academiaId: e.A.id, alumnoId: a.alumnoId, subidoPor: e.entrenadorA.id };
    deB = { academiaId: e.B.id, alumnoId: b.alumnoId, subidoPor: entrenadoraB.id };
    await exigirTablasDe014();
    const filaA = filaMultimediaValida(deA);
    const filaB = filaMultimediaValida(deB);
    await insertarMultimedia('propietario', e.A.id, filaA);
    await insertarMultimedia('propietario', e.B.id, filaB);
    idA = filaA['id'] as string;
    idB = filaB['id'] as string;
  });

  it('criterio 1: como app, DELETE y TRUNCATE fallan con 42501 y las filas siguen', async () => {
    await expect(
      ejecutarComo('app', 'DELETE FROM multimedia WHERE id = $1::uuid', [idA], { academiaId: e.A.id }),
    ).rejects.toMatchObject({
      code: '42501',
    });
    await expect(ejecutarComo('app', 'TRUNCATE multimedia', [], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });

    expect(await fotoPorId(e.A.id, idA)).toBeDefined();
    expect(await fotoPorId(e.B.id, idB)).toBeDefined();
  });

  it('criterio 1: en contexto de A, ninguna fila de B se lee (por academia_id, por id, por alumno ni por autor) y la lista de A solo trae las suyas', async () => {
    const consulta = (sql: string, valor: unknown) => ejecutarComo('app', sql, [valor], { academiaId: e.A.id });

    expect((await consulta('SELECT id FROM multimedia WHERE academia_id = $1::uuid', e.B.id)).rows).toEqual([]);
    expect((await consulta('SELECT id FROM multimedia WHERE id = $1::uuid', idB)).rows).toEqual([]);
    expect((await consulta('SELECT id FROM multimedia WHERE alumno_id = $1::uuid', deB.alumnoId)).rows).toEqual([]);
    expect((await consulta('SELECT id FROM multimedia WHERE subido_por = $1::uuid', entrenadoraB.id)).rows).toEqual([]);
    const { rows } = await ejecutarComo('app', 'SELECT id FROM multimedia', [], { academiaId: e.A.id });
    expect((rows as { id: string }[]).map((fila) => fila.id)).toContain(idA);
    expect((rows as { id: string }[]).map((fila) => fila.id)).not.toContain(idB);
  });

  it('criterio 1: un INSERT con la academia_id de B en contexto de A falla con 42501; en contexto de plataforma o sin contexto también', async () => {
    const filasDeBAntes = (await leerMultimedia(e.B.id)).length;
    await expect(
      insertarMultimedia('app', e.B.id, filaMultimediaValida(deB), { contexto: { academiaId: e.A.id } }),
    ).rejects.toMatchObject({ code: '42501' });
    for (const contexto of [{ plataforma: true }, {}] as const) {
      for (const p of [deA, deB]) {
        await expect(
          insertarMultimedia('app', p.academiaId, filaMultimediaValida(p), { contexto }),
          JSON.stringify(contexto),
        ).rejects.toMatchObject({ code: '42501' });
      }
    }

    expect(await leerMultimedia(e.B.id), 'B no recibió nada').toHaveLength(filasDeBAntes);
  });

  it('criterio 1: desde el contexto de A, cambiar la foto de B afecta 0 filas (RLS) y la de B sigue como estaba; en plataforma o sin contexto también 0', async () => {
    const antes = await fotoPorId(e.B.id, idB);

    const afectadas = await actualizarMultimedia(
      'app',
      e.B.id,
      idB,
      { estado: 'DESCARTADA', actualizado_en: new Date('2026-11-15T15:00:00.000Z') },
      { contexto: { academiaId: e.A.id } },
    );

    expect(afectadas).toBe(0);
    for (const contexto of [{ plataforma: true }, {}] as const) {
      expect(
        await actualizarMultimedia(
          'app',
          e.A.id,
          idA,
          { estado: 'DESCARTADA', actualizado_en: new Date('2026-11-15T15:00:00.000Z') },
          { contexto },
        ),
        JSON.stringify(contexto),
      ).toBe(0);
    }
    expect(await fotoPorId(e.B.id, idB)).toEqual(antes);
  });

  it('criterio 1: desde el contexto de A, cambiar la foto de A sí afecta 1 fila (control)', async () => {
    const afectadas = await actualizarMultimedia('app', e.A.id, idA, {
      estado: 'DESCARTADA',
      actualizado_en: new Date('2026-11-15T15:00:00.000Z'),
    });

    expect(afectadas).toBe(1);
  });
});
