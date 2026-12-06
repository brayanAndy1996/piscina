import { Inject, Injectable } from '@nestjs/common';
import type {
  AnularRecuperables,
  ClaseRecuperable,
  HabilitarRecuperables,
  RecuperablesDelAlumno,
} from '@aquagestion/contratos';
import { recuperablesDelAlumnoSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { decidirHabilitacion, noUsadasDe, type RechazoDeHabilitar } from './dominio/habilitacion';
import { mesesDeLaHabilitacion, textoDeMes } from './dominio/meses';
import {
  alumnoInactivo,
  cantidadMayorQueNoUsadas,
  claveYaUsada,
  fechaLimiteNoPermitida,
  noEncontrado,
  recuperablesConUso,
  sinClasesNoUsadas,
  yaHabilitadas,
} from './errores';
import {
  aClaseRecuperable,
  bloquearAlumno,
  bloquearHabilitacion,
  type FilaDeHabilitacion,
  contarApartadas,
  leerAlumno,
  leerAlumnoDeLaHabilitacion,
  leerHabilitacion,
  leerHabilitacionesDelAlumno,
  leerHabilitacionPorClave,
  leerHabilitacionVigenteDeLaMatricula,
  leerMatriculaDeOrigen,
} from './lectura';

/** Los únicos que, al chocar, dicen qué pasó (criterio 5): la habilitación vigente de esa matrícula o la clave de otra petición. Se resuelven después del `ROLLBACK`, volviendo a decidir con lo confirmado. */
const RESTRICCION_UNA_POR_MATRICULA = 'clases_recuperables_una_por_matricula_key';
const RESTRICCION_DE_LA_CLAVE = 'clases_recuperables_academia_id_clave_idempotencia_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;

/** Si la habilitación de una clave anterior es el mismo pedido: el mismo alumno, la misma cantidad, la misma fecha límite y el mismo motivo. */
function esElMismoPedido(previa: FilaDeHabilitacion, alumnoId: string, datos: HabilitarRecuperables): boolean {
  return (
    previa.alumno_id === alumnoId &&
    previa.cantidad === datos.cantidad &&
    previa.fecha_limite === datos.fechaLimite &&
    previa.motivo === datos.motivo
  );
}

/**
 * Las clases recuperables (spec 018a, criterios 5 a 11; HU-35, RN-23, RN-22, 11.4). La academia sale siempre de la sesión. Habilitar y anular corren con `conAcademia` y toman, en este orden (DT-8; el de
 * la 010b, así que no hay ciclos con la tarea del cierre de mes): `bloquearActorVigente` (`usuarios`) → el alumno con `FOR UPDATE` → la matrícula de M−1 con `FOR SHARE` (habilitar) o la habilitación con
 * `FOR UPDATE` (anular) → la clave → «ahora» (`RELOJ`, después de bloquear) → las decisiones → la escritura → la auditoría. Un rechazo no escribe ni audita; un 200 de reintento, tampoco. Habilitar no
 * toca matrículas, asistencias, faltas, cupos, pagos ni caja.
 */
@Injectable()
export class RecuperablesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(RecuperablesService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // GET /api/alumnos/{id}/clases-recuperables (criterio 11): sin bloqueos, sin escribir y sin auditar
  // -------------------------------------------------------------------------------------------------------------------------------

  async ficha(academiaId: string, alumnoId: string): Promise<RecuperablesDelAlumno> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const meses = mesesDeLaHabilitacion(hoy);
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumno(tx, alumnoId);
        if (alumno === null) throw noEncontrado();
        const matricula = await leerMatriculaDeOrigen(tx, alumno.id, meses.origen, false);
        const habilitaciones = await leerHabilitacionesDelAlumno(tx, alumno.id, ahora);
        // «Ya habilitada» se mira con todas las `VIGENTE` de esa matrícula, también si fuera de los 12 meses (no puede: es de M−1), así que la lista alcanza.
        const yaHabilitada =
          matricula !== null &&
          habilitaciones.some((h) => h.matricula_origen_id === matricula.id && h.estado === 'VIGENTE');
        return { alumno, matricula, habilitaciones, yaHabilitada };
      },
      { aislamiento: 'RepeatableRead' },
    );
    const { alumno, matricula } = leido;
    const decision = decidirHabilitacion({
      alumnoInactivo: alumno.estado === 'INACTIVO',
      matricula,
      yaHabilitada: leido.yaHabilitada,
      cantidad: 1,
      fechaLimite: hoy,
      desde: meses.desde,
      hasta: meses.hasta,
    });
    return recuperablesDelAlumnoSchema.parse({
      hoy,
      mesAnterior:
        matricula === null
          ? null
          : {
              mes: meses.origenTexto,
              clasesTotales: matricula.clasesTotales,
              clasesUsadas: matricula.clasesUsadas,
              noUsadas: noUsadasDe(matricula),
              estado: matricula.estado,
              habilitable: decision.tipo === 'HABILITAR',
            },
      claseRecuperables: leido.habilitaciones.map((fila) => aClaseRecuperable(fila, hoy)),
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/alumnos/{id}/clases-recuperables (criterios 5 y 9)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 201 con la habilitación nueva; 200 con la misma si repite la clave y el pedido (doble clic o reintento, criterio 5). */
  async habilitar(
    sesion: SesionVerificada,
    alumnoId: string,
    datos: HabilitarRecuperables,
    ip: string | null,
  ): Promise<{ claseRecuperable: ClaseRecuperable; creada: boolean }> {
    const actor = actorDeSesion(sesion);
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.habilitarEnTransaccion(tx, actor, alumnoId, datos, ip),
        );
      } catch (error) {
        // Con el alumno bloqueado no hay dos habilitaciones a la vez; esto cubre una escritura hecha fuera de la API. La segunda vuelta decide con lo que se confirmó (200, `YA_HABILITADAS` o `CLAVE_YA_USADA`).
        const restriccion = restriccionDeUnicidadViolada(error);
        const reintentable = restriccion === RESTRICCION_UNA_POR_MATRICULA || restriccion === RESTRICCION_DE_LA_CLAVE;
        if (reintentable && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (restriccion === RESTRICCION_DE_LA_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
  }

  private async habilitarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoId: string,
    datos: HabilitarRecuperables,
    ip: string | null,
  ): Promise<{ claseRecuperable: ClaseRecuperable; creada: boolean }> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. El alumno, con `FOR UPDATE` (404): serializa con otra habilitación, con una anulación y con la tarea del cierre de mes.
    const alumno = await bloquearAlumno(tx, alumnoId);
    if (alumno === null) throw noEncontrado();
    // 3. La clave de idempotencia: antes que el resto de las reglas (misma clave y mismo pedido, 200; otro pedido, 409).
    const clave = datos.claveIdempotencia.toLowerCase();
    const ahoraDelReintento = this.reloj.ahora();
    const previa = await leerHabilitacionPorClave(tx, clave, ahoraDelReintento);
    if (previa !== null) {
      if (!esElMismoPedido(previa, alumno.id, datos)) throw claveYaUsada();
      return { claseRecuperable: aClaseRecuperable(previa, hoyEnLima(ahoraDelReintento)), creada: false };
    }
    // 4. «Ahora», después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const meses = mesesDeLaHabilitacion(hoy);
    // 5. La matrícula de M−1 con `FOR SHARE` (la tarea del cierre de mes la toma con `FOR UPDATE`) y la habilitación vigente de esa matrícula.
    const matricula = await leerMatriculaDeOrigen(tx, alumno.id, meses.origen, true);
    const vigente = matricula === null ? null : await leerHabilitacionVigenteDeLaMatricula(tx, matricula.id, ahora);
    // 6. Las decisiones, en el orden del criterio 5.
    const decision = decidirHabilitacion({
      alumnoInactivo: alumno.estado === 'INACTIVO',
      matricula,
      yaHabilitada: vigente !== null,
      cantidad: datos.cantidad,
      fechaLimite: datos.fechaLimite,
      desde: meses.desde,
      hasta: meses.hasta,
    });
    if (decision.tipo === 'RECHAZO') throw this.errorDelRechazo(decision.rechazo, vigente, hoy);
    if (matricula === null) throw new Error('Una habilitación se decide con la matrícula de origen.');

    // 7. La habilitación, `VIGENTE` y sin clases usadas.
    const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en,
                                       clave_idempotencia, actualizado_en)
      VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${alumno.id}::uuid, ${matricula.id}::uuid, ${datos.cantidad}::smallint, 0::smallint, ${datos.fechaLimite}::date,
              ${datos.motivo}::text, 'VIGENTE'::estado_clase_recuperable, ${actor.id}::uuid, ${ahora}::timestamptz, ${clave}::uuid, ${ahora}::timestamptz)
      RETURNING id::text AS id`;
    const creada = creadas[0];
    if (!creada) throw new Error('La inserción de la habilitación no devolvió ninguna fila.');
    // 8. La auditoría, en la misma transacción: quién, cuándo (la fila), qué y por qué.
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CLASES_RECUPERABLES_HABILITADAS',
      entidad: 'clase_recuperable',
      entidadId: creada.id,
      motivo: datos.motivo,
      datosDespues: {
        alumnoId: alumno.id,
        mesOrigen: textoDeMes(meses.origen.anio, meses.origen.mes),
        noUsadas: decision.noUsadas,
        cantidad: datos.cantidad,
        fechaLimite: datos.fechaLimite,
      },
      ip,
    });
    return { claseRecuperable: await this.habilitacion(tx, creada.id, ahora), creada: true };
  }

  private errorDelRechazo(rechazo: RechazoDeHabilitar, vigente: FilaDeHabilitacion | null, hoy: string): Error {
    switch (rechazo.codigo) {
      case 'ALUMNO_INACTIVO':
        return alumnoInactivo();
      case 'SIN_CLASES_NO_USADAS':
        return sinClasesNoUsadas(rechazo.motivo);
      case 'YA_HABILITADAS':
        if (vigente === null) return new Error('«Ya habilitadas» se decide con la habilitación vigente leída.');
        return yaHabilitadas(aClaseRecuperable(vigente, hoy));
      case 'CANTIDAD_MAYOR_QUE_NO_USADAS':
        return cantidadMayorQueNoUsadas(rechazo.noUsadas);
      case 'FECHA_LIMITE_NO_PERMITIDA':
        return fechaLimiteNoPermitida(rechazo.desde, rechazo.hasta);
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-recuperables/{id}/anulacion (criterios 8 y 9)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 200 con la habilitación anulada; ya anulada, 200 con lo que quedó con la primera anulación, sin escribir ni auditar. */
  async anular(
    sesion: SesionVerificada,
    id: string,
    datos: AnularRecuperables,
    ip: string | null,
  ): Promise<ClaseRecuperable> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      // 1. El actor sigue vigente.
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      // 2. La habilitación leída sin bloquear para saber su alumno (DT-19) y el alumno con `FOR UPDATE`: el orden `alumnos` → `clases_recuperables`.
      const alumnoDeLaHabilitacion = await leerAlumnoDeLaHabilitacion(tx, id);
      if (alumnoDeLaHabilitacion === null) throw noEncontrado();
      const alumno = await bloquearAlumno(tx, alumnoDeLaHabilitacion);
      if (alumno === null) throw noEncontrado();
      // 3. La habilitación con `FOR UPDATE`, ya con el alumno: lo que otra anulación o un marcado confirmó mientras se esperaba se ve ahora.
      const habilitacion = await bloquearHabilitacion(tx, id);
      if (habilitacion === null) throw noEncontrado();
      // Ya anulada: 200 con la anulación original, sin escribir ni auditar.
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);
      if (habilitacion.estado === 'ANULADA') return aClaseRecuperable(habilitacion, hoy);
      // 4. Con clases usadas no se anula, ni (018b, criterio 8) con una agendada que aparta una unidad con el «ahora» de esta transacción.
      if (habilitacion.usadas > 0) throw recuperablesConUso();
      if ((await contarApartadas(tx, habilitacion.id, ahora)) > 0) throw recuperablesConUso();

      // 5. `anulado_en` es «ahora» o, si el reloj quedó por detrás de la autorización, `autorizado_en` (DT-22).
      await tx.cliente.$executeRaw`
        UPDATE clases_recuperables
           SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = ${actor.id}::uuid, anulado_en = GREATEST(${ahora}::timestamptz, autorizado_en),
               motivo_anulacion = ${datos.motivo}::text, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${habilitacion.id}::uuid AND estado = 'VIGENTE'::estado_clase_recuperable`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASES_RECUPERABLES_ANULADAS',
        entidad: 'clase_recuperable',
        entidadId: habilitacion.id,
        motivo: datos.motivo,
        datosAntes: { estado: 'VIGENTE', cantidad: habilitacion.cantidad, usadas: habilitacion.usadas },
        datosDespues: {
          estado: 'ANULADA',
          alumnoId: habilitacion.alumno_id,
          mesOrigen: textoDeMes(habilitacion.anio, habilitacion.mes),
          cantidad: habilitacion.cantidad,
          fechaLimite: habilitacion.fecha_limite,
        },
        ip,
      });
      return this.habilitacion(tx, habilitacion.id, ahora);
    });
  }

  /** La habilitación como la API la muestra, leída con la `tx` de quien llama. */
  private async habilitacion(tx: TransaccionAcademia, id: string, ahora: Date): Promise<ClaseRecuperable> {
    const fila = await leerHabilitacion(tx, id, ahora);
    if (fila === null) throw new Error('La habilitación no existe después de escribirla.');
    return aClaseRecuperable(fila, hoyEnLima(ahora));
  }
}
