// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { filaAsistenciaValida, insertarAsistencia, leerAsistencias } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { insertarAsistenciaEnZona } from '../../utilidades/escenario-ronda1-017b';
import { ejecutarTransaccion } from '../../utilidades/pagos';
import {
  type AlumnoExtra,
  alumnoDeMarzo,
  enLima,
  type Escenario045,
  exigirColumnaDeExtras,
  JUE1_ABR,
  JUE25,
  LUN22,
  MAR23,
  MIE24,
  prepararEscenarioDe045,
  sembrarExtra,
} from './utilidades';

// Criterio 1 (crítico, D-43 punto 15; reemplaza RN-16): el único parcial pasa a `asistencias_una_por_hora_key` sobre `(academia_id, alumno_id, fecha, hora_inicio)`: dos asistencias del mismo alumno, fecha y hora, `NORMAL`,
// `FUERA_HORARIO` o `SIN_PAGO` en cualquier combinación, 23505; a horas distintas, se aceptan.
// Criterio 2 (crítico, D-23): `recuperaciones_agendadas` suma `matricula_id` y `clase_recuperable_id` admite nulos: cada fila tiene exactamente una de las dos (23514). Con `matricula_id`: matrícula del mismo alumno (23503),
// `VIGENTE` y `fecha` entre su inicio y su fin; clase activa y de ese día; ninguna de las dos columnas cambia; único por alumno, clase y fecha entre las `AGENDADA`.
// Criterio 3 (crítico, D-07): la asistencia de una extra es `RECUPERACION` con la clase, la fecha y la matrícula de M; `asistencias_recuperacion_coherente` la acepta si existe la extra `AGENDADA`, sin asistencia, de ese
// alumno, clase, fecha y matrícula, con la llegada en su ventana de Lima; si no, 23514. Una extra admite una sola asistencia.
// El catálogo (columnas, llave, nombre del único por hora) está en las protegidas de la 009, 016, 017b y 018b, que se actualizaron.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TRIGGER_AGENDADA = 'recuperaciones_agendadas_coherente';
const TRIGGER_ASISTENCIA = 'asistencias_recuperacion_coherente';
const POR_HORA = 'asistencias_una_por_hora_key';

type Columnas = Record<string, unknown>;

const TIPOS_DE_AGENDADA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  matricula_id: 'uuid',
  clase_recuperable_id: 'uuid',
  alumno_id: 'uuid',
  clase_id: 'uuid',
  fecha: 'date',
  estado: 'estado_recuperacion_agendada',
  asistencia_id: 'uuid',
  agendada_por: 'uuid',
  agendada_en: 'timestamptz',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

async function errorDe(operacion: Promise<unknown>): Promise<{ code?: string; constraint?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string };
  }
}

async function rechazada(operacion: Promise<unknown>, code: string, restriccion?: string): Promise<void> {
  const error = await errorDe(operacion);
  expect(error, `debía fallar con ${code}`).toBeDefined();
  expect(error?.code, JSON.stringify(error)).toBe(code);
  if (restriccion !== undefined) expect(error?.constraint).toBe(restriccion);
}

