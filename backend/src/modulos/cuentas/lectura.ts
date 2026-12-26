import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia } from '../../infraestructura/prisma';
import { indiceDeMes, mesDeIndice } from '../mensualidades/dominio/meses';
import { ultimoDiaDelMes } from '../mensualidades/dominio/ventana';
import { type CuentaEvaluada, estadoDeLaCuenta, puedeReactivarse } from './dominio/cuenta';

/**
 * La lectura de la cuenta de un alumno (spec 043a, criterios 1, 6, 12 y 18; DT-1 y DT-2). Sin Nest y sin bloqueos; la usan la sesión, `mi-cuenta`, la ficha, las listas aparte, el pago y la
 * reactivación, así que no pueden separarse. Los meses pagados son los de `coberturaPagada` (039): matrículas `VIGENTE` o `FINALIZADA`.
 *
 * La sesión de un `ALUMNO` la lee con una segunda sentencia de su misma transacción (la del personal no cambia ni nombra las tablas del negocio). La comprobación corre en cada petición de un alumno: son búsquedas por llave (una por dato) con `LIMIT` o agregados sobre las filas de un solo alumno, con índices que empiezan por
 * `(academia_id, alumno_id)`. No depende de las estadísticas de PostgreSQL.
 */

/** Las columnas de los hechos de una cuenta, todas con el prefijo `cuenta_` para no chocar con las de quien las une. */
export interface FilaDeHechos {
  cuenta_alumno_id: string | null;
  cuenta_inactivo: boolean | null;
  /** El índice (`anio * 12 + mes − 1`) del último mes pagado. */
  cuenta_ultimo_mes: number | null;
  cuenta_liberada_en: Date | null;
  cuenta_en_revision: boolean | null;
  cuenta_bloqueada_desde: string | null;
  cuenta_pagado_hasta: string | null;
  /** Los índices de los meses con un permiso para asistir sin pagar, sin retirar y con clases por usar (043b). */
  cuenta_meses_con_permiso: number[] | null;
}

/**
 * Una fila de hechos por cada alumno de `alumnos al` que cumple `condicion` (quien llama filtra por academia). Un `CLIENTE` no tiene cuenta: quien llama lo excluye.
 */
export function hechosDeCuentaSql(condicion: Fragmento): Fragmento {
  return sql`
    SELECT al.id::text AS cuenta_alumno_id,
           (al.estado = 'INACTIVO'::estado_alumno) AS cuenta_inactivo,
           (SELECT max(m.anio::int * 12 + m.mes::int - 1) FROM matriculas m
             WHERE m.academia_id = al.academia_id AND m.alumno_id = al.id
               AND m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula))::int AS cuenta_ultimo_mes,
           (SELECT max(l.liberada_en) FROM matriculas l
             WHERE l.academia_id = al.academia_id AND l.alumno_id = al.id AND l.liberada_en IS NOT NULL) AS cuenta_liberada_en,
           EXISTS (SELECT 1 FROM pagos p
                    WHERE p.academia_id = al.academia_id AND p.estado = 'PENDIENTE_VERIFICACION'::estado_pago
                      AND p.alumno_id = al.id AND p.cobro_id IS NOT NULL) AS cuenta_en_revision,
           to_char(b.bloqueada_desde, 'YYYY-MM-DD') AS cuenta_bloqueada_desde,
           to_char(b.pagado_hasta, 'YYYY-MM-DD') AS cuenta_pagado_hasta,
           (SELECT array_agg(pe.anio::int * 12 + pe.mes::int - 1) FROM permisos_sin_pago pe
             WHERE pe.academia_id = al.academia_id AND pe.alumno_id = al.id AND pe.retirado_en IS NULL AND pe.usadas < pe.tope) AS cuenta_meses_con_permiso
      FROM alumnos al
      LEFT JOIN bloqueos_cuenta b ON b.academia_id = al.academia_id AND b.alumno_id = al.id AND b.reactivada_en IS NULL
     WHERE ${condicion}`;
}

