import { Inject, Injectable } from '@nestjs/common';
import {
  type PermisoSinPago,
  permisoSinPagoSchema,
  type RetiroDePermisoSinPago,
  retiroDePermisoSinPagoSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado } from '../alumnos/errores';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { textoDelMes, ultimoDiaDelMes } from '../mensualidades/dominio/ventana';
import { alumnoInactivoSinPermiso, mensualidadVigente, sinHorarioPrevio, topeMenorALoUsado } from './errores-sin-pago';
import { leerPermisoDelMes, tieneHorarioPrevio } from './sin-pago';

interface AlumnoBloqueado {
  id: string;
  estado: string;
}

/**
 * El permiso para asistir sin pagar (spec 043b, criterios 23, 24 y 30; D-43 punto 19, P-2 y P-5): `PUT` crea o cambia el del mes en curso de Lima y `DELETE` lo retira. Orden de bloqueos: actor →
 * alumno `FOR UPDATE` (el escáner lo toma con `FOR SHARE` y el pago con `FOR UPDATE`, así que ninguno corre a la vez) → el permiso `FOR UPDATE` → «ahora». Repetir sin cambiar nada no escribe ni
 * audita. Activar un permiso que abre una cuenta bloqueada cierra además su bloqueo guardado, con quién y cuándo. La cuenta que ya no tiene un permiso vigente vuelve a la regla normal sola: se calcula
 * en cada petición.
 */
