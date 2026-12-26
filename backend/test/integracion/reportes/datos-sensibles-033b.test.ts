// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7 y 12; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): las claves de R9 son las de los ajustes de monto; quien ajustó viaja solo con nombres y apellidos.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  claves,
  crearAppReportes,
  cuerpoJson,
  leerExcel,
  rutaDe,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  CLAVES_DE_AJUSTE_R9,
  CLAVES_DE_PERSONA_R9,
  CLAVES_DE_PAGO_R14,
  CLAVES_DE_PAGO_R8,
  CLAVES_DE_POR_ENTRENADOR_R14,
  CLAVES_DE_TOTALES_R14,
  CLAVES_DE_TOTALES_R8,
  CLAVES_DE_TOTALES_R9,
  CLAVES_R14,
  CLAVES_R8,
  CLAVES_R9,
  consultaDe033b,
  exigirRutasDe033b,
  REPORTES_033B,
  type ReporteDe033b,
  sembrar033b,
  type Sembrado033b,
  TITULO_DE_REPORTE_033B,
} from '../../utilidades/reportes-033b';

// Criterios 9 y 35 (críticos; RNF-05, Ley 29733, D-35) para R8, R9 y R14: sin datos personales sensibles. Las respuestas cumplen su esquema estricto. De un alumno o cliente solo llevan nombres y apellidos; de una persona del
// personal, nombres y apellidos. No llevan DNI (P3), fecha de nacimiento, edad, sexo, correo, teléfono, dirección, datos médicos, datos del apoderado, contacto de emergencia, IP, clave o imagen del comprobante, token de seguimiento
// ni el número de operación normalizado. Los archivos llevan solo lo que lleva el JSON, sin ids internos: ni el DNI de nadie, ni la academia por id; las propiedades del libro (`creator`, `lastModifiedBy`, `company`) dicen
// «AquaGestión» y nada más; el `Title` del PDF es «{título del reporte} {desde} {hasta}», sin textos escritos por usuarios.
// Lecturas elegidas: (1) los pagos sembrados de R8 tienen comprobante (clave del archivo), IP de origen, token y código de seguimiento de la solicitud, y un número de operación escrito con guiones y minúsculas cuya forma normalizada
// es distinta; la prueba busca todo eso, el DNI y el contacto de cada alumno y de cada persona, en cada respuesta y en cada archivo; (2) «esquema estricto» se prueba con las claves exactas de cada objeto (la sección «Contrato» de
// `spec.md`) y con que ninguna clave, a ninguna profundidad, nombre un dato sensible; (3) el número de operación que la persona escribió sí viaja en R8 (es un dato del pago), no así su forma normalizada, que no tiene clave propia;
// (4) el título de cada reporte es el de la tabla del criterio 1; el de R14 lleva los meses.

const CLAVE_SENSIBLE =
  /dni|nacimiento|edad|sexo|correo|telefono|direccion|medic|alergia|apoderado|emergencia|^ip|ip_?origen|clave|comprobante|token|normalizado|password|contrasena|seguro|seguimiento/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const clavesDeTodoElArbol = (valor: unknown, acumulado = new Set<string>()): Set<string> => {
  if (Array.isArray(valor)) for (const item of valor) clavesDeTodoElArbol(item, acumulado);
  else if (valor !== null && typeof valor === 'object') {
    for (const [clave, interior] of Object.entries(valor)) {
      acumulado.add(clave);
      clavesDeTodoElArbol(interior, acumulado);
    }
  }
  return acumulado;
};

