// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 042 (recepción registra los consentimientos de quien pasa a ser menor, spec 042-edicion-datos-alumno, criterio 3, P-2; D-07): se retira `consentimientos_recepcion_solo_imagen` de la lista de CHECK y una fila de recepción `DATOS_PERSONALES` o `DESLINDE` pasa de 23514 a aceptarse (con `aceptado = false` sigue fallando). No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { columnasDe, indicesDe, llavesCompuestasDe, privilegiosDeTabla } from '../../utilidades/catalogo-evaluaciones';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { conMensajeDe014, exigirTablasDe014 } from '../../utilidades/escenario-multimedia';
import { leerConsentimientos, sembrarSolicitud, type SolicitudSembrada } from '../../utilidades/inscripciones';

// Criterio 2 (crítico, D-07, RNF-05; A3), la autorización de uso de imagen que registra recepción: la misma migración cambia `consentimientos`: `solicitud_id` admite nulo; la columna nueva `registrado_por` (`uuid`, nula) con su llave compuesta (`academia_id`, `registrado_por`) hacia `usuarios`;
// `CHECK consentimientos_origen` (exactamente uno de `solicitud_id` y `registrado_por`); `CHECK consentimientos_recepcion_solo_imagen` (`registrado_por` nulo o `tipo = 'IMAGEN'`); y un índice sobre (`academia_id`, `alumno_id`, `tipo`, `aceptado_en`). Los privilegios de la app no cambian: `SELECT` e `INSERT`
// (sigue siendo evidencia que solo se agrega). Las filas que ya existen no cambian. Como app y como dueño de las tablas: una fila sin solicitud ni `registrado_por`, o con los dos, falla con 23514; una de recepción con un tipo distinto de `IMAGEN` falla con 23514; un `registrado_por` de otra academia falla con 23503;
// `UPDATE` y `DELETE` como app fallan con 42501. Una fila de recepción válida (sin solicitud, con `registrado_por` y tipo `IMAGEN`) se acepta, y una de la inscripción (con solicitud y sin `registrado_por`) también.
// Lecturas estrictas elegidas: los dos `CHECK` se exigen por su nombre; el índice se exige por sus cuatro columnas en ese orden (cualquier nombre); «los privilegios no cambian» es que la app sigue con `SELECT` e `INSERT` de tabla entera y sin `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` ni `TRIGGER`; las filas existentes
// se comprueban con las de una inscripción sembrada (siguen con su solicitud y sin `registrado_por`).

const ROLES = ['propietario', 'app'] as const;
const AHORA = new Date('2026-11-15T15:00:00.000Z');

describe('criterio 2: el modelo de consentimientos después de la migración', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 2: consentimientos.solicitud_id admite nulo y registrado_por es una columna uuid nula', async () => {
    const columnas = await columnasDe('consentimientos');

    expect(columnas.get('solicitud_id')?.obligatoria, 'solicitud_id admite nulo').toBe(false);
    expect(columnas.get('registrado_por')?.tipo).toBe('uuid');
    expect(columnas.get('registrado_por')?.obligatoria, 'registrado_por admite nulo').toBe(false);
  });

  it('criterio 2: registrado_por tiene su llave compuesta (academia_id, registrado_por) hacia usuarios(academia_id, id), sin cascada, junto a las que ya había', async () => {
    expect(await llavesCompuestasDe('consentimientos')).toEqual([
      'academia_id,alumno_id->alumnos(academia_id,id)',
      'academia_id,registrado_por->usuarios(academia_id,id)',
      'academia_id,solicitud_id->solicitudes_inscripcion(academia_id,id)',
    ]);
  });

  it.each(['consentimientos_origen'])('criterio 2: existe el CHECK %s', async (nombre) => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
           FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.consentimientos'::regclass AND c.contype = 'c' AND c.conname = $1`,
      [nombre],
    );

    expect(rows, `falta el CHECK ${nombre}`).toHaveLength(1);
    expect((rows[0] as { definicion: string }).definicion).toMatch(/registrado_por/);
  });

  it('criterio 2: hay un índice sobre (academia_id, alumno_id, tipo, aceptado_en) para buscar el consentimiento vigente', async () => {
    const indices = (await indicesDe('consentimientos')).map((indice) => indice.columnas.join(','));

    expect(indices).toContain('academia_id,alumno_id,tipo,aceptado_en');
  });

  it('criterio 2: los privilegios de la app no cambian: SELECT e INSERT de tabla entera, y nada más', async () => {
    expect(await privilegiosDeTabla('consentimientos')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });
});

