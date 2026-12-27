import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type AsistenciaEntrenadorAnulada, asistenciaEntrenadorAnuladaSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ventanaDeLaClase } from '../asistencia/dominio/ventana';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearCierresCompartido } from '../cierres/bloqueo';
import { ocurrenciaCerrada } from '../cierres/dominio/afectacion';
import { leerConfiguracion } from '../configuracion/lectura';
import { diaAnterior, fechaPermitida } from './dominio/decision';
import { planificarPendientes } from './dominio/pendientes';
import { claveDeSesion, type SesionDeEntrenador } from './dominio/tipos';
import { noEncontrado, rechazoDeEntrenador } from './errores';
import { insertarAsistencia, insertarFalta } from './escritura';
import {
  type AsistenciaLeida,
  bloquearAsistencia,
  type DatosDelRango,
  leerConAlumnos,
  leerEntrenadores,
  leerSesionesDeEntrenadores,
} from './lectura';
import { PendientesService } from './pendientes.service';
import { aAsistenciaDeRespuesta } from './respuestas';

/**
 * Anular una asistencia de entrenador con motivo (spec 035a, criterio 19; P-6, RN-22). No se borra: la fila queda con quién, cuándo y el motivo. Si la clase ya terminó, la falta queda en la misma transacción. Antes, en
 * una transacción aparte, se guardan las seguidas de las clases ya terminadas: anular no les quita la marca.
 *
 * Orden: `usuarios` (actor y entrenador) → consultivo de cierres → la asistencia `FOR UPDATE`.
 */
