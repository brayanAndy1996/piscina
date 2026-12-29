import type {
  Bloque,
  DiaSemana,
  HoraDeLaOferta,
  MatriculaDelHorario,
  NivelNatacion,
  RespuestaCambioHorario,
} from '@aquagestion/contratos';
import { horaFinDe } from '@aquagestion/contratos';
import { anioYMesEnLima } from '../../comun/fechas';
import { sinCupoEnHoras } from '../../comun/errores';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerHorasAbiertas } from '../clases';
import { leerPlan } from '../inscripciones/lectura';
import {
  type ClaseElegida,
  claveDeDiaYHora,
  clasesRestantes,
  type DiaYHoraDelHorario,
  leerHorarioDeLaMatricula,
} from '../matriculas';
import { cuposDelHorario } from './cupo-del-horario';
import { sePuedeCambiarElHorario } from './dominio/horario';
import { indiceDeMes } from './dominio/meses';
import { inicioDelMesEnLima, textoDelMes } from './dominio/ventana';
import {
  aClaseDeMensualidad,
  leerClasesDeLaMatricula,
  leerMatriculasParaElCambio,
  type MatriculaParaElCambio,
} from './lectura';

/**
 * Lo que el cambio de horario de una matrícula (010c) y el cambio de nivel directo con horario (029, criterio 2.6) comparten: la lectura de las matrículas modificables con su oferta, el cupo de los días y
 * horas que entran, la escritura del horario (`matricula_horarios`) y la respuesta. Una sola cuenta de cupo y una sola escritura, para que las dos rutas no puedan diverger. Nada de aquí toma bloqueos:
 * quien llama ya los tomó, en el orden de bloqueos del criterio 39 de 010.
 */

export const ACCION_HORARIO_CAMBIADO = 'MATRICULA_HORARIO_CAMBIADO';

/** Un dato que las comprobaciones anteriores garantizan: si falta, es un error interno y no un caso de negocio. */
export function exigir<T>(valor: T | undefined, descripcion: string): T {
  if (valor === undefined) throw new Error(`Error interno del cambio de horario: falta ${descripcion}.`);
  return valor;
}

/**
 * Las horas abiertas en los días y franjas del plan, por día y hora: lo que se puede elegir al renovar o cambiar el horario (criterio 27). La hora de la clase no importa.
 */
export function horarioDelPlan(
  plan: { readonly diasPermitidos: readonly number[]; readonly franjasPermitidas: readonly string[] },
  abiertas: ReadonlyMap<string, number>,
): { diaSemana: DiaSemana; horaInicio: Bloque }[] {
  const dias = [...plan.diasPermitidos].sort((a, b) => a - b);
  const horas = [...abiertas.keys()].filter((hora) => plan.franjasPermitidas.includes(hora)).sort();
  return dias.flatMap((diaSemana) =>
    horas.map((hora) => ({ diaSemana: diaSemana as DiaSemana, horaInicio: hora as Bloque })),
  );
}

/** Une días y horas sin repetir, por día y hora (la oferta de varios planes). */
export function unirHorarios(
  listas: readonly (readonly { diaSemana: DiaSemana; horaInicio: Bloque }[])[],
): { diaSemana: DiaSemana; horaInicio: Bloque }[] {
  const vistos = new Map<string, { diaSemana: DiaSemana; horaInicio: Bloque }>();
  for (const fila of listas.flat()) vistos.set(claveDeDiaYHora(fila.diaSemana, fila.horaInicio), fila);
  return [...vistos.values()].sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio));
}

/** La forma de «Cambiar horario» de un día y una hora en el mes de una matrícula: el cupo libre (nunca negativo) y si el lugar le está apartado. */
function aHoraDeLaOferta(
  fila: { readonly diaSemana: DiaSemana; readonly horaInicio: Bloque },
  libre: number,
  conPrioridad: boolean,
): HoraDeLaOferta {
  return {
    diaSemana: fila.diaSemana,
    horaInicio: fila.horaInicio,
    horaFin: horaFinDe(fila.horaInicio),
    cuposRestantes: Math.max(0, libre),
    conPrioridad,
  };
}

