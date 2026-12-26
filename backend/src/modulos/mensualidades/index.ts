// Contrato público del módulo de mensualidades para las historias siguientes (spec 010a, «Reglas para las historias siguientes»):
//   registrarRenovacion(tx, deps, pedido)  el registro de una renovación dentro de la transacción de quien llama, con el orden de bloqueos de la
//     010a (actor → consultivo del DNI → alumno → matrículas → clases → ahora → escrituras → caja).
//   CierreDeMesService.cerrar(ahora?)  el cierre de mes (010b); lo llama `CierreDeMesTarea` (módulo `TareasMensualidadesModule`, cargado solo con
//     `TAREAS_PROGRAMADAS=activas`, la misma variable que controla la tarea de faltas de la 009b). El servicio está en `MensualidadesModule`, siempre cargado.
//   estadoDeMensualidad(entrada)  el estado de la mensualidad de un alumno en un mes (010b, pura).
// El cupo de un mes futuro (la 010d, las recuperaciones) se cuenta por día y hora con `matriculas/` (`ocupacion-por-hora.ts`) y la
// función `cupoLibre` de `dominio/cupo.ts`, después de `bloquearHorasParaCupo`.
export { MensualidadesModule } from './mensualidades.module';
export { registrarRenovacion } from './nucleo';
export { cupoLibre, cuposParaMostrar, hayCupo } from './dominio/cupo';
export { cotizarRenovacion } from './dominio/cotizacion';
export {
  estaPorVencer,
  mesAnterior,
  mesDeTexto,
  mesSiguiente,
  primerDiaDelMes,
  ultimoDiaDelMes,
} from './dominio/ventana';
export { coberturaPagada, mesesElegibles, type CoberturaPagada } from './dominio/meses';
export { CierreDeMesService, type ResultadoDelCierre } from './cierre-de-mes.service';
export { TareasMensualidadesModule } from './tareas-mensualidades.module';
export { estadoDeMensualidad, type EntradaDeEstado } from './dominio/estado';
// Las lecturas del estado de la mensualidad que reutiliza el dashboard (032, DT-4), las mismas del listado de 010b y del panel del alumno:
//   leerMensualidadesParaEstado(tx, meses, alumnoId), agruparPorMes(filas)  la lectura de las matrículas pagadas o en verificación y su agrupación por alumno y mes.
//   elegirMensualidades(entrada)  la mensualidad y el estado de un alumno en un mes (pura).
//   armarListado(entrada)  el listado completo (estados, filtros, totales y orden) sin cortar: el listado de 010b corta en 500 y R7 de la 034 en 5 000 (pura).
//   mesDeTexto, mesAnterior, mesSiguiente, primerDiaDelMes, ultimoDiaDelMes  el calendario de meses (`AAAA-MM`).
export { elegirMensualidades, type MensualidadDeUnMes as MensualidadElegible } from './dominio/mensualidad-elegida';
export {
  armarListado,
  type EntradaDeArmarListado,
  type FilaArmada,
  type FiltrosDelListado,
  type ListadoArmado,
} from './armar-listado';
export { agruparPorMes, leerMensualidadesParaEstado, type FilaDeMatricula } from './lectura-de-estado';
