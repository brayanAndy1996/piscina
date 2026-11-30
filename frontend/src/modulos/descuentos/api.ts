import {
  type ActualizarDescuento,
  type CrearDescuentoEntrada,
  respuestaDescuentoSchema,
  respuestaDescuentosSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de los códigos de descuento. La academia sale de la sesión: ninguna ruta la lleva (criterio 4 de 015). */

export async function listarDescuentos() {
  return (await pedirJson('/api/descuentos', respuestaDescuentosSchema)).datos;
}

export async function crearDescuento(datos: CrearDescuentoEntrada) {
  return (await enviarJson('POST', '/api/descuentos', datos, respuestaDescuentoSchema, [201])).datos.descuento;
}

export async function actualizarDescuento({ id, cambios }: { id: string; cambios: ActualizarDescuento }) {
  const ruta = `/api/descuentos/${encodeURIComponent(id)}`;
  return (await enviarJson('PATCH', ruta, cambios, respuestaDescuentoSchema, [200])).datos.descuento;
}
