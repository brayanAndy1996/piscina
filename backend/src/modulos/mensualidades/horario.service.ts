import { Inject, Injectable } from '@nestjs/common';
import type { CambiarHorario, HorarioDelAlumno, RespuestaCambioHorario } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { validarHorario } from '../inscripciones/dominio/seleccion';
import { claveDeDiaYHora, leerHorarioDeLaMatricula, reemplazarHorario } from '../matriculas';
import { leerPlan } from '../inscripciones/lectura';
import {
  ACCION_HORARIO_CAMBIADO,
  exigir,
  exigirCupoDeLasQueEntran,
  leerMatriculasConOferta,
  responderMatricula,
} from './cambio-de-clases';
import { diferenciaDeHorario, horarioOrdenado, horarioParaAuditar, sePuedeCambiarElHorario } from './dominio/horario';
import { matriculaNoModificable, seleccionNoValida } from './errores';
import { bloquearMatriculaParaElCambio, leerAlumno, leerAlumnoDeLaMatricula } from './lectura';
import { bloquearAlumno } from './nucleo';

export { ACCION_HORARIO_CAMBIADO };

/**
 * El cambio de horario de una matrícula (spec 010c, criterios 35 a 41; HU-03, RN-08, RN-11, RN-22, D-23, DT-15, DT-16, DT-20). Una sola transacción de la
 * academia de la sesión, con el orden de bloqueos del criterio 39: `bloquearActorVigente` (primera sentencia) → el alumno con `FOR UPDATE` → la matrícula con
 * `FOR UPDATE` → `bloquearHorasParaCupo` con las horas que salen y las que entran, en una sola llamada → «ahora» → decisiones → `reemplazarHorario` (los días y horas que
 * entran llevan `agregada_en` = «ahora») → la auditoría. La matrícula no se actualiza: `clases_totales`, `clases_usadas`, el monto, los
 * pagos y la caja no cambian (criterio 37, DR-9).
 *
 * Orden de las decisiones: el actor (401) → la matrícula (404; de otra academia o de un `CLIENTE`, igual que una que no existe) → `MATRICULA_NO_MODIFICABLE`
 * → un cambio sin diferencias (200, sin escribir ni auditar: un doble clic o dos peticiones iguales a la vez no duplican nada) → `SELECCION_NO_VALIDA` (el plan
 * de la matrícula tal como está hoy) → `SIN_CUPO` (solo los días y horas que entran). Ningún rechazo deja nada escrito.
 */
@Injectable()
export class HorarioService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(HorarioService.name);
  }

  /**
   * `GET /api/alumnos/{id}/horario` (criterio 46, DT-38): lo que la pantalla de «Cambiar horario» necesita. Una transacción de la academia de la sesión, sin
   * bloquear, sin escribir y sin auditar. Las matrículas son las que `sePuedeCambiarElHorario` acepta con el «ahora» de `RELOJ`, por mes; de cada una, el plan
   * tal como está hoy y las horas abiertas que ese plan deja elegir (`validarHorario`: día y franja), con el cupo de `cuposDelHorario`,
   * la misma cuenta del cambio, recortado a 0. 404 si el alumno no existe, es de otra academia o es un `CLIENTE`.
   */
  async leer(academiaId: string, alumnoIdPedido: string): Promise<HorarioDelAlumno> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumno(tx, alumnoIdPedido);
      const matriculas = await leerMatriculasConOferta(tx, {
        alumnoId: alumno.id,
        nivel: alumno.nivel,
        ahora: this.reloj.ahora(),
        vaciarSiElPlanNoAplica: false,
      });
      return { alumno: { id: alumno.id, nivel: alumno.nivel }, matriculas: matriculas.map((fila) => fila.matricula) };
    });
  }

  async cambiar(
    sesion: SesionVerificada,
    matriculaIdPedido: string,
    datos: CambiarHorario,
    ip: string | null,
  ): Promise<RespuestaCambioHorario> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      this.enTransaccion(tx, actor, matriculaIdPedido, datos, ip),
    );
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    matriculaIdPedido: string,
    datos: CambiarHorario,
    ip: string | null,
  ): Promise<RespuestaCambioHorario> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. El alumno de la matrícula (lectura sin bloqueo; 404 si no es de la academia o es un `CLIENTE`) y su fila con `FOR UPDATE`.
    const alumnoId = await leerAlumnoDeLaMatricula(tx, matriculaIdPedido);
    const alumno = await bloquearAlumno(tx, alumnoId);
    // 3. La matrícula con `FOR UPDATE` y su horario de ahora.
    const matricula = await bloquearMatriculaParaElCambio(tx, matriculaIdPedido.toLowerCase(), alumno.id);
    const actual = await leerHorarioDeLaMatricula(tx, matricula.id);
    const pedido = horarioOrdenado(datos.horario);
    const diferencia = diferenciaDeHorario(actual, datos.horario);
    // 4. Las horas que salen y las que entran, en una sola llamada (criterio 20): quien las tuvo antes ya terminó.
    const cupos = await bloquearHorasParaCupo(
      tx,
      [...diferencia.salen, ...diferencia.entran].map((fila) => fila.horaInicio),
    );
    // 5. «Ahora», después de todos los bloqueos (DT-10 de la 007, DT-16 de la 009).
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);

    if (!sePuedeCambiarElHorario(matricula, mesEnCurso)) throw matriculaNoModificable();

    // Un cambio sin diferencias (los mismos días y horas y ya con el nivel actual): 200 con lo que hay, sin escribir ni auditar (criterio 37, DT-16). Con filas de otro nivel sí hay diferencia: el
    // cambio las deja con el nivel vigente (038b, criterio 13).
    const sinDiferencias =
      diferencia.salen.length === 0 && diferencia.entran.length === 0 && actual.every((f) => f.nivel === alumno.nivel);
    if (sinDiferencias) return { matricula: await responderMatricula(tx, matricula, mesEnCurso, ahora) };

    // El plan de la matrícula tal como está hoy (criterio 4, DT-20).
    const plan = exigir((await leerPlan(tx, matricula.planId)) ?? undefined, 'el plan de la matrícula');
    const errores = validarHorario(plan, datos.horario, 'horario');
    if (errores.length > 0) throw seleccionNoValida(errores);

    // El cupo de cada día y hora que entra, para este alumno y en el mes de la matrícula (criterio 27); los que se quedan no se vuelven a comprobar.
    // La misma cuenta que la lectura del horario (criterio 46).
    await exigirCupoDeLasQueEntran(tx, {
      alumnoId: alumno.id,
      matricula,
      mesEnCurso,
      ahora,
      entran: diferencia.entran,
      cupos,
      propias: new Set(actual.map((fila) => claveDeDiaYHora(fila.diaSemana, fila.horaInicio))),
    });

    // Escrituras: los días y horas que salen se borran, los que entran llevan «ahora» y los que se quedan solo toman el nivel actual (038a, criterio 13).
    await reemplazarHorario(tx, matricula.id, pedido, alumno.nivel, ahora);
    // La auditoría (criterio 40): quién, cuándo, por qué y el horario de antes y de después. Sin DNI, nombres ni datos médicos.
    await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: ACCION_HORARIO_CAMBIADO,
      entidad: 'matricula',
      entidadId: matricula.id,
      motivo: datos.motivo,
      datosAntes: { horario: horarioParaAuditar(actual) },
      datosDespues: { horario: pedido.map((fila) => ({ ...fila, nivel: alumno.nivel })) },
      ip,
    });
    return { matricula: await responderMatricula(tx, matricula, mesEnCurso, ahora) };
  }
}
