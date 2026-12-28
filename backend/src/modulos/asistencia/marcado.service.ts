import { Inject, Injectable } from '@nestjs/common';
import {
  CODIGOS_RECHAZO_ASISTENCIA,
  type CodigoRechazoAsistencia,
  type MetodoAsistencia,
  rechazoAsistenciaSchema,
  type RecuperablesDelEscaneo,
  type ResultadoAsistencia,
  resultadoAsistenciaSchema,
  tokenDelContenidoQr,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, horaEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import {
  BaseDatos,
  codigoDeErrorDeBase,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado, leerFotoComoData } from '../alumnos';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearCierresCompartido, leerCierresVigentesDelDia, ocurrenciaCerrada } from '../cierres';
import { bloquearHorasParaCupo } from '../clases';
import { leerConfiguracion } from '../configuracion/lectura';
import { contarOcupacionDeLaHoraElDia } from '../matriculas';
import { contarApartadas, resumenParaElEscaneo } from '../recuperables';
import { quitarExtrasAlCompletar } from '../recuperables/quitar-extras';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import {
  asistenciaDeGrupoEn,
  asistenciaDeLaSesionElegida,
  autorizadaSinSesionPorVenir,
  elegirSesion,
  soloRecuperableConPlanCompleto,
} from './dominio/sesiones';
import { decidirMarcado, decidirPosterior } from './dominio/validaciones';
import { diaIsoEnLima, instanteEnLima } from './dominio/ventana';
import { claveYaUsada, qrNoReconocido, rechazoDeAsistencia } from './errores';
import {
  bloquearAgendadasDelDia,
  bloquearAlumnoPorId,
  bloquearAlumnoPorToken,
  bloquearClasesDeLaMatricula,
  bloquearFaltasDelDia,
  bloquearHabilitacionesDeLasAgendadas,
  bloquearMatriculaDelDia,
  bloquearMatriculasConOrigen,
  cubreElDia,
  type DatosDeLaAgendada,
  esAsistenciaDeUnaExtra,
  type FilaDeAsistencia,
  type FilaDeClase,
  type FilaDelAlumno,
  hayPagoEnVerificacion,
  leerAgendadaDeLaAsistencia,
  leerAgendadasDelDia,
  leerAsistenciaPorClave,
  leerAsistenciasDelDia,
  leerClase,
  leerClasesDeLaMatricula,
  leerRecuperacionDeLaAsistencia,
  leerSesionesDelDia,
  type SesionDelDia,
} from './lectura';
import {
  type HoraConPermiso,
  leerHorasConPermiso,
  leerPermisoDelMes,
  leerUsoDelPermisoDeLaAsistencia,
  type PermisoDelMes,
  permisoVigente,
  yaOcupaLaHora,
} from './sin-pago';

/** El permiso de este mes y, si es vigente, las horas que se tomaron con él (043b). */
interface PermisoTomado {
  readonly mes: { readonly anio: number; readonly mes: number };
  readonly permiso: PermisoDelMes;
  /** El cupo de las horas de su horario de hoy, leído con bloqueo; vacío sin permiso vigente. */
  readonly cupos: ReadonlyMap<string, number>;
  /** Las clases de esas horas, para tomarlas con `FOR KEY SHARE`. */
  readonly claseIds: readonly string[];
}

/**
 * De dónde sale el alumno y qué se registra: el contenido del QR (el token sale solo de él), el id de la búsqueda (criterios 2 y 5) o, en el registro
 * posterior de la 009b (criterio 28), el id del alumno con el día que se corrige, la hora a la que llegó y el motivo.
 */
export type EntradaDeMarcado =
  | { readonly tipo: 'QR'; readonly contenido: string }
  | { readonly tipo: 'MANUAL'; readonly alumnoId: string }
  | {
      readonly tipo: 'POSTERIOR';
      readonly alumnoId: string;
      readonly fecha: string;
      readonly horaLlegada: string;
      readonly motivo: string;
    };

/** Lo que responde el marcado: el resultado y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface ResultadoDelMarcado {
  readonly resultado: ResultadoAsistencia;
  readonly creado: boolean;
}

/**
 * Las restricciones únicas que, al chocar, indican que otra transacción llegó antes: se vuelve a decidir con lo que ya se confirmó. `asistencias_una_por_recuperacion_key` (criterio 41, D-33) es la de la
 * recuperación, igual que `asistencias_una_por_hora_key` lo es de la hora (045a): las dos significan «esta sesión ya tiene su asistencia».
 */
const RESTRICCION_POR_HORA = 'asistencias_una_por_hora_key';
const RESTRICCION_UNA_POR_RECUPERACION = 'asistencias_una_por_recuperacion_key';
/** 018b: la agendada ya tiene su asistencia (una asistencia por agendada): lo mismo que `asistencias_una_por_recuperacion_key`. */
const RESTRICCION_UNA_POR_AGENDADA = 'recuperaciones_agendadas_una_asistencia_key';
const RESTRICCION_CLAVE = 'asistencias_academia_id_clave_idempotencia_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;
/** El SQLSTATE de una violación de un `CHECK` (o de un trigger que lanza `check_violation`): `clases_recuperables_cantidad` o `clases_recuperables_coherente` en el `UPDATE` de `usadas` (018b, DT-28). */
const VIOLACION_DE_VERIFICACION = '23514';

/**
 * La base cortó el descuento de una habilitación (`usadas` pasaría de `cantidad`): la defensa del criterio 43 (DT-28). Se lanza dentro de la transacción para que se revierta, y `marcar` la traduce al 409
 * `SIN_CLASES_RESTANTES` después del `ROLLBACK`, nunca a 500. Nunca sale de este archivo.
 */
class UnidadesDeLaHabilitacionAgotadas extends Error {
  constructor(options?: ErrorOptions) {
    super('La habilitación no tiene unidades para descontar.', options);
    this.name = 'UnidadesDeLaHabilitacionAgotadas';
  }
}

export interface ClasesDeLaMatricula {
  usadas: number;
  totales: number;
  restantes: number;
}

