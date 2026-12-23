// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import {
  AlmacenObservableDePrueba,
  type AppCarnet,
  cambiarAlumno,
  crearAppCarnet,
} from '../../utilidades/escenario-carnet';
import {
  exigirModeloDe041b,
  type EstadoFoto,
  type FotoSembrada,
  galeriaDe,
  idsDe,
  listaDe,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaLista,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
} from '../../utilidades/escenario-multimedia';
import { codigoDe } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, fotoDeE1 } from '../../utilidades/fotos-041b';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 38 de la 041b (crítico, RN-19, D-43): quién ve cada foto, en la lista, el archivo y la miniatura; todo lo demás es el 404 idéntico del criterio 5 de la 014, sin tocar el almacén.
// | Estado | AD y S | Su autor | Otro entrenador | El alumno | Otro alumno, B |
// | PENDIENTE | sí | sí | 404 | 404 | 404 |
// | VISIBLE | sí | sí | sí | sí | 404 |
// | RECHAZADA | no | en su lista, con el motivo y sin imagen | 404 | 404 | 404 |
// | SUBIENDO, DESCARTADA, ELIMINADA | no | no | 404 | 404 | 404 |
// Para el entrenador, siempre que el alumno sea visible. Sus rechazadas salen en la lista solo durante el mes en que las subió. El alumno recibe 404 en la miniatura y el archivo de una pendiente aunque tenga el id.
// Escenario: el alumno X está en la clase de E2 y la autora de las fotos es E1 (no es de sus clases); así «otro entrenador» (E2, que sí tiene a X en su clase, y E3) es el caso más exigente.
// Lecturas elegidas: la «sin imagen» de la rechazada es el mismo 404 en sus dos archivos, también para su autor; las rutas `/api/multimedia/…` de un alumno son 403 (criterio 3 de la 014), así que la columna «el alumno» se prueba en `/api/mi-panel/…`; el «mes en que las subió» es el `anio` y `mes` de la fila;
// con el alumno `INACTIVO`, el personal (AD y S) sigue viendo lo que veía y el entrenador (autor o no) recibe 404, y el alumno ve sus `VISIBLE` (DR-4 de la 011).

const TODOS_LOS_ESTADOS: readonly EstadoFoto[] = [
  'PENDIENTE',
  'VISIBLE',
  'RECHAZADA',
  'SUBIENDO',
  'DESCARTADA',
  'ELIMINADA',
];

type Quien = 'admin' | 'secretaria' | 'autor' | 'otroEntrenador' | 'sinClases';
const PERSONAL: readonly Quien[] = ['admin', 'secretaria', 'autor', 'otroEntrenador', 'sinClases'];

/** La tabla del criterio 38 para las rutas de archivo del personal. */
const VE_EL_ARCHIVO: Readonly<Record<EstadoFoto, readonly Quien[]>> = {
  PENDIENTE: ['admin', 'secretaria', 'autor'],
  VISIBLE: PERSONAL,
  RECHAZADA: [],
  SUBIENDO: [],
  DESCARTADA: [],
  ELIMINADA: [],
};
/** Y para la lista: la rechazada sale además en la de su autor. */
const EN_LA_LISTA: Readonly<Record<EstadoFoto, readonly Quien[]>> = {
  ...VE_EL_ARCHIVO,
  RECHAZADA: ['autor'],
};

