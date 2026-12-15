// El reinicio de las estadísticas de consultas del muestreo solo toca la base de carga (spec 026, criterio 25).
import { describe, expect, it } from 'vitest';
import { SQL_DE_REINICIO_DE_ESTADISTICAS } from '../../carga/lib/muestreo-pg.mjs';

describe('SQL_DE_REINICIO_DE_ESTADISTICAS', () => {
  it('limita el reinicio a la base actual: nunca pg_stat_statements_reset() sin argumentos', () => {
    expect(SQL_DE_REINICIO_DE_ESTADISTICAS).not.toMatch(/pg_stat_statements_reset\(\s*\)/);
    expect(SQL_DE_REINICIO_DE_ESTADISTICAS).toMatch(
      /pg_stat_statements_reset\(0, \(SELECT oid .*current_database\(\)\), 0\)/,
    );
  });
});
