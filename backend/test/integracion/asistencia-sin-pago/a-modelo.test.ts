// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { ejecutarComo, limpiarBase, type RolPruebas } from '../../utilidades/base-datos';
import { sembrarCobro } from '../../utilidades/cobros';
import { crearAlumnoSolo } from '../../utilidades/inscripciones';
import { ejecutarTransaccion, type Paso } from '../../utilidades/pagos';
import { crearClaseDePrueba, crearEntrenadorDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 22 (crítico, D-23, RN-16): `tipo_asistencia` suma `SIN_PAGO` (exige alumno, nivel y hora; prohíbe matrícula y clase particular; sigue «una por día»), `permisos_sin_pago` (uno por
// alumno y mes, `tope` de 1 a 31, `usadas` de 0 a `tope`) y `asistencias_sin_pago` (una por asistencia; el aviso y el descuento se escriben una sola vez; el descuento va a una matrícula del mismo alumno
// y del mes de la asistencia; al confirmar la transacción toda `SIN_PAGO` tiene su fila y al revés). Llaves compuestas, RLS y privilegios como en el criterio 13.

interface Padres {
  academiaId: string;
  alumnoId: string;
  usuarioId: string;
  planId: string;
  claseId: string;
}

async function prepararAcademia(): Promise<Padres> {
  const academiaId = (await crearAcademiaDePrueba()).id;
  const alumnoId = await crearAlumnoSolo(academiaId, { estado: 'ALUMNO_ACTIVO' });
  const usuarioId = (await crearUsuarioDePrueba({ academiaId, rol: 'SECRETARIA' })).id;
  const planId = (await crearPlanDePrueba(academiaId)).id;
  const entrenador = await crearEntrenadorDePrueba(academiaId);
  const claseId = (
    await crearClaseDePrueba(academiaId, entrenador.id, { nivel: 'BASICO', dia_semana: 1, hora_inicio: '18:00' })
  ).id;
  return { academiaId, alumnoId, usuarioId, planId, claseId };
}

const matriculaDelMes = async (p: Padres, alumnoId: string, mes: number): Promise<string> =>
  (
    await sembrarCobro({
      academiaId: p.academiaId,
      planId: p.planId,
      claseIds: [p.claseId],
      desde: { anio: 2027, mes },
      meses: 1,
      conSolicitud: false,
      estado: 'VIGENTE',
      alumnoId,
    })
  ).matriculaIds[0] as string;

const CUANDO = '2027-02-01T23:05:00.000Z'; // 01/02 a las 18:05 de Lima

interface Permiso {
  id?: string;
  academiaId?: string;
  alumnoId?: string;
  anio?: number;
  mes?: number;
  tope?: number;
  usadas?: number;
  concedidoPor?: string;
}

const sqlPermiso = (p: Padres, sobre: Permiso = {}): Paso => ({
  sql: `INSERT INTO permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::uuid, $9::timestamptz, $9::timestamptz)`,
  valores: [
    sobre.id ?? randomUUID(),
    sobre.academiaId ?? p.academiaId,
    sobre.alumnoId ?? p.alumnoId,
    sobre.anio ?? 2027,
    sobre.mes ?? 2,
    sobre.tope ?? 4,
    sobre.usadas ?? 0,
    sobre.concedidoPor ?? p.usuarioId,
    CUANDO,
  ],
});

async function crearPermiso(p: Padres, sobre: Permiso = {}, rol: RolPruebas = 'propietario'): Promise<string> {
  const id = sobre.id ?? randomUUID();
  const paso = sqlPermiso(p, { ...sobre, id });
  await ejecutarComo(rol, paso.sql, [...(paso.valores ?? [])], { academiaId: p.academiaId });
  return id;
}

interface Asistencia {
  id?: string;
  alumnoId?: string;
  matriculaId?: string | null;
  claseId?: string | null;
  nivel?: string | null;
  hora?: string | null;
  tipo?: string;
  fecha?: string;
  clasePrivadaId?: string | null;
}

const sqlAsistencia = (p: Padres, id: string, sobre: Asistencia = {}): Paso => ({
  sql: `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo,
                                 estado_llegada, registrado_por, clave_idempotencia, clase_particular_id)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::nivel_natacion, $7::time, $8::date,
                ($8::text || ' 18:05:00-05')::timestamptz, ($8::text || ' 18:05:00-05')::timestamptz, 'QR', $9::tipo_asistencia, 'PUNTUAL', $10::uuid, $11::uuid, $12::uuid)`,
  valores: [
    id,
    p.academiaId,
    sobre.alumnoId ?? p.alumnoId,
    sobre.matriculaId ?? null,
    sobre.claseId === undefined ? p.claseId : sobre.claseId,
    sobre.nivel === undefined ? 'BASICO' : sobre.nivel,
    sobre.hora === undefined ? '18:00' : sobre.hora,
    sobre.fecha ?? '2027-02-01',
    sobre.tipo ?? 'SIN_PAGO',
    p.usuarioId,
    randomUUID(),
    sobre.clasePrivadaId ?? null,
  ],
});

interface Detalle {
  asistenciaId: string;
  permisoId: string;
  alumnoId?: string;
}

const sqlDetalle = (p: Padres, d: Detalle): Paso => ({
  sql: `INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
  valores: [p.academiaId, d.asistenciaId, d.alumnoId ?? p.alumnoId, d.permisoId],
});

const transaccion = (p: Padres, pasos: readonly Paso[], rol: RolPruebas = 'propietario') =>
  ejecutarTransaccion(rol, { academiaId: p.academiaId }, pasos);

/** La asistencia `SIN_PAGO` con su detalle, en una sola transacción. */
async function crearSinPago(
  p: Padres,
  permisoId: string,
  sobre: Asistencia = {},
  rol: RolPruebas = 'propietario',
): Promise<string> {
  const id = randomUUID();
  await transaccion(
    p,
    [sqlAsistencia(p, id, sobre), sqlDetalle(p, { asistenciaId: id, permisoId, alumnoId: sobre.alumnoId })],
    rol,
  );
  return id;
}

const actualizarDetalle = (
  p: Padres,
  asistenciaId: string,
  asignaciones: string,
  valores: unknown[] = [],
  rol: RolPruebas = 'app',
) =>
  ejecutarComo(
    rol,
    `UPDATE asistencias_sin_pago SET ${asignaciones} WHERE academia_id = $1::uuid AND asistencia_id = $2::uuid`,
    [p.academiaId, asistenciaId, ...valores],
    { academiaId: p.academiaId },
  );

const avisar = (p: Padres, asistenciaId: string, rol: RolPruebas = 'app') =>
  actualizarDetalle(
    p,
    asistenciaId,
    'avisado_por = $3::uuid, avisado_en = $4::timestamptz',
    [p.usuarioId, CUANDO],
    rol,
  );

const descontar = (p: Padres, asistenciaId: string, matriculaId: string, rol: RolPruebas = 'app') =>
  actualizarDetalle(
    p,
    asistenciaId,
    'matricula_id = $3::uuid, descontada_en = $4::timestamptz',
    [matriculaId, CUANDO],
    rol,
  );

const rechazaCon = (promesa: Promise<unknown>, codigo: string) =>
  expect(promesa).rejects.toMatchObject({ code: codigo });

/** Una llave compuesta (23503) o una comprobación de trigger (23514): la spec no fija cuál de las dos. */
async function rechazaPorIncoherencia(promesa: Promise<unknown>): Promise<void> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e as { code?: string },
  );
  expect(error, 'la base tenía que rechazarlo').not.toBeNull();
  expect(['23503', '23514']).toContain(error?.code);
}

const cuantas = async (p: Padres, tabla: string): Promise<number> => {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM ${tabla} WHERE academia_id = $1::uuid`,
    [p.academiaId],
    { academiaId: p.academiaId },
  );
  return (rows as { n: number }[])[0]?.n ?? -1;
};

describe('043b: el modelo de la asistencia sin pago (criterio 22)', () => {
  let A: Padres;
  let B: Padres;

  beforeAll(async () => {
    await limpiarBase();
  });
  beforeEach(async () => {
    A = await prepararAcademia();
    B = await prepararAcademia();
  });

  describe('la asistencia de tipo SIN_PAGO', () => {
    it.each(['propietario', 'app'] as const)(
      'como %s, con su alumno, nivel y hora, sin matrícula, y su fila de detalle en la misma transacción, se guarda (con clase o sin ella)',
      async (rol) => {
        const permisoId = await crearPermiso(A);

        await crearSinPago(A, permisoId, {}, rol);
        await crearSinPago(A, permisoId, { fecha: '2027-02-03', claseId: null }, rol);

        expect(await cuantas(A, 'asistencias')).toBe(2);
        expect(await cuantas(A, 'asistencias_sin_pago')).toBe(2);
      },
    );

    it.each([
      ['con matrícula', 'MATRICULA'],
      ['sin nivel', { nivel: null }],
      ['sin hora', { hora: null }],
      ['con clase particular', { clasePrivadaId: randomUUID() }],
    ] as const)('%s se rechaza (23514)', async (_nombre, sobre) => {
      const permisoId = await crearPermiso(A);
      const cambios = sobre === 'MATRICULA' ? { matriculaId: await matriculaDelMes(A, A.alumnoId, 2) } : sobre;

      await rechazaCon(crearSinPago(A, permisoId, cambios), '23514');

      expect(await cuantas(A, 'asistencias')).toBe(0);
    });

    it('sigue «una por día»: ni con una NORMAL ni con otra SIN_PAGO del mismo alumno y fecha (23505)', async () => {
      const permisoId = await crearPermiso(A);
      const matriculaId = await matriculaDelMes(A, A.alumnoId, 2);
      await transaccion(A, [sqlAsistencia(A, randomUUID(), { tipo: 'NORMAL', matriculaId })]);

      await rechazaCon(crearSinPago(A, permisoId), '23505');
      await crearSinPago(A, permisoId, { fecha: '2027-02-03' });
      await rechazaCon(crearSinPago(A, permisoId, { fecha: '2027-02-03' }), '23505');
    });

    it('una NORMAL sin matrícula sigue prohibida (23514)', async () => {
      await rechazaCon(transaccion(A, [sqlAsistencia(A, randomUUID(), { tipo: 'NORMAL' })]), '23514');
    });

    it('como la app, una SIN_PAGO no cambia ni se borra (42501)', async () => {
      const permisoId = await crearPermiso(A);
      const id = await crearSinPago(A, permisoId);

      for (const sql of [
        `UPDATE asistencias SET tipo = 'NORMAL' WHERE id = $1::uuid`,
        `DELETE FROM asistencias WHERE id = $1::uuid`,
      ]) {
        await rechazaCon(ejecutarComo('app', sql, [id], { academiaId: A.academiaId }), '42501');
      }
    });
  });

  describe('al confirmar la transacción, toda SIN_PAGO tiene su fila de detalle y al revés', () => {
    it.each(['propietario', 'app'] as const)('como %s, una SIN_PAGO sin detalle no se confirma', async (rol) => {
      await rechazaPorIncoherencia(transaccion(A, [sqlAsistencia(A, randomUUID())], rol));

      expect(await cuantas(A, 'asistencias')).toBe(0);
    });

    it('un detalle de una asistencia que no es SIN_PAGO no se confirma', async () => {
      const permisoId = await crearPermiso(A);
      const matriculaId = await matriculaDelMes(A, A.alumnoId, 2);
      const id = randomUUID();
      await transaccion(A, [sqlAsistencia(A, id, { tipo: 'NORMAL', matriculaId })]);

      await rechazaPorIncoherencia(transaccion(A, [sqlDetalle(A, { asistenciaId: id, permisoId })]));

      expect(await cuantas(A, 'asistencias_sin_pago')).toBe(0);
    });

    it('una asistencia tiene un solo detalle (23505)', async () => {
      const permisoId = await crearPermiso(A);
      const id = await crearSinPago(A, permisoId);

      await rechazaCon(transaccion(A, [sqlDetalle(A, { asistenciaId: id, permisoId })]), '23505');
    });

    it('el detalle es del alumno de la asistencia y con un permiso de ese alumno', async () => {
      const otroAlumnoId = await crearAlumnoSolo(A.academiaId, { estado: 'ALUMNO_ACTIVO' });
      const permisoId = await crearPermiso(A);
      const permisoDeOtro = await crearPermiso(A, { alumnoId: otroAlumnoId });
      const id = randomUUID();

      await rechazaPorIncoherencia(
        transaccion(A, [sqlAsistencia(A, id), sqlDetalle(A, { asistenciaId: id, permisoId, alumnoId: otroAlumnoId })]),
      );
      await rechazaPorIncoherencia(
        transaccion(A, [sqlAsistencia(A, id), sqlDetalle(A, { asistenciaId: id, permisoId: permisoDeOtro })]),
      );
    });
  });

  describe('el aviso y el descuento se escriben una sola vez', () => {
    let asistenciaId: string;
    let matriculaId: string;

    beforeEach(async () => {
      asistenciaId = await crearSinPago(A, await crearPermiso(A));
      matriculaId = await matriculaDelMes(A, A.alumnoId, 2);
    });

    it.each(['propietario', 'app'] as const)('como %s, el aviso no cambia ni se quita después (23514)', async (rol) => {
      await avisar(A, asistenciaId, rol);

      await rechazaCon(avisar(A, asistenciaId, rol), '23514');
      await rechazaCon(actualizarDetalle(A, asistenciaId, 'avisado_por = NULL, avisado_en = NULL', [], rol), '23514');
    });

    it.each(['propietario', 'app'] as const)(
      'como %s, el descuento no cambia ni se quita después (23514)',
      async (rol) => {
        await descontar(A, asistenciaId, matriculaId, rol);

        await rechazaCon(descontar(A, asistenciaId, matriculaId, rol), '23514');
        await rechazaCon(
          actualizarDetalle(A, asistenciaId, 'matricula_id = NULL, descontada_en = NULL', [], rol),
          '23514',
        );
      },
    );

    it('avisada, todavía se puede descontar; y descontada, avisar', async () => {
      await avisar(A, asistenciaId);
      await descontar(A, asistenciaId, matriculaId);
      const otra = await crearSinPago(A, await crearPermiso(A, { mes: 3 }), { fecha: '2027-02-03' });
      await descontar(A, otra, matriculaId);
      await avisar(A, otra);
    });

    it('el descuento va a una matrícula del mismo alumno y del mes de la asistencia', async () => {
      const otroAlumnoId = await crearAlumnoSolo(A.academiaId, { estado: 'ALUMNO_ACTIVO' });
      const deOtroAlumno = await matriculaDelMes(A, otroAlumnoId, 2);
      const deEnero = await matriculaDelMes(A, A.alumnoId, 1);
      const deMarzo = await matriculaDelMes(A, A.alumnoId, 3);

      for (const ajena of [deOtroAlumno, deEnero, deMarzo]) {
        await rechazaPorIncoherencia(descontar(A, asistenciaId, ajena));
        await rechazaPorIncoherencia(descontar(A, asistenciaId, ajena, 'propietario'));
      }
      await descontar(A, asistenciaId, matriculaId);
    });

    it('como la app, del detalle solo cambian el aviso y el descuento, y no se borra (42501)', async () => {
      for (const asignacion of [
        'permiso_id = permiso_id',
        'alumno_id = alumno_id',
        'asistencia_id = asistencia_id',
        'academia_id = academia_id',
      ]) {
        await rechazaCon(actualizarDetalle(A, asistenciaId, asignacion), '42501');
      }
      await rechazaCon(
        ejecutarComo('app', 'DELETE FROM asistencias_sin_pago', [], { academiaId: A.academiaId }),
        '42501',
      );
    });
  });

  describe('permisos_sin_pago', () => {
    it.each(['propietario', 'app'] as const)('como %s, uno por alumno y mes (23505)', async (rol) => {
      await crearPermiso(A, {}, rol);

      await rechazaCon(crearPermiso(A, {}, rol), '23505');
      await crearPermiso(A, { mes: 3 }, rol);
      await crearPermiso(A, { anio: 2028 }, rol);
      await crearPermiso(B, {}, rol);
    });

    it.each([1, 31])('admite un tope de %i', async (tope) => {
      await crearPermiso(A, { tope, usadas: tope });
    });

    it.each([
      ['tope 0', { tope: 0 }],
      ['tope 32', { tope: 32 }],
      ['usadas -1', { usadas: -1 }],
      ['más usadas que el tope', { tope: 4, usadas: 5 }],
    ] as const)('rechaza %s (23514)', async (_nombre, sobre) => {
      await rechazaCon(crearPermiso(A, sobre), '23514');
    });

    it('el alumno y quien lo concede son de la academia (23503)', async () => {
      await rechazaCon(crearPermiso(A, { alumnoId: B.alumnoId }), '23503');
      await rechazaCon(crearPermiso(A, { concedidoPor: B.usuarioId }), '23503');
    });

    it('como la app, el alumno y el mes no cambian, y no se borra (42501)', async () => {
      const id = await crearPermiso(A);
      for (const asignacion of ['alumno_id = alumno_id', 'anio = anio', 'mes = mes', 'academia_id = academia_id']) {
        await rechazaCon(
          ejecutarComo('app', `UPDATE permisos_sin_pago SET ${asignacion} WHERE id = $1::uuid`, [id], {
            academiaId: A.academiaId,
          }),
          '42501',
        );
      }
      await rechazaCon(ejecutarComo('app', 'DELETE FROM permisos_sin_pago', [], { academiaId: A.academiaId }), '42501');
    });
  });

  it('las dos tablas tienen la seguridad a nivel de fila activada y forzada', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.relname AS tabla, c.relrowsecurity AS activada, c.relforcerowsecurity AS forzada FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname IN ('permisos_sin_pago', 'asistencias_sin_pago') ORDER BY c.relname`,
    );
    expect(rows).toEqual([
      { tabla: 'asistencias_sin_pago', activada: true, forzada: true },
      { tabla: 'permisos_sin_pago', activada: true, forzada: true },
    ]);
  });
});
