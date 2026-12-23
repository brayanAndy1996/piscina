import {
  type AsistenciaPorClase,
  type AsistenciaPorHora,
  type ClaseDeReporte,
  type MesDeAsistenciaDeAlumno,
  NIVELES,
  type RegistroDeAsistencia,
  type RegistroDeFalta,
  type RespuestaAsistenciaGeneral,
  type SesionDeReporte,
  type TotalesDeAsistenciaDeAlumno,
} from '@aquagestion/contratos';
import { Decimal } from '../../../infraestructura/prisma';
import type { SesionLeida } from '../../asistencia';

/**
 * Las cifras de los reportes de asistencia (spec 034, criterios 15, 16 y 19; DT-7). Funciones puras, sin base de datos ni Nest y sin depender de la zona del proceso (las fechas
 * y las horas ya llegan en Lima). Los porcentajes y los promedios se calculan con `Decimal`, con un decimal y la mitad hacia arriba, y viajan como texto (`"45.0"`): nunca con
 * coma flotante.
 */

const UN_DECIMAL = 1;

/** `parte × 100 ÷ total` con un decimal (mitad hacia arriba) como texto; con `total` en cero, `"0.0"`. */
export function porcentajeDeTexto(parte: number, total: number): string {
  if (total === 0) return (0).toFixed(UN_DECIMAL);
  return new Decimal(parte).mul(100).div(total).toDecimalPlaces(UN_DECIMAL, Decimal.ROUND_HALF_UP).toFixed(UN_DECIMAL);
}

/** `parte ÷ total` con un decimal (mitad hacia arriba) como texto; con `total` en cero, `"0.0"`. */
export function promedioDeTexto(parte: number, total: number): string {
  if (total === 0) return (0).toFixed(UN_DECIMAL);
  return new Decimal(parte).div(total).toDecimalPlaces(UN_DECIMAL, Decimal.ROUND_HALF_UP).toFixed(UN_DECIMAL);
}

/** Lo que se suma de una sesión (y de varias): las cifras de asistencia. */
interface Cifras {
  asistentes: number;
  puntuales: number;
  tardes: number;
  deOtroHorario: number;
  recuperando: number;
  faltas: number;
}

const cifrasEnCero = (): Cifras => ({
  asistentes: 0,
  puntuales: 0,
  tardes: 0,
  deOtroHorario: 0,
  recuperando: 0,
  faltas: 0,
});

function sumar(destino: Cifras, parte: Cifras): void {
  destino.asistentes += parte.asistentes;
  destino.puntuales += parte.puntuales;
  destino.tardes += parte.tardes;
  destino.deOtroHorario += parte.deOtroHorario;
  destino.recuperando += parte.recuperando;
  destino.faltas += parte.faltas;
}

/** Una sesión de una clase (no de un horario sin clase): tiene id y entrenador. */
type SesionConClase = SesionLeida & {
  readonly claseId: string;
  readonly entrenadorNombres: string;
  readonly entrenadorApellidos: string;
};

const esConClase = (sesion: SesionLeida): sesion is SesionConClase => sesion.claseId !== null;

const horarioDe = (sesion: SesionLeida) => ({
  nivel: sesion.nivel,
  diaSemana: sesion.diaSemana,
  horaInicio: sesion.claseHoraInicio,
  horaFin: sesion.claseHoraFin,
});

const claseDe = (sesion: SesionConClase): ClaseDeReporte => ({ id: sesion.claseId, ...horarioDe(sesion) });

const ORDEN_DE_NIVEL: ReadonlyMap<string, number> = new Map(NIVELES.map((nivel, indice) => [nivel, indice]));

/** El orden de la grilla (día, hora, nivel e id de la clase). */
function enOrdenDeGrilla(a: SesionConClase, b: SesionConClase): number {
  return (
    a.diaSemana - b.diaSemana ||
    a.claseHoraInicio.localeCompare(b.claseHoraInicio) ||
    (ORDEN_DE_NIVEL.get(a.nivel) ?? 0) - (ORDEN_DE_NIVEL.get(b.nivel) ?? 0) ||
    (a.claseId < b.claseId ? -1 : a.claseId > b.claseId ? 1 : 0)
  );
}

