import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUsuario } from '../sesion/contexto';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

/** La clave lleva la identidad de la sesión: la lista de otra academia o de otra persona nunca se reutiliza (plan de 015). */
export function useClaveDescuentos() {
  const usuario = useUsuario();
  return ['descuentos', usuario.academia.nombreCorto, usuario.id] as const;
}

/** Los códigos de la academia. Siempre se vuelve a pedir al entrar a la página: los usos cambian solos (vence una reserva). */
export function useDescuentos() {
  const clave = useClaveDescuentos();
  return useQuery({
    queryKey: clave,
    queryFn: api.listarDescuentos,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Crea o edita un código. Antes confirma que la sesión sigue siendo la de la página y, al guardar, vuelve a pedir la lista: los usos
 * y el monto descontado salen de la API, no se calculan aquí.
 */
function useGuardarDescuento<Entrada, Salida>(escribir: (entrada: Entrada) => Promise<Salida>, alGuardar?: () => void) {
  const cliente = useQueryClient();
  const clave = useClaveDescuentos();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    onMutate: () => cliente.cancelQueries({ queryKey: clave }),
    mutationFn: async (entrada: Entrada) => {
      await confirmarSesion();
      return escribir(entrada);
    },
    onSuccess: async () => {
      alGuardar?.();
      await cliente.invalidateQueries({ queryKey: clave });
    },
  });
}

export function useCrearDescuento(alGuardar?: () => void) {
  return useGuardarDescuento(api.crearDescuento, alGuardar);
}

export function useActualizarDescuento(alGuardar?: () => void) {
  return useGuardarDescuento(api.actualizarDescuento, alGuardar);
}
