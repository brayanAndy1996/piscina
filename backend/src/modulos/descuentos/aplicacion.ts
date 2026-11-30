import { type MotivoDescuentoNoAplicable, normalizarCodigoDescuento, type TipoDescuento } from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import { decidirDescuento } from './dominio/validacion';
import { descuentoNoAplicable } from './errores';

/**
 * Aplicar un código de descuento (spec 015, criterios 14 a 17, 21, 24, 27 y 30; DT-3, DT-4, DT-14, DT-19). Sin Nest, dentro de la transacción de quien llama
 * (`conAcademia`): lo usan las inscripciones, los pagos y las renovaciones. Todo corre con la academia de `tx`; un código de otra academia no existe (D-23).
 *
 * Orden de bloqueos (criterio 30): quien toma un código lo bloquea con `FOR UPDATE` **después** de las clases (`bloquearClasesParaCupo`) y **antes** de la caja; dos códigos
 * (reemplazar uno por otro) en una sola sentencia, ordenados por id. Los usos no se guardan: se cuentan con las matrículas, después de bloquear el código, con «ahora».
 */

/** Un código tal como lo leen las validaciones (una fila de `descuentos` sin quién lo creó ni cuándo). */
export interface DescuentoLeido {
  readonly id: string;
  readonly codigo: string;
  readonly descripcion: string | null;
  readonly tipo: TipoDescuento;
  readonly valor: Decimal;
  readonly fechaInicio: string;
  readonly fechaFin: string;
  readonly usosMaximos: number;
  readonly usosPorAlumno: number | null;
  /** `null`: todos los planes. */
  readonly planIds: readonly string[] | null;
  readonly activo: boolean;
}

/** El descuento que se escribe en una matrícula (criterio 2): el código y el tipo y el valor que tiene cuando se aplica. */
export interface DescuentoParaEscribir {
  readonly id: string;
  readonly codigo: string;
  readonly tipo: TipoDescuento;
  readonly valor: Decimal;
}

interface FilaDeDescuento {
  id: string;
  codigo: string;
  descripcion: string | null;
  tipo: TipoDescuento;
  valor: string;
  fecha_inicio: string;
  fecha_fin: string;
  usos_maximos: number;
  usos_por_alumno: number | null;
  plan_ids: string[] | null;
  activo: boolean;
}

function aDescuentoLeido(fila: FilaDeDescuento): DescuentoLeido {
  return {
    id: fila.id,
    codigo: fila.codigo,
    descripcion: fila.descripcion,
    tipo: fila.tipo,
    valor: new Decimal(fila.valor),
    fechaInicio: fila.fecha_inicio,
    fechaFin: fila.fecha_fin,
    usosMaximos: fila.usos_maximos,
    usosPorAlumno: fila.usos_por_alumno,
    planIds: fila.plan_ids,
    activo: fila.activo,
  };
}

/** El descuento aplicado de una matrícula, listo para escribirlo. */
export function paraEscribir(descuento: DescuentoLeido): DescuentoParaEscribir {
  return { id: descuento.id, codigo: descuento.codigo, tipo: descuento.tipo, valor: descuento.valor };
}

/**
 * El id del código con ese texto (normalizado) en la academia de `tx`, sin bloquear nada. `null` si el texto no es válido o no existe. Un código inactivo sí tiene id: quien
 * llama lo trata como `NO_EXISTE` después de leerlo.
 */