/** El día de la semana (1 lunes … 7 domingo) de una fecha `AAAA-MM-DD`, sin zona. */
function diaDeLaFecha(fecha: string): AsistenciaPorHora['diaSemana'] {
  const [anio = 0, mes = 0, dia = 0] = fecha.split('-').map(Number);
  return (new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() || 7) as AsistenciaPorHora['diaSemana'];
}

/**
 * R4 por día y hora (038b, criterio 36): por cada (día de la semana de la fecha, hora de la sesión) con sesiones, cuántos días distintos hubo, sus asistentes y el porcentaje contra `cupo × días`, con el
 * cupo de ahora (`null` si está cerrada). Una recuperación de cierre cuenta en su día y hora.
 */
export function asistenciaPorHora(
  sesiones: readonly SesionLeida[],
  cupos: ReadonlyMap<string, number | null>,
): AsistenciaPorHora[] {
  const horas = new Map<
    string,
    { diaSemana: AsistenciaPorHora['diaSemana']; horaInicio: string; fechas: Set<string>; asistentes: number }
  >();
  for (const sesion of sesiones) {
    const diaSemana = diaDeLaFecha(sesion.fecha);
    const llave = `${diaSemana}@${sesion.horaInicio}`;
    const fila = horas.get(llave) ?? { diaSemana, horaInicio: sesion.horaInicio, fechas: new Set(), asistentes: 0 };
    horas.set(llave, fila);
    fila.fechas.add(sesion.fecha);
    fila.asistentes += sesion.asistentes;
  }
  return [...horas.values()]
    .sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio))
    .map((fila) => {
      const cupo = cupos.get(fila.horaInicio) ?? null;
      return {
        diaSemana: fila.diaSemana,
        horaInicio: fila.horaInicio,
        fechas: fila.fechas.size,
        cupo,
        asistentes: fila.asistentes,
        promedioPorFecha: promedioDeTexto(fila.asistentes, fila.fechas.size),
        porcentajeOcupacion: cupo === null ? null : porcentajeDeTexto(fila.asistentes, cupo * fila.fechas.size),
      };
    });
}

/**
 * R4 (criterios 15 y 16; 038b, criterio 36): las sesiones tal como llegan (ya ordenadas por fecha, hora de la sesión, nivel e id), una fila por clase con sesiones (en el orden de la grilla), el bloque por
 * día y hora y los totales. Las sesiones y `porClase` no llevan cupo ni porcentaje: el cupo es de la hora, de todos los niveles. `cupos` son los de ahora por hora; con `null` (un filtro por clase, nivel o
 * entrenador, o el alcance `SUS_CLASES`) `porHora` y el porcentaje total son `null`: medirían una parte contra el cupo de todos. El porcentaje total es el de las horas abiertas (sus asistentes sobre
 * cupo × días) y `null` si no hay ninguna. El promedio, asistentes ÷ sesiones. Una sesión sin clase (038a) sale con `clase.id` y `entrenador` nulos y no entra en `porClase`.
 */
