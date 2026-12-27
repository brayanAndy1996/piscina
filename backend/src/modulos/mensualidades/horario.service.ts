import { Inject, Injectable } from '@nestjs/common';
import type { CambiarHorario, HorarioDelAlumno, RespuestaCambioHorario } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { quitarExtrasPorCambioDeHorario } from '../recuperables/quitar-extras';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { validarHorario } from '../inscripciones/dominio/seleccion';
import { claveDeDiaYHora, type FilaDelHorario, leerHorarioDeLaMatricula, reemplazarHorario } from '../matriculas';
import { leerPlan } from '../inscripciones/lectura';
import {
  ACCION_HORARIO_CAMBIADO,
  exigir,
  exigirCupoDeLasQueEntran,
  leerMatriculasConOferta,
  responderMatricula,
} from './cambio-de-clases';
import { diferenciaDeHorario, horarioOrdenado, horarioParaAuditar, sePuedeCambiarElHorario } from './dominio/horario';
import { indiceDeMes } from './dominio/meses';
import { textoDelMes } from './dominio/ventana';
import { matriculaNoModificable, seleccionNoValida } from './errores';
import {
  bloquearMatriculaParaElCambio,
  bloquearMatriculasDelAlumno,
  leerAlumno,
  leerAlumnoDeLaMatricula,
  leerMatriculasParaElCambio,
} from './lectura';
import { bloquearAlumno } from './nucleo';

export { ACCION_HORARIO_CAMBIADO };

