// spec: 036-auditoria-avanzada (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { conClienteComo } from '../../utilidades/base-datos';
import { LIMITE_DE_SEGURIDAD_MS } from '../../utilidades/carreras';
import { filasDe, leerExcel, textoDeCelda } from '../../utilidades/reportes';
import { rutasRegistradas } from '../../utilidades/usuarios';
import { RUTA_AUDITORIA } from './utilidades';

/**
 * Utilidades de las pruebas protegidas de la 036b (Excel de la auditoría y datos anteriores de un alumno; spec 036, criterios 22 a 28). Solo usan SQL, HTTP
 * y los contratos públicos.
 */

export const RUTA_XLSX = `${RUTA_AUDITORIA}/xlsx`;
export const rutaXlsx = (consulta = ''): string => (consulta ? `${RUTA_XLSX}?${consulta}` : RUTA_XLSX);
export const rutaDatosAnteriores = (id: string): string => `${RUTA_AUDITORIA}/${id}/datos-anteriores`;

export const ACCION_DESCARGA_AUDITORIA = 'AUDITORIA_DESCARGADA';
export const ACCION_DATOS_CONSULTADOS = 'DATOS_ANTERIORES_CONSULTADOS';
export const AVISO_DEL_ARCHIVO = 'Contiene datos del personal y de los alumnos. No lo compartas.';
export const SIN_DATOS = 'Sin datos en el periodo';

