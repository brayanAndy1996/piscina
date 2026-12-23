import {
  type ActualizarClase,
  aperturasInscripcionSchema,
  type CrearClasesLote,
  respuestaClasesLoteSchema,
  respuestaClaseSchema,
  respuestaListaClasesSchema,
  respuestaOcupacionSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';
import { listarPersonal } from '../usuarios/api';

/** Llamadas de las clases. La academia sale de la sesión: ninguna ruta la lleva (criterio 6 de 004). */

export async function listarClases() {
  return (await pedirJson('/api/clases', respuestaListaClasesSchema)).datos.clases;
}

/** La ocupación de la semana (038b, criterio 38): por día y hora, los inscritos de cada clase y los grupos sin entrenador. Solo para quien configura los horarios. */
export async function obtenerOcupacion() {
  return (await pedirJson('/api/clases/ocupacion', respuestaOcupacionSchema)).datos;
}

/**
 * Crea una clase independiente por cada día (spec 024, DT-4): la web usa siempre `POST /api/clases/lote`, también con un solo día. Todo
 * o nada: si un día choca, la API responde 409 con `detalles.diaSemana` y no crea ninguna.
 */
export async function crearClasesEnLote(datos: CrearClasesLote) {
  return (await enviarJson('POST', '/api/clases/lote', datos, respuestaClasesLoteSchema, [201])).datos.clases;
}

export async function actualizarClase({ id, cambios }: { id: string; cambios: ActualizarClase }) {
  const ruta = `/api/clases/${encodeURIComponent(id)}`;
  return (await enviarJson('PATCH', ruta, cambios, respuestaClaseSchema, [200])).datos.clase;
}

/** Las aperturas anticipadas de M+1 y M+2 (031b, criterio 15): `GET /api/inscripciones/aperturas`, solo para quien configura los horarios. */
export async function obtenerAperturas() {
  return (await pedirJson('/api/inscripciones/aperturas', aperturasInscripcionSchema)).datos;
}

/** Programa (`abreEl` un día del mes anterior) o quita (`null`) la apertura de `mes`. Responde con el mismo cuerpo que el `GET`. */
export async function programarApertura({ mes, abreEl }: { mes: string; abreEl: string | null }) {
  const ruta = `/api/inscripciones/aperturas/${encodeURIComponent(mes)}`;
  return (await enviarJson('PUT', ruta, { abreEl }, aperturasInscripcionSchema, [200])).datos;
}

/** Un entrenador para elegirlo en el formulario: solo lo necesario, sin el DNI (DT-4 de 004). */
export interface EntrenadorElegible {
  id: string;
  nombres: string;
  apellidos: string;
  activo: boolean;
}

/** Los entrenadores de la academia, de `GET /api/usuarios` (el administrador ya tiene ese permiso; DT-4 de 004). */
export async function listarEntrenadores(): Promise<EntrenadorElegible[]> {
  const personal = await listarPersonal();
  return personal
    .filter((usuario) => usuario.rol === 'ENTRENADOR')
    .map((usuario) => ({
      id: usuario.id,
      nombres: usuario.nombres,
      apellidos: usuario.apellidos,
      activo: usuario.estado === 'ACTIVO',
    }));
}
