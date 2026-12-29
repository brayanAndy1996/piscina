import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { Icono, KeyRound, Lock } from '../../componentes/iconos';
import { enlaceTelefono } from '../../componentes/Telefono';
import { Aviso, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { celularParaWhatsApp } from '../../lib/celular';
import { formatearFechaCalendario } from '../../lib/fechas';
import { CLAVE_SESION, RUTA_CAMBIAR_CLAVE, useAlPerderSesion } from '../sesion/hooks';
import { TEXTO_CUENTA_BLOQUEADA, TEXTO_PAGO_RECIBIDO, TEXTO_PARA_VOLVER } from './etiquetas';
import { useMiCuenta } from './hooks';

/**
 * Lo único que ve una cuenta bloqueada por falta de pago, en cualquier dirección y sin menú (043a, criterio 20 a): el mensaje, hasta cuándo pagó,
 * cómo volver a entrar, el teléfono o WhatsApp de la academia si están configurados y «Cambiar contraseña» («Cerrar sesión» está en la cabecera).
 * El mensaje se ve aunque `mi-cuenta` todavía no llegue o falle. Si `mi-cuenta` dice que ya no está bloqueada (la reactivaron), vuelve a pedir la
 * sesión y el panel aparece sin volver a entrar.
 */
export function PaginaCuentaBloqueada() {
  const consulta = useMiCuenta();
  useAlPerderSesion(consulta.error);
  const cliente = useQueryClient();
  const reactivada =
    consulta.isFetchedAfterMount && consulta.data !== undefined && consulta.data.estado !== 'BLOQUEADA';
  useEffect(() => {
    if (reactivada) void cliente.invalidateQueries({ queryKey: CLAVE_SESION });
  }, [reactivada, cliente]);

  const cuenta = consulta.data;
  const telefono = cuenta?.contacto.telefono ?? null;
  const whatsapp = celularParaWhatsApp(cuenta?.contacto.whatsapp);

  return (
    <section className="seccion mx-auto w-full max-w-md animate-entrar space-y-4 p-6 text-center sm:p-8">
      <span
        aria-hidden="true"
        className="mx-auto grid size-14 place-items-center rounded-full bg-error-fondo text-error"
      >
        <Icono icono={Lock} className="size-7" />
      </span>
      <h1 className="titulo-pagina">{TEXTO_CUENTA_BLOQUEADA}</h1>
      {cuenta?.pagadoHasta ? (
        <p className="font-medium text-noche tabular-nums">
          Pagado hasta el {formatearFechaCalendario(cuenta.pagadoHasta)}.
        </p>
      ) : null}
      {cuenta?.pagoRecibido ? <Aviso>{TEXTO_PAGO_RECIBIDO}</Aviso> : <p className="text-noche">{TEXTO_PARA_VOLVER}</p>}
      {telefono || whatsapp ? (
        <ul className="hundido space-y-1 p-3 text-noche">
          {telefono ? (
            <li>
              Contáctanos:{' '}
              <a href={enlaceTelefono(telefono)} className={ESTILO_ENLACE}>
                {telefono}
              </a>
            </li>
          ) : null}
          {whatsapp ? (
            <li>
              WhatsApp:{' '}
              <a
                href={`https://wa.me/51${whatsapp}`}
                target="_blank"
                rel="noopener noreferrer"
                className={ESTILO_ENLACE}
              >
                {whatsapp}
                <span className="sr-only"> (se abre en otra pestaña)</span>
              </a>
            </li>
          ) : null}
        </ul>
      ) : null}
      <div className="flex justify-center">
        <Link to={RUTA_CAMBIAR_CLAVE} className={ESTILO_BOTON.secundario}>
          <Icono icono={KeyRound} className="size-4.5" />
          Cambiar contraseña
        </Link>
      </div>
    </section>
  );
}
