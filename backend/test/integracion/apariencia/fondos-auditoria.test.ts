// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_FONDO_ACTUALIZADO,
  ACCION_FONDO_QUITADO,
  cambiosDeFondo,
  crearAppFondos,
  datosDe,
  type EscenarioFondos,
  type Forma,
  leerFondo,
  prepararFondos,
  quitarFondo,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, pedirLogo, pngNegro } from '../../utilidades/escenario-logo';
import { IP_RE } from '../../utilidades/inscripciones';

// Criterio 28 (crítico, RN-22, RNF-06): `FONDO_DE_ACADEMIA_ACTUALIZADO` y `FONDO_DE_ACADEMIA_QUITADO` en la auditoría de esa academia, con actor `SUPERADMIN`, IP y, antes y después, `{ forma, tieneFondo, ancho, alto }`. Nunca la imagen, la clave, la
// versión ni el nombre del archivo. El administrador las ve como «Cambió la imagen de fondo» y «Quitó la imagen de fondo», con la forma («Escritorio» o «Celular»).

const CLAVES_PERMITIDAS = ['alto', 'ancho', 'forma', 'tieneFondo'];

describe('criterio 28: la auditoría de las imágenes de fondo', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos();
  });
  beforeEach(async () => {
    esc = await prepararFondos(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (forma: Forma, ancho: number, alto: number) =>
    subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma, pngNegro(ancho, alto), {
      headers: { 'content-disposition': 'attachment; filename="mi-foto-secreta.png"' },
    });
  const quitar = (forma: Forma) => quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma);

  const comprobarComun = (fila: FilaAuditoria) => {
    expect(fila).toMatchObject({
      actor_tipo: 'SUPERADMIN',
      actor_id: esc.e.superadmin.id,
      entidad_id: esc.e.A.id,
      motivo: null,
    });
    expect(fila.ip).toMatch(IP_RE);
  };
  const comprobarSinSecretos = (fila: FilaAuditoria, secretos: readonly string[]) => {
    for (const datos of [fila.datos_antes, fila.datos_despues]) {
      expect(Object.keys(datos as object).every((clave) => CLAVES_PERMITIDAS.includes(clave))).toBe(true);
    }
    const texto = JSON.stringify([fila.datos_antes, fila.datos_despues]);
    expect(texto.length, 'los datos no caben para una imagen').toBeLessThan(300);
    for (const secreto of [...secretos, 'academias/', '.jpg', '.png', 'mi-foto-secreta', 'base64']) {
      expect(texto, `la auditoría lleva ${secreto}`).not.toContain(secreto);
    }
  };

  it('la primera imagen: sin imagen antes y las medidas guardadas después', async () => {
    const respuesta = await subir('escritorio', 3840, 2160);
    expect(respuesta.status, respuesta.texto).toBe(200);
    const fila = await leerFondo(esc.e.A.id, 'escritorio');

    const cambios = await cambiosDeFondo(esc.e.A.id);

    expect(cambios).toHaveLength(1);
    const [cambio] = cambios as [FilaAuditoria];
    expect(cambio.accion).toBe(ACCION_FONDO_ACTUALIZADO);
    comprobarComun(cambio);
    const { antes, despues } = datosDe(cambio);
    expect(antes).toMatchObject({ forma: 'escritorio', tieneFondo: false });
    expect(antes.ancho ?? null).toBeNull();
    expect(antes.alto ?? null).toBeNull();
    expect(despues).toEqual({ forma: 'escritorio', tieneFondo: true, ancho: 1920, alto: 1080 });
    comprobarSinSecretos(cambio, [fila?.clave as string, fila?.version as string]);
    expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
  });

  it('cambiar y quitar auditan con las medidas anteriores y las nuevas, por forma', async () => {
    await subir('celular', 300, 600);
    const versiones = [(await leerFondo(esc.e.A.id, 'celular'))?.version as string];
    await subir('celular', 400, 800);
    versiones.push((await leerFondo(esc.e.A.id, 'celular'))?.version as string);
    expect((await quitar('celular')).status).toBe(204);

    const cambios = await cambiosDeFondo(esc.e.A.id);

    expect(cambios).toHaveLength(3);
    for (const fila of cambios) {
      comprobarComun(fila);
      comprobarSinSecretos(fila, versiones);
    }
    const datos = cambios.map(datosDe);
    expect(datos).toContainEqual({
      accion: ACCION_FONDO_ACTUALIZADO,
      antes: { forma: 'celular', tieneFondo: true, ancho: 300, alto: 600 },
      despues: { forma: 'celular', tieneFondo: true, ancho: 400, alto: 800 },
    });
    const quitado = datos.find((d) => d.accion === ACCION_FONDO_QUITADO);
    expect(quitado?.antes).toEqual({ forma: 'celular', tieneFondo: true, ancho: 400, alto: 800 });
    expect(quitado?.despues).toMatchObject({ forma: 'celular', tieneFondo: false });
    expect(quitado?.despues.ancho ?? null).toBeNull();
    expect(quitado?.despues.alto ?? null).toBeNull();
  });

  it('el administrador de la academia las ve con su nombre y la forma, sin datos que el catálogo no conozca', async () => {
    await subir('escritorio', 300, 200);
    await subir('celular', 200, 300);
    await quitar('celular');
    const cambios = await cambiosDeFondo(esc.e.A.id);
    expect(cambios).toHaveLength(3);
    const ids = new Map(cambios.map((fila) => [fila.id, fila]));

    for (const [id, fila] of ids) {
      const respuesta = await pedirLogo(ctx, 'GET', `/api/auditoria/${id}`, { cookie: esc.cookies.admin });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const detalle = respuesta.body as unknown as {
        operacion: string;
        tipo: string;
        hayOtrosDatos: boolean;
        sobre: string | null;
        datos: { dato: string; antes?: string; despues?: string }[];
      };
      const { forma } = datosDe(fila).despues;
      expect(detalle.operacion).toBe(
        fila.accion === ACCION_FONDO_QUITADO ? 'Quitó la imagen de fondo' : 'Cambió la imagen de fondo',
      );
      expect(detalle.tipo).toBe('Configuración');
      expect(detalle.hayOtrosDatos).toBe(false);
      const texto = `${detalle.sobre ?? ''} ${detalle.datos.map((d) => `${d.antes ?? ''} ${d.despues ?? ''}`).join(' ')}`;
      expect(texto).toContain(forma === 'escritorio' ? 'Escritorio' : 'Celular');
      expect(respuesta.texto).not.toContain('.jpg');
    }
  });
});
