import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { olvidarVersionesDeLogo } from '../../lib/logo';
import {
  archivoDePrueba,
  error,
  llamadas,
  type Manejador,
  mostrar,
  peticiones,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';
import { simularImagenes } from '../../pruebas-logo';
import { cuposAbiertos, RUTA_CUPOS } from './pruebas-cupos';

// Spec 022a, criterios 21 a 23 y 28 (pruebas no protegidas): la sección «Logo» de la configuración, fuera del formulario: el logo vigente o el
// distintivo genérico, elegir una imagen con su vista previa local y sus avisos, «Guardar logo», «Quitar logo» con confirmación, y la versión
// `?v=` que hace que el logo nuevo se vea sin recargar.

const POR_DEFECTO = {
  toleranciaTardanzaMinutos: 10,
  diasPorVencer: 5,
  intentosInicioSesion: 5,
  minutosBloqueo: 15,
  telefono: null,
};
const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: '01 555 0000' },
};
const LOGO_VIGENTE = { ancho: 300, alto: 280, actualizadoEn: '2026-12-15T09:00:00.000Z' };
const LOGO_NUEVO = { ancho: 512, alto: 512, actualizadoEn: '2026-12-16T10:30:00.000Z' };
const DIRECCION = '/api/a/delfines/logo';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  olvidarVersionesDeLogo();
  simularUrlLocal();
});

function comoAdmin(logo: unknown, extra: Record<string, Manejador> = {}) {
  const imagenes = simularImagenes();
  const api = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_CUPOS]: cuposAbiertos,
    'GET /api/configuracion': () => ({ estado: 200, cuerpo: { configuracion: POR_DEFECTO } }),
    'GET /api/configuracion/logo': () => ({ estado: 200, cuerpo: { logo } }),
    ...extra,
  });
  return { api, imagenes };
}

async function abrir() {
  const usuario = userEvent.setup({ applyAccept: false });
  mostrar('/panel/configuracion');
  const titulo = await screen.findByRole('heading', { level: 2, name: 'Logo' });
  const seccion = titulo.closest('section') as HTMLElement;
  return { usuario, seccion };
}

const PNG = () => archivoDePrueba('mi-logo.png', 'image/png', 2000);

describe('la sección «Logo» (criterio 21)', () => {
  it('es una sección propia, fuera del formulario, y no cambia «Guardar cambios»', async () => {
    const { api } = comoAdmin(null);
    const { seccion } = await abrir();
    expect(seccion.closest('form')).toBeNull();
    expect(llamadas(api, 'GET /api/configuracion/logo')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
  });

  it('sin logo: el símbolo de Mybra Tech y «Tu academia todavía no tiene logo.», sin «Quitar logo» ni pedir la imagen', async () => {
    const { imagenes } = comoAdmin(null);
    const { seccion } = await abrir();
    expect(await within(seccion).findByText('Tu academia todavía no tiene logo.')).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: 'Quitar logo' })).not.toBeInTheDocument();
    expect(seccion.querySelectorAll('img[src*="mybratech-simbolo"]')).toHaveLength(1);
    // La cabecera del panel sí pregunta por el logo; la sección sin logo no suma otra pregunta.
    expect(imagenes.pedidas()).toEqual([DIRECCION]);
  });

  it('con logo: el cuadro del logo, sus medidas y «Quitar logo»', async () => {
    const { imagenes } = comoAdmin(LOGO_VIGENTE);
    const { seccion } = await abrir();
    expect(await within(seccion).findByText('Logo actual: 300 × 280 píxeles.')).toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: 'Quitar logo' })).toBeInTheDocument();
    await waitFor(() => expect(imagenes.pedidas().length).toBeGreaterThanOrEqual(2));
    act(() => imagenes.cargar(DIRECCION));
    await waitFor(() => expect(seccion.querySelector('span.size-14 img')).toHaveAttribute('src', DIRECCION));
  });

  it('si no se pudo consultar el logo, no compite con los avisos del formulario y se puede volver a consultar', async () => {
    comoAdmin(null, { 'GET /api/configuracion/logo': () => error('ERROR_INTERNO', 500) });
    const { seccion } = await abrir();
    expect(await within(seccion).findByText('No pudimos consultar el logo de tu academia.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: 'Consultar de nuevo' })).toBeInTheDocument();
  });
});

