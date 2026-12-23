import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 040, criterios 22 a 26 (de componentes): el conteo por monedas y billetes, lo declarado por Yape y transferencia, quién recibe, las
// diferencias en palabras, el teclado, el conteo que no se pierde, el resultado del cierre y la explicación de los S/ 0.10. La API se simula.

const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const LUCIA = { id: 'd1111111-1111-4111-8111-111111111111', nombres: 'Lucía', apellidos: 'Benites Rojas' };
const ALUMNA = { id: 'a1111111-1111-4111-8111-111111111111', nombres: 'Valeria', apellidos: 'Pinto Soto' };
const CERO = '0.00';
const RUTA_CIERRE = `POST /api/cajas/${ID_CAJA}/cierre`;

const DENOMINACIONES_EN_PANTALLA = [
  'monedas de S/ 0.10',
  'monedas de S/ 0.20',
  'monedas de S/ 0.50',
  'monedas de S/ 1',
  'monedas de S/ 2',
  'monedas de S/ 5',
  'billetes de S/ 10',
  'billetes de S/ 20',
  'billetes de S/ 50',
  'billetes de S/ 100',
  'billetes de S/ 200',
];

function cobro(numero: number, metodo: 'YAPE' | 'TRANSFERENCIA', monto: string) {
  return {
    id: `e0000000-0000-4000-8000-00000000000${numero}`,
    numero,
    tipo: 'INGRESO',
    concepto: 'MENSUALIDAD',
    metodo,
    monto,
    descripcion: null,
    comprobante: null,
    alumno: ALUMNA,
    registradoPor: LUCIA,
    // 08:50 en Lima.
    registradoEn: '2026-11-22T13:50:00.000Z',
  };
}

function caja(extra: Record<string, unknown> = {}) {
  return {
    id: ID_CAJA,
    fecha: '2026-11-22',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: LUCIA,
    abiertaEn: '2026-11-22T13:30:00.000Z',
    resumen: {
      ingresos: { efectivo: CERO, yape: '88.00', transferencia: CERO },
      egresos: { efectivo: CERO },
      esperado: { efectivo: '100.00', yape: '88.00', transferencia: CERO },
      ultimoMovimiento: 1,
    },
    movimientos: [cobro(1, 'YAPE', '88.00')],
    cierres: [],
    ...extra,
  };
}

/** Un cierre `MIXTO`: falta en efectivo lo que sobra en Yape. */
const CIERRE_MIXTO = {
  numero: 1,
  cerradoPor: LUCIA,
  cerradoEn: '2026-11-22T23:05:00.000Z',
  montoInicial: '100.00',
  ingresos: { efectivo: CERO, yape: '88.00', transferencia: CERO },
  egresos: { efectivo: CERO },
  esperado: { efectivo: '100.00', yape: '88.00', transferencia: CERO },
  desglose: {
    moneda010: 0,
    moneda020: 0,
    moneda050: 0,
    moneda1: 0,
    moneda2: 0,
    moneda5: 0,
    billete10: 0,
    billete20: 1,
    billete50: 0,
    billete100: 0,
    billete200: 0,
  },
  montoDeclarado: '20.00',
  diferencia: '-80.00',
  declaradoYape: '168.00',
  declaradoTransferencia: CERO,
  diferenciaYape: '80.00',
  diferenciaTransferencia: CERO,
  diferenciaTotal: CERO,
  recibidoPor: 'Marta Salas',
  resultado: 'MIXTO',
  observacion: 'Un cobro por Yape anotado en efectivo',
  tardio: false,
  movimientosHasta: 1,
  reapertura: null,
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-22T15:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function servidor(inicial: Record<string, unknown> | null = caja(), extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: inicial } }),
    [RUTA_CIERRE]: () => ({
      estado: 200,
      cuerpo: { caja: caja({ estado: 'CERRADA', cierres: [CIERRE_MIXTO] }) },
    }),
    ...extra,
  });
}

async function abrirCierre(extra: Record<string, Manejador> = {}) {
  const api = servidor(caja(), extra);
  mostrar('/panel/caja');
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Cerrar caja' });
  const campo = (nombre: string) => within(dialogo).getByLabelText(nombre);
  const enviar = () => usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar caja' }));
  return { api, usuario, dialogo, campo, enviar };
}

