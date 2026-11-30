import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 015, criterio 33: la lista de códigos con su estado y su uso, el alta y la edición con los esquemas compartidos, los errores de la
// API en su campo y «Desactivar» o «Reactivar». La API se simula; sus criterios los prueba el backend.

const ID_A = 'd1111111-1111-4111-8111-111111111111';
const ID_B = 'd2222222-2222-4222-8222-222222222222';
const ID_C = 'd3333333-3333-4333-8333-333333333333';
const PLAN_1 = 'a1111111-1111-4111-8111-111111111111';
const PLAN_2 = 'a2222222-2222-4222-8222-222222222222';

function descuento(extra: Record<string, unknown> = {}) {
  return {
    id: ID_A,
    codigo: 'VERANO10',
    descripcion: 'Promoción de verano' as string | null,
    tipo: 'PORCENTAJE',
    valor: '10.00',
    fechaInicio: '2026-12-01',
    fechaFin: '2027-03-31',
    usosMaximos: 20,
    usosPorAlumno: 1 as number | null,
    planes: null as { id: string; nombre: string }[] | null,
    activo: true,
    estado: 'VIGENTE',
    usos: 3,
    usosConfirmados: 2,
    montoDescontado: '14.00',
    ...extra,
  };
}

const CODIGO_A = descuento();
const CODIGO_B = descuento({
  id: ID_B,
  codigo: 'BECA20',
  descripcion: null,
  tipo: 'MONTO_FIJO',
  valor: '20.00',
  usosPorAlumno: null,
  planes: [{ id: PLAN_1, nombre: 'Plan 12 clases' }],
  estado: 'AGOTADO',
  usos: 5,
  usosMaximos: 5,
  usosConfirmados: 5,
  montoDescontado: '100.00',
});
const CODIGO_C = descuento({
  id: ID_C,
  codigo: 'ANTIGUO',
  activo: false,
  estado: 'INACTIVO',
  fechaFin: '2026-06-30',
  usos: 0,
  usosConfirmados: 0,
  montoDescontado: '0.00',
});

function plan(id: string, nombre: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    nombre,
    vecesPorSemana: 3,
    clasesPorMes: 12,
    duracionMinutos: 60,
    precio: '120.00',
    diasPermitidos: [1, 3, 5],
    franjasPermitidas: ['08:00'],
    nivelesAplicables: ['BASICO'],
    vigenciaInicio: null,
    vigenciaFin: null,
    activo: true,
    estado: 'VIGENTE',
    ...extra,
  };
}
const PLANES = [plan(PLAN_1, 'Plan 12 clases'), plan(PLAN_2, 'Plan 8 clases', { clasesPorMes: 8 })];

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

type Codigo = ReturnType<typeof descuento>;

/** El valor con dos decimales, como lo devuelve la API (solo para la API simulada de la prueba). */
function conDecimales(texto: string): string {
  const [entera = '0', decimales = ''] = texto.split('.');
  return `${entera}.${decimales.padEnd(2, '0')}`;
}

/** Un servidor de códigos con estado: el `POST` agrega, el `PATCH` mezcla y la lista siempre sale de lo guardado. */
function servidor(inicial: Codigo[] = [CODIGO_A, CODIGO_B, CODIGO_C], extra: Record<string, Manejador> = {}) {
  const estado = { descuentos: inicial };
  const api = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/planes': () => ({ estado: 200, cuerpo: { planes: PLANES } }),
    'GET /api/descuentos': () => ({ estado: 200, cuerpo: { descuentos: estado.descuentos, hayMas: false } }),
    'POST /api/descuentos': (cuerpo) => {
      const pedido = Object.fromEntries(Object.entries(cuerpo as object).filter(([clave]) => clave !== 'planIds'));
      const nuevo = descuento({
        id: 'd5555555-5555-4555-8555-555555555555',
        descripcion: null,
        ...pedido,
        valor: conDecimales(String(pedido['valor'])),
        planes: null,
        usos: 0,
        usosConfirmados: 0,
        montoDescontado: '0.00',
      });
      estado.descuentos = [nuevo, ...estado.descuentos];
      return { estado: 201, cuerpo: { descuento: nuevo } };
    },
    [`PATCH /api/descuentos/${ID_A}`]: (cuerpo) => {
      const cambios = cuerpo as Record<string, unknown>;
      const actual = estado.descuentos.find((d) => d.id === ID_A) ?? CODIGO_A;
      const nuevo = {
        ...actual,
        ...cambios,
        ...(typeof cambios['valor'] === 'string' ? { valor: conDecimales(cambios['valor']) } : {}),
      };
      estado.descuentos = estado.descuentos.map((d) => (d.id === ID_A ? nuevo : d));
      return { estado: 200, cuerpo: { descuento: nuevo } };
    },
    ...extra,
  });
  return { api, estado };
}

