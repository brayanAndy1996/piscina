// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterio 1 y «Pruebas protegidas existentes que cambian»; D-43 punto 15, aprobada por Bryan el 26/12/2026): el único `asistencias_un_dia_key` se reemplaza por `asistencias_una_por_hora_key` sobre `(academia_id, alumno_id, fecha, hora_inicio)`: `NORMAL` con `NORMAL` o `FUERA_HORARIO` choca solo a la misma hora de inicio y a horas distintas se acepta. Lo demás no cambia.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RolPruebas } from '../../utilidades/base-datos';
import {
  ANTES,
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  indicesDe,
  POR_FILA,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { enLima } from '../../utilidades/caja';
import {
  type Columnas,
  filaAsistenciaValida,
  insertarAsistencia,
  leerAsistencias,
  type PadresDeLaAsistencia,
} from '../../utilidades/escenario-asistencia';
import { anularCierreComoDueno, sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion, vaciarRecuperacionesYCierres } from '../../utilidades/escenario-recuperaciones';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import { exigirMigracionDeUnaPorDia, insertarAsistenciaEnZona } from '../../utilidades/escenario-ronda1-017b';

// Criterio 41 (crítico, D-33, RN-16, A-1 de la ronda 1 de la 017b), la parte de la base: la migración `<marca>_recuperacion_fuera_de_una_por_dia` vuelve a crear `asistencias_un_dia_key` con el mismo nombre y las mismas
// columnas `(academia_id, alumno_id, fecha)` y el predicado `tipo NOT IN ('PARTICULAR', 'RECUPERACION')`; crea el único parcial `asistencias_una_por_recuperacion_key` sobre `(academia_id, alumno_id, clase_id, fecha)`
// `WHERE tipo = 'RECUPERACION'`; y crea el trigger `asistencias_recuperacion_coherente` (`BEFORE INSERT`, por fila, `SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`): una fila `RECUPERACION` con `clase_id`
// y sin `clase_particular_id`, de una clase que la transacción ve, exige una recuperación vigente de esa academia, `clase_id` y `fecha`, con `llegada_en` dentro de su ventana en Lima; si no, 23514 con el nombre del trigger. Las
// demás filas pasan sin juzgar. Se dispara después de `asistencias_fuera_de_cierre`, que conserva su 23514 en una ventana cerrada.
// Como app y como dueño: una `NORMAL` y una `RECUPERACION` del mismo alumno y fecha se aceptan; dos `RECUPERACION` de la misma clase y fecha, 23505 `asistencias_una_por_recuperacion_key`; dos `RECUPERACION` de dos
// recuperaciones distintas el mismo día se aceptan; `NORMAL` con `NORMAL` o con `FUERA_HORARIO`, 23505 `asistencias_un_dia_key` como hoy; una `RECUPERACION` sin recuperación de esa clase y fecha, de una recuperación de
// un cierre anulado o con `llegada_en` un milisegundo antes del inicio o justo en el fin de la ventana, 23514 `asistencias_recuperacion_coherente`; con la sesión de la base en `Asia/Tokyo` y la recuperación del sábado
// 12/12/2026 de 19:00 a 20:00, `llegada_en` `2026-12-13T00:59:59.999Z` se acepta y `01:00:00.000Z` no. `inasistencias_una_por_clase_key` no cambia (lo prueba `modelo-triggers.test.ts`, A7).
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 18:00 a 19:00 (la clase de los lunes de las 18:00 de A es la afectada) y la recuperación, el sábado 12/12 (el mismo mes, otro día de la semana)
// a las 10:00; la segunda recuperación del mismo día es la de la clase de los martes de las 18:00, cerrada el martes 8/12, el sábado 12/12 a las 12:00; cada caso parte sin cierres ni recuperaciones; (2) el catálogo
// escribe `NOT IN` como `<> ALL (ARRAY[…])`, así que el predicado se compara por los dos nombres de tipo y no por el texto exacto; (3) «una clase que la transacción ve» se prueba con una clase que no existe y con una clase
// de otra academia: la fila no se juzga y responde la llave (23503), no el trigger (23514); (4) los casos de la ventana usan un alumno por fila, porque dos `RECUPERACION` de la misma clase y fecha chocan.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const LUNES_CERRADO = '2026-12-07';
const MARTES_CERRADO = '2026-12-08';
const VIERNES = '2026-12-11';
const SABADO = '2026-12-12';

interface Padres extends PadresDeLaAsistencia {
  alumnoId: string;
}

describe('criterio 41: el catálogo de la migración de «una por día»', () => {
  beforeEach(exigirMigracionDeUnaPorDia);

  it('asistencias_una_por_hora_key (045a) tiene las columnas (academia_id, alumno_id, fecha, hora_inicio), es único y parcial: ni las PARTICULAR ni las RECUPERACION cuentan', async () => {
    const indice = (await indicesDe('asistencias')).find((i) => i.nombre === 'asistencias_una_por_hora_key');

    expect(indice, 'falta asistencias_una_por_hora_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'alumno_id', 'fecha', 'hora_inicio']);
    expect(indice?.parcial, 'el predicado excluye PARTICULAR').toMatch(/PARTICULAR/);
    expect(indice?.parcial, 'el predicado excluye RECUPERACION').toMatch(/RECUPERACION/);
  });

  it('asistencias_una_por_recuperacion_key es un único parcial sobre (academia_id, alumno_id, clase_id, fecha) donde tipo = RECUPERACION', async () => {
    const indice = (await indicesDe('asistencias')).find((i) => i.nombre === 'asistencias_una_por_recuperacion_key');

    expect(indice, 'falta asistencias_una_por_recuperacion_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'alumno_id', 'clase_id', 'fecha']);
    expect(indice?.parcial).toMatch(/tipo\s*=\s*'RECUPERACION'/);
    expect(indice?.parcial).not.toMatch(/PARTICULAR/);
  });

  it('asistencias_recuperacion_coherente es BEFORE INSERT por fila, un trigger común, habilitado para el dueño también y sin DELETE ni UPDATE', async () => {
    const trigger = (await triggersDe('asistencias')).find((t) => t.nombre === 'asistencias_recuperacion_coherente');

    expect(trigger, 'falta asistencias_recuperacion_coherente').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'INSERT').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'no es de UPDATE').toBeFalsy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion).toBe(false);
    expect(trigger!.habilitado).toBe('O');
  });

  it('su función es SECURITY INVOKER, con search_path = pg_catalog, public y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('asistencias')).find((t) => t.nombre === 'asistencias_recuperacion_coherente');

    expect(trigger, 'falta asistencias_recuperacion_coherente').toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(trigger!.configuracion ?? [], `${trigger!.funcion} fija su search_path`).toContain(
      'search_path=pg_catalog, public',
    );
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });

  it('se dispara después de asistencias_fuera_de_cierre (el orden alfabético de los BEFORE) y los demás triggers de la tabla siguen', async () => {
    const nombres = (await triggersDe('asistencias')).map((t) => t.nombre).sort();

    expect(nombres.indexOf('asistencias_fuera_de_cierre')).toBeGreaterThanOrEqual(0);
    expect(nombres.indexOf('asistencias_recuperacion_coherente')).toBeGreaterThan(
      nombres.indexOf('asistencias_fuera_de_cierre'),
    );
  });
});

