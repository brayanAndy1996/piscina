// Las rutas que k6 pasa a `open()` van con `/`, también las de Windows (spec 026, criterio 22).
import { describe, expect, it } from 'vitest';
import { rutaParaOpen } from '../../carga/k6/lib/ruta.js';

describe('rutaParaOpen', () => {
  it('convierte las barras invertidas de Windows y deja intactas las demás', () => {
    expect(rutaParaOpen('C:\\Users\\yo\\piscina\\resultados-carga\\estado\\manifiesto.json')).toBe(
      'C:/Users/yo/piscina/resultados-carga/estado/manifiesto.json',
    );
    expect(rutaParaOpen('/home/yo/manifiesto.json')).toBe('/home/yo/manifiesto.json');
    expect(rutaParaOpen('../../metas.json')).toBe('../../metas.json');
  });
});
