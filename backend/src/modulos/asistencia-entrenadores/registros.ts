import {
  type AsistenciaPorEntrenador,
  type CifrasDeEntrenador,
  NIVELES,
  RESULTADOS_DE_SESION_DE_ENTRENADOR,
  type RegistroDeAsistenciaDeEntrenador,
  TOPE_DE_FILAS_DE_REPORTE,
} from '@aquagestion/contratos';
import { horaEnLima } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerCierresVigentesDelRango } from '../cierres/lectura';
// Desde la lectura y no desde el `index` del módulo: este importa `usuarios`, que ya importa la asistencia de los entrenadores.
import { leerClasesDelRango } from '../clases-particulares/lectura';
import { armarRegistros, cifrasDeRegistros, type RegistroRegistrado } from './dominio/registros';
import { leerAsistenciasDelRango, leerClases, leerEntrenadores, leerFaltas } from './lectura';

const ORDEN = new Intl.Collator('es');

const ordenDelResultado = (registro: RegistroRegistrado): number =>
  RESULTADOS_DE_SESION_DE_ENTRENADOR.indexOf(registro.resultado);

export interface RegistrosDeEntrenadores {
  /** Por fecha, hora, nivel y clase; la falta antes del reemplazo que la cubrió. */
  readonly registros: RegistroDeAsistenciaDeEntrenador[];
  /** Quien tiene registros o particulares, por apellidos y nombres. */
  readonly porEntrenador: AsistenciaPorEntrenador[];
  readonly totales: CifrasDeEntrenador;
  /** Había más particulares realizadas que el tope de un reporte: las cifras de particulares no están completas. */
  readonly demasiadasParticulares: boolean;
}

/**
 * Lo registrado de un periodo, con sus cifras (spec 035b; plan §5): la única lectura de R6 y de «Mi asistencia», para que cuadren. Lee las asistencias y las faltas (no la definición de sesión, DT-8), los cierres
 * vigentes y, para las particulares, `leerClasesDelRango` (016), la de R10. Todo de la academia de `tx` y, se entiende, en una transacción `REPEATABLE READ`. Sin bloquear ni escribir.
 * Con `entrenadorId`, solo lo suyo (las asistencias de los demás se leen para saber quién lo reemplazó).
 */
export async function leerRegistrosDeEntrenadores(
  tx: TransaccionAcademia,
  rango: { readonly desde: string; readonly hasta: string },
  ahora: Date,
  entrenadorId?: string,
): Promise<RegistrosDeEntrenadores> {
  const { desde, hasta } = rango;
  const cierres = await leerCierresVigentesDelRango(tx, desde, hasta);
  const asistencias = await leerAsistenciasDelRango(tx, desde, hasta);
  const faltas = await leerFaltas(tx, desde, hasta);
  const particulares = await leerClasesDelRango(
    tx,
    { desde, hasta, estado: 'REALIZADA', ...(entrenadorId === undefined ? {} : { entrenadorId }) },
    TOPE_DE_FILAS_DE_REPORTE,
  );
  const todos = armarRegistros({ ahora, asistencias, faltas, cierres });
  const registrados =
    entrenadorId === undefined ? todos : todos.filter((registro) => registro.entrenadorId === entrenadorId);

  const porPersona = new Map<string, { registros: RegistroRegistrado[]; particulares: number }>();
  const deLaPersona = (id: string) => {
    let suya = porPersona.get(id);
    if (!suya) porPersona.set(id, (suya = { registros: [], particulares: 0 }));
    return suya;
  };
  for (const registro of registrados) deLaPersona(registro.entrenadorId).registros.push(registro);
  for (const clase of particulares.clases) deLaPersona(clase.entrenador.id).particulares += 1;

  const entrenadores = await leerEntrenadores(tx);
  const persona = (id: string) => {
    const leida = entrenadores.get(id);
    if (!leida) throw new Error('El entrenador de un registro no devolvió fila.');
    return { nombres: leida.nombres, apellidos: leida.apellidos };
  };
  const niveles = new Map((await leerClases(tx)).map((clase) => [clase.id, clase.nivel]));
  const nivelDe = (claseId: string) => {
    const nivel = niveles.get(claseId);
    if (!nivel) throw new Error('La clase de un registro no devolvió fila.');
    return nivel;
  };

  const registros = registrados
    .map((registro) => ({ registro, nivel: nivelDe(registro.claseId) }))
    .sort(
      (a, b) =>
        a.registro.fecha.localeCompare(b.registro.fecha) ||
        a.registro.horaInicio.localeCompare(b.registro.horaInicio) ||
        NIVELES.indexOf(a.nivel) - NIVELES.indexOf(b.nivel) ||
        a.registro.claseId.localeCompare(b.registro.claseId) ||
        ordenDelResultado(a.registro) - ordenDelResultado(b.registro),
    );

  return {
    registros: registros.map(({ registro, nivel }) => ({
      fecha: registro.fecha,
      clase: { id: registro.claseId, nivel },
      horaInicio: registro.horaInicio,
      horaFin: registro.horaFin,
      entrenador: persona(registro.entrenadorId),
      resultado: registro.resultado,
      horaLlegada: registro.llegadaEn === null ? null : horaEnLima(registro.llegadaEn),
      estadoLlegada: registro.estadoLlegada,
      metodo: registro.metodo,
      reemplazadoPor: registro.reemplazadoPorId === null ? null : persona(registro.reemplazadoPorId),
    })),
    porEntrenador: [...porPersona]
      .map(([id, suyo]) => ({
        id,
        entrenador: persona(id),
        cifras: cifrasDeRegistros(suyo.registros, suyo.particulares),
      }))
      .sort(
        (a, b) =>
          ORDEN.compare(a.entrenador.apellidos, b.entrenador.apellidos) ||
          ORDEN.compare(a.entrenador.nombres, b.entrenador.nombres) ||
          a.id.localeCompare(b.id),
      )
      .map(({ entrenador, cifras }) => ({ entrenador, ...cifras })),
    totales: cifrasDeRegistros(registrados, particulares.clases.length),
    demasiadasParticulares: particulares.hayMas,
  };
}
