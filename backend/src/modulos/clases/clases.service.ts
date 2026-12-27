import { Inject, Injectable } from '@nestjs/common';
import {
  type ActualizarClase,
  type Bloque,
  type Clase,
  type CrearClase,
  type CrearClasesLote,
  type DiaSemana,
  horaFinDe,
  MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA,
  NOMBRE_DIA,
  type NivelNatacion,
  NIVELES,
  type RespuestaListaClases,
  type RespuestaOcupacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { anioYMesEnLima } from '../../comun/fechas';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import {
  BaseDatos,
  errorParaRegistro,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { PendientesService } from '../asistencia-entrenadores';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import { contarInscritos, leerHorariosSinClase, leerOcupacionDeLaSemana, mesesConOcupacion } from '../matriculas';
import type { SesionVerificada } from '../autenticacion/tipos';
import { cambiosPedidosClase, diasDelLoteEnOrden, esReactivacion, ordenDeClases } from './dominio/clase';
import {
  cambiosDeVigencia,
  fechaDeFinDeVigencia,
  fechaDeInicioDeVigencia,
  mesesFueraDeVigencia,
  vigenciaEnMeses,
} from './dominio/vigencia';
import { bloquearClase, bloquearHorasParaCupo, leerHoraDeClase } from './cupo';
import { leerVigenciaDeClases } from './vigencia';

interface FilaClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: DiaSemana;
  hora_inicio: Bloque;
  hora_fin: string;
  activo: boolean;
  /** `AAAA-MM` o `null` (031a). */
  vigencia_inicio: string | null;
  vigencia_fin: string | null;
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  entrenador_activo: boolean;
}

/** Los horarios sin entrenador de la ocupación de la semana: uno por nivel, día y hora, con sus meses y la mayor cantidad de alumnos (038b, criterio 38). */
function agruparSinClase(filas: Awaited<ReturnType<typeof leerHorariosSinClase>>): RespuestaOcupacion['sinClase'] {
  const grupos = new Map<string, RespuestaOcupacion['sinClase'][number]>();
  for (const fila of filas) {
    const llave = `${fila.diaSemana}|${fila.horaInicio}|${fila.nivel}`;
    const grupo = grupos.get(llave) ?? {
      nivel: fila.nivel,
      diaSemana: fila.diaSemana,
      horaInicio: fila.horaInicio,
      horaFin: fila.horaFin,
      meses: [],
      alumnos: 0,
    };
    grupos.set(llave, grupo);
    grupo.meses.push(fila.mes);
    grupo.alumnos = Math.max(grupo.alumnos, fila.alumnos);
  }
  return [...grupos.values()].sort(ordenDeGrillaSinClase);
}

function ordenDeGrillaSinClase(
  a: RespuestaOcupacion['sinClase'][number],
  b: RespuestaOcupacion['sinClase'][number],
): number {
  return (
    a.diaSemana - b.diaSemana ||
    a.horaInicio.localeCompare(b.horaInicio) ||
    NIVELES.indexOf(a.nivel) - NIVELES.indexOf(b.nivel)
  );
}

/** Los dos choques del bloque que la base decide con índices únicos parciales (decisión D4 de 004). */
type Choque = 'CLASE_DUPLICADA' | 'ENTRENADOR_OCUPADO';

/** Las restricciones de los índices únicos parciales de `clases` (migración `planes_clases`) y el choque que cada una significa. */
const CHOQUE_POR_RESTRICCION: Readonly<Record<string, Choque>> = {
  clases_nivel_bloque_activo_key: 'CLASE_DUPLICADA',
  clases_entrenador_bloque_activo_key: 'ENTRENADOR_OCUPADO',
};

/** El bloque de una clase (día y hora de inicio) con su nivel: lo que comparten las clases que chocan. */
interface BloqueDeClase {
  nivel: NivelNatacion;
  diaSemana: number;
  horaInicio: string;
}

function noEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/** El mismo error para un entrenador que no existe, de otra academia, con otro rol o inactivo: no revela cuál de los cuatro (criterio 19). */
function entrenadorNoValido(): ErrorNegocio {
  return new ErrorNegocio(409, 'ENTRENADOR_NO_VALIDO', 'El entrenador debe ser un entrenador activo de la academia.');
}

/** ¿La fila bloqueada de `usuarios` es un entrenador activo? Sin fila (no existe o es de otra academia): no. */
function esEntrenadorActivo(fila: { rol: string; estado: string } | undefined): boolean {
  return fila !== undefined && fila.rol === 'ENTRENADOR' && fila.estado === 'ACTIVO';
}

/** 409 de la 031a (criterio 4): la vigencia nueva dejaría fuera a alumnos de esos meses (`AAAA-MM`, en orden). Nadie pierde su lugar. */
function vigenciaConInscritos(meses: string[]): ErrorNegocio {
  const nombres = meses.join(', ');
  return new ErrorNegocio(
    409,
    'VIGENCIA_CON_INSCRITOS',
    `La clase tiene alumnos inscritos en ${nombres}: primero muévelos o cancela sus solicitudes para cambiar la vigencia.`,
    { meses },
  );
}

/** 400 de la 031a (criterio 4): con lo guardado y lo pedido, el fin de la vigencia queda antes del inicio. */
function vigenciaInvertida(campo: 'vigenciaInicio' | 'vigenciaFin'): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
    errores: [{ campo, mensaje: MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA }],
  });
}

