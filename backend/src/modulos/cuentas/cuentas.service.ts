import { Inject, Injectable } from '@nestjs/common';
import type { CuentaDelAlumno, MiCuenta, ReactivacionDeCuenta } from '@aquagestion/contratos';
import { cuentaDelAlumnoSchema, miCuentaSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDeLaSesion } from '../alumnos/alumno-de-la-sesion';
import { contarSinDescontarDelMes, leerPermisoDelMes } from '../asistencia/sin-pago';
import { alumnoNoEncontrado } from '../alumnos/errores';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { leerConfiguracion } from '../configuracion/lectura';
import { coberturaPagada, type CoberturaPagada } from '../mensualidades/dominio/meses';
import { mesDeTexto } from '../mensualidades/dominio/ventana';
import { leerMesesPagados } from '../mensualidades/lectura-de-estado';
import { reactivacionSinPago } from './errores';
import { type CuentaLeida, leerCuentaDelAlumno } from './lectura';

/** «Pagado hasta» y «próximo inicio» de la 039 (criterio 46) del alumno, con la fecha de hoy. */
async function leerCobertura(tx: TransaccionAcademia, alumnoId: string, hoy: string): Promise<CoberturaPagada> {
  const meses = await leerMesesPagados(tx, mesDeTexto(hoy.slice(0, 7)), alumnoId);
  return coberturaPagada(meses.get(alumnoId) ?? [], hoy);
}

/**
 * La cuenta de un alumno (spec 043a, criterios 12, 17 y 18; D-43 punto 20): lo que ve el alumno (`mi-cuenta`), lo que ve recepción en la ficha y «Reactivar cuenta». El estado sale de la misma función que
 * decide el 403 (DT-2). Las lecturas no escriben ni auditan; la reactivación es idempotente.
 */
@Injectable()
export class CuentasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CuentasService.name);
  }

  /** `GET /api/mi-cuenta`: el alumno sale solo de la sesión. Sin alumno, el mismo 404 de las demás rutas propias. */
  async miCuenta(academiaId: string, usuarioId: string): Promise<MiCuenta> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const cuenta = await this.cuentaDe(tx, alumno.id, ahora);
        const { pagadoHasta } = await leerCobertura(tx, alumno.id, hoy);
        const configuracion = await leerConfiguracion(tx, { registro: this.registro });
        return miCuentaSchema.parse({
          hoy,
          estado: cuenta.estado,
          diasParaBloqueo: cuenta.diasParaBloqueo,
          pagadoHasta,
          pagoRecibido: cuenta.puedeReactivar,
          contacto: { telefono: configuracion.telefono ?? null, whatsapp: configuracion.whatsappComprobantes ?? null },
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /** `GET /api/alumnos/{id}/cuenta`: 404 con un id que no es UUID, inexistente, de otra academia o de un `CLIENTE`. */
  async deAlumno(academiaId: string, alumnoId: string): Promise<CuentaDelAlumno> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const cuenta = await this.cuentaDe(tx, alumnoId, ahora);
        const { pagadoHasta, proximoInicio } = await leerCobertura(tx, cuenta.hechos.alumnoId, hoy);
        // 043b (criterio 37): el permiso y las asistencias sin pago del mes en curso, solo si hay. Pagado el mes, el permiso ya no tiene efecto y las que sobraron del plan no las descuenta ningún pago.
        const mes = anioYMesEnLima(ahora);
        const permiso = await leerPermisoDelMes(tx, cuenta.hechos.alumnoId, mes);
        const sinDescontar = await contarSinDescontarDelMes(tx, cuenta.hechos.alumnoId, mes);
        return cuentaDelAlumnoSchema.parse({
          hoy,
          estado: cuenta.estado,
          diasParaBloqueo: cuenta.diasParaBloqueo,
          pagadoHasta,
          proximoInicio,
          bloqueaEl: cuenta.bloqueaEl,
          bloqueadaDesde: cuenta.bloqueadaDesde,
          puedeReactivar: cuenta.puedeReactivar,
          ...(permiso !== null && !permiso.retirado && !permiso.mesPagado
            ? { permiso: { tope: permiso.tope, usadas: permiso.usadas } }
            : {}),
          ...(sinDescontar > 0 && permiso?.mesPagado !== true ? { asistenciasSinPago: sinDescontar } : {}),
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /**
   * «Reactivar cuenta» (criterio 12). Orden de bloqueos: actor → alumno `FOR UPDATE` (el mismo que toma cada pago, así no se cruzan) → el bloqueo abierto `FOR UPDATE` → «ahora». Si la cuenta no está
   * bloqueada, `false` sin escribir; si lo está y no hay un pago confirmado después del bloqueo, 409 `REACTIVACION_SIN_PAGO`. No toca el bloqueo por intentos fallidos ni las sesiones.
   */
  async reactivar(sesion: SesionVerificada, alumnoId: string, ip: string | null): Promise<ReactivacionDeCuenta> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const { usuario } = sesion;
    return this.baseDatos.conAcademia(usuario.academiaId, async (tx) => {
      await bloquearActorVigente(tx, actorDeSesion(sesion), { registro: this.registro, ip });
      const alumnos = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'::estado_alumno
           FOR UPDATE`;
      const alumno = alumnos[0];
      if (!alumno) throw alumnoNoEncontrado();
      const abiertos = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM bloqueos_cuenta
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND reactivada_en IS NULL
           FOR UPDATE`;
      // «Ahora» después de los bloqueos: un pago que los tenía ya terminó.
      const ahora = this.reloj.ahora();
      const cuenta = await this.cuentaDe(tx, alumno.id, ahora);
      if (cuenta.estado !== 'BLOQUEADA') return { reactivada: false };
      const bloqueo = abiertos[0];
      if (!cuenta.puedeReactivar || !bloqueo) {
        throw reactivacionSinPago(cuenta.hechos.pagoEnRevision ? 'PAGO_EN_REVISION' : 'SIN_PAGO');
      }
      await tx.cliente.$executeRaw`
        UPDATE bloqueos_cuenta SET reactivada_en = ${ahora}::timestamptz, reactivada_por = ${usuario.id}::uuid
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${bloqueo.id}::uuid AND reactivada_en IS NULL`;
      const { pagadoHasta } = await leerCobertura(tx, alumno.id, hoyEnLima(ahora));
      // Quién, cuándo (la fecha de la entrada), desde cuándo estuvo bloqueada y hasta cuándo está pagada. Sin DNI ni nombres.
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: usuario.id,
        accion: 'CUENTA_REACTIVADA',
        entidad: 'alumno',
        entidadId: alumno.id,
        datosAntes: { bloqueadaDesde: cuenta.bloqueadaDesde },
        datosDespues: { pagadoHasta },
        ip,
      });
      return { reactivada: true };
    });
  }

  /** La cuenta del alumno, o 404 si no existe o es un `CLIENTE`. */
  private async cuentaDe(tx: TransaccionAcademia, alumnoId: string, ahora: Date): Promise<CuentaLeida> {
    const cuenta = await leerCuentaDelAlumno(tx, alumnoId, ahora);
    if (cuenta === null) throw alumnoNoEncontrado();
    return cuenta;
  }
}
