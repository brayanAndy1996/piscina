import { Inject, Injectable } from '@nestjs/common';
import {
  type CambiarNivel,
  type NivelNatacion,
  type OpcionesCambioDeNivel,
  opcionesCambioDeNivelSchema,
  type RespuestaCambiarNivel,
  respuestaCambiarNivelSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { quitarExtrasPorCambioDeHorario } from '../recuperables/quitar-extras';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { planAplicaAlNivel, validarHorario } from '../inscripciones/dominio/seleccion';
import {
  claveDeDiaYHora,
  type FilaDelHorario,
  leerDiasYHorasDeMatriculas,
  leerHorarioDeLaMatricula,
  pasarElNivelALosMesesFuturos,
  reemplazarHorario,
} from '../matriculas';
import { leerPlan } from '../inscripciones/lectura';
import {
  ACCION_HORARIO_CAMBIADO,
  exigir,
  exigirCupoDeLasQueEntran,
  leerMatriculasConOferta,
  responderMatricula,
} from '../mensualidades/cambio-de-clases';
import {
  diferenciaDeHorario,
  horarioOrdenado,
  horarioParaAuditar,
  sePuedeCambiarElHorario,
} from '../mensualidades/dominio/horario';
import { matriculaNoModificable, seleccionNoValida } from '../mensualidades/errores';
import {
  bloquearMatriculaDelAlumno,
  bloquearMatriculasDelAlumno,
  leerAlumno,
  leerMatriculasFuturas,
  type MatriculaParaElCambio,
} from '../mensualidades/lectura';
import { bloquearAlumno } from '../mensualidades/nucleo';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ACCION_NIVEL_CAMBIADO } from './cambio-de-nivel.service';
import {
  alumnoInactivo,
  alumnoNoEncontrado,
  nivelDesactualizado,
  nivelIgualAlActual,
  planNoAplicaAlNivel,
} from './errores';
import { leerRecomendacionPendienteDelAlumno } from './lectura';

/**
 * El cambio de nivel directo por recepción, con el horario de una matrícula si se quiere (lote 029, cambio 2; HU-03, HU-21, RN-11, RN-22, D-23, DT-2, DT-3). Reutiliza el
 * cambio de horario de la 010c (`../mensualidades/cambio-de-clases`: la oferta y el cupo; la escritura es `reemplazarHorario`) y el bloqueo de cupos (`bloquearHorasParaCupo`):
 * no duplica la cuenta del cupo.
 *
 * `cambiar` corre en una transacción de la academia de la sesión con el orden de bloqueos del criterio 2.7 (el de 010c y 013, sin ciclos): `bloquearActorVigente` (primera sentencia)
 * → el alumno con `FOR UPDATE` → sus matrículas (si tiene meses futuros) y la de `horario` con `FOR UPDATE` → `bloquearHorasParaCupo` con las horas que salen y las que entran, y las de los meses
 * futuros, en una sola llamada → «ahora» → decisiones → escrituras y auditoría. Las filas de las matrículas posteriores a M pasan al nivel nuevo (039c, criterio 43). Orden de las decisiones (criterio 2.4): el alumno (404; de otra academia o `CLIENTE`, igual que uno que no existe) → `ALUMNO_INACTIVO` →
 * `NIVEL_DESACTUALIZADO` → con `horario`: `MATRICULA_NO_MODIFICABLE` → `PLAN_NO_APLICA_AL_NIVEL` → `SELECCION_NO_VALIDA` (el plan de hoy) → `SIN_CUPO` (solo los
 * días y horas que entran). Ningún rechazo deja nada escrito. La recomendación pendiente de la 013 no se toca (criterio 2.8).
 */
