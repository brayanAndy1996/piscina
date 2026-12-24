import { describe, expect, it } from 'vitest';
import { periodoDeMeses } from '@aquagestion/contratos';
import {
  diaDeLaSemanaDeFecha,
  diaDeLaSemanaEnLima,
  diaIsoDeAbreviatura,
  formatearFecha,
  formatearFechaCalendario,
  formatearFechaHora,
  formatearHora,
  formatearDiaYMes,
  formatearMes,
  formatearPeriodo,
  formatearPeriodoDeInscripcion,
  formatearPeriodoDesde,
  hoyEnLima,
  mesActualEnLima,
  mesAnterior,
  mesSiguiente,
  nombreDelMes,
  rotuloDeMeses,
  ultimoDiaDelMes,
} from './fechas';

describe('fechas en America/Lima', () => {
  it('formatea la fecha con dd/MM/yyyy', () => {
    expect(formatearFecha('2026-11-12T03:00:00.000Z')).toBe('11/11/2026');
  });

  it('formatea solo la hora con HH:mm de 24 horas', () => {
    expect(formatearHora('2026-11-12T03:05:00.000Z')).toBe('22:05');
    // Medianoche en Lima (05:00 UTC): "00:00" y no "24:00".
    expect(formatearHora('2026-11-12T05:00:00.000Z')).toBe('00:00');
    // Las 19:30 en Lima ya son el día siguiente en UTC.
    expect(formatearHora('2026-12-01T00:30:00.000Z')).toBe('19:30');
  });

  it('formatea fecha y hora con dd/MM/yyyy HH:mm de 24 horas', () => {
    expect(formatearFechaHora('2026-11-12T03:05:00.000Z')).toBe('11/11/2026 22:05');
    // Medianoche en Lima (05:00 UTC): "00:00" y no "24:00".
    expect(formatearFechaHora('2026-11-12T05:00:00.000Z')).toBe('12/11/2026 00:00');
  });

  it('una fecha de calendario AAAA-MM-DD se muestra como dd/MM/yyyy sin tocar la zona horaria', () => {
    expect(formatearFechaCalendario('2026-11-30')).toBe('30/11/2026');
    expect(formatearFechaCalendario('2027-01-01')).toBe('01/01/2027');
  });

  it('el día de la semana se decide en Lima, de 1 (lunes) a 7 (domingo)', () => {
    // 2026-11-16 es lunes. 04:59 UTC todavía es domingo 23:59 en Lima; 05:00 UTC ya es lunes.
    expect(diaDeLaSemanaEnLima(new Date('2026-11-16T04:59:00.000Z'))).toBe(7);
    expect(diaDeLaSemanaEnLima(new Date('2026-11-16T05:00:00.000Z'))).toBe(1);
    expect(diaDeLaSemanaEnLima(new Date('2026-11-18T15:00:00.000Z'))).toBe(3);
  });

  it('si no se reconoce la abreviatura del día, falla en vez de devolver lunes', () => {
    expect(diaIsoDeAbreviatura('Sun')).toBe(7);
    expect(() => diaIsoDeAbreviatura('lun')).toThrow(/No se reconoce el día/);
    expect(() => diaIsoDeAbreviatura('')).toThrow(/No se reconoce el día/);
  });
});

describe('mes en palabras', () => {
  it('un mes AAAA-MM se muestra como "noviembre de 2026"', () => {
    expect(formatearMes('2026-11')).toBe('noviembre de 2026');
    expect(formatearMes('2027-01')).toBe('enero de 2027');
  });

  it('un texto que no es un mes se muestra tal cual', () => {
    expect(formatearMes('2026-13')).toBe('2026-13');
  });
});

describe('hoy en Lima', () => {
  it('es la fecha de Lima, no la de UTC ni la del navegador', () => {
    expect(hoyEnLima(new Date('2026-11-22T04:59:59.000Z'))).toBe('2026-11-21');
    expect(hoyEnLima(new Date('2026-11-22T05:00:00.000Z'))).toBe('2026-11-22');
    expect(hoyEnLima(new Date('2026-11-23T04:30:00.000Z'))).toBe('2026-11-22');
  });
});

describe('el mes y el día de una fecha de calendario (009b)', () => {
  it('el mes actual sigue a Lima, no a UTC', () => {
    expect(mesActualEnLima(new Date('2026-12-01T04:59:00.000Z'))).toBe('2026-11');
    expect(mesActualEnLima(new Date('2026-12-01T05:00:00.000Z'))).toBe('2026-12');
  });

  it('el mes anterior cruza el cambio de año', () => {
    expect(mesAnterior('2026-11')).toBe('2026-10');
    expect(mesAnterior('2026-01')).toBe('2025-12');
  });

  it('el día de la semana de una fecha de calendario no depende de la zona', () => {
    expect(diaDeLaSemanaDeFecha('2026-11-23')).toBe(1);
    expect(diaDeLaSemanaDeFecha('2026-11-29')).toBe(7);
    expect(diaDeLaSemanaDeFecha('2026-11-25')).toBe(3);
  });
});