type SalidaDeLaTransaccion =
  | {
      readonly tipo: 'REGISTRO';
      readonly alumno: FilaDelAlumno;
      readonly creado: boolean;
      readonly asistencia: ResultadoAsistencia['asistencia'];
      readonly clase: ResultadoAsistencia['clase'];
      readonly clases: ClasesDeLaMatricula;
      /** Solo en una recuperación (017b, criterio 29). */
      readonly recuperacion?: ResultadoAsistencia['recuperacion'];
      /** Solo si el alumno tiene clases recuperables disponibles (018a, criterio 12). */
      readonly recuperables?: RecuperablesDelEscaneo;
      /** Solo en la asistencia de una recuperación agendada (018b, criterio 28). */
      readonly recuperacionAgendada?: NonNullable<ResultadoAsistencia['recuperacionAgendada']>;
      /** Solo en una asistencia sin pago (043b, criterio 25): las clases del permiso. */
      readonly sinPago?: NonNullable<ResultadoAsistencia['sinPago']>;
      /** Solo en la asistencia de una clase extra (045a). */
      readonly claseExtra?: true;
      /** Solo en el 201 del marcado, si otra sesión suya empieza al terminar esta y le quedan clases (045a, criterio 13). */
      readonly siguienteClase?: NonNullable<ResultadoAsistencia['siguienteClase']>;
    }
  | {
      readonly tipo: 'RECHAZO';
      readonly alumno: FilaDelAlumno;
      readonly codigo: CodigoRechazoAsistencia;
      readonly claseDeHoy: { horaInicio: string; horaFin: string } | null;
      readonly asistenciaDeHoy: {
        horaLlegada: string;
        estadoLlegada: 'PUNTUAL' | 'TARDE';
        metodo: MetodoAsistencia;
      } | null;
      readonly clases: ClasesDeLaMatricula | null;
      /** Solo si el alumno tiene clases recuperables disponibles (018a, criterio 12). */
      readonly recuperables?: RecuperablesDelEscaneo;
      /** La sesión elegida es una recuperación agendada (018b): el mensaje de `SIN_CLASES_RESTANTES` habla de las recuperables. */
      readonly sesionAgendada: boolean;
      /** Solo si el permiso del mes está agotado o retirado y el rechazo es el de la mensualidad (043b, criterio 28). */
      readonly permisoSinPago?: { usadas: number; tope: number };
    };

/**
 * El marcado de asistencia por QR y manual (spec 009a, criterios 2 a 18; HU-14, HU-15, RN-14 a RN-16, D-11, D-16). La academia sale siempre de la
 * sesión. Un solo caso de uso, en una sola transacción de la academia y en este orden (criterio 14):
 *
 * 1. `bloquearActorVigente` (401 antes que cualquier 404 o 409) y el consultivo compartido de los cierres (017a, DT-16): ningún cierre se registra ni se anula mientras se decide.
 * 2. El alumno con `FOR SHARE`, por token (solo `tokenDelContenidoQr` y `(academia, qr_token)`; DT-4) o por id: sin fila, 404.
 * 3. La clave de idempotencia: ya usada por el mismo alumno, 200 con la misma asistencia; por otro, 409 `CLAVE_YA_USADA`.
 * 4. La matrícula del día con `FOR UPDATE` (DT-5), el punto de orden del descuento y de «una por hora». Con ella tomada se vuelve a mirar la clave:
 *    dos peticiones con la misma clave esperaron aquí y la segunda debe responder 200, no 409 (criterio 13).
 * 5. «Ahora» (después de todos los bloqueos, DT-16), la tolerancia de la academia (`leerConfiguracion(tx)`), la asistencia de hoy, el pago en
 *    verificación y la clase del día; `decidirMarcado` (puro) elige el código del criterio 7 o «registrar».
 * 6. Si registra: `INSERT` de la asistencia y `UPDATE` de `clases_usadas`. La asistencia no mueve cupo: nunca se toma `clases` con `FOR UPDATE` ni `FOR SHARE`.
 *
 * Desde la 009b (criterio 37, DT-22), entre la matrícula y «ahora» se toman las clases de la matrícula con `FOR KEY SHARE` (el mismo modo de la llave
 * foránea del `INSERT`): una espera detrás de un cobro, una cancelación o una inscripción que cruza el fin de la clase responde `FUERA_DE_HORARIO` y no
 * registra con la hora de antes. El registro posterior (criterio 28, D-16) usa el mismo caso de uso con la fecha D en lugar de hoy, y toma además la
 * falta de esa clase y fecha con `FOR UPDATE`, que cubre con su asistencia; sí audita (`ASISTENCIA_POSTERIOR_REGISTRADA`, criterio 29). La clave de
 * idempotencia solo repite un registro del mismo alumno **y** del mismo tipo (marcado o posterior, criterio 36).
 *
 * Desde la 045a, una clase extra es una sesión más (su fila es una agendada con la matrícula del mes): entra por el camino de la mensualidad, registra `RECUPERACION` con la matrícula de M, descuenta de ella y, si
 * con eso se completa el plan, quita en la misma transacción las extras que aún no terminan. Hay una asistencia por hora, no una por día.
 *
 * La transacción devuelve un valor (registro o rechazo) y no lanza el rechazo: la foto se lee **después** de cerrarla (DT-11) y recién entonces se
 * arma el 201, el 200 o el 409 con `detalles`. Un choque de unicidad (`asistencias_una_por_hora_key` o la clave) se resuelve con el nombre de la
 * restricción, después del `ROLLBACK`, volviendo a decidir con lo que la otra transacción confirmó. No audita: la fila ya dice quién, cuándo y
 * cómo (criterio 18); el posterior sí. Nunca se escribe en el registro técnico el contenido del QR, el token ni el DNI (criterio 17).
 *
 * Desde la 043b (criterios 25 a 29), sin matrícula del día y con un permiso de M para asistir sin pagar, después de la matrícula y de las agendadas se toman el permiso `FOR UPDATE`, las filas de cupo de
 * las horas de su horario de siempre y sus clases, y solo entonces se lee «ahora»; la clave se vuelve a mirar tras el permiso. Con el permiso vigente la sesión es la de su horario, la piscina tiene que
 * tener lugar ese día (`HORA_LLENA`) y la fila es `SIN_PAGO`, sin matrícula. Con matrícula del día nada de esto ocurre: el marcado normal hace las mismas sentencias de antes.
 *
 * Desde la 018a (criterio 14), un escaneo que no es posterior (registro o rechazo) lleva `recuperables` (lectura de solo lectura con «hoy» de Lima, tomada después de «ahora»): no decide nada ni
 * cambia el resultado, solo informa las clases recuperables vigentes del alumno.
 */