@Injectable()
export class AnulacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
    private readonly auditoria: AuditoriaService,
    private readonly pendientes: PendientesService,
  ) {
    this.registro.setContext(AnulacionService.name);
  }

  async anular(
    sesion: SesionVerificada,
    id: string,
    motivo: string,
    ip: string | null,
  ): Promise<AsistenciaEntrenadorAnulada> {
    const actor = actorDeSesion(sesion);
    const previa = await this.baseDatos.conAcademia(actor.academiaId, (tx) => this.leerSinBloquear(tx, id));
    if (previa && !previa.anulada && fechaPermitida(previa.fecha, hoyEnLima(this.reloj.ahora()))) {
      await this.pendientes.registrarAntesDeUnCambio(actor.academiaId);
    }
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      const objetivo = await this.leerSinBloquear(tx, id);
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { objetivoId: objetivo?.entrenadorId, registro: this.registro, ip },
      );
      if (!objetivo) throw noEncontrado();
      await bloquearCierresCompartido(tx);
      const asistencia = await bloquearAsistencia(tx, id);
      if (!asistencia) throw noEncontrado();
      // Ya anulada: 200 sin escribir ni auditar.
      if (asistencia.anuladaEn) return this.respuesta(asistencia, asistencia.anuladaEn);

      const ahora = this.reloj.ahora();
      if (!fechaPermitida(asistencia.fecha, hoyEnLima(ahora))) {
        throw rechazoDeEntrenador('FECHA_NO_PERMITIDA', {
          asistencia: aAsistenciaDeRespuesta(asistencia, asistencia.fecha),
        });
      }
      await tx.cliente.$executeRaw`
        UPDATE asistencias_entrenador
           SET anulada_en = ${ahora}::timestamptz, anulada_por = ${actor.id}::uuid, motivo_anulacion = ${motivo}
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${asistencia.id}::uuid`;
      await this.registrarLoQueFalta(tx, asistencia, ahora);
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'ASISTENCIA_ENTRENADOR_ANULADA',
        entidad: 'asistencia_entrenador',
        entidadId: asistencia.id,
        motivo,
        datosAntes: {
          entrenadorId: asistencia.entrenadorId,
          claseId: asistencia.claseId,
          fecha: asistencia.fecha,
          tipo: asistencia.tipo,
        },
        ip,
      });
      return this.respuesta(asistencia, ahora);
    });
  }

  /**
   * La falta (o, si la marca era de un reemplazo y el titular seguía en el agua, su seguida) de la sesión ya terminada, con las reglas de la tarea (criterio 17). La de una asistencia de titular es de quien la tenía,
   * aunque la clase sea ahora de otro.
   */
  private async registrarLoQueFalta(tx: TransaccionAcademia, asistencia: AsistenciaLeida, ahora: Date): Promise<void> {
    const { fecha, claseId } = asistencia;
    // La sesión de un reemplazo se resuelve como en la tarea, que solo mira hoy y ayer: antes, no se sabe de quién era.
    if (asistencia.tipo === 'REEMPLAZO' && fecha < diaAnterior(hoyEnLima(ahora))) return;
    const datos = await leerSesionesDeEntrenadores(tx, { desde: fecha, hasta: fecha });
    const sesion = this.sesionAnulada(datos, asistencia);
    if (!sesion || ventanaDeLaClase(fecha, sesion.horaInicio, sesion.horaFin).fin > ahora) return;

    const clave = claveDeSesion(claseId, fecha);
    const sesiones = [...datos.sesiones.filter((otra) => claveDeSesion(otra.claseId, otra.fecha) !== clave), sesion];
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const pendiente = planificarPendientes({
      ahora,
      sesiones,
      particulares: datos.particulares,
      entrenadores: await leerEntrenadores(tx),
      conAlumnos: await leerConAlumnos(tx, [sesion], datos.clases),
      toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
      nuevoId: randomUUID,
    }).find((accion) => claveDeSesion(accion.sesion.claseId, accion.sesion.fecha) === clave);
    if (!pendiente) return;
    if (pendiente.tipo === 'FALTA') {
      await insertarFalta(tx, pendiente.sesion, ahora);
      return;
    }
    // Solo si la marca que sigue ya está guardada (la tarea guarda el resto en su vuelta).
    if (datos.sesiones.some((otra) => otra.marca?.id === pendiente.marca.continuaDe)) {
      await insertarAsistencia(
        tx,
        { marca: pendiente.marca, sesion: pendiente.sesion, registradoEn: ahora, clave: null },
        true,
      );
    }
  }

  /** La sesión como queda después de anular: la que se arma o, si la clase ya no se dicta, la que dice la asistencia de titular. */
  private sesionAnulada(datos: DatosDelRango, asistencia: AsistenciaLeida): SesionDeEntrenador | null {
    const armada = datos.sesiones.find((sesion) => sesion.claseId === asistencia.claseId);
    if (asistencia.tipo !== 'TITULAR') return armada ?? null;
    const horas = { horaInicio: asistencia.horaInicio, horaFin: asistencia.horaFin };
    const comun = {
      ...horas,
      titularId: asistencia.entrenadorId,
      cerrada: ocurrenciaCerrada(asistencia.fecha, horas.horaInicio, horas.horaFin, datos.cierres),
    };
    if (armada) return { ...armada, ...comun };
    const clase = datos.clases.find((candidata) => candidata.id === asistencia.claseId);
    if (!clase) return null;
    return {
      ...comun,
      claseId: clase.id,
      fecha: asistencia.fecha,
      nivel: clase.nivel,
      conFalta: false,
      marca: null,
      anuladaPara: [asistencia.entrenadorId],
    };
  }

  private respuesta(asistencia: AsistenciaLeida, anuladaEn: Date): AsistenciaEntrenadorAnulada {
    return asistenciaEntrenadorAnuladaSchema.parse({
      asistencia: aAsistenciaDeRespuesta(asistencia, asistencia.fecha),
      anuladaEn: anuladaEn.toISOString(),
    });
  }

  private async leerSinBloquear(
    tx: TransaccionAcademia,
    id: string,
  ): Promise<{ entrenadorId: string; fecha: string; anulada: boolean } | null> {
    if (!PATRON_UUID.test(id)) return null;
    const filas = await tx.cliente.$queryRaw<{ entrenador_id: string; fecha: string; anulada: boolean }[]>`
      SELECT entrenador_id::text AS entrenador_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, (anulada_en IS NOT NULL) AS anulada
        FROM asistencias_entrenador
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
    const fila = filas[0];
    return fila ? { entrenadorId: fila.entrenador_id, fecha: fila.fecha, anulada: fila.anulada } : null;
  }
}