describe('menú y permiso (criterio 33)', () => {
  it('el administrador ve «Códigos de descuento» en el inicio y llega a /panel/descuentos', async () => {
    servidor();
    mostrar('/panel');
    const enlace = await screen.findByRole('link', { name: /Códigos de descuento/ });
    expect(enlace).toHaveAttribute('href', '/panel/descuentos');
    await userEvent.setup().click(enlace);
    expect(await screen.findByRole('heading', { level: 1, name: 'Códigos de descuento' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/descuentos');
  });

  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)('el rol %s no ve la opción en el menú', async (rol) => {
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Códigos de descuento/ })).not.toBeInTheDocument();
  });

  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
    'el rol %s que abre /panel/descuentos ve «sin permiso» y no se piden los códigos',
    async (rol) => {
      const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
      mostrar('/panel/descuentos');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Nuevo código' })).not.toBeInTheDocument();
      expect(llamadas(api, 'GET /api/descuentos')).toHaveLength(0);
    },
  );
});

describe('lista de códigos (criterio 33)', () => {
  it('muestra el código, su valor, vigencia, planes, usos, monto descontado y estado', async () => {
    servidor();
    mostrar('/panel/descuentos');
    const tarjetas = await screen.findAllByRole('listitem');
    expect(tarjetas).toHaveLength(3);

    const a = within(tarjetas[0] as HTMLElement);
    expect(a.getByRole('heading', { level: 2, name: 'VERANO10' })).toBeInTheDocument();
    expect(a.getByText('Vigente')).toBeInTheDocument();
    expect(a.getByText('Promoción de verano')).toBeInTheDocument();
    expect(a.getByText('10 %')).toBeInTheDocument();
    expect(a.getByText('Del 01/12/2026 al 31/03/2027')).toBeInTheDocument();
    expect(a.getByText('Planes: Todos los planes')).toBeInTheDocument();
    expect(a.getByText(/3 de 20 usados · hasta 1 vez por alumno/)).toBeInTheDocument();
    expect(a.getByText(/2 usos con pago confirmado/)).toBeInTheDocument();
    expect(a.getByText('S/ 14.00')).toBeInTheDocument();

    const b = within(tarjetas[1] as HTMLElement);
    expect(b.getByText('Agotado')).toBeInTheDocument();
    expect(b.getByText('S/ 20.00')).toBeInTheDocument();
    expect(b.getByText('Planes: Plan 12 clases')).toBeInTheDocument();
    expect(b.getByText('5 de 5 usados')).toBeInTheDocument();
    expect(b.getByText('S/ 100.00')).toBeInTheDocument();

    const c = within(tarjetas[2] as HTMLElement);
    expect(c.getByText('Inactivo')).toBeInTheDocument();
    expect(c.getByRole('button', { name: 'Reactivar el código ANTIGUO' })).toBeInTheDocument();
    expect(a.getByRole('button', { name: 'Desactivar el código VERANO10' })).toBeInTheDocument();
  });

  it('sin códigos, invita a crear el primero', async () => {
    servidor([]);
    mostrar('/panel/descuentos');
    expect(await screen.findByText(/Todavía no hay códigos de descuento/)).toBeInTheDocument();
  });

  it('si no se pueden cargar, lo dice y permite reintentar', async () => {
    let intento = 0;
    servidor([CODIGO_A], {
      'GET /api/descuentos': () =>
        ++intento === 1 ? error('ERROR', 500) : { estado: 200, cuerpo: { descuentos: [CODIGO_A], hayMas: false } },
    });
    mostrar('/panel/descuentos');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los códigos.');
    expect(screen.queryByRole('button', { name: 'Nuevo código' })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'VERANO10' })).toBeInTheDocument();
  });
});