export interface MatriculaConOferta {
  readonly matricula: MatriculaDelHorario;
  /** ¿El plan de la matrícula se ofrece para el nivel pedido? */
  readonly planAplica: boolean;
}

/**
 * Las matrículas del alumno que `sePuedeCambiarElHorario` acepta con el «ahora» dado (de M en adelante, 039c), por mes; de cada una, el plan tal como está hoy y las horas abiertas en sus días y franjas, con el
 * cupo de su mes (`cuposDelHorario`, una sola vez para todos los meses) recortado a 0 (criterio 46 de 010; 038b, criterio 27). Con `vaciarSiElPlanNoAplica`, un plan que no se ofrece para el `nivel` deja
 * `horasDelPlan` vacío (criterio 2.1 de 029). Sin bloquear, sin escribir y sin auditar.
 */
export async function leerMatriculasConOferta(
  tx: TransaccionAcademia,
  entrada: {
    readonly alumnoId: string;
    readonly nivel: NivelNatacion;
    readonly ahora: Date;
    readonly vaciarSiElPlanNoAplica: boolean;
  },
): Promise<MatriculaConOferta[]> {
  const { alumnoId, nivel, ahora } = entrada;
  const mesEnCurso = anioYMesEnLima(ahora);
  const matriculas = (await leerMatriculasParaElCambio(tx, alumnoId)).filter((matricula) =>
    sePuedeCambiarElHorario(matricula, mesEnCurso),
  );
  if (matriculas.length === 0) return [];
  const abiertas = await leerHorasAbiertas(tx);

  const datos = [];
  for (const matricula of matriculas) {
    // El plan de una matrícula existe siempre: la llave foránea compuesta (academia_id, plan_id) lo garantiza.
    const plan = exigir((await leerPlan(tx, matricula.planId)) ?? undefined, 'el plan de la matrícula');
    const planAplica = plan.nivelesAplicables.includes(nivel);
    const horario = await leerHorarioDeLaMatricula(tx, matricula.id);
    // Con `vaciarSiElPlanNoAplica`, un plan que no vale para el nivel no ofrece nada.
    const delPlan = entrada.vaciarSiElPlanNoAplica && !planAplica ? [] : horarioDelPlan(plan, abiertas);
    datos.push({ matricula, plan, planAplica, horario, delPlan });
  }
  const { libres, titulares } = await cuposDelHorario(tx, {
    renovacion: false,
    alumnoId,
    meses: datos.map(({ matricula }) => ({ anio: matricula.anio, mes: matricula.mes })),
    mesEnCurso,
    ahora,
    horario: unirHorarios(datos.map(({ delPlan }) => delPlan)),
    cupos: abiertas,
    propias: new Map(
      datos.map(({ matricula, horario }) => [
        indiceDeMes(matricula),
        new Set(horario.map((fila) => claveDeDiaYHora(fila.diaSemana, fila.horaInicio))),
      ]),
    ),
  });

  return datos.map(({ matricula, plan, planAplica, horario, delPlan }, i) => ({
    planAplica,
    matricula: {
      id: matricula.id,
      mes: textoDelMes(matricula),
      estado: matricula.estado === 'VIGENTE' ? 'VIGENTE' : 'EN_VERIFICACION',
      plan: {
        id: plan.id,
        nombre: plan.nombre,
        vecesPorSemana: plan.vecesPorSemana,
        diasPermitidos: [...plan.diasPermitidos],
        franjasPermitidas: [...plan.franjasPermitidas],
      },
      clases: horario.map(aClaseDeMensualidad),
      clasesTotales: matricula.clasesTotales,
      clasesUsadas: matricula.clasesUsadas,
      horasDelPlan: delPlan.map((fila) => {
        const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
        return aHoraDeLaOferta(
          fila,
          exigir(libres.get(clave)?.[i], 'el cupo de un día y hora de la oferta'),
          titulares[i]?.has(clave) === true,
        );
      }),
    },
  }));
}

/** Lo que entra en el horario de la matrícula de un mes. */
export interface CambioDeUnMes {
  readonly matricula: Pick<MatriculaParaElCambio, 'anio' | 'mes'>;
  readonly entran: readonly DiaYHoraDelHorario[];
  /** Las claves que la matrícula ya tiene: su propio lugar no cuenta. */
  readonly propias: ReadonlySet<string>;
}

