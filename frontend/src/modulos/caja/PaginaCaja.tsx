import { puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, BarraDeAcciones, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoAjuste } from './DialogoAjuste';
import { DialogoCierre } from './DialogoCierre';
import { DialogoEgreso } from './DialogoEgreso';
import { esCajaCerradaDeOtroDia, esCajaDeOtroDia } from './estado';
import { FormularioApertura } from './FormularioApertura';
import { useCajaActual, useHoyEnLima } from './hooks';
import { ListaMovimientos } from './ListaMovimientos';
import { mensajeDeCaja } from './mensajes';
import { ResultadoDelCierre } from './ResultadoDelCierre';
import { ResumenCaja } from './ResumenCaja';

type Dialogo = 'egreso' | 'ajuste' | 'cierre';

/** `/panel/caja`: tu caja, la de quien pide (D-39; HU-25 a HU-27). `ADMIN` y `SECRETARIA` (sección 2.1). Cada persona abre, usa y cierra la suya. */
export function PaginaCaja() {
  return (
    <RequierePermiso permiso="ABRIR_CERRAR_CAJA">
      <ContenidoCaja />
    </RequierePermiso>
  );
}

function ContenidoCaja() {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const consulta = useCajaActual();
  useAlPerderSesion(consulta.error);
  const verCaja = useRecienPedida(consulta);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  // Después de cerrar la caja de hoy, "Abrir otra caja" muestra el formulario de apertura (la caja cerrada no se reabre).
  const [abriendoOtra, setAbriendoOtra] = useState(false);
  const caja = consulta.data;
  const puedeAjustar = puede(usuario.rol, 'AJUSTAR_CAJA');
  // "Hoy" es el de Lima: una página que sigue abierta pasada la medianoche no llama "de hoy" a la caja de ayer.
  const hoy = useHoyEnLima();
  const deOtroDia = caja !== undefined && caja !== null && esCajaDeOtroDia(caja, hoy);
  const cerradaDeOtroDia = caja !== undefined && caja !== null && esCajaCerradaDeOtroDia(caja, hoy);

  const abrirDialogo = (cual: Dialogo) => {
    setHecho(null);
    setProblema(null);
    setDialogo(cual);
  };
  const terminar = (mensaje: string) => {
    setProblema(null);
    setHecho(mensaje);
    setDialogo(null);
  };
  /** Un error que dejó la caja distinta de como se veía: la consulta ya se vuelve a pedir; aquí solo se explica y se cierra el diálogo. */
  const alFallar = (error: unknown) => {
    setHecho(null);
    setProblema(mensajeDeCaja(error));
    setDialogo(null);
  };
  const recargar = async () => (await consulta.refetch()).data;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Tu caja</h1>

      {hecho ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {hecho}
        </p>
      ) : null}
      {problema ? <Alerta>{problema}</Alerta> : null}

      {verCaja && caja !== undefined ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la caja. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}

          {caja === null || cerradaDeOtroDia ? (
            <>
              {caja ? (
                <Aviso>
                  Tu caja del {formatearFechaCalendario(caja.fecha)} ya está cerrada. Todavía no hay una caja de hoy:
                  ábrela para empezar el día.
                </Aviso>
              ) : null}
              <FormularioApertura
                alAbrir={(abierta) => terminar(`Caja abierta con ${formatearSoles(abierta.montoInicial)}.`)}
                alFallar={alFallar}
              />
              {caja ? <ResultadoDelCierre caja={caja} /> : null}
              {caja ? <ResumenCaja caja={caja} /> : null}
            </>
          ) : (
            <>
              {caja.estado === 'ABIERTA' && deOtroDia ? (
                <Aviso>
                  Tu caja del {formatearFechaCalendario(caja.fecha)} sigue abierta. Ciérrala antes de abrir la de hoy.
                  Mientras tanto no admite egresos ni cobros.
                </Aviso>
              ) : null}

              {/* Los botones van antes del resumen en el DOM; en el celular se ven al final, pegados sobre la barra inferior (DT-27). */}
              {caja.estado === 'ABIERTA' ? (
                <BarraDeAcciones className="max-sm:order-last">
                  {!deOtroDia ? (
                    <button
                      type="button"
                      onClick={() => abrirDialogo('egreso')}
                      className={`${ESTILO_BOTON.secundario} max-sm:flex-1`}
                    >
                      Registrar egreso
                    </button>
                  ) : null}
                  {!deOtroDia && puedeAjustar ? (
                    <button
                      type="button"
                      onClick={() => abrirDialogo('ajuste')}
                      className={`${ESTILO_BOTON.secundario} max-sm:flex-1`}
                    >
                      Registrar ajuste
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => abrirDialogo('cierre')}
                    className={`${ESTILO_BOTON.primario} max-sm:flex-1`}
                  >
                    Cerrar caja
                  </button>
                </BarraDeAcciones>
              ) : abriendoOtra ? (
                <FormularioApertura
                  otra
                  alAbrir={(abierta) => {
                    setAbriendoOtra(false);
                    terminar(`Caja abierta con ${formatearSoles(abierta.montoInicial)}.`);
                  }}
                  alFallar={(error) => {
                    setAbriendoOtra(false);
                    alFallar(error);
                  }}
                />
              ) : (
                <div className="space-y-3">
                  <p className="text-noche">
                    Tu caja de hoy ya está cerrada y no se reabre. Para seguir cobrando, abre una caja nueva.
                  </p>
                  <BarraDeAcciones className="max-sm:order-last">
                    <button
                      type="button"
                      onClick={() => {
                        setHecho(null);
                        setProblema(null);
                        setAbriendoOtra(true);
                      }}
                      className={`${ESTILO_BOTON.primario} max-sm:flex-1`}
                    >
                      Abrir otra caja
                    </button>
                  </BarraDeAcciones>
                </div>
              )}

              {caja.estado === 'CERRADA' ? <ResultadoDelCierre caja={caja} /> : null}
              <ResumenCaja caja={caja} />
              <h2 className="titulo-seccion">Movimientos</h2>
              <ListaMovimientos movimientos={caja.movimientos} />
            </>
          )}

          {caja && dialogo === 'egreso' && caja.estado === 'ABIERTA' && !deOtroDia ? (
            <DialogoEgreso
              caja={caja}
              alCerrar={() => setDialogo(null)}
              alRegistrar={(monto) => terminar(`Egreso registrado: ${formatearSoles(monto)}.`)}
              alFallar={alFallar}
            />
          ) : null}
          {caja && dialogo === 'ajuste' && caja.estado === 'ABIERTA' && !deOtroDia && puedeAjustar ? (
            <DialogoAjuste
              caja={caja}
              alCerrar={() => setDialogo(null)}
              alRegistrar={({ tipo, monto }) =>
                terminar(`Ajuste registrado: ${tipo === 'INGRESO' ? 'entran' : 'salen'} ${formatearSoles(monto)}.`)
              }
              alFallar={alFallar}
            />
          ) : null}
          {caja && dialogo === 'cierre' && caja.estado === 'ABIERTA' ? (
            <DialogoCierre
              caja={caja}
              recargar={async () => (await recargar()) ?? null}
              alCerrar={() => setDialogo(null)}
              alCerrarLaCaja={() => terminar('Caja cerrada. Este es el resultado del cierre.')}
              alFallar={alFallar}
            />
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudo cargar la caja. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando la caja…" />
      )}
    </div>
  );
}
