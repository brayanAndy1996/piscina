import { Inject, Injectable } from '@nestjs/common';
import type { AsignarRecuperacion, Cierre, RespuestaRecuperacion } from '@aquagestion/contratos';
import { sinCupoEnHoras } from '../../comun/errores';
import { anioYMesEnLima } from '../../comun/fechas';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';
import { bloquearHorasParaCupo } from '../clases';
import { buscarChoque } from '../clases-particulares/disponibilidad';
import { entrenadorOcupado } from '../clases-particulares/errores';
import {
  claveDeDiaYHora,
  contarOcupacionDeLaHoraElDia,
  contarReservasDePrioridadPorHora,
  contarTitularesDeLaClaseSinRenovar,
} from '../matriculas';
import { mesSiguiente } from '../mensualidades/dominio/ventana';
import { bloquearCierresExclusivo } from './bloqueo';
import {
  horaFinDeLaRecuperacion,
  motivoDeRecuperacionNoPermitida,
  recuperacionYaEmpezo as ventanaYaEmpezo,
} from './dominio/recuperacion';
import {
  alumnosConClaseEseDia,
  cierreAnulado,
  horarioCerrado,
  motivoObligatorioDeLaRecuperacion,
  noEncontrado,
  recuperacionNoPermitida,
  recuperacionYaEmpezo,
} from './errores';
import {
  buscarCierreQueSeCruza,
  claseYaSeDictaEseDia,
  leerAlumnosAfectados,
  leerAlumnosConClaseEseDia,
  leerCierre,
  leerClaseAfectada,
  leerEntrenadorDeLaClase,
  leerRecuperacion,
  recuperacionParaLaApi,
} from './lectura';

/** Cuántas veces se repite una transacción cuyo entrenador de la clase (leído antes de bloquear) cambió mientras esperaba. */
const INTENTOS = 3;

/** El entrenador de la clase cambió entre leerlo y bloquearlo (un `PATCH` de la 004): la transacción se repite con el nuevo. Nunca llega a la respuesta. */
class ReintentarTransaccion extends Error {
  constructor() {
    super('El entrenador de la clase cambió mientras se esperaba su bloqueo.');
    this.name = 'ReintentarTransaccion';
  }
}

/** La duración de una recuperación, en minutos (spec 017b, criterio 26: una hora). */
const DURACION_DE_LA_RECUPERACION = 60;

/**
 * La recuperación de las clases de un cierre (spec 017b, criterios 25, 26 y 28; HU-41, DR-7 a DR-9, RN-22). La academia sale siempre de la sesión. `PUT` idempotente por contenido. Toma, en este
 * orden (DT-16): `bloquearActorVigente` con el entrenador de la clase como objetivo (`usuarios`, DT-44 de 016: la 016 bloquea esa misma fila al crear sus clases) → el consultivo exclusivo de los
 * cierres → las horas de cupo de destino y, si cambia, la anterior (`bloquearHorasParaCupo`, 038b) → «ahora» (`RELOJ`, después de bloquear) → las decisiones → la escritura → la auditoría. Un rechazo no escribe ni audita; un 200 sin cambios, tampoco.
 */
