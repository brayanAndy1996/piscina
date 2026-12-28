import type { CifrasDeEntrenador, ResultadoDeSesionDeEntrenador } from '@aquagestion/contratos';
import { hoyEnLima } from '../../../comun/fechas';
import { ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import { ocurrenciaCerrada } from '../../cierres/dominio/afectacion';
import type { FranjaDeCierre } from '../../cierres/dominio/franja';
import { asistioALaMismaHora } from './pendientes';
import type { AsistenciaGuardada, FaltaGuardada } from './sesiones';
import { claveDeSesion, cubreAlTitular } from './tipos';

/**
 * Los registros que leen R6 y «Mi asistencia» (spec 035b, criterios 25, 26 y 28). Dominio puro, sobre lo **registrado** (DT-8): no arma sesiones, así que reasignar o desactivar una clase no cambia el pasado.
 *
 * - Cada asistencia válida es `DICTADA` (de titular) o `REEMPLAZO`, según lo que se guardó.
 * - Cada falta es un registro salvo que esté **cubierta** (la sesión tiene una asistencia de titular o suya, criterio 18 y d) o que esa persona haya asistido a esa misma hora en otra sesión (18, h). Con la
 *   asistencia válida de otro, sigue contando, reemplazada.
 * - Solo las sesiones **ya terminadas** (`fin <= ahora`) y no cerradas; las anuladas no cuentan.
 */

export interface RegistroRegistrado {
  readonly fecha: string;
  readonly claseId: string;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly entrenadorId: string;
  readonly resultado: ResultadoDeSesionDeEntrenador;
  readonly llegadaEn: Date | null;
  readonly estadoLlegada: 'PUNTUAL' | 'TARDE' | null;
  readonly metodo: 'QR' | 'MANUAL' | null;
  /** En una falta, quién la cubrió; `null` en lo demás. */
  readonly reemplazadoPorId: string | null;
}

export interface LoRegistrado {
  readonly ahora: Date;
  readonly asistencias: readonly AsistenciaGuardada[];
  readonly faltas: readonly FaltaGuardada[];
  /** Los cierres vigentes de esas fechas. */
  readonly cierres: readonly FranjaDeCierre[];
}

/**
 * El rango de `desde` a `hasta` (los dos incluidos) partido en tramos seguidos de como mucho `dias` días, en orden. Aritmética de calendario en UTC: no depende de la zona del proceso.
 */
export function tramosDeFechas(desde: string, hasta: string, dias: number): { desde: string; hasta: string }[] {
  const UN_DIA = 24 * 60 * 60 * 1000;
  const fechaDe = (instante: number): string => new Date(instante).toISOString().slice(0, 10);
  const fin = Date.parse(`${hasta}T00:00:00Z`);
  const tramos = [];
  for (let inicio = Date.parse(`${desde}T00:00:00Z`); inicio <= fin; inicio += dias * UN_DIA) {
    tramos.push({ desde: fechaDe(inicio), hasta: fechaDe(Math.min(inicio + (dias - 1) * UN_DIA, fin)) });
  }
  return tramos;
}

/** Todo se decide dentro de una misma fecha: armar un periodo por tramos de fechas y juntarlos da los mismos registros que armarlo de una vez. */
export function armarRegistros(datos: LoRegistrado): RegistroRegistrado[] {
  // Convertir de zona cuesta y aquí hay miles de sesiones: solo hace falta en las de hoy (¿ya terminó?) y en las fechas con algún cierre.
  const hoy = hoyEnLima(datos.ahora);
  const conCierre = new Set(datos.cierres.map((cierre) => cierre.fecha));
  const cuenta = ({ fecha, horaInicio, horaFin }: { fecha: string; horaInicio: string; horaFin: string }): boolean =>
    (fecha < hoy || (fecha === hoy && ventanaDeLaClase(fecha, horaInicio, horaFin).fin <= datos.ahora)) &&
    !(conCierre.has(fecha) && ocurrenciaCerrada(fecha, horaInicio, horaFin, datos.cierres));

  const validas = datos.asistencias.filter((asistencia) => !asistencia.anulada);
  const marcaDeLaSesion = new Map<string, AsistenciaGuardada>();
  const delDia = new Map<string, (AsistenciaGuardada & { marca: AsistenciaGuardada })[]>();
  for (const asistencia of validas) {
    marcaDeLaSesion.set(claveDeSesion(asistencia.claseId, asistencia.fecha), asistencia);
    const lista = delDia.get(asistencia.fecha) ?? [];
    lista.push({ ...asistencia, marca: asistencia });
    delDia.set(asistencia.fecha, lista);
  }

  const registros: RegistroRegistrado[] = validas.filter(cuenta).map((asistencia) => ({
    fecha: asistencia.fecha,
    claseId: asistencia.claseId,
    horaInicio: asistencia.horaInicio,
    horaFin: asistencia.horaFin,
    entrenadorId: asistencia.entrenadorId,
    resultado: asistencia.tipo === 'TITULAR' ? 'DICTADA' : 'REEMPLAZO',
    llegadaEn: asistencia.llegadaEn,
    estadoLlegada: asistencia.estadoLlegada,
    metodo: asistencia.metodo,
    reemplazadoPorId: null,
  }));

  for (const falta of datos.faltas) {
    if (!cuenta(falta)) continue;
    const marca = marcaDeLaSesion.get(claveDeSesion(falta.claseId, falta.fecha));
    if (marca && cubreAlTitular(marca, falta.entrenadorId)) continue;
    if (asistioALaMismaHora({ ...falta, titularId: falta.entrenadorId }, delDia.get(falta.fecha) ?? [])) continue;
    registros.push({
      fecha: falta.fecha,
      claseId: falta.claseId,
      horaInicio: falta.horaInicio,
      horaFin: falta.horaFin,
      entrenadorId: falta.entrenadorId,
      resultado: 'FALTA',
      llegadaEn: null,
      estadoLlegada: null,
      metodo: null,
      reemplazadoPorId: marca?.entrenadorId ?? null,
    });
  }
  return registros;
}

/** Las cifras de unos registros (criterio 25); las particulares no salen de ellos. */
export function cifrasDeRegistros(registros: readonly RegistroRegistrado[], particulares: number): CifrasDeEntrenador {
  const cifras = { dictadas: 0, reemplazos: 0, tardanzas: 0, faltas: 0, faltasReemplazadas: 0, particulares };
  for (const registro of registros) {
    if (registro.resultado === 'DICTADA') {
      cifras.dictadas += 1;
      if (registro.estadoLlegada === 'TARDE') cifras.tardanzas += 1;
    } else if (registro.resultado === 'REEMPLAZO') {
      cifras.reemplazos += 1;
    } else {
      cifras.faltas += 1;
      if (registro.reemplazadoPorId !== null) cifras.faltasReemplazadas += 1;
    }
  }
  return cifras;
}