describe('R8, R9 y R14 no llevan datos personales sensibles (criterios 9 y 35)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: Sembrado033b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrar033b(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Quién lee cada reporte: AD los tres y S, R8. */
  const lectores = (reporte: ReporteDe033b): (readonly [string, string])[] =>
    reporte === 'pagos-yape-transferencia'
      ? [
          ['AD', cookies.admin],
          ['S', cookies.secretaria],
        ]
      : [['AD', cookies.admin]];

  it('el escenario es válido: hay DNI, contacto, comprobantes, tokens, la IP y números normalizados que buscar, y los pagos de R8 los traen', () => {
    const pagos = sembrado.A.pagos;

    expect(sembrado.sensibles.length).toBeGreaterThan(30);
    expect(sembrado.sensibles).toEqual(expect.arrayContaining(['203.0.113.7', '198.51.100.9']));
    for (const pago of pagos) {
      expect(sembrado.sensibles, pago.clave).toEqual(
        expect.arrayContaining([pago.alumno.dni, pago.comprobanteClave, pago.normalizado, pago.token]),
      );
      expect(pago.normalizado, 'la forma normalizada es distinta de la escrita').not.toBe(pago.numeroOperacion);
    }
  });

  it('criterio 9: ninguna respuesta JSON (R8, R9 y R14, de AD y de S en R8) contiene un valor sensible, y ninguna clave, a ninguna profundidad, nombra un dato sensible', async () => {
    for (const reporte of REPORTES_033B) {
      for (const [nombre, cookie] of lectores(reporte)) {
        const ruta = rutaDe(reporte, undefined, consultaDe033b(reporte));
        const respuesta = await ctx.http.get(ruta, cookie);

        expect(respuesta.status, `${nombre} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
        for (const valor of sembrado.sensibles)
          expect(respuesta.texto, `${nombre} ${ruta}: «${valor}»`).not.toContain(valor);
        for (const clave of clavesDeTodoElArbol(respuesta.body))
          expect(clave, `${nombre} ${ruta}: una clave sensible`).not.toMatch(CLAVE_SENSIBLE);
        expect(respuesta.texto, `${nombre} ${ruta}: un id`).not.toMatch(UUID);
      }
    }
  });

  it('criterio 9: la forma de cada respuesta es exactamente la del contrato, a todos los niveles', async () => {
    const r8 = cuerpoJson(
      await ctx.http.get(
        rutaDe('pagos-yape-transferencia', undefined, consultaDe033b('pagos-yape-transferencia')),
        cookies.admin,
      ),
    );
    const r9 = cuerpoJson(
      await ctx.http.get(rutaDe('ajustes-de-monto', undefined, consultaDe033b('ajustes-de-monto')), cookies.admin),
    );
    const r14 = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-entrenadores', undefined, consultaDe033b('pagos-entrenadores')), cookies.admin),
    );

    expect(claves(r8)).toEqual(CLAVES_R8);
    expect(claves(r8['totales'])).toEqual(CLAVES_DE_TOTALES_R8);
    for (const pago of r8['pagos'] as Objeto[]) expect(claves(pago)).toEqual(CLAVES_DE_PAGO_R8);
    expect(r8['pagos'] as Objeto[]).not.toHaveLength(0);
    expect(claves(r9)).toEqual(CLAVES_R9);
    expect(claves(r9['totales'])).toEqual(CLAVES_DE_TOTALES_R9);
    for (const persona of r9['porPersona'] as Objeto[]) expect(claves(persona)).toEqual(CLAVES_DE_PERSONA_R9);
    for (const cobro of r9['cobros'] as Objeto[]) expect(claves(cobro)).toEqual(CLAVES_DE_AJUSTE_R9);
    expect(r9['cobros'] as Objeto[]).not.toHaveLength(0);
    expect(claves(r14)).toEqual(CLAVES_R14);
    expect(claves(r14['totales'])).toEqual(CLAVES_DE_TOTALES_R14);
    for (const pago of r14['pagos'] as Objeto[]) expect(claves(pago)).toEqual(CLAVES_DE_PAGO_R14);
    for (const fila of r14['porEntrenador'] as Objeto[]) expect(claves(fila)).toEqual(CLAVES_DE_POR_ENTRENADOR_R14);
    expect(r14['pagos'] as Objeto[]).not.toHaveLength(0);
  });

  it('criterio 9: de cada alumno, de quien rechazó, del entrenador y de quien registró solo viajan nombres y apellidos', async () => {
    const r8 = cuerpoJson(
      await ctx.http.get(
        rutaDe('pagos-yape-transferencia', undefined, consultaDe033b('pagos-yape-transferencia')),
        cookies.admin,
      ),
    );
    const r9 = cuerpoJson(
      await ctx.http.get(rutaDe('ajustes-de-monto', undefined, consultaDe033b('ajustes-de-monto')), cookies.admin),
    );
    const r14 = cuerpoJson(
      await ctx.http.get(rutaDe('pagos-entrenadores', undefined, consultaDe033b('pagos-entrenadores')), cookies.admin),
    );

    for (const pago of r8['pagos'] as Objeto[]) {
      expect(claves(pago['persona'])).toEqual(['apellidos', 'nombres']);
      if (pago['verificadoPor'] !== null) expect(claves(pago['verificadoPor'])).toEqual(['apellidos', 'nombres']);
    }
    for (const cobro of r9['cobros'] as Objeto[]) {
      expect(claves(cobro['alumno'])).toEqual(['apellidos', 'nombres']);
      expect(claves(cobro['ajustadoPor'])).toEqual(['apellidos', 'nombres']);
    }
    for (const persona of r9['porPersona'] as Objeto[])
      expect(claves(persona['ajustadoPor'])).toEqual(['apellidos', 'nombres']);
    for (const pago of r14['pagos'] as Objeto[]) {
      expect(claves(pago['entrenador'])).toEqual(['apellidos', 'nombres']);
      expect(claves(pago['registradoPor'])).toEqual(['apellidos', 'nombres']);
    }
    for (const fila of r14['porEntrenador'] as Objeto[])
      expect(claves(fila['entrenador'])).toEqual(['apellidos', 'nombres']);
    const delPrimero = (r8['pagos'] as Objeto[])[0] as Objeto;
    expect(delPrimero['persona']).toEqual({ nombres: 'Alicia', apellidos: 'Pendiente Uno' });
  });

  it('criterio 9: el número de operación que escribió la persona viaja en R8 tal como lo escribió, y no hay ninguna otra clave de número de operación', async () => {
    const r8 = cuerpoJson(
      await ctx.http.get(
        rutaDe('pagos-yape-transferencia', undefined, consultaDe033b('pagos-yape-transferencia')),
        cookies.admin,
      ),
    );

    const enviados = (r8['pagos'] as Objeto[]).map((pago) => pago['numeroOperacion']);
    expect(enviados).toEqual(expect.arrayContaining(['ya-00-7101', 'tr-00-7102', 'ya-00-7201']));
    for (const pago of r8['pagos'] as Objeto[])
      expect(Object.keys(pago).filter((clave) => /operacion/i.test(clave) && clave !== 'fechaOperacion')).toEqual([
        'numeroOperacion',
      ]);
    for (const pago of sembrado.A.pagos) expect(JSON.stringify(r8)).not.toContain(pago.normalizado);
  });

  it.each(REPORTES_033B)(
    'criterios 9 y 35: ni el Excel ni el PDF de «%s» contienen un valor sensible ni un id interno ni la academia por id (de AD y, en R8, de S)',
    async (reporte) => {
      for (const [nombre, cookie] of lectores(reporte)) {
        const excel = await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookie);
        const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', consultaDe033b(reporte)), cookie);

        expect(excel.status, `${nombre} ${reporte}.xlsx: ${excel.texto.slice(0, 200)}`).toBe(200);
        expect(pdf.status, `${nombre} ${reporte}.pdf: ${pdf.texto.slice(0, 200)}`).toBe(200);
        const textoDelExcel = textoDelLibro(await leerExcel(excel.cuerpo));
        const textoDelPdf = extraerTextoPdf(pdf.cuerpo).texto;
        for (const valor of sembrado.sensibles) {
          expect(textoDelExcel, `${nombre} ${reporte}.xlsx: «${valor}»`).not.toContain(valor);
          expect(textoDelPdf, `${nombre} ${reporte}.pdf: «${valor}»`).not.toContain(valor);
        }
        for (const [formato, texto] of [
          ['xlsx', textoDelExcel],
          ['pdf', textoDelPdf],
        ] as const) {
          expect(texto, `${nombre} ${reporte}.${formato}: un id`).not.toMatch(UUID);
          expect(texto, `${nombre} ${reporte}.${formato}: la academia por id`).not.toContain(e.A.id);
        }
      }
    },
  );

  it.each(REPORTES_033B)(
    'criterio 35: las propiedades del libro de «%s» dicen «AquaGestión» y nada más, y el PDF tiene la forma de un PDF con el Título «{título} {desde} {hasta}» sin textos de usuarios',
    async (reporte) => {
      const excel = await ctx.http.get(rutaDe(reporte, 'xlsx', consultaDe033b(reporte)), cookies.admin);
      const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', consultaDe033b(reporte)), cookies.admin);

      const libro = await leerExcel(excel.cuerpo);
      expect([libro.creator, libro.lastModifiedBy, libro.company], reporte).toEqual([
        'AquaGestión',
        'AquaGestión',
        'AquaGestión',
      ]);
      expect(libro.title ?? '', reporte).not.toContain('Academia A');
      expect(tieneFormaDePdf(pdf.cuerpo), `${reporte}: la forma de un PDF`).toBe(true);
      const titulo = leerInfoPdf(pdf.cuerpo).Title ?? '';
      expect(titulo, `${reporte}: el título del PDF`).toContain(TITULO_DE_REPORTE_033B[reporte]);
      if (reporte === 'pagos-entrenadores') {
        expect(titulo, `${reporte}: el título lleva el rango de meses`).toMatch(/(2026-09|09\/2026)/);
        expect(titulo, `${reporte}: el título lleva el rango de meses`).toMatch(/(2026-11|11\/2026)/);
      } else {
        expect(titulo, `${reporte}: el título lleva el rango`).toMatch(/(2026-11-01|01\/11\/2026)/);
        expect(titulo, `${reporte}: el título lleva el rango`).toMatch(/(2026-11-11|11\/11\/2026)/);
      }
      for (const usuario of ['Rosa', 'Alvarez', 'Lucia', 'Cajera', 'Alicia', 'Mario', 'Academia'])
        expect(titulo, `${reporte}: «${usuario}» en el título`).not.toContain(usuario);
    },
  );
});
