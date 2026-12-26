import { ErrorNegocio } from './error-negocio';

/**
 * 409 `SIN_CUPO` (038b, criterio 23): algún día y hora no tiene lugar. `detalles.horas` los lista en el orden en que se pidieron, con la misma forma en todas las vías; una hora cerrada es `SIN_CUPO`.
 *
 * Con un cobro de dos meses o más, cada hora lleva además los `meses` (`AAAA-MM`) sin lugar (039b, criterio 21).
 */
export function sinCupoEnHoras(
  horas: readonly { diaSemana: number; horaInicio: string; meses?: readonly string[] }[],
): ErrorNegocio {
  return new ErrorNegocio(409, 'SIN_CUPO', 'Alguno de los días y horas elegidos se llenó. Elige otra opción.', {
    horas: horas.map(({ diaSemana, horaInicio, meses }) => ({
      diaSemana,
      horaInicio,
      ...(meses === undefined ? {} : { meses: [...meses] }),
    })),
  });
}
