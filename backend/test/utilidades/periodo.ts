// spec: 039-cobro (pruebas protegidas)

/** El `periodo` de las respuestas de un cobro (039b, criterio 18): `cantidad` meses seguidos desde `desde` (`AAAA-MM`), escrito aquí. */
export interface Periodo {
  desde: string;
  hasta: string;
  cantidad: number;
}

export function periodoDe(desde: string, cantidad = 1): Periodo {
  const [anio = 0, mes = 1] = desde.split('-').map(Number);
  const indice = anio * 12 + (mes - 1) + (cantidad - 1);
  const hasta = `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`;
  return { desde, hasta, cantidad };
}
