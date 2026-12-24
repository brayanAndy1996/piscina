import type { ConfiguracionAcademia, CuposPorHora, LogoAcademia, QrYape } from '@aquagestion/contratos';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fijarVersionDeLogo, marcarLogoQuitado } from '../../lib/logo';
import { useUsuario } from '../sesion/contexto';
import * as apiQr from '../qr-yape/api';
import { useConfirmarSesion } from '../sesion/hooks';
import * as api from './api';

const CLAVE_CONFIGURACION = ['configuracion'] as const;
const CLAVE_MI_ACADEMIA = ['mi-academia'] as const;

/** Si la clave es la de `useMiAcademia` de esa identidad de sesión (`id|nombreCorto`, como `claveDeIdentidad`). Al cambiar la
 * sesión se descarta todo lo pedido con la identidad anterior, pero no lo que ya pidió la cabecera con la nueva. */
export function esMiAcademiaDeIdentidad(clave: readonly unknown[], identidad: string): boolean {
  return clave[0] === CLAVE_MI_ACADEMIA[0] && `${String(clave[2])}|${String(clave[1])}` === identidad;
}

/** La configuración efectiva de la academia. Solo la pide el administrador. No se reintenta ni se vuelve a pedir al enfocar.
 * Siempre se vuelve a pedir al entrar a la página, aunque haya caché: el formulario no se muestra con valores viejos (criterio 27). */
export function useConfiguracion() {
  return useQuery({
    queryKey: CLAVE_CONFIGURACION,
    queryFn: api.obtenerConfiguracion,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Nombre y teléfono de la academia de la sesión (D-22). Si falla, el panel funciona igual, sin teléfono (criterio 24).
 * Con el cambio de contraseña pendiente la API responde 403, así que no se pide (`habilitada` en falso).
 * La clave lleva la identidad de la sesión: la respuesta de otra academia o de otra persona nunca se reutiliza (criterio 28). */
export function useMiAcademia(habilitada = true) {
  const usuario = useUsuario();
  return useQuery({
    enabled: habilitada,
    queryKey: [...CLAVE_MI_ACADEMIA, usuario.academia.nombreCorto, usuario.id],
    queryFn: api.obtenerMiAcademia,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Guarda solo lo que cambió. Antes confirma que la sesión sigue siendo la de la página (criterio 59 b de 002).
 * `alGuardar` recibe la respuesta antes de que se actualice la caché: así el formulario fija su base de llenado primero (criterio 27 e). */
export function useActualizarConfiguracion(alGuardar?: (configuracion: ConfiguracionAcademia) => void) {
  const cliente = useQueryClient();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    // Una petición de la configuración pedida antes del guardado trae valores viejos: no debe llegar a la caché (criterio 29).
    onMutate: () => cliente.cancelQueries({ queryKey: CLAVE_CONFIGURACION }),
    mutationFn: async (cambios: Parameters<typeof api.actualizarConfiguracion>[0]) => {
      await confirmarSesion();
      return api.actualizarConfiguracion(cambios);
    },
    onSuccess: async (configuracion) => {
      // También la que empezó mientras el PATCH estaba en curso (criterio 29).
      await cliente.cancelQueries({ queryKey: CLAVE_CONFIGURACION });
      alGuardar?.(configuracion);
      cliente.setQueryData(CLAVE_CONFIGURACION, configuracion);
      // La cabecera se actualiza en segundo plano: la mutación no espera esa petición, así el formulario se desbloquea
      // apenas responde el PATCH aunque `mi-academia` tarde o no responda (criterio 31).
      void cliente.invalidateQueries({ queryKey: CLAVE_MI_ACADEMIA }).catch(() => undefined);
    },
  });
}

/** La clave del logo, aparte de la de la configuración: guardar la configuración no cancela ni toca la lectura del logo. */
function claveDelLogo(usuario: { id: string; academia: { nombreCorto: string } }) {
  return ['logo-academia', usuario.academia.nombreCorto, usuario.id] as const;
}

/** El logo vigente de la academia (`null` sin logo), para la sección «Logo» de la configuración (spec 022a, criterio 21). */
export function useLogo() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claveDelLogo(usuario),
    queryFn: api.obtenerLogo,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/**
 * Guarda el logo (criterio 22). Antes confirma que la sesión sigue siendo la de la página. Con la respuesta fija en memoria la versión del
 * logo de esta pestaña (`?v=`, criterio 28): la cabecera y la vista previa lo muestran enseguida, sin recargar.
 */
export function useSubirLogo() {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (imagen: File): Promise<LogoAcademia | null> => {
      await confirmarSesion();
      return api.subirLogo(imagen);
    },
    onSuccess: (logo) => {
      cliente.setQueryData(claveDelLogo(usuario), logo);
      if (logo) fijarVersionDeLogo(usuario.academia.nombreCorto, logo.actualizadoEn);
    },
  });
}

/** Quita el logo (criterio 23): la academia vuelve al distintivo genérico, en la vista previa y en la cabecera, sin recargar. */
export function useQuitarLogo() {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async () => {
      await confirmarSesion();
      return api.quitarLogo();
    },
    onSuccess: () => {
      cliente.setQueryData(claveDelLogo(usuario), null);
      marcarLogoQuitado(usuario.academia.nombreCorto);
    },
  });
}

function claveDelQr(usuario: { id: string; academia: { nombreCorto: string } }) {
  return ['qr-yape-academia', usuario.academia.nombreCorto, usuario.id] as const;
}

/** El QR de Yape vigente de la academia (`null` sin QR), para su sección de la configuración (lote 037b, criterio 6.8). */
export function useQrYape() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claveDelQr(usuario),
    queryFn: apiQr.obtenerQrYape,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

export function useSubirQrYape() {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (imagen: File): Promise<QrYape | null> => {
      await confirmarSesion();
      return apiQr.subirQrYape(imagen);
    },
    onSuccess: (qr) => {
      cliente.setQueryData(claveDelQr(usuario), qr);
    },
  });
}

export function useQuitarQrYape() {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async () => {
      await confirmarSesion();
      return apiQr.quitarQrYape();
    },
    onSuccess: () => {
      cliente.setQueryData(claveDelQr(usuario), null);
    },
  });
}

function claveDeCupos(usuario: { id: string; academia: { nombreCorto: string } }) {
  return ['cupos-por-hora', usuario.academia.nombreCorto, usuario.id] as const;
}

/** El cupo de la piscina por hora (038b, criterio 40). Los inscritos cambian: se vuelve a pedir al entrar. */
export function useCuposPorHora() {
  const usuario = useUsuario();
  return useQuery({
    queryKey: claveDeCupos(usuario),
    queryFn: api.obtenerCuposPorHora,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
}

/** Guarda las horas que cambiaron. Antes confirma que la sesión sigue siendo la de la página. La ocupación y los indicadores dependen del cupo. */
export function useGuardarCuposPorHora() {
  const cliente = useQueryClient();
  const usuario = useUsuario();
  const confirmarSesion = useConfirmarSesion();
  return useMutation({
    mutationFn: async (datos: Parameters<typeof api.guardarCuposPorHora>[0]) => {
      await confirmarSesion();
      return api.guardarCuposPorHora(datos);
    },
    onSuccess: async (cupos) => {
      await cliente.cancelQueries({ queryKey: claveDeCupos(usuario) });
      cliente.setQueryData<CuposPorHora>(claveDeCupos(usuario), cupos);
      void cliente.invalidateQueries({ queryKey: ['ocupacion'] });
      void cliente.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
