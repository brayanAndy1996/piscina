// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_GALERIA,
  CLAVES_DE_MULTIMEDIA,
  exigirFuncionalidadDe041b,
  galeriaDe,
  idsDe,
  RUTA_MI_GALERIA,
  rutaAprobarFoto,
  rutaRechazarFoto,
  subirYAceptar,
} from '../../utilidades/escenario-multimedia';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, fotoDeE1 } from '../../utilidades/fotos-041b';

// Criterio 45 de la 041b (crítico, D-14): `GET /api/mi-panel/multimedia` conserva su contrato: solo `VISIBLE`, sin estado, sin contar pendientes. Es idéntica byte a byte antes y después de que suban o rechacen una suya.

describe('la galería del alumno no cambia con lo pendiente (criterio 45 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirFuncionalidadDe041b(ctx);
    await fotoDeE1(ctx, e, 'VISIBLE');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const galeria = () => ctx.http.get(RUTA_MI_GALERIA, { cookie: e.x.cookie });
  const resolver = (ruta: string, cuerpo: unknown) =>
    pedirCrudo(ctx.app, 'POST', ruta, { cookie: e.sesiones.secretaria, cuerpo });

  it('antes, después de que un entrenador sube, y después de que la rechazan, es idéntica byte a byte', async () => {
    const antes = await galeria();
    expect(idsDe(galeriaDe(antes)), 'control: tiene la visible').toHaveLength(1);

    const foto = await subirYAceptar(ctx, e.x.alumnoId, e.sesiones.e1);
    const trasSubir = await galeria();
    expect(trasSubir.texto).toBe(antes.texto);

    const rechazo = await resolver(rutaRechazarFoto(foto.id), { motivo: 'La foto sale movida' });
    expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);
    expect((await galeria()).texto).toBe(antes.texto);
  });

  it('con pendientes, rechazadas, eliminadas y a medias sembradas, no cambia un byte', async () => {
    const antes = await galeria();

    for (const estado of ['PENDIENTE', 'PENDIENTE', 'RECHAZADA', 'SUBIENDO', 'DESCARTADA'] as const) {
      await fotoDeE1(ctx, e, estado);
    }
    await fotoDeE1(ctx, e, 'ELIMINADA', { eliminadaDesde: 'PENDIENTE' });

    expect((await galeria()).texto).toBe(antes.texto);
  });

  it('solo cambia al aprobar, y sin estado ni motivo en ninguna foto', async () => {
    const antes = await galeria();
    const pendiente = await fotoDeE1(ctx, e, 'PENDIENTE');
    expect((await galeria()).texto).toBe(antes.texto);

    const aprobacion = await resolver(rutaAprobarFoto(pendiente.id), {});
    expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);

    const despues = await galeria();
    const cuerpo = galeriaDe(despues);
    expect(idsDe(cuerpo)).toContain(pendiente.id);
    expect(idsDe(cuerpo)).toHaveLength(2);
    expect(Object.keys(despues.body!).sort()).toEqual(CLAVES_DE_LA_GALERIA);
    for (const foto of cuerpo.multimedia) expect(Object.keys(foto).sort()).toEqual(CLAVES_DE_MULTIMEDIA);
  });
});
