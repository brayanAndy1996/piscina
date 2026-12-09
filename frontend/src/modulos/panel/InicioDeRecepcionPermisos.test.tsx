import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 021b, criterio 84 (pruebas no protegidas): un bloque del inicio de recepción depende de su permiso (criterio 51). Hoy el Admin y la
// Secretaria tienen los tres; para probar «una Secretaria a la que en el futuro se le quite un permiso» se le quita uno a `puede` de
// `@aquagestion/contratos`, que es lo que consulta el inicio (la API sigue decidiendo de verdad).

const quitados = vi.hoisted(() => new Set<string>());

vi.mock('@aquagestion/contratos', async (importarOriginal) => {
  const original = await importarOriginal<typeof import('@aquagestion/contratos')>();
  return {
    ...original,
    puede: (rol: Parameters<typeof original.puede>[0], permiso: Parameters<typeof original.puede>[1]) =>
      !quitados.has(permiso) && original.puede(rol, permiso),
  };
});

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};
const RUTAS = {
  ABRIR_CERRAR_CAJA: 'GET /api/cajas/actual',
  VERIFICAR_PAGOS: 'GET /api/pagos/pendientes',
  REGISTRAR_INSCRIPCION_Y_COBRO: 'GET /api/solicitudes?estado=ACTIVAS',
} as const;
const TITULOS = {
  ABRIR_CERRAR_CAJA: 'Caja de hoy',
  VERIFICAR_PAGOS: 'Comprobantes por verificar',
  REGISTRAR_INSCRIPCION_Y_COBRO: 'Solicitudes activas',
} as const;

function servidor() {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTAS.ABRIR_CERRAR_CAJA]: () => ({ estado: 200, cuerpo: { caja: null } }),
    [RUTAS.VERIFICAR_PAGOS]: () => ({ estado: 200, cuerpo: { pagos: [] } }),
    [RUTAS.REGISTRAR_INSCRIPCION_Y_COBRO]: () => ({ estado: 200, cuerpo: { solicitudes: [] } }),
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  quitados.clear();
});

afterEach(() => {
  quitados.clear();
});

describe('un bloque sin su permiso no se dibuja ni pide nada (criterio 51)', () => {
  it.each(Object.keys(RUTAS) as (keyof typeof RUTAS)[])(
    'sin %s, falta solo ese bloque y su petición; los otros dos siguen',
    async (permiso) => {
      quitados.add(permiso);
      const api = servidor();
      mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      const restantes = (Object.keys(RUTAS) as (keyof typeof RUTAS)[]).filter((p) => p !== permiso);
      for (const otro of restantes) {
        expect(await screen.findByRole('region', { name: TITULOS[otro] })).toBeInTheDocument();
      }
      await waitFor(() => expect(screen.queryByText(/^Cargando/)).not.toBeInTheDocument());
      await new Promise((resolver) => setTimeout(resolver, 30));
      expect(screen.queryByRole('region', { name: TITULOS[permiso] })).not.toBeInTheDocument();
      expect(llamadas(api, RUTAS[permiso])).toHaveLength(0);
      for (const otro of restantes) expect(llamadas(api, RUTAS[otro]), RUTAS[otro]).toHaveLength(1);
    },
  );

  it('sin los tres permisos no hay resumen, ni la línea de la fecha, y no se pide nada de recepción', async () => {
    for (const permiso of Object.keys(RUTAS)) quitados.add(permiso);
    const api = servidor();
    mostrar('/panel');
    await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
    await new Promise((resolver) => setTimeout(resolver, 30));
    for (const titulo of Object.values(TITULOS))
      expect(screen.queryByRole('region', { name: titulo })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Hoy es /)).not.toBeInTheDocument();
    for (const ruta of Object.values(RUTAS)) expect(llamadas(api, ruta), ruta).toHaveLength(0);
  });
});
