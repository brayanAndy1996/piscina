import { type ActorDeAuditoria, type AlumnoDeAuditoria, periodoDeMeses, type RolUsuario } from '@aquagestion/contratos';
import { periodoEnPalabras } from '../../comun/periodo';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { CATALOGO, NOMBRE_DE_ACTOR_SIN_PERSONA } from './dominio/catalogo';
import { referenciasDeLosDatos } from './dominio/descripcion';
import {
  esObjeto,
  fechaEnPalabras,
  horaEnPalabras,
  idValido,
  NO_SE_PUEDE_MOSTRAR,
  nombreDelDia,
  nombreDelNivel,
  type PagoReferido,
  type TipoDeReferencia,
  YA_NO_EXISTE,
} from './dominio/formato';
import type { Registro } from './lectura';

/**
 * Los nombres de hoy de todo lo que refieren unos registros (spec 036, plan §4; criterio 16): una consulta por tabla con `= ANY`, nunca una por fila, siempre con
 * `academia_id`. De cada persona, solo nombres, apellidos, rol y estado (nunca el DNI).
 */

export const NOMBRE_DE_ROL: Readonly<Record<RolUsuario, string>> = {
  ADMIN: 'Administrador',
  SECRETARIA: 'Secretaria',
  ENTRENADOR: 'Entrenador',
  ALUMNO: 'Alumno',
};

interface Persona {
  id: string;
  nombres: string;
  apellidos: string;
  rol: RolUsuario;
  estado: 'ACTIVO' | 'INACTIVO';
}

interface Alumno {
  id: string;
  nombres: string;
  apellidos: string;
  estado: string;
}

/** Lo que se sabe del objeto de un registro: de quién es y cómo se llama. */
interface Objeto {
  id: string;
  alumno_id?: string | null;
  entrenador_id?: string | null;
  fecha?: string | null;
  anio?: number | null;
  mes?: number | null;
  meses?: number | null;
  estado?: string | null;
  concepto?: string | null;
  metodo?: string | null;
  monto?: string | null;
}

interface Clase {
  id: string;
  nivel: string;
  dia_semana: number;
  hora_inicio: string;
}

const inactivo = (estado: string): string => (estado === 'INACTIVO' ? ' (inactivo)' : '');
const porId = <T extends { id: string }>(filas: readonly T[]): Map<string, T> =>
  new Map(filas.map((fila) => [fila.id, fila]));

/** Consulta solo si hay algo que buscar. */
async function buscar<T extends { id: string }>(
  ids: ReadonlySet<string>,
  consulta: (ids: string[]) => Promise<T[]>,
): Promise<Map<string, T>> {
  return ids.size === 0 ? new Map() : porId(await consulta([...ids]));
}

export class Referencias {
  private constructor(
    private readonly objetos: ReadonlyMap<string, ReadonlyMap<string, Objeto>>,
    private readonly alumnoDeCuenta: ReadonlyMap<string, string>,
    private readonly alumnos: ReadonlyMap<string, Alumno>,
    private readonly personas: ReadonlyMap<string, Persona>,
    private readonly planes: ReadonlyMap<string, { id: string; nombre: string }>,
    private readonly clases: ReadonlyMap<string, Clase>,
    private readonly cajas: ReadonlyMap<string, { id: string; fecha: string; abierta_por: string }>,
    private readonly cierres: ReadonlyMap<string, { id: string; fecha: string }>,
  ) {}

