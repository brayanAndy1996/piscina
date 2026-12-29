import { puede } from '@aquagestion/contratos';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { ESTILO_ENLACE } from '../../componentes/ui';
import { useUsuario } from '../sesion/contexto';
import type { AvisoDeDatos } from './hooks';

/** Lo que se avisa en la ficha al volver de «Editar datos» (spec 042, criterios 31 y 32). La web avisa, la API no (DT-6). */
export function AvisoDeDatosGuardados({ aviso }: { aviso: AvisoDeDatos }) {
  const { rol } = useUsuario();
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caja.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div
      ref={caja}
      role="status"
      className="space-y-2 rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 text-exito"
    >
      <p className="font-semibold">Se guardaron los cambios.</p>
      {aviso.dni ? <p className="text-noche">Avísale que ahora entra con {aviso.dni}.</p> : null}
      {aviso.claveInicial ? (
        <>
          <p className="text-noche">
            Todavía no cambió su contraseña inicial: el DNI nuevo no le servirá como contraseña. Si quieres que sea el
            nuevo, restablécela.
          </p>
          {puede(rol, 'RESTABLECER_CLAVE') ? (
            <Link to="/panel/restablecer" className={ESTILO_ENLACE}>
              Restablecer contraseña
            </Link>
          ) : null}
        </>
      ) : null}
      {aviso.carnet ? (
        <p className="text-noche">Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.</p>
      ) : null}
    </div>
  );
}