const rutasNormalizadas = (app: NestExpressApplication): string[] =>
  rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta.replace(/:\w+/g, ':x')}`);

/** Sin esto, `/api/auditoria/xlsx` caería en la ruta del detalle (404) y varias pruebas pasarían sin la funcionalidad. */
export function exigirRutaXlsx(app: NestExpressApplication): void {
  expect(rutasNormalizadas(app), 'Falta la funcionalidad de la 036b: GET /api/auditoria/xlsx').toContain(
    'GET /api/auditoria/xlsx',
  );
}

export function exigirRutaDatosAnteriores(app: NestExpressApplication): void {
  expect(
    rutasNormalizadas(app),
    'Falta la funcionalidad de la 036b: GET /api/auditoria/{id}/datos-anteriores',
  ).toContain('GET /api/auditoria/:x/datos-anteriores');
}

// ---------------------------------------------------------------------------------------------------------------------
// La hoja del Excel
// ---------------------------------------------------------------------------------------------------------------------

/** Las diez columnas, en el orden del criterio 26. Los títulos exactos no los fija la spec: se buscan por estas palabras. */
export const COLUMNAS = [
  ['fechaHora', /fecha/i],
  ['quien', /qui[eé]n/i],
  ['rol', /rol/i],
  ['tipo', /tipo/i],
  ['operacion', /operaci[oó]n/i],
  ['sobre', /sobre/i],
  ['alumno', /alumno/i],
  ['antes', /^antes/i],
  ['despues', /^despu[eé]s/i],
  ['motivo', /motivo/i],
] as const;
export type Columna = (typeof COLUMNAS)[number][0];
export type FilaDelExcel = Record<Columna, string>;

export interface HojaLeida {
  nombresDeHojas: string[];
  /** Todo el texto de las filas que van antes de los títulos de columna. */
  encabezado: string;
  titulos: string[];
  filas: FilaDelExcel[];
  /** Todo el texto de la hoja. */
  texto: string;
  /** Cuántas celdas son fórmulas. */
  formulas: number;
}

/** Una celda como se lee: las fechas, `dd/mm/aaaa hh:mm` (Excel las guarda como la hora de pared de Lima, en UTC). */
export function celdaComoTexto(valor: unknown): string {
  if (valor instanceof Date) {
    const iso = valor.toISOString();
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
  }
  return valor === null || valor === undefined ? '' : textoDeCelda(valor as Parameters<typeof textoDeCelda>[0]);
}

/** El instante ISO de la lista como lo escribe el Excel: la fecha y la hora de Lima (UTC−5, sin horario de verano). */
export function enHoraDeLima(instanteIso: string): string {
  return celdaComoTexto(new Date(new Date(instanteIso).getTime() - 5 * 3600 * 1000));
}

export async function leerHoja(archivo: Buffer): Promise<HojaLeida> {
  const libro = await leerExcel(archivo);
  const hoja = libro.worksheets[0]!;
  const filas = filasDe(hoja);
  const celdasDe = (numero: number): string[] =>
    Array.from({ length: COLUMNAS.length }, (_, i) => celdaComoTexto(hoja.getRow(numero).getCell(i + 1).value));
  const titulos = filas.find((fila) => {
    const textos = celdasDe(fila.numero).map((t) => t.trim());
    return textos.some((t) => /^antes$/i.test(t)) && textos.some((t) => /^despu[eé]s$/i.test(t));
  });
  expect(titulos, 'la hoja no tiene la fila de títulos con «Antes» y «Después»').toBeDefined();
  const nombres = celdasDe(titulos!.numero).map((t) => t.trim());
  COLUMNAS.forEach(([columna, patron], i) => expect(nombres[i], `columna ${i + 1} (${columna})`).toMatch(patron));
  const textoDe = (numero: number): string =>
    filasDe(hoja)
      .find((f) => f.numero === numero)!
      .celdas.map((c) => celdaComoTexto(c.valor))
      .join(' | ');
  const datos = filas
    .filter((fila) => fila.numero > titulos!.numero)
    .map((fila) => celdasDe(fila.numero))
    .filter((celdas) => celdas[0] !== SIN_DATOS)
    .map((celdas) => Object.fromEntries(COLUMNAS.map(([columna], i) => [columna, celdas[i] ?? ''])) as FilaDelExcel);
  return {
    nombresDeHojas: libro.worksheets.map((h) => h.name),
    encabezado: filas
      .filter((fila) => fila.numero < titulos!.numero)
      .map((fila) => textoDe(fila.numero))
      .join('\n'),
    titulos: nombres,
    filas: datos,
    texto: filas.map((fila) => textoDe(fila.numero)).join('\n'),
    formulas: filas
      .flatMap((fila) => fila.celdas)
      .filter((c) => typeof c.valor === 'object' && c.valor !== null)
      .filter((c) => 'formula' in (c.valor as object) || 'sharedFormula' in (c.valor as object)).length,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Pedidos a la vez
// ---------------------------------------------------------------------------------------------------------------------

const SQL_SESIONES_EN_LA_CADENA = `
  WITH RECURSIVE cadena(pid) AS (
    SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
    UNION
    SELECT a.pid FROM pg_stat_activity a JOIN cadena c ON c.pid = ANY(pg_blocking_pids(a.pid))
  )
  SELECT count(*)::int AS n FROM cadena`;

/**
 * Retiene las inserciones en `auditoria` (las lecturas siguen) hasta que todas las peticiones estén esperando algo que, directa o transitivamente,
 * retiene la prueba; entonces suelta. Así los pedidos se cruzan siempre: si ninguno bloquea a los demás antes de mirar si ya hay registro, los dos
 * miran, ninguno lo ve y los dos insertan. No supone quién gana.
 */
export async function conInsercionesDeAuditoriaRetenidas<T>(
  enviar: (() => Promise<T>)[],
): Promise<{ resultados: T[]; todasEsperaron: boolean }> {
  return conClienteComo('propietario', async (retenedor) =>
    conClienteComo('propietario', async (vigia) => {
      await retenedor.query('BEGIN');
      let abierta = true;
      try {
        await retenedor.query('LOCK TABLE auditoria IN SHARE MODE');
        const { rows } = await retenedor.query('SELECT pg_backend_pid() AS pid');
        const pid = (rows[0] as { pid: number }).pid;
        let terminadas = 0;
        const peticiones = enviar.map((una) => una().finally(() => (terminadas += 1)));
        for (const peticion of peticiones) peticion.catch(() => undefined);
        let todasEsperaron = false;
        const limite = Date.now() + LIMITE_DE_SEGURIDAD_MS;
        while (terminadas === 0) {
          const { rows: cadena } = await vigia.query(SQL_SESIONES_EN_LA_CADENA, [pid]);
          if ((cadena[0] as { n: number }).n >= peticiones.length) {
            todasEsperaron = true;
            break;
          }
          if (Date.now() > limite) break;
          await new Promise((resolver) => setTimeout(resolver, 5));
        }
        await retenedor.query('ROLLBACK');
        abierta = false;
        return { resultados: await Promise.all(peticiones), todasEsperaron };
      } finally {
        if (abierta) await retenedor.query('ROLLBACK').catch(() => undefined);
      }
    }),
  );
}
