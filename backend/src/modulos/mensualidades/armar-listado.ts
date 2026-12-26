import type { EstadoMensualidad, FilaDelListadoMensualidades, MensualidadDelListado } from '@aquagestion/contratos';
import { elegirMensualidades } from './dominio/mensualidad-elegida';
import { coberturaPagada } from './dominio/meses';
import { agruparPorMes, claveDelMes, type FilaDeMatricula } from './lectura-de-estado';

/**
 * El armado del listado de mensualidades (spec 010b, criterios 24 y 25; extraído en la 034, DT-10): una función pura, sin base de datos ni Nest, que usan el listado de
 * recepción (que corta en 500 filas) y R7 «Mensualidades» (que no corta). Con las matrículas ya leídas de los meses X−1, X y (si X es el mes en curso) X+1, decide el estado de
 * cada alumno (`elegirMensualidades` → `estadoDeMensualidad`), aplica los filtros de plan, clase y nivel, cuenta por estado a quienes cumplen esos filtros (sin el de estado,
 * criterio 25) y devuelve las filas en el orden por apellidos, nombres e id. Así el listado y R7 no pueden separarse.
 */

export interface FiltrosDelListado {
  readonly estado?: EstadoMensualidad | undefined;
  readonly planId?: string | undefined;
  readonly claseId?: string | undefined;
  readonly nivel?: FilaDelListadoMensualidades['nivel'] | undefined;
}

export interface EntradaDeArmarListado {
  readonly filas: readonly FilaDeMatricula[];
  /** Los meses pagados de cada alumno (`leerMesesPagados`), para «pagado hasta»; sin ellos, los dos campos van nulos. */
  readonly mesesPagados?: ReadonlyMap<string, readonly string[]>;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** El mes del listado, `AAAA-MM`, no posterior al mes de hoy. */
  readonly mes: string;
  readonly diasPorVencer: number;
  readonly filtros: FiltrosDelListado;
}

/** Una fila del listado y si la mensualidad del mes pedido está pagada (D-42 punto 3: lo que cuenta como «alumno activo»). */
export interface FilaArmada {
  readonly fila: FilaDelListadoMensualidades;
  readonly mesPagado: boolean;
}

export interface ListadoArmado {
  /** Cuántos alumnos hay por estado con los filtros de plan, clase y nivel (sin el de estado). */
  readonly totales: Readonly<Record<EstadoMensualidad, number>>;
  /** Cuántos de esos alumnos tienen la mensualidad del mes pagada. */
  readonly conMesPagado: number;
  /** Los alumnos que cumplen todos los filtros, por apellidos, nombres e id. */
  readonly alumnos: readonly FilaArmada[];
}

const COMPARADOR = new Intl.Collator('es');

function aMensualidad(fila: FilaDeMatricula): MensualidadDelListado {
  return {
    mes: claveDelMes({ anio: fila.anio, mes: fila.mes }),
    plan: { id: fila.plan_id, nombre: fila.plan_nombre },
    clases: fila.clases,
    clasesUsadas: fila.clases_usadas,
    clasesTotales: fila.clases_totales,
  };
}

interface Candidato extends FilaArmada {
  readonly planId: string;
  readonly claseIds: readonly string[];
}

export function armarListado(entrada: EntradaDeArmarListado): ListadoArmado {
  const candidatos: Candidato[] = [];
  for (const [alumnoId, meses] of agruparPorMes(entrada.filas)) {
    const {
      estado,
      actual,
      siguiente: delSiguiente,
    } = elegirMensualidades({ hoy: entrada.hoy, mes: entrada.mes, diasPorVencer: entrada.diasPorVencer, meses });
    if (estado === null || actual === null) continue;
    candidatos.push({
      planId: actual.plan_id,
      claseIds: actual.clases.flatMap((clase) => (clase.id === null ? [] : [clase.id])),
      mesPagado: meses.get(entrada.mes)?.pagada === true,
      fila: {
        alumnoId,
        nombres: actual.nombres,
        apellidos: actual.apellidos,
        nivel: actual.nivel,
        estado,
        mensualidad: aMensualidad(actual),
        siguiente: delSiguiente === null ? null : { mes: delSiguiente.mes, estado: delSiguiente.estado },
        ...coberturaPagada(entrada.mesesPagados?.get(alumnoId) ?? [], entrada.hoy),
      },
    });
  }

  // Los filtros de plan, clase y nivel (por la mensualidad de la fila y por el nivel del alumno); los totales los cuentan antes del filtro de estado.
  const planId = entrada.filtros.planId?.toLowerCase();
  const claseId = entrada.filtros.claseId?.toLowerCase();
  const conFiltros = candidatos.filter(
    (candidato) =>
      (planId === undefined || candidato.planId === planId) &&
      (claseId === undefined || candidato.claseIds.includes(claseId)) &&
      (entrada.filtros.nivel === undefined || candidato.fila.nivel === entrada.filtros.nivel),
  );
  const totales: Record<EstadoMensualidad, number> = {
    AL_DIA: 0,
    POR_VENCER: 0,
    VENCIDO: 0,
    PENDIENTE_VERIFICACION: 0,
  };
  let conMesPagado = 0;
  for (const candidato of conFiltros) {
    totales[candidato.fila.estado] += 1;
    if (candidato.mesPagado) conMesPagado += 1;
  }

  const alumnos = conFiltros
    .filter((candidato) => entrada.filtros.estado === undefined || candidato.fila.estado === entrada.filtros.estado)
    .map(({ fila, mesPagado }) => ({ fila, mesPagado }))
    .sort(
      (a, b) =>
        COMPARADOR.compare(a.fila.apellidos, b.fila.apellidos) ||
        COMPARADOR.compare(a.fila.nombres, b.fila.nombres) ||
        (a.fila.alumnoId < b.fila.alumnoId ? -1 : a.fila.alumnoId > b.fila.alumnoId ? 1 : 0),
    );
  return { totales, conMesPagado, alumnos };
}
