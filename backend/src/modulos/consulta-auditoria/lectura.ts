import { FILAS_POR_PAGINA_DE_AUDITORIA, type TipoDeAuditoria } from '@aquagestion/contratos';
import { fechaDeBase } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { ACCIONES_DEL_CATALOGO, accionesDelTipo } from './dominio/catalogo';
import type { ObjetoDelAlumno } from './objetos-del-alumno';

/**
 * La lectura de `auditoria` (spec 036, plan §2). Solo lectura, en la transacción de quien llama y con `academia_id = tx.academiaId` además de la RLS.
 *
 * La lista va del más nuevo al más antiguo (`fecha_hora DESC, id DESC`) y por posición. Cada filtro se convierte en **tramos**: cada tramo es un `LATERAL` con una
 * igualdad exacta que un índice ya tiene en ese orden y su propio `LIMIT`, así que no depende de cuántas filas crea el planificador que hay (se cumple sin
 * estadísticas). Con varios filtros manda el más estrecho (alumno, quién, tipo) y los demás se aplican dentro del tramo, envueltos en `IS TRUE` para que el
 * planificador no cambie el índice del tramo por el de otro filtro. En los tramos de un alumno el rango y la posición van igual, como filtro: un objeto tiene pocos
 * registros y así el índice por fecha no compite con el suyo (un alumno son cientos de tramos).
 *
 * Con la seguridad por fila, la comparación de un tipo enumerado (`actor_tipo`) no puede ser condición de un índice: el índice de «quién» va por `actor_id`.
 */

export const FILAS_PEDIDAS = FILAS_POR_PAGINA_DE_AUDITORIA + 1;

export interface Posicion {
  readonly fechaHora: Date;
  readonly id: string;
}

export interface FiltrosDeLectura {
  /** Instantes `[inicio, finExclusivo)` del rango de días de Lima. */
  readonly inicio: Date;
  readonly finExclusivo: Date;
  readonly tipo?: TipoDeAuditoria | undefined;
  /** El id de una persona, o `WEB`, `AQUAGESTION` o `SISTEMA`. */
  readonly quien?: string | undefined;
  /** Los objetos del alumno del filtro `alumnoId`, ya leídos. */
  readonly objetos?: readonly ObjetoDelAlumno[] | undefined;
  /** El último registro de la página anterior. */
  readonly despuesDe?: Posicion | undefined;
  /** Como mucho cuántas filas (por omisión, las de una página y una más). */
  readonly limite?: number | undefined;
}

export interface Registro {
  readonly id: string;
  readonly fechaHora: Date;
  readonly actorTipo: 'USUARIO' | 'SUPERADMIN' | 'SISTEMA' | 'PUBLICO';
  readonly actorId: string | null;
  readonly accion: string;
  readonly entidad: string;
  readonly entidadId: string | null;
  readonly antes: unknown;
  readonly despues: unknown;
  readonly motivo: string | null;
  readonly ip: string | null;
}

interface FilaDeRegistro {
  id: string;
  fecha_hora: Date;
  actor_tipo: Registro['actorTipo'];
  actor_id: string | null;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  datos_antes: unknown;
  datos_despues: unknown;
  motivo: string | null;
  ip: string | null;
}

const columnas: Fragmento = sql`a.id::text AS id, a.fecha_hora, a.actor_tipo::text AS actor_tipo, a.actor_id::text AS actor_id, a.accion, a.entidad, a.entidad_id,
  a.datos_antes, a.datos_despues, a.motivo, host(a.ip) AS ip`;

const registroDe = (fila: FilaDeRegistro): Registro => ({
  id: fila.id,
  fechaHora: fechaDeBase(fila.fecha_hora),
  actorTipo: fila.actor_tipo,
  actorId: fila.actor_id,
  accion: fila.accion,
  entidad: fila.entidad,
  entidadId: fila.entidad_id,
  antes: fila.datos_antes,
  despues: fila.datos_despues,
  motivo: fila.motivo,
  ip: fila.ip,
});

const ACTOR_SIN_PERSONA: Readonly<Record<string, Registro['actorTipo']>> = {
  WEB: 'PUBLICO',
  AQUAGESTION: 'SUPERADMIN',
  SISTEMA: 'SISTEMA',
};

/** El id de una persona del personal (los tres actores sin persona son palabras). */
const esPersona = (quien: string | undefined): quien is string =>
  quien !== undefined && !Object.hasOwn(ACTOR_SIN_PERSONA, quien);

/** `quien` como filtro, sin contar con ningún índice. */
function condicionDeQuien(quien: string): Fragmento {
  return esPersona(quien)
    ? sql`a.actor_tipo = 'USUARIO'::tipo_actor AND a.actor_id = ${quien}::uuid`
    : sql`a.actor_tipo = ${ACTOR_SIN_PERSONA[quien] ?? 'SISTEMA'}::tipo_actor`;
}

/** `tipo` como filtro: sus operaciones, o ninguna del catálogo («Otras»). */
function condicionDeTipo(tipo: TipoDeAuditoria): Fragmento {
  return tipo === 'OTRAS'
    ? sql`a.accion <> ALL(${[...ACCIONES_DEL_CATALOGO]}::text[])`
    : sql`a.accion = ANY(${accionesDelTipo(tipo)}::text[])`;
}

const soloFiltro = (condicion: Fragmento): Fragmento => sql`AND (${condicion}) IS TRUE`;

