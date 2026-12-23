import type {
  ClaseDeLaOferta,
  MatriculaDelHorario,
  NivelNatacion,
  RespuestaCambioHorario,
} from '@aquagestion/contratos';
import { anioYMesEnLima } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { clasesFueraDeVigencia } from '../clases';
import { ordenDeClases } from '../clases/dominio/clase';
import { type ErrorDeSeleccion } from '../inscripciones/dominio/seleccion';
import { leerClasesVigentes, leerPlan } from '../inscripciones/lectura';
import { type ClaseElegida, clasesRestantes, type FilaDelHorario, leerHorarioDeLaMatricula } from '../matriculas';
import { cuposDelHorario } from './cupo-del-horario';
import { sePuedeCambiarElHorario } from './dominio/horario';
import { inicioDelMesEnLima, textoDelMes } from './dominio/ventana';
import { sinCupoParaRenovar } from './errores';
import {
  aClaseDeMensualidad,
  leerClasesDeLaMatricula,
  leerMatriculasParaElCambio,
  type MatriculaParaElCambio,
} from './lectura';

/**
 * Lo que el cambio de horario de una matrícula (010c) y el cambio de nivel directo con clases (029, criterio 2.6) comparten: la lectura de las matrículas modificables con su
 * oferta, el cupo de las clases que entran, la escritura del horario (`matricula_horarios`, 038a) y la respuesta. Una sola cuenta de cupo y una sola escritura, para que las dos rutas no puedan
 * diverger (RN-11). Nada de aquí toma bloqueos: quien llama ya los tomó, en el orden de bloqueos del criterio 39 de 010.
 */

export const ACCION_HORARIO_CAMBIADO = 'MATRICULA_HORARIO_CAMBIADO';

/** Un dato que las comprobaciones anteriores garantizan: si falta, es un error interno y no un caso de negocio. */
export function exigir<T>(valor: T | undefined, descripcion: string): T {
  if (valor === undefined) throw new Error(`Error interno del cambio de horario: falta ${descripcion}.`);
  return valor;
}

/**
 * Los errores de la selección sin la posición de la clase: el cuerpo de un rechazo no distingue una clase que no existe de una de otra academia ni cuál de
 * las pedidas falló (criterio 41), así que cada mensaje sale una sola vez, en el campo de la lista. La excepción es una clase de la academia que no se dicta
 * en el mes de la matrícula (031a, criterio 7): se ve y se encuentra con sus propios ids, así que conserva su posición (`claseIds.N`, en `conPosicion`).
 */
export function erroresUniformes(
  errores: readonly ErrorDeSeleccion[],
  conPosicion: ReadonlySet<string> = new Set(),
): ErrorDeSeleccion[] {
  const vistos = new Set<string>();
  const salida: ErrorDeSeleccion[] = [];
  for (const error of errores) {
    if (conPosicion.has(error.campo)) {
      salida.push(error);
    } else if (!vistos.has(error.mensaje)) {
      vistos.add(error.mensaje);
      salida.push({ campo: 'claseIds', mensaje: error.mensaje });
    }
  }
  return salida;
}

/**
 * Las clases que entran al cambio, ya bloqueadas, con `activo: false` las que no se dictan en el mes de la matrícula (031a, criterio 7, DT-3 y DT-7), y las posiciones
 * (`claseIds.N`, según `pedidas`) de esas clases, que el rechazo conserva (`erroresUniformes`). La vigencia se lee de las filas ya bloqueadas.
 */
export async function clasesDelCambioConVigencia<T extends { id: string; activo: boolean }>(
  tx: TransaccionAcademia,
  bloqueadas: readonly T[],
  pedidas: readonly string[],
  mes: { anio: number; mes: number },
): Promise<{ disponibles: T[]; conPosicion: Set<string> }> {
  const fuera = await clasesFueraDeVigencia(
    tx,
    bloqueadas.map((clase) => clase.id),
    mes,
  );
  const disponibles = bloqueadas.map((clase) => (fuera.has(clase.id) ? { ...clase, activo: false } : clase));
  const conPosicion = new Set(pedidas.flatMap((id, posicion) => (fuera.has(id) ? [`claseIds.${posicion}`] : [])));
  return { disponibles, conPosicion };
}

export interface MatriculaConOferta {
  readonly matricula: MatriculaDelHorario;
  /** ¿El plan de la matrícula se ofrece para el nivel pedido? */
  readonly planAplica: boolean;
}

