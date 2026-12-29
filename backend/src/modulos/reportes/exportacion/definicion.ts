import type { Permiso } from '@aquagestion/contratos';
import type { SesionVerificada } from '../../autenticacion/tipos';
import type { ConsultaCruda } from '../acceso';
import type { DocumentoDeReporte } from './documento';

/** Lo que una función de documento necesita además de la lectura: la academia y quién pide el archivo (la persona de la sesión vigente). */
export interface ContextoDelArchivo {
  /** El nombre de la academia (`sesion.academia.nombre`). */
  readonly academia: string;
  readonly usuario: { readonly nombres: string; readonly apellidos: string };
}

/**
 * Lo que `ExportacionService` necesita saber de un reporte para exportarlo (spec 034, DT-5): cada reporte (los seis de dinero de la 033 y los de asistencia de la 034, y los que
 * vengan) se describe con su permiso, cómo resuelve su consulta, cómo la lee, cómo arma su documento y cómo se llama en el archivo. La cola, el orden de arranque, la señal y la
 * nueva comprobación de la sesión son los mismos para todos.
 *
 * `preparar` y `antesDeEntregar` son pasos opcionales (044): los reportes que no los tienen hacen las mismas esperas de siempre.
 */
export interface DefinicionDeReporte<Consulta, Lectura> {
  /** El permiso de la pantalla: con el turno, la sesión se vuelve a comprobar con él (`volverAVerificar`). */
  readonly permiso: Permiso;
  /** La ruta del reporte en el nombre del archivo: `{nombreCorto}-{nombreEnArchivo}-{periodo}.{ext}`. */
  readonly nombreEnArchivo: string;
  /** El acceso y los parámetros, antes de leer nada: lanza 403 o 400. Con el reloj de la aplicación. */
  resolver(sesion: SesionVerificada, cruda: ConsultaCruda): Consulta;
  /** Una sola lectura en la academia dada (la de la sesión), con la misma función y la misma validación del JSON. */
  leer(academiaId: string, consulta: Consulta): Promise<Lectura>;
  /**
   * Después de la lectura (con la transacción ya cerrada) y antes del documento: completa la lectura con lo que no sale de la base (044: las imágenes). Mira la señal de
   * la descarga abandonada entre un paso y otro.
   */
  preparar?(lectura: Lectura, academiaId: string, senal: AbortSignal): Promise<Lectura>;
  /** Con el archivo ya armado y la conexión viva, antes de enviarlo (044: la auditoría). Si falla, no hay archivo. */
  antesDeEntregar?(vigente: SesionVerificada, lectura: Lectura, ip: string | null): Promise<void>;
  /** El documento común del Excel y del PDF, puro. */
  documento(lectura: Lectura, contexto: ContextoDelArchivo): DocumentoDeReporte;
  /** El periodo aplicado de la respuesta como va en el nombre del archivo: `{desde}-al-{hasta}` (con un solo mes, como R7 de la 034, solo `{mes}`). Solo ASCII. */
  periodoEnElNombre(lectura: Lectura): string;
}
