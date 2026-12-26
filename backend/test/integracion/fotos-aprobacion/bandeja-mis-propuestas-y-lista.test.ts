// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_MULTIMEDIA_DEL_PERSONAL,
  type EstadoFoto,
  exigirFuncionalidadDe041b,
  listaDe,
  rutaLista,
  rutaMiniatura,
  sembrarFotosDelMes,
} from '../../utilidades/escenario-multimedia';
import { camposConError, codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, fotoDeE1 } from '../../utilidades/fotos-041b';
import { insertarComentario, insertarPropuestaEvaluacion, RUTA_APROBACIONES } from '../../utilidades/propuestas-041';
import { cumpleElContrato } from '../../utilidades/propuestas-041-d';

// Criterio 46 de la 041b (crítico): la bandeja suma `FOTO` (mes, ancho y alto; la imagen se pide a la ruta de siempre) y «Mis propuestas», también. `GET /api/multimedia/alumnos/{id}` suma `estado` y `motivoRechazo` en cada foto, solo para el personal y el entrenador. `subidasDelMes` incluye las pendientes.
// Lecturas elegidas (como en la 041a): `totales` suma `FOTO` y cuenta todas las pendientes también al filtrar; la foto en la bandeja va en `foto { mes, ancho, alto }` junto a `id`, `tipo`, `creadaEn`, `alumno` y `entrenador`; en «Mis propuestas» la foto tiene las mismas claves que las demás y las rechazadas salen los 30 días desde que se resolvieron (DT-12), aunque sean de otro mes.

