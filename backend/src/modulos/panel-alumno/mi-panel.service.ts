import { Inject, Injectable } from '@nestjs/common';
import {
  edadEnFecha,
  type MensualidadDelPanel,
  type MiPanel,
  miPanelSchema,
  type MisClasesPorProgramar,
  misClasesPorProgramarSchema,
  type MisCierres,
  misCierresSchema,
  type MisRecuperables,
  misRecuperablesSchema,
  type MisRecuperaciones,
  misRecuperacionesSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDeLaSesion } from '../alumnos';
import { leerCierresDelAlumno } from '../cierres';
import { leerConfiguracion } from '../configuracion/lectura';
import {
  aMiClaseRecuperable,
  leerClasesDelMes,
  leerHabilitacionesDelPanel,
  leerRecuperacionesDelPanel,
} from '../recuperables';
import { elegirMensualidades } from '../mensualidades/dominio/mensualidad-elegida';
import { mesAnterior, mesDeTexto, mesSiguiente, textoDelMes, ultimoDiaDelMes } from '../mensualidades/dominio/ventana';
import {
  agruparPorMes,
  claveDelMes,
  type FilaDeMatricula,
  indiceDelMes,
  leerMensualidadesParaEstado,
  leerMesesPagados,
  type MensualidadDeUnMes,
} from '../mensualidades/lectura-de-estado';
import { coberturaPagada } from '../mensualidades/dominio/meses';
import { mesesDeAsistencia } from './dominio/mensualidad-del-panel';

/**
 * El resumen del panel del alumno y del apoderado (spec 011, criterios 6 a 11; HU-06, D-08, D-14). Una sola transacción de la academia de la sesión, solo de lectura y
 * sin bloqueos: el alumno de la cuenta de la sesión (única fuente del alumno, criterio 2), la configuración (`diasPorVencer`, sin caché), las mensualidades de M−1, M y
 * M+1 con la misma lectura del listado de recepción (DT-4) y los meses con una mensualidad pagada. «Hoy» es la fecha de Lima del reloj de la aplicación, tomada una
 * vez antes de abrir la transacción. La respuesta no lleva ningún id (DT-6) y se valida con `miPanelSchema`: si sobrara una clave, falla en lugar de filtrarla. No audita.
 */
