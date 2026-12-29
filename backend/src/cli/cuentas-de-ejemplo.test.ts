import { describe, expect, it } from 'vitest';
import { estadoDeLaCuenta, puedeReactivarse } from '../modulos/cuentas/dominio/cuenta';
import { hoyEnLima } from '../comun/fechas';
import { ultimoDiaDelMes } from '../modulos/mensualidades/dominio/ventana';
import { calendarioDeLasCuentas, fechasDeAsistenciaSinPago } from './cuentas-de-ejemplo';

// Spec 043a, criterio 21 (prueba no protegida): las fechas de las cuentas de ejemplo de la semilla dejan cada una en su estado cualquier día en que se siembre.

/** Cada día de 2027 y 2028 (con su año bisiesto y sus cambios de año), a las 00:00 y a las 23:59 de Lima. */
const INSTANTES: Date[] = Array.from({ length: 731 }, (_, dia) => [
  new Date(Date.UTC(2027, 0, 1 + dia, 5, 0)),
  new Date(Date.UTC(2027, 0, 2 + dia, 4, 59)),
]).flat();

const base = { pagoEnRevision: false, permisoVigente: false, inactivo: false };

describe('calendario de las cuentas de ejemplo', () => {
  it('con aviso: liberado ayer un mes posterior al mes en curso, da RENUEVA', () => {
    for (const ahora of INSTANTES) {
      const hoy = hoyEnLima(ahora);
      const { conAviso } = calendarioDeLasCuentas(ahora);
      const mesLiberado = ultimoDiaDelMes(conAviso.mes).slice(0, 7);
      expect(mesLiberado > hoy.slice(0, 7), hoy).toBe(true);
      const ultimoDiaCubierto = hoyEnLima(conAviso.liberadaEn);
      expect(ultimoDiaCubierto < hoy, hoy).toBe(true);
      const cuenta = estadoDeLaCuenta({ ...base, hoy, ultimoDiaCubierto, bloqueoGuardado: null });
      expect(cuenta.estado, hoy).toBe('RENUEVA');
    }
  });

  it('bloqueada: el último mes pagado es el de hace dos meses y da BLOQUEADA', () => {
    for (const ahora of INSTANTES) {
      const hoy = hoyEnLima(ahora);
      const { bloqueada } = calendarioDeLasCuentas(ahora);
      const cuenta = estadoDeLaCuenta({
        ...base,
        hoy,
        ultimoDiaCubierto: ultimoDiaDelMes(bloqueada.mes),
        bloqueoGuardado: null,
      });
      expect(cuenta.estado, hoy).toBe('BLOQUEADA');
    }
  });

  it('por reactivar: bloqueada desde antes de hoy y, con el mes en curso pagado, se puede reactivar', () => {
    for (const ahora of INSTANTES) {
      const hoy = hoyEnLima(ahora);
      const { porReactivar } = calendarioDeLasCuentas(ahora);
      expect(porReactivar.bloqueadaDesde <= hoy, hoy).toBe(true);
      expect(porReactivar.pagadoHasta, hoy).toBe(ultimoDiaDelMes(porReactivar.mesAnteriorAlBloqueo));
      const ultimoDiaCubierto = ultimoDiaDelMes(porReactivar.mesPagado);
      expect(ultimoDiaCubierto.slice(0, 7), hoy).toBe(hoy.slice(0, 7));
      const entrada = {
        ...base,
        hoy,
        ultimoDiaCubierto,
        bloqueoGuardado: { bloqueadaDesde: porReactivar.bloqueadaDesde, pagadoHasta: porReactivar.pagadoHasta },
      };
      expect(puedeReactivarse({ ...entrada, tieneMesPagado: true }), hoy).toBe(true);
    }
  });
});

// Spec 043b, criterio 39: las asistencias sin pago de la alumna de ejemplo con permiso.
describe('las fechas sin pago de la alumna de ejemplo', () => {
  it('cualquier día del año: como mucho dos, de su horario, de este mes y antes de hoy', () => {
    for (const ahora of INSTANTES) {
      const hoy = hoyEnLima(ahora);
      const fechas = fechasDeAsistenciaSinPago(ahora, [2, 4]);
      expect(fechas.length, hoy).toBeLessThanOrEqual(2);
      for (const fecha of fechas) {
        expect(fecha.slice(0, 7), hoy).toBe(hoy.slice(0, 7));
        expect(fecha < hoy, hoy).toBe(true);
        expect([2, 4], fecha).toContain(new Date(`${fecha}T12:00:00-05:00`).getUTCDay());
      }
    }
  });

  it('sin las fechas cerradas y vacío el día 1', () => {
    const ahora = new Date('2027-02-12T15:00:00.000Z');
    expect(fechasDeAsistenciaSinPago(ahora, [2, 4])).toEqual(['2027-02-09', '2027-02-11']);
    expect(fechasDeAsistenciaSinPago(ahora, [2, 4], ['2027-02-11'])).toEqual(['2027-02-04', '2027-02-09']);
    expect(fechasDeAsistenciaSinPago(new Date('2027-02-01T15:00:00.000Z'), [2, 4])).toEqual([]);
  });
});