/** 409 de DR-5 (criterio 42): una clase con inscritos no se desactiva. */
function claseConInscritos(inscritos: number): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CLASE_CON_INSCRITOS',
    'La clase tiene alumnos inscritos: primero muévelos o cancela sus solicitudes.',
    { inscritos },
  );
}

function errorDeChoque(choque: Choque): ErrorNegocio {
  return choque === 'CLASE_DUPLICADA'
    ? new ErrorNegocio(409, 'CLASE_DUPLICADA', 'Ya hay una clase activa de ese nivel en ese día y bloque.')
    : new ErrorNegocio(409, 'ENTRENADOR_OCUPADO', 'El entrenador ya tiene otra clase activa en ese día y bloque.');
}

/**
 * El 409 de un choque del lote (spec 024, criterios 9 y 11): el mismo código que al crear una clase sola, pero con el día cuya
 * escritura chocó, en `detalles` y en el mensaje. No se creó ninguna clase del lote.
 */
function errorDeChoqueDeLote(choque: Choque, dia: DiaSemana): ErrorNegocio {
  const nombre = NOMBRE_DIA[dia].toLowerCase();
  const mensaje =
    choque === 'CLASE_DUPLICADA'
      ? `Ya hay una clase activa de ese nivel el ${nombre} en ese bloque. No se creó ninguna clase.`
      : `El entrenador ya tiene otra clase activa el ${nombre} en ese bloque. No se creó ninguna clase.`;
  return new ErrorNegocio(409, choque, mensaje, { diaSemana: dia });
}

function aClase(fila: FilaClase): Clase {
  return {
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
    activo: fila.activo,
    vigenciaInicio: fila.vigencia_inicio,
    vigenciaFin: fila.vigencia_fin,
    entrenador: {
      id: fila.entrenador_id,
      nombres: fila.entrenador_nombres,
      apellidos: fila.entrenador_apellidos,
      activo: fila.entrenador_activo,
    },
  };
}

/** Los datos de una clase que se guardan en la auditoría al crearla, con los nombres de la API. */
function datosDeCreacion(clase: Clase) {
  return {
    id: clase.id,
    nivel: clase.nivel,
    diaSemana: clase.diaSemana,
    horaInicio: clase.horaInicio,
    horaFin: clase.horaFin,
    entrenadorId: clase.entrenador.id,
    activo: clase.activo,
    vigenciaInicio: clase.vigenciaInicio,
    vigenciaFin: clase.vigenciaFin,
  };
}

/**
 * Clases de cada academia (spec 004, HU-17, RN-09 a RN-11). Todo corre con `conAcademia(<academia de la sesión>, …)`: la academia nunca
 * viene de la dirección, la consulta ni el cuerpo. Toda escritura empieza con `bloquearActorVigente` (DT-5 de 002); el `PATCH`
 * bloquea la hora de la clase (`bloquearHorasParaCupo`) y después su fila antes de leerla (criterio 22; 038b, criterio 31). Los choques del bloque los decide la base con
 * índices únicos parciales (D4), no una consulta previa. Sin caché.
 */
