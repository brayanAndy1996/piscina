import { act, screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import { beforeEach, describe, expect, it } from 'vitest';
import { olvidarVersionesDeLogo } from '../../lib/logo';
import { mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { simularImagenes } from '../../pruebas-logo';

// Spec 022b, criterio 33 (prueba obligatoria; cambia DR-8 de 021): el ticket muestra el logo (cuadro `normal`) encima del nombre de la academia, y
// sin `print:hidden`, para que también salga al imprimir. Sin logo, el ticket es el de siempre.

const PAGO = 'f1111111-1111-4111-8111-111111111111';
const LOGO = '/api/a/delfines/logo';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  olvidarVersionesDeLogo();
  simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [`GET /api/pagos/${PAGO}/ticket`]: () => ({
      estado: 200,
      cuerpo: {
        ticket: {
          academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
          numero: 5,
          fechaHora: '2026-11-24T15:00:00.000Z',
          alumno: { nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe' },
          concepto: 'INSCRIPCION',
          plan: { nombre: 'Plan 3 veces' },
          periodo: periodoDeMeses('2026-11'),
          metodo: 'EFECTIVO',
          numeroOperacion: null,
          monto: '88.00',
          cobradoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
          leyenda: 'Comprobante interno de pago. No es un comprobante electrónico SUNAT',
        },
      },
    }),
  });
});

describe('logo en el ticket (criterio 33)', () => {
  it('con logo lo muestra encima del nombre de la academia, sin ocultarlo al imprimir', async () => {
    const imagenes = simularImagenes();
    mostrar(`/panel/pagos/${PAGO}/ticket`);
    const ticket = await screen.findByRole('article', { name: 'Ticket de pago' });
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    act(() => imagenes.cargar(LOGO));
    const encabezado = ticket.querySelector('header') as HTMLElement;
    const cuadro = encabezado.querySelector('span.size-11') as HTMLElement;
    expect(cuadro.querySelector('img')).toHaveAttribute('src', LOGO);
    // Nada en el logo ni en sus ancestros dentro del ticket lo oculta al imprimir.
    for (let nodo: HTMLElement | null = cuadro; nodo && nodo !== ticket.parentElement; nodo = nodo.parentElement) {
      expect(nodo.className).not.toMatch(/print:hidden/);
    }
    const nombre = within(encabezado).getByText('Academia de Natación Los Delfines');
    // El cuadro va antes que el nombre.
    expect(cuadro.compareDocumentPosition(nombre) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sin logo no hay cuadro ni imagen y el ticket dice lo mismo de siempre', async () => {
    const imagenes = simularImagenes();
    mostrar(`/panel/pagos/${PAGO}/ticket`);
    const ticket = await screen.findByRole('article', { name: 'Ticket de pago' });
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    act(() => imagenes.fallar(LOGO));
    expect(ticket.querySelector('img')).toBeNull();
    expect(ticket.querySelector('header span')).toBeNull();
    expect(within(ticket).getByText('Academia de Natación Los Delfines')).toBeInTheDocument();
    expect(within(ticket).getByText('Contáctanos: 987654321')).toBeInTheDocument();
  });
});
