// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterio 3 e «Impacto en especificaciones anteriores», 037): `tipoSangre` sale de la ficha del entrenador, así que sus casos quedan solo en la del personal y para el entrenador se comprueba que no llega).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  fichaDelPersonalDe,
  prepararEscenarioDelEntrenador,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { pedirCrudo } from '../../utilidades/escenario-panel';

// Lote 037a, criterios 4.4 y 4.9 (crítico, datos médicos y de menores): la ficha del personal trae `tipoSangre: null` cuando no se indicó, y `NO_SABE` cuando se
// respondió «No sé»; la del entrenador, desde la 041a, no lleva el tipo de sangre. Las dos respuestas cumplen su contrato.

describe('lote 037a: las fichas con el tipo de sangre sin indicar', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    alumnoId = (await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Lía', dni: '45000001' })).alumnoId;
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Deja la ficha como la escribe la API cuando no se indica el tipo de sangre. Sin la migración, falla diciendo qué falta. */
  async function fijarTipoDeSangre(tipo: string | null, todoVacio = false): Promise<void> {
    const vaciar = todoVacio
      ? `, enfermedades = NULL, alergias = NULL, medicamentos = NULL, seguro = NULL,
         contacto_emergencia_nombre = NULL, contacto_emergencia_telefono = NULL`
      : '';
    try {
      const resultado = await ejecutarComo(
        'propietario',
        `UPDATE fichas_medicas SET tipo_sangre = $3::tipo_sangre${vaciar} WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
        [esc.e.A.id, alumnoId, tipo],
        { academiaId: esc.e.A.id },
      );
      expect(resultado.rowCount).toBe(1);
    } catch (error) {
      if ((error as { code?: string }).code === '23502') {
        throw new Error('Falta la funcionalidad del lote 037a: fichas_medicas.tipo_sangre todavía no admite NULL.', {
          cause: error,
        });
      }
      throw error;
    }
  }

  const esquema = async (nombre: 'fichaDelEntrenadorSchema' | 'fichaDelPersonalSchema') =>
    (await import('@aquagestion/contratos'))[nombre];

  const delEntrenador = async () => {
    const respuesta = await pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumnoId), { cookie: sesiones.e1 });
    const ficha = fichaDelEntrenadorDe(respuesta);
    const leida = (await esquema('fichaDelEntrenadorSchema')).safeParse(ficha);
    expect(leida.success, `la ficha del entrenador no cumple su contrato: ${String(leida.error)}`).toBe(true);
    return ficha;
  };
  const delPersonal = async (cookie: string) => {
    const respuesta = await pedirCrudo(ctx.app, 'GET', rutaFichaDelPersonal(alumnoId), { cookie });
    const ficha = fichaDelPersonalDe(respuesta);
    const leida = (await esquema('fichaDelPersonalSchema')).safeParse(ficha);
    expect(leida.success, `la ficha del personal no cumple su contrato: ${String(leida.error)}`).toBe(true);
    return ficha;
  };

  it('041a: la ficha del entrenador ya no lleva `tipoSangre`, tampoco cuando no se indicó', async () => {
    await fijarTipoDeSangre(null);

    const { fichaMedica } = await delEntrenador();
    expect(fichaMedica).not.toBeNull();
    expect(fichaMedica).not.toHaveProperty('tipoSangre');
  });

  it.each(['secretaria', 'admin'] as const)(
    '4.4 y 4.9: la ficha del personal (%s) trae `tipoSangre: null`',
    async (rol) => {
      await fijarTipoDeSangre(null);

      expect((await delPersonal(sesiones[rol])).fichaMedica).toHaveProperty('tipoSangre', null);
    },
  );

  it('4.4: con la ficha saltada (todo en NULL), `fichaMedica` sigue siendo un objeto, con todos los datos que le tocan a cada uno en null', async () => {
    await fijarTipoDeSangre(null, true);
    const vacia = {
      tipoSangre: null,
      alergias: null,
      enfermedades: null,
      medicamentos: null,
      seguro: null,
      contactoEmergencia: null,
    };

    expect((await delEntrenador()).fichaMedica).toEqual({ alergias: null, enfermedades: null, medicamentos: null });
    expect((await delPersonal(sesiones.secretaria)).fichaMedica).toEqual(vacia);
  });

  it('4.4 (041a): `NO_SABE` sigue llegando como `NO_SABE` en la ficha del personal y no sale en la del entrenador', async () => {
    await fijarTipoDeSangre('NO_SABE');

    expect(JSON.stringify(await delEntrenador())).not.toContain('NO_SABE');
    expect((await delPersonal(sesiones.secretaria)).fichaMedica).toHaveProperty('tipoSangre', 'NO_SABE');
  });
});