export function armarAsistenciaGeneral(
  sesiones: readonly SesionLeida[],
  cupos: ReadonlyMap<string, number | null> | null,
): Pick<RespuestaAsistenciaGeneral, 'sesiones' | 'porClase' | 'porHora' | 'totales'> {
  const delReporte: SesionDeReporte[] = sesiones.map((sesion) => {
    const conClase = esConClase(sesion) ? sesion : null;
    return {
      fecha: sesion.fecha,
      tipo: sesion.deRecuperacionDeCierre ? 'RECUPERACION_CIERRE' : 'NORMAL',
      clase: { id: sesion.claseId, ...horarioDe(sesion) },
      horaInicio: sesion.horaInicio,
      horaFin: sesion.horaFin,
      entrenador:
        conClase === null ? null : { nombres: conClase.entrenadorNombres, apellidos: conClase.entrenadorApellidos },
      asistentes: sesion.asistentes,
      puntuales: sesion.puntuales,
      tardes: sesion.tardes,
      deOtroHorario: sesion.deOtroHorario,
      recuperando: sesion.recuperando,
      faltas: sesion.faltas,
    };
  });

  interface Acumulado {
    muestra: SesionConClase;
    sesiones: number;
    cifras: Cifras;
  }
  const porClase = new Map<string, Acumulado>();
  const total = cifrasEnCero();
  for (const sesion of sesiones) {
    sumar(total, sesion);
    if (!esConClase(sesion)) continue;
    const acumulado = porClase.get(sesion.claseId) ?? { muestra: sesion, sesiones: 0, cifras: cifrasEnCero() };
    porClase.set(sesion.claseId, acumulado);
    acumulado.sesiones += 1;
    sumar(acumulado.cifras, sesion);
  }

  const filas: AsistenciaPorClase[] = [...porClase.values()]
    .sort((a, b) => enOrdenDeGrilla(a.muestra, b.muestra))
    .map((acumulado) => ({
      clase: claseDe(acumulado.muestra),
      entrenador: { nombres: acumulado.muestra.entrenadorNombres, apellidos: acumulado.muestra.entrenadorApellidos },
      sesiones: acumulado.sesiones,
      ...acumulado.cifras,
      promedioPorSesion: promedioDeTexto(acumulado.cifras.asistentes, acumulado.sesiones),
    }));

  const porHora = cupos === null ? null : asistenciaPorHora(sesiones, cupos);
  let lugares = 0;
  let asistentesEnAbiertas = 0;
  for (const hora of porHora ?? []) {
    if (hora.cupo === null) continue;
    lugares += hora.cupo * hora.fechas;
    asistentesEnAbiertas += hora.asistentes;
  }

  return {
    sesiones: delReporte,
    porClase: filas,
    porHora,
    totales: {
      sesiones: sesiones.length,
      ...total,
      promedioPorSesion: promedioDeTexto(total.asistentes, sesiones.length),
      porcentajeOcupacion: lugares === 0 ? null : porcentajeDeTexto(asistentesEnAbiertas, lugares),
    },
  };
}

type Registro = RegistroDeAsistencia | RegistroDeFalta;

/** Los totales de un conjunto de registros de un mes de R5 (criterio 19): asistencias, puntuales, tardes, faltas sin cubrir y por método. */
export function totalesDeRegistros(registros: readonly Registro[]): TotalesDeAsistenciaDeAlumno {
  const totales: TotalesDeAsistenciaDeAlumno = {
    asistencias: 0,
    puntuales: 0,
    tardes: 0,
    faltas: 0,
    qr: 0,
    manuales: 0,
  };
  for (const registro of registros) {
    if (registro.tipo === 'FALTA') {
      totales.faltas += 1;
      continue;
    }
    totales.asistencias += 1;
    if (registro.estadoLlegada === 'PUNTUAL') totales.puntuales += 1;
    else totales.tardes += 1;
    if (registro.metodo === 'QR') totales.qr += 1;
    else totales.manuales += 1;
  }
  return totales;
}

/** Los totales del periodo de R5: la suma de los de cada mes. */
export function totalesDelPeriodo(
  meses: readonly Pick<MesDeAsistenciaDeAlumno, 'totales'>[],
): TotalesDeAsistenciaDeAlumno {
  const periodo: TotalesDeAsistenciaDeAlumno = {
    asistencias: 0,
    puntuales: 0,
    tardes: 0,
    faltas: 0,
    qr: 0,
    manuales: 0,
  };
  for (const { totales } of meses) {
    periodo.asistencias += totales.asistencias;
    periodo.puntuales += totales.puntuales;
    periodo.tardes += totales.tardes;
    periodo.faltas += totales.faltas;
    periodo.qr += totales.qr;
    periodo.manuales += totales.manuales;
  }
  return periodo;
}

/** Los meses `AAAA-MM` de `desde` a `hasta`, los dos incluidos, en orden. Puro sobre el calendario: no depende de la zona del proceso. */
export function mesesDelPeriodo(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  let anio = Number(desde.slice(0, 4));
  let mes = Number(desde.slice(5, 7));
  const ultimo = Number(hasta.slice(0, 4)) * 12 + Number(hasta.slice(5, 7));
  while (anio * 12 + mes <= ultimo) {
    meses.push(`${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}`);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
  return meses;
}
