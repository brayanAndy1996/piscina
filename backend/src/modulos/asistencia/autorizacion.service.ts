import { Inject, Injectable } from '@nestjs/common';
import {
  type ClasesParaAutorizar,
  clasesParaAutorizarSchema,
  CODIGOS_RECHAZO_ASISTENCIA,
  type MetodoAsistencia,
  rechazoAsistenciaSchema,
  type ResultadoAsistencia,
  resultadoAsistenciaSchema,
  tokenDelContenidoQr,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { horaEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado, leerFotoComoData } from '../alumnos';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearCierresCompartido, horarioCerrado, leerCierresVigentesDelDia, ocurrenciaCerrada } from '../cierres';
import {
  bloquearClase,
  bloquearHorasParaCupo,
  leerCuposPorHora,
  leerHoraDeClase,
  marcarClasesNoVigentes,
} from '../clases';
import { leerConfiguracion } from '../configuracion/lectura';
import { contarOcupacionDeLaHoraElDia } from '../matriculas';
import { quitarExtrasAlCompletar } from '../recuperables/quitar-extras';
import { sinCupoEnHoras } from '../../comun/errores';
import {
  cuposLibres,
  decidirAutorizacion,
  type CodigoDeRechazoDeLaAutorizacion,
  type DecisionDeAutorizacion,
} from './dominio/autorizacion';
import { asistenciaDeGrupoEn, asistenciaDeLaSesionElegida, elegirSesion } from './dominio/sesiones';
import { dentroDeLaVentana, diaIsoEnLima, ventanaDeLaClase } from './dominio/ventana';
import { claveYaUsada, qrNoReconocido, rechazoDeAsistencia } from './errores';
import { claseNoEnCurso, enSuHorario } from './errores-autorizacion';
import {
  bloquearAlumnoPorId,
  bloquearAlumnoPorToken,
  bloquearFaltasDelDia,
  bloquearMatriculaDelDia,
  cubreElDia,
  type FilaDeAsistencia,
  type FilaDelAlumno,
  hayPagoEnVerificacion,
  leerAsistenciaPorClave,
  leerAsistenciasDelDia,
  leerClase,
  leerClasesDeLaMatricula,
  leerSesionesDelDia,
} from './lectura';
import {
  cubrirLaFaltaDeSuClase,
  leerAlumnoParaLaConsulta,
  leerClaseNormalPendiente,
  leerClasesEnCurso,
  leerIdDeLaMatriculaDelDia,
  leerNombresDelUsuario,
  leerQuienRegistro,
  mesDelDia,
} from './lectura-autorizacion';
import { type ClasesDeLaMatricula, contar, datosDeLaClase } from './marcado.service';

/** De dónde sale el alumno: el contenido del QR (el token sale solo de él) o el id de la búsqueda manual (criterio 2). El método de la asistencia sale de la forma (DT-8). */
export type IdentidadDeLaAutorizacion =
  { readonly tipo: 'QR'; readonly contenido: string } | { readonly tipo: 'MANUAL'; readonly alumnoId: string };

export interface DatosDeLaAutorizacion {
  readonly claseId: string;
  readonly motivo: string;
  readonly claveIdempotencia: string;
}

/** Lo que responde la autorización: el resultado y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface ResultadoDeLaAutorizacion {
  readonly resultado: ResultadoAsistencia;
  readonly creado: boolean;
}

/** Las restricciones únicas que, al chocar, indican que otra transacción llegó antes: se vuelve a decidir con lo que ya se confirmó (como el marcado). */
const RESTRICCION_POR_HORA = 'asistencias_una_por_hora_key';
const RESTRICCION_CLAVE = 'asistencias_academia_id_clave_idempotencia_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;

type SalidaDeLaTransaccion =
  | {
      readonly tipo: 'REGISTRO';
      readonly alumno: FilaDelAlumno;
      readonly creado: boolean;
      readonly asistencia: ResultadoAsistencia['asistencia'];
      readonly clase: ResultadoAsistencia['clase'];
      readonly clases: ClasesDeLaMatricula;
      readonly autorizadoPor: { nombres: string; apellidos: string };
      readonly nivelDistinto: boolean;
    }
  | {
      readonly tipo: 'RECHAZO';
      readonly alumno: FilaDelAlumno;
      readonly codigo: CodigoDeRechazoDeLaAutorizacion;
      readonly claseDeHoy: { horaInicio: string; horaFin: string } | null;
      readonly asistenciaDeHoy: {
        horaLlegada: string;
        estadoLlegada: 'PUNTUAL' | 'TARDE';
        metodo: MetodoAsistencia;
      } | null;
      readonly clases: ClasesDeLaMatricula | null;
    };

