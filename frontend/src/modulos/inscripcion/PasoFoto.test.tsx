import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PasoFoto } from './pasos/PasoFoto';

// Spec 023b, criterio 31: el paso de la foto dice que es la foto del alumno para su carnet (su rostro), opcional, y que no es el comprobante de pago.

describe('Paso de la foto (criterio 31)', () => {
  it('es la foto del alumno para su carnet, opcional, y no el comprobante de pago', () => {
    render(<PasoFoto foto={null} aviso={null} alElegir={vi.fn()} />);

    expect(screen.getByText(/foto del alumno para su carnet/)).toBeInTheDocument();
    expect(screen.getByText(/su rostro/)).toBeInTheDocument();
    expect(screen.getByText(/Es opcional/)).toBeInTheDocument();
    expect(screen.getByText(/No es el comprobante de pago/)).toBeInTheDocument();
    expect(screen.getByText(/se envía después de inscribirte/)).toBeInTheDocument();
  });
});