  /** Lee lo que necesitan `registros`. Con `conDatos` (el detalle), también lo que refieren sus datos. */
  static async leer(tx: TransaccionAcademia, registros: readonly Registro[], conDatos: boolean): Promise<Referencias> {
    const academia = tx.academiaId;
    const porEntidad = new Map<string, Set<string>>();
    const referidos: Record<TipoDeReferencia, Set<string>> = {
      alumno: new Set(),
      persona: new Set(),
      plan: new Set(),
      clase: new Set(),
      caja: new Set(),
      cierre: new Set(),
    };
    for (const registro of registros) {
      const id = idValido(registro.entidadId);
      if (id !== null) {
        const ids = porEntidad.get(registro.entidad) ?? new Set<string>();
        porEntidad.set(registro.entidad, ids.add(id));
      }
      if (registro.actorTipo === 'USUARIO' && registro.actorId !== null) referidos.persona.add(registro.actorId);
      const operacion = CATALOGO.get(registro.accion);
      if (conDatos && operacion !== undefined) {
        for (const { tipo, id: referido } of referenciasDeLosDatos(operacion, registro)) referidos[tipo].add(referido);
      }
      // Quién llegó, cuando la marca ya no está.
      if (registro.entidad === 'asistencia_entrenador') {
        for (const lado of [registro.antes, registro.despues]) {
          const entrenador = esObjeto(lado) ? idValido(lado['entrenadorId']) : null;
          if (entrenador !== null) referidos.persona.add(entrenador);
        }
      }
    }
    const de = (entidad: string): ReadonlySet<string> => porEntidad.get(entidad) ?? new Set<string>();
    const tabla = async (entidad: string, consulta: (ids: string[]) => Promise<Objeto[]>) =>
      [entidad, await buscar(de(entidad), consulta)] as const;

    const objetos = new Map<string, ReadonlyMap<string, Objeto>>([
      await tabla(
        'pago',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT p.id::text AS id, p.alumno_id::text AS alumno_id, p.concepto::text AS concepto, p.metodo::text AS metodo, p.monto::text AS monto,
                 co.anio::int AS anio, co.mes::int AS mes, co.meses::int AS meses, cp.fecha::text AS fecha
            FROM pagos p
            LEFT JOIN cobros co ON co.academia_id = p.academia_id AND co.id = p.cobro_id AND co.academia_id = ${academia}::uuid
            LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id AND cp.academia_id = ${academia}::uuid
           WHERE p.academia_id = ${academia}::uuid AND p.id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'movimiento_caja',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT m.id::text AS id, c.fecha::text AS fecha, p.alumno_id::text AS alumno_id
            FROM movimientos_caja m
            JOIN cajas c ON c.academia_id = m.academia_id AND c.id = m.caja_id AND c.academia_id = ${academia}::uuid
            LEFT JOIN pagos p ON p.academia_id = m.academia_id AND p.id = m.pago_id AND p.academia_id = ${academia}::uuid
           WHERE m.academia_id = ${academia}::uuid AND m.id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'cobro',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes, meses::int AS meses
            FROM cobros WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'matricula',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes
            FROM matriculas WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'solicitud_inscripcion',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id
            FROM solicitudes_inscripcion WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'asistencia',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, fecha::text AS fecha
            FROM asistencias WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'asistencia_entrenador',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, entrenador_id::text AS entrenador_id, fecha::text AS fecha
            FROM asistencias_entrenador WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'pago_entrenador',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, entrenador_id::text AS entrenador_id
            FROM pagos_entrenadores WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'clase_particular',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, fecha::text AS fecha
            FROM clases_particulares WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'clase_recuperable',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id
            FROM clases_recuperables WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'solicitud_cambio_nivel',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id
            FROM solicitudes_cambio_nivel WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'propuesta_evaluacion',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes
            FROM propuestas_evaluacion WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'comentario_alumno',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id
            FROM comentarios_alumno WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'multimedia',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id, anio::int AS anio, mes::int AS mes, estado::text AS estado
            FROM multimedia WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
      await tabla(
        'consentimientos',
        (ids) => tx.cliente.$queryRaw<Objeto[]>`
          SELECT id::text AS id, alumno_id::text AS alumno_id
            FROM consentimientos WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
      ),
    ]);

    const conEntidad = (tipo: TipoDeReferencia, entidad: string): Set<string> =>
      new Set([...referidos[tipo], ...de(entidad)]);
    const planes = await buscar(
      conEntidad('plan', 'plan'),
      (ids) => tx.cliente.$queryRaw<{ id: string; nombre: string }[]>`
        SELECT id::text AS id, nombre FROM planes WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );
    const clases = await buscar(
      conEntidad('clase', 'clase'),
      (ids) => tx.cliente.$queryRaw<Clase[]>`
        SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio
          FROM clases WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );
    const cajas = await buscar(
      conEntidad('caja', 'caja'),
      (ids) => tx.cliente.$queryRaw<{ id: string; fecha: string; abierta_por: string }[]>`
        SELECT id::text AS id, fecha::text AS fecha, abierta_por::text AS abierta_por
          FROM cajas WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );
    const cierres = await buscar(
      conEntidad('cierre', 'cierre'),
      (ids) => tx.cliente.$queryRaw<{ id: string; fecha: string }[]>`
        SELECT id::text AS id, fecha::text AS fecha FROM cierres WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );

    const cuentas = de('usuario');
    const deCuentas =
      cuentas.size === 0
        ? []
        : await tx.cliente.$queryRaw<{ id: string; usuario_id: string }[]>`
            SELECT id::text AS id, usuario_id::text AS usuario_id
              FROM alumnos WHERE academia_id = ${academia}::uuid AND usuario_id = ANY(${[...cuentas]}::uuid[])`;
    const alumnoDeCuenta = new Map(deCuentas.map((fila) => [fila.usuario_id, fila.id]));

    const idsDeAlumnos = new Set([...referidos.alumno, ...de('alumno'), ...alumnoDeCuenta.values()]);
    const idsDePersonas = new Set([...referidos.persona, ...cuentas]);
    for (const filas of objetos.values()) {
      for (const fila of filas.values()) {
        if (fila.alumno_id) idsDeAlumnos.add(fila.alumno_id);
        if (fila.entrenador_id) idsDePersonas.add(fila.entrenador_id);
      }
    }
    for (const caja of cajas.values()) idsDePersonas.add(caja.abierta_por);

    const alumnos = await buscar(
      idsDeAlumnos,
      (ids) => tx.cliente.$queryRaw<Alumno[]>`
        SELECT id::text AS id, nombres, apellidos, estado::text AS estado
          FROM alumnos WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );
    const personas = await buscar(
      idsDePersonas,
      (ids) => tx.cliente.$queryRaw<Persona[]>`
        SELECT id::text AS id, nombres, apellidos, rol::text AS rol, estado::text AS estado
          FROM usuarios WHERE academia_id = ${academia}::uuid AND id = ANY(${ids}::uuid[])`,
    );

    return new Referencias(objetos, alumnoDeCuenta, alumnos, personas, planes, clases, cajas, cierres);
  }

  private objetoDe(registro: Registro): Objeto | undefined {
    const id = idValido(registro.entidadId);
    return id === null ? undefined : this.objetos.get(registro.entidad)?.get(id);
  }

  /** De qué alumno trata un registro, o `null`. Es la misma relación que usa el filtro por alumno. */
  alumno(registro: Registro): AlumnoDeAuditoria | null {
    const id = idValido(registro.entidadId);
    if (id === null) return null;
    const alumnoId =
      registro.entidad === 'alumno'
        ? id
        : registro.entidad === 'usuario'
          ? this.alumnoDeCuenta.get(id)
          : this.objetoDe(registro)?.alumno_id;
    const alumno = alumnoId ? this.alumnos.get(alumnoId) : undefined;
    return alumno === undefined
      ? null
      : { id: alumno.id, nombres: alumno.nombres, apellidos: alumno.apellidos, inactivo: alumno.estado === 'INACTIVO' };
  }

  /** Quién hizo la operación (criterios 5 y 6). */
  quien(registro: Registro): ActorDeAuditoria {
    const sinPersona = (nombre: string): ActorDeAuditoria => ({ nombre, rol: null, inactivo: false });
    if (registro.actorTipo === 'SUPERADMIN') return sinPersona(NOMBRE_DE_ACTOR_SIN_PERSONA.AQUAGESTION);
    if (registro.actorTipo === 'PUBLICO') return sinPersona(NOMBRE_DE_ACTOR_SIN_PERSONA.WEB);
    if (registro.actorTipo === 'SISTEMA' || registro.actorId === null) {
      return sinPersona(NOMBRE_DE_ACTOR_SIN_PERSONA.SISTEMA);
    }
    const persona = this.personas.get(registro.actorId);
    if (persona === undefined) return sinPersona(YA_NO_EXISTE);
    return {
      nombre: `${persona.nombres} ${persona.apellidos}`,
      rol: NOMBRE_DE_ROL[persona.rol],
      inactivo: persona.estado === 'INACTIVO',
    };
  }

  /** La IP, solo de lo que hizo alguien del personal (DT-8). */
  ip(registro: Registro): string | null {
    if (registro.actorTipo !== 'USUARIO' || registro.actorId === null) return null;
    const persona = this.personas.get(registro.actorId);
    return persona === undefined || persona.rol === 'ALUMNO' ? null : registro.ip;
  }

  /** El nombre de hoy de lo referido, o `null` si ya no existe. */
  nombre = (tipo: TipoDeReferencia, id: string): string | null => {
    if (tipo === 'alumno' || tipo === 'persona') {
      const persona = tipo === 'alumno' ? this.alumnos.get(id) : this.personas.get(id);
      return persona === undefined ? null : `${persona.nombres} ${persona.apellidos}${inactivo(persona.estado)}`;
    }
    if (tipo === 'plan') return this.planes.get(id)?.nombre ?? null;
    if (tipo === 'clase') {
      const clase = this.clases.get(id);
      if (clase === undefined) return null;
      const palabras = [
        nombreDelNivel(clase.nivel),
        `${nombreDelDia(clase.dia_semana)} ${horaEnPalabras(clase.hora_inicio)}`,
      ];
      return palabras.join(', ');
    }
    if (tipo === 'caja') {
      const caja = this.cajas.get(id);
      if (caja === undefined) return null;
      const persona = this.personas.get(caja.abierta_por);
      const de = persona === undefined ? '' : `, de ${persona.nombres} ${persona.apellidos}`;
      return `Caja del ${fechaEnPalabras(caja.fecha)}${de}`;
    }
    const cierre = this.cierres.get(id);
    return cierre === undefined ? null : `Cierre del ${fechaEnPalabras(cierre.fecha)}`;
  };

  /** El pago del registro, para lo que este no guarda. */
  pago(registro: Registro): PagoReferido | 'NO_EXISTE' | null {
    if (registro.entidad !== 'pago' || idValido(registro.entidadId) === null) return null;
    const pago = this.objetoDe(registro);
    return pago?.concepto && pago.metodo && pago.monto
      ? { concepto: pago.concepto, metodo: pago.metodo, monto: pago.monto }
      : 'NO_EXISTE';
  }

  /** «Sobre qué fue» (criterio 6): sin valores, nombres de hoy. `null` si no hay nada que decir más allá del alumno. */
  sobre(registro: Registro): string | null {
    const { entidad } = registro;
    const fijo = SOBRE_FIJO.get(entidad);
    if (fijo !== undefined) return fijo;
    if (entidad === 'alumno' || !ENTIDADES_CON_ID.has(entidad)) return null;
    const id = idValido(registro.entidadId);
    if (id === null) return NO_SE_PUEDE_MOSTRAR;
    if (entidad === 'plan') return this.sobrePlan(registro, id);
    if (entidad === 'clase') {
      const clase = this.nombre('clase', id);
      return clase === null ? YA_NO_EXISTE : `Clase de ${clase}`;
    }
    if (entidad === 'caja') return this.nombre('caja', id) ?? YA_NO_EXISTE;
    if (entidad === 'cierre') return this.nombre('cierre', id) ?? YA_NO_EXISTE;
    if (entidad === 'usuario') {
      const persona = this.nombre('persona', id);
      return persona === null ? YA_NO_EXISTE : `Cuenta de ${persona}`;
    }
    if (entidad === 'asistencia_entrenador') return this.sobreLlegada(registro);
    const objeto = this.objetoDe(registro);
    return objeto === undefined ? YA_NO_EXISTE : this.sobreObjeto(entidad, objeto);
  }

  private sobrePlan(registro: Registro, id: string): string {
    const hoy = this.planes.get(id);
    if (hoy !== undefined) return hoy.nombre;
    // Un plan eliminado sale con el nombre que guardó el registro.
    for (const lado of [registro.despues, registro.antes]) {
      const nombre = esObjeto(lado) ? lado['nombre'] : undefined;
      if (typeof nombre === 'string') return `${nombre} (eliminado)`;
    }
    return YA_NO_EXISTE;
  }

  private sobreLlegada(registro: Registro): string {
    const marca = this.objetoDe(registro);
    let entrenadorId = marca?.entrenador_id ?? null;
    for (const lado of [registro.despues, registro.antes]) {
      entrenadorId ??= esObjeto(lado) ? idValido(lado['entrenadorId']) : null;
    }
    const nombre = entrenadorId === null ? null : this.nombre('persona', entrenadorId);
    if (nombre === null) return YA_NO_EXISTE;
    const dia = fechaEnPalabras(marca?.fecha);
    return dia === null ? `Llegada de ${nombre}` : `Llegada de ${nombre} del ${dia}`;
  }

  private sobreObjeto(entidad: string, objeto: Objeto): string | null {
    const { anio, mes, meses, fecha } = objeto;
    const primerMes = anio && mes ? `${anio}-${String(mes).padStart(2, '0')}` : null;
    const delMes = (nombre: string): string => {
      if (primerMes === null) return nombre;
      const palabras = periodoEnPalabras(periodoDeMeses(primerMes, meses ?? 1));
      return `${nombre} de ${palabras}`;
    };
    const delDia = (nombre: string): string => {
      const dia = fechaEnPalabras(fecha);
      return dia === null ? nombre : `${nombre} del ${dia}`;
    };
    switch (entidad) {
      case 'pago':
        return primerMes === null ? delDia('Pago de clase particular') : delMes('Pago');
      case 'movimiento_caja':
        return delDia('Movimiento de la caja');
      case 'cobro':
        return delMes('Cobro');
      case 'matricula':
        return delMes('Mensualidad');
      case 'solicitud_inscripcion':
        return 'Solicitud de inscripción';
      case 'asistencia':
        return delDia('Asistencia');
      case 'clase_particular':
        return delDia('Clase particular');
      case 'clase_recuperable':
        return 'Clases recuperables';
      case 'solicitud_cambio_nivel':
        return 'Cambio de nivel';
      case 'propuesta_evaluacion':
        return delMes('Evaluación');
      case 'comentario_alumno':
        return 'Comentario';
      case 'multimedia':
        return objeto.estado === 'ELIMINADA' || objeto.estado === 'DESCARTADA' ? 'Foto (borrada)' : delMes('Foto');
      case 'consentimientos':
        return 'Permiso de uso de imagen';
      case 'pago_entrenador': {
        const nombre = objeto.entrenador_id ? this.nombre('persona', objeto.entrenador_id) : null;
        return nombre === null ? YA_NO_EXISTE : `Pago a ${nombre}`;
      }
      default:
        return null;
    }
  }
}

/** Lo que no tiene un objeto que buscar. */
const SOBRE_FIJO: ReadonlyMap<string, string> = new Map([
  ['configuracion', 'Configuración'],
  ['cupos_por_hora', 'Cupos por hora'],
  ['logo_academia', 'Logo de la academia'],
  ['qr_yape_academia', 'QR de Yape'],
  ['reporte', 'Inscripciones en línea'],
  ['auditoria', 'Auditoría'],
]);

const ENTIDADES_CON_ID: ReadonlySet<string> = new Set([
  'pago',
  'movimiento_caja',
  'cobro',
  'matricula',
  'solicitud_inscripcion',
  'asistencia',
  'asistencia_entrenador',
  'pago_entrenador',
  'clase_particular',
  'clase_recuperable',
  'solicitud_cambio_nivel',
  'propuesta_evaluacion',
  'comentario_alumno',
  'multimedia',
  'consentimientos',
  'usuario',
  'plan',
  'clase',
  'caja',
  'cierre',
]);
