import { Inject, Injectable } from '@nestjs/common';
import {
  MULTIMEDIA_MAXIMO_POR_MES,
  type MiMultimedia,
  miMultimediaSchema,
  type MultimediaDelAlumno,
  multimediaDelAlumnoSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDeLaSesion, leerAlumnoVisible } from '../alumnos';
import { exigirAudiencia } from './acceso';
import type { AudienciaDeMultimedia } from './dominio/visibilidad';
import {
  contarDelMes,
  type FiltroDeArchivo,
  leerAlumnoDelAdministrador,
  leerArchivoVisible,
  leerConsentimientoVigente,
  leerMultimediaDeLaGaleria,
  leerMultimediaDelAlumno,
} from './lectura';
import { aMultimedia, aMultimediaDelPersonal, textoDelMes } from './respuestas';

/** Una de las dos imágenes de una foto: la guardada o su miniatura. */
export type ParteDelArchivo = 'archivo' | 'miniatura';

/**
 * Las lecturas de multimedia (spec 014, criterios 17 a 19; DT-5, DT-14). Todas con la academia de la sesión.
 *
 * - **Listas** (`delAlumno` para el administrador y el entrenador, `deLaSesion` para el alumno): una lectura `REPEATABLE READ`, sin bloqueos ni escrituras. El alumno sale de la
 *   dirección (el entrenador, cualquiera visible con `leerAlumnoVisible`; el personal, cualquiera que no sea `CLIENTE`) o de la sesión (`leerAlumnoDeLaSesion`, nunca de la petición).
 * - **Archivos** (`archivo`): una transacción corta decide con `leerArchivoVisible` (la misma regla de la lista, en la misma transacción) y devuelve solo la clave; el almacén se lee
 *   después, fuera de la transacción y con la academia de la sesión. Un fallo del almacén es un error interno que solo deja en el registro la academia y el tipo del error. La clave
 *   no sale de este servicio.
 */
@Injectable()
export class LecturaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LecturaService.name);
  }

  /** `GET /api/multimedia/alumnos/{id}` (criterio 17). */
  async delAlumno(
    academiaId: string,
    actorId: string,
    audienciaPedida: AudienciaDeMultimedia,
    alumnoIdPedido: string,
  ): Promise<MultimediaDelAlumno> {
    const audiencia = exigirAudiencia(audienciaPedida);
    const respuesta = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const mes = anioYMesEnLima(this.reloj.ahora());
        const alumno =
          audiencia === 'ENTRENADOR'
            ? await leerAlumnoVisible(tx, alumnoIdPedido)
            : await leerAlumnoDelAdministrador(tx, alumnoIdPedido);
        const filas = await leerMultimediaDelAlumno(
          tx,
          alumno.id,
          audiencia === 'ENTRENADOR' ? { tipo: 'ENTRENADOR', entrenadorId: actorId, mes } : { tipo: 'PERSONAL' },
        );
        const consentimiento = await leerConsentimientoVigente(tx, alumno.id);
        const usadas = await contarDelMes(tx, alumno.id, mes);
        return {
          mesEnCurso: textoDelMes(mes.anio, mes.mes),
          alumno: { id: alumno.id, nombres: alumno.nombres, apellidos: alumno.apellidos },
          consentimientoImagen: consentimiento?.aceptado === true,
          subidasDelMes: { usadas, maximo: MULTIMEDIA_MAXIMO_POR_MES },
          multimedia: filas.map(aMultimediaDelPersonal),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return multimediaDelAlumnoSchema.parse(respuesta);
  }

  /** `GET /api/mi-panel/multimedia` (criterio 18): el alumno sale de la sesión. */
  async deLaSesion(academiaId: string, usuarioId: string): Promise<MiMultimedia> {
    const respuesta = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        const filas = await leerMultimediaDeLaGaleria(tx, alumno.id);
        const consentimiento = await leerConsentimientoVigente(tx, alumno.id);
        return { consentimientoImagen: consentimiento?.aceptado === true, multimedia: filas.map(aMultimedia) };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return miMultimediaSchema.parse(respuesta);
  }

  /**
   * Los bytes de la foto o de su miniatura (criterio 19) para el personal, el entrenador o el alumno de la sesión. El 404 de lo que la sesión no ve (criterio 5) sale de la
   * transacción corta, sin tocar el almacén. Como el almacén se lee después, la foto pudo rechazarse, borrarse o revocarse entre tanto y su archivo ya no estar (041b, criterio 38):
   * si la lectura falla, se vuelve a decidir en otra transacción y, si la sesión ya no la ve, es el mismo 404; si la sigue viendo, es un error interno.
   */
  async archivo(
    academiaId: string,
    quien: { readonly audiencia: AudienciaDeMultimedia | 'ALUMNO'; readonly usuarioId: string },
    idPedido: string,
    parte: ParteDelArchivo,
  ): Promise<Buffer> {
    const decidir = () =>
      this.baseDatos.conAcademia(academiaId, async (tx) => {
        const filtro = await this.filtroDe(tx, quien);
        return leerArchivoVisible(tx, idPedido, filtro);
      });
    const claves = await decidir();
    const clave = parte === 'archivo' ? claves.archivoClave : claves.miniaturaClave;
    const leido = await Promise.resolve()
      .then(() => this.almacen.leer(academiaId, clave))
      .then(
        (bytes) => ({ ok: true as const, bytes }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    if (!leido.ok) {
      // Lanza el 404 si la sesión ya no la ve.
      await decidir();
      // Un error nuevo y sin causa: el del almacén lleva la ruta. El registro solo lleva la academia y el tipo del error.
      this.registro.error(
        { academiaId, error: { tipo: tipoDeError(leido.error) } },
        'No se pudo leer una foto del almacén',
      );
      throw new Error('No se pudo leer la foto.');
    }
    return leido.bytes;
  }

  private async filtroDe(
    tx: Parameters<typeof leerArchivoVisible>[0],
    quien: { readonly audiencia: AudienciaDeMultimedia | 'ALUMNO'; readonly usuarioId: string },
  ): Promise<FiltroDeArchivo> {
    if (quien.audiencia === 'ALUMNO') {
      const alumno = await leerAlumnoDeLaSesion(tx, quien.usuarioId);
      return { tipo: 'ALUMNO', alumnoId: alumno.id };
    }
    if (exigirAudiencia(quien.audiencia) === 'ENTRENADOR') return { tipo: 'ENTRENADOR', entrenadorId: quien.usuarioId };
    return { tipo: 'PERSONAL' };
  }
}
