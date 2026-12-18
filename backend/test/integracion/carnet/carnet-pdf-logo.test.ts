import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AlmacenObservableDePrueba,
  type AppCarnet,
  carnetDe,
  crearAlumnoPorPago,
  crearAppCarnet,
  type EscenarioDelCarnet,
  GeneradorDeCarnetDePrueba,
  prepararEscenarioDelCarnet,
  RUTA_MI_CARNET_PDF,
  rutaCarnet,
  rutaCarnetPdf,
} from '../../utilidades/escenario-carnet';
import { pngSolido, sembrarLogo } from '../../utilidades/escenario-logo';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Spec 022b, criterio 31 (prueba obligatoria, no protegida): el PDF del carnet recibe el logo de la academia de la sesión. La fila de `logos_academia` se lee en la transacción del carnet y el archivo
// después de cerrarla; si el archivo no se puede leer, el PDF sale sin logo y queda un `warn` con la academia y el tipo del error (sin la clave ni la ruta). Sin logo, nada cambia. `GET …/carnet` (JSON) no lee el logo.

const MENSAJE_DEL_AVISO = 'No se pudo leer el logo de la academia para el carnet';

describe('el logo en el PDF del carnet (022b, criterio 31)', () => {
  const generador = new GeneradorDeCarnetDePrueba();
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let observable: AlmacenObservableDePrueba;
  let esc: EscenarioDelCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      generador,
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      envolverAlmacen: (real) => {
        observable = new AlmacenObservableDePrueba(real);
        return observable;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelCarnet(ctx);
    generador.modo = 'falso';
    generador.llamadas.length = 0;
    generador.transaccionesAbiertas.length = 0;
    observable.lecturas.length = 0;
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pdf = (alumnoId: string) => ctx.http.get(rutaCarnetPdf(alumnoId), { cookie: esc.cookies.secretaria });
  const logoRecibido = (): unknown => generador.llamadas.at(-1)?.['logo'];
  const avisos = () =>
    lineasJson(lineas).filter((linea) => String(linea['msg'] ?? linea['message']) === MENSAJE_DEL_AVISO);

  it('con logo: el generador recibe los bytes del archivo de la academia de la sesión, leídos sin transacciones abiertas', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);
    const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { png: await pngSolido(120, 80) });

    const respuesta = await pdf(alumno.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Buffer.isBuffer(logoRecibido())).toBe(true);
    expect((logoRecibido() as Buffer).equals(logo.png)).toBe(true);
    expect(observable.lecturas.map((lectura) => [lectura.academiaId, lectura.clave])).toEqual([
      [esc.e.A.id, logo.clave],
    ]);
    expect(observable.lecturas[0]?.transaccionesAbiertas).toBe(0);
    expect(avisos()).toEqual([]);
  });

  it('con logo: también en /api/mi-carnet/pdf del alumno', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);
    const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

    const respuesta = await ctx.http.get(RUTA_MI_CARNET_PDF, { cookie: alumno.cookie });

    expect(respuesta.status).toBe(200);
    expect((logoRecibido() as Buffer).equals(logo.png)).toBe(true);
  });

  it('el logo de otra academia no llega al carnet de esta', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);
    await sembrarLogo(ctx.raiz, esc.e.B.id);

    const respuesta = await pdf(alumno.alumnoId);

    expect(respuesta.status).toBe(200);
    expect(logoRecibido() ?? null).toBeNull();
    expect(observable.lecturas).toEqual([]);
  });

  it('sin logo: el generador no recibe logo, no se lee ningún archivo y no hay aviso', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);

    const respuesta = await pdf(alumno.alumnoId);

    expect(respuesta.status).toBe(200);
    expect(logoRecibido() ?? null).toBeNull();
    expect(observable.lecturas).toEqual([]);
    expect(avisos()).toEqual([]);
  });

  it('con el archivo ilegible: el PDF se entrega sin logo y queda un warn con la academia y el tipo del error, sin la clave', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);
    const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { sinArchivo: true });

    const respuesta = await pdf(alumno.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(logoRecibido() ?? null).toBeNull();
    const lista = avisos();
    expect(lista).toHaveLength(1);
    expect(JSON.stringify(lista[0])).toContain(esc.e.A.id);
    expect(typeof (lista[0]?.['error'] as { tipo?: unknown }).tipo).toBe('string');
    for (const linea of lineas) {
      expect(linea).not.toContain(logo.clave);
      expect(linea).not.toContain(ctx.raiz);
    }
  });

  it('el carnet en JSON no cambia ni lee el logo', async () => {
    const alumno = await crearAlumnoPorPago(ctx, esc);
    await sembrarLogo(ctx.raiz, esc.e.A.id);

    const respuesta = await ctx.http.get(rutaCarnet(alumno.alumnoId), { cookie: esc.cookies.secretaria });

    expect(respuesta.status).toBe(200);
    expect(Object.keys(carnetDe(respuesta)).sort()).toEqual(['academia', 'alumno', 'foto', 'matricula', 'qr']);
    expect(observable.lecturas).toEqual([]);
  });
});