describe.each(ROLES)(
  'criterio 41: «una por día», una por recuperación y la coherencia de la recuperación, como %s',
  (rol) => {
    let e: EscenarioPagos;

    beforeAll(async () => {
      e = await crearEscenarioDePagos();
    });
    beforeEach(async () => {
      await exigirMigracionDeUnaPorDia();
      // Las fechas son fijas: cada caso parte sin cierres ni recuperaciones.
      await vaciarRecuperacionesYCierres();
    });

    /** El cierre del lunes 7/12 (18:00 a 19:00) con la recuperación de la clase de los lunes el sábado 12/12 a `hora`. */
    async function recuperacionDelLunes(hora = '10:00', fecha = SABADO) {
      const cierre = await sembrarCierre({ e }, { fecha: LUNES_CERRADO, horaInicio: '18:00', horaFin: '19:00' });
      return sembrarRecuperacion({ e }, { cierreId: cierre.id, claseId: e.lunes.id, fecha, horaInicio: hora });
    }

    /** El cierre del martes 8/12 (18:00 a 19:00) con la recuperación de la clase de los martes el sábado 12/12 a `hora`. */
    async function recuperacionDelMartes(hora = '12:00') {
      const cierre = await sembrarCierre({ e }, { fecha: MARTES_CERRADO, horaInicio: '18:00', horaFin: '19:00' });
      return sembrarRecuperacion({ e }, { cierreId: cierre.id, claseId: e.martes.id, fecha: SABADO, horaInicio: hora });
    }

    async function alumno(claseIds = [e.lunes.id, e.martes.id]): Promise<Padres> {
      const nuevo = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds });
      return {
        alumnoId: nuevo.alumnoId,
        matriculaId: nuevo.matriculaId,
        claseId: claseIds[0] as string,
        usuarioId: e.secretariaA.id,
      };
    }

    const fila = (padres: PadresDeLaAsistencia, fecha: string, hora: string, sobre: Columnas = {}): Columnas =>
      filaAsistenciaValida(padres, {
        fecha,
        llegada_en: enLima(fecha, hora),
        registrado_en: enLima(fecha, hora),
        ...sobre,
      });
    const insertar = (columnas: Columnas) => insertarAsistencia(rol, e.A.id, columnas);

    async function errorDe(operacion: Promise<unknown>): Promise<{ code?: string; constraint?: string } | undefined> {
      try {
        await operacion;
        return undefined;
      } catch (error) {
        return error as { code?: string; constraint?: string };
      }
    }
    async function rechazada(operacion: Promise<unknown>, code: string, restriccion: string): Promise<void> {
      const error = await errorDe(operacion);
      expect(error, `debía fallar por ${restriccion}`).toBeDefined();
      expect([error?.code, error?.constraint]).toEqual([code, restriccion]);
    }

    describe('una NORMAL y una RECUPERACION el mismo día', () => {
      it.each([
        ['la RECUPERACION primero', ['RECUPERACION', 'NORMAL'] as const],
        ['la NORMAL primero', ['NORMAL', 'RECUPERACION'] as const],
      ])('%s: las dos filas del mismo alumno y fecha se aceptan', async (_nombre, [primera, segunda]) => {
        await recuperacionDelLunes();
        const p = await alumno();
        // La NORMAL es de la clase de los martes (sin cierre ese sábado) y la RECUPERACION, de la clase de los lunes.
        const deClase = (tipo: string, hora: string) =>
          tipo === 'RECUPERACION'
            ? fila(p, SABADO, hora, { tipo })
            : fila({ ...p, claseId: e.martes.id }, SABADO, hora, { tipo });

        await insertar(deClase(primera, primera === 'RECUPERACION' ? '10:05' : '14:05'));
        expect(
          await errorDe(insertar(deClase(segunda, segunda === 'RECUPERACION' ? '10:05' : '14:05'))),
        ).toBeUndefined();

        const filas = (await leerAsistencias(e.A.id)).filter((a) => a.alumno_id === p.alumnoId);
        expect(filas.map((a) => a.tipo).sort()).toEqual(['NORMAL', 'RECUPERACION']);
      });

      it('la NORMAL de la misma clase que la recuperación, ese mismo día, también se acepta junto a la RECUPERACION', async () => {
        await recuperacionDelLunes();
        const p = await alumno();
        await insertar(fila(p, SABADO, '10:05', { tipo: 'RECUPERACION' }));

        expect(await errorDe(insertar(fila(p, SABADO, '10:30', { tipo: 'NORMAL' })))).toBeUndefined();
      });

      it('la RECUPERACION no choca con una FUERA_HORARIO del mismo día', async () => {
        await recuperacionDelLunes();
        const p = await alumno();
        await insertar(fila({ ...p, claseId: e.martes.id }, SABADO, '14:05', { tipo: 'FUERA_HORARIO' }));

        expect(await errorDe(insertar(fila(p, SABADO, '10:05', { tipo: 'RECUPERACION' })))).toBeUndefined();
      });

      it.each(['NORMAL', 'FUERA_HORARIO'])(
        'una NORMAL y una %s del mismo alumno, fecha y hora siguen fallando con 23505, ahora en asistencias_una_por_hora_key (045a)',
        async (tipo) => {
          const p = await alumno();
          await insertar(fila(p, SABADO, '14:05', { tipo: 'NORMAL' }));

          await rechazada(
            insertar(fila({ ...p, claseId: e.martes.id }, SABADO, '14:30', { tipo })),
            '23505',
            'asistencias_una_por_hora_key',
          );
        },
      );

      it.each(['NORMAL', 'FUERA_HORARIO'])(
        'una NORMAL y una %s del mismo alumno y fecha a horas de inicio distintas se aceptan (045a, D-43 punto 15)',
        async (tipo) => {
          const p = await alumno();
          await insertar(fila(p, SABADO, '14:05', { tipo: 'NORMAL', nivel: 'BASICO', hora_inicio: '14:00' }));

          expect(
            await errorDe(
              insertar(
                fila({ ...p, claseId: e.martes.id }, SABADO, '15:05', { tipo, nivel: 'BASICO', hora_inicio: '15:00' }),
              ),
            ),
          ).toBeUndefined();
        },
      );
    });

    describe('una asistencia por recuperación y alumno (asistencias_una_por_recuperacion_key)', () => {
      it('dos RECUPERACION del mismo alumno, la misma clase y la misma fecha responden 23505 por asistencias_una_por_recuperacion_key', async () => {
        await recuperacionDelLunes();
        const p = await alumno();
        await insertar(fila(p, SABADO, '10:05', { tipo: 'RECUPERACION' }));

        await rechazada(
          insertar(fila(p, SABADO, '10:20', { tipo: 'RECUPERACION' })),
          '23505',
          'asistencias_una_por_recuperacion_key',
        );
      });

      it('dos RECUPERACION de dos recuperaciones distintas el mismo día (dos clases) se aceptan', async () => {
        await recuperacionDelLunes('10:00');
        await recuperacionDelMartes('12:00');
        const p = await alumno();

        await insertar(fila(p, SABADO, '10:05', { tipo: 'RECUPERACION' }));
        expect(
          await errorDe(insertar(fila({ ...p, claseId: e.martes.id }, SABADO, '12:05', { tipo: 'RECUPERACION' }))),
        ).toBeUndefined();

        const filas = (await leerAsistencias(e.A.id)).filter((a) => a.alumno_id === p.alumnoId);
        expect(filas.map((a) => [a.tipo, a.clase_id]).sort()).toEqual(
          [
            ['RECUPERACION', e.lunes.id],
            ['RECUPERACION', e.martes.id],
          ].sort(),
        );
      });

      it('la misma recuperación de otro alumno se acepta', async () => {
        await recuperacionDelLunes();
        const uno = await alumno();
        const otro = await alumno();
        await insertar(fila(uno, SABADO, '10:05', { tipo: 'RECUPERACION' }));

        expect(await errorDe(insertar(fila(otro, SABADO, '10:05', { tipo: 'RECUPERACION' })))).toBeUndefined();
      });
    });

    describe('asistencias_recuperacion_coherente: la RECUPERACION exige una recuperación vigente de su clase y fecha, con la llegada dentro de su ventana', () => {
      it('una RECUPERACION de una clase y fecha sin recuperación responde 23514 por asistencias_recuperacion_coherente', async () => {
        await recuperacionDelLunes();
        const p = await alumno();

        // La recuperación es de la clase de los lunes el sábado; la de los martes no tiene ninguna.
        await rechazada(
          insertar(fila({ ...p, claseId: e.martes.id }, SABADO, '10:05', { tipo: 'RECUPERACION' })),
          '23514',
          'asistencias_recuperacion_coherente',
        );
        // Y la de los lunes, en otra fecha (el domingo 13/12).
        await rechazada(
          insertar(fila(p, '2026-12-13', '10:05', { tipo: 'RECUPERACION' })),
          '23514',
          'asistencias_recuperacion_coherente',
        );
      });

      it('sin ninguna recuperación en la base, una RECUPERACION responde 23514 por asistencias_recuperacion_coherente y no se escribe', async () => {
        const p = await alumno();

        await rechazada(
          insertar(fila(p, SABADO, '10:05', { tipo: 'RECUPERACION' })),
          '23514',
          'asistencias_recuperacion_coherente',
        );
        expect((await leerAsistencias(e.A.id)).filter((a) => a.alumno_id === p.alumnoId)).toEqual([]);
      });

      it('la recuperación de un cierre anulado no vale: 23514 por asistencias_recuperacion_coherente', async () => {
        // El viernes 11/12, una fecha sin asistencias ni faltas de otros casos: un cierre cuya recuperación ya las tiene no se anula.
        const recuperacion = await recuperacionDelLunes('10:00', VIERNES);
        const p = await alumno();
        await anularCierreComoDueno(e.A.id, recuperacion.cierreId);

        await rechazada(
          insertar(fila(p, VIERNES, '10:05', { tipo: 'RECUPERACION' })),
          '23514',
          'asistencias_recuperacion_coherente',
        );
      });

      it.each([
        ['un milisegundo antes del inicio (09:59:59.999)', '2026-12-12T14:59:59.999Z', false],
        ['en el primer instante (10:00:00.000)', '2026-12-12T15:00:00.000Z', true],
        ['en la última milésima (10:59:59.999)', '2026-12-12T15:59:59.999Z', true],
        ['justo en el fin de la ventana (11:00:00.000)', '2026-12-12T16:00:00.000Z', false],
      ])('con llegada_en %s: %s', async (_nombre, llegada, acepta) => {
        await recuperacionDelLunes();
        const p = await alumno();
        const instante = new Date(llegada);
        const columnas = fila(p, SABADO, '10:00', {
          tipo: 'RECUPERACION',
          llegada_en: instante,
          registrado_en: instante,
        });

        if (acepta) expect(await errorDe(insertar(columnas))).toBeUndefined();
        else await rechazada(insertar(columnas), '23514', 'asistencias_recuperacion_coherente');
      });

      it('una fila que no es RECUPERACION no se juzga: la NORMAL de la clase de la recuperación en otra hora de ese sábado se acepta', async () => {
        await recuperacionDelLunes();
        const p = await alumno();

        expect(await errorDe(insertar(fila(p, SABADO, '16:30', { tipo: 'NORMAL' })))).toBeUndefined();
      });

      it('asistencias_fuera_de_cierre conserva su 23514 en una ventana cerrada y responde antes: la RECUPERACION del lunes 7/12 a las 18:05', async () => {
        await recuperacionDelLunes();
        const p = await alumno();

        await rechazada(
          insertar(fila(p, LUNES_CERRADO, '18:05', { tipo: 'RECUPERACION' })),
          '23514',
          'asistencias_fuera_de_cierre',
        );
      });

      it('una clase que no existe o de otra academia no se juzga: responde la llave compuesta (23503), no el trigger', async () => {
        await recuperacionDelLunes();
        const p = await alumno();

        for (const claseId of ['9d8c2f4e-1b3a-4c5d-8e7f-0a1b2c3d4e5f', e.lunesB.id]) {
          const error = await errorDe(insertar(fila({ ...p, claseId }, SABADO, '10:05', { tipo: 'RECUPERACION' })));
          expect(error?.code, `la clase ${claseId}`).toBe('23503');
        }
      });
    });

    describe('con la sesión de la base en Asia/Tokyo la ventana es la de Lima', () => {
      it('la recuperación del sábado 12/12/2026 de 19:00 a 20:00: 2026-12-13T00:59:59.999Z se acepta y 2026-12-13T01:00:00.000Z responde 23514', async () => {
        await recuperacionDelLunes('19:00');
        const dentro = await alumno();
        const fuera = await alumno();
        const aTiempo = new Date('2026-12-13T00:59:59.999Z');
        const alFin = new Date('2026-12-13T01:00:00.000Z');
        const deTokio = (p: PadresDeLaAsistencia, instante: Date) =>
          fila(p, SABADO, '19:00', { tipo: 'RECUPERACION', llegada_en: instante, registrado_en: instante });

        expect(
          await errorDe(insertarAsistenciaEnZona(rol, e.A.id, 'Asia/Tokyo', deTokio(dentro, aTiempo))),
        ).toBeUndefined();
        await rechazada(
          insertarAsistenciaEnZona(rol, e.A.id, 'Asia/Tokyo', deTokio(fuera, alFin)),
          '23514',
          'asistencias_recuperacion_coherente',
        );
      });

      it('el inicio en Lima también: 2026-12-12T23:59:59.999Z (18:59 en Lima) responde 23514 y 2026-12-13T00:00:00.000Z se acepta', async () => {
        await recuperacionDelLunes('19:00');
        const antes = await alumno();
        const alInicio = await alumno();
        const deTokio = (p: PadresDeLaAsistencia, instante: Date) =>
          fila(p, SABADO, '19:00', { tipo: 'RECUPERACION', llegada_en: instante, registrado_en: instante });

        await rechazada(
          insertarAsistenciaEnZona(rol, e.A.id, 'Asia/Tokyo', deTokio(antes, new Date('2026-12-12T23:59:59.999Z'))),
          '23514',
          'asistencias_recuperacion_coherente',
        );
        expect(
          await errorDe(
            insertarAsistenciaEnZona(
              rol,
              e.A.id,
              'Asia/Tokyo',
              deTokio(alInicio, new Date('2026-12-13T00:00:00.000Z')),
            ),
          ),
        ).toBeUndefined();
      });
    });
  },
);
