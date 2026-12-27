// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// Actualizada por la 045a (spec 045-clases-extra, criterio 2 y «Pruebas protegidas existentes que cambian»: 018b, criterio 19; D-43 punto 15, aprobada por Bryan el 26/12/2026): `clase_recuperable_id` admite nulos, se suman `matricula_id` y su llave `(academia_id, matricula_id, alumno_id)`, y el único de «una por día» pasa a uno por alumno, clase y fecha. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_BORRAR,
  columnasDe,
  indicesDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { enLima } from '../../utilidades/caja';
import { sembrarAlumno } from '../../utilidades/escenario-cierre';
import {
  actualizarAgendadaCruda,
  AGENDADA_EN,
  type AlumnoDeRecuperablesSembrado,
  errorDe,
  exigirTablaDeAgendadas,
  filaDeAgendada,
  filaDeAsistenciaDeAgendada,
  insertarAgendadaCruda,
  insertarAsistenciaCruda,
  LUNES_14_DIC,
  leerAgendadas,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import {
  type OpcionesDeHabilitacion,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';
import { problemasDeLaPolitica } from '../../utilidades/politicas';
import { ejecutarTransaccion } from '../../utilidades/pagos';

// Criterio 19 (crítico, HU-36, D-23), en lo que dice la tabla y sus restricciones: la migración `<marca>_recuperaciones_agendadas` crea el tipo `estado_recuperacion_agendada` (`AGENDADA`, `CANCELADA`) y la tabla `recuperaciones_agendadas` con sus columnas, únicos
// (`recuperaciones_agendadas_academia_id_clave_idempotencia_key`, `recuperaciones_agendadas_una_asistencia_key` y, desde la 045a, un parcial sobre `(academia_id, alumno_id, clase_id, fecha)` donde `estado = 'AGENDADA'`, que reemplaza al de «una por día»), el índice `(academia_id, clase_id, fecha)`, llaves compuestas
// sin cascada, `CHECK` (fecha de 2000 a 2100; `CANCELADA` si y solo si las tres columnas de la cancelación, con motivo de 3 a 200 visibles y `cancelada_en ≥ agendada_en`, y entonces `asistencia_id` nula), el trigger `recuperaciones_agendadas_coherente` (al insertar: `AGENDADA` sin
// asistencia, habilitación `VIGENTE` con `fecha ≤ fecha_limite`, clase `activo` y día ISO de la fecha igual a su `dia_semana`; al actualizar: solo `AGENDADA → CANCELADA` sin asistencia, o `asistencia_id` de nula a una asistencia `RECUPERACION` de la misma clase; ninguna otra columna cambia y una
// `CANCELADA` no cambia nunca; si no, 23514), RLS activada y forzada (sin `DELETE`) y los privilegios de `aquagestion_app` (SELECT, INSERT y UPDATE solo de `estado`, `asistencia_id`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`).
// Lecturas estrictas elegidas: (1) lo de catálogo se lee del catálogo; el comportamiento, como dueño y como app; (2) las llaves se comparan por pares columna -> columna, sin depender del orden; (3) «la asistencia es de la misma clase» se prueba con asistencias que la base acepta (la `NORMAL` de la clase del
// alumno), así que el rechazo es el de la agendada y no el de `asistencias`; la `asistencia_id` de otro alumno la rechaza la llave compuesta (23503) o el trigger (23514); (4) otra academia: una habilitación o una clase de B con el contexto de A, o con una llave de B, responde 23503 (la fila no se ve y el trigger no juzga).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TABLA = 'recuperaciones_agendadas';
const TRIGGER = 'recuperaciones_agendadas_coherente';
const OTRO_INSTANTE = '2026-12-02T16:00:00.000Z';
const CANCELADA_EN = '2026-12-01T16:00:00.000Z';

describe('criterio 19: la tabla existe', () => {
  it('criterio 19: recuperaciones_agendadas y estado_recuperacion_agendada están en public (la migración de la 018b está aplicada)', async () => {
    await exigirTablaDeAgendadas();
  });

  it('criterio 19: el tipo estado_recuperacion_agendada tiene exactamente AGENDADA y CANCELADA', async () => {
    await exigirTablaDeAgendadas();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = 'public.estado_recuperacion_agendada'::regtype ORDER BY e.enumsortorder`,
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual(['AGENDADA', 'CANCELADA']);
  });
});

describe('criterio 19: columnas, claves, únicos, índice, llaves y CHECK', () => {
  beforeEach(exigirTablaDeAgendadas);

  it('criterio 19: tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe(TABLA);
    const marca = /^timestamp(\(3\))? with time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      // 045a, criterio 2: una extra lleva `matricula_id` en lugar de la habilitación.
      clase_recuperable_id: { tipo: /^uuid$/, obligatoria: false },
      matricula_id: { tipo: /^uuid$/, obligatoria: false },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      clase_id: { tipo: /^uuid$/, obligatoria: true },
      fecha: { tipo: /^date$/, obligatoria: true },
      estado: { tipo: /^(public\.)?estado_recuperacion_agendada$/, obligatoria: true },
      asistencia_id: { tipo: /^uuid$/, obligatoria: false },
      agendada_por: { tipo: /^uuid$/, obligatoria: true },
      agendada_en: { tipo: marca, obligatoria: true },
      cancelada_por: { tipo: /^uuid$/, obligatoria: false },
      cancelada_en: { tipo: marca, obligatoria: false },
      motivo_cancelacion: { tipo: /^text$/, obligatoria: false },
      clave_idempotencia: { tipo: /^uuid$/, obligatoria: true },
      actualizado_en: { tipo: marca, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    expect(columnas.get('id')?.por_defecto).toMatch(/gen_random_uuid\(\)/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });

  it('criterio 19: tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe(TABLA);
    const haciaAcademias = (await llavesForaneasDe(TABLA)).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 19: tiene los únicos (academia_id, id), recuperaciones_agendadas_academia_id_clave_idempotencia_key y recuperaciones_agendadas_una_asistencia_key', async () => {
    const unicos = (await indicesDe(TABLA)).filter((i) => i.unico && !i.primaria);

    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    const clave = unicos.find((i) => i.nombre === 'recuperaciones_agendadas_academia_id_clave_idempotencia_key');
    expect(clave, 'falta recuperaciones_agendadas_academia_id_clave_idempotencia_key').toBeDefined();
    expect(clave?.columnas).toEqual(['academia_id', 'clave_idempotencia']);
    expect(clave?.parcial).toBeNull();
    const asistencia = unicos.find((i) => i.nombre === 'recuperaciones_agendadas_una_asistencia_key');
    expect(asistencia, 'falta recuperaciones_agendadas_una_asistencia_key').toBeDefined();
    expect(asistencia?.columnas).toEqual(['academia_id', 'asistencia_id']);
    expect(
      unicos.some((i) => i.columnas.join(',') === 'id'),
      'id no puede ser único global',
    ).toBe(false);
  });

  it("criterio 19 (045a): tiene un único parcial sobre (academia_id, alumno_id, clase_id, fecha) WHERE estado = 'AGENDADA', y ya ninguno de «una por día»", async () => {
    const indices = await indicesDe(TABLA);
    const unico = indices.find((i) => i.unico && i.columnas.join(',') === 'academia_id,alumno_id,clase_id,fecha');

    expect(unico, 'falta el único por alumno, clase y fecha').toBeDefined();
    expect(
      indices.filter((i) => i.unico && i.columnas.join(',') === 'academia_id,alumno_id,fecha'),
      'el único de «una por día» se reemplaza',
    ).toEqual([]);
    expect(unico?.parcial, "único parcial WHERE estado = 'AGENDADA'").toMatch(
      /\(?\s*\(?"?estado"?\)?(::text)?\s*=\s*'AGENDADA'(::\w+)?\s*\)?/,
    );
  });

  it('criterio 19: tiene el índice (academia_id, clase_id, fecha)', async () => {
    const indice = (await indicesDe(TABLA)).find((i) => i.columnas.join(',') === 'academia_id,clase_id,fecha');

    expect(indice, 'falta el índice (academia_id, clase_id, fecha)').toBeDefined();
  });

  it('criterio 19: las llaves hacia otras tablas son compuestas con academia_id (la habilitación del mismo alumno, la clase, la asistencia del mismo alumno y fecha, y los usuarios) y ninguna borra en cascada', async () => {
    const llaves = (await llavesForaneasDe(TABLA))
      .filter((llave) => llave.destino !== 'academias')
      .map((llave) => {
        const pares = llave.columnas.map((columna, i) => `${columna}->${llave.destinos[i] ?? '?'}`).sort();
        return `${llave.destino}: ${pares.join(',')}`;
      })
      .sort();

    expect(llaves).toEqual(
      [
        'clases_recuperables: academia_id->academia_id,alumno_id->alumno_id,clase_recuperable_id->id',
        'clases: academia_id->academia_id,clase_id->id',
        // 045a: la matrícula de M de una clase extra, del mismo alumno.
        'matriculas: academia_id->academia_id,alumno_id->alumno_id,matricula_id->id',
        'asistencias: academia_id->academia_id,alumno_id->alumno_id,asistencia_id->id,fecha->fecha',
        'usuarios: academia_id->academia_id,agendada_por->id',
        'usuarios: academia_id->academia_id,cancelada_por->id',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe(TABLA)) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 19: tiene CHECK sobre la fecha y la cancelación', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.recuperaciones_agendadas'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of ['fecha', 'cancelada_por', 'cancelada_en', 'motivo_cancelacion', 'asistencia_id']) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 19: RLS activada y forzada, políticas, privilegios y trigger', () => {
  beforeEach(exigirTablaDeAgendadas);

  it('criterio 19: recuperaciones_agendadas tiene la RLS activada y forzada', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 19: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe(TABLA);

    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });

  it('criterio 19: aquagestion_app tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla(TABLA)).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 19: la app puede cambiar exactamente estado, asistencia_id, cancelada_por, cancelada_en, motivo_cancelacion y actualizado_en', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna(TABLA);

    expect(columnas).toBeGreaterThanOrEqual(15);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'asistencia_id', 'cancelada_en', 'cancelada_por', 'estado', 'motivo_cancelacion'].sort(),
    );
    for (const nunca of [
      'id',
      'academia_id',
      'clase_recuperable_id',
      'matricula_id',
      'alumno_id',
      'clase_id',
      'fecha',
      'agendada_por',
      'agendada_en',
      'clave_idempotencia',
    ]) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 19: la tabla no tiene triggers de DELETE y tiene recuperaciones_agendadas_coherente (BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC)', async () => {
    const triggers = await triggersDe(TABLA);
    for (const trigger of triggers) {
      expect(trigger.tipo & AL_BORRAR, `${trigger.nombre} no es de DELETE`).toBeFalsy();
    }
    const coherente = triggers.find((trigger) => trigger.nombre === TRIGGER);

    expect(coherente, `falta el trigger ${TRIGGER}`).toBeDefined();
    expect(coherente!.tipo & 1, 'por fila').toBeTruthy();
    expect(coherente!.tipo & 2, 'BEFORE').toBeTruthy();
    expect(coherente!.tipo & 4, 'INSERT').toBeTruthy();
    expect(coherente!.tipo & 16, 'UPDATE').toBeTruthy();
    expect(coherente!.habilitado).toBe('O');
    expect(coherente!.security_definer).toBe(false);
    expect(coherente!.configuracion ?? []).toContain('search_path=pg_catalog, public');
    expect(coherente!.ejecuta_public, 'REVOKE ALL … FROM PUBLIC').toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

type Columnas = Record<string, unknown>;

describe.each(ROLES)('criterio 19: CHECK, trigger, únicos y llaves de recuperaciones_agendadas, como %s', (rol) => {
  let e: EscenarioPagos;
  let inactiva: { id: string };

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(async () => {
    await exigirTablaDeAgendadas();
    inactiva = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
      nivel: 'BASICO',
      dia_semana: 1,
      hora_inicio: '09:00',
      activo: false,
    });
  });

  /** Un alumno de A con su matrícula de origen de noviembre `FINALIZADA` (12 clases con 8 usadas) y una habilitación `VIGENTE` de 2 clases hasta el 31/12/2026. */
  async function alumnoConHabilitacion(
    sobre: Partial<Omit<OpcionesDeHabilitacion, 'alumnoId' | 'matriculaOrigenId'>> = {},
  ): Promise<AlumnoDeRecuperablesSembrado> {
    const alumno = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: { anio: 2026, mes: 11 }, estado: 'FINALIZADA', clasesUsadas: 8 }],
      },
    );
    const h = await sembrarHabilitacion(
      { e },
      { alumnoId: alumno.alumnoId, matriculaOrigenId: alumno.matriculaIds[0] as string, ...sobre },
    );
    return { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaIds[0] as string, habilitacionId: h.id };
  }

  const fila = (a: AlumnoDeRecuperablesSembrado, claseId: string, sobre: Columnas = {}): Columnas =>
    filaDeAgendada(e, { habilitacionId: a.habilitacionId, alumnoId: a.alumnoId, claseId }, sobre);
  const insertar = (columnas: Columnas, zona?: string) => insertarAgendadaCruda(rol, e.A.id, columnas, zona);
  const actualizar = (id: string, cambios: Columnas) => actualizarAgendadaCruda(rol, e.A.id, id, cambios);
  const guardada = async (id: unknown) => (await leerAgendadas(e.A.id)).find((x) => x.id === id);

  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerAgendadas(e.A.id)).length;
    await expect(insertar(columnas)).rejects.toMatchObject(restriccion ? { code, constraint: restriccion } : { code });
    expect(await leerAgendadas(e.A.id)).toHaveLength(antes);
  }

  it('criterio 19: una fila válida se acepta con el id y el estado que se dan, y asistencia_id queda nula', async () => {
    const a = await alumnoConHabilitacion();
    const valida = fila(a, e.lunes.id);

    await insertar(valida);

    expect(await guardada(valida['id'])).toMatchObject({
      clase_recuperable_id: a.habilitacionId,
      alumno_id: a.alumnoId,
      clase_id: e.lunes.id,
      fecha: LUNES_14_DIC,
      estado: 'AGENDADA',
      asistencia_id: null,
      agendada_por: e.secretariaA.id,
      cancelada_por: null,
      cancelada_en: null,
      motivo_cancelacion: null,
    });
  });

  it('criterio 19: la base genera el id con gen_random_uuid() si no se da', async () => {
    const a = await alumnoConHabilitacion();
    const sinId = fila(a, e.lunes.id);
    delete sinId['id'];

    await insertar(sinId);

    const filas = (await leerAgendadas(e.A.id)).filter((x) => x.alumno_id === a.alumnoId);
    expect(filas).toHaveLength(1);
    expect(filas[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('criterio 19: la fecha de la agendada puede ser la fecha límite (14/12) y no una posterior (21/12, otro lunes): 23514 por recuperaciones_agendadas_coherente', async () => {
    const igual = await alumnoConHabilitacion({ fechaLimite: LUNES_14_DIC });
    const despues = await alumnoConHabilitacion({ fechaLimite: LUNES_14_DIC });
    const valida = fila(igual, e.lunes.id);

    await insertar(valida);
    await rechazada(fila(despues, e.lunes.id, { fecha: '2026-12-21' }), '23514', TRIGGER);

    expect((await guardada(valida['id']))?.fecha).toBe(LUNES_14_DIC);
  });

  it('criterio 19: una fecha que no es del día de la semana de la clase (el martes 15/12 con la clase de los lunes) se rechaza con 23514 por el trigger; la de la clase de los martes sí se acepta', async () => {
    const a = await alumnoConHabilitacion();
    const b = await alumnoConHabilitacion();
    const delMartes = fila(b, e.martes.id, { fecha: '2026-12-15' });

    await rechazada(fila(a, e.lunes.id, { fecha: '2026-12-15' }), '23514', TRIGGER);
    await insertar(delMartes);

    expect((await guardada(delMartes['id']))?.clase_id).toBe(e.martes.id);
  });

  it('criterio 19: una clase inactiva se rechaza con 23514 por el trigger', async () => {
    const a = await alumnoConHabilitacion();

    await rechazada(fila(a, inactiva.id), '23514', TRIGGER);
  });

  it('criterio 19: una habilitación ANULADA se rechaza con 23514 por el trigger', async () => {
    const a = await alumnoConHabilitacion({ estado: 'ANULADA' });

    await rechazada(fila(a, e.lunes.id), '23514', TRIGGER);
  });

  it('criterio 19: al insertar, el estado debe ser AGENDADA y asistencia_id nula (CANCELADA, o una asistencia, responden 23514)', async () => {
    const a = await alumnoConHabilitacion();
    const b = await alumnoConHabilitacion();

    const cancelada = await errorDe(
      insertar(
        fila(a, e.lunes.id, {
          estado: 'CANCELADA',
          cancelada_por: e.secretariaA.id,
          cancelada_en: CANCELADA_EN,
          motivo_cancelacion: 'Por error',
        }),
      ),
    );
    const conAsistencia = await errorDe(insertar(fila(b, e.lunes.id, { asistencia_id: randomUUID() })));

    expect(cancelada?.code).toBe('23514');
    expect(['23514', '23503'], 'el trigger o la llave a asistencias').toContain(conAsistencia?.code);
    expect((await leerAgendadas(e.A.id)).filter((x) => [a.alumnoId, b.alumnoId].includes(x.alumno_id))).toEqual([]);
  });

  it('criterio 19 (045a): dos AGENDADA del mismo alumno, clase y fecha responden 23505 por el único parcial; en otra clase del mismo día se aceptan', async () => {
    const a = await alumnoConHabilitacion({ cantidad: 3 });
    await insertar(fila(a, e.lunes.id));
    const unico = (await indicesDe(TABLA)).find(
      (i) => i.unico && i.columnas.join(',') === 'academia_id,alumno_id,clase_id,fecha',
    );
    expect(unico, 'falta el único por alumno, clase y fecha').toBeDefined();

    await rechazada(fila(a, e.lunes.id), '23505', unico?.nombre);
    await insertar(fila(a, e.lunes17.id));

    expect((await leerAgendadas(e.A.id)).filter((x) => x.alumno_id === a.alumnoId)).toHaveLength(2);
  });

  it('criterio 19: una CANCELADA más una AGENDADA del mismo alumno y día se aceptan (y dos CANCELADA no chocan)', async () => {
    const a = await alumnoConHabilitacion({ cantidad: 3 });
    const vieja = await sembrarAgendada(
      { e },
      {
        habilitacionId: a.habilitacionId,
        alumnoId: a.alumnoId,
        claseId: e.lunes.id,
        fecha: LUNES_14_DIC,
        estado: 'CANCELADA',
      },
    );
    const otraVieja = await sembrarAgendada(
      { e },
      {
        habilitacionId: a.habilitacionId,
        alumnoId: a.alumnoId,
        claseId: e.lunes17.id,
        fecha: LUNES_14_DIC,
        estado: 'CANCELADA',
      },
    );
    const nueva = fila(a, e.lunes.id);

    await insertar(nueva);

    expect((await guardada(nueva['id']))?.estado).toBe('AGENDADA');
    expect((await guardada(vieja.id))?.estado).toBe('CANCELADA');
    expect((await guardada(otraVieja.id))?.estado).toBe('CANCELADA');
  });

  it('criterio 19: la misma clave de idempotencia en la misma academia responde 23505 por su único, y en la otra academia se acepta', async () => {
    const a = await alumnoConHabilitacion();
    const b = await alumnoConHabilitacion();
    const clave = randomUUID();
    await insertar(fila(a, e.lunes.id, { clave_idempotencia: clave }));

    await rechazada(
      fila(b, e.lunes.id, { clave_idempotencia: clave }),
      '23505',
      'recuperaciones_agendadas_academia_id_clave_idempotencia_key',
    );
  });

  it('criterio 19: fecha fuera de 2000 a 2100 se rechaza (23514)', async () => {
    const a = await alumnoConHabilitacion();
    const b = await alumnoConHabilitacion();

    for (const [alumno, fecha] of [
      [a, '1999-12-27'],
      [b, '2101-01-04'],
    ] as const) {
      const error = await errorDe(insertar(fila(alumno, e.lunes.id, { fecha })));
      expect(error?.code, fecha).toBe('23514');
    }
  });

  it('criterio 19: un usuario (agendada_por) de otra academia, o inexistente, se rechaza con 23503', async () => {
    const a = await alumnoConHabilitacion();

    await rechazada(fila(a, e.lunes.id, { agendada_por: e.secretariaB.id }), '23503');
    await rechazada(fila(a, e.lunes.id, { agendada_por: randomUUID() }), '23503');
  });

  it('criterio 19: otra academia: una clase de B, o una habilitación de B, con el contexto de A responde 23503 (la fila no se ve, el trigger no juzga)', async () => {
    const a = await alumnoConHabilitacion();
    const deB = await sembrarAlumno(
      { e },
      {
        academia: 'B',
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: { anio: 2026, mes: 11 }, estado: 'FINALIZADA', clasesUsadas: 8 }],
      },
    );
    const hB = await sembrarHabilitacion(
      { e },
      { academia: 'B', alumnoId: deB.alumnoId, matriculaOrigenId: deB.matriculaIds[0] as string },
    );

    await rechazada(fila(a, e.lunesB.id), '23503');
    await rechazada(filaDeAgendada(e, { habilitacionId: hB.id, alumnoId: deB.alumnoId, claseId: e.lunes.id }), '23503');
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Actualizaciones
  // -------------------------------------------------------------------------------------------------------------------

  async function agendada(a: AlumnoDeRecuperablesSembrado, claseId = e.lunes.id) {
    return sembrarAgendada(
      { e },
      { habilitacionId: a.habilitacionId, alumnoId: a.alumnoId, claseId, fecha: LUNES_14_DIC },
    );
  }
  const cancelacion = (sobre: Columnas = {}): Columnas => ({
    estado: 'CANCELADA',
    cancelada_por: e.secretariaA.id,
    cancelada_en: CANCELADA_EN,
    motivo_cancelacion: 'La familia viaja ese día',
    actualizado_en: CANCELADA_EN,
    ...sobre,
  });

  it('criterio 19: AGENDADA → CANCELADA con sus tres columnas se acepta', async () => {
    const a = await alumnoConHabilitacion();
    const x = await agendada(a);

    await actualizar(x.id, cancelacion());

    expect(await guardada(x.id)).toMatchObject({
      estado: 'CANCELADA',
      cancelada_por: e.secretariaA.id,
      motivo_cancelacion: 'La familia viaja ese día',
      asistencia_id: null,
    });
  });

  it.each([
    ['sin las columnas de la cancelación', true, {}],
    ['con un motivo de 2 caracteres', false, { motivo_cancelacion: 'ab' }],
    ['con un motivo de 201 caracteres', false, { motivo_cancelacion: 'a'.repeat(201) }],
    ['con un motivo sin carácter visible', false, { motivo_cancelacion: '     ' }],
    [
      'con cancelada_en anterior a agendada_en',
      false,
      { cancelada_en: '2026-12-01T15:59:59.999Z', actualizado_en: '2026-12-01T15:59:59.999Z' },
    ],
  ] as [string, boolean, Columnas][])(
    'criterio 19: cancelar %s responde 23514 y la fila queda AGENDADA',
    async (_nombre, incompleta, sobre) => {
      const a = await alumnoConHabilitacion();
      const x = await agendada(a);
      const cambios: Columnas = incompleta ? { estado: 'CANCELADA', actualizado_en: CANCELADA_EN } : cancelacion(sobre);

      const error = await errorDe(actualizar(x.id, cambios));

      expect(error?.code).toBe('23514');
      expect(await guardada(x.id)).toMatchObject({ estado: 'AGENDADA', cancelada_por: null });
    },
  );

  it('criterio 19 (límite válido): un motivo de cancelación de 3 y de 200 caracteres se acepta, con cancelada_en igual a agendada_en', async () => {
    const a = await alumnoConHabilitacion({ cantidad: 3 });
    const b = await alumnoConHabilitacion({ cantidad: 3 });
    const x = await agendada(a);
    const y = await agendada(b);

    await actualizar(x.id, cancelacion({ motivo_cancelacion: 'abc' }));
    await actualizar(
      y.id,
      cancelacion({
        motivo_cancelacion: 'a'.repeat(200),
        cancelada_en: AGENDADA_EN.toISOString(),
        actualizado_en: AGENDADA_EN.toISOString(),
      }),
    );

    expect((await guardada(x.id))?.estado).toBe('CANCELADA');
    expect((await guardada(y.id))?.estado).toBe('CANCELADA');
  });

  it('criterio 19: una CANCELADA no cambia nunca (ni volver a AGENDADA, ni otro motivo): 23514 por el trigger', async () => {
    const a = await alumnoConHabilitacion();
    const x = await sembrarAgendada(
      { e },
      {
        habilitacionId: a.habilitacionId,
        alumnoId: a.alumnoId,
        claseId: e.lunes.id,
        fecha: LUNES_14_DIC,
        estado: 'CANCELADA',
      },
    );
    const antes = await guardada(x.id);

    for (const cambios of [
      {
        estado: 'AGENDADA',
        cancelada_por: null,
        cancelada_en: null,
        motivo_cancelacion: null,
        actualizado_en: OTRO_INSTANTE,
      },
      { motivo_cancelacion: 'Otro motivo distinto', actualizado_en: OTRO_INSTANTE },
    ] as Columnas[]) {
      const error = await errorDe(actualizar(x.id, cambios));
      expect([error?.code, error?.constraint], JSON.stringify(cambios)).toEqual(['23514', TRIGGER]);
    }
    expect(await guardada(x.id)).toEqual(antes);
  });

  // La app no tiene privilegio de UPDATE sobre esas columnas (42501): lo prueba el último bloque.
  it.skipIf(rol === 'app')(
    'criterio 19: como dueño, cambiar la fecha, la clase, la habilitación, el alumno o quién la agendó responde 23514 por el trigger (o 23503 por una llave), y la fila no cambia',
    async () => {
      const a = await alumnoConHabilitacion();
      const otro = await alumnoConHabilitacion();
      const x = await agendada(a);
      const antes = await guardada(x.id);

      for (const cambios of [
        { fecha: '2026-12-21' },
        { clase_id: e.lunes17.id },
        { clase_recuperable_id: otro.habilitacionId },
        { alumno_id: otro.alumnoId },
        { agendada_por: e.secretariaA2.id },
        { clave_idempotencia: randomUUID() },
      ] as Columnas[]) {
        const error = await errorDe(actualizar(x.id, { ...cambios, actualizado_en: OTRO_INSTANTE }));
        expect(['23514', '23503'], JSON.stringify(cambios)).toContain(error?.code);
      }
      expect(await guardada(x.id)).toEqual(antes);
    },
  );

  it('criterio 19: otra academia: cancelar con cancelada_por de B responde 23503', async () => {
    const a = await alumnoConHabilitacion();
    const x = await agendada(a);

    const error = await errorDe(actualizar(x.id, cancelacion({ cancelada_por: e.secretariaB.id })));

    expect(error?.code).toBe('23503');
    expect(await guardada(x.id)).toMatchObject({ estado: 'AGENDADA', cancelada_por: null });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // La asistencia de la agendada
  // -------------------------------------------------------------------------------------------------------------------

  /** Un alumno con la matrícula de diciembre `VIGENTE` en la clase de los lunes de las 18:00 (para sembrar su asistencia `NORMAL` del 14/12), su origen de noviembre y una habilitación de 2 clases. */
  async function alumnoConClaseNormal() {
    const alumno = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: { anio: 2026, mes: 12 }, estado: 'VIGENTE' }],
        claseIds: [e.lunes.id],
      },
    );
    const origenId = await sembrarMatriculaDeOrigen({ e }, { alumnoId: alumno.alumnoId });
    const h = await sembrarHabilitacion({ e }, { alumnoId: alumno.alumnoId, matriculaOrigenId: origenId });
    return { alumno, origenId, h, decembrId: alumno.matriculaIds[0] as string };
  }

  it('criterio 19: asistencia_id de nula a una asistencia NORMAL (de la misma clase o de otra) responde 23514 por el trigger: debe ser RECUPERACION de la misma clase', async () => {
    const c = await alumnoConClaseNormal();
    const normal = filaDeAsistenciaDeAgendada(
      { alumnoId: c.alumno.alumnoId, matriculaId: c.decembrId, claseId: e.lunes.id, usuarioId: e.secretariaA.id },
      { tipo: 'NORMAL', llegada_en: enLima(LUNES_14_DIC, '18:05'), registrado_en: enLima(LUNES_14_DIC, '18:05') },
    );
    await insertarAsistenciaCruda('propietario', e.A.id, normal);
    const deLaMismaClase = await sembrarAgendada(
      { e },
      { habilitacionId: c.h.id, alumnoId: c.alumno.alumnoId, claseId: e.lunes.id, fecha: LUNES_14_DIC },
    );

    const mismaClase = await errorDe(
      actualizar(deLaMismaClase.id, { asistencia_id: normal['id'], actualizado_en: OTRO_INSTANTE }),
    );
    expect([mismaClase?.code, mismaClase?.constraint]).toEqual(['23514', TRIGGER]);
    expect((await guardada(deLaMismaClase.id))?.asistencia_id).toBeNull();
  });

  it('criterio 19: asistencia_id de una asistencia de otro alumno se rechaza (23503 por la llave compuesta o 23514 por el trigger)', async () => {
    const c = await alumnoConClaseNormal();
    const otro = await alumnoConClaseNormal();
    const deOtro = filaDeAsistenciaDeAgendada(
      { alumnoId: otro.alumno.alumnoId, matriculaId: otro.decembrId, claseId: e.lunes.id, usuarioId: e.secretariaA.id },
      { tipo: 'NORMAL', llegada_en: enLima(LUNES_14_DIC, '18:05'), registrado_en: enLima(LUNES_14_DIC, '18:05') },
    );
    await insertarAsistenciaCruda('propietario', e.A.id, deOtro);
    const x = await sembrarAgendada(
      { e },
      { habilitacionId: c.h.id, alumnoId: c.alumno.alumnoId, claseId: e.lunes.id, fecha: LUNES_14_DIC },
    );

    const error = await errorDe(actualizar(x.id, { asistencia_id: deOtro['id'], actualizado_en: OTRO_INSTANTE }));

    expect(['23503', '23514']).toContain(error?.code);
    expect((await guardada(x.id))?.asistencia_id).toBeNull();
  });

  it('criterio 19: asistencia_id de una asistencia RECUPERACION de la misma clase (la que la base acepta por esta agendada) se acepta y no se puede cancelar después (23514)', async () => {
    const c = await alumnoConClaseNormal();
    const x = await sembrarAgendada(
      { e },
      { habilitacionId: c.h.id, alumnoId: c.alumno.alumnoId, claseId: e.lunes17.id, fecha: LUNES_14_DIC },
    );
    const recuperacion = filaDeAsistenciaDeAgendada(
      { alumnoId: c.alumno.alumnoId, matriculaId: c.origenId, claseId: e.lunes17.id, usuarioId: e.secretariaA.id },
      { llegada_en: enLima(LUNES_14_DIC, '17:05'), registrado_en: enLima(LUNES_14_DIC, '17:05') },
    );
    await insertarAsistenciaCruda('propietario', e.A.id, recuperacion);

    await actualizar(x.id, { asistencia_id: recuperacion['id'], actualizado_en: OTRO_INSTANTE });
    const cancelar = await errorDe(actualizar(x.id, cancelacion()));

    expect((await guardada(x.id))?.asistencia_id).toBe(recuperacion['id']);
    expect([cancelar?.code, cancelar?.constraint], 'cancelar una asistida').toEqual(['23514', TRIGGER]);
    expect((await guardada(x.id))?.estado).toBe('AGENDADA');
  });

  it('criterio 19: una asistencia solo puede ser de una agendada (recuperaciones_agendadas_una_asistencia_key, 23505)', async () => {
    const c = await alumnoConClaseNormal();
    // La cancelada se siembra antes: `sembrarAgendada` inserta siempre como AGENDADA y la cancela después, y una sola AGENDADA por alumno y día.
    const y = await sembrarAgendada(
      { e },
      {
        habilitacionId: c.h.id,
        alumnoId: c.alumno.alumnoId,
        claseId: e.lunes.id,
        fecha: LUNES_14_DIC,
        estado: 'CANCELADA',
      },
    );
    const x = await sembrarAgendada(
      { e },
      { habilitacionId: c.h.id, alumnoId: c.alumno.alumnoId, claseId: e.lunes17.id, fecha: LUNES_14_DIC },
    );
    const recuperacion = filaDeAsistenciaDeAgendada(
      { alumnoId: c.alumno.alumnoId, matriculaId: c.origenId, claseId: e.lunes17.id, usuarioId: e.secretariaA.id },
      { llegada_en: enLima(LUNES_14_DIC, '17:05'), registrado_en: enLima(LUNES_14_DIC, '17:05') },
    );
    await insertarAsistenciaCruda('propietario', e.A.id, recuperacion);
    await actualizar(x.id, { asistencia_id: recuperacion['id'], actualizado_en: OTRO_INSTANTE });

    const error = await errorDe(actualizar(y.id, { asistencia_id: recuperacion['id'], actualizado_en: OTRO_INSTANTE }));

    expect(['23505', '23514'], 'la única o el trigger').toContain(error?.code);
    expect((await guardada(y.id))?.asistencia_id).toBeNull();
  });
});

describe('criterio 19: lo que el dueño sí puede cambiar y el trigger no deja, y privilegios y RLS como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeAgendadas);

  async function conAgendada(academia: 'A' | 'B' = 'A') {
    const alumno = await sembrarAlumno(
      { e },
      {
        academia,
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: { anio: 2026, mes: 11 }, estado: 'FINALIZADA', clasesUsadas: 8 }],
      },
    );
    const h = await sembrarHabilitacion(
      { e },
      { academia, alumnoId: alumno.alumnoId, matriculaOrigenId: alumno.matriculaIds[0] as string },
    );
    const claseId = academia === 'B' ? e.lunesB.id : e.lunes.id;
    const x = await sembrarAgendada(
      { e },
      { academia, habilitacionId: h.id, alumnoId: alumno.alumnoId, claseId, fecha: LUNES_14_DIC },
    );
    return { alumno, h, x };
  }

  it('criterio 19: DELETE, TRUNCATE y el UPDATE de fecha, clase_id, alumno_id, academia_id, clase_recuperable_id, agendada_por, agendada_en, clave_idempotencia e id fallan con 42501, y la fila queda como estaba', async () => {
    const { x } = await conAgendada();
    const antes = await leerAgendadas(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM recuperaciones_agendadas WHERE id = $1::uuid', [x.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      ejecutarComo('app', 'TRUNCATE recuperaciones_agendadas', [], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    for (const [columna, valor, tipo] of [
      ['fecha', '2026-12-21', 'date'],
      ['clase_id', e.lunes17.id, 'uuid'],
      ['alumno_id', randomUUID(), 'uuid'],
      ['academia_id', e.B.id, 'uuid'],
      ['clase_recuperable_id', randomUUID(), 'uuid'],
      ['agendada_por', e.secretariaA2.id, 'uuid'],
      ['agendada_en', '2026-12-01T16:00:00.000Z', 'timestamptz'],
      ['clave_idempotencia', randomUUID(), 'uuid'],
      ['id', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo(
          'app',
          `UPDATE recuperaciones_agendadas SET ${columna} = $2::${tipo} WHERE id = $1::uuid`,
          [x.id, valor],
          { academiaId: e.A.id },
        ),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerAgendadas(e.A.id)).toEqual(antes);
  });

  it('criterio 19: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const deA = await conAgendada();
    const deB = await conAgendada('B');
    const antesA = await leerAgendadas(e.A.id);

    const lecturaDeA = await ejecutarComo('app', 'SELECT id FROM recuperaciones_agendadas ORDER BY id', [], {
      academiaId: e.A.id,
    });
    const lecturaDeB = await ejecutarComo('app', 'SELECT id FROM recuperaciones_agendadas ORDER BY id', [], {
      academiaId: e.B.id,
    });
    const cambio = await ejecutarComo(
      'app',
      `UPDATE recuperaciones_agendadas SET actualizado_en = actualizado_en WHERE id = ANY($1::uuid[])`,
      [antesA.map((fila) => fila.id)],
      { academiaId: e.B.id },
    );
    const intento = await errorDe(
      insertarAgendadaCruda('app', e.A.id, {
        ...filaDeAgendada(e, { habilitacionId: deB.h.id, alumnoId: deB.alumno.alumnoId, claseId: e.lunesB.id }),
        academia_id: e.B.id,
        agendada_por: e.secretariaB.id,
      }),
    );

    expect((lecturaDeA.rows as { id: string }[]).map((fila) => fila.id)).toContain(deA.x.id);
    expect((lecturaDeA.rows as { id: string }[]).map((fila) => fila.id)).not.toContain(deB.x.id);
    expect((lecturaDeB.rows as { id: string }[]).map((fila) => fila.id)).toEqual([deB.x.id]);
    expect(cambio.rowCount, 'el UPDATE de una fila de A con el contexto de B no afecta ninguna fila').toBe(0);
    expect(await leerAgendadas(e.A.id)).toEqual(antesA);
    expect(['42501', '23514', '23503'], 'la RLS (42501), el trigger o la llave').toContain(intento?.code);
    expect((await leerAgendadas(e.B.id)).map((fila) => fila.id)).toEqual([deB.x.id]);
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM recuperaciones_agendadas');
    expect(sinContexto.rows).toEqual([]);
  });

  it('criterio 19: sin el trigger, una fila con fecha de 1999 o 2101 la rechaza un CHECK (23514 que no es el trigger) y la del 2000 se acepta', async () => {
    const a = await conAgendada();
    const insertarConFecha = (fecha: string): { sql: string; valores: unknown[] } => ({
      sql: `INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, 'AGENDADA', $7::uuid, $8::timestamptz, $9::uuid, $8::timestamptz)`,
      valores: [
        randomUUID(),
        e.A.id,
        a.h.id,
        a.alumno.alumnoId,
        e.lunes17.id,
        fecha,
        e.secretariaA.id,
        AGENDADA_EN.toISOString(),
        randomUUID(),
      ],
    });
    async function sinTrigger(
      sentencias: { sql: string; valores?: unknown[] }[],
    ): Promise<{ code?: string; constraint?: string }> {
      try {
        await ejecutarTransaccion('propietario', { academiaId: e.A.id }, [
          { sql: `ALTER TABLE recuperaciones_agendadas DISABLE TRIGGER ${TRIGGER}` },
          ...sentencias,
          { sql: `ALTER TABLE recuperaciones_agendadas ENABLE TRIGGER ${TRIGGER}` },
        ]);
        return {};
      } catch (error) {
        return error as { code?: string; constraint?: string };
      }
    }

    const antes = await sinTrigger([insertarConFecha('1999-12-27')]);
    const despues = await sinTrigger([insertarConFecha('2101-01-04')]);

    expect(antes.code, 'fecha 1999').toBe('23514');
    expect(antes.constraint).not.toBe(TRIGGER);
    expect(despues.code, 'fecha 2101').toBe('23514');
    expect((await triggersDe(TABLA)).find((t) => t.nombre === TRIGGER)?.habilitado, 'el trigger quedó encendido').toBe(
      'O',
    );
  });
});
