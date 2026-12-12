import { estadoCorreoSchema } from '@aquagestion/contratos';
import { useQuery } from '@tanstack/react-query';
import { pedirJson } from '../api/cliente';

export const CLAVE_CORREO_ACTIVO = ['correo-activo'] as const;

/**
 * Si la instalación manda correos (spec 028, D-37): `GET /api/salud/correo`, pública y sin academia. Devuelve `true` solo si la respuesta es
 * 200, cumple `estadoCorreoSchema` y trae `activo: true`. Mientras carga, ante cualquier error (red, 401, 404, 500) o un cuerpo inválido
 * devuelve `false`: ante la duda no se promete un correo (DT-6). Se pide una vez por carga de la página, sin reintentos, y esta consulta no
 * llama a `useAlPerderSesion`: un 401 aquí no cierra la sesión ni muestra alertas.
 */
export function useCorreoActivo(): boolean {
  const consulta = useQuery({
    queryKey: CLAVE_CORREO_ACTIVO,
    queryFn: async () => (await pedirJson('/api/salud/correo', estadoCorreoSchema)).datos,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return consulta.data?.activo === true;
}
