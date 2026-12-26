import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Clock, Icono, TriangleAlert } from '../../componentes/iconos';
import { CLAVE_SESION, useAlPerderSesion } from '../sesion/hooks';
import { TEXTO_EN_REVISION, TEXTO_RENUEVA, textoPorBloquear } from './etiquetas';
import { useMiCuenta } from './hooks';

const ESTILO = {
  revision: 'border-informacion/30 bg-informacion-fondo text-informacion',
  renueva: 'border-atencion/30 bg-atencion-fondo text-atencion',
  bloqueo: 'border-error/30 bg-error-fondo text-error',
} as const;

/**
 * El aviso de la cuenta, arriba del inicio del alumno (043a, criterio 20 a): en revisión, «renueva» o la cuenta regresiva. Sin cuenta que
 * consultar (un error) no muestra nada y el panel se ve igual. Si la cuenta resulta bloqueada (pasó la medianoche con la página abierta), vuelve a
 * pedir la sesión, que es la que lleva a la pantalla de cuenta bloqueada.
 */
export function AvisoDeCuenta() {
  const consulta = useMiCuenta();
  useAlPerderSesion(consulta.error);
  const cliente = useQueryClient();
  const bloqueada = consulta.isFetchedAfterMount && consulta.data?.estado === 'BLOQUEADA';
  useEffect(() => {
    if (bloqueada) void cliente.invalidateQueries({ queryKey: CLAVE_SESION });
  }, [bloqueada, cliente]);

  const cuenta = consulta.isError ? undefined : consulta.data;
  if (!cuenta) return null;
  const aviso =
    cuenta.estado === 'EN_REVISION'
      ? { texto: TEXTO_EN_REVISION, estilo: ESTILO.revision, icono: Clock }
      : cuenta.estado === 'RENUEVA'
        ? { texto: TEXTO_RENUEVA, estilo: ESTILO.renueva, icono: TriangleAlert }
        : cuenta.estado === 'POR_BLOQUEAR' && cuenta.diasParaBloqueo !== null
          ? { texto: textoPorBloquear(cuenta.diasParaBloqueo), estilo: ESTILO.bloqueo, icono: TriangleAlert }
          : null;
  if (!aviso) return null;

  return (
    <div role="status" className={`flex animate-entrar items-start gap-3 rounded-tarjeta border p-4 ${aviso.estilo}`}>
      <Icono icono={aviso.icono} className="mt-0.5 size-6 shrink-0" />
      <p className="min-w-0 font-semibold break-words">{aviso.texto}</p>
    </div>
  );
}
