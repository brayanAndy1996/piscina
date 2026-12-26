// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): cada matrícula sembrada lleva su cobro de un mes. No cambia lo que se comprueba.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sqlMatriculasConCobro } from '../../utilidades/cobros-sql';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type EscenarioDeAsistencia, prepararEscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { NOVIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { camposConError } from '../../utilidades/escenario-panel';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { idsDeLaLista, listaDe, pedirLista } from '../../utilidades/lista-alumnos';

// Pruebas no protegidas de la 025b, criterio 27 (filtros con la clase): con `claseId` siguen valiendo `texto`, `estado`, `nivel`, `conFoto`, `mensualidad` y la paginación, con el mismo orden; un `CLIENTE` solo pasa si no hay filtro
// de `estado` ni de `mensualidad` (y sí pasa `texto`, `nivel` y `conFoto`); `mes` sin `claseId`, o con otro valor, responde 400 con el campo `mes`; un `claseId` que no es UUID, 400 con el campo `claseId`. El reloj está en el 11/11/2026
// a las 10:00 de Lima (M = 2026-11) y la clase es el lunes BASICO de 18:00 a 19:00 de A.

describe('criterio 27: los filtros de la lista valen también con la clase', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  const personas: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDeAsistencia(ctx);
    ctx.reloj.fijar(AHORA_007);
    const { e } = esc;
    const C = e.lunes.id;
    const A = e.A.id;
    const alumno = async (
      clave: string,
      apellidos: string,
      nombres: string,
      estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO',
      sobre: { nivel?: string; foto?: boolean } = {},
    ) => {
      const sembrado = await sembrarAlumno(esc, {
        estado,
        matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
        claseIds: [C],
        nombres,
        apellidos,
      });
      if (sobre.nivel !== undefined || sobre.foto === true) {
        await ejecutarComo(
          'propietario',
          `UPDATE alumnos SET nivel = COALESCE($3, nivel::text)::nivel_natacion, foto_clave = CASE WHEN $4::boolean THEN 'fotos/prueba.jpg' ELSE foto_clave END
            WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A, sembrado.alumnoId, sobre.nivel ?? null, sobre.foto === true],
          { academiaId: A },
        );
      }
      personas[clave] = sembrado.alumnoId;
    };
    await alumno('ana', 'AlfaZq', 'Ana', 'ALUMNO_ACTIVO');
    await alumno('beto', 'BravoZq', 'Beto', 'ALUMNO_ACTIVO', { nivel: 'INTERMEDIO', foto: true });
    await alumno('carla', 'CharlieZq', 'Carla', 'INACTIVO');
    await alumno('dario', 'DeltaZq', 'Dario', 'ALUMNO_VENCIDO');
    personas['cliente'] = (
      await sembrarSolicitud(A, {
        planId: e.plan.id,
        claseIds: [C],
        ahora: AHORA_007,
        mes: NOVIEMBRE,
        nivel: 'BASICO',
        nombres: 'Eva',
        apellidos: 'EchoZq',
      })
    ).alumnoId;
    personas['yape'] = (
      await sembrarEnVerificacion(e, {
        claseIds: [C],
        ahora: AHORA_007,
        mes: NOVIEMBRE,
        nivel: 'INTERMEDIO',
        nombres: 'Fabio',
        apellidos: 'FoxtrotZq',
      })
    ).alumnoId;
    // Alguien que no está en la clase: nunca sale con la clase, aunque cumpla el filtro.
    await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.miercoles.id],
      nombres: 'Gina',
      apellidos: 'AlfaFueraZq',
    });
  }, 180_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (cuerpo: unknown, cookie: string = esc.cookies.secretaria) => pedirLista(ctx.app, cookie, cuerpo);
  const ids = (...claves: string[]): string[] => claves.map((clave) => personas[clave] as string);
  const salen = async (filtros: Record<string, unknown>) =>
    idsDeLaLista(await pedir({ claseId: esc.e.lunes.id, ...filtros }));

  it('sin filtros salen los seis de la clase, por apellidos, y nadie más (control)', async () => {
    expect(await salen({})).toEqual(ids('ana', 'beto', 'carla', 'dario', 'cliente', 'yape'));
  });

  it('texto: por nombre (sin tildes ni mayúsculas) y por apellido, solo dentro de la clase; el cliente también se encuentra', async () => {
    expect(await salen({ texto: 'bravo' })).toEqual(ids('beto'));
    expect(await salen({ texto: 'EVA echo' })).toEqual(ids('cliente'));
    expect(await salen({ texto: 'alfa' }), 'AlfaFueraZq no es de la clase').toEqual(ids('ana'));
    expect(await salen({ texto: 'zzzz' })).toEqual([]);
  });

  it('estado: solo alumnos; el cliente (y el Yape en verificación) no pasa con ningún estado', async () => {
    expect(await salen({ estado: 'ALUMNO_ACTIVO' })).toEqual(ids('ana', 'beto'));
    expect(await salen({ estado: 'ALUMNO_VENCIDO' })).toEqual(ids('dario'));
    expect(await salen({ estado: 'INACTIVO' })).toEqual(ids('carla'));
  });

  it('nivel y conFoto: el cliente sí pasa', async () => {
    expect(await salen({ nivel: 'INTERMEDIO' })).toEqual(ids('beto', 'yape'));
    expect(await salen({ nivel: 'BASICO' })).toEqual(ids('ana', 'carla', 'dario', 'cliente'));
    expect(await salen({ conFoto: true })).toEqual(ids('beto'));
    expect(await salen({ conFoto: false })).toEqual(ids('ana', 'carla', 'dario', 'cliente', 'yape'));
  });

  it('mensualidad: el cliente no pasa ni con SIN_MENSUALIDAD; el inactivo sí es «sin mensualidad»', async () => {
    expect(await salen({ mensualidad: 'AL_DIA' })).toEqual(ids('ana', 'beto', 'dario'));
    expect(await salen({ mensualidad: 'SIN_MENSUALIDAD' })).toEqual(ids('carla'));
    expect(await salen({ mensualidad: 'VENCIDO' })).toEqual([]);
    expect(await salen({ mensualidad: 'PENDIENTE_VERIFICACION' })).toEqual([]);
  });

  it('los filtros se combinan con la clase y el total cuenta solo los que cumplen todos', async () => {
    const respuesta = await pedir({
      claseId: esc.e.lunes.id,
      nivel: 'BASICO',
      conFoto: false,
      estado: 'ALUMNO_ACTIVO',
      texto: 'alfa',
    });

    expect(idsDeLaLista(respuesta)).toEqual(ids('ana'));
    expect(listaDe(respuesta).total).toBe(1);
    expect(listaDe(respuesta).clase).toMatchObject({ id: esc.e.lunes.id });
  });

  it('la paginación: 55 personas en una clase salen 50 y 5, con el mismo orden por apellidos y sin repetirse; más allá de la última, vacía', async () => {
    const A = esc.e.A.id;
    const clase = esc.martes08.id;
    await ejecutarComo(
      'propietario',
      `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, '6' || lpad(n::text, 7, '0'), 'Nombre' || n, 'Pagina' || lpad(n::text, 3, '0'), DATE '2000-01-15', '987654321',
              'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, $2, $2
         FROM generate_series(1, 55) AS n`,
      [A, new Date('2026-11-11T15:00:00.000Z')],
      { academiaId: A },
    );
    await ejecutarComo(
      'propietario',
      (() => {
        const conCobro = sqlMatriculasConCobro(
          `SELECT gen_random_uuid() AS id, a.academia_id, a.id AS alumno_id, $2::uuid AS plan_id, NULL::uuid AS solicitud_id, 2026 AS anio,
                  11 AS mes, DATE '2026-11-01' AS fecha_inicio, DATE '2026-11-30' AS fecha_fin, 12 AS clases_totales, 0 AS clases_usadas,
                  120.00::numeric AS precio_plan, 120.00::numeric AS monto_calculado, 'VIGENTE'::estado_matricula AS estado,
                  NULL::timestamptz AS reserva_vence_en, $3::timestamptz AS creado_en, $3::timestamptz AS actualizado_en
             FROM alumnos a WHERE a.academia_id = $1::uuid AND a.apellidos LIKE 'Pagina%'`,
        );
        return `WITH ${conCobro.ctes} ${conCobro.insertar}`;
      })(),
      [A, esc.e.plan.id, new Date('2026-11-11T15:00:00.000Z')],
      { academiaId: A },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       SELECT m.academia_id, m.id, c.dia_semana, c.hora_inicio, c.nivel
         FROM matriculas m JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
         JOIN clases c ON c.academia_id = m.academia_id AND c.id = $2::uuid
        WHERE m.academia_id = $1::uuid AND a.apellidos LIKE 'Pagina%'`,
      [A, clase],
      { academiaId: A },
    );

    const primera = listaDe(await pedir({ claseId: clase }));
    const segunda = listaDe(await pedir({ claseId: clase, pagina: 2 }));
    const tercera = listaDe(await pedir({ claseId: clase, pagina: 3 }));

    expect([primera.total, primera.alumnos.length, segunda.alumnos.length, tercera.alumnos.length]).toEqual([
      55, 50, 5, 0,
    ]);
    expect([segunda.total, tercera.total, tercera.pagina]).toEqual([55, 55, 3]);
    const apellidos = [...primera.alumnos, ...segunda.alumnos].map((fila) => fila.apellidos);
    expect(apellidos).toEqual([...apellidos].sort());
    expect(new Set(apellidos).size).toBe(55);
  });

  it('mes sin claseId, o con otro valor, es 400 con el campo mes; un claseId que no es UUID, 400 con el campo claseId', async () => {
    for (const cuerpo of [
      { mes: 'SIGUIENTE' },
      { mes: 'EN_CURSO', texto: 'ana' },
      { claseId: esc.e.lunes.id, mes: 'PROXIMO' },
      { claseId: esc.e.lunes.id, mes: 'siguiente' },
      { claseId: esc.e.lunes.id, mes: null },
      { claseId: esc.e.lunes.id, mes: 12 },
    ]) {
      const respuesta = await pedir(cuerpo);

      expect(respuesta.status, JSON.stringify(cuerpo)).toBe(400);
      expect(camposConError(respuesta), JSON.stringify(cuerpo)).toContain('mes');
    }
    for (const claseId of ['no-es-un-uuid', '', 123, null, ['a']]) {
      const respuesta = await pedir({ claseId });

      expect(respuesta.status, JSON.stringify(claseId)).toBe(400);
      expect(camposConError(respuesta), JSON.stringify(claseId)).toContain('claseId');
    }
    const extra = await pedir({ claseId: esc.e.lunes.id, claseIds: [esc.e.lunes.id] });
    expect(extra.status).toBe(400);
  });
});