/**
 * El cambio de horario de una matrícula (spec 010c, criterios 35 a 41; HU-03, RN-08, RN-11, RN-22, D-23, DT-15, DT-16, DT-20). Una sola transacción de la
 * academia de la sesión, con el orden de bloqueos del criterio 39: `bloquearActorVigente` (primera sentencia) → el alumno con `FOR UPDATE` → la matrícula (con «en adelante», todas
 * sus matrículas, por id) con `FOR UPDATE` → `bloquearHorasParaCupo` con las horas que salen y las que entran, en una sola llamada → «ahora» → decisiones → `reemplazarHorario` (los días y horas que
 * entran llevan `agregada_en` = «ahora») → la auditoría. Desde la 039c, `aplicarA: 'DESDE_ESTE_MES'` cambia ese mes y todos los siguientes registrados, todo o nada (criterio 42). La matrícula no se actualiza: `clases_totales`, `clases_usadas`, el monto, los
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
    const enAdelante = datos.aplicarA === 'DESDE_ESTE_MES';
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. El alumno de la matrícula (lectura sin bloqueo; 404 si no es de la academia o es un `CLIENTE`) y su fila con `FOR UPDATE`.
    const alumnoId = await leerAlumnoDeLaMatricula(tx, matriculaIdPedido);
    const alumno = await bloquearAlumno(tx, alumnoId);
    // 3. Con «en adelante», todas sus matrículas con `FOR UPDATE`, por id; después, la pedida (ya bloqueada).
    if (enAdelante) await bloquearMatriculasDelAlumno(tx, alumno.id);
    const matricula = await bloquearMatriculaParaElCambio(tx, matriculaIdPedido.toLowerCase(), alumno.id);
    const candidatas = enAdelante
      ? (await leerMatriculasParaElCambio(tx, alumno.id)).filter((otra) => indiceDeMes(otra) >= indiceDeMes(matricula))
      : [matricula];
    const pedido = horarioOrdenado(datos.horario);
    const horarios = new Map<string, FilaDelHorario[]>();
    for (const otra of candidatas) horarios.set(otra.id, await leerHorarioDeLaMatricula(tx, otra.id));
    // 4. Las horas que salen y las que entran de todos los meses, en una sola llamada (criterio 20): quien las tuvo antes ya terminó.
    const cupos = await bloquearHorasParaCupo(
      tx,
      [...horarios.values()].flatMap((actual) => {
        const diferencia = diferenciaDeHorario(actual, datos.horario);
        return [...diferencia.salen, ...diferencia.entran].map((fila) => fila.horaInicio);
      }),
    );
    // 5. «Ahora», después de todos los bloqueos (DT-10 de la 007, DT-16 de la 009).
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);

    if (!sePuedeCambiarElHorario(matricula, mesEnCurso)) throw matriculaNoModificable();

    // Los meses que de verdad cambian. Un cambio sin diferencias (los mismos días y horas y ya con el nivel actual): 200 con lo que hay, sin escribir ni auditar (criterio 37, DT-16). Con filas de otro nivel sí
    // hay diferencia: el cambio las deja con el nivel vigente (038b, criterio 13).
    const cambios = candidatas
      .filter((otra) => sePuedeCambiarElHorario(otra, mesEnCurso))
      .map((otra) => {
        const actual = horarios.get(otra.id) ?? [];
        return { matricula: otra, actual, diferencia: diferenciaDeHorario(actual, datos.horario) };
      })
      .filter(
        ({ actual, diferencia }) =>
          diferencia.salen.length > 0 || diferencia.entran.length > 0 || actual.some((f) => f.nivel !== alumno.nivel),
      );
    if (cambios.length === 0) {
      return { matricula: await responderMatricula(tx, matricula, mesEnCurso, ahora), mesesCambiados: [] };
    }

    // El plan de cada matrícula que cambia, tal como está hoy (criterio 4, DT-20): todo o nada.
    for (const { matricula: otra } of cambios) {
      const plan = exigir((await leerPlan(tx, otra.planId)) ?? undefined, 'el plan de la matrícula');
      const errores = validarHorario(plan, datos.horario, 'horario');
      if (errores.length > 0) throw seleccionNoValida(errores);
    }

    // 045a (criterio 22 b): una extra en un día y hora que entra deja de serlo (ya es de su horario) y no cuenta contra él al mirar el cupo. Si el cambio se rechaza, todo se revierte.
    for (const { matricula: otra, diferencia } of cambios) {
      await quitarExtrasPorCambioDeHorario(tx, {
        matriculaId: otra.id,
        alumnoId: alumno.id,
        entran: diferencia.entran,
        actorId: actor.id,
        ahora,
        ip,
      });
    }

    // El cupo de cada día y hora que entra, para este alumno y en el mes de cada matrícula (criterio 27); los que se quedan no se vuelven a comprobar. La misma cuenta que la lectura (criterio 46).
    await exigirCupoDeLasQueEntran(tx, {
      alumnoId: alumno.id,
      mesEnCurso,
      ahora,
      cupos,
      cambios: cambios.map(({ matricula: otra, actual, diferencia }) => ({
        matricula: otra,
        entran: diferencia.entran,
        propias: new Set(actual.map((fila) => claveDeDiaYHora(fila.diaSemana, fila.horaInicio))),
      })),
      conMeses: candidatas.length >= 2,
    });

    // Escrituras: los días y horas que salen se borran, los que entran llevan «ahora» y los que se quedan solo toman el nivel actual (038a, criterio 13). Una auditoría por matrícula (criterio 40; 039c,
    // criterio 42): quién, cuándo, por qué y el horario de antes y de después. Sin DNI, nombres ni datos médicos.
    for (const { matricula: otra, actual } of cambios) {
      await reemplazarHorario(tx, otra.id, pedido, alumno.nivel, ahora);
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_HORARIO_CAMBIADO,
        entidad: 'matricula',
        entidadId: otra.id,
        motivo: datos.motivo,
        datosAntes: { horario: horarioParaAuditar(actual) },
        datosDespues: { horario: pedido.map((fila) => ({ ...fila, nivel: alumno.nivel })) },
        ip,
      });
    }
    return {
      matricula: await responderMatricula(tx, matricula, mesEnCurso, ahora),
      mesesCambiados: cambios.map(({ matricula: otra }) => textoDelMes(otra)).sort(),
    };
  }
}
