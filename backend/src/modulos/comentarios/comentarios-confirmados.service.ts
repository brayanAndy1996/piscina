import { Injectable } from '@nestjs/common';
import {
  type ComentariosDelPanel,
  comentariosDelPanelSchema,
  type ComentariosDelPersonal,
  comentariosDelPersonalSchema,
  TOPE_DE_COMENTARIOS,
} from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { leerAlumnoDeLaSesion } from '../alumnos';
import { leerAlumnoDelProgreso } from '../evaluaciones';
import { alumnoNoEncontrado } from './errores';
import { leerComentariosConfirmados } from './lectura';
import { entrenadorDelComentario } from './respuestas';

/**
 * Lo que ven de los comentarios recepción y la familia (spec 041a, criterios 26 y 28; D-14, P7): solo lo `CONFIRMADA`, del más nuevo al más antiguo y como mucho 200. Solo lectura, en una
 * transacción `REPEATABLE READ`, sin auditoría.
 */
@Injectable()
export class ComentariosConfirmadosService {
  constructor(private readonly baseDatos: BaseDatos) {}

  /** `GET /api/alumnos/{id}/comentarios` (criterio 28): con su id, para anularlos. El alumno no es un cliente; si no, el 404 de la 008. */
  async delPersonal(academiaId: string, alumnoIdPedido: string): Promise<ComentariosDelPersonal> {
    if (!PATRON_UUID.test(alumnoIdPedido)) throw alumnoNoEncontrado();
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDelProgreso(tx, alumnoIdPedido);
        if (alumno === null) throw alumnoNoEncontrado();
        return leerComentariosConfirmados(tx, alumno.id, TOPE_DE_COMENTARIOS + 1);
      },
      { aislamiento: 'RepeatableRead' },
    );
    return comentariosDelPersonalSchema.parse({
      comentarios: filas.slice(0, TOPE_DE_COMENTARIOS).map((fila) => ({
        id: fila.id,
        texto: fila.texto,
        entrenador: entrenadorDelComentario(fila),
        escritoEn: fila.creadoEn.toISOString(),
      })),
      hayMas: filas.length > TOPE_DE_COMENTARIOS,
    });
  }

  /** `GET /api/mi-panel/comentarios` (criterio 26): el alumno sale de la sesión; sin ids, estado, motivo ni quién confirmó. */
  async delAlumno(academiaId: string, usuarioId: string): Promise<ComentariosDelPanel> {
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        return leerComentariosConfirmados(tx, alumno.id, TOPE_DE_COMENTARIOS + 1);
      },
      { aislamiento: 'RepeatableRead' },
    );
    return comentariosDelPanelSchema.parse({
      comentarios: filas.slice(0, TOPE_DE_COMENTARIOS).map((fila) => ({
        texto: fila.texto,
        entrenador: entrenadorDelComentario(fila),
        escritoEn: fila.creadoEn.toISOString(),
      })),
      hayMas: filas.length > TOPE_DE_COMENTARIOS,
    });
  }
}
