import { textosConsentimiento, VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 028, criterios 11 y 12 (D-37): en el paso de datos, el campo «Correo (opcional)» se queda siempre, pero la ayuda que promete el enlace por
// correo solo sale con el correo activo. Ante la duda (apagado, error, cuerpo inválido, cargando) no se promete. La API se simula.

const NOMBRE = 'Academia de Natación Los Delfines';
const AYUDA = 'Si lo escribes, ahí te llega el enlace para seguir tu solicitud.';
const GET_CORREO = 'GET /api/salud/correo';

function servidor(correo: Manejador) {
  return simularApi({
    'GET /api/a/delfines/inscripcion/meses': () => ({
      estado: 200,
      cuerpo: {
        hoy: '2026-11-20',
        meses: [{ mes: '2026-11', fechaInicio: '2026-11-20', inscripcionHasta: '2026-11-30' }],
        aperturaMesSiguiente: '2026-11-26',
      },
    }),
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: NOMBRE, telefono: '987654321' },
    }),
    'GET /api/a/delfines/inscripcion?mes=2026-11': () => ({
      estado: 200,
      cuerpo: {
        academia: { nombre: NOMBRE, telefono: '987654321' },
        mes: '2026-11',
        hoy: '2026-11-20',
        planes: [],
        horas: [],
        consentimientos: {
          version: VERSION_CONSENTIMIENTOS,
          textos: textosConsentimiento(NOMBRE, { menor: false }),
          textosMenor: textosConsentimiento(NOMBRE, { menor: true }),
        },
      },
    }),
    [GET_CORREO]: correo,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
});

/** Responde a quién se inscribe y queda en el paso de datos (038c, criterio 45). */
async function abrir() {
  const user = userEvent.setup();
  mostrar('/a/delfines/inscripcion');
  await user.click(await screen.findByRole('radio', { name: 'A mí (soy mayor de edad)' }));
  await user.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByRole('heading', { name: 'Datos personales del alumno' });
}

describe('con el correo activo (criterio 12)', () => {
  it('muestra la ayuda del enlace por correo y la deja descrita en el campo', async () => {
    servidor(() => ({ estado: 200, cuerpo: { activo: true } }));
    await abrir();
    expect(await screen.findByText(AYUDA)).toBeInTheDocument();
    const campo = screen.getByLabelText('Correo (opcional)');
    expect(campo).toHaveAttribute('type', 'email');
    const descripcion = campo.getAttribute('aria-describedby');
    expect(descripcion).not.toBeNull();
    expect(document.getElementById(descripcion ?? '')?.textContent).toBe(AYUDA);
  });
});

const SIN_CORREO: ReadonlyArray<[string, Manejador]> = [
  ['el correo apagado (activo: false)', () => ({ estado: 200, cuerpo: { activo: false } })],
  ['la ruta no existe (404)', () => error('NO_ENCONTRADO', 404)],
  ['la API falla (500)', () => error('ERROR_INTERNO', 500)],
  ['responde 401', () => error('NO_AUTENTICADO', 401)],
  ['el cuerpo no cumple el esquema', () => ({ estado: 200, cuerpo: { activo: 'true' } })],
  ['la respuesta todavía no llegó', () => new Promise(() => undefined)],
];

describe.each(SIN_CORREO)('sin correo: %s (criterios 11 y 12)', (_nombre, manejador) => {
  it('el campo se queda, sin ayuda y sin descripción colgante', async () => {
    const api = servidor(manejador);
    await abrir();
    await waitFor(() => expect(llamadas(api, GET_CORREO)).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 20));
    const campo = screen.getByLabelText('Correo (opcional)');
    expect(campo).toHaveAttribute('type', 'email');
    expect(screen.queryByText(AYUDA)).not.toBeInTheDocument();
    expect(campo).not.toHaveAttribute('aria-describedby');
    expect(rutaActual()).toBe('/a/delfines/inscripcion');
  });
});

describe('la consulta del estado del correo', () => {
  it('se pide una sola vez y la pantalla de inscripción sigue entera', async () => {
    const api = servidor(() => ({ estado: 200, cuerpo: { activo: true } }));
    await abrir();
    await screen.findByText(AYUDA);
    expect(llamadas(api, GET_CORREO)).toHaveLength(1);
    expect(screen.getByLabelText('Nombres')).toBeInTheDocument();
  });
});