/** El rango y la posición: condiciones que el índice usa. */
function rangoYPosicion(filtros: FiltrosDeLectura): Fragmento {
  const { inicio, finExclusivo, despuesDe } = filtros;
  return sql`AND a.fecha_hora >= ${inicio}::timestamptz AND a.fecha_hora < ${finExclusivo}::timestamptz ${
    despuesDe === undefined
      ? vacio
      : sql`AND (a.fecha_hora, a.id) < (${despuesDe.fechaHora}::timestamptz, ${despuesDe.id}::uuid)`
  }`;
}

/** Los ids (con su instante) de la página, según el filtro que manda. */
function idsDeLaPagina(tx: TransaccionAcademia, filtros: FiltrosDeLectura): Fragmento {
  const { quien, tipo, objetos } = filtros;
  const deLaAcademia = sql`a.academia_id = ${tx.academiaId}::uuid`;
  const comun = sql`${deLaAcademia} ${rangoYPosicion(filtros)}`;
  const filtroDeQuien = quien === undefined ? vacio : soloFiltro(condicionDeQuien(quien));
  const filtroDeTipo = tipo === undefined ? vacio : soloFiltro(condicionDeTipo(tipo));
  const limite = filtros.limite ?? FILAS_PEDIDAS;
  const orden = sql`ORDER BY a.fecha_hora DESC, a.id DESC LIMIT ${limite}`;

  if (objetos !== undefined) {
    const entidades = objetos.map((objeto) => objeto.entidad);
    const ids = objetos.map((objeto) => objeto.id);
    return sql`SELECT x.id, x.fecha_hora
      FROM unnest(${entidades}::text[], ${ids}::text[]) AS o(entidad, entidad_id)
     CROSS JOIN LATERAL (
       SELECT a.id, a.fecha_hora FROM auditoria a
        WHERE ${deLaAcademia} AND a.entidad = o.entidad AND a.entidad_id = o.entidad_id ${soloFiltro(sql`true ${rangoYPosicion(filtros)}`)}
          ${filtroDeQuien} ${filtroDeTipo}
        ${orden}
     ) x
     ORDER BY x.fecha_hora DESC, x.id DESC LIMIT ${limite}`;
  }
  if (esPersona(quien)) {
    return sql`SELECT a.id, a.fecha_hora FROM auditoria a
      WHERE ${comun} AND a.actor_id = ${quien}::uuid ${soloFiltro(sql`a.actor_tipo = 'USUARIO'::tipo_actor`)} ${filtroDeTipo}
      ${orden}`;
  }
  if (tipo !== undefined && tipo !== 'OTRAS') {
    return sql`SELECT x.id, x.fecha_hora
      FROM unnest(${accionesDelTipo(tipo)}::text[]) AS t(accion)
     CROSS JOIN LATERAL (
       SELECT a.id, a.fecha_hora FROM auditoria a
        WHERE ${comun} AND a.accion = t.accion ${filtroDeQuien}
        ${orden}
     ) x
     ORDER BY x.fecha_hora DESC, x.id DESC LIMIT ${limite}`;
  }
  // Sin filtro, «Otras», la web, AquaGestión o el sistema: el índice por fecha, con el resto como filtro (el rango llega como mucho a 12 meses).
  return sql`SELECT a.id, a.fecha_hora FROM auditoria a WHERE ${comun} ${filtroDeQuien} ${filtroDeTipo} ${orden}`;
}

/** Como mucho una fila más de las de una página (para saber si `hayMas`), en orden. */
export async function leerPagina(tx: TransaccionAcademia, filtros: FiltrosDeLectura): Promise<Registro[]> {
  if (filtros.objetos?.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeRegistro[]>`
    WITH pagina AS MATERIALIZED (${idsDeLaPagina(tx, filtros)})
    SELECT ${columnas} FROM auditoria a
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ANY (ARRAY(SELECT p.id FROM pagina p))
     ORDER BY a.fecha_hora DESC, a.id DESC`;
  return filas.map(registroDe);
}

/** Solo los ids de los registros que cumplen los filtros, en orden y sin pasar de `limite`: para contar y leer luego por lotes (036b). */
export async function leerIds(tx: TransaccionAcademia, filtros: FiltrosDeLectura): Promise<string[]> {
  if (filtros.objetos?.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    SELECT p.id::text AS id FROM (${idsDeLaPagina(tx, filtros)}) p ORDER BY p.fecha_hora DESC, p.id DESC`;
  return filas.map((fila) => fila.id);
}

/**
 * Los registros de esos ids, en el orden en que llegan. Sin `ORDER BY`: así la única forma barata de buscarlos es por su id, y sin estadísticas la base no puede
 * preferir recorrer el índice por fecha de toda la academia en cada lote.
 */
export async function leerRegistros(tx: TransaccionAcademia, ids: readonly string[]): Promise<Registro[]> {
  if (ids.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeRegistro[]>`
    SELECT ${columnas} FROM auditoria a
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ANY(${[...ids]}::uuid[])`;
  const porId = new Map(filas.map((fila) => [fila.id, fila]));
  return ids.flatMap((id) => {
    const fila = porId.get(id);
    return fila === undefined ? [] : [registroDe(fila)];
  });
}

/** Un registro de la academia, o `null` si no existe (o es de otra). `id` ya es un UUID. */
export async function leerRegistro(tx: TransaccionAcademia, id: string): Promise<Registro | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeRegistro[]>`
    SELECT ${columnas} FROM auditoria a WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${id}::uuid`;
  const [fila] = filas;
  return fila === undefined ? null : registroDe(fila);
}