describe('el diálogo «Cerrar caja» (040, criterio 22)', () => {
  it('cuenta por monedas y billetes con su subtotal; vacío cuenta como cero y el total no se puede escribir', async () => {
    const { usuario, dialogo, campo } = await abrirCierre();
    expect(within(dialogo).getByRole('group', { name: 'Monedas' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('group', { name: 'Billetes' })).toBeInTheDocument();
    const total = campo('Efectivo contado');
    expect(total.tagName).toBe('OUTPUT');
    expect(total).toHaveTextContent('S/ 0.00');
    await usuario.type(campo('Cantidad de billetes de S/ 20'), '4');
    await usuario.type(campo('Cantidad de monedas de S/ 0.10'), '3');
    expect(campo('Cantidad de billetes de S/ 20').closest('li')).toHaveTextContent('S/ 80.00');
    expect(campo('Cantidad de monedas de S/ 0.10').closest('li')).toHaveTextContent('S/ 0.30');
    expect(total).toHaveTextContent('S/ 80.30');
    // Con una cantidad mal escrita no se inventa un total.
    await usuario.type(campo('Cantidad de monedas de S/ 5'), '-1');
    expect(total).toHaveTextContent('—');
    expect(within(dialogo).getByText('Escribe un número entero de 0 a 9999.')).toBeInTheDocument();
  });

  it('Yape y transferencia empiezan vacíos y son obligatorios; el nombre de quien recibe también', async () => {
    const { api, dialogo, campo, enviar } = await abrirCierre();
    expect(campo('Yape declarado (S/)')).toHaveValue('');
    expect(campo('Transferencia declarada (S/)')).toHaveValue('');
    expect(campo('Nombre de quien recibe el efectivo')).toHaveValue('');
    expect(within(dialogo).getAllByText('Si no hubo, escribe 0.')).toHaveLength(2);
    await enviar();
    expect(campo('Yape declarado (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(campo('Transferencia declarada (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(campo('Nombre de quien recibe el efectivo')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByText('Escribe el nombre de quien recibe el efectivo.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_CIERRE)).toHaveLength(0);
  });

  it('explica qué pagos sumar y muestra plegados los cobros que entraron a esta caja, con hora, alumno y monto', async () => {
    const { dialogo } = await abrirCierre();
    expect(
      within(dialogo).getByText(
        'Suma solo los pagos que entraron a esta caja, comprobados en la aplicación; los que siguen por verificar no cuentan.',
      ),
    ).toBeInTheDocument();
    const resumen = within(dialogo).getByText('Cobros por Yape de esta caja (1)');
    expect(resumen.closest('details')).not.toHaveAttribute('open');
    const lista = within(dialogo).getByRole('list', { name: 'Cobros por Yape de esta caja', hidden: true });
    expect(lista).toHaveTextContent('08:50 Valeria Pinto Soto');
    expect(lista).toHaveTextContent('S/ 88.00');
    // Sin cobros por transferencia no hay lista.
    expect(within(dialogo).queryByText(/Cobros por transferencia/)).not.toBeInTheDocument();
  });

  it('si sobra lo mismo que falta, dice la diferencia de cada método, lo explica y exige la observación', async () => {
    const { api, usuario, dialogo, campo, enviar } = await abrirCierre();
    await usuario.type(campo('Cantidad de billetes de S/ 20'), '1');
    await usuario.type(campo('Yape declarado (S/)'), '168');
    await usuario.type(campo('Transferencia declarada (S/)'), '0');
    await usuario.type(campo('Nombre de quien recibe el efectivo'), 'Marta Salas');
    expect(within(dialogo).getByText('Diferencia en efectivo: Faltante de S/ 80.00')).toBeInTheDocument();
    expect(within(dialogo).getByText('Diferencia de Yape: Sobrante de S/ 80.00')).toBeInTheDocument();
    expect(within(dialogo).getByText('Diferencia de transferencia: Cuadra')).toBeInTheDocument();
    expect(within(dialogo).getByText('La caja no cuadra: sobra en un método y falta en otro.')).toBeInTheDocument();
    expect(within(dialogo).getByText(/Lo que sobra es igual a lo que falta/)).toBeInTheDocument();
    await enviar();
    expect(campo('Observación (obligatoria)')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, RUTA_CIERRE)).toHaveLength(0);
  });

  it('con solo la transferencia distinta, la observación ya es obligatoria', async () => {
    const { usuario, dialogo, campo } = await abrirCierre();
    await usuario.type(campo('Cantidad de billetes de S/ 100'), '1');
    await usuario.type(campo('Yape declarado (S/)'), '88');
    await usuario.type(campo('Transferencia declarada (S/)'), '0');
    expect(within(dialogo).getByText('La caja cuadra.')).toBeInTheDocument();
    expect(campo('Observación (opcional)')).toBeInTheDocument();
    await usuario.type(campo('Transferencia declarada (S/)'), '.5');
    expect(campo('Observación (obligatoria)')).toBeInTheDocument();
    expect(within(dialogo).getByText('La caja no cuadra: sobra dinero.')).toBeInTheDocument();
    expect(within(dialogo).queryByText(/Lo que sobra es igual/)).not.toBeInTheDocument();
  });

  it('envía las once cantidades, los dos declarados y el nombre; nunca el total del efectivo', async () => {
    const { api, usuario, campo, enviar } = await abrirCierre();
    await usuario.type(campo('Cantidad de billetes de S/ 100'), '1');
    await usuario.type(campo('Yape declarado (S/)'), '88.00');
    await usuario.type(campo('Transferencia declarada (S/)'), '0');
    await usuario.type(campo('Nombre de quien recibe el efectivo'), '  Marta Salas ');
    await enviar();
    await waitFor(() => expect(llamadas(api, RUTA_CIERRE)).toHaveLength(1));
    const [cuerpo] = llamadas(api, RUTA_CIERRE) as Record<string, unknown>[];
    expect(cuerpo).toEqual({
      claveIdempotencia: expect.any(String) as string,
      desglose: { ...CIERRE_MIXTO.desglose, billete20: 0, billete100: 1 },
      declaradoYape: '88.00',
      declaradoTransferencia: '0',
      recibidoPor: 'Marta Salas',
      ultimoMovimientoVisto: 1,
    });
  });

  it('un 400 de la API sobre una cantidad se muestra en su campo y recibe el foco', async () => {
    const { usuario, campo, enviar } = await abrirCierre({
      [RUTA_CIERRE]: () => ({
        estado: 400,
        cuerpo: {
          codigo: 'SOLICITUD_INVALIDA',
          mensaje: 'Revisa los datos.',
          detalles: { errores: [{ campo: 'desglose.billete100', mensaje: 'La cantidad no vale.' }] },
        },
      }),
    });
    await usuario.type(campo('Cantidad de billetes de S/ 100'), '1');
    await usuario.type(campo('Yape declarado (S/)'), '88');
    await usuario.type(campo('Transferencia declarada (S/)'), '0');
    await usuario.type(campo('Nombre de quien recibe el efectivo'), 'Marta Salas');
    await enviar();
    await waitFor(() => expect(campo('Cantidad de billetes de S/ 100')).toHaveFocus());
    expect(campo('Cantidad de billetes de S/ 100')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('celular y teclado (040, criterio 23)', () => {
  it('cada cantidad tiene su nombre y pide el teclado numérico', async () => {
    const { campo } = await abrirCierre();
    for (const denominacion of DENOMINACIONES_EN_PANTALLA) {
      expect(campo(`Cantidad de ${denominacion}`)).toHaveAttribute('inputmode', 'numeric');
    }
  });

  it('el teclado va de las monedas a los billetes, Yape, transferencia, quién recibe y observación', async () => {
    const { usuario, campo } = await abrirCierre();
    const orden = [
      ...DENOMINACIONES_EN_PANTALLA.map((denominacion) => campo(`Cantidad de ${denominacion}`)),
      campo('Yape declarado (S/)'),
      campo('Transferencia declarada (S/)'),
      campo('Nombre de quien recibe el efectivo'),
      campo('Observación (opcional)'),
    ];
    // El diálogo abre con el foco en la primera cantidad. La lista plegada de cobros está antes de Yape.
    expect(orden[0]).toHaveFocus();
    for (const siguiente of orden.slice(1)) {
      if (siguiente === campo('Yape declarado (S/)')) await usuario.tab();
      await usuario.tab();
      expect(siguiente).toHaveFocus();
    }
  });

  it('Enter en una cantidad pasa a la siguiente, la última a Yape, y no envía el cierre', async () => {
    const { api, usuario, dialogo, campo } = await abrirCierre();
    for (const denominacion of DENOMINACIONES_EN_PANTALLA.slice(1)) {
      await usuario.keyboard('{Enter}');
      expect(campo(`Cantidad de ${denominacion}`)).toHaveFocus();
    }
    await usuario.keyboard('{Enter}');
    expect(campo('Yape declarado (S/)')).toHaveFocus();
    expect(llamadas(api, RUTA_CIERRE)).toHaveLength(0);
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('al fallar la validación, el foco va al primer campo con error', async () => {
    const { usuario, campo, enviar } = await abrirCierre();
    await usuario.type(campo('Cantidad de billetes de S/ 100'), '1');
    await enviar();
    expect(campo('Yape declarado (S/)')).toHaveFocus();
    await usuario.type(campo('Cantidad de monedas de S/ 1'), 'x');
    await enviar();
    expect(campo('Cantidad de monedas de S/ 1')).toHaveFocus();
  });
});

describe('no se pierde el conteo (040, criterio 24)', () => {
  it('con algo escrito, Escape y tocar fuera no cierran el diálogo; «Volver», sí', async () => {
    const { usuario, dialogo, campo } = await abrirCierre();
    await usuario.type(campo('Cantidad de billetes de S/ 20'), '1');
    await usuario.keyboard('{Escape}');
    fireEvent.mouseDown(dialogo.parentElement as HTMLElement);
    expect(screen.getByRole('dialog', { name: 'Cerrar caja' })).toBeInTheDocument();
    expect(campo('Cantidad de billetes de S/ 20')).toHaveValue('1');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sin nada escrito, Escape lo cierra', async () => {
    const { usuario } = await abrirCierre();
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('el resultado del cierre (040, criterio 25)', () => {
  it('muestra los tres métodos, el desglose sin ceros, la insignia y quién recibió, y no dice que cuadra', async () => {
    servidor(caja({ estado: 'CERRADA', cierres: [CIERRE_MIXTO] }));
    mostrar('/panel/caja');
    const resultado = await screen.findByRole('region', { name: 'Resultado del cierre' });
    expect(within(resultado).getByText('Sobra y falta')).toBeInTheDocument();
    expect(within(resultado).getByText('Faltante de S/ 80.00')).toBeInTheDocument();
    expect(within(resultado).getByText('Sobrante de S/ 80.00')).toBeInTheDocument();
    expect(within(resultado).getByText('Yape declarado').nextElementSibling).toHaveTextContent('S/ 168.00');
    expect(within(resultado).getByText('Diferencia total').nextElementSibling).toHaveTextContent('S/ 0.00');
    const conteo = within(resultado).getByRole('list', { name: 'Monedas y billetes contados' });
    expect(within(conteo).getAllByRole('listitem')).toHaveLength(1);
    expect(conteo).toHaveTextContent('1 × billete de S/ 20');
    expect(within(resultado).getByText('Recibido por').nextElementSibling).toHaveTextContent('Marta Salas');
  });
});

describe('apertura y montos en efectivo (040, criterio 26)', () => {
  it('la apertura dice que es lo que entregan el dueño o el administrador, sin proponer ningún monto', async () => {
    const api = servidor(null);
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    const monto = await screen.findByLabelText('Monto inicial (S/)');
    expect(monto).toHaveAccessibleDescription(/lo que te entregan el dueño o el administrador/);
    expect(monto).toHaveAccessibleDescription(/no hay monedas de menos de S\/ 0\.10/);
    expect(monto).toHaveValue('');
    expect(monto).not.toHaveAttribute('placeholder');
    await usuario.type(monto, '12.35');
    await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(monto).toHaveAccessibleDescription(/Escribe, por ejemplo, 12\.30\./);
    expect(llamadas(api, 'POST /api/cajas')).toHaveLength(0);
  });

  it('el egreso explica los S/ 0.10 y no envía un monto con céntimos sueltos', async () => {
    const api = servidor();
    mostrar('/panel/caja');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Registrar egreso' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar egreso' });
    const monto = within(dialogo).getByLabelText('Monto (S/)');
    expect(monto).toHaveAccessibleDescription('En efectivo no hay monedas de menos de S/ 0.10.');
    await usuario.type(within(dialogo).getByLabelText('Descripción'), 'Compra de tizas');
    await usuario.type(monto, '12.35');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar egreso' }));
    expect(monto).toHaveAttribute('aria-invalid', 'true');
    expect(monto).toHaveAccessibleDescription(/Escribe, por ejemplo, 12\.30\./);
    expect(llamadas(api, `POST /api/cajas/${ID_CAJA}/egresos`)).toHaveLength(0);
  });
});