export async function buscarIdPorTexto(tx: TransaccionAcademia, texto: string): Promise<string | null> {
  const codigo = normalizarCodigoDescuento(texto);
  if (codigo === null) return null;
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM descuentos WHERE academia_id = ${tx.academiaId}::uuid AND codigo = ${codigo}`;
  return filas[0]?.id ?? null;
}

/** Lee códigos por id sin bloquearlos (la cotización y las lecturas), en la academia de `tx`. */
export async function leerDescuentosPorId(tx: TransaccionAcademia, ids: readonly string[]): Promise<DescuentoLeido[]> {
  if (ids.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeDescuento[]>`
    SELECT id::text AS id, codigo, descripcion, tipo::text AS tipo, valor::text AS valor, to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
           to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin, usos_maximos::int AS usos_maximos, usos_por_alumno::int AS usos_por_alumno,
           plan_ids::text[] AS plan_ids, activo
      FROM descuentos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${[...ids]}::uuid[])
     ORDER BY id`;
  return filas.map(aDescuentoLeido);
}

/**
 * Bloquea con `FOR UPDATE` los códigos `ids` (criterio 30, DT-4): en una sola sentencia, ordenados por id, así dos transacciones que tomen los mismos dos códigos
 * nunca se cruzan. Devuelve las filas ya bloqueadas, con lo último que se confirmó. Un id que no existe en la academia no aparece.
 */
export async function bloquearDescuentos(tx: TransaccionAcademia, ids: readonly string[]): Promise<DescuentoLeido[]> {
  const unicos = [...new Set(ids)].sort();
  if (unicos.length === 0) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeDescuento[]>`
    SELECT id::text AS id, codigo, descripcion, tipo::text AS tipo, valor::text AS valor, to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
           to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin, usos_maximos::int AS usos_maximos, usos_por_alumno::int AS usos_por_alumno,
           plan_ids::text[] AS plan_ids, activo
      FROM descuentos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${unicos}::uuid[])
     ORDER BY id
       FOR UPDATE`;
  return filas.map(aDescuentoLeido);
}

/** Los usos de un código y, si se da el alumno, los suyos. */
export interface UsosDelCodigo {
  readonly usos: number;
  readonly usosDelAlumno: number;
}

/**
 * Cuántos usos tiene un código con «ahora» (definición «Uso» de la spec 015, DR-4, DT-3): las matrículas de la academia con ese `descuento_id` que están `VIGENTE`,
 * `FINALIZADA` o `RESERVADA` con `reserva_vence_en` nula o posterior a «ahora». Una `CANCELADA` o una `RESERVADA` vencida no es uso. `excluirMatriculaId` deja fuera una
 * matrícula (la que cambia de código). Se llama después de bloquear el código: así dos transacciones por el último uso se ordenan.
 */
export async function contarUsos(
  tx: TransaccionAcademia,
  descuentoId: string,
  ahora: Date,
  opciones: { alumnoId?: string | null; excluirMatriculaId?: string | null } = {},
): Promise<UsosDelCodigo> {
  const alumnoId = opciones.alumnoId ?? null;
  const excluir = opciones.excluirMatriculaId ?? null;
  const filas = await tx.cliente.$queryRaw<{ usos: number; usos_alumno: number }[]>`
    SELECT count(*)::int AS usos, (count(*) FILTER (WHERE m.alumno_id = ${alumnoId}::uuid))::int AS usos_alumno
      FROM matriculas m
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.descuento_id = ${descuentoId}::uuid
       AND (${excluir}::uuid IS NULL OR m.id <> ${excluir}::uuid)
       AND (m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
            OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))`;
  const fila = filas[0];
  return { usos: fila?.usos ?? 0, usosDelAlumno: fila?.usos_alumno ?? 0 };
}

/** Lo que pide validar un código. */
export interface EntradaDeValidacion {
  /** Lo que escribió la persona: se normaliza aquí. */
  readonly texto: string;
  /** El plan de la matrícula (el elegido). */
  readonly planId: string;
  /** El alumno, si se conoce: con él se comprueba `LIMITE_DEL_ALUMNO`. La cotización pública no lo conoce. */
  readonly alumnoId?: string | null;
  readonly ahora: Date;
  /** Una matrícula que no cuenta como uso (la que cambia de código). */
  readonly excluirMatriculaId?: string | null;
  /** Otros códigos que se bloquean en la misma sentencia (el que la matrícula tiene y se reemplaza, criterio 21): dos códigos, por id, nunca en dos sentencias. */
  readonly bloquearTambien?: readonly string[];
}

/**
 * Valida un código y devuelve el motivo de rechazo, o el código si se acepta (criterios 14 a 17). Los pasos de la plantilla de `plan.md`: normaliza el texto (uno no válido
 * es `NO_EXISTE`), busca el código en la academia de `tx`, lo bloquea (si `bloquear`), lo vuelve a leer ya bloqueado y decide con los usos contados después. Con
 * `bloquear` falso es la cotización: lee sin bloquear ni escribir (lectura informativa).
 */
export async function validarDescuento(
  tx: TransaccionAcademia,
  entrada: EntradaDeValidacion,
  bloquear: boolean,
): Promise<{ motivo: MotivoDescuentoNoAplicable } | { descuento: DescuentoLeido }> {
  const id = await buscarIdPorTexto(tx, entrada.texto);
  if (id === null) return { motivo: 'NO_EXISTE' };
  const filas = bloquear
    ? await bloquearDescuentos(tx, [id, ...(entrada.bloquearTambien ?? [])])
    : await leerDescuentosPorId(tx, [id]);
  const fila = filas.find((candidata) => candidata.id === id);
  if (!fila) return { motivo: 'NO_EXISTE' };
  const alumnoId = entrada.alumnoId ?? null;
  const { usos, usosDelAlumno } = await contarUsos(tx, fila.id, entrada.ahora, {
    alumnoId,
    excluirMatriculaId: entrada.excluirMatriculaId ?? null,
  });
  const motivo = decidirDescuento(fila, {
    hoy: hoyEnLima(entrada.ahora),
    planId: entrada.planId.toLowerCase(),
    usos,
    usosDelAlumno: alumnoId === null ? null : usosDelAlumno,
  });
  return motivo === null ? { descuento: fila } : { motivo };
}

/**
 * Bloquea el código, lo valida con «ahora», el plan y el alumno, y lo devuelve; si no se acepta, 409 `DESCUENTO_NO_APLICABLE` con el motivo (criterio 14). Quien llama
 * ya bloqueó las clases (criterio 30) y no ha tocado la caja.
 */
export async function exigirDescuento(tx: TransaccionAcademia, entrada: EntradaDeValidacion): Promise<DescuentoLeido> {
  const resultado = await validarDescuento(tx, entrada, true);
  if ('motivo' in resultado) throw descuentoNoAplicable(resultado.motivo);
  return resultado.descuento;
}

/** La misma validación sin bloquear ni escribir: la cotización (criterios 18 y 24). */
export async function cotizarDescuento(tx: TransaccionAcademia, entrada: EntradaDeValidacion): Promise<DescuentoLeido> {
  const resultado = await validarDescuento(tx, entrada, false);
  if ('motivo' in resultado) throw descuentoNoAplicable(resultado.motivo);
  return resultado.descuento;
}

/**
 * Al volver a pagar tras un rechazo (criterio 27, DT-14): la matrícula está `CANCELADA`, así que su uso se liberó; se vuelve a pedir con el código bloqueado. Si los usos
 * del código ya llegaron a `usos_maximos`, `AGOTADO`; si los del alumno llegaron a `usos_por_alumno`, `LIMITE_DEL_ALUMNO`. No mira `activo`, las fechas ni los planes: el
 * descuento quedó fijo (DR-5). Sin descuento, no hace nada. Se llama después de `exigirCupoDeLaMatricula` (las clases ya están bloqueadas) y antes de la caja.
 */
export async function exigirUsoAlVolverAPagar(
  tx: TransaccionAcademia,
  matricula: { readonly id: string; readonly alumnoId: string; readonly descuentoId: string | null },
  ahora: Date,
): Promise<void> {
  if (matricula.descuentoId === null) return;
  const [fila] = await bloquearDescuentos(tx, [matricula.descuentoId]);
  // La llave compuesta impide un descuento inexistente: sin fila, no hay nada que contar.
  if (!fila) return;
  const { usos, usosDelAlumno } = await contarUsos(tx, fila.id, ahora, {
    alumnoId: matricula.alumnoId,
    excluirMatriculaId: matricula.id,
  });
  if (usos >= fila.usosMaximos) throw descuentoNoAplicable('AGOTADO');
  if (fila.usosPorAlumno !== null && usosDelAlumno >= fila.usosPorAlumno)
    throw descuentoNoAplicable('LIMITE_DEL_ALUMNO');
}

/**
 * Escribe (o quita, con `null`) el descuento aplicado de una matrícula (criterio 2): las tres columnas a la vez, que la base exige. Solo el tipo y el valor que tiene el código
 * en este momento: lo editado después no cambia lo aplicado (criterio 9).
 */
export async function escribirDescuentoAplicado(
  tx: TransaccionAcademia,
  matriculaId: string,
  descuento: DescuentoParaEscribir | null,
  ahora: Date,
): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE matriculas
       SET descuento_id = ${descuento?.id ?? null}::uuid, descuento_tipo = ${descuento?.tipo ?? null}::tipo_descuento,
           descuento_valor = ${descuento === null ? null : descuento.valor.toFixed(2)}::numeric(10,2), actualizado_en = ${ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matriculaId}::uuid`;
}