/**
 * El cupo de cada día y hora que entra, para este alumno y en el mes de cada matrícula (criterio 36 de 010; 038b, criterio 27; 039c, criterio 42): los que se quedan no se vuelven a comprobar, aunque su hora esté
 * cerrada o pasada de cupo. La misma cuenta que la lectura (`leerMatriculasConOferta`), de todos los meses a la vez. Todo o nada: `SIN_CUPO` con los días y horas sin lugar, en el orden pedido, y, con `conMeses`,
 * los meses de cada uno. Las horas deben estar bloqueadas (`cupos` son los de ese bloqueo).
 */
export async function exigirCupoDeLasQueEntran(
  tx: TransaccionAcademia,
  entrada: {
    readonly alumnoId: string;
    readonly mesEnCurso: { anio: number; mes: number };
    readonly ahora: Date;
    readonly cupos: ReadonlyMap<string, number>;
    readonly cambios: readonly CambioDeUnMes[];
    readonly conMeses: boolean;
  },
): Promise<void> {
  const entran = new Map(
    entrada.cambios
      .flatMap((cambio) => cambio.entran)
      .map((fila) => [claveDeDiaYHora(fila.diaSemana, fila.horaInicio), fila]),
  );
  if (entran.size === 0) return;
  const meses = entrada.cambios.map(({ matricula }) => ({ anio: matricula.anio, mes: matricula.mes }));
  const { libres } = await cuposDelHorario(tx, {
    renovacion: false,
    alumnoId: entrada.alumnoId,
    meses,
    mesEnCurso: entrada.mesEnCurso,
    ahora: entrada.ahora,
    horario: [...entran.values()],
    cupos: entrada.cupos,
    propias: new Map(entrada.cambios.map((cambio) => [indiceDeMes(cambio.matricula), cambio.propias])),
  });
  const sinLugar = [...entran].flatMap(([clave, fila]) => {
    const llenos = entrada.cambios.flatMap((cambio, i) => {
      const entra = cambio.entran.some((f) => claveDeDiaYHora(f.diaSemana, f.horaInicio) === clave);
      const libre = entra ? exigir(libres.get(clave)?.[i], 'el cupo de lo que entra') : 1;
      return libre < 1 ? [textoDelMes(cambio.matricula)] : [];
    });
    return llenos.length === 0 ? [] : [{ ...fila, ...(entrada.conMeses ? { meses: llenos } : {}) }];
  });
  if (sinLugar.length > 0) throw sinCupoEnHoras(sinLugar);
}

/** La matrícula tal como queda (criterio 35 de 010): su horario, las clases que le quedan por usar sin cambios y las ocurrencias del nuevo horario que faltan. */
export async function responderMatricula(
  tx: TransaccionAcademia,
  matricula: MatriculaParaElCambio,
  mesEnCurso: { anio: number; mes: number },
  ahora: Date,
): Promise<RespuestaCambioHorario['matricula']> {
  const clases = await leerClasesDeLaMatricula(tx, matricula.id);
  // También los días sin clase cuentan: el alumno asiste igual (P4).
  const elegidas: ClaseElegida[] = clases.map((clase) => ({
    diaSemana: clase.diaSemana,
    horaInicio: clase.horaInicio,
  }));
  // Del mes en curso se cuenta desde «ahora» (la clase de hoy cuenta si todavía no empezó); de un mes futuro, desde las 00:00 de Lima del día 1 (DT-6).
  const esDelMesEnCurso = matricula.anio === mesEnCurso.anio && matricula.mes === mesEnCurso.mes;
  const desde = esDelMesEnCurso ? ahora : inicioDelMesEnLima({ anio: matricula.anio, mes: matricula.mes });
  return {
    id: matricula.id,
    mes: textoDelMes(matricula),
    clases,
    clasesTotales: matricula.clasesTotales,
    clasesUsadas: matricula.clasesUsadas,
    ocurrenciasRestantes: clasesRestantes(elegidas, desde),
  };
}
