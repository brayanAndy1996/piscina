// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import { codigoDeLogo, instantaneaDeLogo, pngNegro, sembrarLogo } from '../../utilidades/escenario-logo';
import {
  ACCION_QR_ACTUALIZADO,
  ACCION_QR_QUITADO,
  type AppQr,
  borrarFilaQr,
  clavesDeQr,
  crearAppQr,
  type EscenarioQr,
  instantaneaDeQr,
  leerFilaQr,
  prepararEscenarioQr,
  quitarQr,
  sembrarQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import {
  archivosBajo,
  existeArchivoDeClave,
  lineasJson,
  TEXTO_DE_RUTA_EN_EL_ERROR,
} from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';

// Criterio 6.2 (crítico), como los criterios 8 y 9 de 022: el PNG se guarda, fuera de toda transacción, con una clave nueva; luego, una transacción toma el actor vigente y la fila, y audita; el archivo anterior se borra DESPUÉS de confirmar. Si la transacción rechaza ella misma (401), se borra
// el nuevo y la fila no cambia; si el almacén falla al guardar, 500 sin cambios; un borrado que falla deja un `warn` con la academia y el tipo del error, sin la clave ni la ruta, y la respuesta no cambia. Invariante: la fila tiene `clave` nula o apunta a un archivo que existe. Cambios a la vez:
// un único estado final y cada operación confirmada audita una vez. El QR no toca el logo ni el otro almacén (D-23).

const NIVEL_WARN = 40;
const RONDAS = 3;

describe('criterio 6.2: guardar primero, borrar después y cambios a la vez', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppQr;
  let esc: EscenarioQr;

  beforeAll(async () => {
    ctx = await crearAppQr({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioQr(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (lado = 200, cookie = esc.cookies.admin) =>
    subirQr(ctx, cookie, pngNegro(lado, lado), { plazoMs: 25_000 });
  const auditorias = (accion: string, academiaId = esc.e.A.id) => leerAuditoriaDeAcademia(academiaId, accion);
  const avisos = () =>
    lineasJson(lineas).filter(
      (linea) =>
        linea['level'] === NIVEL_WARN && linea['error'] !== undefined && JSON.stringify(linea).includes(esc.e.A.id),
    );

  async function invariante(): Promise<string | null> {
    const clave = (await leerFilaQr(esc.e.A.id))?.clave ?? null;
    if (clave !== null)
      expect(existeArchivoDeClave(ctx.raiz, clave), 'la fila apunta a un archivo que no existe').toBe(true);
    return clave;
  }

  function comprobarAvisoSinSecretos(claves: readonly string[]): void {
    const aviso: Record<string, unknown> = avisos()[0] ?? {};
    expect(aviso['academiaId']).toBe(esc.e.A.id);
    const error = aviso['error'] as Record<string, unknown> | undefined;
    expect(Object.keys(error ?? {})).toEqual(['tipo']);
    for (const secreto of [...claves, 'academias/', TEXTO_DE_RUTA_EN_EL_ERROR]) {
      expect(JSON.stringify(aviso)).not.toContain(secreto);
    }
  }

  it('la primera subida guarda el archivo antes de que la fila exista, fuera de toda transacción, y no borra nada', async () => {
    let filaAlGuardar: unknown = 'sin leer';
    let abiertas = -1;
    ctx.almacenDeLogo.alGuardar = async () => {
      abiertas = await transaccionesAbiertasDeLaApp();
      filaAlGuardar = await leerFilaQr(esc.e.A.id);
    };

    const respuesta = await subir();

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(abiertas).toBe(0);
    expect(filaAlGuardar).toBeUndefined();
    expect(ctx.almacenDeLogo.operaciones('guardar').map((llamada) => llamada.academiaId)).toEqual([esc.e.A.id]);
    expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
    await invariante();
  });

  it('la segunda subida confirma la clave nueva y solo entonces borra la anterior', async () => {
    const anterior = await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    let claveAlBorrar: string | null = null;
    let abiertas = -1;
    ctx.almacenDeLogo.alBorrar = async () => {
      abiertas = await transaccionesAbiertasDeLaApp();
      claveAlBorrar = (await leerFilaQr(esc.e.A.id))?.clave ?? null;
    };

    const respuesta = await subir();

    expect(respuesta.status, respuesta.texto).toBe(200);
    const nueva = await invariante();
    expect(nueva).not.toBe(anterior.clave);
    expect(ctx.almacenDeLogo.llamadas.map((llamada) => llamada.operacion)).toEqual(['guardar', 'borrar']);
    expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
    expect(claveAlBorrar).toBe(nueva);
    expect(abiertas).toBe(0);
    expect(archivosBajo(ctx.raiz)).toEqual([nueva]);
  });

  it('quitar confirma la fila en nulo y solo entonces borra el archivo', async () => {
    const anterior = await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    let claveAlBorrar: string | null = 'sin leer';
    ctx.almacenDeLogo.alBorrar = async () => {
      claveAlBorrar = (await leerFilaQr(esc.e.A.id))?.clave ?? null;
    };

    const respuesta = await quitarQr(ctx, esc.cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(204);
    expect(claveAlBorrar).toBeNull();
    expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
    expect(archivosBajo(ctx.raiz)).toEqual([]);
  });

  it('si el almacén falla al guardar: 500 ERROR_INTERNO sin la ruta, nada cambia y no se audita', async () => {
    const anterior = await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    const antes = await instantaneaDeQr(esc.e.A.id);
    ctx.almacenDeLogo.fallarGuardar = true;

    const respuesta = await subir();

    expect(respuesta.status, respuesta.texto).toBe(500);
    expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
    expect(respuesta.texto).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
    expect(respuesta.texto).not.toContain('academias/');
    expect(await instantaneaDeQr(esc.e.A.id)).toBe(antes);
    expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave]);
    expect(await auditorias(ACCION_QR_ACTUALIZADO)).toEqual([]);
  });

  it('si el borrado falla al subir o al quitar, la respuesta no cambia y queda un warn sin la clave ni la ruta', async () => {
    const anterior = await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    ctx.almacenDeLogo.fallarBorrar = true;

    const subida = await subir(250);
    await esperarHasta(() => avisos().length >= 1);

    expect(subida.status, subida.texto).toBe(200);
    const nueva = await invariante();
    expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave, nueva as string].sort());
    expect(avisos()).toHaveLength(1);
    comprobarAvisoSinSecretos([anterior.clave, nueva as string]);

    lineas.length = 0;
    const quitado = await quitarQr(ctx, esc.cookies.admin);
    await esperarHasta(() => avisos().length >= 1);

    expect(quitado.status, quitado.texto).toBe(204);
    expect((await leerFilaQr(esc.e.A.id))?.clave).toBeNull();
    comprobarAvisoSinSecretos([nueva as string]);
  });

  it('si el administrador deja de estar vigente mientras sube: 401, se borra el archivo nuevo y la fila no cambia', async () => {
    const anterior = await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    const antes = await instantaneaDeQr(esc.e.A.id);

    const { resultado, esperoElBloqueo } = await conFilaRetenida({
      academiaId: esc.e.A.id,
      actorId: esc.e.adminA.id,
      cambio: 'desactivar',
      liberar: 'COMMIT',
      enviar: () => subir(),
    });

    expect(esperoElBloqueo).toBe(true);
    expect(resultado.status, resultado.texto).toBe(401);
    expect(await instantaneaDeQr(esc.e.A.id)).toBe(antes);
    expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave]);
    expect(await auditorias(ACCION_QR_ACTUALIZADO)).toEqual([]);
  });

  it(`dos primeras subidas a la vez responden 200 las dos, en ${RONDAS} rondas, con dos auditorías y un solo archivo`, async () => {
    for (let ronda = 1; ronda <= RONDAS; ronda++) {
      await borrarFilaQr(esc.e.A.id);
      ctx.vaciarAlmacen();
      const antes = (await auditorias(ACCION_QR_ACTUALIZADO)).length;

      const [uno, otro] = await Promise.all([subir(120 + ronda), subir(220 + ronda)]);

      expect([uno.status, otro.status], `${uno.texto} ${otro.texto}`).toEqual([200, 200]);
      const clave = await invariante();
      expect(archivosBajo(ctx.raiz)).toEqual([clave]);
      const nuevas = await auditorias(ACCION_QR_ACTUALIZADO);
      expect(nuevas.length - antes).toBe(2);
    }
  });

  it(`una subida y un «quitar» a la vez, en ${RONDAS} rondas, dejan un estado coherente y una auditoría de cada una`, async () => {
    for (let ronda = 1; ronda <= RONDAS; ronda++) {
      ctx.vaciarAlmacen();
      await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      const actualizadas = (await auditorias(ACCION_QR_ACTUALIZADO)).length;
      const quitadas = (await auditorias(ACCION_QR_QUITADO)).length;

      const [subida, quitado] = await Promise.all([subir(140 + ronda), quitarQr(ctx, esc.cookies.admin)]);

      expect([subida.status, quitado.status], subida.texto).toEqual([200, 204]);
      const clave = await invariante();
      expect(archivosBajo(ctx.raiz)).toEqual(clave === null ? [] : [clave]);
      expect((await auditorias(ACCION_QR_ACTUALIZADO)).length - actualizadas).toBe(1);
      expect((await auditorias(ACCION_QR_QUITADO)).length - quitadas).toBe(1);
    }
  });

  it('dos «quitar» a la vez: los dos 204 y una sola auditoría', async () => {
    await sembrarQr(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

    const [uno, otro] = await Promise.all([quitarQr(ctx, esc.cookies.admin), quitarQr(ctx, esc.cookies.admin)]);

    expect([uno.status, otro.status]).toEqual([204, 204]);
    expect(await auditorias(ACCION_QR_QUITADO)).toHaveLength(1);
    expect(await invariante()).toBeNull();
  });

  it('las subidas de A y de B a la vez no se mezclan', async () => {
    const [deA, deB] = await Promise.all([subir(160), subir(260, esc.cookies.adminB)]);

    expect([deA.status, deB.status]).toEqual([200, 200]);
    expect(await leerFilaQr(esc.e.A.id)).toMatchObject({ ancho: 160 });
    expect(await leerFilaQr(esc.e.B.id)).toMatchObject({ ancho: 260 });
    expect(clavesDeQr(archivosBajo(ctx.raiz), esc.e.A.id)).toHaveLength(1);
    expect(clavesDeQr(archivosBajo(ctx.raiz), esc.e.B.id)).toHaveLength(1);
    expect(await auditorias(ACCION_QR_ACTUALIZADO, esc.e.B.id)).toHaveLength(1);
  });

  it('subir y quitar el QR no toca el logo de la academia', async () => {
    const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
    const antes = await instantaneaDeLogo(esc.e.A.id);

    expect((await subir()).status).toBe(200);
    expect((await quitarQr(ctx, esc.cookies.admin)).status).toBe(204);

    expect(await instantaneaDeLogo(esc.e.A.id)).toBe(antes);
    expect(archivosBajo(ctx.raiz)).toEqual([logo.clave]);
  });
});
