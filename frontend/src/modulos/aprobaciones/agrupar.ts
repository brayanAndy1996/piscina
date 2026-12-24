import type { PendienteDeAprobacion } from '@aquagestion/contratos';
import type { PendienteDeFoto, PendienteSinFoto } from './TarjetaDeAprobacion';

export type EntradaDeLaBandeja =
  | { clave: string; fotos: null; pendiente: PendienteSinFoto }
  | { clave: string; fotos: [PendienteDeFoto, ...PendienteDeFoto[]] };

/** La bandeja no trae el id del entrenador: se le reconoce por su nombre. */
const quienYDeQuien = (foto: PendienteDeFoto) =>
  `${foto.alumno.id} ${foto.entrenador.nombres} ${foto.entrenador.apellidos}`;

/**
 * La bandeja con las fotos seguidas del mismo alumno y entrenador juntas en una sola entrada (spec 041b, criterio 48); lo demás, de a una y en el mismo orden.
 * La clave de un grupo no depende de sus fotos (al aprobar la primera, la tarjeta sigue siendo la misma).
 */
export function agruparPendientes(pendientes: readonly PendienteDeAprobacion[]): EntradaDeLaBandeja[] {
  const entradas: EntradaDeLaBandeja[] = [];
  const grupos = new Map<string, number>();
  for (const pendiente of pendientes) {
    if (pendiente.tipo !== 'FOTO') {
      entradas.push({ clave: pendiente.id, fotos: null, pendiente });
      continue;
    }
    const de = quienYDeQuien(pendiente);
    const anterior = entradas[entradas.length - 1];
    if (anterior?.fotos && quienYDeQuien(anterior.fotos[0]) === de) {
      anterior.fotos.push(pendiente);
      continue;
    }
    const vez = (grupos.get(de) ?? 0) + 1;
    grupos.set(de, vez);
    entradas.push({ clave: `fotos ${de} ${vez}`, fotos: [pendiente] });
  }
  return entradas;
}
