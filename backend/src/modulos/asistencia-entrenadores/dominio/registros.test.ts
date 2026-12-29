import { describe, expect, it } from 'vitest';
import { tramosDeFechas } from './registros';

describe('tramosDeFechas (035b, R1-1)', () => {
  it('parte el rango en tramos seguidos que lo cubren entero, sin solaparse, también a través del año y de febrero', () => {
    expect(tramosDeFechas('2027-12-15', '2028-03-01', 31)).toEqual([
      { desde: '2027-12-15', hasta: '2028-01-14' },
      { desde: '2028-01-15', hasta: '2028-02-14' },
      { desde: '2028-02-15', hasta: '2028-03-01' },
    ]);
  });

  it('un solo día y un múltiplo exacto', () => {
    expect(tramosDeFechas('2027-03-08', '2027-03-08', 31)).toEqual([{ desde: '2027-03-08', hasta: '2027-03-08' }]);
    expect(tramosDeFechas('2027-03-01', '2027-03-04', 2)).toEqual([
      { desde: '2027-03-01', hasta: '2027-03-02' },
      { desde: '2027-03-03', hasta: '2027-03-04' },
    ]);
  });
});