@Injectable()
export class PermisoSinPagoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(PermisoSinPagoService.name);
  }

  async activar(sesion: SesionVerificada, alumnoId: string, tope: number, ip: string | null): Promise<PermisoSinPago> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const { usuario } = sesion;
    return this.baseDatos.conAcademia(usuario.academiaId, async (tx) => {
      const alumno = await this.bloquearActorYAlumno(tx, sesion, alumnoId, ip);
      // El mes del permiso es el de «ahora», leído después de los bloqueos.
      const provisional = anioYMesEnLima(this.reloj.ahora());
      const permiso = await leerPermisoDelMes(tx, alumno.id, provisional, { bloquear: true });
      const ahora = this.reloj.ahora();
      const mes = anioYMesEnLima(ahora);
      const actual =
        mes.anio === provisional.anio && mes.mes === provisional.mes
          ? permiso
          : await leerPermisoDelMes(tx, alumno.id, mes, { bloquear: true });

      if (alumno.estado === 'INACTIVO') throw alumnoInactivoSinPermiso();
      if (await this.tienePagadoElMes(tx, alumno.id, mes)) throw mensualidadVigente();
      if (!(await tieneHorarioPrevio(tx, alumno.id, mes))) throw sinHorarioPrevio();

      const usadas = actual?.usadas ?? 0;
      const salida = permisoSinPagoSchema.parse({
        mes: textoDelMes(mes),
        tope,
        usadas,
        vigenteHasta: ultimoDiaDelMes(mes),
      });
      if (actual && !actual.retirado && actual.tope === tope) return salida;
      if (tope < usadas) throw topeMenorALoUsado(usadas);

      if (actual) {
        await tx.cliente.$executeRaw`
          UPDATE permisos_sin_pago
             SET tope = ${tope}::smallint, concedido_por = ${usuario.id}::uuid, concedido_en = ${ahora}::timestamptz, retirado_por = NULL, retirado_en = NULL,
                 actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${actual.id}::uuid`;
      } else {
        await tx.cliente.$executeRaw`
          INSERT INTO permisos_sin_pago (academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
          VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${mes.anio}::smallint, ${mes.mes}::smallint, ${tope}::smallint, 0, ${usuario.id}::uuid,
                  ${ahora}::timestamptz, ${ahora}::timestamptz)`;
      }
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: usuario.id,
        accion: 'PERMISO_SIN_PAGO_ACTIVADO',
        entidad: 'alumno',
        entidadId: alumno.id,
        datosAntes: { tope: actual && !actual.retirado ? actual.tope : null },
        datosDespues: { mes: textoDelMes(mes), tope },
        ip,
      });
      // Con clases por usar, el permiso abre la cuenta (criterio 30); un bloqueo guardado se cierra, o seguiría cerrada.
      if (usadas < tope) await this.cerrarBloqueoGuardado(tx, alumno.id, usuario.id, ahora, ip);
      return salida;
    });
  }

  async retirar(sesion: SesionVerificada, alumnoId: string, ip: string | null): Promise<RetiroDePermisoSinPago> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const { usuario } = sesion;
    return this.baseDatos.conAcademia(usuario.academiaId, async (tx) => {
      const alumno = await this.bloquearActorYAlumno(tx, sesion, alumnoId, ip);
      const provisional = anioYMesEnLima(this.reloj.ahora());
      const permiso = await leerPermisoDelMes(tx, alumno.id, provisional, { bloquear: true });
      const ahora = this.reloj.ahora();
      const mes = anioYMesEnLima(ahora);
      const actual =
        mes.anio === provisional.anio && mes.mes === provisional.mes
          ? permiso
          : await leerPermisoDelMes(tx, alumno.id, mes, { bloquear: true });
      if (!actual || actual.retirado) return retiroDePermisoSinPagoSchema.parse({ retirado: false });

      await tx.cliente.$executeRaw`
        UPDATE permisos_sin_pago SET retirado_por = ${usuario.id}::uuid, retirado_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${actual.id}::uuid`;
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: usuario.id,
        accion: 'PERMISO_SIN_PAGO_RETIRADO',
        entidad: 'alumno',
        entidadId: alumno.id,
        datosAntes: { mes: textoDelMes(mes), tope: actual.tope, usadas: actual.usadas },
        ip,
      });
      return retiroDePermisoSinPagoSchema.parse({ retirado: true });
    });
  }

  private async bloquearActorYAlumno(
    tx: TransaccionAcademia,
    sesion: SesionVerificada,
    alumnoId: string,
    ip: string | null,
  ): Promise<AlumnoBloqueado> {
    await bloquearActorVigente(tx, actorDeSesion(sesion), { registro: this.registro, ip });
    const alumnos = await tx.cliente.$queryRaw<AlumnoBloqueado[]>`
      SELECT id::text AS id, estado::text AS estado FROM alumnos
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'::estado_alumno
         FOR UPDATE`;
    const alumno = alumnos[0];
    if (!alumno) throw alumnoNoEncontrado();
    return alumno;
  }

  private async tienePagadoElMes(
    tx: TransaccionAcademia,
    alumnoId: string,
    { anio, mes }: { anio: number; mes: number },
  ): Promise<boolean> {
    const filas = await tx.cliente.$queryRaw<{ existe: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM matriculas
                      WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND anio = ${anio}::smallint AND mes = ${mes}::smallint
                        AND estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)) AS existe`;
    return filas[0]?.existe === true;
  }

  private async cerrarBloqueoGuardado(
    tx: TransaccionAcademia,
    alumnoId: string,
    actorId: string,
    ahora: Date,
    ip: string | null,
  ): Promise<void> {
    const cerrados = await tx.cliente.$queryRaw<{ desde: string; pagado_hasta: string | null }[]>`
      UPDATE bloqueos_cuenta SET reactivada_en = ${ahora}::timestamptz, reactivada_por = ${actorId}::uuid
       WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND reactivada_en IS NULL
       RETURNING to_char(bloqueada_desde, 'YYYY-MM-DD') AS desde, to_char(pagado_hasta, 'YYYY-MM-DD') AS pagado_hasta`;
    const bloqueo = cerrados[0];
    if (!bloqueo) return;
    await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId,
      accion: 'CUENTA_REACTIVADA',
      entidad: 'alumno',
      entidadId: alumnoId,
      datosAntes: { bloqueadaDesde: bloqueo.desde },
      datosDespues: { pagadoHasta: bloqueo.pagado_hasta, permisoSinPago: true },
      ip,
    });
  }
}
