import {
  type ConsultaAuditoria,
  consultaAuditoriaSchema,
  errorDelRangoDeReporte,
  rangoDeReporte,
} from '@aquagestion/contratos';

/** Lo que se escribe en los filtros de «Auditoría»; vacío es «todos». El alumno se elige aparte. */
export interface CamposDeAuditoria {
  desde: string;
  hasta: string;
  tipo: string;
  quien: string;
}

export type ConsultaDeAuditoria = ConsultaAuditoria;

export type ErroresDeAuditoria = Partial<Record<keyof CamposDeAuditoria | 'alumnoId', string>>;

/** Del día 1 del mes a hoy, sin más filtros (criterio 7). `hoy` es el de Lima. */
export function camposPorOmision(hoy: string): CamposDeAuditoria {
  return { ...rangoDeReporte({}, hoy), tipo: '', quien: '' };
}

export type ResultadoDeLaConsulta =
  { ok: true; consulta: ConsultaDeAuditoria } | { ok: false; errores: ErroresDeAuditoria };

/** Valida lo escrito con el esquema del contrato y con el rango que la API va a aplicar (una sola fecha puede quedar en el futuro o pasar de 12 meses). */
export function consultaDeCampos(
  campos: CamposDeAuditoria,
  alumnoId: string | undefined,
  hoy: string,
): ResultadoDeLaConsulta {
  const escritos = Object.fromEntries(Object.entries({ ...campos, alumnoId }).filter(([, valor]) => Boolean(valor)));
  const validado = consultaAuditoriaSchema.safeParse(escritos);
  if (!validado.success) {
    const errores: ErroresDeAuditoria = {};
    for (const problema of validado.error.issues) {
      const campo = problema.path[0] as keyof ErroresDeAuditoria;
      errores[campo] ??= problema.message;
    }
    return { ok: false, errores };
  }
  const error = errorDelRangoDeReporte(rangoDeReporte(validado.data, hoy), hoy);
  if (error !== null) return { ok: false, errores: { [error.campo]: error.mensaje } };
  return { ok: true, consulta: validado.data };
}

const PARAMETROS = ['desde', 'hasta', 'tipo', 'quien', 'alumnoId', 'despuesDe'] as const;

/** La cadena de consulta, siempre en el mismo orden y sin los vacíos. */
export function textoDeLaConsulta(consulta: ConsultaDeAuditoria): string {
  const parametros = new URLSearchParams();
  for (const nombre of PARAMETROS) {
    const valor = consulta[nombre];
    if (valor) parametros.set(nombre, valor);
  }
  return parametros.toString();
}
