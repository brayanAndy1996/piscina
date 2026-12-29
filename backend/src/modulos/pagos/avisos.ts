import { esMenorDeEdad, type Periodo } from '@aquagestion/contratos';
import type { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { periodoDelCobro, periodoEnPalabras } from '../../comun/periodo';
import { enviarSinEsperar, type EnviadorCorreo } from '../../infraestructura/correo';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Los correos del cobro y de la verificación (spec 007, criterio 51): una vez por cada destinatario distinto entre el correo del alumno y,
 * si es menor, el de su apoderado (DR-13 de 005), con los datos actuales del alumno (DR-8). Se leen dentro de la transacción y se envían
 * **después** de confirmarla, sin esperar (D-19). Ningún correo lleva el DNI ni el token.
 */

export interface DestinatarioDelAviso {
  readonly correos: readonly string[];
  readonly codigo: string;
  /** Los meses que se pagan (039b, criterio 18): el correo los dice en palabras. */
  readonly periodo: Periodo;
}

/** La academia que envía, tal como la deja la sesión del actor. */
export interface AcademiaDelAviso {
  readonly id: string;
  readonly nombre: string;
  readonly nombreCorto: string;
}

/** Los correos actuales del alumno y, si es menor, de su apoderado, sin repetir. */
async function correosDe(tx: TransaccionAcademia, alumnoId: string, ahora: Date): Promise<string[]> {
  const personas = await tx.cliente.$queryRaw<
    { correo: string | null; fecha_nacimiento: string; correo_apoderado: string | null }[]
  >`
    SELECT a.correo, a.fecha_nacimiento::text AS fecha_nacimiento, ap.correo AS correo_apoderado
      FROM alumnos a
      LEFT JOIN apoderados ap ON ap.academia_id = a.academia_id AND ap.alumno_id = a.id
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${alumnoId}::uuid`;
  const persona = personas[0];
  const correos: string[] = [];
  if (persona) {
    const menor = esMenorDeEdad(persona.fecha_nacimiento, hoyEnLima(ahora));
    for (const correo of [persona.correo, menor ? persona.correo_apoderado : null]) {
      if (correo !== null && correo !== undefined && correo !== '' && !correos.includes(correo)) correos.push(correo);
    }
  }
  return correos;
}

/** A quién avisar de un cobro de una solicitud, con su código y sus meses. */
export async function destinatariosDelAviso(
  tx: TransaccionAcademia,
  alumnoId: string,
  codigo: string,
  periodo: Periodo,
  ahora: Date,
): Promise<DestinatarioDelAviso> {
  return { correos: await correosDe(tx, alumnoId, ahora), codigo, periodo };
}

/** `PAGO_CONFIRMADO` (criterio 51 a): sin esperar, ni un proveedor lento ni un fallo cambian la respuesta. */
export function avisarPagoConfirmado(
  correo: EnviadorCorreo,
  registro: PinoLogger,
  academia: AcademiaDelAviso,
  aviso: DestinatarioDelAviso,
): void {
  for (const para of aviso.correos) {
    enviarSinEsperar(
      correo,
      {
        academiaId: academia.id,
        para,
        plantilla: 'PAGO_CONFIRMADO',
        datos: {
          nombreAcademia: academia.nombre,
          codigo: aviso.codigo,
          periodoTexto: periodoEnPalabras(aviso.periodo),
          enlaceDeIngreso: `/a/${academia.nombreCorto}/ingresar`,
          aviso:
            'Tu usuario y tu contraseña inicial son tu DNI. Al entrar por primera vez debes cambiar tu contraseña.',
        },
      },
      registro,
    );
  }
}

/**
 * `PAGO_RECHAZADO` (criterio 51 b): el código, el motivo y la indicación de entrar con su enlace o con el código y su DNI para subir otro
 * comprobante. No lleva el enlace de seguimiento: el token no se guarda.
 */
export function avisarPagoRechazado(
  correo: EnviadorCorreo,
  registro: PinoLogger,
  academia: AcademiaDelAviso,
  aviso: DestinatarioDelAviso,
  motivo: string,
): void {
  for (const para of aviso.correos) {
    enviarSinEsperar(
      correo,
      {
        academiaId: academia.id,
        para,
        plantilla: 'PAGO_RECHAZADO',
        datos: {
          nombreAcademia: academia.nombre,
          codigo: aviso.codigo,
          periodoTexto: periodoEnPalabras(aviso.periodo),
          motivo,
          indicacion:
            'Para subir otro comprobante, entra con tu enlace de seguimiento o consulta tu solicitud con tu código y tu DNI.',
        },
      },
      registro,
    );
  }
}

/** El aviso de una renovación (spec 010a, criterio 15, DR-7): a quién, y los meses y el plan del cobro. */
export interface AvisoDeRenovacion {
  readonly correos: readonly string[];
  readonly periodo: Periodo;
  readonly plan: string;
}

/**
 * A quién avisar de una renovación y qué meses y plan lleva: el correo actual del alumno y, si es menor, el de su apoderado, sin repetir, más el
 * periodo y el plan del cobro. Se lee dentro de la transacción y se envía **después** de confirmarla.
 */
export async function avisoDeRenovacion(
  tx: TransaccionAcademia,
  alumnoId: string,
  cobroId: string,
  ahora: Date,
): Promise<AvisoDeRenovacion> {
  const correos = await correosDe(tx, alumnoId, ahora);
  const filas = await tx.cliente.$queryRaw<{ anio: number; mes: number; meses: number; plan: string }[]>`
    SELECT c.anio::int AS anio, c.mes::int AS mes, c.meses::int AS meses, pl.nombre AS plan
      FROM cobros c
      JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = c.plan_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ${cobroId}::uuid`;
  const fila = filas[0];
  if (!fila) throw new Error('El cobro de la renovación no existe.');
  return { correos, periodo: periodoDelCobro(fila), plan: fila.plan };
}

function datosDeLaRenovacion(academia: AcademiaDelAviso, aviso: AvisoDeRenovacion): Record<string, string> {
  return {
    nombreAcademia: academia.nombre,
    mes: aviso.periodo.desde,
    mesTexto: periodoEnPalabras(aviso.periodo),
    plan: aviso.plan,
  };
}

/** `RENOVACION_CONFIRMADA` (criterio 15): la academia, el mes y el plan; sin DNI, token ni credenciales. Sin esperar, como los demás. */
export function avisarRenovacionConfirmada(
  correo: EnviadorCorreo,
  registro: PinoLogger,
  academia: AcademiaDelAviso,
  aviso: AvisoDeRenovacion,
): void {
  for (const para of aviso.correos) {
    enviarSinEsperar(
      correo,
      {
        academiaId: academia.id,
        para,
        plantilla: 'RENOVACION_CONFIRMADA',
        datos: {
          ...datosDeLaRenovacion(academia, aviso),
          aviso: 'Tu pago fue verificado y tu mensualidad está confirmada.',
        },
      },
      registro,
    );
  }
}

/** `RENOVACION_RECHAZADA` (criterio 15): lo mismo, con el motivo y la indicación de acercarse a recepción. */
export function avisarRenovacionRechazada(
  correo: EnviadorCorreo,
  registro: PinoLogger,
  academia: AcademiaDelAviso,
  aviso: AvisoDeRenovacion,
  motivo: string,
): void {
  for (const para of aviso.correos) {
    enviarSinEsperar(
      correo,
      {
        academiaId: academia.id,
        para,
        plantilla: 'RENOVACION_RECHAZADA',
        datos: {
          ...datosDeLaRenovacion(academia, aviso),
          motivo,
          indicacion: 'Acércate a recepción con tu comprobante para registrar otra vez tu renovación.',
        },
      },
      registro,
    );
  }
}
