// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { conBloqueo } from '../../utilidades/escenario-apariencia';
import {
  ACCION_FONDO_ACTUALIZADO,
  ACCION_FONDO_QUITADO,
  archivosDeFondo,
  borrarFilasDeFondo,
  cambiosDeFondo,
  claveDeFondo,
  crearAppFondos,
  datosDe,
  type EscenarioFondos,
  type Forma,
  leerFondo,
  prepararFondos,
  quitarFondo,
  sembrarFondo,
  SQL_INSERTAR_FONDO,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, pngNegro } from '../../utilidades/escenario-logo';
import { existeArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 27 (crítico) y caso límite «dos clics en Guardar imagen»: dos subidas de la misma forma, o una subida y un «quitar», terminan en el estado de la última confirmada, sin 500 y con una auditoría por cambio, también si es la primera imagen. Las
// dos formas, y dos academias, no se mezclan. Con el reloj fijo las auditorías comparten fecha: la cadena se reconstruye con las medidas (cada subida usa un tamaño distinto).

const RONDAS = 3;

describe('criterio 27: cambios de fondo a la vez', () => {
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

  const subir = (lado: number, forma: Forma = 'escritorio', academiaId = esc.e.A.id) =>
    subirFondo(ctx, esc.cookies.superadmin, academiaId, forma, pngNegro(lado, lado));
  const quitar = (forma: Forma = 'escritorio') => quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma);

  /** La fila es nula o apunta a un archivo que existe, y en el almacén queda solo ese archivo de esa forma. */
  async function invariante(forma: Forma = 'escritorio', academiaId = esc.e.A.id): Promise<number | null> {
    const fila = await leerFondo(academiaId, forma);
    const clave = fila?.clave ?? null;
    if (clave !== null)
      expect(existeArchivoDeClave(ctx.raiz, clave), 'la fila apunta a un archivo que no existe').toBe(true);
    const deLaForma = archivosDeFondo(ctx.raiz, academiaId).filter((archivo) => archivo.includes(`/${forma}-`));
    expect(deLaForma, 'el almacén debía quedar con el archivo de la fila y nada más').toEqual(
      clave === null ? [] : [clave],
    );
    return fila?.ancho ?? null;
  }

  /** Las auditorías de dos cambios forman una cadena desde `inicial`; devuelve el ancho final según la cadena. */
  async function cadena(inicial: number | null, total = 2): Promise<number | null> {
    const cambios = (await cambiosDeFondo(esc.e.A.id)).map(datosDe);
    expect(cambios).toHaveLength(total);
    const pendientes = [...cambios];
    let actual = inicial;
    while (pendientes.length > 0) {
      const indice = pendientes.findIndex((c) => (c.antes.tieneFondo ? (c.antes.ancho ?? null) : null) === actual);
      expect(indice, `ninguna auditoría parte de ${actual}: ${JSON.stringify(cambios)}`).toBeGreaterThanOrEqual(0);
      const [siguiente] = pendientes.splice(indice, 1);
      actual = siguiente?.despues.tieneFondo ? (siguiente.despues.ancho ?? null) : null;
    }
    return actual;
  }

  describe('dos subidas de la misma forma', () => {
    it(`las dos primeras (sin fila) responden 200, en ${RONDAS} rondas, con dos auditorías encadenadas y un solo archivo`, async () => {
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        esc = await prepararFondos(ctx);

        const [uno, otro] = await Promise.all([subir(120 + ronda), subir(220 + ronda)]);

        expect([uno.status, otro.status], `ronda ${ronda}: ${uno.texto} ${otro.texto}`).toEqual([200, 200]);
        const final = await invariante();
        expect(await cadena(null), `ronda ${ronda}`).toBe(final);
      }
    });

    it('cruzadas a la fuerza sobre una academia sin fila: 200 las dos y la cadena parte de «sin imagen»', async () => {
      const version = randomUUID();
      const { resultados, todasEsperaron } = await conBloqueo({
        academiaId: esc.e.A.id,
        preparar: (cliente) =>
          cliente.query(SQL_INSERTAR_FONDO, [
            esc.e.A.id,
            'escritorio',
            claveDeFondo(esc.e.A.id, 'escritorio', version),
            version,
            10,
            10,
            10,
          ]),
        enviar: [() => subir(130), () => subir(230)],
      });

      expect(todasEsperaron, 'las dos subidas debían esperar').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      const final = await invariante();
      expect(await cadena(null)).toBe(final);
    });

    it('cruzadas a la fuerza con la fila retenida: 200 las dos, cada «antes» es el «después» de la anterior y se borran los dos reemplazados', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

      const { resultados, todasEsperaron } = await conBloqueo({
        academiaId: esc.e.A.id,
        preparar: (cliente) =>
          cliente.query('SELECT 1 FROM fondos_academia WHERE academia_id = $1::uuid FOR UPDATE', [esc.e.A.id]),
        enviar: [() => subir(140), () => subir(240)],
      });

      expect(todasEsperaron, 'las dos subidas debían esperar el bloqueo de la fila').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      const final = await invariante();
      expect(await cadena(320)).toBe(final);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toHaveLength(2);
    });

    it('dos clics con la misma imagen: las dos 200, con dos auditorías y el mismo resultado visible', async () => {
      const [uno, otro] = await Promise.all([subir(180), subir(180)]);

      expect([uno.status, otro.status]).toEqual([200, 200]);
      for (const respuesta of [uno, otro]) {
        expect(respuesta.body).toMatchObject({ fondos: { escritorio: { ancho: 180, alto: 180 } } });
      }
      expect(await cambiosDeFondo(esc.e.A.id)).toHaveLength(2);
      expect(await invariante()).toBe(180);
    });
  });

  describe('una subida y un «quitar»', () => {
    it(`en ${RONDAS} rondas: 200 y 204, una auditoría de cada una y el estado de la última confirmada`, async () => {
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        esc = await prepararFondos(ctx);
        await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

        const [subida, quitado] = await Promise.all([subir(150 + ronda), quitar()]);

        expect([subida.status, quitado.status], `ronda ${ronda}: ${subida.texto}`).toEqual([200, 204]);
        const final = await invariante();
        expect(await cadena(320), `ronda ${ronda}`).toBe(final);
      }
    });

    it('cruzadas a la fuerza con la fila retenida', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

      const { resultados, todasEsperaron } = await conBloqueo<{ status: number }>({
        academiaId: esc.e.A.id,
        preparar: (cliente) =>
          cliente.query('SELECT 1 FROM fondos_academia WHERE academia_id = $1::uuid FOR UPDATE', [esc.e.A.id]),
        enviar: [() => subir(160), () => quitar()],
      });

      expect(todasEsperaron).toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 204]);
      const final = await invariante();
      expect(await cadena(320)).toBe(final);
    });

    it('dos «quitar»: los dos 204 y una sola auditoría', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');

      const [uno, otro] = await Promise.all([quitar(), quitar()]);

      expect([uno.status, otro.status]).toEqual([204, 204]);
      expect((await cambiosDeFondo(esc.e.A.id)).map((fila) => fila.accion)).toEqual([ACCION_FONDO_QUITADO]);
      expect(await invariante()).toBeNull();
    });
  });

  describe('las dos formas y dos academias no se mezclan', () => {
    it('escritorio y celular a la vez, también las dos primeras', async () => {
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        await borrarFilasDeFondo(esc.e.A.id);
        ctx.vaciarAlmacen();

        const [escritorio, celular] = await Promise.all([subir(160 + ronda), subir(260 + ronda, 'celular')]);

        expect([escritorio.status, celular.status], `ronda ${ronda}`).toEqual([200, 200]);
        expect(await invariante('escritorio'), `ronda ${ronda}`).toBe(160 + ronda);
        expect(await invariante('celular'), `ronda ${ronda}`).toBe(260 + ronda);
      }
      const auditorias = (await cambiosDeFondo(esc.e.A.id)).map(datosDe);
      expect(auditorias).toHaveLength(RONDAS * 2);
      for (const { accion, antes, despues } of auditorias) {
        expect(accion).toBe(ACCION_FONDO_ACTUALIZADO);
        expect(antes.forma).toBe(despues.forma);
        expect(Math.floor((despues.ancho ?? 0) / 100)).toBe(despues.forma === 'escritorio' ? 1 : 2);
      }
    });

    it('A y B a la vez: cada fila, carpeta y auditoría es de la suya', async () => {
      const [deA, deB] = await Promise.all([subir(170), subir(270, 'escritorio', esc.e.B.id)]);

      expect([deA.status, deB.status]).toEqual([200, 200]);
      expect(await invariante('escritorio', esc.e.A.id)).toBe(170);
      expect(await invariante('escritorio', esc.e.B.id)).toBe(270);
      expect((await cambiosDeFondo(esc.e.A.id)).map((fila) => fila.entidad_id)).toEqual([esc.e.A.id]);
      expect((await cambiosDeFondo(esc.e.B.id)).map((fila) => fila.entidad_id)).toEqual([esc.e.B.id]);
    });
  });
});
