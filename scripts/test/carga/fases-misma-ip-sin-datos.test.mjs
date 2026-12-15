import { describe, expect, it } from 'vitest';

import { FASES_DE_MISMA_IP, datosProhibidos } from '../../carga/lib/informe.mjs';

// Historia 027, T11: las etiquetas de las fases van al informe, que no puede llevar IP (criterio 27 de la 026);
// con IP literales la corrida `--detras-de-proxy` terminaba con código 2 sin escribir el informe.
describe('fases de misma-ip', () => {
  for (const modo of ['directa', 'proxy']) {
    it(`las etiquetas del modo ${modo} no llevan datos prohibidos`, () => {
      for (const { fase, nombre } of FASES_DE_MISMA_IP[modo]) {
        expect({ fase, prohibidos: datosProhibidos(nombre) }).toEqual({ fase, prohibidos: [] });
      }
    });
  }
});
