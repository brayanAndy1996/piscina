// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
import { expect, test } from '@playwright/test';
import pg from 'pg';
import { sembrarPanelDelEntrenador } from '../utilidades/sembrar-entrenador';

// El sembrador de la E2E del entrenador (012) tiene una rama para el día 1 del mes, que la E2E del navegador solo recorre ese día: aquí se prueba con
// una fecha de hoy fingida, sin navegador, contra la base de pruebas. El reloj del servidor no importa: el sembrador solo escribe por SQL.

interface FilaSembrada {
  alumno_dni: string;
  clase_entrenador: string;
  matricula_anio_mes: string;
  matricula_estado: string;
  asistencia_mes: string | null;
}

async function leerLoSembrado(nombreCorto: string): Promise<FilaSembrada[]> {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS.');
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM academias WHERE nombre_corto = $1',
      [nombreCorto],
    );
    const id = academia.rows[0]?.id;
    if (!id) throw new Error('No se sembró la academia.');
    await cliente.query("SELECT set_config('app.academia_id', $1, true)", [id]);
    // Filtro explícito por academia en cada tabla: en la CI el dueño de la base es superusuario y no pasa por RLS.
    const { rows } = await cliente.query<FilaSembrada>(
      `SELECT al.dni AS alumno_dni,
              u.nombres AS clase_entrenador,
              to_char(make_date(m.anio::int, m.mes::int, 1), 'YYYY-MM') AS matricula_anio_mes,
              m.estado::text AS matricula_estado,
              to_char(a.fecha, 'YYYY-MM') AS asistencia_mes
         FROM alumnos al
         JOIN matriculas m ON m.academia_id = al.academia_id AND m.alumno_id = al.id
         JOIN horarios_con_clase mc ON mc.academia_id = m.academia_id AND mc.matricula_id = m.id
         JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id
         JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
         LEFT JOIN asistencias a ON a.academia_id = m.academia_id AND a.matricula_id = m.id AND a.clase_id = c.id
        WHERE al.academia_id = $1::uuid
        ORDER BY al.dni, matricula_anio_mes, u.nombres`,
      [id],
    );
    await cliente.query('ROLLBACK');
    return rows;
  } finally {
    await cliente.end().catch(() => undefined);
  }
}

for (const [hoy, mesEnCurso, mesAnterior] of [
  ['2026-12-01', '2026-12', '2026-11'],
  ['2027-01-01', '2027-01', '2026-12'],
  ['2026-11-28', '2026-11', null],
] as const) {
  test(`siembra bien con hoy = ${hoy}${mesAnterior ? ' (día 1: la asistencia va en el mes anterior)' : ''}`, async () => {
    const datos = await sembrarPanelDelEntrenador(hoy);
    expect(datos.mesEnCurso).toBe(mesEnCurso);
    expect(datos.mesDeLaAsistencia).toBe(mesAnterior ?? mesEnCurso);

    const filas = await leerLoSembrado(datos.nombreCorto);
    const deAlumno = (dni: string) =>
      filas
        .filter((f) => f.alumno_dni === dni)
        .map(({ clase_entrenador, matricula_anio_mes, matricula_estado, asistencia_mes }) => ({
          clase_entrenador,
          matricula_anio_mes,
          matricula_estado,
          asistencia_mes,
        }));

    // Valentina: c1 y c2 de Ernesto en el mes en curso (VIGENTE); la asistencia, en c2 del mes que dice el sembrador.
    const esperadaDeValentina = [
      ...(mesAnterior
        ? [
            {
              clase_entrenador: 'Ernesto',
              matricula_anio_mes: mesAnterior,
              matricula_estado: 'FINALIZADA',
              asistencia_mes: mesAnterior,
            },
          ]
        : []),
      ...[0, 1].map(() => ({
        clase_entrenador: 'Ernesto',
        matricula_anio_mes: mesEnCurso,
        matricula_estado: 'VIGENTE',
        asistencia_mes: null as string | null,
      })),
    ];
    if (!mesAnterior) {
      // Sin día 1, la asistencia cuelga de la matrícula del mes en curso y de su clase c2: una de las dos filas la lleva.
      esperadaDeValentina[0] = { ...esperadaDeValentina[0]!, asistencia_mes: mesEnCurso };
    }
    expect(
      deAlumno(datos.alumnoConAlergia.dni).sort((a, b) =>
        String(b.asistencia_mes).localeCompare(String(a.asistencia_mes)),
      ),
    ).toEqual(esperadaDeValentina.sort((a, b) => String(b.asistencia_mes).localeCompare(String(a.asistencia_mes))));
    expect(deAlumno(datos.alumnoSinAviso.dni)).toEqual([
      {
        clase_entrenador: 'Ernesto',
        matricula_anio_mes: mesEnCurso,
        matricula_estado: 'VIGENTE',
        asistencia_mes: null,
      },
    ]);
    expect(deAlumno(datos.alumnoAjeno.dni)).toEqual([
      {
        clase_entrenador: 'Beatriz',
        matricula_anio_mes: mesEnCurso,
        matricula_estado: 'VIGENTE',
        asistencia_mes: null,
      },
    ]);
  });
}
