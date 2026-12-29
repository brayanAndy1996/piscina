// spec: 038-cupo-por-hora (pruebas protegidas)
// El cupo por hora de las academias que siembran las E2E (criterio 16): sin fila, la hora está cerrada. Lo usan los sembrados protegidos en lugar del aforo de la
// clase. La fila queda a nombre del administrador de la academia.

interface Transaccion {
  query(sql: string, valores: unknown[]): Promise<unknown>;
}

export async function sembrarCupos(
  tx: Transaccion,
  academiaId: string,
  horas: readonly string[],
  cupo = 20,
): Promise<void> {
  await tx.query(
    `INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por)
     SELECT $1::uuid, h::time(0), $3::int, (SELECT u.id FROM usuarios u WHERE u.academia_id = $1::uuid AND u.rol = 'ADMIN' LIMIT 1)
       FROM unnest($2::text[]) AS h
     ON CONFLICT (academia_id, hora_inicio) DO NOTHING`,
    [academiaId, horas, cupo],
  );
}