describe('la bandeja, «Mis propuestas» y la lista con fotos (criterio 46 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirFuncionalidadDe041b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const hora = (minuto: number) => new Date(Date.UTC(2026, 10, 12, 15, minuto));
  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });

  interface ItemDeBandeja {
    id: string;
    tipo: string;
    creadaEn: string;
    alumno: Record<string, unknown>;
    entrenador: Record<string, unknown>;
    foto?: { mes: string; ancho: number; alto: number };
  }
  interface Bandeja {
    pendientes: ItemDeBandeja[];
    hayMas: boolean;
    totales: Record<string, number>;
  }

  async function bandeja(consulta = '', cookie: string = e.sesiones.secretaria): Promise<Bandeja> {
    const respuesta = await pedir(`${RUTA_APROBACIONES}${consulta}`, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    cumpleElContrato('bandejaDeAprobacionesSchema', respuesta.body);
    return respuesta.body as unknown as Bandeja;
  }

  describe('la bandeja', () => {
    it('trae la foto pendiente con su mes, ancho y alto, mezclada con las demás de la más antigua a la más nueva', async () => {
      const comentario = await insertarComentario({
        academiaId: A(),
        alumnoId: e.x.alumnoId,
        entrenadorId: e.esc.E2.id,
        creadoEn: hora(1),
      });
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE', { creadaEn: hora(2) });
      const evaluacion = await insertarPropuestaEvaluacion({
        academiaId: A(),
        alumnoId: e.x.alumnoId,
        entrenadorId: e.esc.E1.id,
        creadoEn: hora(3),
      });

      const cuerpo = await bandeja();

      expect(cuerpo.pendientes.map((p) => [p.id, p.tipo])).toEqual([
        [comentario, 'COMENTARIO'],
        [foto.id, 'FOTO'],
        [evaluacion, 'EVALUACION'],
      ]);
      expect(cuerpo.pendientes[1]).toEqual({
        id: foto.id,
        tipo: 'FOTO',
        creadaEn: hora(2).toISOString(),
        alumno: { id: e.x.alumnoId, nombres: 'Xiomara', apellidos: 'FotoPropuestaZq', nivel: 'AVANZADO' },
        entrenador: { nombres: e.esc.E1.nombres, apellidos: e.esc.E1.apellidos },
        foto: { mes: '2026-11', ancho: 800, alto: 600 },
      });
      expect(cuerpo.totales).toEqual({ NIVEL: 0, EVALUACION: 1, COMENTARIO: 1, FOTO: 1 });
      expect(cuerpo.hayMas).toBe(false);
    });

    it('la imagen de la tarjeta se pide a la ruta de siempre, también con la secretaria', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');

      const respuesta = await ctx.http.get(rutaMiniatura(foto.id), { cookie: e.sesiones.secretaria });

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(respuesta.cuerpo.equals(foto.bytesMiniatura)).toBe(true);
    });

    it('solo las PENDIENTE: ni aprobadas, rechazadas, a medias, eliminadas ni las de B; sin claves ni DNI', async () => {
      for (const estado of ['VISIBLE', 'RECHAZADA', 'SUBIENDO', 'DESCARTADA', 'ELIMINADA'] as const) {
        await fotoDeE1(ctx, e, estado);
      }
      await fotoDeE1(ctx, e, 'PENDIENTE', { academiaId: e.esc.e.B.id, alumnoId: e.xB.alumnoId, subidoPor: e.EB.id });
      const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE', { alumnoId: e.otro.alumnoId, subidoPor: e.esc.E2.id });

      const respuesta = await pedir(RUTA_APROBACIONES, e.sesiones.admin);
      const cuerpo = await bandeja('', e.sesiones.admin);

      expect(cuerpo.pendientes.map((p) => p.id)).toEqual([pendiente.id]);
      expect(cuerpo.totales['FOTO']).toBe(1);
      for (const prohibido of [pendiente.archivoClave, 'multimedia/foto-', 'miniatura-', e.otro.dni, e.x.dni]) {
        expect(respuesta.texto).not.toContain(prohibido);
      }
    });

    it('la pendiente de un alumno INACTIVO sigue en la bandeja (solo se puede rechazar)', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
      await cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' });

      expect((await bandeja()).pendientes.map((p) => p.id)).toEqual([foto.id]);
    });

    it('?tipo=FOTO trae solo las fotos, con los totales de todos; otro valor es 400', async () => {
      const foto = await fotoDeE1(ctx, e, 'PENDIENTE');
      await insertarComentario({ academiaId: A(), alumnoId: e.x.alumnoId, entrenadorId: e.esc.E1.id });

      const cuerpo = await bandeja('?tipo=FOTO');

      expect(cuerpo.pendientes.map((p) => p.id)).toEqual([foto.id]);
      expect(cuerpo.totales).toEqual({ NIVEL: 0, EVALUACION: 0, COMENTARIO: 1, FOTO: 1 });
      const otro = await pedir(`${RUTA_APROBACIONES}?tipo=VIDEO`, e.sesiones.secretaria);
      expect([otro.status, codigoDe(otro)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(otro)).toContain('tipo');
    });

    it('con 201 fotos pendientes trae 200 (las más antiguas), hayMas true y el total completo', async () => {
      const fotos = await sembrarFotosDelMes(
        ctx,
        { academiaId: A(), alumnoId: e.x.alumnoId, subidoPor: e.esc.E1.id },
        201,
        { estado: 'PENDIENTE' },
      );

      const cuerpo = await bandeja();

      expect(cuerpo.pendientes).toHaveLength(200);
      expect(cuerpo.hayMas).toBe(true);
      expect(cuerpo.totales['FOTO']).toBe(201);
      expect(cuerpo.pendientes.map((p) => p.id)).not.toContain(fotos[200]!.id);
    }, 60_000);
  });

  describe('«Mis propuestas»', () => {
    interface Propuesta {
      id: string;
      tipo: string;
      estado: string;
      motivoRechazo: string | null;
      alumno: Record<string, unknown>;
      creadaEn: string;
      resueltaEn: string | null;
    }
    async function mias(cookie: string = e.sesiones.e1): Promise<Propuesta[]> {
      const respuesta = await pedir('/api/mis-propuestas', cookie);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      cumpleElContrato('misPropuestasSchema', respuesta.body);
      return (respuesta.body as unknown as { propuestas: Propuesta[] }).propuestas;
    }

    it('trae mis pendientes y rechazadas con su motivo, del más nuevo al más antiguo', async () => {
      const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE', { creadaEn: hora(2) });
      const rechazada = await fotoDeE1(ctx, e, 'RECHAZADA', {
        creadaEn: hora(1),
        motivoRechazo: 'Salió movida',
        resueltaEn: hora(30),
      });

      const propuestas = await mias();

      expect(propuestas).toEqual([
        {
          id: pendiente.id,
          tipo: 'FOTO',
          alumno: { id: e.x.alumnoId, nombres: 'Xiomara', apellidos: 'FotoPropuestaZq' },
          estado: 'PENDIENTE',
          motivoRechazo: null,
          creadaEn: hora(2).toISOString(),
          resueltaEn: null,
        },
        {
          id: rechazada.id,
          tipo: 'FOTO',
          alumno: { id: e.x.alumnoId, nombres: 'Xiomara', apellidos: 'FotoPropuestaZq' },
          estado: 'RECHAZADA',
          motivoRechazo: 'Salió movida',
          creadaEn: hora(1).toISOString(),
          resueltaEn: hora(30).toISOString(),
        },
      ]);
    });

    it.each(['VISIBLE', 'ELIMINADA', 'SUBIENDO', 'DESCARTADA'] as const)(
      'no trae mis fotos %s',
      async (estado: EstadoFoto) => {
        await fotoDeE1(ctx, e, estado);

        expect(await mias()).toEqual([]);
      },
    );

    it('una rechazada sale 30 días desde que se resolvió, también si es de otro mes; después ya no', async () => {
      const reciente = await fotoDeE1(ctx, e, 'RECHAZADA', {
        anio: 2026,
        mes: 10,
        creadaEn: enLima('2026-10-20', '09:00'),
        resueltaEn: enLima('2026-10-20', '10:00'),
      });
      const antigua = await fotoDeE1(ctx, e, 'RECHAZADA', {
        anio: 2026,
        mes: 10,
        creadaEn: enLima('2026-10-01', '09:00'),
        resueltaEn: enLima('2026-10-01', '10:00'),
      });

      const ids = (await mias()).map((p) => p.id);

      expect(ids).toContain(reciente.id);
      expect(ids).not.toContain(antigua.id);
    });

    it('nada de otro entrenador ni de un alumno que ya no es visible', async () => {
      await fotoDeE1(ctx, e, 'PENDIENTE');

      expect(await mias(e.sesiones.e2), 'E2 no ve lo de E1').toEqual([]);
      await cambiarAlumno(A(), e.x.alumnoId, { estado: 'INACTIVO' });
      expect(await mias()).toEqual([]);
    });
  });

  describe('la lista de fotos del alumno', () => {
    const lista = async (cookie: string) => pedir(rutaLista(e.x.alumnoId), cookie);

    it('cada foto lleva estado y motivoRechazo, con claves exactas, y el contrato la acepta', async () => {
      await fotoDeE1(ctx, e, 'PENDIENTE');
      await fotoDeE1(ctx, e, 'VISIBLE');
      await fotoDeE1(ctx, e, 'RECHAZADA');

      for (const [quien, cookie] of [
        ['autor', e.sesiones.e1],
        ['otro entrenador', e.sesiones.e2],
        ['secretaria', e.sesiones.secretaria],
        ['administrador', e.sesiones.admin],
      ] as const) {
        const respuesta = await lista(cookie);
        const cuerpo = listaDe(respuesta);
        cumpleElContrato('multimediaDelAlumnoSchema', respuesta.body);
        expect(cuerpo.multimedia.length, quien).toBeGreaterThan(0);
        for (const foto of cuerpo.multimedia) {
          expect(Object.keys(foto).sort(), quien).toEqual(CLAVES_DE_MULTIMEDIA_DEL_PERSONAL);
        }
      }
    });

    it('subidasDelMes cuenta las pendientes de todos los autores (también a quien no las ve) y no las rechazadas, eliminadas ni descartadas', async () => {
      await fotoDeE1(ctx, e, 'VISIBLE');
      await fotoDeE1(ctx, e, 'PENDIENTE');
      await fotoDeE1(ctx, e, 'PENDIENTE', { subidoPor: e.esc.E2.id });
      for (const estado of ['RECHAZADA', 'ELIMINADA', 'DESCARTADA'] as const) await fotoDeE1(ctx, e, estado);

      for (const cookie of [e.sesiones.e1, e.sesiones.e3, e.sesiones.secretaria, e.sesiones.admin]) {
        expect(listaDe(await lista(cookie)).subidasDelMes).toEqual({ usadas: 3, maximo: 20 });
      }
    });
  });
});