@Injectable()
export class MarcadoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
    private readonly auditoria: AuditoriaService,
  ) {
    this.registro.setContext(MarcadoService.name);
  }

  async marcar(
    sesion: SesionVerificada,
    entrada: EntradaDeMarcado,
    claveIdempotencia: string,
    ip: string | null,
  ): Promise<ResultadoDelMarcado> {
    const actor = actorDeSesion(sesion);
    const clave = claveIdempotencia.toLowerCase();
    // Antes de la transacción solo se saca el token; un contenido sin la forma responde 404 dentro de ella, después de `bloquearActorVigente`.
    const token = entrada.tipo === 'QR' ? tokenDelContenidoQr(entrada.contenido) : null;

    let salida: SalidaDeLaTransaccion | undefined;
    for (let intento = 1; salida === undefined; intento++) {
      try {
        salida = await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.decidirYRegistrar(tx, actor, entrada, token, clave, ip),
        );
      } catch (error) {
        // 018b (criterio 43, DT-28): el 23514 del descuento de la habilitación. La segunda vuelta decide con lo confirmado y responde la defensa con sus `detalles`; si aun así llega, el mismo 409 sin ellos.
        if (error instanceof UnidadesDeLaHabilitacionAgotadas) {
          if (intento < INTENTOS_ANTE_UNA_CARRERA) continue;
          throw rechazoDeAsistencia('SIN_CLASES_RESTANTES', undefined, true);
        }
        const restriccion = restriccionDeUnicidadViolada(error);
        const yaTieneLaSesion =
          restriccion === RESTRICCION_POR_HORA ||
          restriccion === RESTRICCION_UNA_POR_RECUPERACION ||
          restriccion === RESTRICCION_UNA_POR_AGENDADA;
        const reintentable = yaTieneLaSesion || restriccion === RESTRICCION_CLAVE;
        if (reintentable && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (yaTieneLaSesion) throw rechazoDeAsistencia('ASISTENCIA_YA_REGISTRADA');
        if (restriccion === RESTRICCION_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
    return this.responder(actor.academiaId, salida);
  }

  private async decidirYRegistrar(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    entrada: EntradaDeMarcado,
    token: string | null,
    clave: string,
    ip: string | null,
  ): Promise<SalidaDeLaTransaccion> {
    const posterior = entrada.tipo === 'POSTERIOR';

    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409 (criterio 6).
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 1b. El consultivo compartido de los cierres (017a, criterio 16, DT-16): antes de cualquier otra fila. Un cierre que se está registrando o anulando se espera aquí y se ve confirmado después.
    await bloquearCierresCompartido(tx);

    // 2. El alumno, con `FOR SHARE` (criterio 14).
    const alumno = await this.bloquearAlumno(tx, entrada, token);

    // 3. La clave ya usada (fila c del criterio 7): del mismo alumno y del mismo tipo de registro, 200; si no, 409 (criterio 36).
    const previa = await leerAsistenciaPorClave(tx, clave);
    if (previa) return this.repetir(tx, alumno, previa, posterior);

    // 4. La matrícula del día, con `FOR UPDATE`. El día se elige con un «ahora» provisional (o es la fecha del posterior); el definitivo se lee después. Con recuperaciones agendadas ese día (018b, criterio 28)
    // se toman en una sola sentencia la matrícula del día y las matrículas de origen, y después las habilitaciones y las agendadas (DT-8).
    const diaProvisional = entrada.tipo === 'POSTERIOR' ? entrada.fecha : hoyEnLima(this.reloj.ahora());
    const agendadasDelDia = await leerAgendadasDelDia(tx, alumno.id, diaProvisional);
    const hayAgendadas = agendadasDelDia.length > 0;
    const bloqueada = hayAgendadas
      ? await bloquearMatriculasConOrigen(tx, alumno.id, diaProvisional, [
          ...new Set(agendadasDelDia.map((agendada) => agendada.matricula_origen_id)),
        ])
      : await bloquearMatriculaDelDia(tx, alumno.id, diaProvisional);
    if (bloqueada || hayAgendadas) {
      // Quien esperaba esta matrícula pudo ser una petición con la misma clave: lo que confirmó ya se ve (lectura comprometida).
      const confirmada = await leerAsistenciaPorClave(tx, clave);
      if (confirmada) return this.repetir(tx, alumno, confirmada, posterior);
      if (hayAgendadas) {
        // Las extras no tienen habilitación (045a): sin ninguna, no se toma nada.
        const habilitaciones = [...new Set(agendadasDelDia.flatMap((agendada) => agendada.habilitacion_id ?? []))];
        if (habilitaciones.length > 0) await bloquearHabilitacionesDeLasAgendadas(tx, habilitaciones);
        await bloquearAgendadasDelDia(tx, alumno.id, diaProvisional);
      }
    }
    // 4b. Sin matrícula del día, el permiso para asistir sin pagar y la hora de su horario (043b): después de las agendadas y antes de las clases.
    const tomado = !posterior && bloqueada === null ? await this.tomarElPermiso(tx, alumno, diaProvisional) : null;
    if (tomado) {
      // Otra lectura con la misma clave pudo estar esperando este permiso: lo que confirmó ya se ve.
      const confirmada = await leerAsistenciaPorClave(tx, clave);
      if (confirmada) return this.repetir(tx, alumno, confirmada, posterior);
    }
    if (bloqueada || hayAgendadas || (tomado && tomado.claseIds.length > 0)) {
      // Las clases de la matrícula, de las agendadas y del permiso con `FOR KEY SHARE`, antes de leer «ahora»: el `INSERT` ya no espera ninguna fila después de la hora (criterio 37).
      await bloquearClasesDeLaMatricula(tx, bloqueada?.id ?? null, [
        ...new Set([...agendadasDelDia.map((agendada) => agendada.clase_id), ...(tomado?.claseIds ?? [])]),
      ]);
      // La falta de esa clase y fecha, para cubrirla (criterio 28).
      if (entrada.tipo === 'POSTERIOR') await bloquearFaltasDelDia(tx, alumno.id, entrada.fecha);
    }

    // 5. «Ahora», después de todos los bloqueos (DT-16): si el día cambió durante la espera, la matrícula bloqueada ya no es la del día.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const dia = entrada.tipo === 'POSTERIOR' ? entrada.fecha : hoy;
    // 018a (criterio 12): lo que muestra el escaneo de las clases recuperables del alumno, leído después de «ahora» y sin tomar bloqueos; no cambia ningún código ni el orden de las validaciones.
    const recuperables = posterior ? null : await resumenParaElEscaneo(tx, alumno.id, ahora);
    const matricula = bloqueada && cubreElDia(bloqueada, dia) ? bloqueada : null;
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const asistenciasDelDia = await leerAsistenciasDelDia(tx, alumno.id, dia);
    const pagoEnVerificacion = !posterior && matricula === null && (await hayPagoEnVerificacion(tx, alumno.id, dia));
    // El permiso vale si es del mes de «ahora» (043b): si el mes cambió mientras esperaba, no hay permiso tomado de ese mes.
    const delMes = tomado !== null && esDelMes(tomado.mes, ahora) && matricula === null ? tomado : null;
    const conPermisoVigente = delMes !== null && permisoVigente(delMes.permiso);
    const instanteDeLaSesion = entrada.tipo === 'POSTERIOR' ? instanteEnLima(dia, entrada.horaLlegada) : ahora;
    const sesionesDeLaMensualidad = await leerSesionesDelDia(tx, {
      alumnoId: alumno.id,
      matriculaId: matricula?.id ?? null,
      dia,
      diaIso: diaIsoEnLima(dia),
      instante: instanteDeLaSesion,
    });
    // 045a: una extra es de la mensualidad de su matrícula: con otra matrícula del día no cuenta, y quien asiste con permiso sin pagar no tiene extras.
    const conSusExtras = sesionesDeLaMensualidad.filter(
      (sesion) =>
        sesion.extra === undefined ||
        (matricula === null ? !conPermisoVigente : sesion.extra.matricula_id === matricula.id),
    );
    const sesionesDelDia = conPermisoVigente
      ? await conSesionesDelPermiso(tx, conSusExtras, alumno, delMes.mes, diaIsoEnLima(dia))
      : conSusExtras;
    // 017b (criterio 29, DT-17): la sesión del día cuya ventana contiene «ahora» (el marcado) o la hora de llegada (el posterior); si ninguna, la primera. Con dos a la misma hora, la clase normal (P-1).
    // 045 (criterio 14, O1 y O2): con el plan completo, sobre la matrícula ya bloqueada, la recuperable va antes que la recuperación de cierre y la clase normal de su misma hora.
    const planCompleto = matricula !== null && matricula.clases_usadas >= matricula.clases_totales;
    const clase = elegirSesion(soloRecuperableConPlanCompleto(sesionesDelDia, planCompleto), dia, instanteDeLaSesion);
    // Criterio 41 (D-33; 045a, criterios 11 y 12): la validación `e` mira la asistencia de la hora de **esa** sesión, no cualquiera del día.
    // 038a (criterio 13 b): con una asistencia de grupo a esa hora, otra marca no descuenta, aunque sea de otra clase o de una sesión que ya no está en su horario.
    const asistenciaDelDia =
      asistenciaDeLaSesionElegida(asistenciasDelDia, clase) ??
      asistenciaDeGrupoEn(asistenciasDelDia, dia, instanteDeLaSesion) ??
      autorizadaSinSesionPorVenir(asistenciasDelDia, sesionesDelDia, dia, instanteDeLaSesion);
    const datosDeLaMatricula = matricula
      ? {
          clasesTotales: matricula.clases_totales,
          clasesUsadas: matricula.clases_usadas,
          creadaEn: matricula.creado_en,
        }
      : null;
    // Los cierres vigentes de ese día, leídos después de tomar el compartido y de «ahora» (criterio 13): la ocurrencia de la clase del día cae en alguno.
    // Una recuperación nunca está cerrada: no se asigna sobre una franja cerrada y un cierre no la cruza (criterios 7 y 26).
    const claseCerrada =
      clase !== null &&
      (clase.tipo === 'NORMAL' || clase.tipo === 'AGENDADA') &&
      ocurrenciaCerrada(dia, clase.hora_inicio, clase.hora_fin, await leerCierresVigentesDelDia(tx, dia));
    const extra = clase?.extra ?? null;
    const claseDelRechazo = clase ? { horaInicio: clase.hora_inicio, horaFin: clase.hora_fin } : null;
    // Para decidir, la clase suma cuándo entró a la matrícula (010c, criterio 38); la respuesta no la lleva.
    const claseParaDecidir = clase
      ? { horaInicio: clase.hora_inicio, horaFin: clase.hora_fin, agregadaEn: clase.agregada_en ?? null }
      : null;

    // 018b (criterios 28 y 30): con una agendada no se mira la mensualidad; en el posterior, `SIN_CLASES_RESTANTES` mira las unidades de la habilitación (sin contar la agendada de esta sesión).
    const agendada = clase?.tipo === 'AGENDADA' ? (clase.agendada ?? null) : null;
    // 043b (criterio 27): la piscina cuenta su hora ese día; quien ya la ocupa con su matrícula en verificación no pide otro lugar.
    const horaLlena =
      clase?.conPermiso === true && delMes !== null
        ? await this.laHoraEstaLlena(tx, alumno.id, delMes, clase.hora_inicio, dia, ahora)
        : false;
    const sesionAgendadaDelPosterior =
      agendada === null
        ? undefined
        : {
            cantidad: agendada.cantidad,
            usadas: agendada.usadas,
            apartadas: await contarApartadas(tx, agendada.habilitacion_id, ahora, agendada.id),
          };
    const decision =
      entrada.tipo === 'POSTERIOR'
        ? decidirPosterior({
            ahora,
            hoy,
            fecha: entrada.fecha,
            horaLlegada: entrada.horaLlegada,
            toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
            alumnoInactivo: alumno.estado === 'INACTIVO',
            yaTieneAsistencia: asistenciaDelDia !== null,
            matricula: datosDeLaMatricula,
            clase: claseParaDecidir,
            claseCerrada,
            claseExtra: extra !== null,
            ...(sesionAgendadaDelPosterior === undefined ? {} : { sesionAgendada: sesionAgendadaDelPosterior }),
          })
        : decidirMarcado({
            ahora,
            hoy,
            toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
            alumnoInactivo: alumno.estado === 'INACTIVO',
            yaMarcoHoy: asistenciaDelDia !== null,
            matricula: datosDeLaMatricula,
            pagoEnVerificacion,
            claseDeHoy: claseParaDecidir,
            claseCerrada,
            sesionAgendada: agendada !== null,
            claseExtra: extra !== null,
            // Defensa del criterio 43 (DT-28): sin unidades en la habilitación, 409 `SIN_CLASES_RESTANTES` al final de las validaciones.
            agendadaSinUnidades: agendada !== null && agendada.usadas >= agendada.cantidad,
            permisoVigente: conPermisoVigente,
            horaLlena,
          });

    if (decision.tipo === 'RECHAZO') {
      return {
        tipo: 'RECHAZO',
        alumno,
        codigo: decision.codigo,
        claseDeHoy: claseDelRechazo,
        asistenciaDeHoy: asistenciaDelDia
          ? {
              horaLlegada: horaEnLima(asistenciaDelDia.llegada_en),
              estadoLlegada: asistenciaDelDia.estado_llegada,
              metodo: asistenciaDelDia.metodo,
            }
          : null,
        clases: matricula ? contar(matricula.clases_usadas, matricula.clases_totales) : null,
        ...(recuperables === null ? {} : { recuperables }),
        sesionAgendada: agendada !== null,
        // Con el permiso agotado o retirado, el código es el de la mensualidad y la pantalla dice cuántas clases usó (043b, criterio 28).
        ...(delMes !== null &&
        !delMes.permiso.mesPagado &&
        (decision.codigo === 'MENSUALIDAD_NO_VIGENTE' || decision.codigo === 'PAGO_EN_VERIFICACION')
          ? { permisoSinPago: { usadas: delMes.permiso.usadas, tope: delMes.permiso.tope } }
          : {}),
      };
    }

    // 6. Registrar: la fila y el descuento, en la misma transacción. Con una agendada (018b, criterio 28) la fila es `RECUPERACION` con la matrícula de origen y el descuento es de la habilitación, no del plan.
    const metodo = entrada.tipo === 'QR' ? 'QR' : 'MANUAL';
    // 043b: la fila sin pago, su detalle y una clase más del permiso, en la misma transacción; ni matrícula, ni pago, ni caja.
    if (clase?.conPermiso === true && delMes !== null) {
      const registrada = await this.registrarSinPago(tx, {
        alumno,
        permisoId: delMes.permiso.id,
        clase,
        dia,
        ahora,
        metodo,
        estadoLlegada: decision.estadoLlegada,
        actorId: actor.id,
        clave,
        ...(recuperables === null ? {} : { recuperables }),
      });
      if (registrada.tipo !== 'REGISTRO') return registrada;
      const siguiente = await this.siguienteClase(tx, sesionesDelDia, clase, dia, registrada.clases.restantes);
      return { ...registrada, ...(siguiente === null ? {} : { siguienteClase: siguiente }) };
    }
    if (clase === null || (agendada === null && matricula === null))
      throw new Error('Una asistencia se registra con la matrícula y la clase del día.');
    const llegadaEn: Date = decision.llegadaEn ?? ahora;
    const motivo = entrada.tipo === 'POSTERIOR' ? entrada.motivo : null;
    const matriculaDeLaFila = agendada === null ? (matricula?.id ?? '') : agendada.matricula_origen_id;
    // El nivel y la hora de la sesión se copian en la fila (038a, criterio 6): los de la clase, los del horario sin clase o la hora de la recuperación.
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                               registrado_por, registro_posterior, motivo, clave_idempotencia, tipo)
      VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${matriculaDeLaFila}::uuid, ${clase.id}::uuid, ${clase.nivel}::nivel_natacion, ${clase.hora_inicio}::time(0),
              ${dia}::date, ${llegadaEn}::timestamptz,
              ${ahora}::timestamptz, ${metodo}::metodo_asistencia, ${decision.estadoLlegada}::estado_llegada, ${actor.id}::uuid,
              ${posterior}::boolean, ${motivo}::text, ${clave}::uuid, ${agendada !== null || extra !== null ? 'RECUPERACION' : clase.tipo}::tipo_asistencia)
      RETURNING id::text AS id`;
    const asistenciaId = filas[0]?.id;
    if (asistenciaId === undefined) throw new Error('El INSERT de la asistencia no devolvió la fila.');
    let despues: { clases_usadas: number; clases_totales: number } | undefined;
    // La extra queda con su asistencia (045a); su descuento es el del plan.
    if (extra !== null) {
      await tx.cliente.$executeRaw`
        UPDATE recuperaciones_agendadas SET asistencia_id = ${asistenciaId}::uuid, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${extra.id}::uuid`;
    }
    if (agendada === null) {
      const descontadas = await tx.cliente.$queryRaw<{ clases_usadas: number; clases_totales: number }[]>`
        UPDATE matriculas SET clases_usadas = clases_usadas + 1, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${matriculaDeLaFila}::uuid
         RETURNING clases_usadas::int AS clases_usadas, clases_totales::int AS clases_totales`;
      despues = descontadas[0];
    } else {
      // La agendada queda con su asistencia y la habilitación suma una unidad usada (la unidad ya estaba apartada: `disponibles` no cambia, DT-8).
      await tx.cliente.$executeRaw`
        UPDATE recuperaciones_agendadas SET asistencia_id = ${asistenciaId}::uuid, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${agendada.id}::uuid`;
      try {
        const descontadas = await tx.cliente.$queryRaw<{ clases_usadas: number; clases_totales: number }[]>`
          UPDATE clases_recuperables SET usadas = usadas + 1, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${agendada.habilitacion_id}::uuid
           RETURNING usadas::int AS clases_usadas, cantidad::int AS clases_totales`;
        despues = descontadas[0];
      } catch (error) {
        // Criterio 43 (DT-28): el `CHECK` `clases_recuperables_cantidad` o el trigger de coherencia cortaron el descuento. Es una defensa que la API no alcanza: nunca un 500.
        if (codigoDeErrorDeBase(error) === VIOLACION_DE_VERIFICACION)
          throw new UnidadesDeLaHabilitacionAgotadas({ cause: error });
        throw error;
      }
    }
    if (!despues) throw new Error('El UPDATE del descuento no devolvió la fila.');
    // 045a (criterio 16): con la última clase del plan, las extras que aún no terminan se quitan y liberan su lugar.
    if (agendada === null && despues.clases_usadas >= despues.clases_totales) {
      await quitarExtrasAlCompletar(tx, {
        matriculaId: matriculaDeLaFila,
        alumnoId: alumno.id,
        actorId: actor.id,
        ahora,
        ip,
      });
    }

    if (entrada.tipo === 'POSTERIOR') {
      // Si la tarea ya registró la falta de esa fecha y hora (hay como mucho una), queda cubierta por esta asistencia (criterio 28), también si se registró sin clase y la clase ya existe; la auditoría nace
      // en la misma transacción (criterio 29).
      const cubiertas = await tx.cliente.$queryRaw<{ id: string }[]>`
        UPDATE inasistencias SET asistencia_id = ${asistenciaId}::uuid, cubierta_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND hora_inicio = ${clase.hora_inicio}::time(0)
           AND fecha = ${dia}::date AND asistencia_id IS NULL
         RETURNING id::text AS id`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'ASISTENCIA_POSTERIOR_REGISTRADA',
        entidad: 'asistencia',
        entidadId: asistenciaId,
        motivo: entrada.motivo,
        datosDespues: {
          alumnoId: alumno.id,
          claseId: clase.id,
          fecha: dia,
          horaLlegada: horaEnLima(llegadaEn),
          estadoLlegada: decision.estadoLlegada,
          faltaCubierta: cubiertas.length > 0,
          ...(clase.tipo === 'RECUPERACION' ? { recuperacion: true } : {}),
          ...(agendada === null ? {} : { recuperacionAgendada: true }),
          ...(extra === null ? {} : { claseExtra: true }),
        },
        ip,
      });
    }

    // 045a (criterio 13): solo el 201 del marcado avisa de la clase que empieza al terminar esta. Lo que le queda de la mensualidad, con lo que se acaba de descontar.
    const restantesDelPlan =
      matricula === null ? 0 : matricula.clases_totales - matricula.clases_usadas - (agendada === null ? 1 : 0);
    const siguiente = posterior
      ? null
      : await this.siguienteClase(tx, sesionesDelDia, clase, dia, restantesDelPlan, agendada?.habilitacion_id);

    return {
      tipo: 'REGISTRO',
      alumno,
      creado: true,
      asistencia: {
        id: asistenciaId,
        fecha: dia,
        horaLlegada: horaEnLima(llegadaEn),
        llegadaEn: llegadaEn.toISOString(),
        estadoLlegada: decision.estadoLlegada,
        metodo,
        registroPosterior: posterior,
      },
      clase: datosDeLaClase({ ...clase, hora_inicio: clase.clase_hora_inicio, hora_fin: clase.clase_hora_fin }),
      clases: contar(despues.clases_usadas, despues.clases_totales),
      ...(clase.tipo === 'RECUPERACION' ? { recuperacion: recuperacionDeLaSesion(clase, dia) } : {}),
      ...(agendada === null
        ? recuperables === null
          ? {}
          : { recuperables }
        : { recuperacionAgendada: recuperacionAgendadaDe(agendada) }),
      ...(extra === null ? {} : { claseExtra: true as const }),
      ...(siguiente === null ? {} : { siguienteClase: siguiente }),
    };
  }

  /**
   * La sesión suya que empieza justo al terminar `actual` y que todavía puede marcar (045a, criterio 13; D-16): sin cerrar, incluida en su mensualidad y con clases por usar (las del plan, o las unidades de
   * la habilitación si es una agendada de la 018). `null` si no hay ninguna.
   */
  private async siguienteClase(
    tx: TransaccionAcademia,
    sesiones: readonly SesionDelDia[],
    actual: SesionDelDia,
    dia: string,
    restantesDelPlan: number,
    habilitacionUsada?: string,
  ): Promise<{ horaInicio: string; horaFin: string } | null> {
    const candidatas = sesiones.filter((sesion) => {
      if (sesion.hora_inicio !== actual.hora_fin || (sesion.tipo === 'NORMAL' && !sesion.incluida)) return false;
      if (sesion.agendada === undefined) return restantesDelPlan > 0;
      const usadas = sesion.agendada.usadas + (sesion.agendada.habilitacion_id === habilitacionUsada ? 1 : 0);
      return sesion.agendada.cantidad - usadas > 0;
    });
    if (candidatas.length === 0) return null;
    // Una recuperación de un cierre nunca está cerrada.
    const cierres = await leerCierresVigentesDelDia(tx, dia);
    const abierta = candidatas.find(
      (sesion) =>
        sesion.tipo === 'RECUPERACION' || !ocurrenciaCerrada(dia, sesion.hora_inicio, sesion.hora_fin, cierres),
    );
    return abierta === undefined ? null : { horaInicio: abierta.hora_inicio, horaFin: abierta.hora_fin };
  }

  /**
   * El permiso de M con `FOR UPDATE` y, si es vigente, la hora (o las horas) de su horario de hoy con su cupo bloqueado (043b, criterios 27 y 29). `null` sin permiso del mes o con el mes pagado.
   */
  private async tomarElPermiso(
    tx: TransaccionAcademia,
    alumno: FilaDelAlumno,
    diaProvisional: string,
  ): Promise<PermisoTomado | null> {
    const [anio = 0, mes = 0] = diaProvisional.split('-').map(Number);
    const permiso = await leerPermisoDelMes(tx, alumno.id, { anio, mes }, { bloquear: true });
    if (!permiso || permiso.mesPagado) return null;
    const base = { mes: { anio, mes }, permiso };
    if (!permisoVigente(permiso)) return { ...base, cupos: new Map(), claseIds: [] };
    const horas = await leerHorasConPermiso(tx, {
      alumnoId: alumno.id,
      nivel: alumno.nivel,
      mes: base.mes,
      diaIso: diaIsoEnLima(diaProvisional),
    });
    const cupos = await bloquearHorasParaCupo(
      tx,
      horas.map((hora) => hora.hora_inicio),
    );
    return { ...base, cupos, claseIds: horas.flatMap((hora) => (hora.id === null ? [] : [hora.id])) };
  }

  /** ¿La piscina ya no tiene lugar para él a esa hora ese día? Con su hora bloqueada (043b, criterio 27). */
  private async laHoraEstaLlena(
    tx: TransaccionAcademia,
    alumnoId: string,
    tomado: PermisoTomado,
    horaInicio: string,
    dia: string,
    ahora: Date,
  ): Promise<boolean> {
    const ocupados = await contarOcupacionDeLaHoraElDia(tx, horaInicio, dia, ahora);
    if (ocupados < (tomado.cupos.get(horaInicio) ?? 0)) return false;
    return !(await yaOcupaLaHora(tx, { alumnoId, mes: tomado.mes, diaIso: diaIsoEnLima(dia), horaInicio }, ahora));
  }

  /** La asistencia `SIN_PAGO`, su detalle y el uso del permiso (criterios 22 y 25). El permiso ya está bloqueado. */
  private async registrarSinPago(
    tx: TransaccionAcademia,
    datos: {
      alumno: FilaDelAlumno;
      permisoId: string;
      clase: SesionDelDia;
      dia: string;
      ahora: Date;
      metodo: MetodoAsistencia;
      estadoLlegada: 'PUNTUAL' | 'TARDE';
      actorId: string;
      clave: string;
      recuperables?: RecuperablesDelEscaneo;
    },
  ): Promise<SalidaDeLaTransaccion> {
    const { alumno, permisoId, clase, dia, ahora, metodo, estadoLlegada } = datos;
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO asistencias (academia_id, alumno_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, estado_llegada, registrado_por,
                               clave_idempotencia, tipo)
      VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${clase.id}::uuid, ${clase.nivel}::nivel_natacion, ${clase.hora_inicio}::time(0), ${dia}::date,
              ${ahora}::timestamptz, ${ahora}::timestamptz, ${metodo}::metodo_asistencia, ${estadoLlegada}::estado_llegada, ${datos.actorId}::uuid,
              ${datos.clave}::uuid, 'SIN_PAGO'::tipo_asistencia)
      RETURNING id::text AS id`;
    const asistenciaId = filas[0]?.id;
    if (asistenciaId === undefined) throw new Error('El INSERT de la asistencia no devolvió la fila.');
    await tx.cliente.$executeRaw`
      INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id)
      VALUES (${tx.academiaId}::uuid, ${asistenciaId}::uuid, ${alumno.id}::uuid, ${permisoId}::uuid)`;
    const usados = await tx.cliente.$queryRaw<{ usadas: number; tope: number }[]>`
      UPDATE permisos_sin_pago SET usadas = usadas + 1, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${permisoId}::uuid
       RETURNING usadas::int AS usadas, tope::int AS tope`;
    const uso = usados[0];
    if (!uso) throw new Error('El UPDATE del permiso no devolvió la fila.');
    return {
      tipo: 'REGISTRO',
      alumno,
      creado: true,
      asistencia: {
        id: asistenciaId,
        fecha: dia,
        horaLlegada: horaEnLima(ahora),
        llegadaEn: ahora.toISOString(),
        estadoLlegada,
        metodo,
        registroPosterior: false,
      },
      clase: datosDeLaClase(clase),
      clases: contar(uso.usadas, uso.tope),
      ...(datos.recuperables === undefined ? {} : { recuperables: datos.recuperables }),
      sinPago: uso,
    };
  }

  /** El alumno con `FOR SHARE`, o el 404 que corresponde a la vía: `QR_NO_RECONOCIDO` por QR y `NO_ENCONTRADO` por id (criterios 3 y 5). */
  private async bloquearAlumno(
    tx: TransaccionAcademia,
    entrada: EntradaDeMarcado,
    token: string | null,
  ): Promise<FilaDelAlumno> {
    if (entrada.tipo === 'QR') {
      const alumno = token === null ? null : await bloquearAlumnoPorToken(tx, token);
      if (!alumno) throw qrNoReconocido();
      return alumno;
    }
    // Un id que no es UUID no se consulta: el mismo 404 que uno inexistente, de otra academia o de un cliente.
    const alumno = PATRON_UUID.test(entrada.alumnoId) ? await bloquearAlumnoPorId(tx, entrada.alumnoId) : null;
    if (!alumno) throw alumnoNoEncontrado();
    return alumno;
  }

  /**
   * El reintento con una clave que ya registró una asistencia: de otro alumno, de otro tipo de registro (marcado contra posterior) o de una autorizada en otro horario (020, criterio 24), 409; del mismo alumno
   * y del mismo tipo, el mismo resultado (criterios 13 y 36). Entre QR y manual vale el 200: los dos son marcado.
   */
  private async repetir(
    tx: TransaccionAcademia,
    alumno: FilaDelAlumno,
    previa: FilaDeAsistencia,
    posterior: boolean,
  ): Promise<SalidaDeLaTransaccion> {
    // 020 (criterio 24): la clave de una autorizada en otro horario (`FUERA_HORARIO`) es de la autorización; el marcado, aunque sea del mismo alumno, no la repite.
    if (previa.tipo === 'FUERA_HORARIO') throw claveYaUsada();
    if (previa.alumno_id !== alumno.id || previa.registro_posterior !== posterior) throw claveYaUsada();
    if (previa.tipo === 'SIN_PAGO') return this.repetirSinPago(tx, alumno, previa);
    // La asistencia de una clase particular (016b) no tiene matrícula: su clave es de otro registro.
    if (previa.matricula_id === null) throw claveYaUsada();
    const clase = previa.clase_id === null ? sesionSinClase(previa) : await leerClase(tx, previa.clase_id);
    // Una asistencia de una recuperación agendada (018b): su respuesta lleva las clases de la habilitación y la clave `recuperacionAgendada`; no lleva `recuperables`.
    const agendada = previa.tipo === 'RECUPERACION' ? await leerAgendadaDeLaAsistencia(tx, previa.id) : null;
    // Una clase extra (045a) descuenta del plan, como una clase normal: su respuesta lleva `claseExtra`.
    const esExtra =
      previa.tipo === 'RECUPERACION' && agendada === null && (await esAsistenciaDeUnaExtra(tx, previa.id));
    const matricula = agendada
      ? { clases_usadas: agendada.usadas, clases_totales: agendada.cantidad }
      : await leerClasesDeLaMatricula(tx, previa.matricula_id);
    if (!clase || !matricula) throw new Error('La asistencia guardada no tiene su clase o su matrícula.');
    // Una asistencia de recuperación repite con la clave `recuperacion` (017b, criterio 29): las horas y la fecha cerrada son las de la recuperación de esa clase y fecha.
    const recuperada =
      previa.tipo === 'RECUPERACION' && agendada === null && !esExtra && previa.clase_id !== null
        ? await leerRecuperacionDeLaAsistencia(tx, previa.clase_id, previa.fecha)
        : null;
    // 018a (criterio 12): el 200 de un reintento lleva lo mismo que el 201 (las recuperables de hoy), sin tomar bloqueos.
    const recuperables =
      posterior || agendada !== null ? null : await resumenParaElEscaneo(tx, alumno.id, this.reloj.ahora());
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
        registroPosterior: previa.registro_posterior,
      },
      clase: datosDeLaClase(clase),
      clases: contar(matricula.clases_usadas, matricula.clases_totales),
      ...(recuperada === null
        ? {}
        : {
            recuperacion: {
              fecha: previa.fecha,
              horaInicio: recuperada.hora_inicio,
              horaFin: recuperada.hora_fin,
              fechaCerrada: recuperada.fecha_cerrada,
            },
          }),
      ...(recuperables === null ? {} : { recuperables }),
      ...(agendada === null ? {} : { recuperacionAgendada: recuperacionAgendadaDe(agendada) }),
      ...(esExtra ? { claseExtra: true as const } : {}),
    };
  }

  /** El reintento de una asistencia sin pago (043b, criterio 29): la misma asistencia y las clases de su permiso como están ahora. */
  private async repetirSinPago(
    tx: TransaccionAcademia,
    alumno: FilaDelAlumno,
    previa: FilaDeAsistencia,
  ): Promise<SalidaDeLaTransaccion> {
    const clase = previa.clase_id === null ? sesionSinClase(previa) : await leerClase(tx, previa.clase_id);
    const uso = await leerUsoDelPermisoDeLaAsistencia(tx, previa.id);
    if (!clase || !uso) throw new Error('La asistencia sin pago no tiene su clase o su permiso.');
    const recuperables = await resumenParaElEscaneo(tx, alumno.id, this.reloj.ahora());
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
        registroPosterior: previa.registro_posterior,
      },
      clase: datosDeLaClase(clase),
      clases: contar(uso.usadas, uso.tope),
      ...(recuperables === null ? {} : { recuperables }),
      sinPago: uso,
    };
  }

  /** Fuera de la transacción: la foto del alumno (con la academia de la sesión) y el 201, el 200 o el 409 con sus `detalles`. */
  private async responder(academiaId: string, salida: SalidaDeLaTransaccion): Promise<ResultadoDelMarcado> {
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
        ...(salida.recuperables === undefined ? {} : { recuperables: salida.recuperables }),
        ...(salida.permisoSinPago === undefined ? {} : { permisoSinPago: salida.permisoSinPago }),
      });
      throw rechazoDeAsistencia(salida.codigo, detalles, salida.sesionAgendada);
    }
    const resultado = resultadoAsistenciaSchema.parse({
      asistencia: salida.asistencia,
      alumno,
      clase: salida.clase,
      clases: salida.clases,
      repetida: !salida.creado,
      ...(salida.recuperacion === undefined ? {} : { recuperacion: salida.recuperacion }),
      ...(salida.recuperables === undefined ? {} : { recuperables: salida.recuperables }),
      ...(salida.recuperacionAgendada === undefined ? {} : { recuperacionAgendada: salida.recuperacionAgendada }),
      ...(salida.sinPago === undefined ? {} : { sinPago: salida.sinPago }),
      ...(salida.claseExtra === undefined ? {} : { claseExtra: salida.claseExtra }),
      ...(salida.siguienteClase === undefined ? {} : { siguienteClase: salida.siguienteClase }),
    });
    return { resultado, creado: salida.creado };
  }
}