describe.each(ROLES)('criterio 2: CHECK, llaves y privilegios de consentimientos, como %s', (rol: RolPruebas) => {
  let e: EscenarioPagos;
  let alumnoA: SolicitudSembrada;
  let alumnoB: SolicitudSembrada;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(async () => {
    alumnoA = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    alumnoB = await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });
    await exigirTablasDe014();
  });

  interface Datos {
    solicitudId: string | null;
    registradoPor: string | null;
    tipo: string;
    aceptado?: boolean;
  }

  /** Inserta una fila de `consentimientos` de A con exactamente estos valores de origen y tipo. */
  function insertar(alumnoId: string, datos: Datos, academiaId: string = e.A.id): Promise<unknown> {
    return conMensajeDe014(() =>
      ejecutarComo(
        rol,
        `INSERT INTO consentimientos (id, academia_id, alumno_id, solicitud_id, registrado_por, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::tipo_consentimiento, 'v1-prueba', $7::timestamptz, '203.0.113.7'::inet,
                 'TITULAR'::otorgante_consentimiento, $8::boolean)`,
        [
          randomUUID(),
          academiaId,
          alumnoId,
          datos.solicitudId,
          datos.registradoPor,
          datos.tipo,
          AHORA,
          datos.aceptado ?? true,
        ],
        { academiaId },
      ),
    );
  }

  const conteo = async (): Promise<number> => (await leerConsentimientos(e.A.id)).length;

  describe('el control: las dos formas válidas se aceptan', () => {
    it('criterio 2: una fila de recepción (sin solicitud, con registrado_por y tipo IMAGEN) se acepta', async () => {
      const antes = await conteo();

      await insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: e.secretariaA.id, tipo: 'IMAGEN' });

      expect(await conteo()).toBe(antes + 1);
    });

    it('criterio 2: una fila de la inscripción (con solicitud y sin registrado_por) se acepta, de cualquier tipo', async () => {
      const antes = await conteo();

      await insertar(alumnoA.alumnoId, { solicitudId: alumnoA.solicitudId, registradoPor: null, tipo: 'IMAGEN' });
      await insertar(alumnoA.alumnoId, { solicitudId: alumnoA.solicitudId, registradoPor: null, tipo: 'DESLINDE' });

      expect(await conteo()).toBe(antes + 2);
    });
  });

  describe('los CHECK', () => {
    it('criterio 2: una fila sin solicitud y sin registrado_por falla con 23514', async () => {
      const antes = await conteo();

      await expect(
        insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: null, tipo: 'IMAGEN' }),
      ).rejects.toMatchObject({ code: '23514' });

      expect(await conteo()).toBe(antes);
    });

    it('criterio 2: una fila con solicitud y con registrado_por a la vez falla con 23514', async () => {
      const antes = await conteo();

      await expect(
        insertar(alumnoA.alumnoId, {
          solicitudId: alumnoA.solicitudId,
          registradoPor: e.secretariaA.id,
          tipo: 'IMAGEN',
        }),
      ).rejects.toMatchObject({ code: '23514' });

      expect(await conteo()).toBe(antes);
    });

    it.each(['DATOS_PERSONALES', 'DESLINDE'])(
      'criterio 2 (042): una fila de recepción de tipo %s se acepta, y con aceptado = false falla con 23514',
      async (tipo) => {
        const antes = await conteo();

        await insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: e.secretariaA.id, tipo });

        expect(await conteo()).toBe(antes + 1);
        await expect(
          insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: e.secretariaA.id, tipo, aceptado: false }),
        ).rejects.toMatchObject({ code: '23514' });

        expect(await conteo()).toBe(antes + 1);
      },
    );
  });

  describe('las llaves y los privilegios', () => {
    it('criterio 2: un registrado_por de otra academia falla con 23503', async () => {
      const antes = await conteo();

      await expect(
        insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: e.secretariaB.id, tipo: 'IMAGEN' }),
      ).rejects.toMatchObject({ code: '23503' });

      expect(await conteo()).toBe(antes);
    });

    it('criterio 2: un alumno de otra academia en la fila de recepción falla con 23503', async () => {
      await expect(
        insertar(alumnoB.alumnoId, { solicitudId: null, registradoPor: e.secretariaA.id, tipo: 'IMAGEN' }),
      ).rejects.toMatchObject({ code: '23503' });
    });

    it('criterio 2: las filas que ya existían no cambian: las de la inscripción siguen con su solicitud y sin registrado_por', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT solicitud_id, registrado_por FROM consentimientos WHERE academia_id = $1::uuid AND alumno_id = $2::uuid',
        [e.A.id, alumnoA.alumnoId],
        { academiaId: e.A.id },
      );

      expect(rows.length).toBeGreaterThanOrEqual(2);
      for (const fila of rows as { solicitud_id: string | null; registrado_por: string | null }[]) {
        expect(fila.solicitud_id).toBe(alumnoA.solicitudId);
        expect(fila.registrado_por).toBeNull();
      }
    });
  });

  if (rol === 'app') {
    describe('es evidencia que solo se agrega', () => {
      it('criterio 2: UPDATE y DELETE como app fallan con 42501, también sobre una fila de recepción', async () => {
        await insertar(alumnoA.alumnoId, { solicitudId: null, registradoPor: e.secretariaA.id, tipo: 'IMAGEN' });

        await expect(
          ejecutarComo(
            'app',
            "UPDATE consentimientos SET aceptado = false WHERE alumno_id = $1::uuid AND tipo = 'IMAGEN'",
            [alumnoA.alumnoId],
            {
              academiaId: e.A.id,
            },
          ),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          ejecutarComo('app', 'DELETE FROM consentimientos WHERE alumno_id = $1::uuid', [alumnoA.alumnoId], {
            academiaId: e.A.id,
          }),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          ejecutarComo(
            'app',
            'UPDATE consentimientos SET registrado_por = NULL WHERE alumno_id = $1::uuid',
            [alumnoA.alumnoId],
            {
              academiaId: e.A.id,
            },
          ),
        ).rejects.toMatchObject({ code: '42501' });
      });
    });
  }
});