@Injectable()
export class MiPanelService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(MiPanelService.name);
  }

  /** El mes en curso de Lima, `AAAA-MM`, con el reloj de la aplicación. */
  mesEnCurso(): string {
    return hoyEnLima(this.reloj.ahora()).slice(0, 7);
  }

  /**
   * Los cierres y recuperaciones del alumno de la sesión (spec 017b, criterio 36; HU-41, D-14): las ocurrencias cerradas desde el primer día del mes en curso de Lima que están incluidas en sus
   * matrículas `VIGENTE` del mes en curso o del siguiente, con su recuperación o `null`. Solo lectura y sin ids; se valida con `misCierresSchema`.
   */
  async cierres(academiaId: string, usuarioId: string): Promise<MisCierres> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const mesEnCurso = Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7));
    const cierres = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        return leerCierresDelAlumno(tx, alumno.id, { desde: `${hoy.slice(0, 7)}-01`, mesEnCurso });
      },
      { aislamiento: 'RepeatableRead' },
    );
    return misCierresSchema.parse({ hoy, cierres });
  }

  /**
   * Las clases recuperables del alumno de la sesión (spec 018a, criterio 13; HU-35, D-14): las habilitaciones `VIGENTE`, `AGOTADA` o `VENCIDA` (no las anuladas) con fecha límite de los últimos 60 días o
   * posterior, por fecha límite. Solo lectura y sin ids ni quién autorizó; se valida con `misRecuperablesSchema`. «Hoy» es el de Lima del reloj de la aplicación.
   */
  async recuperables(academiaId: string, usuarioId: string): Promise<MisRecuperables> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        return leerHabilitacionesDelPanel(tx, alumno.id, ahora);
      },
      { aislamiento: 'RepeatableRead' },
    );
    return misRecuperablesSchema.parse({ hoy, claseRecuperables: filas.map((fila) => aMiClaseRecuperable(fila, hoy)) });
  }

  /**
   * Las recuperaciones agendadas del alumno de la sesión (spec 018b, criterio 36; HU-36, D-14): las de todos los estados con fecha desde el primer día del mes anterior, por fecha y hora, con el entrenador
   * de su clase. Solo lectura y sin ids ni el motivo de la cancelación; se valida con `misRecuperacionesSchema`. «Hoy» es el de Lima del reloj de la aplicación.
   */
  async recuperacionesAgendadas(academiaId: string, usuarioId: string): Promise<MisRecuperaciones> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const desde = `${textoDelMes(mesAnterior(mesDeTexto(hoy.slice(0, 7))))}-01`;
    const recuperaciones = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        return leerRecuperacionesDelPanel(tx, alumno.id, desde, ahora);
      },
      { aislamiento: 'RepeatableRead' },
    );
    return misRecuperacionesSchema.parse({ hoy, recuperaciones });
  }

  /**
   * Las clases del mes en curso que al alumno de la sesión le faltan programar (spec 045b, criterio 32; P-4, D-14): la misma cuenta de la ficha de recepción (`leerClasesDelMes`, criterio 4). Sin mensualidad
   * vigente del mes (o con el alumno `INACTIVO`, a quien no se le asigna ninguna), 0 y el último día del mes. Solo lectura y sin ids; se valida con `misClasesPorProgramarSchema`.
   */
  async clasesPorProgramar(academiaId: string, usuarioId: string): Promise<MisClasesPorProgramar> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const mes = anioYMesEnLima(ahora);
    const delMes = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        if (alumno.estado === 'INACTIVO') return undefined;
        const [propio] = await leerClasesDelMes(tx, { mes, ahora, hoy, alumnoId: alumno.id });
        return propio;
      },
      { aislamiento: 'RepeatableRead' },
    );
    return misClasesPorProgramarSchema.parse({
      hoy,
      hasta: delMes?.fechaFin ?? ultimoDiaDelMes(mes),
      porProgramar: delMes?.porAsignar ?? 0,
    });
  }

  async resumen(academiaId: string, usuarioId: string): Promise<MiPanel> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const mesEnCurso = hoy.slice(0, 7);
    const enCurso = mesDeTexto(mesEnCurso);
    const anterior = mesAnterior(enCurso);
    const siguiente = mesSiguiente(enCurso);

    const leido = await this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
      const configuracion = await leerConfiguracion(tx, { registro: this.registro });
      const filas = await leerMensualidadesParaEstado(tx, [anterior, enCurso, siguiente], alumno.id);
      const pagados = await tx.cliente.$queryRaw<{ anio: number; mes: number }[]>`
        SELECT DISTINCT anio::int AS anio, mes::int AS mes
          FROM matriculas
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND estado IN ('VIGENTE', 'FINALIZADA')
           AND (anio::int * 12 + mes::int - 1) <= ${indiceDelMes(enCurso)}::int`;
      const mesesPagados = (await leerMesesPagados(tx, enCurso, alumno.id)).get(alumno.id) ?? [];
      return { alumno, diasPorVencer: configuracion.diasPorVencer, filas, pagados, mesesPagados };
    });

    const { alumno } = leido;
    const elegidas = elegirMensualidades({
      hoy,
      mes: mesEnCurso,
      diasPorVencer: leido.diasPorVencer,
      meses: agruparPorMes(leido.filas).get(alumno.id) ?? new Map<string, MensualidadDeUnMes>(),
    });
    return miPanelSchema.parse({
      hoy,
      mesEnCurso,
      alumno: {
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        dni: alumno.dni,
        nivel: alumno.nivel,
        edad: edadEnFecha(alumno.fechaNacimiento, hoy),
        estado: alumno.estado,
      },
      mensualidad: {
        estado: elegidas.estado,
        actual: elegidas.actual === null ? null : aMensualidadDelPanel(elegidas.actual),
        siguiente:
          elegidas.siguiente === null
            ? null
            : { ...aMensualidadDelPanel(elegidas.siguiente.fila), estado: elegidas.siguiente.estado },
        ...coberturaPagada(leido.mesesPagados, hoy),
      },
      mesesDeAsistencia: mesesDeAsistencia(
        mesEnCurso,
        leido.pagados.map((fila) => textoDelMes(fila)),
      ),
    });
  }
}

/** Una mensualidad del panel: sin los ids que trae la lectura (matrícula, plan y clases) y con las clases restantes. */
function aMensualidadDelPanel(fila: FilaDeMatricula): MensualidadDelPanel {
  return {
    mes: claveDelMes({ anio: fila.anio, mes: fila.mes }),
    plan: { nombre: fila.plan_nombre },
    clases: fila.clases.map(({ diaSemana, horaInicio, horaFin }) => ({ diaSemana, horaInicio, horaFin })),
    clasesUsadas: fila.clases_usadas,
    clasesTotales: fila.clases_totales,
    clasesRestantes: fila.clases_totales - fila.clases_usadas,
    desde: fila.desde,
    hasta: fila.hasta,
  };
}