/** ¿`mes` es el de «ahora» en Lima? */
function esDelMes(mes: { anio: number; mes: number }, ahora: Date): boolean {
  const enCurso = anioYMesEnLima(ahora);
  return enCurso.anio === mes.anio && enCurso.mes === mes.mes;
}

/**
 * Las sesiones del día de quien asiste sin pagar: las que ya tiene (solo agendadas, porque no hay matrícula) más las de su horario de siempre (043b, criterio 26). Si a esa hora tiene una recuperación
 * agendada, se marca la agendada y no se usa el permiso.
 */
async function conSesionesDelPermiso(
  tx: TransaccionAcademia,
  sesiones: readonly SesionDelDia[],
  alumno: FilaDelAlumno,
  mes: { anio: number; mes: number },
  diaIso: number,
): Promise<SesionDelDia[]> {
  const horas: HoraConPermiso[] = await leerHorasConPermiso(tx, {
    alumnoId: alumno.id,
    nivel: alumno.nivel,
    mes,
    diaIso,
  });
  const delPermiso = horas
    .filter((hora) => !sesiones.some((sesion) => sesion.hora_inicio === hora.hora_inicio))
    .map((hora): SesionDelDia => ({
      ...hora,
      tipo: 'NORMAL',
      fecha_cerrada: null,
      clase_hora_inicio: hora.hora_inicio,
      clase_hora_fin: hora.hora_fin,
      incluida: true,
      conPermiso: true,
    }));
  return [...sesiones, ...delPermiso].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
}

