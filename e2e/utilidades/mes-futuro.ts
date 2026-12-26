import { sqlMatriculaConCobro } from './cobros';
import { conLaAcademia } from './sembrar-evaluaciones';

// Spec 043a, criterio 21: una cuenta con solo meses viejos pagados queda bloqueada desde el día 16. Las E2E que entran al panel del alumno con una siembra
// así le suman un mes futuro pagado, para que no dependan del día en que corren.

/**
 * Paga al alumno, por SQL, un mes que empieza `mesesDespues` meses después del mes en curso de Lima, con el plan y el horario de su matrícula más
 * reciente. Por omisión, dos: nunca es el mes de «mañana», que algunas pruebas dan por libre.
 */
export async function pagarUnMesFuturo(academiaId: string, alumnoId: string, mesesDespues = 2): Promise<void> {
  const [anioDeHoy = 0, mesDeHoy = 1] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })
    .format(new Date())
    .split('-')
    .map(Number);
  const indice = anioDeHoy * 12 + (mesDeHoy - 1) + mesesDespues;
  const anio = Math.floor(indice / 12);
  const mes = (indice % 12) + 1;
  const primerDia = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const ultimoDia = `${anio}-${String(mes).padStart(2, '0')}-${new Date(Date.UTC(anio, mes, 0)).getUTCDate()}`;

  await conLaAcademia(academiaId, async (tx) => {
    const origen = await tx.query<{ id: string; plan_id: string; clases_totales: number }>(
      `SELECT id::text AS id, plan_id::text AS plan_id, clases_totales FROM matriculas
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY anio DESC, mes DESC LIMIT 1`,
      [academiaId, alumnoId],
    );
    const anterior = origen.rows[0];
    if (!anterior) throw new Error('El alumno no tiene ninguna matrícula de la que copiar el plan y el horario.');
    const nueva = await tx.query<{ id: string }>(
      sqlMatriculaConCobro({
        academia: '$1',
        alumno: '$2',
        plan: '$3',
        anio: '$4',
        mes: '$5',
        inicio: '$6',
        fin: '$7',
        clasesTotales: '$8',
        clasesUsadas: '0',
        monto: '80.00',
        estado: "'VIGENTE'",
      }),
      [academiaId, alumnoId, anterior.plan_id, anio, mes, primerDia, ultimoDia, anterior.clases_totales],
    );
    await tx.query(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       SELECT academia_id, $3::uuid, dia_semana, hora_inicio, nivel FROM matricula_horarios
        WHERE academia_id = $1::uuid AND matricula_id = $2::uuid`,
      [academiaId, anterior.id, nueva.rows[0]?.id],
    );
  });
}
