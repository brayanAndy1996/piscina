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
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearClasesParaCupo } from '../clases';
import { planAplicaAlNivel, validarSeleccion } from '../inscripciones/dominio/seleccion';
import { leerHorarioDeLaMatricula, reemplazarHorarioPorClases } from '../matriculas';
import { leerClasesPorIds, leerPlan } from '../inscripciones/lectura';
import {
  ACCION_HORARIO_CAMBIADO,
  clasesDelCambioConVigencia,
  erroresUniformes,
  exigir,
  exigirCupoDeLasQueEntran,
  leerMatriculasConOferta,
  responderMatricula,
} from '../mensualidades/cambio-de-clases';
import { diferenciaDeClases, sePuedeCambiarElHorario } from '../mensualidades/dominio/horario';
import { matriculaNoModificable, seleccionNoValida } from '../mensualidades/errores';
import {
  bloquearMatriculaDelAlumno,
  leerAlumno,
  leerClaseIdsDeLaMatricula,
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
 * El cambio de nivel directo por recepción, con las clases de una matrícula si se quiere (lote 029, cambio 2; HU-03, HU-21, RN-11, RN-22, D-23, DT-2, DT-3). Reutiliza el
 * cambio de horario de la 010c (`../mensualidades/cambio-de-clases`: la oferta y el cupo; la escritura es `reemplazarHorarioPorClases`) y el bloqueo de cupos (`bloquearClasesParaCupo`):
 * no duplica la cuenta del aforo.
 *
 * `cambiar` corre en una transacción de la academia de la sesión con el orden de bloqueos del criterio 2.7 (el de 010c y 013, sin ciclos): `bloquearActorVigente` (primera sentencia)
 * → el alumno con `FOR UPDATE` → la matrícula de `horario` con `FOR UPDATE` → `bloquearClasesParaCupo` con las que salen y las que entran en una sola llamada → «ahora» →
 * decisiones → escrituras y auditoría. Orden de las decisiones (criterio 2.4): el alumno (404; de otra academia o `CLIENTE`, igual que uno que no existe) → `ALUMNO_INACTIVO` →
 * `NIVEL_DESACTUALIZADO` → con `horario`: `MATRICULA_NO_MODIFICABLE` → `PLAN_NO_APLICA_AL_NIVEL` → `SELECCION_NO_VALIDA` (el plan de hoy y el nivel NUEVO) → `SIN_CUPO` (solo las
 * clases que entran). Ningún rechazo deja nada escrito. La recomendación pendiente de la 013 no se toca (criterio 2.8).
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

    // 3. Sin `horario`: solo el nivel; las matrículas, las clases y los cupos no se tocan (criterio 2.9).
    const horario = datos.horario;
    let matricula: MatriculaParaElCambio | null = null;
    let actuales: string[] = [];
    let filasDelHorario = 0;
    let diferencia = diferenciaDeClases([], []);
    let pedidas: string[] = [];
    let bloqueadas: Awaited<ReturnType<typeof bloquearClasesParaCupo>> = [];
    if (horario) {
      // La matrícula con `FOR UPDATE`; una que no es de este alumno responde lo mismo que una que no se puede modificar.
      matricula = await bloquearMatriculaDelAlumno(tx, horario.matriculaId.toLowerCase(), alumno.id);
      actuales = matricula ? await leerClaseIdsDeLaMatricula(tx, matricula.id) : [];
      filasDelHorario = matricula ? (await leerHorarioDeLaMatricula(tx, matricula.id)).length : 0;
      // `claseIdsSchema` ya rechaza los ids repetidos (sin distinguir mayúsculas): solo se normalizan y se ordenan.
      pedidas = horario.claseIds.map((id) => id.toLowerCase()).sort();
      diferencia = diferenciaDeClases(actuales, pedidas);
      // 4. Las clases que salen y las que entran, en una sola llamada (el SQL las ordena por id).
      bloqueadas = await bloquearClasesParaCupo(tx, [...diferencia.salen, ...diferencia.entran]);
    }
    // 5. «Ahora», después de todos los bloqueos.
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);

    if (horario) {
      if (matricula === null || !sePuedeCambiarElHorario(matricula, mesEnCurso)) throw matriculaNoModificable();
      // El plan de la matrícula tal como está hoy: si no se ofrece para el nivel nuevo, las clases no se cambian aquí (se cambian al renovar).
      const plan = exigir((await leerPlan(tx, matricula.planId)) ?? undefined, 'el plan de la matrícula');
      if (!planAplicaAlNivel(plan, datos.nivel)) throw planNoAplicaAlNivel();
      // Las clases que entran deben dictarse en el mes de la matrícula (031a, DT-3 y DT-7), igual que en el cambio de horario de la 010c.
      const mesDeLaMatricula = { anio: matricula.anio, mes: matricula.mes };
      const quedan = await leerClasesPorIds(tx, diferencia.seQuedan, mesDeLaMatricula);
      const { disponibles, conPosicion } = await clasesDelCambioConVigencia(tx, bloqueadas, pedidas, mesDeLaMatricula);
      const errores = validarSeleccion(plan, datos.nivel, [...disponibles, ...quedan], pedidas, 'claseIds');
      if (errores.length > 0) throw seleccionNoValida(erroresUniformes(errores, conPosicion));
      await exigirCupoDeLasQueEntran(tx, {
        alumnoId: alumno.id,
        matricula,
        mesEnCurso,
        ahora,
        entran: diferencia.entran,
        aforos: new Map(bloqueadas.map((clase) => [clase.id, clase.aforo])),
        propias: new Set(actuales),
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
      diferencia.salen.length > 0 || diferencia.entran.length > 0 || filasDelHorario !== actuales.length;
    if (matricula !== null && cambiaElHorario) {
      await reemplazarHorarioPorClases(tx, matricula.id, pedidas, ahora);
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_HORARIO_CAMBIADO,
        entidad: 'matricula',
        entidadId: matricula.id,
        motivo: datos.motivo,
        datosAntes: { claseIds: actuales },
        datosDespues: { claseIds: pedidas },
        ip,
      });
    }
    return {
      alumno: { id: alumno.id, nivel: datos.nivel },
      matricula: matricula === null ? null : await responderMatricula(tx, matricula, mesEnCurso, ahora),
    };
  }
}
