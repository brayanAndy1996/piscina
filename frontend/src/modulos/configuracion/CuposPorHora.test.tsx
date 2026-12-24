import { BLOQUES, horaFinDe } from '@aquagestion/contratos';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 038b, criterio 40: «Cupos por hora» en Configuración (solo el administrador): 15 horas con cupo (vacío = «Cerrada») e inscritos; guarda solo lo que
// cambió, pide confirmar un cupo menor que los inscritos, y sin ningún cupo avisa en Configuración, Planes y Clases. La API se simula.

const RUTA = 'GET /api/configuracion/cupos-por-hora';
const PUT = 'PUT /api/configuracion/cupos-por-hora';

const cupos = (porHora: Record<string, [number | null, number]> = {}) => ({
  cupos: BLOQUES.map((horaInicio) => ({
    horaInicio,
    horaFin: horaFinDe(horaInicio),
    cupo: porHora[horaInicio]?.[0] ?? null,
    inscritos: porHora[horaInicio]?.[1] ?? 0,
  })),
});

const INICIALES = cupos({ '07:00': [50, 30], '18:00': [20, 4] });

function servidor(extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
    'GET /api/configuracion': () => error('ERROR_INTERNO', 500),
    'GET /api/planes': () => ({ estado: 200, cuerpo: { planes: [] } }),
    [RUTA]: () => ({ estado: 200, cuerpo: INICIALES }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
});

const campo = (hora: string) => screen.findByRole('textbox', { name: new RegExp(`^Cupo de ?${hora}`) });

describe('«Falta escribir los cupos por hora»', () => {
  it('sale en Planes solo si ninguna hora tiene cupo, con el enlace a escribirlos', async () => {
    servidor({ [RUTA]: () => ({ estado: 200, cuerpo: cupos() }) });
    mostrar('/panel/planes');
    expect(await screen.findByText('Falta escribir los cupos por hora: nadie puede inscribirse.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Escribir los cupos' })).toHaveAttribute(
      'href',
      '/panel/configuracion#cupos-por-hora',
    );
  });

  it('no sale si alguna hora tiene cupo', async () => {
    const api = servidor();
    mostrar('/panel/planes');
    await waitFor(() => expect(llamadas(api, RUTA)).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(screen.queryByText(/Falta escribir los cupos/)).not.toBeInTheDocument();
  });
});

describe('«Cupos por hora» en Configuración', () => {
  const configuracion = () => ({
    estado: 200,
    cuerpo: {
      configuracion: {
        toleranciaTardanzaMinutos: 10,
        diasPorVencer: 5,
        diasPrioridadRenovacion: 5,
        intentosInicioSesion: 5,
        minutosBloqueo: 15,
        telefono: null,
      },
    },
  });
  const abrir = async (extra: Record<string, Manejador> = {}) => {
    const api = servidor({ 'GET /api/configuracion': configuracion, ...extra });
    mostrar('/panel/configuracion');
    const region = await screen.findByRole('region', { name: 'Cupos por hora' });
    await campo('07:00 a 08:00');
    return { api, region, usuario: userEvent.setup() };
  };

  it('muestra las 15 horas con su cupo (vacío = cerrada), los inscritos y la ayuda', async () => {
    const { region } = await abrir();
    expect(within(region).getAllByRole('textbox')).toHaveLength(15);
    expect(await campo('07:00 a 08:00')).toHaveValue('50');
    const seis = await campo('06:00 a 07:00');
    expect(seis).toHaveValue('');
    expect(seis).toHaveAttribute('placeholder', 'Cerrada');
    expect(within(region).getByRole('row', { name: /07:00 a 08:00/ })).toHaveTextContent('30');
    expect(region).toHaveTextContent(
      'El cupo es de toda la piscina en esa hora, igual de lunes a sábado, para todos los niveles y planes. Una hora sin cupo está cerrada.',
    );
    expect(within(region).getByRole('button', { name: 'Guardar cupos' })).toBeDisabled();
  });

  it('guarda solo las horas que cambiaron', async () => {
    const { api, region, usuario } = await abrir({
      [PUT]: () => ({ estado: 200, cuerpo: cupos({ '06:00': [15, 0], '07:00': [50, 30] }) }),
    });
    fireEvent.change(await campo('06:00 a 07:00'), { target: { value: '15' } });
    fireEvent.change(await campo('18:00 a 19:00'), { target: { value: '' } });
    await usuario.click(within(region).getByRole('button', { name: 'Guardar cupos' }));
    expect(await within(region).findByText('Cupos guardados.')).toBeInTheDocument();
    expect(llamadas(api, PUT)).toEqual([
      {
        cupos: [
          { horaInicio: '06:00', cupo: 15 },
          { horaInicio: '18:00', cupo: null },
        ],
      },
    ]);
    expect(await campo('06:00 a 07:00')).toHaveValue('15');
  });

  it('un cupo que no es de 1 a 500 se avisa en su fila y no se envía', async () => {
    const { api, region, usuario } = await abrir();
    fireEvent.change(await campo('07:00 a 08:00'), { target: { value: '501' } });
    await usuario.click(within(region).getByRole('button', { name: 'Guardar cupos' }));
    expect(await within(region).findByText('El cupo debe ser un número entero de 1 a 500.')).toBeInTheDocument();
    expect(await campo('07:00 a 08:00')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, PUT)).toHaveLength(0);
  });

  it('con CUPO_MENOR_QUE_INSCRITOS dice qué horas y cuántos, y confirmar reenvía con confirmarCupoMenor', async () => {
    let envios = 0;
    const { api, region, usuario } = await abrir({
      [PUT]: () => {
        envios += 1;
        return envios === 1
          ? error('CUPO_MENOR_QUE_INSCRITOS', 409, { horas: [{ horaInicio: '07:00', inscritos: 30 }] })
          : { estado: 200, cuerpo: cupos({ '07:00': [25, 30] }) };
      },
    });
    fireEvent.change(await campo('07:00 a 08:00'), { target: { value: '25' } });
    await usuario.click(within(region).getByRole('button', { name: 'Guardar cupos' }));
    const dialogo = await screen.findByRole('dialog', { name: 'El cupo es menor que los inscritos' });
    expect(dialogo).toHaveTextContent('07:00: 30 inscritos y quieres dejar 25.');
    expect(dialogo).toHaveTextContent('Nadie pierde su lugar; no entrarán nuevos hasta que se libere cupo.');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, PUT)).toEqual([
      { cupos: [{ horaInicio: '07:00', cupo: 25 }] },
      { cupos: [{ horaInicio: '07:00', cupo: 25 }], confirmarCupoMenor: true },
    ]);
  });
});