describe('subir (criterio 22)', () => {
  it('«Elegir imagen» acepta JPG y PNG y la ayuda recomienda un logo cuadrado', async () => {
    comoAdmin(null);
    const { seccion } = await abrir();
    const campo = within(seccion).getByLabelText('Imagen del logo');
    expect(campo).toHaveAttribute('type', 'file');
    expect(campo).toHaveAttribute('accept', 'image/jpeg,image/png');
    expect(within(seccion).getByText('Elegir imagen')).toBeInTheDocument();
    expect(
      within(seccion).getByText(
        'JPG o PNG de hasta 5 MB. Se verá en un cuadro pequeño: un logo cuadrado y con fondo transparente se ve mejor.',
      ),
    ).toBeInTheDocument();
  });

  it('un tipo que no es JPG ni PNG se rechaza junto al campo, sin llamar a la API', async () => {
    const { api } = comoAdmin(null);
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), archivoDePrueba('logo.gif', 'image/gif'));
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('Elige una imagen JPG o PNG.');
    expect(within(seccion).queryByRole('button', { name: 'Guardar logo' })).not.toBeInTheDocument();
    expect(llamadas(api, 'PUT /api/configuracion/logo')).toHaveLength(0);
  });

  it('5 MB exactos pasan; un byte más se rechaza', async () => {
    comoAdmin(null);
    const { usuario, seccion } = await abrir();
    const campo = within(seccion).getByLabelText('Imagen del logo');
    await usuario.upload(campo, archivoDePrueba('grande.png', 'image/png', 5 * 1024 * 1024 + 1));
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('La imagen pesa más de 5 MB.');
    expect(within(seccion).queryByRole('button', { name: 'Guardar logo' })).not.toBeInTheDocument();
    await usuario.upload(campo, archivoDePrueba('justo.png', 'image/png', 5 * 1024 * 1024));
    expect(await within(seccion).findByRole('button', { name: 'Guardar logo' })).toBeInTheDocument();
    expect(within(seccion).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('al elegir una imagen válida muestra su vista previa local con «Guardar logo» y «Cancelar»; «Cancelar» la descarta', async () => {
    comoAdmin(null);
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    const vista = await within(seccion).findByRole('img', { name: 'Vista previa del logo elegido' });
    expect(vista).toHaveAttribute('src', expect.stringMatching(/^blob:/));
    expect(vista).toHaveClass('object-contain');
    expect(within(seccion).getByText('mi-logo.png')).toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: 'Guardar logo' })).toBeEnabled();
    await usuario.click(within(seccion).getByRole('button', { name: 'Cancelar' }));
    expect(within(seccion).queryByRole('img', { name: 'Vista previa del logo elegido' })).not.toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: 'Guardar logo' })).not.toBeInTheDocument();
  });

  it('elegir un logo no cambia «Guardar cambios» ni llama a `PATCH /api/configuracion`', async () => {
    const { api } = comoAdmin(null);
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    expect(llamadas(api, 'PATCH /api/configuracion')).toHaveLength(0);
  });

  it('200: envía la imagen como cuerpo binario, dice «Logo guardado.» y la cabecera pide el logo nuevo con `?v=`', async () => {
    const { api, imagenes } = comoAdmin(null, {
      'PUT /api/configuracion/logo': () => ({ estado: 200, cuerpo: { logo: LOGO_NUEVO } }),
    });
    const { usuario, seccion } = await abrir();
    const archivo = PNG();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), archivo);
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar logo' }));

    expect(await within(seccion).findByRole('status')).toHaveTextContent('Logo guardado.');
    const [envio] = peticiones(api, 'PUT /api/configuracion/logo');
    expect(envio?.body).toBe(archivo);
    expect(envio?.headers).toMatchObject({ 'Content-Type': 'image/png' });
    // La vista previa local se va y queda el logo vigente con sus medidas.
    expect(within(seccion).queryByRole('button', { name: 'Guardar logo' })).not.toBeInTheDocument();
    expect(await within(seccion).findByText('Logo actual: 512 × 512 píxeles.')).toBeInTheDocument();
    // Se ve enseguida: la imagen se pide de nuevo con la versión nueva (criterio 28).
    const nueva = `${DIRECCION}?v=${encodeURIComponent(LOGO_NUEVO.actualizadoEn)}`;
    await waitFor(() => expect(imagenes.pedidas()).toContain(nueva));
    act(() => imagenes.cargar(nueva));
    const cabecera = screen.getByRole('banner');
    await waitFor(() => expect(cabecera.querySelector('img')).toHaveAttribute('src', nueva));
  });

  it('mientras envía, el botón queda desactivado y dice «Guardando…»', async () => {
    let terminar: (() => void) | undefined;
    comoAdmin(null, {
      'PUT /api/configuracion/logo': () =>
        new Promise((resolver) => {
          terminar = () => resolver({ estado: 200, cuerpo: { logo: LOGO_NUEVO } });
        }),
    });
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar logo' }));
    const boton = await within(seccion).findByRole('button', { name: 'Guardando…' });
    expect(boton).toBeDisabled();
    await act(async () => {
      terminar?.();
      await Promise.resolve();
    });
    expect(await within(seccion).findByText('Logo guardado.')).toBeInTheDocument();
  });

  it('400 `IMAGEN_NO_VALIDA`: dice que la imagen no es válida y deja elegir otra', async () => {
    comoAdmin(null, { 'PUT /api/configuracion/logo': () => error('IMAGEN_NO_VALIDA', 400) });
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar logo' }));
    expect(await within(seccion).findByRole('alert')).toHaveTextContent(
      'La imagen no es válida. Sube un JPG o PNG de al menos 100 × 100 píxeles.',
    );
    expect(within(seccion).queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(within(seccion).getByLabelText('Cambiar la imagen')).toBeEnabled();
  });

  it('413: dice el mensaje del peso', async () => {
    comoAdmin(null, { 'PUT /api/configuracion/logo': () => error('CARGA_EXCESIVA', 413) });
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar logo' }));
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('La imagen pesa más de 5 MB.');
  });

  it('otro error: el mensaje general con «Reintentar», que vuelve a enviar la misma imagen', async () => {
    let intento = 0;
    const { api } = comoAdmin(null, {
      'PUT /api/configuracion/logo': () =>
        ++intento === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: { logo: LOGO_NUEVO } },
    });
    const { usuario, seccion } = await abrir();
    await usuario.upload(within(seccion).getByLabelText('Imagen del logo'), PNG());
    await usuario.click(within(seccion).getByRole('button', { name: 'Guardar logo' }));
    expect(await within(seccion).findByRole('alert')).toBeInTheDocument();
    await usuario.click(within(seccion).getByRole('button', { name: 'Reintentar' }));
    expect(await within(seccion).findByText('Logo guardado.')).toBeInTheDocument();
    expect(peticiones(api, 'PUT /api/configuracion/logo')).toHaveLength(2);
    expect(within(seccion).queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('quitar (criterio 23)', () => {
  it('«Quitar logo» abre la confirmación y «Cancelar» no llama a la API', async () => {
    const { api } = comoAdmin(LOGO_VIGENTE);
    const { usuario, seccion } = await abrir();
    await usuario.click(await within(seccion).findByRole('button', { name: 'Quitar logo' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Quitar el logo?' });
    expect(within(dialogo).getByText('Tu academia volverá a mostrar el distintivo genérico.')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, 'DELETE /api/configuracion/logo')).toHaveLength(0);
    expect(within(seccion).getByText('Logo actual: 300 × 280 píxeles.')).toBeInTheDocument();
  });

  it('«Quitar»: 204 → «Logo quitado.», la sección vuelve al distintivo y la cabecera deja de pedir el logo anterior', async () => {
    const { api, imagenes } = comoAdmin(LOGO_VIGENTE, { 'DELETE /api/configuracion/logo': () => ({ estado: 204 }) });
    const { usuario, seccion } = await abrir();
    await usuario.click(await within(seccion).findByRole('button', { name: 'Quitar logo' }));
    await usuario.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quitar' }));

    expect(await within(seccion).findByRole('status')).toHaveTextContent('Logo quitado.');
    expect(llamadas(api, 'DELETE /api/configuracion/logo')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(seccion).getByText('Tu academia todavía no tiene logo.')).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: 'Quitar logo' })).not.toBeInTheDocument();
    // La versión cambió: el navegador no reutiliza la imagen anterior; sin logo (404) el cuadro es el de Mybra Tech.
    await waitFor(() => expect(imagenes.pedidas()).toContain(`${DIRECCION}?v=quitado-1`));
    act(() => imagenes.fallar(`${DIRECCION}?v=quitado-1`));
    expect(screen.getByRole('banner').querySelector('img[src*="/logo"]')).toBeNull();
    expect(screen.getByRole('banner').querySelector('img[src*="mybratech-simbolo"]')).not.toBeNull();
  });

  it('un fallo deja el diálogo abierto con su mensaje y «Quitar» vuelve a intentarlo', async () => {
    let intento = 0;
    comoAdmin(LOGO_VIGENTE, {
      'DELETE /api/configuracion/logo': () => (++intento === 1 ? error('ERROR_INTERNO', 500) : { estado: 204 }),
    });
    const { usuario, seccion } = await abrir();
    await usuario.click(await within(seccion).findByRole('button', { name: 'Quitar logo' }));
    const dialogo = await screen.findByRole('dialog');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar' }));
    expect(await within(dialogo).findByRole('alert')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar' }));
    expect(await within(seccion).findByText('Logo quitado.')).toBeInTheDocument();
  });
});

describe('quién la ve', () => {
  it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
    'el rol %s no ve la sección ni pide el logo de la configuración',
    async (rol) => {
      const imagenes = simularImagenes();
      const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
      mostrar('/panel/configuracion');
      expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Logo' })).not.toBeInTheDocument();
      expect(llamadas(api, 'GET /api/configuracion/logo')).toHaveLength(0);
      // La cabecera sí pide el logo público (criterio 26), pero con una imagen y no con `fetch`.
      expect(imagenes.pedidas()).toContain(DIRECCION);
    },
  );
});
