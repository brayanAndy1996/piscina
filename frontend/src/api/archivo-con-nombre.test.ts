import { afterEach, describe, expect, it, vi } from 'vitest';
import { pedirArchivoConNombre } from './cliente';

// spec 033, criterio 43 (prueba no protegida): el nombre del archivo viene de `Content-Disposition` y solo si es un nombre sencillo.

function responder(cabecera: string | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response('x', {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            ...(cabecera === null ? {} : { 'Content-Disposition': cabecera }),
          },
        }),
      ),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('pedirArchivoConNombre', () => {
  it('devuelve el contenido y el nombre de la API', async () => {
    responder('attachment; filename="delfines-ingresos-2026-01-01-al-2026-03-31.pdf"');
    const { contenido, nombre } = await pedirArchivoConNombre('/api/x', 'application/pdf');
    expect(nombre).toBe('delfines-ingresos-2026-01-01-al-2026-03-31.pdf');
    expect(await contenido.text()).toBe('x');
  });

  it.each([null, 'attachment', 'attachment; filename="../etc/passwd"', 'attachment; filename=".oculto.pdf"'])(
    'sin un nombre sencillo (%s) devuelve null',
    async (cabecera) => {
      responder(cabecera);
      expect((await pedirArchivoConNombre('/api/x', 'application/pdf')).nombre).toBeNull();
    },
  );
});
