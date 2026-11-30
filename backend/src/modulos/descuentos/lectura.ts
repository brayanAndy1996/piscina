import type { Descuento as DescuentoDeLaApi, TipoDescuento } from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { hoyEnLima } from '../../comun/fechas';
import { Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import { datosDelTotalDeLaFila, montoDescontado } from '../pagos/dominio/total';
import { estadoDelDescuento } from './dominio/estado';

/** Cuántos códigos trae la lista como mucho (criterio 8). */
export const TOPE_DE_LA_LISTA = 500;

/** El orden del español para ordenar los planes de un código por nombre. */
const COMPARADOR = new Intl.Collator('es');

interface FilaDelCodigo {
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

interface FilaDelUso {
  descuento_id: string;
  monto_calculado: string;
  monto_ajustado: string | null;
  precio_plan: string;
  clases_por_mes_plan: number;
  clases_totales: number;
  descuento_tipo: TipoDescuento;
  descuento_valor: string;
  confirmado: boolean;
}

/**
 * Los códigos de la academia con su estado, sus usos y lo descontado (criterio 8, DT-17): sin bloquear, sin escribir y sin auditar. Con `id`, solo ese código (la respuesta
 * del alta y de la edición); sin él, hasta `TOPE_DE_LA_LISTA`, del más reciente al más antiguo (`hayMas` si había más). El estado se calcula con hoy de Lima y los usos
 * con «ahora» (definición «Uso»); el monto descontado suma, de los usos confirmados, el total sin descuento menos el total a cobrar, con `totalACobrar`.
 */
export async function leerDescuentosConUsos(
  tx: TransaccionAcademia,
  ahora: Date,
  pedido: { id: string } | null,
): Promise<{ descuentos: DescuentoDeLaApi[]; hayMas: boolean }> {
  const filas =
    pedido === null
      ? await tx.cliente.$queryRaw<FilaDelCodigo[]>`
          SELECT id::text AS id, codigo, descripcion, tipo::text AS tipo, valor::text AS valor, to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
                 to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin, usos_maximos::int AS usos_maximos, usos_por_alumno::int AS usos_por_alumno,
                 plan_ids::text[] AS plan_ids, activo
            FROM descuentos
           WHERE academia_id = ${tx.academiaId}::uuid
           ORDER BY creado_en DESC, id DESC
           LIMIT ${TOPE_DE_LA_LISTA + 1}::int`
      : await tx.cliente.$queryRaw<FilaDelCodigo[]>`
          SELECT id::text AS id, codigo, descripcion, tipo::text AS tipo, valor::text AS valor, to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
                 to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin, usos_maximos::int AS usos_maximos, usos_por_alumno::int AS usos_por_alumno,
                 plan_ids::text[] AS plan_ids, activo
            FROM descuentos
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${pedido.id}::uuid`;
  const hayMas = filas.length > TOPE_DE_LA_LISTA;
  const codigos = hayMas ? filas.slice(0, TOPE_DE_LA_LISTA) : filas;
  if (codigos.length === 0) return { descuentos: [], hayMas: false };

  // Los usos de esos códigos: una sola consulta con los datos de la base de cada matrícula y si tiene un pago confirmado.
  const usos = await tx.cliente.$queryRaw<FilaDelUso[]>`
    SELECT m.descuento_id::text AS descuento_id, m.monto_calculado::text AS monto_calculado, m.monto_ajustado::text AS monto_ajustado,
           m.precio_plan::text AS precio_plan, m.clases_por_mes_plan::int AS clases_por_mes_plan, m.clases_totales::int AS clases_totales,
           m.descuento_tipo::text AS descuento_tipo, m.descuento_valor::text AS descuento_valor,
           EXISTS (SELECT 1 FROM pagos p WHERE p.academia_id = m.academia_id AND p.matricula_id = m.id
                      AND p.estado = 'CONFIRMADO'::estado_pago) AS confirmado
      FROM matriculas m
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.descuento_id = ANY(${codigos.map((codigo) => codigo.id)}::uuid[])
       AND (m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
            OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz)))`;

  // Los nombres de los planes de los códigos que no valen para todos.
  const idsDePlanes = [...new Set(codigos.flatMap((codigo) => codigo.plan_ids ?? []))];
  const planes =
    idsDePlanes.length === 0
      ? []
      : await tx.cliente.$queryRaw<{ id: string; nombre: string }[]>`
          SELECT id::text AS id, nombre FROM planes WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${idsDePlanes}::uuid[])`;
  const nombreDelPlan = new Map(planes.map((plan) => [plan.id, plan.nombre]));

  const hoy = hoyEnLima(ahora);
  const descuentos = codigos.map((codigo): DescuentoDeLaApi => {
    const susUsos = usos.filter((uso) => uso.descuento_id === codigo.id);
    const confirmados = susUsos.filter((uso) => uso.confirmado);
    const descontado = confirmados.reduce(
      (suma, uso) =>
        suma.plus(
          montoDescontado(
            datosDelTotalDeLaFila({
              monto_calculado: uso.monto_calculado,
              monto_ajustado: uso.monto_ajustado,
              precio_plan: uso.precio_plan,
              clases_por_mes_plan: uso.clases_por_mes_plan,
              clases_totales: uso.clases_totales,
              descuento_codigo: codigo.codigo,
              descuento_tipo: uso.descuento_tipo,
              descuento_valor: uso.descuento_valor,
            }),
          ),
        ),
      new Decimal(0),
    );
    return {
      id: codigo.id,
      codigo: codigo.codigo,
      descripcion: codigo.descripcion,
      tipo: codigo.tipo,
      valor: aTextoMonto(codigo.valor),
      fechaInicio: codigo.fecha_inicio,
      fechaFin: codigo.fecha_fin,
      usosMaximos: codigo.usos_maximos,
      usosPorAlumno: codigo.usos_por_alumno,
      planes:
        codigo.plan_ids === null
          ? null
          : codigo.plan_ids
              .map((id) => ({ id, nombre: nombreDelPlan.get(id) ?? '' }))
              .sort((a, b) => COMPARADOR.compare(a.nombre, b.nombre) || (a.id < b.id ? -1 : 1)),
      activo: codigo.activo,
      estado: estadoDelDescuento(
        {
          activo: codigo.activo,
          fechaInicio: codigo.fecha_inicio,
          fechaFin: codigo.fecha_fin,
          usosMaximos: codigo.usos_maximos,
        },
        susUsos.length,
        hoy,
      ),
      usos: susUsos.length,
      usosConfirmados: confirmados.length,
      montoDescontado: aTextoMonto(descontado),
    };
  });
  return { descuentos, hayMas };
}
