import { beforeEach, describe, expect, it } from 'vitest';
import { limpiarBase } from '../../utilidades/base-datos';
import { leerCajas, leerCierres, leerMovimientos } from '../../utilidades/caja';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { leerUsuarios } from '../../utilidades/usuarios';

// Spec 006, criterio 45 (verificación del revisor, prueba no protegida): la semilla deja a `delfines` con una caja de ejemplo cerrada en una
// fecha fija pasada (2026-11-02), abierta y cerrada por la secretaria de ejemplo, con un egreso y un cierre con un sobrante pequeño y su
// observación; ninguna caja abierta; `tiburones` sin cajas; y se puede ejecutar dos veces sin duplicar ni fallar.
// Spec 030, criterio 38 (D-39): además, una caja cerrada de hoy de la administradora de ejemplo con un ajuste de ejemplo que corrige la de la secretaria.
// Spec 039, criterio 14: en esa caja de hoy entra además la renovación con rebaja de ejemplo (S/ 100.00 en efectivo).
// Spec 043a, criterio 21: una tercera caja cerrada de hoy, de la secretaria, con el efectivo de la cuenta de ejemplo por reactivar (S/ 90.00; ver `semilla-cuentas.test.ts`).

const TIMEOUT = 120_000;
const VARIABLES = {
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
};

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

describe('semilla: caja de ejemplo (criterio 45)', () => {
  beforeEach(limpiarBase);

  it(
    'delfines queda con una caja cerrada del 2 de noviembre, con un egreso y un cierre con sobrante y observación; tiburones sin cajas',
    async () => {
      const resultado = ejecutarComando('db:semilla', VARIABLES);

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const secretaria = (await leerUsuarios(delfinesId)).find((usuario) => usuario.rol === 'SECRETARIA');
      const cajas = (await leerCajas(delfinesId)).filter((caja) => caja.fecha === '2026-11-02');
      expect(cajas).toHaveLength(1);
      expect(cajas[0]).toMatchObject({ fecha: '2026-11-02', estado: 'CERRADA', monto_inicial: '100.00' });
      expect(cajas[0]?.abierta_por).toBe(secretaria?.id);
      expect(
        (await leerCajas(delfinesId)).filter((caja) => caja.estado === 'ABIERTA'),
        'ninguna caja abierta',
      ).toHaveLength(0);
      const movimientos = (await leerMovimientos(delfinesId)).filter((m) => m.concepto === 'EGRESO_MENOR');
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({ tipo: 'EGRESO', metodo: 'EFECTIVO', numero: 1, monto: '15.50' });
      const cierres = (await leerCierres(delfinesId)).filter((cierre) => cierre.caja_id === cajas[0]?.id);
      expect(cierres).toHaveLength(1);
      expect(cierres[0]).toMatchObject({
        numero: 1,
        esperado_efectivo: '84.50',
        monto_declarado: '85.00',
        diferencia: '0.50',
        tardio: false,
        reabierto_en: null,
        cerrado_por: secretaria?.id,
      });
      expect(cierres[0]?.observacion).toBeTruthy();
      expect(await leerCajas(await idDe('tiburones')), 'tiburones queda sin cajas').toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    'delfines queda también con una caja cerrada de hoy de la administradora, con un ajuste de ejemplo que corrige la caja de la secretaria (030, criterio 38)',
    async () => {
      const resultado = ejecutarComando('db:semilla', VARIABLES);

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const usuarios = await leerUsuarios(delfinesId);
      const administradora = usuarios.find((usuario) => usuario.rol === 'ADMIN');
      const cajas = await leerCajas(delfinesId);
      const deLaSecretaria = cajas.find((caja) => caja.fecha === '2026-11-02');
      const deLaAdministradora = cajas.find((caja) => caja.abierta_por === administradora?.id);
      expect(cajas).toHaveLength(3);
      const deHoyDeLaSecretaria = cajas.find(
        (caja) => caja.abierta_por !== administradora?.id && caja.fecha !== '2026-11-02',
      );
      expect(deHoyDeLaSecretaria).toMatchObject({ estado: 'CERRADA', fecha: deLaAdministradora?.fecha });
      expect(deLaAdministradora).toMatchObject({ estado: 'CERRADA', monto_inicial: '50.00' });
      expect(deLaAdministradora?.fecha, 'la fecha de hoy en Lima').toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const ajustes = (await leerMovimientos(delfinesId)).filter((m) => m.concepto === 'AJUSTE');
      expect(ajustes).toHaveLength(1);
      expect(ajustes[0]).toMatchObject({
        tipo: 'INGRESO',
        metodo: 'EFECTIVO',
        monto: '20.00',
        caja_id: deLaAdministradora?.id,
        caja_corregida_id: deLaSecretaria?.id,
        registrado_por: administradora?.id,
      });
      const cierre = (await leerCierres(delfinesId)).find((c) => c.caja_id === deLaAdministradora?.id);
      expect(cierre).toMatchObject({ esperado_efectivo: '170.00', monto_declarado: '170.00', diferencia: '0.00' });
      const mensualidades = (await leerMovimientos(delfinesId)).filter((m) => m.concepto === 'MENSUALIDAD');
      expect(mensualidades.filter((m) => m.caja_id === deLaAdministradora?.id)).toMatchObject([
        { tipo: 'INGRESO', metodo: 'EFECTIVO', monto: '100.00' },
      ]);
      expect(mensualidades.filter((m) => m.caja_id === deHoyDeLaSecretaria?.id)).toMatchObject([
        { tipo: 'INGRESO', metodo: 'EFECTIVO', monto: '90.00' },
      ]);
      expect(mensualidades).toHaveLength(2);
      expect(await leerMovimientos(await idDe('tiburones'))).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    'se puede ejecutar dos veces sin duplicar ni fallar',
    async () => {
      expect(ejecutarComando('db:semilla', VARIABLES).estado).toBe(0);
      const segunda = ejecutarComando('db:semilla', VARIABLES);

      expect(segunda.estado, segunda.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      expect(await leerCajas(delfinesId)).toHaveLength(3);
      expect(await leerMovimientos(delfinesId)).toHaveLength(4);
      expect(await leerCierres(delfinesId)).toHaveLength(3);
    },
    TIMEOUT,
  );
});