/** Los hechos de una cuenta que no dependen del reloj. */
export interface HechosDeCuenta {
  readonly alumnoId: string;
  readonly inactivo: boolean;
  readonly ultimoMesPagado: number | null;
  readonly ultimaLiberacion: Date | null;
  readonly pagoEnRevision: boolean;
  readonly bloqueo: { readonly bloqueadaDesde: string; readonly pagadoHasta: string | null } | null;
  /** Meses (índices) con un permiso sin retirar y con clases por usar: vale el del mes de «ahora» (043b, criterio 30). */
  readonly mesesConPermiso: readonly number[];
}

/** Los hechos de una fila de `hechosDeCuentaSql`, o `null` si no hubo alumno (un `LEFT JOIN` sin fila). */
export function hechosDeLaFila(fila: FilaDeHechos | undefined): HechosDeCuenta | null {
  if (!fila || fila.cuenta_alumno_id === null) return null;
  return {
    alumnoId: fila.cuenta_alumno_id,
    inactivo: fila.cuenta_inactivo === true,
    ultimoMesPagado: fila.cuenta_ultimo_mes,
    ultimaLiberacion: fila.cuenta_liberada_en,
    pagoEnRevision: fila.cuenta_en_revision === true,
    bloqueo:
      fila.cuenta_bloqueada_desde === null
        ? null
        : { bloqueadaDesde: fila.cuenta_bloqueada_desde, pagadoHasta: fila.cuenta_pagado_hasta },
    mesesConPermiso: fila.cuenta_meses_con_permiso ?? [],
  };
}

export interface CuentaLeida extends CuentaEvaluada {
  readonly hechos: HechosDeCuenta;
  /** L, o `null`. */
  readonly ultimoDiaCubierto: string | null;
  readonly puedeReactivar: boolean;
}

/** L de los hechos: el último día del último mes pagado o, sin ninguno, el día de Lima de la última liberación. */
function ultimoDiaCubiertoDe({ ultimoMesPagado, ultimaLiberacion }: HechosDeCuenta): string | null {
  if (ultimoMesPagado !== null) return ultimoDiaDelMes(mesDeIndice(ultimoMesPagado));
  return ultimaLiberacion === null ? null : hoyEnLima(ultimaLiberacion);
}

/** La cuenta en el instante `ahora` (el reloj de la aplicación, en Lima). */
export function evaluarCuenta(hechos: HechosDeCuenta, ahora: Date): CuentaLeida {
  const ultimoDiaCubierto = ultimoDiaCubiertoDe(hechos);
  const entrada = {
    hoy: hoyEnLima(ahora),
    ultimoDiaCubierto,
    pagoEnRevision: hechos.pagoEnRevision,
    // El mes pagado no necesita mirarse: entonces no debe y el aviso es `SIN_AVISO` antes que cualquier permiso.
    permisoVigente: hechos.mesesConPermiso.includes(indiceDeMes(anioYMesEnLima(ahora))),
    bloqueoGuardado: hechos.bloqueo,
    inactivo: hechos.inactivo,
  };
  return {
    ...estadoDeLaCuenta(entrada),
    hechos,
    ultimoDiaCubierto,
    puedeReactivar: puedeReactivarse({ ...entrada, tieneMesPagado: hechos.ultimoMesPagado !== null }),
  };
}

/** La cuenta de un alumno (que no es `CLIENTE`) de la academia de `tx`, o `null` si no existe. `alumnoId` ya es un UUID. */
export async function leerCuentaDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  ahora: Date,
): Promise<CuentaLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeHechos[]>`
    ${hechosDeCuentaSql(sql`al.academia_id = ${tx.academiaId}::uuid AND al.id = ${alumnoId}::uuid AND al.estado <> 'CLIENTE'::estado_alumno`)}`;
  const hechos = hechosDeLaFila(filas[0]);
  return hechos === null ? null : evaluarCuenta(hechos, ahora);
}
