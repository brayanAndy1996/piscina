// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { AHORA_033 } from '../../utilidades/reportes';
import { dniInventado } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  abrirLibro044,
  type App044,
  celdasDe,
  color,
  crearApp044,
  entradasDelZip,
  exigirRutasDe044,
  filaDeOperacion,
  filasCon,
  halladosEnElZip,
  imagen,
  imagenesDeFila,
  type InscripcionSembrada,
  mismoColor,
  numerosDe,
  numerosEsperados,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// Criterio 3 (crítico; D-23): con inscripciones en línea pagadas en A y en B, algunas con el mismo DNI y el mismo número de operación, el administrador recibe solo filas,
// imágenes y totales de A; cada tabla de la lectura filtra por academia además de la RLS; las imágenes se piden al almacén con la academia de la sesión y una clave guardada
// que apunte a la carpeta de B no se lee y sale «No disponible». Cada academia usa sus propios colores (A: 0 a 3; B: 4 a 7).

const COLORES_DE_A = [0, 1, 2, 3];
const COLORES_DE_B = [4, 5, 6, 7];

describe('044: dos academias (criterio 3)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let deA: InscripcionSembrada[];
  let deB: InscripcionSembrada[];
  const DNI = dniInventado();

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const cajaA = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    const cajaB = await abrirCaja044(e.B.id, e.adminB.id, '2026-11-11');
    deB = await sembrarInscripciones(
      { academiaId: e.B.id, planId: e.planB.id },
      [
        {
          caja: cajaB,
          dni: DNI,
          nombres: 'Bruna',
          apellidos: 'Solo De Beta',
          telefono: '977000111',
          numeroOperacion: '770001',
          monto: '999.00',
          voucher: await imagen(4),
          foto: await imagen(5),
        },
        {
          caja: cajaB,
          nombres: 'Braulio',
          apellidos: 'Solo De Beta',
          numeroOperacion: '770002',
          monto: '888.00',
          voucher: await imagen(6),
          foto: await imagen(7),
        },
      ],
      ctx.almacen,
    );
    deA = await sembrarInscripciones(
      { academiaId: e.A.id, planId: e.plan.id },
      [
        {
          caja: cajaA,
          dni: DNI,
          nombres: 'Alma',
          apellidos: 'Solo De Alfa',
          numeroOperacion: '770001',
          monto: '100.00',
          voucher: await imagen(0),
          foto: await imagen(1),
        },
        {
          caja: cajaA,
          nombres: 'Alonso',
          apellidos: 'Solo De Alfa',
          numeroOperacion: '770003',
          monto: '50.00',
          metodo: 'TRANSFERENCIA',
          voucher: await imagen(2),
          foto: await imagen(3),
        },
      ],
      ctx.almacen,
    );
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.torcerRls(null);
    ctx.reiniciarContadores();
    ctx.almacen.restablecer();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const huellas = (sembradas: readonly InscripcionSembrada[], academiaId: string) => [
    academiaId,
    ...sembradas.flatMap((s) => [s.alumnoId, s.pagoId, s.cobroId, s.solicitudId]),
  ];

  async function coloresDelArchivo(cookie: string, sembradas: readonly InscripcionSembrada[]) {
    const respuesta = await ctx.http.get(rutaXlsx(), cookie);
    const libro = await abrirLibro044(respuesta);
    const colores = [];
    for (const s of sembradas)
      colores.push(...(await imagenesDeFila(libro, filaDeOperacion(libro.hoja, s.numeroOperacion))));
    return { respuesta, libro, colores };
  }

  it('criterio 3: la pantalla de A trae solo las filas y los totales de A, aunque B tenga el mismo DNI y el mismo número de operación; y la de B, solo las de B', async () => {
    const a = reporteDe(await ctx.http.get(rutaJson(), cookies.admin));
    const b = reporteDe(await ctx.http.get(rutaJson(), cookies.adminB));

    expect(numerosDe(a)).toEqual(numerosEsperados(deA));
    expect(a.totales).toEqual({ cantidad: 2, yape: '100.00', transferencia: '50.00', monto: '150.00' });
    expect(a.archivos.map((x) => x.cantidad)).toEqual([2]);
    expect(JSON.stringify(a)).not.toMatch(/Beta|Bruna|999\.00|977000111/);
    expect(numerosDe(b)).toEqual(numerosEsperados(deB));
    expect(b.totales).toEqual({ cantidad: 2, yape: '1887.00', transferencia: '0.00', monto: '1887.00' });
    expect(JSON.stringify(b)).not.toMatch(/Alfa|Alma|Alonso/);
  });

  it('criterio 3: el archivo de A lleva solo las imágenes de A, pide al almacén solo con la academia de la sesión y no nombra nada de B', async () => {
    const { respuesta, libro, colores } = await coloresDelArchivo(cookies.admin, deA);

    expect(colores).toHaveLength(4);
    expect(libro.hoja.getImages()).toHaveLength(4);
    for (const indice of COLORES_DE_A)
      expect(
        colores.filter((c) => mismoColor(c.color, color(indice))),
        `el color ${indice} de A`,
      ).toHaveLength(1);
    for (const indice of COLORES_DE_B)
      expect(
        colores.filter((c) => mismoColor(c.color, color(indice))),
        `ningún color ${indice} de B`,
      ).toEqual([]);
    expect(ctx.almacen.lecturas.length).toBeGreaterThan(0);
    expect([...new Set(ctx.almacen.lecturas.map((l) => l.academiaId))]).toEqual([e.A.id]);
    expect(filasCon(libro.hoja, '770002')).toEqual([]);
    const entradas = await entradasDelZip(respuesta.cuerpo);
    expect(halladosEnElZip(entradas, ['Solo De Beta', 'Bruna', '977000111', ...huellas(deB, e.B.id)])).toEqual([]);
  });

  it('criterio 3: con la transacción de lectura de A cambiada a la academia de B (la RLS sigue en A) no sale nada de B ni de A en la pantalla ni en el archivo', async () => {
    ctx.torcerRls(e.B.id);

    const json = reporteDe(await ctx.http.get(rutaJson(), cookies.admin));
    expect(ctx.transaccionesTorcidas(), 'la prueba de verdad torció la lectura').toBeGreaterThan(0);
    expect(json.inscripciones).toEqual([]);
    expect(json.totales).toEqual({ cantidad: 0, yape: '0.00', transferencia: '0.00', monto: '0.00' });
    expect(json.archivos.map((x) => x.cantidad)).toEqual([0]);

    ctx.torcerRls(e.B.id);
    const archivo = await ctx.http.get(rutaXlsx(), cookies.admin);
    expect(ctx.transaccionesTorcidas()).toBeGreaterThan(0);
    const libro = await abrirLibro044(archivo);
    expect(libro.hoja.getImages()).toEqual([]);
    expect(ctx.almacen.lecturas, 'no pide ninguna imagen').toEqual([]);
    const entradas = await entradasDelZip(archivo.cuerpo);
    expect(halladosEnElZip(entradas, ['Solo De Beta', 'Solo De Alfa', '770001', '770002', DNI])).toEqual([]);
  });

  it('criterio 3: una clave guardada en A que apunta a la carpeta de B no se lee: «No disponible» en las dos celdas y ninguna imagen de B', async () => {
    const cajaA = await abrirCaja044(e.A.id, e.adminA2.id, '2026-11-10');
    const [primeraDeB] = deB as [InscripcionSembrada];
    const [ajena] = await sembrarInscripciones({ academiaId: e.A.id, planId: e.plan.id }, [
      {
        caja: cajaA,
        nombres: 'Aurora',
        apellidos: 'Solo De Alfa',
        numeroOperacion: '770009',
        claveFoto: primeraDeB.claveFoto as string,
        claveVoucher: primeraDeB.claveVoucher,
        enviadoEn: new Date('2026-11-10T15:00:00Z'),
      },
    ]);

    const respuesta = await ctx.http.get(rutaXlsx('desde=2026-11-10&hasta=2026-11-10'), cookies.admin);

    const libro = await abrirLibro044(respuesta);
    const fila = filaDeOperacion(libro.hoja, (ajena as InscripcionSembrada).numeroOperacion);
    expect(await imagenesDeFila(libro, fila)).toEqual([]);
    expect(libro.hoja.getImages()).toEqual([]);
    expect(celdasDe(libro.hoja, fila).filter((valor) => valor === 'No disponible')).toHaveLength(2);
    expect(
      ctx.almacen.lecturas.filter((l) => l.academiaId !== e.A.id),
      'nunca con otra academia',
    ).toEqual([]);
  });
});
