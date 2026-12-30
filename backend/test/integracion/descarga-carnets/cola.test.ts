// spec: 047-carnets (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { rutaCarnetPdf } from '../../utilidades/escenario-carnet';
import { grabarSentencias } from '../../utilidades/escenario-panel';
import { conLimite, observar } from '../../utilidades/planes-clases';
import { MENSAJE_DE_429, rutaDe } from '../../utilidades/reportes';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import { crearUsuario, type Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_DESCARGA,
  AHORA,
  type AlumnoSembrado,
  type AppLote,
  codigoDe,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  prepararEscenario047b,
  type Respuesta,
  RUTA_PDF,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 36 (crítico), la cola: aparte, 1 a la vez, 4 en espera, 1 por persona y 2 por academia; pasado el límite, 429 sin leer nada.
// «Armando» es: detenida en el generador.

const ASENTAR_MS = 300;
const ENSEGUIDA_MS = 5_000;

describe('la cola de la descarga de todos (criterio 36)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let alumno: AlumnoSembrado;
  let cookies: ReturnType<typeof sesiones>;
  let adminA2: string;
  let adminC1: string;
  let adminC2: string;
  let academiaC: string;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    lanzadas = [];
    esc = await prepararEscenario047b(ctx);
    [alumno] = (await sembrarAlumnos(ctx, enA(esc), [{ apellidos: 'En cola' }])) as [AlumnoSembrado];
    cookies = sesiones(ctx, esc);
    const deA = await crearUsuario(esc.A.id, 'ADMIN', 'Otra', 'Administradora');
    const C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    academiaC = C.id;
    await crearUsuario(C.id, 'ENTRENADOR', 'Cesar', 'Campos');
    const c1 = await crearUsuario(C.id, 'ADMIN', 'Cira', 'Cortez');
    const c2 = await crearUsuario(C.id, 'ADMIN', 'Ciro', 'Castillo');
    adminA2 = cookieDeUsuario(deA, AHORA);
    adminC1 = cookieDeUsuario(c1, AHORA);
    adminC2 = cookieDeUsuario(c2, AHORA);
  });
  afterEach(async () => {
    generador.liberar();
    ctx.almacen.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const lanzar = (cookie: string, ruta = RUTA_PDF) => {
    const descarga = observar(ctx.get(ruta, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const auditorias = async () =>
    (
      await Promise.all([esc.A.id, esc.B.id, academiaC].map((id) => leerAuditoriaDeAcademia(id, ACCION_DESCARGA)))
    ).flat().length;

  /** La descarga de la secretaria de A detenida en el generador. */
  async function ocuparElTurno() {
    generador.retener();
    const primera = lanzar(cookies.secretaria);
    expect(await esperarCondicion(() => generador.llamadas.length === 1, 10_000), 'está armando').toBe(true);
    return primera;
  }

  async function esperar429(cookie: string, quien: string): Promise<void> {
    const llamadas = generador.llamadas.length;
    const lecturas = ctx.almacen.lecturas.length;
    const antes = await auditorias();

    const { resultado: respuesta, sentencias } = await grabarSentencias(() =>
      esperarHasta(ctx.get(RUTA_PDF, cookie), ENSEGUIDA_MS),
    );

    expect(respuesta, `${quien}: no respondió enseguida`).toBeDefined();
    const r = respuesta as Respuesta;
    expect([r.status, codigoDe(r), r.body?.['mensaje']], `${quien}: ${contexto(r)}`).toEqual([
      429,
      'DEMASIADAS_SOLICITUDES',
      MENSAJE_DE_429,
    ]);
    expect(r.cacheControl).toBe('no-store');
    expect(r.headers.get('content-disposition')).toBeNull();
    expect(
      sentencias.filter((s) => /\b(alumnos|matriculas|fotos_entrenadores|qr_entrenadores|logos_academia)\b/i.test(s)),
      `${quien}: un 429 no lee nada`,
    ).toEqual([]);
    expect(generador.llamadas).toHaveLength(llamadas);
    expect(ctx.almacen.lecturas).toHaveLength(lecturas);
    expect(await auditorias()).toBe(antes);
  }

  async function terminarTodas(descargas: { resultado: Promise<Respuesta> }[]): Promise<void> {
    generador.liberar();
    const respuestas = await conLimite(Promise.all(descargas.map((d) => d.resultado)), 'las descargas no terminaron');
    for (const r of respuestas) expect(r.status, contexto(r)).toBe(200);
  }

  it('criterio 36: 1 a la vez y 4 en espera: las que esperan no arman; la sexta, 429; al soltar, las cinco reciben su archivo', async () => {
    const primera = await ocuparElTurno();
    const enEspera = [cookies.admin, cookies.adminB, cookies.secretariaB, adminC1].map((c) => lanzar(c));
    await pausa(ASENTAR_MS);

    expect(enEspera.filter((d) => d.terminada())).toEqual([]);
    expect(generador.llamadas, 'de a una').toHaveLength(1);
    await esperar429(adminC2, 'la sexta');

    await terminarTodas([primera, ...enEspera]);
    expect(await auditorias()).toBe(5);
  });

  it('criterio 36: 1 por persona: la segunda de la misma persona, 429, y después puede volver a descargar', async () => {
    const primera = await ocuparElTurno();

    await esperar429(cookies.secretaria, 'la segunda de la misma persona');

    await terminarTodas([primera]);
    expect((await ctx.get(RUTA_PDF, cookies.secretaria)).status).toBe(200);
  });

  it('criterio 36: 2 por academia: la tercera de la misma, 429, y otra academia espera su turno', async () => {
    const primera = await ocuparElTurno();
    const segunda = lanzar(cookies.admin);
    await pausa(ASENTAR_MS);

    await esperar429(adminA2, 'la tercera de la academia A');
    const deB = lanzar(cookies.adminB);
    await pausa(ASENTAR_MS);
    expect(deB.terminada(), 'la de B espera, no recibe 429').toBe(false);

    await terminarTodas([primera, segunda, deB]);
  });

  it('criterio 36: no frena los reportes, el PDF del carnet individual ni el resumen', async () => {
    const primera = await ocuparElTurno();

    for (const ruta of [
      rutaCarnetPdf(alumno.id),
      rutaDe('ingresos-diarios', 'xlsx'),
      rutaDe('ingresos-diarios', 'pdf'),
      '/api/reportes/inscripciones-en-linea/xlsx',
      '/api/carnets/resumen',
    ]) {
      const respuesta = await esperarHasta(ctx.get(ruta, cookies.admin), ENSEGUIDA_MS);

      expect(respuesta, `${ruta}: esperó a la descarga de todos`).toBeDefined();
      expect(respuesta?.status, `${ruta} -> ${respuesta ? contexto(respuesta) : ''}`).toBe(200);
    }
    expect(primera.terminada()).toBe(false);
    await terminarTodas([primera]);
  });
});