/**
 * La asistencia autorizada en otro horario (spec 020, criterios 1 a 19 y 20 a 21; HU-38, RN-30, D-07, D-11, D-16). La academia sale siempre de la sesión. Un solo caso de uso, en una sola transacción de la academia
 * (`READ COMMITTED`, como el marcado) y en este orden de bloqueos (criterio 11, DT-3), que respeta el orden general (usuarios → consultivo de cierres → alumnos → matrículas → clases → faltas):
 *
 * 1. `bloquearActorVigente` (401 antes que cualquier 404 o 409) y el consultivo compartido de los cierres (017a, DT-16).
 * 2. El alumno con `FOR SHARE`, por token o por id: sin fila, 404 (`QR_NO_RECONOCIDO` o `NO_ENCONTRADO`).
 * 3. La clave de idempotencia: la misma autorización del mismo alumno y de la misma clase, 200; cualquier otro uso, 409 `CLAVE_YA_USADA`.
 * 4. La matrícula del día con `FOR UPDATE` (con el día de un «ahora» provisional) y la clave otra vez: dos peticiones con la misma clave esperaron aquí y la segunda debe responder 200.
 * 5. La hora de C (`bloquearHorasParaCupo`) y después la clase C con `FOR UPDATE` (038b, criterio 33): sin fila, 404. Así dos operaciones sobre el último cupo de la hora se ordenan.
 * 6. Las faltas del alumno de ese día con `FOR UPDATE`.
 * 7. **«Ahora» se lee aquí**, después de todos los bloqueos: ninguna escritura espera un bloqueo después de leer la hora (el `INSERT` toma por la llave foránea filas que ya están bloqueadas). Con la espera que cruza el
 *    fin de C, la respuesta es `YA_TERMINO` y no hay fila.
 * 8. Las lecturas y `decidirAutorizacion` (puro). Si registra: `INSERT` de la asistencia `FUERA_HORARIO`, `clases_usadas + 1`, la falta de su clase normal cubierta y la auditoría, todo en la misma transacción.
 *
 * La transacción devuelve un valor (registro o rechazo de los pasos a a e) y la foto se lee **después** de cerrarla; los demás rechazos (f a i) y los 404 se lanzan dentro. Un choque de unicidad
 * (`asistencias_una_por_hora_key` o la clave) se resuelve volviendo a decidir con lo que la otra transacción confirmó, dos veces como máximo, y termina en las respuestas del criterio 10, nunca en 500. No hay efectos secundarios
 * fuera de la base. El motivo solo va en la auditoría (DT-12); nunca se escribe en el registro técnico el contenido del QR, el token ni el DNI.
 */