describe('nuevo código (criterios 6, 7 y 33)', () => {
  async function abrirNuevo() {
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo código' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Nuevo código' });
    return { usuario, dialogo };
  }

  async function llenarValido(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.type(screen.getByLabelText('Código'), ' bienvenida-15 ');
    await usuario.type(screen.getByLabelText('Porcentaje'), '15');
    fireEvent.change(screen.getByLabelText('Vale desde'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Vale hasta'), { target: { value: '2026-12-31' } });
    await usuario.type(screen.getByLabelText('Usos máximos'), '50');
  }

  it('muestra el texto normalizado mientras se escribe', async () => {
    servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    const campo = screen.getByLabelText('Código');
    await usuario.type(campo, ' verano-10 ');
    expect(campo).toHaveAccessibleDescription('Se guardará como VERANO10.');
    await usuario.clear(campo);
    await usuario.type(campo, 'VERAÑO10');
    expect(campo).toHaveAccessibleDescription(/De 4 a 20 letras o números/);
  });

  it('valida con los esquemas compartidos y no envía nada', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText('Escribe el código.')).toBeInTheDocument();
    expect(screen.getByText('Escribe el porcentaje.')).toBeInTheDocument();
    expect(screen.getByText('Elige la fecha en que termina.')).toBeInTheDocument();
    expect(screen.getByText('Indica cuántas veces se puede usar.')).toBeInTheDocument();
    expect(screen.getByLabelText('Código')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, 'POST /api/descuentos')).toHaveLength(0);
  });

  it.each([
    ['0', 'El porcentaje debe ser un entero de 1 a 99.'],
    ['100', 'El porcentaje debe ser un entero de 1 a 99.'],
    ['10.5', 'El porcentaje debe ser un entero de 1 a 99.'],
  ])('el porcentaje %s no se envía', async (texto, mensaje) => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    const campo = screen.getByLabelText('Porcentaje');
    await usuario.clear(campo);
    await usuario.type(campo, texto);
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/descuentos')).toHaveLength(0);
  });

  it('un monto fijo con tres decimales no se envía y su ayuda habla de S/ 1.00', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.selectOptions(screen.getByLabelText('Tipo de descuento'), 'MONTO_FIJO');
    const campo = screen.getByLabelText('Monto (S/)');
    expect(campo).toHaveAccessibleDescription(/se cobra S\/ 1\.00/);
    await usuario.type(campo, '5.555');
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText(/El monto fijo debe tener hasta dos decimales/)).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/descuentos')).toHaveLength(0);
  });

  it('una fecha final anterior a la inicial se rechaza junto a la fecha final', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    fireEvent.change(screen.getByLabelText('Vale hasta'), { target: { value: '2026-11-01' } });
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText('La fecha final no puede ser anterior a la fecha inicial.')).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/descuentos')).toHaveLength(0);
  });

  it('con «Solo algunos planes» pide elegir al menos uno', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.click(screen.getByLabelText('Todos los planes'));
    expect(await screen.findByLabelText('Plan 12 clases')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText(/Elige al menos un plan/)).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/descuentos')).toHaveLength(0);
  });

  it('crea el código normalizado, con usosPorAlumno y planIds en null, y lo muestra en la lista', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));

    expect(await screen.findByText('Código «BIENVENIDA15» creado.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, 'POST /api/descuentos')).toEqual([
      {
        codigo: 'BIENVENIDA15',
        tipo: 'PORCENTAJE',
        valor: '15',
        fechaInicio: '2026-12-01',
        fechaFin: '2026-12-31',
        usosMaximos: 50,
        usosPorAlumno: null,
        planIds: null,
        activo: true,
      },
    ]);
    expect(await screen.findByRole('heading', { level: 2, name: 'BIENVENIDA15' })).toBeInTheDocument();
  });

  it('con planes elegidos y un límite por alumno, los envía como texto y números', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.type(screen.getByLabelText('Descripción (opcional)'), 'Para amigos');
    await usuario.type(screen.getByLabelText('Usos por alumno (opcional)'), '2');
    await usuario.click(screen.getByLabelText('Todos los planes'));
    await usuario.click(await screen.findByLabelText('Plan 8 clases'));
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    await screen.findByText('Código «BIENVENIDA15» creado.');
    expect(llamadas(api, 'POST /api/descuentos')).toEqual([
      expect.objectContaining({ descripcion: 'Para amigos', usosPorAlumno: 2, planIds: [PLAN_2] }),
    ]);
  });

  it('muestra el código repetido junto al campo del código', async () => {
    servidor([CODIGO_A], { 'POST /api/descuentos': () => error('CODIGO_DESCUENTO_DUPLICADO', 409) });
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText(/Ya hay un código con ese texto en tu academia/)).toBeInTheDocument();
    expect(screen.getByLabelText('Código')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('muestra los errores 400 de la API junto a su campo', async () => {
    servidor([CODIGO_A], {
      'POST /api/descuentos': () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'fechaFin', mensaje: 'La fecha final no es válida.' }] }),
    });
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText('La fecha final no es válida.')).toBeInTheDocument();
    expect(screen.getByLabelText('Vale hasta')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un error del servidor se muestra en general y deja el diálogo abierto', async () => {
    servidor([CODIGO_A], { 'POST /api/descuentos': () => error('ERROR', 500) });
    mostrar('/panel/descuentos');
    const { usuario } = await abrirNuevo();
    await llenarValido(usuario);
    await usuario.click(screen.getByRole('button', { name: 'Crear código' }));
    expect(await screen.findByText(/No se pudo contactar al servidor/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('editar, desactivar y reactivar (criterios 9 y 33)', () => {
  async function abrirEdicion(codigo: string) {
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: `Editar el código ${codigo}` }));
    const dialogo = await screen.findByRole('dialog', { name: 'Editar código' });
    return { usuario, dialogo };
  }

  it('abre con los valores del código, el texto no se puede cambiar y el porcentaje va sin decimales', async () => {
    servidor();
    mostrar('/panel/descuentos');
    await abrirEdicion('VERANO10');
    expect(screen.getByLabelText('Código')).toHaveValue('VERANO10');
    expect(screen.getByLabelText('Código')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Porcentaje')).toHaveValue('10');
    expect(screen.getByLabelText('Usos máximos')).toHaveValue('20');
    expect(screen.getByLabelText('Usos por alumno (opcional)')).toHaveValue('1');
    expect(screen.getByLabelText('Todos los planes')).toBeChecked();
    expect(screen.getByLabelText('Código activo')).toBeChecked();
  });

  it('sin cambios no envía nada y lo dice', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirEdicion('VERANO10');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('No hay cambios que guardar.')).toBeInTheDocument();
    expect(llamadas(api, `PATCH /api/descuentos/${ID_A}`)).toHaveLength(0);
  });

  it('envía solo lo editado, quita la descripción con null y el límite por alumno vacío con null', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirEdicion('VERANO10');
    await usuario.clear(screen.getByLabelText('Porcentaje'));
    await usuario.type(screen.getByLabelText('Porcentaje'), '12');
    await usuario.clear(screen.getByLabelText('Descripción (opcional)'));
    await usuario.clear(screen.getByLabelText('Usos por alumno (opcional)'));
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Código «VERANO10» guardado.')).toBeInTheDocument();
    expect(llamadas(api, `PATCH /api/descuentos/${ID_A}`)).toEqual([
      { valor: '12', descripcion: null, usosPorAlumno: null },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('al cambiar el tipo envía también el valor', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const { usuario } = await abrirEdicion('VERANO10');
    await usuario.selectOptions(screen.getByLabelText('Tipo de descuento'), 'MONTO_FIJO');
    await usuario.clear(screen.getByLabelText('Monto (S/)'));
    await usuario.type(screen.getByLabelText('Monto (S/)'), '15.50');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Código «VERANO10» guardado.');
    expect(llamadas(api, `PATCH /api/descuentos/${ID_A}`)).toEqual([{ tipo: 'MONTO_FIJO', valor: '15.50' }]);
  });

  it('usos máximos menores que los usados: el error de la API sale junto al campo con los usos actuales', async () => {
    servidor([CODIGO_A], {
      [`PATCH /api/descuentos/${ID_A}`]: () => error('USOS_MENORES_QUE_LOS_USADOS', 409, { usos: 3 }),
    });
    mostrar('/panel/descuentos');
    const { usuario } = await abrirEdicion('VERANO10');
    await usuario.clear(screen.getByLabelText('Usos máximos'));
    await usuario.type(screen.getByLabelText('Usos máximos'), '2');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(
      await screen.findByText('El código ya tiene 3 usos: los usos máximos no pueden ser menos.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Usos máximos')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('«Desactivar» manda activo en false y la lista muestra el aviso', async () => {
    const { api } = servidor();
    mostrar('/panel/descuentos');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Desactivar el código VERANO10' }));
    expect(await screen.findByText('Código «VERANO10» desactivado.')).toBeInTheDocument();
    expect(llamadas(api, `PATCH /api/descuentos/${ID_A}`)).toEqual([{ activo: false }]);
    expect(await screen.findByRole('button', { name: 'Reactivar el código VERANO10' })).toBeInTheDocument();
  });

  it('«Reactivar» manda activo en true', async () => {
    const { api } = servidor([CODIGO_A, CODIGO_B, CODIGO_C], {
      [`PATCH /api/descuentos/${ID_C}`]: () => ({ estado: 200, cuerpo: { descuento: { ...CODIGO_C, activo: true } } }),
    });
    mostrar('/panel/descuentos');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Reactivar el código ANTIGUO' }));
    expect(await screen.findByText('Código «ANTIGUO» reactivado.')).toBeInTheDocument();
    expect(llamadas(api, `PATCH /api/descuentos/${ID_C}`)).toEqual([{ activo: true }]);
  });

  it('si desactivar falla, lo dice en la fila', async () => {
    servidor([CODIGO_A], { [`PATCH /api/descuentos/${ID_A}`]: () => error('ERROR', 500) });
    mostrar('/panel/descuentos');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Desactivar el código VERANO10' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
  });
});
