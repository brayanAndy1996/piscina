import { Inject, Injectable } from '@nestjs/common';
import {
  type RegistrarAsistenciaParticular,
  type RespuestaAsistenciaParticular,
  type RespuestaClasesPorRegistrar,
  respuestaAsistenciaParticularSchema,
  respuestaClasesPorRegistrarSchema,
  TOPE_DE_CLASES_POR_REGISTRAR,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { horaEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { leerConfiguracion } from '../configuracion/lectura';
import { bloquearFilasDeLaClase, ClaseParticularCambioDePersona } from '../pagos';
import { decidirPorEstado, decidirSesion } from './dominio/sesion';
import {
  asistenciaYaRegistrada,
  claseNoIniciada,
  claseParticularNoPagada,
  claseParticularNoRegistrable,
  claveYaUsada,
  horaFueraDeLaClase,
  motivoObligatorio,
  noEncontrado,
  solicitudInvalida,
} from './errores';
import { leerClaseParticular, leerClasesPorRegistrar } from './lectura';

/** Las restricciones únicas que, al chocar, indican que otra transacción llegó antes: se vuelve a decidir con lo que ya se confirmó. */
const RESTRICCION_UNA_POR_CLASE = 'asistencias_una_por_clase_particular_key';
const RESTRICCION_CLAVE = 'asistencias_academia_id_clave_idempotencia_key';
const INTENTOS = 3;

/** Lo que responde el registro: la respuesta y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface ResultadoDelRegistro {
  readonly respuesta: RespuestaAsistenciaParticular;
  readonly creada: boolean;
}

interface FilaDeLaAsistencia {
  id: string;
  clase_particular_id: string | null;
  fecha: string;
  llegada_en: Date;
  estado_llegada: 'PUNTUAL' | 'TARDE';
  registro_posterior: boolean;
}

/**
 * Registrar que la sesión de una clase particular se dio, y la lista de las que faltan por registrar (spec 016b, criterios 30 a 35; D-07, D-11, D-16, RN-14, RN-16). La academia sale
 * siempre de la sesión. Una sola transacción en el orden del criterio 26: `usuarios` (el actor vigente, 401) → `alumnos` (la persona de la clase) → `clases_particulares` (y sus pagos,
 * con `bloquearFilasDeLaClase`, que también responde 404) → «ahora» y la tolerancia de la academia, leídos después de bloquear → decisiones → `INSERT` de la asistencia → `UPDATE` de la
 * clase a `REALIZADA` → auditoría, todo en la misma transacción. Las decisiones, en el orden del criterio 30: la clave (la misma, 200 con lo mismo; la de otra asistencia,
 * `CLAVE_YA_USADA`) → el estado → la ventana (criterio 31). La asistencia es de tipo `PARTICULAR`, sin matrícula ni clase grupal: no descuenta clases del plan ni cuenta para «una por
 * hora» (`asistencias_una_por_hora_key` la excluye), y el trigger diferido `clases_particulares_asistencia_coherente` comprueba al confirmar que la clase `REALIZADA` tiene su asistencia. Un
 * rechazo no escribe ni audita; un reintento (200) tampoco. Sin correo ni archivos.
 */
@Injectable()
export class AsistenciaParticularService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly auditoria: AuditoriaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(AsistenciaParticularService.name);
  }

  async registrar(
    sesion: SesionVerificada,
    idPedido: string,
    datos: RegistrarAsistenciaParticular,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    const actor = actorDeSesion(sesion);
    // Con una carrera por la clase o por la clave, o con la persona de la clase cambiada mientras esperaba, se vuelve a decidir con lo que la otra transacción confirmó.
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.registrarEnTransaccion(tx, actor, idPedido, datos, ip),
        );
      } catch (error) {
        if (error instanceof ClaseParticularCambioDePersona && intento < INTENTOS) continue;
        const restriccion = restriccionDeUnicidadViolada(error);
        const carrera = restriccion === RESTRICCION_UNA_POR_CLASE || restriccion === RESTRICCION_CLAVE;
        if (carrera && intento < 2) continue;
        if (restriccion === RESTRICCION_UNA_POR_CLASE) throw asistenciaYaRegistrada();
        if (restriccion === RESTRICCION_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
  }

  private async registrarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    idPedido: string,
    datos: RegistrarAsistenciaParticular,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. La persona y la clase (y sus pagos), en el orden de la regla; sin la clase en la academia, 404.
    const filas = await bloquearFilasDeLaClase(tx, { claseId: idPedido });
    if (filas === null) throw noEncontrado();
    const { clase } = filas;
    const clave = datos.claveIdempotencia.toLowerCase();

    // 3. La clave, antes que el estado: la de esta clase responde 200 con lo mismo aunque ya esté `REALIZADA`; la de otra asistencia, `CLAVE_YA_USADA`.
    const previas = await tx.cliente.$queryRaw<FilaDeLaAsistencia[]>`
      SELECT id::text AS id, clase_particular_id::text AS clase_particular_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, llegada_en,
             estado_llegada::text AS estado_llegada, registro_posterior
        FROM asistencias
       WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave}::uuid`;
    const previa = previas[0];
    if (previa) {
      if (previa.clase_particular_id !== clase.id) throw claveYaUsada();
      return { respuesta: await this.respuestaDe(tx, clase.id, previa), creada: false };
    }

    // 4. El estado decide antes que la ventana.
    switch (decidirPorEstado(clase.estado)) {
      case 'YA_REGISTRADA':
        throw asistenciaYaRegistrada();
      case 'NO_PAGADA':
        throw claseParticularNoPagada(clase.estado);
      case 'NO_REGISTRABLE':
        throw claseParticularNoRegistrable(clase.estado);
      default:
        break;
    }

    // 5. «Ahora» después de bloquear y la tolerancia de la academia; la ventana de la clase (criterio 31).
    const ahora = this.reloj.ahora();
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const decision = decidirSesion({
      ahora,
      fecha: clase.fecha,
      horaInicio: clase.horaInicio,
      duracionMinutos: clase.duracionMinutos,
      toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
      horaLlegada: datos.horaLlegada,
      motivo: datos.motivo,
    });
    switch (decision.tipo) {
      case 'CLASE_NO_INICIADA':
        throw claseNoIniciada();
      case 'CAMPOS_DE_MAS':
        throw solicitudInvalida(
          decision.campos.map((campo) => ({
            campo,
            mensaje:
              campo === 'horaLlegada'
                ? 'La hora de llegada solo se indica después de que la clase terminó.'
                : 'El motivo solo se indica después de que la clase terminó.',
          })),
        );
      case 'MOTIVO_OBLIGATORIO':
        throw motivoObligatorio();
      case 'HORA_FUERA_DE_LA_CLASE':
        throw horaFueraDeLaClase();
      default:
        break;
    }
    if (decision.tipo !== 'REGISTRAR') throw new Error('La decisión de la sesión no llegó a registrar.');

    // 6. La asistencia y el paso de la clase a `REALIZADA`, en la misma transacción.
    const insertadas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO asistencias (academia_id, alumno_id, clase_particular_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por,
                               registro_posterior, motivo, clave_idempotencia)
      VALUES (${tx.academiaId}::uuid, ${clase.alumnoId}::uuid, ${clase.id}::uuid, ${clase.fecha}::date, ${decision.llegadaEn}::timestamptz,
              ${ahora}::timestamptz, 'MANUAL'::metodo_asistencia, 'PARTICULAR'::tipo_asistencia, ${decision.estadoLlegada}::estado_llegada, ${actor.id}::uuid,
              ${decision.registroPosterior}::boolean, ${decision.motivo}::text, ${clave}::uuid)
      RETURNING id::text AS id`;
    const asistenciaId = insertadas[0]?.id;
    if (asistenciaId === undefined) throw new Error('El INSERT de la asistencia no devolvió la fila.');
    await tx.cliente.$executeRaw`
      UPDATE clases_particulares
         SET estado = 'REALIZADA'::estado_clase_particular, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${clase.id}::uuid`;

    // 7. La auditoría, en la misma transacción: sin DNI ni nombres; el motivo, en su columna.
    const horaLlegada = horaEnLima(decision.llegadaEn);
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'ASISTENCIA_PARTICULAR_REGISTRADA',
      entidad: 'clase_particular',
      entidadId: clase.id,
      ...(decision.motivo === null ? {} : { motivo: decision.motivo }),
      datosDespues: {
        asistenciaId,
        fecha: clase.fecha,
        horaLlegada,
        estadoLlegada: decision.estadoLlegada,
        registroPosterior: decision.registroPosterior,
      },
      ip,
    });
    const respuesta = await this.respuestaDe(tx, clase.id, {
      id: asistenciaId,
      clase_particular_id: clase.id,
      fecha: clase.fecha,
      llegada_en: decision.llegadaEn,
      estado_llegada: decision.estadoLlegada,
      registro_posterior: decision.registroPosterior,
    });
    return { respuesta, creada: true };
  }

  /** `GET /api/clases-particulares/por-registrar` (criterio 35): las `PAGADA` de hoy y de días anteriores, como mucho 200. Una lectura: no bloquea, no escribe y no audita. */
  async listarPorRegistrar(academiaId: string): Promise<RespuestaClasesPorRegistrar> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const { clases, hayMas } = await this.baseDatos.conAcademia(academiaId, (tx) =>
      leerClasesPorRegistrar(tx, hoy, TOPE_DE_CLASES_POR_REGISTRAR),
    );
    return respuestaClasesPorRegistrarSchema.parse({ clasesParticulares: clases, hayMas });
  }

  /** La respuesta del registro: la clase como está ahora y su asistencia, validada con el contrato (una clave de más fallaría en lugar de salir). */
  private async respuestaDe(
    tx: TransaccionAcademia,
    claseId: string,
    asistencia: FilaDeLaAsistencia,
  ): Promise<RespuestaAsistenciaParticular> {
    const claseParticular = await leerClaseParticular(tx, claseId);
    if (claseParticular === null) throw new Error('La clase particular no existe después de registrar su asistencia.');
    return respuestaAsistenciaParticularSchema.parse({
      claseParticular,
      asistencia: {
        fecha: asistencia.fecha,
        horaLlegada: horaEnLima(asistencia.llegada_en),
        estadoLlegada: asistencia.estado_llegada,
        registroPosterior: asistencia.registro_posterior,
      },
    });
  }
}