@Injectable()
export class ClasesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
    private readonly asistenciaDeEntrenadores: PendientesService,
  ) {
    this.registro.setContext(ClasesService.name);
  }

  /** `GET /api/clases`: todas las de la academia, activas e inactivas, por día, hora y nivel, con su entrenador (criterio 24). */
  async listar(academiaId: string): Promise<RespuestaListaClases> {
    // Leer no bloquea nada: ni `FOR UPDATE` ni `FOR SHARE`.
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) =>
        tx.cliente.$queryRaw<FilaClase[]>`
        SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
               to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
               c.activo, to_char(c.vigencia_inicio, 'YYYY-MM') AS vigencia_inicio,
               to_char(c.vigencia_fin, 'YYYY-MM') AS vigencia_fin, u.id::text AS entrenador_id, u.nombres AS entrenador_nombres,
               u.apellidos AS entrenador_apellidos, (u.estado = 'ACTIVO'::estado_usuario) AS entrenador_activo
          FROM clases c
          JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
         WHERE c.academia_id = ${tx.academiaId}::uuid`,
    );
    const clases = filas.map(aClase).sort(ordenDeClases);
    return { clases };
  }

  /**
   * `GET /api/clases/ocupacion` (005b, criterio 40; 038b, criterio 38; PB13): `horas`, la ocupación por día y hora del mes en curso (la misma lectura del dashboard); `clases`, cada clase de la academia,
   * activa o no, con sus `inscritos` (la mayor ocupación entre el mes en curso y los siguientes, la cifra de los 409 de DR-5), y `sinClase`, los horarios sin entrenador desde el mes en curso. El mes en curso
   * es el de Lima y «ahora» sale del reloj. Es informativo: no bloquea ni audita (el cupo se decide al enviar). Una sola foto de la base.
   */
  async ocupacion(academiaId: string): Promise<RespuestaOcupacion> {
    const ahora = this.reloj.ahora();
    const enCurso = anioYMesEnLima(ahora);
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const horas = await leerOcupacionDeLaSemana(tx, enCurso, ahora);
        const clases = await tx.cliente.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM clases
           WHERE academia_id = ${tx.academiaId}::uuid
           ORDER BY id`;
        const inscritos = await contarInscritos(
          tx,
          clases.map((clase) => clase.id),
          ahora,
        );
        const sinClase = await leerHorariosSinClase(tx, enCurso, ahora);
        return {
          mes: `${enCurso.anio}-${String(enCurso.mes).padStart(2, '0')}`,
          horas: horas.map(({ diaSemana, horaInicio, horaFin, cupo, ocupados, libres }) => ({
            diaSemana,
            horaInicio,
            horaFin,
            cupo,
            ocupados,
            libres,
          })),
          clases: clases.map((clase) => ({ claseId: clase.id, inscritos: inscritos.get(clase.id) ?? 0 })),
          sinClase: agruparSinClase(sinClase),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /**
   * `POST /api/clases` (criterios 16 a 20 y 32): en una sola transacción, bloquea y comprueba la fila del administrador (primera
   * sentencia), comprueba que el entrenador sea un `ENTRENADOR` `ACTIVO` de la academia (409 `ENTRENADOR_NO_VALIDO`, igual para los
   * cuatro casos), inserta (los índices únicos parciales deciden los choques, también entre dos creaciones simultáneas) y audita
   * `CLASE_CREADA`. Si el `INSERT` choca, la transacción se revierte y el 409 se decide por el nombre de la restricción violada, sin
   * releer las clases (la que chocó pudo cambiar entre medio).
   */
  async crear(sesion: SesionVerificada, datos: CrearClase, ip: string | null): Promise<Clase> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, (tx) => this.crearEnTransaccion(tx, actor, datos, ip));
    } catch (error) {
      throw await this.errorDeEscritura(actor.academiaId, error, datos, null);
    }
  }

  private async crearEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    datos: CrearClase,
    ip: string | null,
  ): Promise<Clase> {
    const entrenadorId = datos.entrenadorId.toLowerCase();
    // El entrenador se bloquea junto con el actor, en la misma sentencia y en el orden de `id` (como `desactivar` de 002): la llave
    // foránea de la clase toma `FOR KEY SHARE` sobre su fila, y si la tomara después de dejar al actor bloqueado, otra petición del
    // mismo administrador que desactiva a ese entrenador (`FOR UPDATE` sobre las dos filas) se esperaría en cruz (`40P01`). Siempre
    // antes de cualquier fila de `clases`.
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: entrenadorId, registro: this.registro, ip },
    );
    if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();

    const ahora = this.reloj.ahora();
    const horaFin = horaFinDe(datos.horaInicio);
    const vigenciaInicio = fechaDeInicioDeVigencia(datos.vigenciaInicio ?? null);
    const vigenciaFin = fechaDeFinDeVigencia(datos.vigenciaFin ?? null);
    const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, vigencia_inicio,
                          vigencia_fin, creado_en, actualizado_en)
      VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.nivel}::nivel_natacion, ${datos.diaSemana}::smallint,
              ${datos.horaInicio}::time(0), ${horaFin}::time(0), ${entrenadorId}::uuid, true,
              ${vigenciaInicio}::date, ${vigenciaFin}::date, ${ahora}::timestamptz, ${ahora}::timestamptz)
      RETURNING id::text AS id`;
    const creada = creadas[0];
    if (!creada) throw new Error('La inserción de una clase no devolvió ninguna fila.');
    const clase = await this.leerClase(tx, creada.id);
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CLASE_CREADA',
      entidad: 'clase',
      entidadId: clase.id,
      datosDespues: datosDeCreacion(clase),
      ip,
    });
    return clase;
  }

  /**
   * `POST /api/clases/lote` (spec 024, P15): una clase independiente por cada día de `diasSemana`, todo o nada en una sola
   * transacción. Igual que `crear`, empieza con `bloquearActorVigente` (el entrenador bloqueado junto con el actor, AT-1 de 004) y
   * comprueba el entrenador. Después inserta un día por sentencia, **en orden de lunes a domingo y con `await`** (nunca en
   * paralelo): los índices únicos parciales deciden los choques (D4 de 004) y el orden común a todos los lotes da el "primer día que
   * choca" y evita que dos escrituras se esperen en cruz. Si un `INSERT` choca, el día del 409 es el de esa sentencia
   * (`progreso.diaEnCurso`), sin releer las clases (la que chocó pudo cambiar entre medio, criterio 13), y no queda ninguna clase
   * ni auditoría. Una `CLASE_CREADA` por clase, igual a la de `crear`.
   */
  async crearLote(sesion: SesionVerificada, datos: CrearClasesLote, ip: string | null): Promise<Clase[]> {
    const actor = actorDeSesion(sesion);
    // El día cuyo `INSERT` está en curso: fuera de la transacción para leerlo si esta falla (como `bloque` en `actualizar`).
    const progreso: { diaEnCurso: DiaSemana | null } = { diaEnCurso: null };
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
        this.crearLoteEnTransaccion(tx, actor, datos, ip, progreso),
      );
    } catch (error) {
      throw await this.errorDeEscrituraDeLote(actor.academiaId, error, datos, progreso.diaEnCurso);
    }
  }

  private async crearLoteEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    datos: CrearClasesLote,
    ip: string | null,
    progreso: { diaEnCurso: DiaSemana | null },
  ): Promise<Clase[]> {
    const entrenadorId = datos.entrenadorId.toLowerCase();
    // Primera sentencia: el actor y el entrenador, bloqueados juntos y en orden de `id` (ver `crearEnTransaccion`).
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: entrenadorId, registro: this.registro, ip },
    );
    if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();

    const ahora = this.reloj.ahora();
    const horaFin = horaFinDe(datos.horaInicio);
    const vigenciaInicio = fechaDeInicioDeVigencia(datos.vigenciaInicio ?? null);
    const vigenciaFin = fechaDeFinDeVigencia(datos.vigenciaFin ?? null);
    const ids: string[] = [];
    for (const dia of diasDelLoteEnOrden(datos.diasSemana)) {
      progreso.diaEnCurso = dia;
      const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
        INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, vigencia_inicio,
                            vigencia_fin, creado_en, actualizado_en)
        VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.nivel}::nivel_natacion, ${dia}::smallint,
                ${datos.horaInicio}::time(0), ${horaFin}::time(0), ${entrenadorId}::uuid, true,
                ${vigenciaInicio}::date, ${vigenciaFin}::date, ${ahora}::timestamptz, ${ahora}::timestamptz)
        RETURNING id::text AS id`;
      const creada = creadas[0];
      if (!creada) throw new Error('La inserción de una clase del lote no devolvió ninguna fila.');
      ids.push(creada.id);
    }
    // Desde aquí, un error ya no es un choque de un día: no se inventa un 409.
    progreso.diaEnCurso = null;

    const clases = (await this.leerClases(tx, ids)).sort(ordenDeClases);
    for (const clase of clases) {
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CLASE_CREADA',
        entidad: 'clase',
        entidadId: clase.id,
        datosDespues: datosDeCreacion(clase),
        ip,
      });
    }
    return clases;
  }

  /**
   * El error de una escritura del lote que falló. Solo un `INSERT` que viola una de las dos restricciones del bloque es un 409, y
   * su código sale del nombre de la restricción que informa la base (como `errorDeEscritura`); el día es el del `INSERT` en curso.
   * Cualquier otro error (la auditoría, una lectura, otro `23505`) sigue su camino sin adivinar un 409. Para el 20 e, una consulta
   * posterior solo puede cambiar `ENTRENADOR_OCUPADO` por `CLASE_DUPLICADA`, nunca el día ni convertir la respuesta en un 500.
   */
  private async errorDeEscrituraDeLote(
    academiaId: string,
    error: unknown,
    datos: CrearClasesLote,
    diaEnCurso: DiaSemana | null,
  ): Promise<unknown> {
    if (diaEnCurso === null) return error;
    const restriccion = restriccionDeUnicidadViolada(error);
    const choque = restriccion === null ? undefined : CHOQUE_POR_RESTRICCION[restriccion];
    if (choque === undefined) return error;
    if (
      choque === 'ENTRENADOR_OCUPADO' &&
      (await this.hayClaseDelMismoNivel(
        academiaId,
        { nivel: datos.nivel, diaSemana: diaEnCurso, horaInicio: datos.horaInicio },
        null,
      ))
    ) {
      return errorDeChoqueDeLote('CLASE_DUPLICADA', diaEnCurso);
    }
    return errorDeChoqueDeLote(choque, diaEnCurso);
  }

  /**
   * `PATCH /api/clases/{id}` (criterios 21, 22, 25 y 32): en una sola transacción, bloquea y comprueba la fila del administrador
   * (`bloquearActorVigente`, primera sentencia), después la hora de la clase (`bloquearHorasParaCupo`) y después su fila, siempre y antes de leerla
   * (038b, criterio 31; así dos cambios se encadenan). Sin fila, 404 (id inexistente, de otra academia o que no es
   * UUID, con el mismo cuerpo). Cambiar el entrenador o reactivar exige un entrenador válido y activo y comprueba los choques del
   * bloque. Sin cambios, no escribe ni audita. Un choque que escapa a la comprobación (otra clase que entra al mismo bloque a la vez)
   * lo detiene el índice: la transacción se revierte y el 409 se decide por el nombre de la restricción violada, sin releer las clases.
   */
  async actualizar(sesion: SesionVerificada, id: string, pedido: ActualizarClase, ip: string | null): Promise<Clase> {
    const actor = actorDeSesion(sesion);
    // 035a (criterio 18): antes de cambiar el entrenador, el estado o la vigencia, se guarda lo ya terminado de los entrenadores y lo del titular de antes en esta clase si está en curso, en una transacción aparte (DT-7).
    const cambiaQuienDicta = [pedido.entrenadorId, pedido.activo, pedido.vigenciaInicio, pedido.vigenciaFin].some(
      (valor) => valor !== undefined,
    );
    if (cambiaQuienDicta && PATRON_UUID.test(id)) {
      await this.asistenciaDeEntrenadores.registrarAntesDeUnCambio(actor.academiaId, { claseId: id.toLowerCase() });
    }
    // El bloque de la clase bloqueada, para afinar entre los dos 409 si el índice detiene la escritura.
    const bloque: { actual: (BloqueDeClase & { id: string }) | null } = { actual: null };
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
        this.actualizarEnTransaccion(tx, actor, id, pedido, ip, bloque),
      );
    } catch (error) {
      throw await this.errorDeEscritura(actor.academiaId, error, bloque.actual, bloque.actual?.id ?? null);
    }
  }

  /**
   * El error que sale de una escritura de `clases` que falló. Si es una violación de una de las dos restricciones del bloque, el 409
   * que le toca por su nombre (el del error estructurado de la base, nunca el texto del mensaje); cualquier otro error (otro `23505`,
   * un error sin nombre) sigue su camino sin adivinar un 409.
   *
   * PostgreSQL informa una sola restricción, la del primer índice que comprueba, y ese orden no es parte del contrato: si es la del
   * entrenador, una consulta posterior (otra transacción, sin bloqueo) mira si además hay una clase activa del mismo nivel en el
   * bloque (criterio 20 e: `CLASE_DUPLICADA`). Esa consulta solo elige entre los dos 409; si no encuentra nada o falla, responde
   * `ENTRENADOR_OCUPADO`, nunca un 500.
   */
  private async errorDeEscritura(
    academiaId: string,
    error: unknown,
    bloque: BloqueDeClase | null,
    excluirId: string | null,
  ): Promise<unknown> {
    const restriccion = restriccionDeUnicidadViolada(error);
    const choque = restriccion === null ? undefined : CHOQUE_POR_RESTRICCION[restriccion];
    if (choque === undefined) return error;
    if (
      choque === 'ENTRENADOR_OCUPADO' &&
      bloque !== null &&
      (await this.hayClaseDelMismoNivel(academiaId, bloque, excluirId))
    ) {
      return errorDeChoque('CLASE_DUPLICADA');
    }
    return errorDeChoque(choque);
  }

  /** ¿Hay otra clase activa del mismo nivel en el bloque? Solo afina el 409; ante cualquier fallo responde que no. */
  private async hayClaseDelMismoNivel(
    academiaId: string,
    bloque: BloqueDeClase,
    excluirId: string | null,
  ): Promise<boolean> {
    try {
      return await this.baseDatos.conAcademia(academiaId, async (tx) => {
        const filas = await tx.cliente.$queryRaw<{ duplicada: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM clases
                          WHERE academia_id = ${tx.academiaId}::uuid AND activo AND nivel = ${bloque.nivel}::nivel_natacion
                            AND dia_semana = ${bloque.diaSemana}::smallint AND hora_inicio = ${bloque.horaInicio}::time(0)
                            AND id IS DISTINCT FROM ${excluirId}::uuid) AS duplicada`;
        return filas[0]?.duplicada === true;
      });
    } catch (error) {
      this.registro.warn(
        { error: errorParaRegistro(error) },
        'No se pudo comprobar si había una clase del mismo nivel; se responde ENTRENADOR_OCUPADO',
      );
      return false;
    }
  }

  private async actualizarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    idPedido: string,
    pedido: ActualizarClase,
    ip: string | null,
    bloque: { actual: (BloqueDeClase & { id: string }) | null },
  ): Promise<Clase> {
    // Si se pide un entrenador, su fila se bloquea junto con la del actor, antes de cualquier fila de `clases` (ver `crear`).
    const { objetivo } = await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: pedido.entrenadorId?.toLowerCase(), registro: this.registro, ip },
    );
    if (!PATRON_UUID.test(idPedido)) throw noEncontrado();
    const id = idPedido.toLowerCase();
    // La hora primero y la clase después (038b, criterio 33). La hora de una clase no cambia nunca, así que se lee antes de bloquear.
    const horaDeLaClase = await leerHoraDeClase(tx, id);
    if (horaDeLaClase === undefined) throw noEncontrado();
    await bloquearHorasParaCupo(tx, [horaDeLaClase]);
    const guardada = await bloquearClase(tx, id);
    if (!guardada) throw noEncontrado();
    bloque.actual = { id, nivel: guardada.nivel, diaSemana: guardada.diaSemana, horaInicio: guardada.horaInicio };

    // La vigencia (031a) se lee aparte de `bloquearClase` (DT-3), de la fila ya bloqueada; «ahora» después del bloqueo (criterio 4).
    const ahora = this.reloj.ahora();
    const vigenciaGuardada = (await leerVigenciaDeClases(tx, [id])).get(id);
    if (!vigenciaGuardada) throw new Error('La clase bloqueada no devolvió su vigencia.');
    const vigencia = cambiosDeVigencia(vigenciaEnMeses(vigenciaGuardada), pedido);
    if (vigencia.invertida !== null) throw vigenciaInvertida(vigencia.invertida);

    const cambios = cambiosPedidosClase(guardada, pedido);
    const cambiaElEntrenador = cambios.campos.includes('entrenadorId');
    const reactiva = esReactivacion(guardada, cambios.resultante);
    if (cambiaElEntrenador) {
      if (!esEntrenadorActivo(objetivo)) throw entrenadorNoValido();
    } else if (reactiva) {
      // Reactivar con el mismo entrenador: la clase no vuelve a tomar su fila, así que no se bloquea (decisión D11).
      if (!(await this.esEntrenadorValido(tx, cambios.resultante.entrenadorId))) throw entrenadorNoValido();
    }
    if (cambios.campos.length === 0 && vigencia.campos.length === 0) return this.leerClase(tx, id);

    // Los índices únicos parciales solo cubren las clases activas: una clase que queda inactiva no choca con nadie.
    if (cambios.resultante.activo && (cambiaElEntrenador || reactiva)) {
      const choque = await this.buscarChoque(tx, {
        nivel: guardada.nivel,
        diaSemana: guardada.diaSemana,
        horaInicio: guardada.horaInicio,
        entrenadorId: cambios.resultante.entrenadorId,
        excluirId: id,
      });
      if (choque) throw errorDeChoque(choque);
    }

    // DR-5 de 004 (criterio 42 de 005): los inscritos se cuentan DESPUÉS de bloquear la hora y la clase (arriba), así que un envío simultáneo a esa hora se ordena con este cambio: o entra primero y se
    // cuenta, o entra después y ya ve la clase inactiva. No se desactiva una clase con inscritos: primero hay que moverlos o cancelar sus solicitudes.
    const despues: Record<string, unknown> = { ...cambios.despues, ...vigencia.despues };
    if (guardada.activo && !cambios.resultante.activo) {
      const inscritos = (await contarInscritos(tx, [id], ahora)).get(id) ?? 0;
      if (inscritos > 0) throw claseConInscritos(inscritos);
    }

    // 031a (criterio 4): ningún mes con ocupación de la clase puede quedar fuera de la vigencia nueva. La ocupación se cuenta con la clase ya bloqueada.
    if (vigencia.campos.length > 0) {
      const fuera = mesesFueraDeVigencia(await mesesConOcupacion(tx, id, ahora), vigencia.resultante);
      if (fuera.length > 0) throw vigenciaConInscritos(fuera);
    }

    // `actualizado_en` es, además, desde cuándo valen el entrenador, el estado y la vigencia (035a, DT-21): la asistencia de los entrenadores no juzga una sesión empezada antes. Solo se escribe si cambió alguno de los tres.
    const actualizadas = await tx.cliente.$queryRaw<{ id: string }[]>`
      UPDATE clases
         SET entrenador_id = ${cambios.resultante.entrenadorId}::uuid, activo = ${cambios.resultante.activo}, vigencia_inicio = ${fechaDeInicioDeVigencia(vigencia.resultante.vigenciaInicio)}::date,
             vigencia_fin = ${fechaDeFinDeVigencia(vigencia.resultante.vigenciaFin)}::date, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
      RETURNING id::text AS id`;
    if (actualizadas.length !== 1) throw new Error('La clase bloqueada no devolvió fila al actualizarla.');
    const clase = await this.leerClase(tx, id);
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CLASE_ACTUALIZADA',
      entidad: 'clase',
      entidadId: id,
      datosAntes: { ...cambios.antes, ...vigencia.antes },
      datosDespues: despues,
      ip,
    });
    return clase;
  }

  /**
   * ¿Es `entrenadorId` un usuario de la academia con rol `ENTRENADOR` y estado `ACTIVO`? Una lectura simple, sin bloquear su fila
   * (decisión D11 de 004): solo para reactivar una clase con el mismo entrenador, cuya fila la clase no vuelve a tomar. Nunca se
   * bloquea `usuarios` después de `clases`.
   */
  private async esEntrenadorValido(tx: TransaccionAcademia, entrenadorId: string): Promise<boolean> {
    const filas = await tx.cliente.$queryRaw<{ valido: boolean }[]>`
      SELECT (rol = 'ENTRENADOR'::rol_usuario AND estado = 'ACTIVO'::estado_usuario) AS valido
        FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${entrenadorId}::uuid`;
    return filas[0]?.valido === true;
  }

  /**
   * Qué choca con una clase activa en ese bloque (sin contar a `excluirId`): primero otra clase activa del mismo nivel
   * (`CLASE_DUPLICADA`) y, si no, otra del mismo entrenador (`ENTRENADOR_OCUPADO`). Los índices únicos parciales lo garantizan; esto
   * solo decide el código del error.
   */
  private async buscarChoque(
    tx: TransaccionAcademia,
    bloque: {
      nivel: NivelNatacion;
      diaSemana: number;
      horaInicio: string;
      entrenadorId: string;
      excluirId: string | null;
    },
  ): Promise<Choque | null> {
    const filas = await tx.cliente.$queryRaw<{ duplicada: boolean; ocupado: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM clases
                      WHERE academia_id = ${tx.academiaId}::uuid AND activo AND nivel = ${bloque.nivel}::nivel_natacion
                        AND dia_semana = ${bloque.diaSemana}::smallint AND hora_inicio = ${bloque.horaInicio}::time(0)
                        AND id IS DISTINCT FROM ${bloque.excluirId}::uuid) AS duplicada,
             EXISTS (SELECT 1 FROM clases
                      WHERE academia_id = ${tx.academiaId}::uuid AND activo AND entrenador_id = ${bloque.entrenadorId}::uuid
                        AND dia_semana = ${bloque.diaSemana}::smallint AND hora_inicio = ${bloque.horaInicio}::time(0)
                        AND id IS DISTINCT FROM ${bloque.excluirId}::uuid) AS ocupado`;
    const fila = filas[0];
    if (fila?.duplicada) return 'CLASE_DUPLICADA';
    if (fila?.ocupado) return 'ENTRENADOR_OCUPADO';
    return null;
  }

  /** Varias clases de la academia con su entrenador (la misma consulta de `leerClase`, con `id = ANY(...)`). */
  private async leerClases(tx: TransaccionAcademia, ids: string[]): Promise<Clase[]> {
    const filas = await tx.cliente.$queryRaw<FilaClase[]>`
      SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
             to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
             c.activo, to_char(c.vigencia_inicio, 'YYYY-MM') AS vigencia_inicio,
               to_char(c.vigencia_fin, 'YYYY-MM') AS vigencia_fin, u.id::text AS entrenador_id, u.nombres AS entrenador_nombres,
             u.apellidos AS entrenador_apellidos, (u.estado = 'ACTIVO'::estado_usuario) AS entrenador_activo
        FROM clases c
        JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
       WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ANY(${ids}::uuid[])`;
    if (filas.length !== ids.length)
      throw new Error('No se encontraron todas las clases del lote que se acaban de escribir.');
    return filas.map(aClase);
  }

  /** Una clase de la academia con su entrenador (la misma consulta de la lista, de una sola fila). */
  private async leerClase(tx: TransaccionAcademia, id: string): Promise<Clase> {
    const filas = await tx.cliente.$queryRaw<FilaClase[]>`
      SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
             to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
             c.activo, to_char(c.vigencia_inicio, 'YYYY-MM') AS vigencia_inicio,
               to_char(c.vigencia_fin, 'YYYY-MM') AS vigencia_fin, u.id::text AS entrenador_id, u.nombres AS entrenador_nombres,
             u.apellidos AS entrenador_apellidos, (u.estado = 'ACTIVO'::estado_usuario) AS entrenador_activo
        FROM clases c
        JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
       WHERE c.academia_id = ${tx.academiaId}::uuid AND c.id = ${id}::uuid`;
    const fila = filas[0];
    if (!fila) throw new Error('No se encontró la clase que se acaba de leer o escribir.');
    return aClase(fila);
  }
}