@Injectable()
export class RecuperacionesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(RecuperacionesService.name);
  }

  async asignar(
    sesion: SesionVerificada,
    cierreId: string,
    claseId: string,
    datos: AsignarRecuperacion,
    ip: string | null,
  ): Promise<RespuestaRecuperacion> {
    const actor = actorDeSesion(sesion);
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.asignarEnTransaccion(tx, actor, cierreId, claseId, datos, ip),
        );
      } catch (error) {
        if (!(error instanceof ReintentarTransaccion) || intento >= INTENTOS) throw error;
      }
    }
  }

  private async asignarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    cierreId: string,
    claseId: string,
    datos: AsignarRecuperacion,
    ip: string | null,
  ): Promise<RespuestaRecuperacion> {
    // 1. El entrenador de la clase, leído con RLS y sin bloquear: es el objetivo del bloqueo de `usuarios`.
    const entrenadorPrevio = await leerEntrenadorDeLaClase(tx, claseId);
    await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: entrenadorPrevio, registro: this.registro, ip },
    );
    // 2. El consultivo exclusivo de los cierres: serializa con registrar/anular cierres y con el marcado.
    await bloquearCierresExclusivo(tx);

    // 3. El cierre y la clase afectada (404 los dos: otra academia, que no existe o que el cierre no afecta).
    const cierre = await leerCierre(tx, cierreId);
    if (cierre === null) throw noEncontrado();
    const clase = await leerClaseAfectada(tx, cierre, claseId);
    if (clase === null) throw noEncontrado();
    if (clase.entrenadorId !== entrenadorPrevio) throw new ReintentarTransaccion();

    // 4. La recuperación guardada (la estabiliza el consultivo exclusivo) y, después, las horas que tocan: la de destino y, si cambia, la anterior (038b, criterios 20, 30 y 33). «Ahora» se lee
    //    después de todos los bloqueos: toda decisión usa este instante.
    const actual = await leerRecuperacion(tx, cierre.id, clase.id);
    const cupos = await bloquearHorasParaCupo(tx, [datos.horaInicio, ...(actual === null ? [] : [actual.horaInicio])]);
    const ahora = this.reloj.ahora();
    if (cierre.estado === 'ANULADO') throw cierreAnulado();
    if (actual !== null && ventanaYaEmpezo(actual.fecha, actual.horaInicio, ahora)) throw recuperacionYaEmpezo();
    // Lo mismo que ya hay guardado: 200 sin escribir ni auditar.
    if (actual !== null && actual.fecha === datos.fecha && actual.horaInicio === datos.horaInicio) {
      return { recuperacion: recuperacionParaLaApi(actual) };
    }
    if (actual !== null && datos.motivo === undefined) throw motivoObligatorioDeLaRecuperacion();

    const motivoNoPermitido = motivoDeRecuperacionNoPermitida(
      {
        fechaDelCierre: cierre.fecha,
        diaDeLaClase: clase.diaSemana,
        fecha: datos.fecha,
        horaInicio: datos.horaInicio,
      },
      ahora,
    );
    if (motivoNoPermitido !== null) throw recuperacionNoPermitida(motivoNoPermitido);
    // `recuperaciones_cierre_una_por_dia_key`: la clase no tiene otra recuperación vigente ese día (la de un cierre anulado no cuenta, DT-30) y no se dicta ya (DT-5).
    if (await claseYaSeDictaEseDia(tx, clase.id, datos.fecha, actual?.id ?? null)) {
      throw recuperacionNoPermitida('DIA_DE_LA_CLASE');
    }

    const horaFin = horaFinDeLaRecuperacion(datos.horaInicio);
    const cerrado = await buscarCierreQueSeCruza(tx, {
      fecha: datos.fecha,
      horaInicio: datos.horaInicio,
      horaFin,
    });
    if (cerrado !== null) throw horarioCerrado(cerrado);
    const choque = await buscarChoque(tx, {
      entrenadorId: clase.entrenadorId,
      fecha: datos.fecha,
      horaInicio: datos.horaInicio,
      duracionMinutos: DURACION_DE_LA_RECUPERACION,
      ...(actual === null ? {} : { excluirRecuperacionId: actual.id }),
    });
    if (choque !== null) throw entrenadorOcupado(choque);
    const conClase = await leerAlumnosConClaseEseDia(tx, cierre, clase.id, datos.fecha, ahora);
    if (conClase.length > 0) throw alumnosConClaseEseDia(conClase);
    await this.exigirCupo(tx, cierre, clase.id, datos, cupos.get(datos.horaInicio) ?? 0, actual?.id ?? null, ahora);

    // 5. La escritura y su auditoría.
    if (actual === null) {
      await tx.cliente.$executeRaw`
        INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
        VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${cierre.id}::uuid, ${clase.id}::uuid, ${datos.fecha}::date, ${datos.horaInicio}::time(0), ${horaFin}::time(0),
                ${actor.id}::uuid, ${ahora}::timestamptz, ${actor.id}::uuid, ${ahora}::timestamptz)`;
    } else {
      await tx.cliente.$executeRaw`
        UPDATE recuperaciones_cierre
           SET fecha = ${datos.fecha}::date, hora_inicio = ${datos.horaInicio}::time(0), hora_fin = ${horaFin}::time(0),
               actualizado_por = ${actor.id}::uuid, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${actual.id}::uuid`;
    }
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: actual === null ? 'RECUPERACION_ASIGNADA' : 'RECUPERACION_CAMBIADA',
      entidad: 'cierre',
      entidadId: cierre.id,
      ...(actual === null ? {} : { motivo: datos.motivo }),
      ...(actual === null
        ? {}
        : { datosAntes: { claseId: clase.id, fecha: actual.fecha, horaInicio: actual.horaInicio } }),
      datosDespues: { claseId: clase.id, fecha: datos.fecha, horaInicio: datos.horaInicio },
      ip,
    });
    const guardada = await leerRecuperacion(tx, cierre.id, clase.id);
    if (guardada === null) throw new Error('La recuperación no existe después de escribirla.');
    return { recuperacion: recuperacionParaLaApi(guardada) };
  }

  /**
   * Los alumnos afectados de la clase deben caber en la hora de destino ese día (criterio 30, P-1, RN-33): la ocupación del día, sin contar esta misma recuperación (y con las reservas de prioridad si el
   * día es del mes siguiente), más ellos, no puede pasar del cupo. Si el día cerrado es del mes siguiente, a los afectados se suman los titulares de la clase cerrada que aún no renuevan (criterio 30 b),
   * aunque el día de destino sea de este mes. Con la hora ya bloqueada. Si no, 409 `SIN_CUPO` con el día y la hora, sin escribir nada.
   */
  private async exigirCupo(
    tx: TransaccionAcademia,
    cierre: Cierre,
    claseId: string,
    destino: { fecha: string; horaInicio: string },
    cupo: number,
    recuperacionActualId: string | null,
    ahora: Date,
  ): Promise<void> {
    const dia = diaIsoEnLima(destino.fecha);
    const enCurso = anioYMesEnLima(ahora);
    const siguiente = mesSiguiente(enCurso);
    const esDelMesSiguiente = (fecha: string): boolean => {
      const [anio = 0, mes = 0] = fecha.split('-').map(Number);
      return anio === siguiente.anio && mes === siguiente.mes;
    };
    // Los titulares se cuentan antes que los afectados: si uno renueva entre las dos lecturas (su renovación no bloquea la hora de destino), se cuenta dos veces y nunca ninguna.
    const titulares = esDelMesSiguiente(cierre.fecha)
      ? await contarTitularesDeLaClaseSinRenovar(
          tx,
          claseId,
          { diaSemana: dia, horaInicio: destino.horaInicio },
          enCurso,
          ahora,
        )
      : 0;
    // Sin mirar la fecha y la hora ya guardadas: se está eligiendo otra.
    const afectados = await leerAlumnosAfectados(tx, cierre, [claseId], ahora, false);
    let ocupacion = await contarOcupacionDeLaHoraElDia(
      tx,
      destino.horaInicio,
      destino.fecha,
      ahora,
      recuperacionActualId,
    );
    if (esDelMesSiguiente(destino.fecha)) {
      const reservas = await contarReservasDePrioridadPorHora(tx, [destino.horaInicio], enCurso, ahora);
      ocupacion += reservas.get(claveDeDiaYHora(dia, destino.horaInicio)) ?? 0;
    }
    if (ocupacion + afectados.length + titulares > cupo) {
      throw sinCupoEnHoras([{ diaSemana: dia, horaInicio: destino.horaInicio }]);
    }
  }
}