/**
 * Las matrículas del alumno que `sePuedeCambiarElHorario` acepta con el «ahora» dado, por mes; de cada una, el plan tal como está hoy y las clases activas del `nivel`
 * pedido que ese plan deja elegir (día y franja), con el cupo de `cuposDelHorario` recortado a 0 (criterio 46 de 010). Con `vaciarSiElPlanNoAplica`, un plan que no
 * se ofrece para el `nivel` deja `clasesDelPlan` vacío (criterio 2.1 de 029). Sin bloquear, sin escribir y sin auditar.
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

  const salida: MatriculaConOferta[] = [];
  for (const matricula of matriculas) {
    // El plan de una matrícula existe siempre: la llave foránea compuesta (academia_id, plan_id) lo garantiza.
    const plan = exigir((await leerPlan(tx, matricula.planId)) ?? undefined, 'el plan de la matrícula');
    const planAplica = plan.nivelesAplicables.includes(nivel);
    const horario = await leerHorarioDeLaMatricula(tx, matricula.id);
    // Las clases vigentes en el mes de esta matrícula (031a, criterio 7): cada matrícula tiene su mes.
    const activas = (await leerClasesVigentes(tx, { anio: matricula.anio, mes: matricula.mes }))
      .filter((clase) => clase.nivel === nivel)
      .sort(ordenDeClases);
    // Con `vaciarSiElPlanNoAplica`, un plan que no vale para el nivel no ofrece nada, tampoco las filas sin clase.
    const sinOferta = entrada.vaciarSiElPlanNoAplica && !planAplica;
    const delPlan = sinOferta
      ? []
      : activas.filter(
          (clase) => plan.diasPermitidos.includes(clase.diaSemana) && plan.franjasPermitidas.includes(clase.horaInicio),
        );
    const { cupoLibrePorClase, esMesSiguiente, titulares } = await cuposDelHorario(tx, {
      alumnoId,
      mesDeLaMatricula: { anio: matricula.anio, mes: matricula.mes },
      mesEnCurso,
      ahora,
      clases: delPlan,
      propias: new Set(horario.flatMap((fila) => (fila.claseId === null ? [] : [fila.claseId]))),
    });
    salida.push({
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
        clasesDelPlan: sinOferta
          ? []
          : conFilasSinClase(
              delPlan.map((clase) => ({
                id: clase.id,
                nivel: clase.nivel,
                diaSemana: clase.diaSemana,
                horaInicio: clase.horaInicio,
                horaFin: clase.horaFin,
                cuposRestantes: Math.max(0, exigir(cupoLibrePorClase.get(clase.id), 'el cupo de una clase del plan')),
                conPrioridad: esMesSiguiente && titulares.has(clase.id),
              })),
              horario,
            ),
      },
    });
  }
  return salida;
}

/**
 * La oferta con las filas sin clase del horario actual (038a, criterio 12), para que la web no las pierda: van con `id: null`, sin cupo ni prioridad (no se pueden enviar en `claseIds`), en el orden
 * de día y hora de la oferta. No repite la que la oferta ya trae con clase (mismo nivel, día y hora).
 */
export function conFilasSinClase(
  oferta: readonly ClaseDeLaOferta[],
  horario: readonly FilaDelHorario[],
): ClaseDeLaOferta[] {
  const ofrecidas = new Set(oferta.map((clase) => `${clase.nivel}|${clase.diaSemana}|${clase.horaInicio}`));
  const sinClase = horario
    .filter((fila) => fila.claseId === null && !ofrecidas.has(`${fila.nivel}|${fila.diaSemana}|${fila.horaInicio}`))
    .map((fila) => ({
      id: null,
      nivel: fila.nivel,
      diaSemana: fila.diaSemana,
      horaInicio: fila.horaInicio,
      horaFin: fila.horaFin,
      cuposRestantes: 0,
      conPrioridad: false,
    }));
  if (sinClase.length === 0) return [...oferta];
  return [...oferta, ...sinClase].sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio));
}

/**
 * El cupo de cada clase que entra, para este alumno y en el mes de la matrícula (criterio 36 de 010); las que se quedan no se vuelven a comprobar. La misma cuenta que
 * la lectura (`leerMatriculasConOferta`). `SIN_CUPO` con las clases sin lugar si alguna no tiene cupo libre de 1 o más. Las clases deben estar bloqueadas con
 * `bloquearClasesParaCupo` (`aforos` es el aforo leído con ese bloqueo).
 */
export async function exigirCupoDeLasQueEntran(
  tx: TransaccionAcademia,
  entrada: {
    readonly alumnoId: string;
    readonly matricula: MatriculaParaElCambio;
    readonly mesEnCurso: { anio: number; mes: number };
    readonly ahora: Date;
    readonly entran: readonly string[];
    readonly aforos: ReadonlyMap<string, number>;
    readonly propias: ReadonlySet<string>;
  },
): Promise<void> {
  if (entrada.entran.length === 0) return;
  const { cupoLibrePorClase } = await cuposDelHorario(tx, {
    alumnoId: entrada.alumnoId,
    mesDeLaMatricula: { anio: entrada.matricula.anio, mes: entrada.matricula.mes },
    mesEnCurso: entrada.mesEnCurso,
    ahora: entrada.ahora,
    clases: entrada.entran.map((id) => ({
      id,
      aforo: exigir(entrada.aforos.get(id), 'una clase que entra, ya validada'),
    })),
    propias: entrada.propias,
  });
  const sinLugar = entrada.entran.filter(
    (id) => exigir(cupoLibrePorClase.get(id), 'el cupo de una clase que entra') < 1,
  );
  if (sinLugar.length > 0) throw sinCupoParaRenovar(sinLugar);
}

/** La matrícula tal como queda (criterio 35 de 010): sus clases, las que le quedan por usar sin cambios y las ocurrencias del nuevo horario que faltan. */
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
  // Del mes en curso se cuenta desde «ahora» (la clase de hoy cuenta si todavía no empezó); del siguiente, desde las 00:00 de Lima del día 1 (DT-6).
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