describe('quién ve cada foto (criterio 38 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;
  let fotos: Record<EstadoFoto, FotoSembrada>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ envolverAlmacen: (real) => new AlmacenObservableDePrueba(real) });
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    fotos = {} as Record<EstadoFoto, FotoSembrada>;
    for (const estado of TODOS_LOS_ESTADOS) {
      fotos[estado] = await fotoDeE1(ctx, e, estado, {
        ...(estado === 'RECHAZADA' ? { motivoRechazo: 'MotivoDeLaRechazadaZq' } : {}),
      });
    }
    await exigirModeloDe041b();
    lecturas().length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const lecturas = () => (ctx.almacen as unknown as AlmacenObservableDePrueba).lecturas;
  const cookie = (quien: Quien): string =>
    ({
      admin: e.sesiones.admin,
      secretaria: e.sesiones.secretaria,
      autor: e.sesiones.e1,
      otroEntrenador: e.sesiones.e2,
      sinClases: e.sesiones.e3,
    })[quien];
  const pedir = (ruta: string, c: string) => ctx.http.get(ruta, { cookie: c });
  const lista = (c: string, alumnoId: string = e.x.alumnoId) => pedir(rutaLista(alumnoId), c);
  /** El 404 de referencia: el de un id que no existe. */
  const el404 = async (ruta: string, c: string) => (await pedir(ruta, c)).texto;

  async function esperar404Identico(ruta: string, referencia: string, c: string, contexto: string): Promise<void> {
    const respuesta = await pedir(ruta, c);
    expect([respuesta.status, codigoDe(respuesta)], `${contexto}: ${respuesta.texto.slice(0, 160)}`).toEqual([
      404,
      'NO_ENCONTRADO',
    ]);
    expect(respuesta.texto, `${contexto}: el mismo cuerpo que un id que no existe`).toBe(referencia);
  }

  describe('la lista del personal y del entrenador', () => {
    it.each(PERSONAL)('con la sesión de %s trae exactamente los estados que dice la tabla', async (quien) => {
      const respuesta = await lista(cookie(quien));

      const esperadas = TODOS_LOS_ESTADOS.filter((estado) => EN_LA_LISTA[estado].includes(quien));
      expect(idsDe(listaDe(respuesta)).sort()).toEqual(esperadas.map((estado) => fotos[estado].id).sort());
    });

    it('cada foto lleva su estado, y la rechazada de su autor, el motivo; las demás, motivoRechazo null', async () => {
      const respuesta = listaDe(await lista(e.sesiones.e1));

      const porId = new Map(respuesta.multimedia.map((foto) => [foto.id, foto]));
      for (const estado of ['PENDIENTE', 'VISIBLE', 'RECHAZADA'] as const) {
        expect(porId.get(fotos[estado].id), estado).toMatchObject({
          estado,
          motivoRechazo: estado === 'RECHAZADA' ? 'MotivoDeLaRechazadaZq' : null,
        });
      }
    });

    it('recepción no recibe las rechazadas ni su motivo', async () => {
      for (const c of [e.sesiones.admin, e.sesiones.secretaria]) {
        const respuesta = await lista(c);

        expect(idsDe(listaDe(respuesta))).not.toContain(fotos.RECHAZADA.id);
        expect(respuesta.texto).not.toContain('MotivoDeLaRechazadaZq');
      }
    });

    it('otro entrenador no recibe la pendiente, el motivo ni la rechazada', async () => {
      const respuesta = await lista(e.sesiones.e2);

      expect(idsDe(listaDe(respuesta))).toEqual([fotos.VISIBLE.id]);
      expect(respuesta.texto).not.toContain('MotivoDeLaRechazadaZq');
    });

    it('la academia B no ve nada de A: su administrador, su secretaria y su entrenador reciben 404 en la lista', async () => {
      for (const [quien, c] of [
        ['adminB', e.sesiones.adminB],
        ['secretariaB', e.sesiones.secretariaB],
        ['entrenadorB', e.sesiones.eb],
      ] as const) {
        const respuesta = await lista(c);

        expect([respuesta.status, codigoDe(respuesta)], `${quien}: ${respuesta.texto.slice(0, 120)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
      }
    });

    it('el superadministrador recibe 401 y los alumnos 403 en la lista del personal', async () => {
      expect((await lista(e.sesiones.superadmin)).status).toBe(401);
      for (const alumno of [e.x, e.otro]) expect((await lista(alumno.cookie)).status).toBe(403);
    });
  });

  describe('el archivo y la miniatura del personal', () => {
    it.each(TODOS_LOS_ESTADOS)(
      'una %s: 200 con sus bytes para quien dice la tabla y el 404 idéntico, sin tocar el almacén, para los demás',
      async (estado) => {
        const foto = fotos[estado];
        for (const [ruta, bytes] of [
          [rutaArchivo, foto.bytes],
          [rutaMiniatura, foto.bytesMiniatura],
        ] as const) {
          for (const quien of PERSONAL) {
            const contexto = `${quien} ${estado} ${ruta(foto.id)}`;
            const referencia = await el404(ruta(randomUUID()), cookie(quien));
            lecturas().length = 0;
            if (VE_EL_ARCHIVO[estado].includes(quien)) {
              const respuesta = await pedir(ruta(foto.id), cookie(quien));
              expect(respuesta.status, `${contexto}: ${respuesta.texto.slice(0, 120)}`).toBe(200);
              expect(respuesta.cuerpo.equals(bytes), `${contexto}: los bytes guardados`).toBe(true);
            } else {
              await esperar404Identico(ruta(foto.id), referencia, cookie(quien), contexto);
              expect(lecturas(), `${contexto}: sin leer el almacén`).toEqual([]);
            }
          }
        }
      },
    );

    it.each(TODOS_LOS_ESTADOS)(
      'una %s de A con las sesiones de B es el 404 idéntico, sin tocar el almacén',
      async (estado) => {
        for (const ruta of [rutaArchivo, rutaMiniatura]) {
          for (const [quien, c] of [
            ['adminB', e.sesiones.adminB],
            ['secretariaB', e.sesiones.secretariaB],
            ['entrenadorB', e.sesiones.eb],
          ] as const) {
            const referencia = await el404(ruta(randomUUID()), c);
            lecturas().length = 0;

            await esperar404Identico(ruta(fotos[estado].id), referencia, c, `${quien} ${estado}`);

            expect(lecturas()).toEqual([]);
          }
        }
      },
    );
  });

  describe('el panel del alumno', () => {
    it('la galería de X trae solo la VISIBLE y no lleva estado ni motivo; la de otro alumno y la de B, ninguna de estas', async () => {
      const deX = await pedir(RUTA_MI_GALERIA, e.x.cookie);
      expect(idsDe(galeriaDe(deX))).toEqual([fotos.VISIBLE.id]);
      expect(deX.texto).not.toContain('MotivoDeLaRechazadaZq');

      for (const alumno of [e.otro, e.xB]) {
        expect(idsDe(galeriaDe(await pedir(RUTA_MI_GALERIA, alumno.cookie)))).toEqual([]);
      }
    });

    it.each(TODOS_LOS_ESTADOS)(
      'una %s: su alumno, otro alumno y el de B piden el archivo y la miniatura por el id',
      async (estado) => {
        const foto = fotos[estado];
        for (const [ruta, bytes] of [
          [rutaMiArchivo, foto.bytes],
          [rutaMiMiniatura, foto.bytesMiniatura],
        ] as const) {
          for (const [quien, alumno] of [
            ['su alumno', e.x],
            ['otro alumno', e.otro],
            ['el alumno de B', e.xB],
          ] as const) {
            const contexto = `${quien} ${estado}`;
            const referencia = await el404(ruta(randomUUID()), alumno.cookie);
            lecturas().length = 0;
            if (estado === 'VISIBLE' && quien === 'su alumno') {
              const respuesta = await pedir(ruta(foto.id), alumno.cookie);
              expect(respuesta.status, contexto).toBe(200);
              expect(respuesta.cuerpo.equals(bytes), contexto).toBe(true);
            } else {
              await esperar404Identico(ruta(foto.id), referencia, alumno.cookie, contexto);
              expect(lecturas(), `${contexto}: sin leer el almacén`).toEqual([]);
            }
          }
        }
      },
    );
  });

  describe('las rechazadas salen en la lista de su autor solo en el mes en que las subió', () => {
    const idsDeE1 = async (c: string) => idsDe(listaDe(await lista(c)));

    it('una rechazada de octubre no sale en noviembre', async () => {
      const deOctubre = await fotoDeE1(ctx, e, 'RECHAZADA', {
        anio: 2026,
        mes: 10,
        creadaEn: enLima('2026-10-20', '10:00:00.000'),
      });

      const ids = await idsDeE1(e.sesiones.e1);

      expect(ids).toContain(fotos.RECHAZADA.id);
      expect(ids).not.toContain(deOctubre.id);
    });

    it('la de noviembre sale el 30/11 a las 23:59 de Lima y deja de salir el 1/12; la pendiente sigue', async () => {
      const antes = enLima('2026-11-30', '23:59:00.000');
      ctx.reloj.fijar(antes);
      expect(await idsDeE1(cookieDeUsuario(e.esc.E1, antes))).toContain(fotos.RECHAZADA.id);

      const despues = enLima('2026-12-01', '00:00:00.000');
      ctx.reloj.fijar(despues);
      const ids = await idsDeE1(cookieDeUsuario(e.esc.E1, despues));

      expect(ids).not.toContain(fotos.RECHAZADA.id);
      expect(ids).toContain(fotos.PENDIENTE.id);
    });
  });

  describe('«siempre que el alumno sea visible»', () => {
    it('con el alumno INACTIVO, el autor y los demás entrenadores reciben 404 en la lista y en los archivos de su pendiente y de su visible; recepción sigue viendo', async () => {
      await cambiarAlumno(e.esc.e.A.id, e.x.alumnoId, { estado: 'INACTIVO' });

      for (const c of [e.sesiones.e1, e.sesiones.e2]) {
        const respuesta = await lista(c);
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
        for (const foto of [fotos.PENDIENTE, fotos.VISIBLE]) {
          for (const ruta of [rutaArchivo(foto.id), rutaMiniatura(foto.id)]) {
            const archivo = await pedir(ruta, c);
            expect([archivo.status, codigoDe(archivo)], ruta).toEqual([404, 'NO_ENCONTRADO']);
          }
        }
      }
      for (const c of [e.sesiones.admin, e.sesiones.secretaria]) {
        expect(idsDe(listaDe(await lista(c))).sort()).toEqual([fotos.PENDIENTE.id, fotos.VISIBLE.id].sort());
        expect((await pedir(rutaArchivo(fotos.PENDIENTE.id), c)).status).toBe(200);
      }
      expect(idsDe(galeriaDe(await pedir(RUTA_MI_GALERIA, e.x.cookie)))).toEqual([fotos.VISIBLE.id]);
    });
  });
});
