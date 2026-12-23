import { textosConsentimiento, VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';

// Spec 015, criterio 34: el código de descuento en el resumen del formulario público: «Aplicar» cotiza con el código, «Quitar» vuelve al total sin
// descuento, el envío lleva el total con descuento y el motivo de cada rechazo. La API se simula; los criterios de la API los prueba el backend.

const NOMBRE = 'Academia de Natación Los Delfines';
const P2 = 'a1111111-1111-4111-8111-111111111111';
const C_LUN_17 = 'c1111111-1111-4111-8111-111111111111';
const C_MIE_18 = 'c3333333-3333-4333-8333-333333333333';
const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';

const PLAN_2 = {
  id: P2,
  nombre: 'Plan 2 veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '90.00',
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['17:00', '18:00'],
  nivelesAplicables: ['BASICO', 'INTERMEDIO'],
};

const CLASES = [
  { id: C_LUN_17, nivel: 'BASICO', diaSemana: 1, horaInicio: '17:00', horaFin: '18:00', cuposRestantes: 5 },
  { id: C_MIE_18, nivel: 'BASICO', diaSemana: 3, horaInicio: '18:00', horaFin: '19:00', cuposRestantes: 5 },
];

const OFERTA = {
  academia: { nombre: NOMBRE, telefono: '987654321' },
  mes: '2026-11',
  hoy: '2026-11-20',
  planes: [PLAN_2],
  clases: CLASES,
  consentimientos: {
    version: VERSION_CONSENTIMIENTOS,
    textos: textosConsentimiento(NOMBRE, { menor: false }),
    textosMenor: textosConsentimiento(NOMBRE, { menor: true }),
  },
};

const COTIZACION = {
  mes: '2026-11',
  fechaInicio: '2026-11-20',
  fechaFin: '2026-11-30',
  clasesRestantes: 3,
  clasesTotales: 3,
  clasesPorMes: 8,
  precioPlan: '90.00',
  monto: '34.00',
  esProporcional: true,
};

const DESCUENTO = {
  codigo: 'VERANO10',
  tipo: 'PORCENTAJE',
  valor: '10.00',
  totalSinDescuento: '34.00',
  montoDescontado: '3.00',
  total: '31.00',
};

const CREADA = {
  codigo: 'AQ-7F3K9X',
  token: TOKEN,
  enlace: `/a/delfines/solicitud/${TOKEN}`,
  estado: 'PENDIENTE_PAGO',
  reservaVenceEn: '2026-11-21T20:30:00.000Z',
  cotizacion: COTIZACION,
};

const POST_COTIZACION = 'POST /api/a/delfines/inscripcion/cotizacion';
const POST_ENVIO = 'POST /api/a/delfines/inscripcion';

function noAplicable(motivo: string) {
  return error('DESCUENTO_NO_APLICABLE', 409, { motivo });
}

/** Una cotización que responde con el descuento solo si el pedido trae un código. */
const cotizacionConCodigo: Manejador = (cuerpo) => {
  const { codigoDescuento } = cuerpo as { codigoDescuento?: string };
  return {
    estado: 200,
    cuerpo: codigoDescuento ? { cotizacion: COTIZACION, descuento: DESCUENTO } : { cotizacion: COTIZACION },
  };
};

function servidor(extra: Record<string, Manejador> = {}) {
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
    'GET /api/a/delfines/inscripcion?mes=2026-11': () => ({ estado: 200, cuerpo: OFERTA }),
    [POST_COTIZACION]: cotizacionConCodigo,
    [POST_ENVIO]: (cuerpo) => {
      const { inscripcion } = cuerpo as { inscripcion: { codigoDescuento?: string } };
      return {
        estado: 201,
        cuerpo: inscripcion.codigoDescuento
          ? { solicitud: { ...CREADA, cotizacion: COTIZACION }, descuento: DESCUENTO }
          : { solicitud: CREADA },
      };
    },
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
});

type Usuario = ReturnType<typeof userEvent.setup>;

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

async function siguiente(user: Usuario, titulo: string) {
  await user.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByRole('heading', { name: titulo });
}

/** Recorre el formulario de una persona mayor de edad hasta el resumen. */
async function llegarAlResumen(user: Usuario) {
  mostrar('/a/delfines/inscripcion');
  await screen.findByRole('heading', { name: 'Datos personales del alumno' });
  escribir('Nombres', 'Lucía Fernanda');
  escribir('Apellidos', 'Prado Quispe');
  escribir('DNI', '45678912');
  escribir('Fecha de nacimiento', '2000-05-10');
  escribir('Celular', '987 654 321');
  await siguiente(user, 'Ficha médica');
  await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
  escribir('Nombre del contacto', 'Marta Prado');
  escribir('Celular del contacto', '955443322');
  await siguiente(user, 'Plan y horario');
  await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
  await user.click(screen.getByLabelText(/Plan 2 veces/));
  await user.click(within(screen.getByRole('group', { name: 'Lunes' })).getByLabelText(/17:00 a 18:00/));
  await user.click(within(screen.getByRole('group', { name: 'Miércoles' })).getByLabelText(/18:00 a 19:00/));
  await siguiente(user, 'Foto (opcional)');
  await siguiente(user, 'Resumen y confirmación');
}

