import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, peticiones, sesionDe, simularApi } from '../../pruebas-api';

// Spec 041b, criterios 46 y 48: las fotos en «Aprobaciones». La API se simula; quién puede resolver, que una foto se resuelva una sola vez y que la rechazada
// pierda su archivo los prueba el backend.

const RUTA_BANDEJA = 'GET /api/aprobaciones';
const idDeFoto = (n: number) => `f${n}111111-1111-4111-8111-111111111111`;
const aprobar = (n: number) => `POST /api/aprobaciones/fotos/${idDeFoto(n)}/aprobacion`;
const rechazar = (n: number) => `POST /api/aprobaciones/fotos/${idDeFoto(n)}/rechazo`;

const MARIO = {
  id: 'a1111111-1111-4111-8111-111111111111',
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  nivel: 'BASICO',
};
const LUCIA = { id: 'a2222222-2222-4222-8222-222222222222', nombres: 'Lucía', apellidos: 'Prado', nivel: 'BASICO' };
const ERNESTO = { nombres: 'Ernesto', apellidos: 'Valdivia Soto' };

function foto(n: number, alumno = MARIO) {
  return {
    id: idDeFoto(n),
    tipo: 'FOTO',
    creadaEn: `2026-11-25T15:0${n}:00.000Z`,
    alumno,
    entrenador: ERNESTO,
    foto: { mes: '2026-11', ancho: 1200, alto: 800 },
  };
}
const COMENTARIO = {
  id: 'c1111111-1111-4111-8111-111111111111',
  tipo: 'COMENTARIO',
  creadaEn: '2026-11-25T15:03:30.000Z',
  alumno: MARIO,
  entrenador: ERNESTO,
  texto: 'Ya mete la cara.',
};

type Pendiente = ReturnType<typeof foto> | typeof COMENTARIO;

function bandeja(pendientes: Pendiente[]) {
  return {
    pendientes,
    hayMas: false,
    totales: {
      NIVEL: 0,
      EVALUACION: 0,
      COMENTARIO: pendientes.filter((p) => p.tipo === 'COMENTARIO').length,
      FOTO: pendientes.filter((p) => p.tipo === 'FOTO').length,
    },
  };
}

/** La bandeja que responde lo que quede en `quedan`, que cada prueba va vaciando. */
function servidor(quedan: Pendiente[], rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    [RUTA_BANDEJA]: () => ({ estado: 200, cuerpo: bandeja(quedan) }),
    ...rutas,
  });
}

function resuelta(quedan: Pendiente[], n: number, estado: 'VISIBLE' | 'RECHAZADA') {
  return () => {
    quedan.splice(
      quedan.findIndex((p) => p.id === idDeFoto(n)),
      1,
    );
    return { estado: 200, cuerpo: { id: idDeFoto(n), estado } };
  };
}

const usuario = () => userEvent.setup();
const grupo = (nombre: string) => screen.findByRole('article', { name: nombre });

