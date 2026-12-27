import { Inject, Injectable } from '@nestjs/common';
import { type DiaDeEntrenadores, diaDeEntrenadoresSchema, NIVELES } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { analizarBloques, type SesionEnBloque } from './dominio/bloque';
import { fechaPermitida } from './dominio/decision';
import { estadoDeSesion } from './dominio/estado';
import { asistioALaMismaHora } from './dominio/pendientes';
import { claveDeSesion } from './dominio/tipos';
import { leerConAlumnos, leerSesionesDeEntrenadores } from './lectura';
import { aAsistenciaDeRespuesta, aClaseDeRespuesta, aEntrenador } from './respuestas';

const ORDEN = new Intl.Collator('es');

/**
 * El día de los entrenadores para recepción (spec 035a, criterio 21): cada sesión de la fecha (de M−1 a hoy) por hora y nivel, con su titular, la asistencia o el reemplazo y su estado, y los entrenadores activos.
 * Solo lectura: sin DNI, QR ni datos de alumnos.
 */
@Injectable()
export class DiaDeEntrenadoresService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  leer(academiaId: string, pedida: string | undefined): Promise<DiaDeEntrenadores> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);
      const fecha = pedida ?? hoy;
      if (!fechaPermitida(fecha, hoy)) {
        throw new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
          errores: [{ campo: 'fecha', mensaje: 'La fecha debe ser de este mes o del anterior, hasta hoy.' }],
        });
      }
      const datos = await leerSesionesDeEntrenadores(tx, { desde: fecha, hasta: fecha });
      const { entrenadores } = datos;
      const conAlumnos = await leerConAlumnos(tx, datos.sesiones, datos.clases);
      const porTitular = new Map<string, Map<string, SesionEnBloque>>();
      const sesiones = datos.sesiones.map((sesion) => {
        let analisis = porTitular.get(sesion.titularId);
        if (!analisis) {
          analisis = analizarBloques(sesion.titularId, datos.sesiones, datos.particulares);
          porTitular.set(sesion.titularId, analisis);
        }
        const clave = claveDeSesion(sesion.claseId, sesion.fecha);
        const titular = entrenadores.get(sesion.titularId);
        const asistio = sesion.marca ? entrenadores.get(sesion.marca.entrenadorId) : undefined;
        if (!titular) throw new Error('El titular de una sesión no devolvió fila.');
        return {
          clase: aClaseDeRespuesta(sesion),
          titular: aEntrenador(titular),
          estado: estadoDeSesion(sesion, {
            seguida: analisis.get(clave)?.seguida ?? false,
            conAlumnos: conAlumnos.has(clave),
            enOtraALaVez: asistioALaMismaHora(sesion, datos.sesiones),
            ahora,
          }),
          asistencia:
            sesion.marca && asistio
              ? { ...aAsistenciaDeRespuesta(sesion.marca, fecha), entrenador: aEntrenador(asistio) }
              : null,
        };
      });
      sesiones.sort(
        (a, b) =>
          a.clase.horaInicio.localeCompare(b.clase.horaInicio) ||
          NIVELES.indexOf(a.clase.nivel) - NIVELES.indexOf(b.clase.nivel) ||
          a.clase.id.localeCompare(b.clase.id),
      );
      return diaDeEntrenadoresSchema.parse({
        fecha,
        sesiones,
        entrenadores: [...entrenadores.values()]
          .filter((entrenador) => entrenador.activo)
          .sort((a, b) => ORDEN.compare(a.apellidos, b.apellidos) || ORDEN.compare(a.nombres, b.nombres))
          .map(aEntrenador),
      });
    });
  }
}
