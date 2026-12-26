import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buscarAlumnos } from '../carnet/api';
import { useClavesMensualidades } from '../mensualidades/hooks';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/** El primer elemento de las claves de `mi-cuenta`: es lo único del panel que no se descarta al quedar bloqueada (criterio 20). */
export const CLAVE_MI_CUENTA = 'mi-cuenta';

/** Si una clave de consulta es la `mi-cuenta` de esa identidad (`claveDeIdentidad`). */
export function esMiCuentaDeIdentidad(clave: readonly unknown[], identidad: string): boolean {
  return clave[0] === CLAVE_MI_CUENTA && `${String(clave[2])}|${String(clave[1])}` === identidad;
}

/**
 * La cuenta del alumno de la sesión. Se vuelve a pedir al entrar y al recuperar el foco (el pago pudo llegar, o pasar la medianoche) y no se
 * reintenta: sin ella, el panel se ve igual.
 */
export function useMiCuenta() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: [CLAVE_MI_CUENTA, usuario.academia.nombreCorto, usuario.id],
    queryFn: api.obtenerMiCuenta,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
}

/**
 * La cuenta de un alumno en recepción. La clave cuelga de la del alumno en mensualidades: renovar, liberar meses o cambiar el horario ya la
 * vuelven a pedir.
 */
export function useCuentaDelAlumno(alumnoId: string | null) {
  const claves = useClavesMensualidades();
  return useQuery({
    queryKey: [...claves.de(alumnoId ?? ''), 'cuenta'],
    queryFn: () => api.obtenerCuentaDelAlumno(alumnoId ?? ''),
    enabled: alumnoId !== null,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** «Reactivar cuenta» (criterio 12). Antes confirma que la sesión sigue siendo la de la página; pase lo que pase vuelve a pedir lo que cambia. */
export function useReactivarCuenta(alumnoId: string) {
  const cliente = useQueryClient();
  const claves = useClavesMensualidades();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async () => {
      await confirmarSesion();
      return api.reactivarCuenta(alumnoId);
    },
    onSettled: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.de(alumnoId) }),
        cliente.invalidateQueries({ queryKey: claves.listados }),
      ]),
  });
}

/**
 * El alumno de un pago de la bandeja: el pago no lleva su id, así que se busca por su DNI (que viaja en el cuerpo, no en la dirección, y no forma
 * parte de la clave de la consulta). `null` si no se encuentra. No se guarda: se pide cada vez.
 */
export function useAlumnoDelPago(pagoId: string, dni: string) {
  const usuario = useUsuario();
  return useQuery({
    queryKey: ['alumno-del-pago', usuario.academia.nombreCorto, usuario.id, pagoId],
    queryFn: async () => {
      const { alumnos } = await buscarAlumnos({ texto: dni });
      return alumnos.find((alumno) => alumno.dni === dni)?.id ?? null;
    },
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}