describe('«Aprobaciones»: fotos (041b, criterio 48)', () => {
  it('junta las fotos seguidas del mismo alumno y entrenador, y las filtra con su total', async () => {
    servidor([foto(1), foto(2), COMENTARIO, foto(4), foto(5, LUCIA)]);
    mostrar('/panel/aprobaciones');
    const primero = await screen.findAllByRole('article');
    expect(primero.map((a) => a.getAttribute('aria-label'))).toEqual([
      'Fotos de Mario Rojas Díaz',
      'Comentario sobre Mario Rojas Díaz',
      'Foto de Mario Rojas Díaz',
      'Foto de Lucía Prado',
    ]);
    const juntas = primero[0]!;
    expect(within(juntas).getByText('2 fotos · Nivel Básico')).toBeInTheDocument();
    expect([...juntas.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      `/api/multimedia/${idDeFoto(1)}/miniatura`,
      `/api/multimedia/${idDeFoto(2)}/miniatura`,
    ]);
    expect(
      within(juntas)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual([
      'Ver grande la foto 1 de Mario Rojas Díaz',
      'Aprobar la foto 1 de Mario Rojas Díaz',
      'Rechazar la foto 1 de Mario Rojas Díaz',
      'Ver grande la foto 2 de Mario Rojas Díaz',
      'Aprobar la foto 2 de Mario Rojas Díaz',
      'Rechazar la foto 2 de Mario Rojas Díaz',
      'Aprobar las 2',
    ]);
    // Con una sola foto no hay «Aprobar las 1».
    expect(within(primero[2]!).queryByRole('button', { name: /^Aprobar las / })).not.toBeInTheDocument();
    const filtros = screen.getByRole('group', { name: 'Filtrar por tipo' });
    expect(within(filtros).getByRole('button', { name: 'Fotos (4)' })).toBeInTheDocument();
    expect(within(filtros).getByRole('button', { name: 'Todas (5)' })).toBeInTheDocument();
  });

  it('al tocar una foto se ve grande, y se cierra devolviendo el foco', async () => {
    servidor([foto(1)]);
    mostrar('/panel/aprobaciones');
    const persona = usuario();
    const tarjeta = await grupo('Foto de Mario Rojas Díaz');
    const miniatura = within(tarjeta).getByRole('button', { name: 'Ver grande la foto de Mario Rojas Díaz' });
    miniatura.focus();
    await persona.keyboard('{Enter}');
    const visor = screen.getByRole('dialog', { name: 'Foto de Mario Rojas Díaz' });
    expect(within(visor).getByRole('img').getAttribute('src')).toBe(`/api/multimedia/${idDeFoto(1)}/archivo`);
    expect(within(visor).getByText('Enviada por Ernesto Valdivia Soto el 25/11/2026 10:01')).toBeInTheDocument();
    await persona.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(miniatura).toHaveFocus();
  });

  it('«Aprobar» envía {} a la ruta de esa foto y vuelve a pedir la bandeja', async () => {
    const quedan = [foto(1), foto(2)];
    const api = servidor(quedan, { [aprobar(2)]: resuelta(quedan, 2, 'VISIBLE') });
    mostrar('/panel/aprobaciones');
    const tarjeta = await grupo('Fotos de Mario Rojas Díaz');
    await usuario().click(within(tarjeta).getByRole('button', { name: 'Aprobar la foto 2 de Mario Rojas Díaz' }));
    expect(await screen.findByText('Aprobaste la foto de Mario Rojas Díaz. La familia ya la ve.')).toBeInTheDocument();
    expect(llamadas(api, aprobar(2))).toEqual([{}]);
    expect(await grupo('Foto de Mario Rojas Díaz')).toBeInTheDocument();
    expect(llamadas(api, aprobar(1))).toHaveLength(0);
  });

  it('«Aprobar las 3» las manda una por una y dice cuáles no se pudieron', async () => {
    const quedan = [foto(1), foto(2), foto(3)];
    const orden: number[] = [];
    const api = servidor(quedan, {
      [aprobar(1)]: () => (orden.push(1), resuelta(quedan, 1, 'VISIBLE')()),
      [aprobar(2)]: () => {
        orden.push(2);
        return error('SOLICITUD_YA_RESUELTA', 409, { estado: 'ELIMINADA' });
      },
      [aprobar(3)]: () => (orden.push(3), resuelta(quedan, 3, 'VISIBLE')()),
    });
    mostrar('/panel/aprobaciones');
    const tarjeta = await grupo('Fotos de Mario Rojas Díaz');
    await usuario().click(within(tarjeta).getByRole('button', { name: 'Aprobar las 3' }));
    expect(await screen.findByText('Aprobaste 2 fotos de Mario Rojas Díaz. La familia ya las ve.')).toBeInTheDocument();
    const alerta = screen.getByRole('alert');
    expect(alerta).toHaveTextContent('No se pudo aprobar 1 de 3 fotos de Mario Rojas Díaz:');
    expect(within(alerta).getByRole('listitem')).toHaveTextContent('Foto 2 (25/11/2026 10:02): Ya la habían borrado.');
    expect(orden).toEqual([1, 2, 3]);
    for (const n of [1, 2, 3]) expect(llamadas(api, aprobar(n))).toEqual([{}]);
    await waitFor(() => expect(llamadas(api, RUTA_BANDEJA).length).toBeGreaterThan(1));
  });

  it('«Aprobar las 2» anuncia el avance a quien usa un lector de pantalla', async () => {
    const quedan = [foto(1), foto(2)];
    const esperas: (() => void)[] = [];
    const lenta = (n: number) => () =>
      new Promise<{ estado: number; cuerpo: unknown }>((resolver) => {
        esperas.push(() => resolver(resuelta(quedan, n, 'VISIBLE')()));
      });
    servidor(quedan, { [aprobar(1)]: lenta(1), [aprobar(2)]: lenta(2) });
    mostrar('/panel/aprobaciones');
    const tarjeta = await grupo('Fotos de Mario Rojas Díaz');
    const anuncio = within(tarjeta).getByRole('status');
    expect(anuncio).toBeEmptyDOMElement();
    await usuario().click(within(tarjeta).getByRole('button', { name: 'Aprobar las 2' }));
    await waitFor(() => expect(anuncio).toHaveTextContent('Aprobando 1 de 2…'));
    await waitFor(() => expect(esperas).toHaveLength(1));
    esperas[0]!();
    await waitFor(() => expect(anuncio).toHaveTextContent('Aprobando 2 de 2…'));
    await waitFor(() => expect(esperas).toHaveLength(2));
    esperas[1]!();
    expect(await screen.findByText('Aprobaste 2 fotos de Mario Rojas Díaz. La familia ya las ve.')).toBeInTheDocument();
  });

  it('rechazar pide el motivo, avisa que la foto se borra y lo envía', async () => {
    const quedan = [foto(1)];
    const api = servidor(quedan, { [rechazar(1)]: resuelta(quedan, 1, 'RECHAZADA') });
    mostrar('/panel/aprobaciones');
    const persona = usuario();
    const tarjeta = await grupo('Foto de Mario Rojas Díaz');
    await persona.click(within(tarjeta).getByRole('button', { name: 'Rechazar la foto de Mario Rojas Díaz' }));
    const dialogo = screen.getByRole('dialog', { name: 'Rechazar la foto de Mario Rojas Díaz' });
    expect(dialogo).toHaveTextContent('la foto se borra');
    await persona.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'Se ve a otro niño.');
    await persona.click(within(dialogo).getByRole('button', { name: 'Rechazar la foto' }));
    expect(
      await screen.findByText('Rechazaste la foto de Mario Rojas Díaz. El entrenador verá el motivo.'),
    ).toBeInTheDocument();
    expect(llamadas(api, rechazar(1))).toEqual([{ motivo: 'Se ve a otro niño.' }]);
    expect(peticiones(api, rechazar(1))).toHaveLength(1);
  });

  it('sin autorización de uso de imagen lo dice', async () => {
    servidor([foto(1)], { [aprobar(1)]: () => error('SIN_CONSENTIMIENTO_DE_IMAGEN', 409) });
    mostrar('/panel/aprobaciones');
    const tarjeta = await grupo('Foto de Mario Rojas Díaz');
    await usuario().click(within(tarjeta).getByRole('button', { name: 'Aprobar la foto de Mario Rojas Díaz' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Mario Rojas Díaz: El alumno ya no tiene autorización de uso de imagen: la foto no se puede aprobar.',
    );
  });
});