async function aplicar(user: Usuario, texto: string) {
  await user.type(screen.getByLabelText('Código de descuento'), texto);
  await user.click(screen.getByRole('button', { name: 'Aplicar' }));
}

async function aceptarYEnviar(user: Usuario, boton = 'Enviar inscripción') {
  await user.click(screen.getByLabelText(/Acepto el tratamiento de datos personales/));
  await user.click(screen.getByLabelText(/Acepto el deslinde de responsabilidad/));
  await user.click(screen.getByRole('button', { name: boton }));
}

function cuerpoDeEnvio(api: ReturnType<typeof simularApi>, posicion = 0) {
  return llamadas(api, POST_ENVIO)[posicion] as { inscripcion: Record<string, unknown> };
}

describe('Código de descuento en el formulario (criterio 34)', () => {
  it('ofrece «¿Tienes un código de descuento?» en el resumen y, sin código, no manda ninguna clave nueva', async () => {
    const api = servidor();
    const user = userEvent.setup();
    await llegarAlResumen(user);
    expect(screen.getByRole('heading', { name: '¿Tienes un código de descuento?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('S/ 34.00')).toBeInTheDocument();

    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(llamadas(api, POST_COTIZACION)).toEqual([
      { planId: P2, nivel: 'BASICO', claseIds: [C_LUN_17, C_MIE_18], mes: '2026-11' },
    ]);
    expect(cuerpoDeEnvio(api).inscripcion).toEqual({
      planId: P2,
      claseIds: [C_LUN_17, C_MIE_18],
      mes: '2026-11',
      montoMostrado: '34.00',
    });
  });

  it('«Aplicar» cotiza con el código y muestra precio, descuento y total que dio la API', async () => {
    const api = servidor();
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, '  verano-10 ');

    expect(await screen.findByText(/aplicado\./)).toHaveTextContent('Código VERANO10 aplicado.');
    expect(llamadas(api, POST_COTIZACION)[1]).toEqual({
      planId: P2,
      nivel: 'BASICO',
      claseIds: [C_LUN_17, C_MIE_18],
      mes: '2026-11',
      codigoDescuento: 'verano-10',
    });
    const monto = within(screen.getByRole('region', { name: 'Monto a pagar' }));
    expect(monto.getByText('S/ 31.00', { selector: 'p' })).toBeInTheDocument();
    const lineas = within(monto.getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 34.00');
    expect(lineas.getByText('Descuento VERANO10 (10 %)').nextElementSibling).toHaveTextContent('−S/ 3.00');
    expect(lineas.getByText('Total').nextElementSibling).toHaveTextContent('S/ 31.00');
    expect(screen.getByRole('button', { name: 'Quitar' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Código de descuento')).not.toBeInTheDocument();
  });

  it('envía el total con descuento como montoMostrado y el código aplicado, y la confirmación lo muestra', async () => {
    const api = servidor();
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'verano10');
    await screen.findByText(/aplicado\./);
    await aceptarYEnviar(user);

    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api).inscripcion).toEqual({
      planId: P2,
      claseIds: [C_LUN_17, C_MIE_18],
      mes: '2026-11',
      montoMostrado: '31.00',
      codigoDescuento: 'VERANO10',
    });
    const monto = within(screen.getByRole('region', { name: 'Monto a pagar' }));
    expect(monto.getByText('S/ 31.00', { selector: 'p' })).toBeInTheDocument();
    expect(monto.getByText('Descuento VERANO10 (10 %)')).toBeInTheDocument();
    expect(screen.getByText(/Paga S\/ 31\.00 en recepción/)).toBeInTheDocument();
  });

  it('«Quitar» vuelve al total sin descuento y el envío ya no lleva el código', async () => {
    const api = servidor();
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'VERANO10');
    await user.click(await screen.findByRole('button', { name: 'Quitar' }));

    expect(screen.getByLabelText('Código de descuento')).toHaveValue('');
    const monto = within(screen.getByRole('region', { name: 'Monto a pagar' }));
    expect(monto.getByText('S/ 34.00', { selector: 'p' })).toBeInTheDocument();
    expect(monto.queryByText(/Descuento VERANO10/)).not.toBeInTheDocument();
    await aceptarYEnviar(user);
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api).inscripcion).toEqual({
      planId: P2,
      claseIds: [C_LUN_17, C_MIE_18],
      mes: '2026-11',
      montoMostrado: '34.00',
    });
  });

  it.each([
    ['NO_EXISTE', 'Ese código no existe. Revisa que esté bien escrito.'],
    ['NO_VIGENTE', 'Ese código está fuera de su fecha de vigencia.'],
    ['NO_APLICA_AL_PLAN', 'Ese código no aplica al plan elegido.'],
    ['AGOTADO', 'Ese código ya no tiene usos disponibles.'],
    ['LIMITE_DEL_ALUMNO', 'Este alumno ya usó ese código el máximo de veces.'],
  ])('si la API responde %s, el mensaje sale junto al campo y el total no cambia', async (motivo, mensaje) => {
    servidor({
      [POST_COTIZACION]: (cuerpo) =>
        (cuerpo as { codigoDescuento?: string }).codigoDescuento
          ? noAplicable(motivo)
          : { estado: 200, cuerpo: { cotizacion: COTIZACION } },
    });
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'MALO1234');

    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(screen.getByLabelText('Código de descuento')).toHaveAttribute('aria-invalid', 'true');
    expect(within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('S/ 34.00')).toBeInTheDocument();
  });

  it('un código vacío no pide nada y Enter aplica sin enviar el formulario', async () => {
    const api = servidor();
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(screen.getByText('Escribe el código.')).toBeInTheDocument();
    expect(llamadas(api, POST_COTIZACION)).toHaveLength(1);

    await user.type(screen.getByLabelText('Código de descuento'), 'verano10{Enter}');
    expect(await screen.findByText(/aplicado\./)).toBeInTheDocument();
    expect(llamadas(api, POST_ENVIO)).toHaveLength(0);
  });

  it('si el código deja de aplicar en el envío, muestra el motivo y ofrece seguir sin el código con el total sin descuento', async () => {
    let intento = 0;
    const api = servidor({
      [POST_ENVIO]: () => (++intento === 1 ? noAplicable('AGOTADO') : { estado: 201, cuerpo: { solicitud: CREADA } }),
    });
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'VERANO10');
    await screen.findByText(/aplicado\./);
    await aceptarYEnviar(user);

    expect(
      await screen.findByText(/Ese código ya no tiene usos disponibles\. Puedes continuar sin el código\./),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continuar sin el código' }));
    expect(screen.getByText(/Quitamos el código\. El total ahora es S\/ 34\.00/)).toBeInTheDocument();
    expect(screen.queryByText(/aplicado\./)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar el nuevo monto y enviar' }));

    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api, 0).inscripcion).toMatchObject({ montoMostrado: '31.00', codigoDescuento: 'VERANO10' });
    expect(cuerpoDeEnvio(api, 1).inscripcion).toEqual({
      planId: P2,
      claseIds: [C_LUN_17, C_MIE_18],
      mes: '2026-11',
      montoMostrado: '34.00',
    });
  });

  it('ante MONTO_CAMBIO con descuento, vuelve a cotizar con lo que trae la API y pide confirmar el nuevo total', async () => {
    let intento = 0;
    const nueva = { ...COTIZACION, monto: '40.00' };
    const descuentoNuevo = { ...DESCUENTO, totalSinDescuento: '40.00', montoDescontado: '4.00', total: '36.00' };
    const api = servidor({
      [POST_ENVIO]: () =>
        ++intento === 1
          ? error('MONTO_CAMBIO', 409, { cotizacion: nueva, descuento: descuentoNuevo })
          : { estado: 201, cuerpo: { solicitud: { ...CREADA, cotizacion: nueva }, descuento: descuentoNuevo } },
    });
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'VERANO10');
    await screen.findByText(/aplicado\./);
    await aceptarYEnviar(user);

    expect(await screen.findByText(/Antes: S\/ 31\.00\. Ahora: S\/ 36\.00\./)).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('S/ 36.00', { selector: 'p' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar el nuevo monto y enviar' }));
    await screen.findByRole('heading', { name: 'Tu solicitud quedó registrada' });
    expect(cuerpoDeEnvio(api, 1).inscripcion).toMatchObject({ montoMostrado: '36.00', codigoDescuento: 'VERANO10' });
  });

  it('al volver al plan y cotizar de nuevo, el código sigue en la cotización; si ya no aplica, sigue sin él y lo dice', async () => {
    let intento = 0;
    const api = servidor({
      [POST_COTIZACION]: (cuerpo) => {
        intento += 1;
        const { codigoDescuento } = cuerpo as { codigoDescuento?: string };
        // La primera sin código (paso del plan), la segunda aplica el código, la tercera (de nuevo en el plan) ya no lo acepta.
        if (intento === 3 && codigoDescuento) return noAplicable('NO_APLICA_AL_PLAN');
        return cotizacionConCodigo(cuerpo);
      },
    });
    const user = userEvent.setup();
    await llegarAlResumen(user);
    await aplicar(user, 'VERANO10');
    await screen.findByText(/aplicado\./);

    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await screen.findByRole('heading', { name: 'Plan y horario' });
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByRole('heading', { name: 'Foto (opcional)' });
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByRole('heading', { name: 'Resumen y confirmación' });

    const pedidos = llamadas(api, POST_COTIZACION) as Record<string, unknown>[];
    expect(pedidos).toHaveLength(4);
    expect(pedidos[2]).toMatchObject({ codigoDescuento: 'VERANO10' });
    expect(pedidos[3]).not.toHaveProperty('codigoDescuento');
    expect(screen.getByText('Ese código no aplica al plan elegido. Seguimos sin descuento.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Monto a pagar' })).getByText('S/ 34.00', { selector: 'p' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar' })).not.toBeInTheDocument();
  });
});