describe('el modelo de las clases extra (criterios 1 a 3)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDe045(ctx, { rutas: false, columna: false });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  describe.each(ROLES)('una asistencia por hora, como %s', (rol) => {
    // -----------------------------------------------------------------------------------------------------------------
    // Criterio 1
    // -----------------------------------------------------------------------------------------------------------------

    /** Una asistencia del alumno el 22/03 en la hora dada. `SIN_PAGO` va con su permiso y su detalle en la misma transacción. */
    async function asistencia(a: AlumnoExtra, tipo: string, hora: string): Promise<void> {
      const llegada = enLima(LUN22, `${hora.slice(0, 2)}:05`);
      if (tipo !== 'SIN_PAGO') {
        await insertarAsistencia(
          rol,
          a.academiaId,
          filaAsistenciaValida(
            {
              alumnoId: a.alumnoId,
              matriculaId: a.matriculaId,
              claseId: esc.e.lunes.id,
              usuarioId: esc.e.secretariaA.id,
            },
            { tipo, fecha: LUN22, llegada_en: llegada, registrado_en: llegada, nivel: 'BASICO', hora_inicio: hora },
          ),
        );
        return;
      }
      const permisoId = randomUUID();
      const asistenciaId = randomUUID();
      await ejecutarTransaccion(rol, { academiaId: a.academiaId }, [
        {
          sql: `INSERT INTO permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
                VALUES ($1::uuid, $2::uuid, $3::uuid, 2027, 3, 5, 0, $4::uuid, $5::timestamptz, $5::timestamptz)
                ON CONFLICT (academia_id, alumno_id, anio, mes) DO NOTHING`,
          valores: [permisoId, a.academiaId, a.alumnoId, esc.e.adminA.id, llegada.toISOString()],
        },
        {
          sql: `INSERT INTO asistencias (id, academia_id, alumno_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por, clave_idempotencia)
                VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'BASICO'::nivel_natacion, $5::time, $6::date, $7::timestamptz, $7::timestamptz, 'QR'::metodo_asistencia, 'SIN_PAGO'::tipo_asistencia, 'PUNTUAL'::estado_llegada, $8::uuid, $9::uuid)`,
          valores: [
            asistenciaId,
            a.academiaId,
            a.alumnoId,
            esc.e.lunes.id,
            hora,
            LUN22,
            llegada.toISOString(),
            esc.e.secretariaA.id,
            randomUUID(),
          ],
        },
        {
          sql: `INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id)
                SELECT $1::uuid, $2::uuid, $3::uuid, p.id FROM permisos_sin_pago p WHERE p.academia_id = $1::uuid AND p.alumno_id = $3::uuid AND p.anio = 2027 AND p.mes = 3`,
          valores: [a.academiaId, asistenciaId, a.alumnoId],
        },
      ]);
    }

    const filasDe = async (a: AlumnoExtra) => (await leerAsistencias(A())).filter((f) => f.alumno_id === a.alumnoId);

    const COMBINACIONES = ['NORMAL', 'FUERA_HORARIO', 'SIN_PAGO'].flatMap((primera) =>
      ['NORMAL', 'FUERA_HORARIO', 'SIN_PAGO'].map((segunda) => [primera, segunda] as const),
    );

    it.each(COMBINACIONES)(
      'criterio 1: %s y %s del mismo alumno, fecha y hora: 23505 en asistencias_una_por_hora_key y queda una sola fila',
      async (primera, segunda) => {
        const a = await alumnoDeMarzo(esc);
        await asistencia(a, primera, '18:00');

        await rechazada(asistencia(a, segunda, '18:00'), '23505', POR_HORA);

        expect(await filasDe(a)).toHaveLength(1);
      },
    );

    it('criterio 1: NORMAL, FUERA_HORARIO y SIN_PAGO del mismo alumno y fecha a tres horas distintas se aceptan', async () => {
      const a = await alumnoDeMarzo(esc);

      await asistencia(a, 'NORMAL', '17:00');
      await asistencia(a, 'FUERA_HORARIO', '18:00');
      await asistencia(a, 'SIN_PAGO', '19:00');

      expect(await filasDe(a)).toHaveLength(3);
    });
  });

  describe.each(ROLES)('la tabla y la coherencia, como %s', (rol) => {
    beforeEach(exigirColumnaDeExtras);

    // -----------------------------------------------------------------------------------------------------------------
    // Criterio 2
    // -----------------------------------------------------------------------------------------------------------------

    /** Las columnas de una extra válida: jueves 25/03 en `jueves18`. */
    const filaExtra = (a: AlumnoExtra, sobre: Columnas = {}): Columnas => ({
      id: randomUUID(),
      academia_id: a.academiaId,
      matricula_id: a.matriculaId,
      alumno_id: a.alumnoId,
      clase_id: esc.jueves18.id,
      fecha: JUE25,
      estado: 'AGENDADA',
      agendada_por: esc.e.secretariaA.id,
      agendada_en: enLima(LUN22, '10:00').toISOString(),
      clave_idempotencia: randomUUID(),
      actualizado_en: enLima(LUN22, '10:00').toISOString(),
      ...sobre,
    });

    async function insertarExtraCruda(columnas: Columnas): Promise<void> {
      const nombres = Object.keys(columnas).filter((nombre) => columnas[nombre] !== undefined);
      await ejecutarComo(
        rol,
        `INSERT INTO recuperaciones_agendadas (${nombres.join(', ')}) VALUES (${nombres.map((n, i) => `$${i + 1}::${TIPOS_DE_AGENDADA[n] as string}`).join(', ')})`,
        nombres.map((nombre) => columnas[nombre]),
        { academiaId: A() },
      );
    }

    const contar = async (a: AlumnoExtra): Promise<number> => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT count(*)::int AS n FROM recuperaciones_agendadas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
        [a.academiaId, a.alumnoId],
        { academiaId: a.academiaId },
      );
      return (rows[0] as { n: number }).n;
    };

    /** Un alumno con una habilitación de la 018 (origen febrero). */
    async function conHabilitacion() {
      const a = await alumnoDeMarzo(esc);
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
      return { a, h };
    }

    it('criterio 2: una extra válida se acepta, con matricula_id y sin habilitación', async () => {
      const a = await alumnoDeMarzo(esc);

      await insertarExtraCruda(filaExtra(a));

      expect(await contar(a)).toBe(1);
    });

    it('criterio 2: con las dos columnas (matrícula y habilitación) o con ninguna, 23514 y no se escribe', async () => {
      const { a, h } = await conHabilitacion();

      await rechazada(insertarExtraCruda(filaExtra(a, { clase_recuperable_id: h.id })), '23514');
      await rechazada(insertarExtraCruda(filaExtra(a, { matricula_id: undefined })), '23514');

      expect(await contar(a)).toBe(0);
    });

    it('criterio 2: la matrícula de otro alumno, y la de otra academia, responden 23503', async () => {
      const a = await alumnoDeMarzo(esc);
      const otro = await alumnoDeMarzo(esc);
      const deB = await alumnoDeMarzo(esc, { academia: 'B' });

      await rechazada(insertarExtraCruda(filaExtra(a, { matricula_id: otro.matriculaId })), '23503');
      await rechazada(insertarExtraCruda(filaExtra(a, { matricula_id: deB.matriculaId })), '23503');

      expect(await contar(a)).toBe(0);
    });

    it('criterio 2: la matrícula debe estar VIGENTE: FINALIZADA responde 23514 por recuperaciones_agendadas_coherente', async () => {
      const a = await alumnoDeMarzo(esc);
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), a.matriculaId],
        { academiaId: A() },
      );

      await rechazada(insertarExtraCruda(filaExtra(a)), '23514', TRIGGER_AGENDADA);
    });

    it('criterio 2: la fecha está entre el inicio y el fin de la matrícula, ambos incluidos; antes o después, 23514', async () => {
      const a = await alumnoDeMarzo(esc, { fechaInicio: MAR23, creadaEn: enLima(MAR23, '08:00') });

      await rechazada(
        insertarExtraCruda(filaExtra(a, { clase_id: esc.e.martes.id, fecha: '2027-03-16' })),
        '23514',
        TRIGGER_AGENDADA,
      );
      await rechazada(insertarExtraCruda(filaExtra(a, { fecha: JUE1_ABR })), '23514', TRIGGER_AGENDADA);
      await insertarExtraCruda(filaExtra(a, { clase_id: esc.e.martes.id, fecha: MAR23 }));
      await insertarExtraCruda(filaExtra(a, { clase_id: esc.miercoles20.id, fecha: '2027-03-31' }));

      expect(await contar(a)).toBe(2);
    });

    it('criterio 2: la clase debe estar activa y ser del día de la semana de la fecha (23514)', async () => {
      const a = await alumnoDeMarzo(esc);
      // Una clase de los martes a las 16:00 desactivada, de otro entrenador.
      const inactiva = randomUUID();
      await ejecutarComo(
        'propietario',
        `INSERT INTO clases (id, academia_id, entrenador_id, nivel, dia_semana, hora_inicio, hora_fin, activo, creado_en, actualizado_en)
         SELECT $1::uuid, academia_id, entrenador_id, nivel, 2, '16:00', '17:00', false, creado_en, actualizado_en
           FROM clases WHERE academia_id = $2::uuid AND id = $3::uuid`,
        [inactiva, A(), esc.jueves18.id],
        { academiaId: A() },
      );

      await rechazada(
        insertarExtraCruda(filaExtra(a, { clase_id: inactiva, fecha: MAR23 })),
        '23514',
        TRIGGER_AGENDADA,
      );
      await rechazada(insertarExtraCruda(filaExtra(a, { fecha: MAR23 })), '23514', TRIGGER_AGENDADA);
      expect(await contar(a)).toBe(0);
    });

    it('criterio 2: único por alumno, clase y fecha entre las AGENDADA (23505); otra clase del mismo día y una nueva tras cancelar se aceptan', async () => {
      const a = await alumnoDeMarzo(esc);
      const otro = await alumnoDeMarzo(esc);
      await insertarExtraCruda(filaExtra(a));

      await rechazada(insertarExtraCruda(filaExtra(a)), '23505');
      await insertarExtraCruda(filaExtra(a, { clase_id: esc.interJueves18.id }));
      await insertarExtraCruda(filaExtra(otro));
      await ejecutarComo(
        'propietario',
        `UPDATE recuperaciones_agendadas SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = $3::uuid, cancelada_en = agendada_en,
           motivo_cancelacion = 'Se quitó para la prueba' WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND clase_id = $4::uuid`,
        [A(), a.alumnoId, esc.e.secretariaA.id, esc.jueves18.id],
        { academiaId: A() },
      );
      await insertarExtraCruda(filaExtra(a));

      expect(await contar(a)).toBe(3);
    });

    it('criterio 2: una extra y una agendada de la 018 del mismo alumno, clase y fecha chocan (23505)', async () => {
      const { a, h } = await conHabilitacion();
      await insertarExtraCruda(filaExtra(a));

      await rechazada(
        insertarExtraCruda(filaExtra(a, { matricula_id: undefined, clase_recuperable_id: h.id })),
        '23505',
      );
    });

    it('criterio 2: ni matricula_id ni clase_recuperable_id cambian después (el dueño recibe 23514; la app no tiene el privilegio)', async () => {
      const { a, h } = await conHabilitacion();
      const extra = filaExtra(a);
      await insertarExtraCruda(extra);
      const cambiar = (set: string, valores: unknown[] = []) =>
        ejecutarComo(
          rol,
          `UPDATE recuperaciones_agendadas SET ${set} WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), extra['id'], ...valores],
          { academiaId: A() },
        );
      const esperado = rol === 'app' ? '42501' : '23514';

      await rechazada(cambiar('matricula_id = NULL, clase_recuperable_id = $3::uuid', [h.id]), esperado);
      const otro = await alumnoDeMarzo(esc);
      await rechazada(cambiar('matricula_id = $3::uuid', [otro.matriculaId]), esperado);
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Criterio 3
    // -----------------------------------------------------------------------------------------------------------------

    /** Un alumno con su extra del miércoles 24/03 a las 19:00 (`miercoles19`). */
    async function conExtra() {
      const a = await alumnoDeMarzo(esc);
      const extraId = await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
      return { a, extraId };
    }
    const filaDeExtra = (a: AlumnoExtra, llegada: Date, sobre: Columnas = {}): Columnas =>
      filaAsistenciaValida(
        {
          alumnoId: a.alumnoId,
          matriculaId: a.matriculaId,
          claseId: esc.miercoles19.id,
          usuarioId: esc.e.secretariaA.id,
        },
        { tipo: 'RECUPERACION', fecha: MIE24, llegada_en: llegada, registrado_en: llegada, ...sobre },
      );
    const registrar = (columnas: Columnas) => insertarAsistencia(rol, A(), columnas);

    it.each([
      ['18:59:59.999', false],
      ['19:00:00.000', true],
      ['19:59:59.999', true],
      ['20:00:00.000', false],
    ])('criterio 3: la llegada a las %s de Lima en la extra de 19:00 a 20:00: aceptada = %s', async (hora, acepta) => {
      const { a } = await conExtra();
      const columnas = filaDeExtra(a, enLima(MIE24, hora));

      if (acepta) expect(await errorDe(registrar(columnas))).toBeUndefined();
      else await rechazada(registrar(columnas), '23514', TRIGGER_ASISTENCIA);
    });

    it('criterio 3: la ventana es la de Lima aunque la sesión de la base esté en Asia/Tokyo', async () => {
      const { a } = await conExtra();
      const otro = await conExtra();

      expect(
        await errorDe(insertarAsistenciaEnZona(rol, A(), 'Asia/Tokyo', filaDeExtra(a, enLima(MIE24, '19:59:59.999')))),
      ).toBeUndefined();
      await rechazada(
        insertarAsistenciaEnZona(rol, A(), 'Asia/Tokyo', filaDeExtra(otro.a, enLima(MIE24, '20:00'))),
        '23514',
        TRIGGER_ASISTENCIA,
      );
    });

    it('criterio 3: sin extra, con la extra cancelada, o con la extra de otro alumno, 23514', async () => {
      const sinExtra = await alumnoDeMarzo(esc);
      const cancelada = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, cancelada, esc.miercoles19.id, MIE24, { cancelada: true });
      await conExtra();
      const ajeno = await alumnoDeMarzo(esc);

      for (const a of [sinExtra, cancelada, ajeno]) {
        await rechazada(registrar(filaDeExtra(a, enLima(MIE24, '19:05'))), '23514', TRIGGER_ASISTENCIA);
      }
    });

    it('criterio 3: la matrícula de la asistencia es la de M: la de abril del mismo alumno responde 23514', async () => {
      const a = await alumnoDeMarzo(esc, { meses: 2 });
      await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);

      await rechazada(
        registrar(filaDeExtra(a, enLima(MIE24, '19:05'), { matricula_id: a.cobro.matriculaIds[1] })),
        '23514',
        TRIGGER_ASISTENCIA,
      );
    });

    it('criterio 3: la agendada se enlaza a su asistencia RECUPERACION (no a una NORMAL) y no admite una segunda asistencia', async () => {
      const { a, extraId } = await conExtra();
      const enlazar = (asistenciaId: unknown) =>
        ejecutarComo(
          rol,
          `UPDATE recuperaciones_agendadas SET asistencia_id = $3::uuid, actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), extraId, asistenciaId],
          { academiaId: A() },
        );
      const normal = filaDeExtra(a, enLima(MIE24, '18:05'), {
        tipo: 'NORMAL',
        clase_id: esc.e.miercoles.id,
      });
      await registrar(normal);

      await rechazada(enlazar(normal['id']), '23514', TRIGGER_AGENDADA);
      const primera = filaDeExtra(a, enLima(MIE24, '19:05'));
      await registrar(primera);
      await enlazar(primera['id']);
      const segunda = await errorDe(registrar(filaDeExtra(a, enLima(MIE24, '19:30'))));
      expect(['23514', '23505'], 'una extra admite una sola asistencia').toContain(segunda?.code);
    });
  });
});
