// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type CajaDePrueba,
  cookiesDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  HOY,
  codigoDe,
} from '../../utilidades/caja';
import { type AppHistorial, crearAppHistorial, idsDeLista, rutaPdf } from '../../utilidades/caja-historial';
import { crearCajaCerradaDePrueba } from '../../utilidades/caja-turnos';
import { tieneFormaDePdf } from '../../utilidades/pdf';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';
import { randomUUID } from 'node:crypto';

// Criterio 30 (crítico, sección 2.1, D-39 punto 4): con `VER_REPORTES_FINANCIEROS: SU_CAJA`, la lista, el detalle y el PDF muestran a la secretaria las cajas que abrió y las que cerró alguna vez (cierres
// anteriores a este cambio). Ya no ve la caja abierta de otra persona ni la caja de hoy de otra persona (cambia DR-9 y DR-13 de 006): su detalle y su PDF responden el 404 de PQ1. El ADMIN ve todas. Una
// sola función de alcance para las tres rutas (y para la 030b).

describe('el alcance de la secretaria en el historial (criterio 30)', () => {
  let ctx: AppHistorial;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  const cajas: Record<string, CajaDePrueba> = {};

  beforeAll(async () => {
    ctx = await crearAppHistorial();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const s1 = e.secretariaA;
    const s2 = e.secretariaA2;
    // c1: la abrió y la cerró S1. c2: la abrió S2 y la cerró S1 (un cierre anterior al cambio). c3: la abrió S2 y la cerró el administrador.
    // c6: la abrió S1 y la cerró el administrador. c4: la abrió S2 y sigue abierta (de otro día). c5: de hoy, abierta por el segundo administrador.
    // c7: de hoy, abierta por S1. Las cerradas se crean antes que las abiertas (una abierta por persona).
    cajas['c1'] = await crearCajaCerradaDePrueba(e.A.id, s1.id, { fecha: '2026-11-03' });
    cajas['c2'] = await crearCajaCerradaDePrueba(e.A.id, s2.id, { fecha: '2026-11-04', cerradaPor: s1.id });
    cajas['c3'] = await crearCajaCerradaDePrueba(e.A.id, s2.id, { fecha: '2026-11-05', cerradaPor: e.adminA.id });
    cajas['c6'] = await crearCajaCerradaDePrueba(e.A.id, s1.id, { fecha: '2026-11-06', cerradaPor: e.adminA.id });
    cajas['c4'] = await crearCajaDePrueba(e.A.id, s2.id, { fecha: '2026-11-09' });
    cajas['c5'] = await crearCajaDePrueba(e.A.id, e.adminA2.id, { fecha: HOY });
    cajas['c7'] = await crearCajaDePrueba(e.A.id, s1.id, { fecha: HOY });
    cajas['deB'] = await crearCajaCerradaDePrueba(e.B.id, e.secretariaB.id, { fecha: '2026-11-04' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const idsDe = (nombres: string[]) => nombres.map((nombre) => (cajas[nombre] as CajaDePrueba).id).sort();

  it('criterio 30: la lista de la secretaria trae las cajas que abrió (c1, c6, c7) y las que cerró alguna vez (c2), y ninguna otra: ni la abierta de otro día ni la de hoy de otra persona', async () => {
    const respuesta = await ctx.http.get('/api/cajas', cookies.secretaria);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(idsDeLista(respuesta).sort()).toEqual(idsDe(['c1', 'c2', 'c6', 'c7']));
  });

  it('criterio 30: la lista de la otra secretaria trae lo suyo (c2, c3, c4: las que abrió) y nada de lo de S1', async () => {
    const respuesta = await ctx.http.get('/api/cajas', cookies.secretaria2);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(idsDeLista(respuesta).sort()).toEqual(idsDe(['c2', 'c3', 'c4']));
  });

  it('criterio 30: el administrador ve todas las cajas de A (nunca las de B)', async () => {
    const respuesta = await ctx.http.get('/api/cajas', cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(idsDeLista(respuesta).sort()).toEqual(idsDe(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']));
  });

  it.each([
    ['c1', 'la abrió y la cerró'],
    ['c2', 'la cerró aunque la abrió otra persona'],
    ['c6', 'la abrió aunque la cerró el administrador'],
    ['c7', 'es su caja abierta de hoy'],
  ])('criterio 30: el detalle de %s (%s) responde 200 a la secretaria', async (nombre) => {
    const caja = cajas[nombre] as CajaDePrueba;

    const respuesta = await ctx.http.get(`/api/cajas/${caja.id}`, cookies.secretaria);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((respuesta.body?.['caja'] as { id: string }).id).toBe(caja.id);
  });

  it.each([
    ['c3', 'la abrió y la cerró otra gente'],
    ['c4', 'la caja abierta de otro día de otra persona'],
    ['c5', 'la caja de hoy de otra persona'],
    ['deB', 'una caja de B'],
  ])(
    'criterio 30: el detalle de %s (%s) responde a la secretaria el mismo 404 que un id inexistente',
    async (nombre) => {
      const caja = cajas[nombre] as CajaDePrueba;

      const respuesta = await ctx.http.get(`/api/cajas/${caja.id}`, cookies.secretaria);
      const inexistente = await ctx.http.get(`/api/cajas/${randomUUID()}`, cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      expect(respuesta.body).toEqual(inexistente.body);
    },
  );

  it('criterio 30: el administrador ve el detalle de las cajas de todas las personas, también la abierta de otro día y la de hoy de otra persona', async () => {
    for (const nombre of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) {
      const respuesta = await ctx.http.get(`/api/cajas/${(cajas[nombre] as CajaDePrueba).id}`, cookies.admin);
      expect(respuesta.status, `${nombre}: ${respuesta.texto}`).toBe(200);
    }
  });

  it('criterio 30: el PDF del cierre de una caja que la secretaria abrió o cerró se descarga; el de las demás responde 404 como un id inexistente', async () => {
    for (const nombre of ['c1', 'c2', 'c6']) {
      const respuesta = await ctx.http.get(rutaPdf((cajas[nombre] as CajaDePrueba).id, 1), cookies.secretaria);
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      expect(tieneFormaDePdf(respuesta.cuerpo)).toBe(true);
    }
    const inexistente = await ctx.http.get(rutaPdf(randomUUID(), 1), cookies.secretaria);
    const ajena = await ctx.http.get(rutaPdf((cajas['c3'] as CajaDePrueba).id, 1), cookies.secretaria);

    expect(ajena.status, ajena.texto).toBe(404);
    expect(ajena.body).toEqual(inexistente.body);
  });

  it('criterio 30: el administrador descarga el PDF de cualquier cierre de A', async () => {
    for (const nombre of ['c1', 'c2', 'c3', 'c6']) {
      const respuesta = await ctx.http.get(rutaPdf((cajas[nombre] as CajaDePrueba).id, 1), cookies.admin);
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
    }
  });
});