@Injectable()
export class AutorizacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
    private readonly auditoria: AuditoriaService,
  ) {
    this.registro.setContext(AutorizacionService.name);
  }

  async autorizar(
    sesion: SesionVerificada,
    identidad: IdentidadDeLaAutorizacion,
    datos: DatosDeLaAutorizacion,
    ip: string | null,
  ): Promise<ResultadoDeLaAutorizacion> {
    const actor = actorDeSesion(sesion);
    const clave = datos.claveIdempotencia.toLowerCase();
    const claseId = datos.claseId.toLowerCase();
    // Antes de la transacción solo se saca el token; un contenido sin la forma responde 404 dentro de ella, después de `bloquearActorVigente`.
    const token = identidad.tipo === 'QR' ? tokenDelContenidoQr(identidad.contenido) : null;

    let salida: SalidaDeLaTransaccion | undefined;
    for (let intento = 1; salida === undefined; intento++) {
      try {
        salida = await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.decidirYRegistrar(tx, actor, identidad, token, claseId, datos.motivo, clave, ip),
        );
      } catch (error) {
        const restriccion = restriccionDeUnicidadViolada(error);
        const reintentable = restriccion === RESTRICCION_POR_HORA || restriccion === RESTRICCION_CLAVE;
        if (reintentable && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (restriccion === RESTRICCION_POR_HORA) throw rechazoDeAsistencia('ASISTENCIA_YA_REGISTRADA');
        if (restriccion === RESTRICCION_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
    return this.responder(actor.academiaId, salida);
  }

  /**
   * Las clases en curso en las que se puede autorizar a un alumno (criterio 20): una guía para la web, sin bloqueos, sin escribir y sin auditar. La decisión es del `POST`. `RepeatableRead`: todas las lecturas ven el mismo instante.
   */
  async clasesEnCurso(academiaId: string, alumnoId: string): Promise<ClasesParaAutorizar> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoParaLaConsulta(tx, alumnoId);
        if (!alumno) throw alumnoNoEncontrado();
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const diaIso = diaIsoEnLima(hoy);
        const matriculaId = await leerIdDeLaMatriculaDelDia(tx, alumno.id, hoy);
        const cierres = await leerCierresVigentesDelDia(tx, hoy);
        const entrada = { hoy, diaIso, ahora, matriculaId, cierres };
        const clases = await leerClasesEnCurso(tx, entrada);
        // El cupo libre es el de la hora de cada clase (038b, criterio 29).
        const cupos = await leerCuposPorHora(tx);
        const ocupaciones = new Map<string, number>();
        for (const hora of new Set(clases.map((clase) => clase.horaInicio))) {
          ocupaciones.set(hora, await contarOcupacionDeLaHoraElDia(tx, hora, hoy, ahora));
        }
        const pendiente = await leerClaseNormalPendiente(tx, entrada);
        return clasesParaAutorizarSchema.parse({
          hoy,
          alumno: { nivel: alumno.nivel },
          claseNormalPendiente: pendiente,
          clases: clases.map((clase) => ({
            id: clase.id,
            nivel: clase.nivel,
            horaInicio: clase.horaInicio,
            horaFin: clase.horaFin,
            entrenador: clase.entrenador,
            cuposLibres: cuposLibres(cupos.get(clase.horaInicio) ?? 0, ocupaciones.get(clase.horaInicio) ?? 0),
            nivelDistinto: clase.nivel !== alumno.nivel,
          })),
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  private async decidirYRegistrar(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    identidad: IdentidadDeLaAutorizacion,
    token: string | null,
    claseId: string,
    motivo: string,
    clave: string,
    ip: string | null,
  ): Promise<SalidaDeLaTransaccion> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409. Después, el consultivo compartido de los cierres (017a, DT-16): antes de cualquier otra fila.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    await bloquearCierresCompartido(tx);

    // 2. El alumno, con `FOR SHARE`: el 404 del alumno va antes que el de la clase.
    const alumno = await this.bloquearAlumno(tx, identidad, token);

    // 3. La clave ya usada: la misma autorización del mismo alumno y de la misma clase, 200; cualquier otro uso, 409.
    const previa = await leerAsistenciaPorClave(tx, clave);
    if (previa) return this.repetir(tx, alumno, previa, claseId);

    // 4. La matrícula del día, con `FOR UPDATE` (el punto de orden del descuento y de «una por hora»), con el día de un «ahora» provisional. Con ella tomada se vuelve a mirar la clave.
    const diaProvisional = hoyEnLima(this.reloj.ahora());
    const bloqueada = await bloquearMatriculaDelDia(tx, alumno.id, diaProvisional);
    const confirmada = await leerAsistenciaPorClave(tx, clave);
    if (confirmada) return this.repetir(tx, alumno, confirmada, claseId);

    // 5. La hora de C y después la clase C con `FOR UPDATE`: sin fila (no existe o es de otra academia), el mismo 404. La hora de una clase no cambia nunca.
    const horaDeC = await leerHoraDeClase(tx, claseId);
    if (horaDeC === undefined) throw alumnoNoEncontrado();
    const cupos = await bloquearHorasParaCupo(tx, [horaDeC]);
    const clase = await bloquearClase(tx, claseId);
    if (!clase) throw alumnoNoEncontrado();

    // 6. Las faltas del alumno de ese día, con `FOR UPDATE`, para cubrir la de su clase normal.
    await bloquearFaltasDelDia(tx, alumno.id, diaProvisional);

    // 7. «Ahora», después de todos los bloqueos (DT-3): si el día cambió durante la espera, la matrícula bloqueada ya no es la del día.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const diaIso = diaIsoEnLima(hoy);
    const matricula = bloqueada && hoy === diaProvisional && cubreElDia(bloqueada, hoy) ? bloqueada : null;

    // 8. Las lecturas, sin bloqueo, y la decisión.
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const asistenciasDelDia = await leerAsistenciasDelDia(tx, alumno.id, hoy);
    const pagoEnVerificacion = matricula === null && (await hayPagoEnVerificacion(tx, alumno.id, hoy));
    const sesionesDelDia = (
      await leerSesionesDelDia(tx, {
        alumnoId: alumno.id,
        matriculaId: matricula?.id ?? null,
        dia: hoy,
        diaIso,
        instante: ahora,
      })
    ).filter(
      (sesion) => sesion.extra === undefined || matricula === null || sesion.extra.matricula_id === matricula.id,
    );
    const cierres = await leerCierresVigentesDelDia(tx, hoy);
    const cierreDeC = cierres.find((cierre) => ocurrenciaCerrada(hoy, clase.horaInicio, clase.horaFin, [cierre]));
    const ocupacion = await contarOcupacionDeLaHoraElDia(tx, clase.horaInicio, hoy, ahora);
    // Una clase que no se dicta en el mes de hoy se trata como inactiva (031a, criterio 9, DT-3 y DT-8): `CLASE_INACTIVA`, con la vigencia leída de la fila ya bloqueada.
    const claseDeHoy = (await marcarClasesNoVigentes(tx, [clase], mesDelDia(hoy)))[0] ?? clase;
    // 045a (criterio 18): una asistencia a la hora de C ya la ocupa; una a otra hora no impide autorizar.
    const aLaHoraDeC = asistenciasDelDia.find((asistencia) => asistencia.hora_inicio === clase.horaInicio) ?? null;
    // 038a (criterio 13 b): una asistencia de grupo a esta hora cuya sesión ya no está en su horario también es «ya registrada»; con la sesión aún en su horario responde `EN_SU_HORARIO`, como hoy.
    const asistidaAEstaHora = sesionesDelDia.some((sesion) =>
      dentroDeLaVentana(ahora, ventanaDeLaClase(hoy, sesion.hora_inicio, sesion.hora_fin)),
    )
      ? null
      : asistenciaDeGrupoEn(asistenciasDelDia, hoy, ahora);

    const decision = decidirAutorizacion({
      ahora,
      hoy,
      diaIsoDeHoy: diaIso,
      toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
      alumnoInactivo: alumno.estado === 'INACTIVO',
      yaTieneAsistenciaAEsaHora: asistidaAEstaHora !== null || aLaHoraDeC !== null,
      matricula: matricula ? { clasesTotales: matricula.clases_totales, clasesUsadas: matricula.clases_usadas } : null,
      pagoEnVerificacion,
      sesionesDeHoy: sesionesDelDia.map((sesion) => ({ horaInicio: sesion.hora_inicio, horaFin: sesion.hora_fin })),
      clase: {
        activo: claseDeHoy.activo,
        diaSemana: clase.diaSemana,
        horaInicio: clase.horaInicio,
        horaFin: clase.horaFin,
      },
      claseCerrada: cierreDeC !== undefined,
      cupo: cupos.get(clase.horaInicio) ?? 0,
      ocupacion,
    });

    if (decision.tipo === 'RECHAZO') {
      // Como la tarjeta del escaneo (criterio 4): la sesión que elige `elegirSesion` y la asistencia de esa sesión.
      const elegida = elegirSesion(sesionesDelDia, hoy, ahora);
      const deLaSesion = asistenciaDeLaSesionElegida(asistenciasDelDia, elegida) ?? asistidaAEstaHora;
      const delDia = decision.codigo === 'ASISTENCIA_YA_REGISTRADA' ? (aLaHoraDeC ?? deLaSesion) : deLaSesion;
      return {
        tipo: 'RECHAZO',
        alumno,
        codigo: decision.codigo,
        claseDeHoy: elegida ? { horaInicio: elegida.hora_inicio, horaFin: elegida.hora_fin } : null,
        asistenciaDeHoy: delDia
          ? { horaLlegada: horaEnLima(delDia.llegada_en), estadoLlegada: delDia.estado_llegada, metodo: delDia.metodo }
          : null,
        clases: matricula ? contar(matricula.clases_usadas, matricula.clases_totales) : null,
      };
    }
    this.lanzarSiNoRegistra(decision, clase, cierreDeC);
    if (decision.tipo !== 'REGISTRAR' || matricula === null)
      throw new Error('Una autorización se registra con la matrícula del día.');

    // 9. Registrar: la fila, el descuento, la falta cubierta y la auditoría, en la misma transacción.
    const metodo = identidad.tipo === 'QR' ? 'QR' : 'MANUAL';
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                               registrado_por, registro_posterior, motivo, clave_idempotencia, tipo)
      VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${matricula.id}::uuid, ${clase.id}::uuid, ${clase.nivel}::nivel_natacion, ${clase.horaInicio}::time(0),
              ${hoy}::date, ${ahora}::timestamptz,
              ${ahora}::timestamptz, ${metodo}::metodo_asistencia, ${decision.estadoLlegada}::estado_llegada, ${actor.id}::uuid,
              false, NULL, ${clave}::uuid, 'FUERA_HORARIO'::tipo_asistencia)
      RETURNING id::text AS id`;
    const asistenciaId = filas[0]?.id;
    if (asistenciaId === undefined) throw new Error('El INSERT de la asistencia no devolvió la fila.');
    const descontadas = await tx.cliente.$queryRaw<{ clases_usadas: number; clases_totales: number }[]>`
      UPDATE matriculas SET clases_usadas = clases_usadas + 1, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matricula.id}::uuid
       RETURNING clases_usadas::int AS clases_usadas, clases_totales::int AS clases_totales`;
    const despues = descontadas[0];
    if (!despues) throw new Error('El UPDATE del descuento no devolvió la fila.');
    const faltasCubiertas = await cubrirLaFaltaDeSuClase(tx, {
      asistenciaId,
      alumnoId: alumno.id,
      matriculaId: matricula.id,
      hoy,
      diaIso,
      ahora,
    });
    // 045a (criterio 16): con la última clase del plan, las extras que aún no terminan se quitan y liberan su lugar.
    if (despues.clases_usadas >= despues.clases_totales) {
      await quitarExtrasAlCompletar(tx, {
        matriculaId: matricula.id,
        alumnoId: alumno.id,
        actorId: actor.id,
        ahora,
        ip,
      });
    }
    const nivelDistinto = clase.nivel !== alumno.nivel;
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA',
      entidad: 'asistencia',
      entidadId: asistenciaId,
      motivo,
      datosDespues: {
        alumnoId: alumno.id,
        claseId: clase.id,
        fecha: hoy,
        horaLlegada: horaEnLima(ahora),
        estadoLlegada: decision.estadoLlegada,
        metodo,
        nivelDistinto,
        motivo,
        faltasCubiertas,
      },
      ip,
    });
    const autorizadoPor = await leerNombresDelUsuario(tx, actor.id);
    if (!autorizadoPor) throw new Error('El usuario que autoriza no tiene fila.');

    return {
      tipo: 'REGISTRO',
      alumno,
      creado: true,
      asistencia: {
        id: asistenciaId,
        fecha: hoy,
        horaLlegada: horaEnLima(ahora),
        llegadaEn: ahora.toISOString(),
        estadoLlegada: decision.estadoLlegada,
        metodo,
        registroPosterior: false,
      },
      clase: {
        id: clase.id,
        nivel: clase.nivel,
        diaSemana: clase.diaSemana as ResultadoAsistencia['clase']['diaSemana'],
        horaInicio: clase.horaInicio,
        horaFin: clase.horaFin,
      },
      clases: contar(despues.clases_usadas, despues.clases_totales),
      autorizadoPor,
      nivelDistinto,
    };
  }

  /** Los rechazos de los pasos f a i: se lanzan dentro de la transacción (no llevan foto ni `rechazoAsistenciaSchema`). Con `REGISTRAR` no hace nada. */
  private lanzarSiNoRegistra(
    decision: Exclude<DecisionDeAutorizacion, { tipo: 'RECHAZO' }>,
    clase: { diaSemana: number; horaInicio: string },
    cierre: Parameters<typeof horarioCerrado>[0] | undefined,
  ): void {
    switch (decision.tipo) {
      case 'EN_SU_HORARIO':
        throw enSuHorario(decision.sesion);
      case 'CLASE_NO_EN_CURSO':
        throw claseNoEnCurso(decision.motivo);
      case 'HORARIO_CERRADO':
        if (cierre === undefined) throw new Error('Una clase cerrada tiene su cierre.');
        throw horarioCerrado(cierre);
      case 'SIN_CUPO':
        throw sinCupoEnHoras([clase]);
      case 'REGISTRAR':
        return;
    }
  }

  /** El alumno con `FOR SHARE`, o el 404 que corresponde a la vía: `QR_NO_RECONOCIDO` por QR y `NO_ENCONTRADO` por id (criterio 3). */
  private async bloquearAlumno(
    tx: TransaccionAcademia,
    identidad: IdentidadDeLaAutorizacion,
    token: string | null,
  ): Promise<FilaDelAlumno> {
    if (identidad.tipo === 'QR') {
      const alumno = token === null ? null : await bloquearAlumnoPorToken(tx, token);
      if (!alumno) throw qrNoReconocido();
      return alumno;
    }
    // Un id que no es UUID no se consulta: el mismo 404 que uno inexistente, de otra academia o de un cliente.
    const alumno = PATRON_UUID.test(identidad.alumnoId) ? await bloquearAlumnoPorId(tx, identidad.alumnoId) : null;
    if (!alumno) throw alumnoNoEncontrado();
    return alumno;
  }

  /**
   * El reintento con una clave que ya registró una asistencia (criterio 10): la misma autorización (del mismo alumno, de la misma clase, `FUERA_HORARIO` y no posterior) responde la misma asistencia (200, `repetida`) sin descontar,
   * cubrir ni auditar otra vez; cualquier otro uso de la clave es 409 `CLAVE_YA_USADA`, sin datos de la asistencia ajena.
   */
  private async repetir(
    tx: TransaccionAcademia,
    alumno: FilaDelAlumno,
    previa: FilaDeAsistencia,
    claseId: string,
  ): Promise<SalidaDeLaTransaccion> {
    if (
      previa.tipo !== 'FUERA_HORARIO' ||
      previa.registro_posterior ||
      previa.alumno_id !== alumno.id ||
      previa.clase_id !== claseId ||
      previa.matricula_id === null
    ) {
      throw claveYaUsada();
    }
    const clase = await leerClase(tx, claseId);
    const matricula = await leerClasesDeLaMatricula(tx, previa.matricula_id);
    const autorizadoPor = await leerQuienRegistro(tx, previa.id);
    if (!clase || !matricula || !autorizadoPor)
      throw new Error('La asistencia guardada no tiene su clase, su matrícula o quien la registró.');
    return {
      tipo: 'REGISTRO',
      alumno,
      creado: false,
      asistencia: {
        id: previa.id,
        fecha: previa.fecha,
        horaLlegada: horaEnLima(previa.llegada_en),
        llegadaEn: previa.llegada_en.toISOString(),
        estadoLlegada: previa.estado_llegada,
        metodo: previa.metodo,
        registroPosterior: false,
      },
      clase: datosDeLaClase(clase),
      clases: contar(matricula.clases_usadas, matricula.clases_totales),
      autorizadoPor,
      nivelDistinto: clase.nivel !== alumno.nivel,
    };
  }

  /** Fuera de la transacción: la foto del alumno (con la academia de la sesión) y el 201, el 200 o el 409 con los `detalles` de `rechazoAsistenciaSchema`. */
  private async responder(academiaId: string, salida: SalidaDeLaTransaccion): Promise<ResultadoDeLaAutorizacion> {
    const foto = await leerFotoComoData(this.almacen, this.registro, academiaId, salida.alumno.foto_clave);
    const alumno = {
      id: salida.alumno.id,
      nombres: salida.alumno.nombres,
      apellidos: salida.alumno.apellidos,
      nivel: salida.alumno.nivel,
      foto,
    };
    if (salida.tipo === 'RECHAZO') {
      const detalles = rechazoAsistenciaSchema.parse({
        alerta: CODIGOS_RECHAZO_ASISTENCIA[salida.codigo],
        alumno,
        claseDeHoy: salida.claseDeHoy,
        asistenciaDeHoy: salida.asistenciaDeHoy,
        clases: salida.clases,
      });
      throw rechazoDeAsistencia(salida.codigo, detalles);
    }
    const resultado = resultadoAsistenciaSchema.parse({
      asistencia: salida.asistencia,
      alumno,
      clase: salida.clase,
      clases: salida.clases,
      repetida: !salida.creado,
      fueraDeHorario: { autorizadoPor: salida.autorizadoPor, nivelDistinto: salida.nivelDistinto },
    });
    return { resultado, creado: salida.creado };
  }
}