export function contar(usadas: number, totales: number): ClasesDeLaMatricula {
  return { usadas, totales, restantes: totales - usadas };
}

/** La sesión guardada de un horario sin clase, para repetir su respuesta (038a): la fila ya dice su nivel y su hora. */
function sesionSinClase(previa: FilaDeAsistencia): FilaDeClase | null {
  if (previa.nivel === null || previa.hora_inicio === null || previa.hora_fin === null) return null;
  return {
    id: null,
    nivel: previa.nivel,
    dia_semana: diaIsoEnLima(previa.fecha),
    hora_inicio: previa.hora_inicio,
    hora_fin: previa.hora_fin,
  };
}

export function datosDeLaClase(clase: FilaDeClase): ResultadoAsistencia['clase'] {
  return {
    id: clase.id,
    nivel: clase.nivel,
    diaSemana: clase.dia_semana as ResultadoAsistencia['clase']['diaSemana'],
    horaInicio: clase.hora_inicio,
    horaFin: clase.hora_fin,
  };
}

/** La recuperación de la sesión que se acaba de registrar, como la lleva la respuesta (017b, criterio 29). */
function recuperacionDeLaSesion(sesion: SesionDelDia, fecha: string): NonNullable<ResultadoAsistencia['recuperacion']> {
  if (sesion.fecha_cerrada === null) throw new Error('Una recuperación lleva la fecha de su ocurrencia cerrada.');
  return { fecha, horaInicio: sesion.hora_inicio, horaFin: sesion.hora_fin, fechaCerrada: sesion.fecha_cerrada };
}

/** La clave `recuperacionAgendada` de la respuesta (018b, criterio 28): el mes de la matrícula de origen y la fecha límite de la habilitación. */
function recuperacionAgendadaDe(agendada: DatosDeLaAgendada): NonNullable<ResultadoAsistencia['recuperacionAgendada']> {
  return {
    mesOrigen: textoDelMes({ anio: agendada.anio_origen, mes: agendada.mes_origen }),
    fechaLimite: agendada.fecha_limite,
  };
}
