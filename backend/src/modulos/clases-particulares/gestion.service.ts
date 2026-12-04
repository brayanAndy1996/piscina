import { Inject, Injectable } from '@nestjs/common';
import type {
  ActualizarClaseParticular,
  CancelarClaseParticular,
  ClaseParticular,
  ConsultaClasesParticulares,
  CrearClaseParticular,
  PersonaParaClase,
  ReprogramarClaseParticular,
} from '@aquagestion/contratos';
import {
  DIAS_MAXIMOS_DEL_RANGO,
  TOPE_DE_CLASES_POR_COBRAR,
  TOPE_DE_LA_LISTA_DE_CLASES_PARTICULARES,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { bloquearCierresCompartido, buscarCierreQueSeCruza } from '../cierres';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { type ClaseParticularBloqueada, ClaseParticularCambioDePersona, bloquearFilasDeLaClase } from '../pagos';
import { buscarChoque } from './disponibilidad';
import { decidirAutorizacion, decidirCancelacion, sePuedeEditar, sePuedeReprogramar } from './dominio/transiciones';
import {
  diasEntre,
  horarioPermitido,
  horaFinDe,
  motivoDeHorarioNoPermitido,
  sumarDias,
  sumarDiasAcotado,
} from './dominio/horario';
import {
  claseParticularNoAutorizable,
  claseParticularNoCancelable,
  claseParticularNoEditable,
  claseParticularNoReprogramable,
  claveYaUsada,
  entrenadorNoValido,
  entrenadorOcupado,
  horarioCerrado,
  horarioNoPermitido,
  noEncontrado,
  pagoEnVerificacion,
  personaNoValida,
  solicitudInvalida,
} from './errores';
import { buscarPersonas, leerClaseParticular, leerClasesDelRango, leerClasesPorCobrar } from './lectura';

/** La restricción única que, al chocar, dice que la clave del alta ya se usó (criterio 8). */
const RESTRICCION_DE_LA_CLAVE = 'clases_particulares_academia_id_clave_idempotencia_key';

/** El ancho del rango por omisión (hoy − 31 a hoy + 92), en días: lo que se suma o resta al extremo que viene cuando falta el otro (DT-43). */
const ANCHO_DEL_RANGO_POR_OMISION = 123;

/** Cuántas veces se repite una transacción cuya lectura previa (la persona o el entrenador de la clase) cambió mientras esperaba sus bloqueos. */
const INTENTOS = 3;

/** La clase o el entrenador cambiaron entre leerlos y bloquearlos (un `PATCH` a la vez): la transacción se repite con lo nuevo. Nunca llega a la respuesta. */
class ReintentarTransaccion extends Error {
  constructor() {
    super('La clase cambió mientras se esperaba su bloqueo.');
    this.name = 'ReintentarTransaccion';
  }
}

type Actor = ReturnType<typeof actorDeSesion>;

/** Los campos del horario y de la persona, como se auditan: los nombres de la API, el precio con dos decimales. */
interface DatosDeLaClase {
  readonly alumnoId: string;
  readonly entrenadorId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly duracionMinutos: number;
  readonly precio: string;
}

function datosDe(clase: ClaseParticularBloqueada): DatosDeLaClase {
  return {
    alumnoId: clase.alumnoId,
    entrenadorId: clase.entrenadorId,
    fecha: clase.fecha,
    horaInicio: clase.horaInicio,
    duracionMinutos: clase.duracionMinutos,
    precio: aTextoMonto(clase.precio),
  };
}

/** ¿La fila bloqueada de `usuarios` es un entrenador activo? Sin fila (no existe o es de otra academia): no. */
function esEntrenadorActivo(fila: { rol: string; estado: string } | undefined): boolean {
  return fila !== undefined && fila.rol === 'ENTRENADOR' && fila.estado === 'ACTIVO';
}

/**
 * La gestión de las clases particulares por el administrador (spec 016a, criterios 5 a 16; HU-23, RN-13, RN-22). La academia sale siempre de la sesión. Toda escritura corre con
 * `conAcademia` y toma, en este orden (criterio 26, DT-18; 017a, DT-16): `bloquearActorVigente` (`usuarios`: el actor y, cuando se asigna, el entrenador, en una sola sentencia) → el consultivo compartido de los cierres (`crear`, `editar`, `autorizar` y `reprogramar`) → la persona
 * (`alumnos`; `FOR SHARE` en el alta y `FOR UPDATE` en lo demás) → la clase → sus pagos → «ahora» (`RELOJ`, después de bloquear) → las decisiones → la escritura → la auditoría.
 * El choque del entrenador se consulta con su fila ya bloqueada (DT-10). Un rechazo no escribe ni audita; un 200 sin cambios, tampoco.
 */
@Injectable()
export class GestionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(GestionService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // Lecturas (criterios 7, 16 y 17): sin bloqueos, sin escribir y sin auditar
  // -------------------------------------------------------------------------------------------------------------------------------

  /** `POST /api/clases-particulares/personas` (criterio 7). */
  async buscarPersonas(academiaId: string, texto: string): Promise<{ personas: PersonaParaClase[]; hayMas: boolean }> {
    return this.baseDatos.conAcademia(academiaId, (tx) => buscarPersonas(tx, texto));
  }

  /**
   * `GET /api/clases-particulares` (criterio 16): las clases con fecha en el rango, por omisión de hoy menos 31 días a hoy más 92 (DT-17); `desde ≤ hasta` y como mucho 366
   * días. Un rango que no cumple es un 400 en `hasta`.
   */
  async listar(
    academiaId: string,
    consulta: ConsultaClasesParticulares,
  ): Promise<{ desde: string; hasta: string; clasesParticulares: ClaseParticular[]; hayMas: boolean }> {
    const hoy = hoyEnLima(this.reloj.ahora());
    // Si viene un solo extremo, el otro se calcula desde él con el ancho del rango por omisión (DT-43); sin ninguno, desde hoy.
    const desde =
      consulta.desde ??
      (consulta.hasta === undefined
        ? sumarDias(hoy, -31)
        : sumarDiasAcotado(consulta.hasta, -ANCHO_DEL_RANGO_POR_OMISION));
    const hasta =
      consulta.hasta ??
      (consulta.desde === undefined
        ? sumarDias(hoy, 92)
        : sumarDiasAcotado(consulta.desde, ANCHO_DEL_RANGO_POR_OMISION));
    const dias = diasEntre(desde, hasta);
    if (dias < 0) {
      throw solicitudInvalida([{ campo: 'hasta', mensaje: 'La fecha final no puede ser anterior a la inicial.' }]);
    }
    if (dias > DIAS_MAXIMOS_DEL_RANGO) {
      throw solicitudInvalida([
        { campo: 'hasta', mensaje: `El rango no puede pasar de ${DIAS_MAXIMOS_DEL_RANGO} días.` },
      ]);
    }
    const { clases, hayMas } = await this.baseDatos.conAcademia(academiaId, (tx) =>
      leerClasesDelRango(
        tx,
        { desde, hasta, ...(consulta.estado === undefined ? {} : { estado: consulta.estado }) },
        TOPE_DE_LA_LISTA_DE_CLASES_PARTICULARES,
      ),
    );
    return { desde, hasta, clasesParticulares: clases, hayMas };
  }

  /** `GET /api/clases-particulares/por-cobrar` (criterio 17). */
  async listarPorCobrar(academiaId: string): Promise<{ clasesParticulares: ClaseParticular[]; hayMas: boolean }> {
    const { clases, hayMas } = await this.baseDatos.conAcademia(academiaId, (tx) =>
      leerClasesPorCobrar(tx, TOPE_DE_CLASES_POR_COBRAR),
    );
    return { clasesParticulares: clases, hayMas };
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-particulares (criterio 8)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 201 con la clase nueva; 200 con la misma clase si la clave y el pedido ya se usaron (doble clic o reintento). */
  async crear(
    sesion: SesionVerificada,
    datos: CrearClaseParticular,
    ip: string | null,
  ): Promise<{ claseParticular: ClaseParticular; creada: boolean }> {
    const actor = actorDeSesion(sesion);
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.crearEnTransaccion(tx, actor, datos, ip),
        );
      } catch (error) {
        // Dos altas con la misma clave a la vez: la segunda se vuelve a decidir con lo que la primera confirmó (200 o `CLAVE_YA_USADA`).
        if (restriccionDeUnicidadViolada(error) === RESTRICCION_DE_LA_CLAVE && intento === 0) continue;
        if (restriccionDeUnicidadViolada(error) === RESTRICCION_DE_LA_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
  }

  private async crearEnTransaccion(
    tx: TransaccionAcademia,
    actor: Actor,
    datos: CrearClaseParticular,
    ip: string | null,
  ): Promise<{ claseParticular: ClaseParticular; creada: boolean }> {
    const entrenadorId = datos.entrenadorId.toLowerCase();
    const alumnoId = datos.alumnoId.toLowerCase();
    // 1. El actor (y el entrenador, junto con él y en una sola sentencia ordenada por id, AT-1 de 004): 401 antes que cualquier 404 o 409.
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: entrenadorId, registro: this.registro, ip },
    );
    // 1b. El consultivo compartido de los cierres (017a, criterio 16, DT-16): antes de la clave y de cualquier otra fila.
    await bloquearCierresCompartido(tx);
    // 2. La clave de idempotencia (criterio 8): antes que la persona, el entrenador y el horario.
    const previas = await tx.cliente.$queryRaw<
      {
        id: string;
        alumno_id: string;
        entrenador_id: string;
        fecha: string;
        hora_inicio: string;
        duracion_minutos: number;
        precio: string;
        creado_en: Date;
        autorizada_en: Date | null;
      }[]
    >`
      SELECT id::text AS id, alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
             to_char(hora_inicio, 'HH24:MI') AS hora_inicio, duracion_minutos::int AS duracion_minutos, precio::text AS precio, creado_en, autorizada_en
        FROM clases_particulares
       WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${datos.claveIdempotencia.toLowerCase()}::uuid`;
    const previa = previas[0];
    if (previa) {
      // «El mismo pedido»: la misma persona, entrenador, fecha, hora, duración y precio y el mismo `autorizar` (una clase que se autorizó en el alta lleva la autorización del
      // mismo instante de su creación; una que se autorizó después, no).
      const autorizadaEnElAlta =
        previa.autorizada_en !== null && previa.autorizada_en.getTime() === previa.creado_en.getTime();
      const mismoPedido =
        previa.alumno_id === alumnoId &&
        previa.entrenador_id === entrenadorId &&
        previa.fecha === datos.fecha &&
        previa.hora_inicio === datos.horaInicio &&
        previa.duracion_minutos === datos.duracionMinutos &&
        montosIguales(previa.precio, datos.precio) &&
        autorizadaEnElAlta === datos.autorizar;
      if (!mismoPedido) throw claveYaUsada();
      const existente = await leerClaseParticular(tx, previa.id);
      if (existente === null) throw noEncontrado();
      return { claseParticular: existente, creada: false };
    }
    // 3. La persona, con `FOR SHARE`: una persona que no existe, de otra academia o `INACTIVA` es el mismo 409.
    const personas = await tx.cliente.$queryRaw<{ estado: string }[]>`
      SELECT estado::text AS estado FROM alumnos
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
         FOR SHARE`;
    if (personas[0] === undefined || personas[0].estado === 'INACTIVO') throw personaNoValida();
    // 4. El entrenador, ya bloqueado.
    if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();
    // 5. «Ahora», después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();
    const motivo = motivoDeHorarioNoPermitido(datos.fecha, datos.horaInicio, ahora);
    if (motivo !== null) throw horarioNoPermitido(motivo);
    await this.exigirHorarioAbierto(tx, datos.fecha, datos.horaInicio, datos.duracionMinutos);
    const choque = await buscarChoque(tx, {
      entrenadorId,
      fecha: datos.fecha,
      horaInicio: datos.horaInicio,
      duracionMinutos: datos.duracionMinutos,
    });
    if (choque !== null) throw entrenadorOcupado(choque);

    // 6. La clase: `CREADA`, o `AUTORIZADA` de una vez con `autorizar: true` (DR-6).
    const precio = aTextoMonto(aDecimal(datos.precio));
    const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por,
                                       creado_en, autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
      VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${alumnoId}::uuid, ${entrenadorId}::uuid, ${datos.fecha}::date, ${datos.horaInicio}::time(0),
              ${datos.duracionMinutos}::smallint, ${precio}::numeric, ${datos.autorizar ? 'AUTORIZADA' : 'CREADA'}::estado_clase_particular, ${actor.id}::uuid,
              ${ahora}::timestamptz, ${datos.autorizar ? actor.id : null}::uuid, ${datos.autorizar ? ahora : null}::timestamptz,
              ${datos.claveIdempotencia.toLowerCase()}::uuid, ${ahora}::timestamptz)
      RETURNING id::text AS id`;
    const creada = creadas[0];
    if (!creada) throw new Error('La inserción de la clase particular no devolvió ninguna fila.');
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CLASE_PARTICULAR_CREADA',
      entidad: 'clase_particular',
      entidadId: creada.id,
      datosDespues: {
        alumnoId,
        entrenadorId,
        fecha: datos.fecha,
        horaInicio: datos.horaInicio,
        duracionMinutos: datos.duracionMinutos,
        precio,
        estado: 'CREADA',
      },
      ip,
    });
    if (datos.autorizar) {
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASE_PARTICULAR_AUTORIZADA',
        entidad: 'clase_particular',
        entidadId: creada.id,
        datosAntes: { estado: 'CREADA' },
        datosDespues: { estado: 'AUTORIZADA' },
        ip,
      });
    }
    return { claseParticular: await this.clase(tx, creada.id), creada: true };
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // PATCH /api/clases-particulares/{id} (criterio 11)
  // -------------------------------------------------------------------------------------------------------------------------------

  async editar(
    sesion: SesionVerificada,
    idPedido: string,
    datos: ActualizarClaseParticular,
    ip: string | null,
  ): Promise<ClaseParticular> {
    const actor = actorDeSesion(sesion);
    return this.conReintentos(actor.academiaId, (tx) => this.editarEnTransaccion(tx, actor, idPedido, datos, ip));
  }

  private async editarEnTransaccion(
    tx: TransaccionAcademia,
    actor: Actor,
    idPedido: string,
    datos: ActualizarClaseParticular,
    ip: string | null,
  ): Promise<ClaseParticular> {
    // El entrenador que quedará (el del cuerpo o, si no viene, el de la clase) se lee sin bloquear para bloquearlo junto con el actor; ya con la clase bloqueada se comprueba.
    const previo = await this.entrenadorDeLaClase(tx, idPedido);
    const entrenadorBloqueado = (datos.entrenadorId ?? previo)?.toLowerCase();
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      {
        ...(entrenadorBloqueado === undefined ? {} : { objetivoId: entrenadorBloqueado }),
        registro: this.registro,
        ip,
      },
    );
    await bloquearCierresCompartido(tx);
    const filas = await bloquearFilasDeLaClase(tx, {
      claseId: idPedido,
      ...(datos.alumnoId === undefined ? {} : { alumnoIdsAdicionales: [datos.alumnoId] }),
    });
    if (filas === null) throw noEncontrado();
    const { clase } = filas;
    if (datos.entrenadorId === undefined && clase.entrenadorId !== previo) throw new ReintentarTransaccion();

    // 1. Solo en `CREADA` (criterio 11).
    if (!sePuedeEditar(clase.estado)) throw claseParticularNoEditable(clase.estado);

    // 2. El resultado completo y sus cambios; sin cambios, 200 sin escribir ni auditar.
    const antes = datosDe(clase);
    const despues: DatosDeLaClase = {
      alumnoId: datos.alumnoId?.toLowerCase() ?? antes.alumnoId,
      entrenadorId: datos.entrenadorId?.toLowerCase() ?? antes.entrenadorId,
      fecha: datos.fecha ?? antes.fecha,
      horaInicio: datos.horaInicio ?? antes.horaInicio,
      duracionMinutos: datos.duracionMinutos ?? antes.duracionMinutos,
      precio: datos.precio === undefined ? antes.precio : aTextoMonto(aDecimal(datos.precio)),
    };
    const cambios = (Object.keys(antes) as (keyof DatosDeLaClase)[]).filter((campo) => antes[campo] !== despues[campo]);
    if (cambios.length === 0) return this.clase(tx, clase.id);

    // 3. Valen las reglas del alta sobre el resultado completo: la persona, el entrenador, el horario y el choque.
    const personas = await tx.cliente.$queryRaw<{ estado: string }[]>`
      SELECT estado::text AS estado FROM alumnos WHERE academia_id = ${tx.academiaId}::uuid AND id = ${despues.alumnoId}::uuid`;
    if (personas[0] === undefined || personas[0].estado === 'INACTIVO') throw personaNoValida();
    if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();
    const ahora = this.reloj.ahora();
    this.exigirHorario(despues.fecha, despues.horaInicio, despues.duracionMinutos, ahora);
    // Solo si cambia el horario: una clase que ya estaba en una franja cerrada se edita sin moverla (el cierre no la cambia sola, DR-6).
    if (cambios.some((campo) => ['fecha', 'horaInicio', 'duracionMinutos'].includes(campo))) {
      await this.exigirHorarioAbierto(tx, despues.fecha, despues.horaInicio, despues.duracionMinutos);
    }
    if (cambios.some((campo) => ['fecha', 'horaInicio', 'duracionMinutos', 'entrenadorId'].includes(campo))) {
      const choque = await buscarChoque(tx, {
        entrenadorId: despues.entrenadorId,
        fecha: despues.fecha,
        horaInicio: despues.horaInicio,
        duracionMinutos: despues.duracionMinutos,
        excluirClaseId: clase.id,
      });
      if (choque !== null) throw entrenadorOcupado(choque);
    }

    await tx.cliente.$executeRaw`
      UPDATE clases_particulares
         SET alumno_id = ${despues.alumnoId}::uuid, entrenador_id = ${despues.entrenadorId}::uuid, fecha = ${despues.fecha}::date,
             hora_inicio = ${despues.horaInicio}::time(0), duracion_minutos = ${despues.duracionMinutos}::smallint, precio = ${despues.precio}::numeric,
             actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${clase.id}::uuid`;
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CLASE_PARTICULAR_ACTUALIZADA',
      entidad: 'clase_particular',
      entidadId: clase.id,
      datosAntes: Object.fromEntries(cambios.map((campo) => [campo, antes[campo]])),
      datosDespues: Object.fromEntries(cambios.map((campo) => [campo, despues[campo]])),
      ip,
    });
    return this.clase(tx, clase.id);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-particulares/{id}/autorizacion (criterio 12)
  // -------------------------------------------------------------------------------------------------------------------------------

  async autorizar(sesion: SesionVerificada, idPedido: string, ip: string | null): Promise<ClaseParticular> {
    const actor = actorDeSesion(sesion);
    return this.conReintentos(actor.academiaId, async (tx) => {
      // El entrenador de la clase se lee sin bloquear y se bloquea con el actor; con la clase bloqueada se comprueba que siga siendo el mismo.
      const previo = await this.entrenadorDeLaClase(tx, idPedido);
      const { objetivo } = await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { ...(previo === undefined ? {} : { objetivoId: previo }), registro: this.registro, ip },
      );
      await bloquearCierresCompartido(tx);
      const filas = await bloquearFilasDeLaClase(tx, { claseId: idPedido });
      if (filas === null) throw noEncontrado();
      const { clase } = filas;
      if (clase.entrenadorId !== previo) throw new ReintentarTransaccion();

      // El estado decide antes que el entrenador, el horario y el choque: una `AUTORIZADA`, `PAGADA` o `REALIZADA` responde 200 sin escribir ni auditar.
      const decision = decidirAutorizacion(clase.estado);
      if (decision === 'NO_AUTORIZABLE') throw claseParticularNoAutorizable(clase.estado);
      if (decision === 'YA_AUTORIZADA') return this.clase(tx, clase.id);

      if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();
      const ahora = this.reloj.ahora();
      this.exigirHorario(clase.fecha, clase.horaInicio, clase.duracionMinutos, ahora);
      await this.exigirHorarioAbierto(tx, clase.fecha, clase.horaInicio, clase.duracionMinutos);
      const choque = await buscarChoque(tx, {
        entrenadorId: clase.entrenadorId,
        fecha: clase.fecha,
        horaInicio: clase.horaInicio,
        duracionMinutos: clase.duracionMinutos,
        excluirClaseId: clase.id,
      });
      if (choque !== null) throw entrenadorOcupado(choque);

      await tx.cliente.$executeRaw`
        UPDATE clases_particulares
           SET estado = 'AUTORIZADA'::estado_clase_particular, autorizada_por = ${actor.id}::uuid, autorizada_en = ${ahora}::timestamptz,
               actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${clase.id}::uuid`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASE_PARTICULAR_AUTORIZADA',
        entidad: 'clase_particular',
        entidadId: clase.id,
        datosAntes: { estado: 'CREADA' },
        datosDespues: { estado: 'AUTORIZADA' },
        ip,
      });
      return this.clase(tx, clase.id);
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-particulares/{id}/reprogramacion (criterio 13)
  // -------------------------------------------------------------------------------------------------------------------------------

  async reprogramar(
    sesion: SesionVerificada,
    idPedido: string,
    datos: ReprogramarClaseParticular,
    ip: string | null,
  ): Promise<ClaseParticular> {
    const actor = actorDeSesion(sesion);
    return this.conReintentos(actor.academiaId, async (tx) => {
      // `objetivoId` es el entrenador nuevo: el anterior no se bloquea (no se escribe su fila ni se decide con ella).
      const entrenadorId = datos.entrenadorId.toLowerCase();
      const { objetivo } = await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { objetivoId: entrenadorId, registro: this.registro, ip },
      );
      await bloquearCierresCompartido(tx);
      const filas = await bloquearFilasDeLaClase(tx, { claseId: idPedido });
      if (filas === null) throw noEncontrado();
      const { clase } = filas;
      if (!sePuedeReprogramar(clase.estado)) throw claseParticularNoReprogramable(clase.estado);

      // El mismo horario y el mismo entrenador: 200 sin escribir ni auditar (el motivo no cuenta).
      const antes = datosDe(clase);
      const despues = {
        entrenadorId,
        fecha: datos.fecha,
        horaInicio: datos.horaInicio,
        duracionMinutos: datos.duracionMinutos,
      };
      if (
        antes.entrenadorId === despues.entrenadorId &&
        antes.fecha === despues.fecha &&
        antes.horaInicio === despues.horaInicio &&
        antes.duracionMinutos === despues.duracionMinutos
      ) {
        return this.clase(tx, clase.id);
      }
      if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();
      const ahora = this.reloj.ahora();
      this.exigirHorario(despues.fecha, despues.horaInicio, despues.duracionMinutos, ahora);
      // Solo si cambia el horario: cambiar solo el entrenador de una clase que ya estaba en una franja cerrada no la cierra de nuevo.
      if (
        antes.fecha !== despues.fecha ||
        antes.horaInicio !== despues.horaInicio ||
        antes.duracionMinutos !== despues.duracionMinutos
      ) {
        await this.exigirHorarioAbierto(tx, despues.fecha, despues.horaInicio, despues.duracionMinutos);
      }
      const choque = await buscarChoque(tx, { ...despues, excluirClaseId: clase.id });
      if (choque !== null) throw entrenadorOcupado(choque);

      await tx.cliente.$executeRaw`
        UPDATE clases_particulares
           SET entrenador_id = ${despues.entrenadorId}::uuid, fecha = ${despues.fecha}::date, hora_inicio = ${despues.horaInicio}::time(0),
               duracion_minutos = ${despues.duracionMinutos}::smallint, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${clase.id}::uuid`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASE_PARTICULAR_REPROGRAMADA',
        entidad: 'clase_particular',
        entidadId: clase.id,
        motivo: datos.motivo,
        datosAntes: {
          entrenadorId: antes.entrenadorId,
          fecha: antes.fecha,
          horaInicio: antes.horaInicio,
          duracionMinutos: antes.duracionMinutos,
        },
        datosDespues: despues,
        ip,
      });
      return this.clase(tx, clase.id);
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-particulares/{id}/cancelacion (criterio 14)
  // -------------------------------------------------------------------------------------------------------------------------------

  async cancelar(
    sesion: SesionVerificada,
    idPedido: string,
    datos: CancelarClaseParticular,
    ip: string | null,
  ): Promise<ClaseParticular> {
    const actor = actorDeSesion(sesion);
    return this.conReintentos(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      const filas = await bloquearFilasDeLaClase(tx, { claseId: idPedido });
      if (filas === null) throw noEncontrado();
      const { clase, pagos } = filas;
      // El estado decide antes que el pago (una `PAGADA` no se cancela); con un pago pendiente, primero se rechaza el comprobante (DR-12 de 007).
      const decision = decidirCancelacion(
        clase.estado,
        pagos.some((pago) => pago.estado === 'PENDIENTE_VERIFICACION'),
      );
      if (decision === 'YA_CANCELADA') return this.clase(tx, clase.id);
      if (decision === 'NO_CANCELABLE') throw claseParticularNoCancelable(clase.estado);
      if (decision === 'PAGO_EN_VERIFICACION') throw pagoEnVerificacion();

      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        UPDATE clases_particulares
           SET estado = 'CANCELADA'::estado_clase_particular, cancelada_por = ${actor.id}::uuid, cancelada_en = ${ahora}::timestamptz,
               motivo_cancelacion = ${datos.motivo}, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${clase.id}::uuid`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASE_PARTICULAR_CANCELADA',
        entidad: 'clase_particular',
        entidadId: clase.id,
        motivo: datos.motivo,
        datosAntes: { estado: clase.estado },
        datosDespues: { estado: 'CANCELADA' },
        ip,
      });
      return this.clase(tx, clase.id);
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // Ayudas
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * Corre la transacción y, si la persona o el entrenador de la clase cambiaron mientras esperaba sus bloqueos (un `PATCH` a la vez), la repite con lo nuevo (hasta
   * `INTENTOS` veces: después, el error llega tal cual y responde 500).
   */
  private async conReintentos<T>(academiaId: string, transaccion: (tx: TransaccionAcademia) => Promise<T>): Promise<T> {
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(academiaId, transaccion);
      } catch (error) {
        const cambio = error instanceof ReintentarTransaccion || error instanceof ClaseParticularCambioDePersona;
        if (!cambio || intento >= INTENTOS) throw error;
      }
    }
  }

  /** El entrenador de la clase, leído sin bloquear; `undefined` si `id` no es un UUID o la clase no existe en la academia. */
  private async entrenadorDeLaClase(tx: TransaccionAcademia, id: string): Promise<string | undefined> {
    if (!PATRON_UUID.test(id)) return undefined;
    const filas = await tx.cliente.$queryRaw<{ entrenador_id: string }[]>`
      SELECT entrenador_id::text AS entrenador_id FROM clases_particulares
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id.toLowerCase()}::uuid`;
    return filas[0]?.entrenador_id;
  }

  /** El horario permitido (400 si la hora y la duración no cumplen el horario de la academia) y el inicio en el futuro, hasta 366 días (409, criterio 9). */
  private exigirHorario(fecha: string, horaInicio: string, duracionMinutos: number, ahora: Date): void {
    if (!horarioPermitido(horaInicio, duracionMinutos)) {
      throw solicitudInvalida([
        {
          campo: 'duracionMinutos',
          mensaje: `La clase debe terminar a las 20:00 como tarde (termina a las ${horaFinDe(horaInicio, duracionMinutos)}).`,
        },
      ]);
    }
    const motivo = motivoDeHorarioNoPermitido(fecha, horaInicio, ahora);
    if (motivo !== null) throw horarioNoPermitido(motivo);
  }

  /** 409 `HORARIO_CERRADO` si `[inicio, fin)` de la clase se cruza con un cierre vigente de la academia (017a, criterio 17, DR-6). Después del horario permitido y antes del choque del entrenador. */
  private async exigirHorarioAbierto(
    tx: TransaccionAcademia,
    fecha: string,
    horaInicio: string,
    duracionMinutos: number,
  ): Promise<void> {
    const cierre = await buscarCierreQueSeCruza(tx, {
      fecha,
      horaInicio,
      horaFin: horaFinDe(horaInicio, duracionMinutos),
    });
    if (cierre !== null) throw horarioCerrado(cierre);
  }

  /** La clase como la muestra la API, leída con la `tx` de quien llama. */
  private async clase(tx: TransaccionAcademia, id: string): Promise<ClaseParticular> {
    const clase = await leerClaseParticular(tx, id);
    if (clase === null) throw new Error('La clase particular no existe después de escribirla.');
    return clase;
  }
}