describe('el mes de una inscripción (010d)', () => {
  it('mesSiguiente pasa de diciembre a enero del año siguiente', () => {
    expect(mesSiguiente('2026-11')).toBe('2026-12');
    expect(mesSiguiente('2026-12')).toBe('2027-01');
  });

  it('nombreDelMes da solo el nombre, en minúscula', () => {
    expect(nombreDelMes('2026-12')).toBe('diciembre');
    expect(nombreDelMes('2027-01')).toBe('enero');
    expect(nombreDelMes('2026-13')).toBe('2026-13');
  });

  it('formatearDiaYMes da d/MM sin ceros a la izquierda en el día', () => {
    expect(formatearDiaYMes('2026-11-26')).toBe('26/11');
    expect(formatearDiaYMes('2026-12-01')).toBe('1/12');
    expect(formatearDiaYMes('2026-12-05')).toBe('5/12');
  });

  it('formatearPeriodoDesde dice el mes con mayúscula inicial y desde qué día', () => {
    expect(formatearPeriodoDesde(periodoDeMeses('2026-12'), '2026-12-01')).toBe('Diciembre de 2026, desde el 1/12');
    expect(formatearPeriodoDesde(periodoDeMeses('2026-11'), '2026-11-27')).toBe('Noviembre de 2026, desde el 27/11');
    expect(formatearPeriodoDesde(periodoDeMeses('2027-01', 3), '2027-01-01')).toBe(
      'Enero a marzo de 2027, desde el 1/01',
    );
  });

  it('formatearPeriodoDeInscripcion dice desde el día 1 solo para lo que todavía no empieza', () => {
    const inscripcion = (mes: string, hoy: string, cantidad = 1) =>
      formatearPeriodoDeInscripcion(periodoDeMeses(mes, cantidad), hoy);
    expect(inscripcion('2026-12', '2026-11')).toBe('Diciembre de 2026, desde el 1/12');
    expect(inscripcion('2027-01', '2026-12')).toBe('Enero de 2027, desde el 1/01');
    expect(inscripcion('2026-11', '2026-11')).toBe('noviembre de 2026');
    expect(inscripcion('2026-10', '2026-11')).toBe('octubre de 2026');
    expect(inscripcion('2027-01', '2026-12', 3)).toBe('Enero a marzo de 2027, desde el 1/01');
    expect(inscripcion('2026-12', '2026-12', 3)).toBe('diciembre de 2026 a febrero de 2027');
  });
});

describe('los meses de un cobro (039b, criterio 18)', () => {
  it('con un mes se escribe igual que el mes solo, en las dos formas', () => {
    expect(formatearPeriodo(periodoDeMeses('2027-01'))).toBe(formatearMes('2027-01'));
    expect(formatearPeriodo(periodoDeMeses('2027-01'), 'corta')).toBe('ene. 2027');
    expect(rotuloDeMeses(periodoDeMeses('2027-01'))).toBe('Mes');
  });

  it.each([
    ['2027-01', 2, 'enero a febrero de 2027', 'ene. a feb. 2027'],
    ['2027-01', 3, 'enero a marzo de 2027', 'ene. a mar. 2027'],
    ['2027-01', 12, 'enero a diciembre de 2027', 'ene. a dic. 2027'],
    ['2026-12', 3, 'diciembre de 2026 a febrero de 2027', 'dic. 2026 a feb. 2027'],
    ['2026-02', 12, 'febrero de 2026 a enero de 2027', 'feb. 2026 a ene. 2027'],
  ])('desde %s, %i meses: «%s»', (desde, cantidad, larga, corta) => {
    const periodo = periodoDeMeses(desde, cantidad);
    expect(formatearPeriodo(periodo)).toBe(larga);
    expect(formatearPeriodo(periodo, 'corta')).toBe(corta);
    expect(rotuloDeMeses(periodo)).toBe('Meses');
  });
});

describe('el último día de un mes (013)', () => {
  it('sale del texto del mes, también en febrero y en año bisiesto', () => {
    expect(ultimoDiaDelMes('2026-11')).toBe('2026-11-30');
    expect(ultimoDiaDelMes('2026-12')).toBe('2026-12-31');
    expect(ultimoDiaDelMes('2026-02')).toBe('2026-02-28');
    expect(ultimoDiaDelMes('2028-02')).toBe('2028-02-29');
  });

  it('si no es un mes, lo devuelve tal cual', () => {
    expect(ultimoDiaDelMes('noviembre')).toBe('noviembre');
  });
});