@Injectable()
export class CambioDeNivelDirectoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CambioDeNivelDirectoService.name);
  }

  /**
   * `GET /api/alumnos/{id}/cambio-de-nivel?nivel={N}` (criterio 2.1): lo que la pantalla necesita. Sin bloquear, sin escribir y sin auditar. 404 si el alumno no existe, es de otra
   * academia o es un `CLIENTE`; 409 `NIVEL_IGUAL_AL_ACTUAL` si N es el nivel que ya tiene.
   */
  async leer(academiaId: string, alumnoIdPedido: string, nivel: NivelNatacion): Promise<OpcionesCambioDeNivel> {
    const respuesta = await this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumno(tx, alumnoIdPedido);
      if (alumno.nivel === nivel) throw nivelIgualAlActual();
      const matriculas = await leerMatriculasConOferta(tx, {
        alumnoId: alumno.id,
        nivel,
        ahora: this.reloj.ahora(),
        vaciarSiElPlanNoAplica: true,
      });
      return {
        alumno: { id: alumno.id, nivel: alumno.nivel },
        nivel,
        recomendacionPendiente: await leerRecomendacionPendienteDelAlumno(tx, alumno.id),
        matriculas: matriculas.map((fila) => ({ ...fila.matricula, planAplica: fila.planAplica })),
      };
    });
    return opcionesCambioDeNivelSchema.parse(respuesta);
  }

  /** `POST /api/alumnos/{id}/cambio-de-nivel` (criterios 2.2 a 2.7). */
  async cambiar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: CambiarNivel,
    ip: string | null,
  ): Promise<RespuestaCambiarNivel> {
    const actor = actorDeSesion(sesion);
    const respuesta = await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip),
    );
    return respuestaCambiarNivelSchema.parse(respuesta);
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: CambiarNivel,
    ip: string | null,
  ): Promise<RespuestaCambiarNivel> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. El alumno con `FOR UPDATE` (404 si el id no es UUID, no existe, es de otra academia o es un `CLIENTE`).
    if (!PATRON_UUID.test(alumnoIdPedido)) throw alumnoNoEncontrado();
    const alumno = await bloquearAlumno(tx, alumnoIdPedido.toLowerCase());
    if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
    if (alumno.nivel !== datos.nivelActual) throw nivelDesactualizado();

    // 3. Las matrículas de meses posteriores a M pasan al nivel nuevo (039c, criterio 43): con alguna, se bloquean todas las del alumno, por id, y las horas de las futuras (cambia quién es afectado de un
    //    cierre). Sin `horario` y sin meses futuros, las matrículas, el horario y los cupos no se tocan (criterio 2.9).
    const horario = datos.horario;
    const futuras = await leerMatriculasFuturas(tx, alumno.id, anioYMesEnLima(this.reloj.ahora()));
    if (futuras.length > 0) await bloquearMatriculasDelAlumno(tx, alumno.id);
    let matricula: MatriculaParaElCambio | null = null;
    let actual: FilaDelHorario[] = [];
    let diferencia = diferenciaDeHorario([], []);
    let cupos = new Map<string, number>();
    if (horario) {
      // La matrícula con `FOR UPDATE`; una que no es de este alumno responde lo mismo que una que no se puede modificar.
      matricula = await bloquearMatriculaDelAlumno(tx, horario.matriculaId.toLowerCase(), alumno.id);
      actual = matricula ? await leerHorarioDeLaMatricula(tx, matricula.id) : [];
      diferencia = diferenciaDeHorario(actual, horario.horario);
    }
    if (horario || futuras.length > 0) {
      // 4. Las horas que salen y las que entran, y las de los meses futuros, en una sola llamada.
      const deLosFuturos = await leerDiasYHorasDeMatriculas(tx, futuras);
      cupos = await bloquearHorasParaCupo(
        tx,
        [...diferencia.salen, ...diferencia.entran, ...deLosFuturos].map((fila) => fila.horaInicio),
      );
    }
    // 5. «Ahora», después de todos los bloqueos.
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);

    if (horario) {
      if (matricula === null || !sePuedeCambiarElHorario(matricula, mesEnCurso)) throw matriculaNoModificable();
      // El plan de la matrícula tal como está hoy: si no se ofrece para el nivel nuevo, el horario no se cambia aquí (se cambia al renovar).
      const plan = exigir((await leerPlan(tx, matricula.planId)) ?? undefined, 'el plan de la matrícula');
      if (!planAplicaAlNivel(plan, datos.nivel)) throw planNoAplicaAlNivel();
      const errores = validarHorario(plan, horario.horario, 'horario');
      if (errores.length > 0) throw seleccionNoValida(errores);
      // 045a (criterio 22 b): una extra en un día y hora que entra se quita y no cuenta contra él al mirar el cupo; si algo se rechaza, se revierte.
      await quitarExtrasPorCambioDeHorario(tx, {
        matriculaId: matricula.id,
        alumnoId: alumno.id,
        entran: diferencia.entran,
        actorId: actor.id,
        ahora,
        ip,
      });
      // Conservar los mismos días y horas nunca responde `SIN_CUPO` (criterio 28): solo se mira lo que entra.
      await exigirCupoDeLasQueEntran(tx, {
        alumnoId: alumno.id,
        mesEnCurso,
        ahora,
        cupos,
        cambios: [
          {
            matricula,
            entran: diferencia.entran,
            propias: new Set(actual.map((fila) => claveDeDiaYHora(fila.diaSemana, fila.horaInicio))),
          },
        ],
        conMeses: false,
      });
    }

    // Escrituras: el nivel, las clases (si cambiaron) y la auditoría de cada cosa. Sin DNI, nombres ni datos médicos.
    await tx.cliente.$executeRaw`
      UPDATE alumnos SET nivel = ${datos.nivel}::nivel_natacion, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumno.id}::uuid`;
    await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: ACCION_NIVEL_CAMBIADO,
      entidad: 'alumno',
      entidadId: alumno.id,
      motivo: datos.motivo,
      datosAntes: { nivel: alumno.nivel },
      datosDespues: { nivel: datos.nivel },
      ip,
    });
    const cambiaElHorario =
      diferencia.salen.length > 0 || diferencia.entran.length > 0 || actual.some((fila) => fila.nivel !== datos.nivel);
    if (horario && matricula !== null && cambiaElHorario) {
      const pedido = horarioOrdenado(horario.horario);
      await reemplazarHorario(tx, matricula.id, pedido, datos.nivel, ahora);
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_HORARIO_CAMBIADO,
        entidad: 'matricula',
        entidadId: matricula.id,
        motivo: datos.motivo,
        datosAntes: { horario: horarioParaAuditar(actual) },
        datosDespues: { horario: pedido.map((fila) => ({ ...fila, nivel: datos.nivel })) },
        ip,
      });
    }
    // Las filas de los meses posteriores a M pasan al nivel nuevo, sin pedir cupo (039c, criterio 43). Sin meses futuros no se escribe nada más en el horario.
    if (futuras.length > 0) await pasarElNivelALosMesesFuturos(tx, alumno.id, datos.nivel, mesEnCurso, ahora);
    return {
      alumno: { id: alumno.id, nivel: datos.nivel },
      matricula: matricula === null ? null : await responderMatricula(tx, matricula, mesEnCurso, ahora),
    };
  }
}
