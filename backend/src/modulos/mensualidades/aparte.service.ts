import { Inject, Injectable } from '@nestjs/common';
import {
  type AlumnoPorEmpezar,
  type AlumnoPorReactivar,
  type MensualidadesAparte,
  mensualidadesAparteSchema,
  type NivelNatacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerConfiguracion } from '../configuracion/lectura';
import { evaluarCuenta } from '../cuentas/lectura';
import { armarListado } from './armar-listado';
import { coberturaPagada, mesDeIndice } from './dominio/meses';
import { type MesDeCalendario, mesAnterior, mesDeTexto, mesSiguiente, primerDiaDelMes } from './dominio/ventana';
import { claveDelMes, indiceDelMes, leerMensualidadesParaEstado, leerMesesPagados } from './lectura-de-estado';

/** Como mucho estos alumnos por lista; `hayMas` avisa si había más. */
export const MAXIMO_POR_LISTA_APARTE = 500;

const COMPARADOR = new Intl.Collator('es');

interface Persona {
  readonly alumnoId: string;
  readonly nombres: string;
  readonly apellidos: string;
}

const porNombre = (a: Persona, b: Persona): number =>
  COMPARADOR.compare(a.apellidos, b.apellidos) ||
  COMPARADOR.compare(a.nombres, b.nombres) ||
  (a.alumnoId < b.alumnoId ? -1 : a.alumnoId > b.alumnoId ? 1 : 0);

function recortar<T extends Persona>(alumnos: T[]): { alumnos: T[]; hayMas: boolean } {
  alumnos.sort(porNombre);
  return { alumnos: alumnos.slice(0, MAXIMO_POR_LISTA_APARTE), hayMas: alumnos.length > MAXIMO_POR_LISTA_APARTE };
}

interface FilaPorEmpezar {
  alumno_id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  indice: number;
  plan_id: string;
  plan_nombre: string;
}

interface FilaPorReactivar {
  alumno_id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  inactivo: boolean;
  bloqueada_desde: string;
  pagado_hasta: string | null;
}

/**
 * Las dos listas que acompañan a «Mensualidades» (spec 043a, criterio 19; P-1, DT-6): «Por empezar», quienes no tienen ninguno de los cuatro estados en el mes en curso y sí un mes pagado que todavía no empieza
 * (el `proximoInicio` de la 039), y «Por reactivar», los bloqueados que ya pagaron (la misma función que decide el 403 y la reactivación). Los cuatro estados y sus totales no cambian. Solo lectura, sin
 * bloqueos y en una sola transacción de la academia de la sesión.
 */
@Injectable()
export class MensualidadesAparteService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(MensualidadesAparteService.name);
  }

  async listar(academiaId: string): Promise<MensualidadesAparte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const enCurso = mesDeTexto(hoy.slice(0, 7));
        const mesesPagados = await leerMesesPagados(tx, enCurso, null);
        const porEmpezar = await this.porEmpezar(tx, hoy, enCurso);
        const porReactivar = await this.porReactivar(tx, ahora, hoy, mesesPagados);
        return mensualidadesAparteSchema.parse({
          hoy,
          porEmpezar: recortar(porEmpezar),
          porReactivar: recortar(porReactivar),
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  private async porEmpezar(
    tx: TransaccionAcademia,
    hoy: string,
    enCurso: MesDeCalendario,
  ): Promise<AlumnoPorEmpezar[]> {
    // Los meses pagados posteriores a M, con el alumno y el plan. Las matrículas y los alumnos se leen una sola vez y se unen por hash, y el plan por su llave (`LATERAL … OFFSET 0`): no depende de las estadísticas.
    const futuros = await tx.cliente.$queryRaw<FilaPorEmpezar[]>`
      SELECT x.alumno_id::text AS alumno_id, x.nombres, x.apellidos, x.nivel::text AS nivel, x.indice::int AS indice,
             x.plan_id::text AS plan_id, p.plan_nombre
        FROM (SELECT a.id AS alumno_id, a.nombres, a.apellidos, a.nivel, m.indice, m.plan_id
                FROM (SELECT mm.alumno_id, mm.plan_id, (mm.anio::int * 12 + mm.mes::int - 1) AS indice
                        FROM matriculas mm
                       WHERE mm.academia_id = ${tx.academiaId}::uuid
                         AND mm.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula)
                         AND (mm.anio::int * 12 + mm.mes::int - 1) > ${indiceDelMes(enCurso)}::int
                      OFFSET 0) AS m
                FULL JOIN (SELECT al.id, al.nombres, al.apellidos, al.nivel FROM alumnos al
                            WHERE al.academia_id = ${tx.academiaId}::uuid AND al.estado IN ('ALUMNO_ACTIVO', 'ALUMNO_VENCIDO') OFFSET 0) AS a
                  ON a.id = m.alumno_id
              OFFSET 0) AS x
       CROSS JOIN LATERAL (SELECT pl.nombre AS plan_nombre FROM planes pl
                            WHERE pl.academia_id = ${tx.academiaId}::uuid AND pl.id = x.plan_id OFFSET 0) AS p
       WHERE x.alumno_id IS NOT NULL AND x.indice IS NOT NULL`;
    if (futuros.length === 0) return [];
    // Quien ya tiene un estado en el mes en curso no se repite: las mismas mensualidades y la misma decisión del listado, sin filtros.
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    const filas = await leerMensualidadesParaEstado(tx, [mesAnterior(enCurso), enCurso, mesSiguiente(enCurso)], null);
    const conEstado = new Set(
      armarListado({
        filas,
        hoy,
        mes: claveDelMes(enCurso),
        diasPorVencer: configuracion.diasPorVencer,
        filtros: {},
      }).alumnos.map(({ fila }) => fila.alumnoId),
    );
    // De cada alumno, su primer mes pagado posterior a M: el `proximoInicio`.
    const primeros = new Map<string, FilaPorEmpezar>();
    for (const fila of futuros) {
      const previo = primeros.get(fila.alumno_id);
      if (previo === undefined || fila.indice < previo.indice) primeros.set(fila.alumno_id, fila);
    }
    return [...primeros.values()]
      .filter((fila) => !conEstado.has(fila.alumno_id))
      .map((fila) => ({
        alumnoId: fila.alumno_id,
        nombres: fila.nombres,
        apellidos: fila.apellidos,
        nivel: fila.nivel,
        plan: { id: fila.plan_id, nombre: fila.plan_nombre },
        fechaInicio: primerDiaDelMes(mesDeIndice(fila.indice)),
      }));
  }

  private async porReactivar(
    tx: TransaccionAcademia,
    ahora: Date,
    hoy: string,
    mesesPagados: ReadonlyMap<string, readonly string[]>,
  ): Promise<AlumnoPorReactivar[]> {
    // Los bloqueos abiertos son pocos (solo se guardan cuando alguien bloqueado paga): los datos de cada uno salen de lecturas de conjunto, no de una consulta por alumno.
    const abiertos = await tx.cliente.$queryRaw<FilaPorReactivar[]>`
      SELECT al.id::text AS alumno_id, al.nombres, al.apellidos, al.nivel::text AS nivel, (al.estado = 'INACTIVO'::estado_alumno) AS inactivo,
             to_char(b.bloqueada_desde, 'YYYY-MM-DD') AS bloqueada_desde, to_char(b.pagado_hasta, 'YYYY-MM-DD') AS pagado_hasta
        FROM bloqueos_cuenta b
        JOIN alumnos al ON al.academia_id = b.academia_id AND al.id = b.alumno_id AND al.estado <> 'CLIENTE'::estado_alumno
       WHERE b.academia_id = ${tx.academiaId}::uuid AND b.reactivada_en IS NULL`;
    if (abiertos.length === 0) return [];
    const enRevision = new Set(
      (
        await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
          SELECT DISTINCT alumno_id::text AS alumno_id FROM pagos
           WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE_VERIFICACION'::estado_pago AND cobro_id IS NOT NULL`
      ).map((fila) => fila.alumno_id),
    );
    return abiertos.flatMap((fila) => {
      const meses = mesesPagados.get(fila.alumno_id) ?? [];
      const ultimo = meses.at(-1);
      const cuenta = evaluarCuenta(
        {
          alumnoId: fila.alumno_id,
          inactivo: fila.inactivo,
          ultimoMesPagado: ultimo === undefined ? null : indiceDelMes(mesDeTexto(ultimo)),
          // Sin meses pagados no se puede reactivar, con o sin liberación.
          ultimaLiberacion: null,
          pagoEnRevision: enRevision.has(fila.alumno_id),
          bloqueo: { bloqueadaDesde: fila.bloqueada_desde, pagadoHasta: fila.pagado_hasta },
          // Un permiso no cambia si se puede reactivar: activarlo ya cierra el bloqueo (043b, criterio 30).
          mesesConPermiso: [],
        },
        ahora,
      );
      if (!cuenta.puedeReactivar) return [];
      return [
        {
          alumnoId: fila.alumno_id,
          nombres: fila.nombres,
          apellidos: fila.apellidos,
          nivel: fila.nivel,
          bloqueadaDesde: fila.bloqueada_desde,
          pagadoHasta: coberturaPagada(meses, hoy).pagadoHasta,
        },
      ];
    });
  }
}
