import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { FranjaDeAcademia } from '../../componentes/FranjaDeAcademia';
import { MarcaAcademia } from '../../componentes/MarcaAcademia';
import { PieMybraTech } from '../../componentes/PieMybraTech';
import { TelefonoAcademia } from '../../componentes/Telefono';
import { Icono, LogOut } from '../../componentes/iconos';
import { Alerta, Aviso, ESTILO_BOTON } from '../../componentes/ui';
import { useAparienciaDeAcademia } from '../../lib/apariencia';
import { mensajeGeneral } from '../../lib/errores';
import { llevarALaVistaEnLaVentana, useFocoDeTeclado } from '../../lib/foco-a-la-vista';
import { useLogoCargado } from '../../lib/logo';
import { salirPreguntando } from '../../lib/salir-con-cambios';
import { useMiAcademia } from '../configuracion/hooks';
import { useUsuario } from '../sesion/contexto';
import { ETIQUETA_ROL } from '../sesion/etiquetas';
import { claveDeIdentidad, useCerrarSesionAcademia } from '../sesion/hooks';
import { type AnchoDePagina, ContextoAnchoDePagina } from './ancho';
import { MenuPrincipal } from './MenuPrincipal';
import { opcionesDelRol } from './opciones';

/** El espacio bajo el contenido: en el celular, el alto de la barra inferior del menú. */
const HUECO_AL_FINAL = 'pb-[calc(var(--alto-barra-inferior)+env(safe-area-inset-bottom)+1.5rem)] sm:pb-10';

/** Las iniciales de la ficha: la primera letra del primer nombre y del primer apellido. */
function iniciales(nombres: string, apellidos: string): string {
  return `${nombres.trim().charAt(0)}${apellidos.trim().charAt(0)}`.toUpperCase();
}

/**
 * Marco de las páginas con sesión (spec 021, criterios 19 a 30): «Saltar al contenido», la cabecera con la marca de la academia, su
 * teléfono, la ficha de quien entró y «Cerrar sesión», el menú adaptable según el rol y el contenido. Cerrar sesión cierra la cuenta en
 * todos los dispositivos (DR-8) y lleva al ingreso de la misma academia. Arriba del todo va la franja con el color de la academia (048a).
 * Con el cambio de contraseña obligatorio, o con la cuenta bloqueada por falta de pago, no hay menú.
 */
export function LayoutPanel({
  children,
  aviso = null,
  alCerrarAviso,
}: {
  children: ReactNode;
  /** Un aviso para quien usa la página, por ejemplo que la sesión cambió en otra pestaña. */
  aviso?: string | null;
  alCerrarAviso?: () => void;
}) {
  const usuario = useUsuario();
  const miAcademia = useMiAcademia(!usuario.debeCambiarClave);
  const navegar = useNavigate();
  const cerrar = useCerrarSesionAcademia();
  const { alPulsarPuntero, esFocoDeTeclado } = useFocoDeTeclado();
  const [ancho, fijarAncho] = useState<AnchoDePagina>('normal');
  // Solo se usa la respuesta de la academia de la sesión vigente. Mientras tarda, si falla o si la consulta está desactivada,
  // el panel funciona igual: con el nombre de la sesión y sin teléfono (criterios 24 y 28).
  const propia = miAcademia.data?.nombreCorto === usuario.academia.nombreCorto ? miAcademia.data : undefined;
  const nombre = propia?.nombre ?? usuario.academia.nombre;
  const telefono = propia?.telefono ?? null;
  const logo = useLogoCargado(usuario.academia.nombreCorto);
  // Los colores llegan con la sesión, sin ninguna petición nueva (048a, criterios 11 y 12).
  useAparienciaDeAcademia(usuario.academia.apariencia);
  const rutaIngreso = `/a/${encodeURIComponent(usuario.academia.nombreCorto)}/ingresar`;
  // Sin menú con el cambio de contraseña obligatorio ni con la cuenta bloqueada por falta de pago (043a).
  const conMenu = !usuario.debeCambiarClave && !usuario.cuentaBloqueada;
  const primerNombre = usuario.nombres.trim().split(/\s+/)[0] ?? '';
  const primerApellido = usuario.apellidos.trim().split(/\s+/)[0] ?? '';

  return (
    // La franja va fuera de la rejilla para llegar de borde a borde (048a, criterio 14); la rejilla ocupa el resto de la ventana.
    <div className="flex min-h-screen flex-col print:block">
      <FranjaDeAcademia />
      <div
        onPointerDown={alPulsarPuntero}
        onFocus={(evento) => {
          // Con Tab el navegador no desplaza un control que ya se ve en parte (un campo cortado por abajo): se lleva entero a la vista (DT-55 de 021c).
          // Un diálogo modal lleva su propio manejo.
          if (!esFocoDeTeclado(evento) || evento.target.closest('[aria-modal="true"]')) return;
          llevarALaVistaEnLaVentana(evento.target);
        }}
        className={`grid flex-1 grid-cols-1 content-start items-start gap-x-5 px-4 sm:px-5 print:block print:p-0 ${
          conMenu ? 'sm:grid-cols-[4.75rem_minmax(0,1fr)] lg:grid-cols-[15.5rem_minmax(0,1fr)]' : ''
        }`}
      >
        {conMenu ? (
          <a
            href="#contenido"
            className="fixed top-4 left-4 z-50 -translate-y-[200%] rounded-control bg-aqua-profundo px-4 py-3 text-cuerpo font-semibold text-sobre-aqua shadow-elevado focus:translate-y-0 print:hidden"
          >
            Saltar al contenido
          </a>
        ) : null}
        <header className="col-span-full flex items-start justify-between gap-3 py-4 print:hidden">
          <div className="min-w-0 lg:min-w-[15.5rem]">
            <MarcaAcademia nombre={nombre} logo={logo}>
              <TelefonoAcademia telefono={telefono} />
            </MarcaAcademia>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden items-center gap-2.5 rounded-full bg-menu py-1.5 pr-4 pl-1.5 shadow-relieve sm:flex">
              <span
                aria-hidden="true"
                className="grid size-9 place-items-center rounded-full bg-noche text-etiqueta font-bold text-sobre-aqua"
              >
                {iniciales(primerNombre, primerApellido)}
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-etiqueta font-bold text-noche">
                  {primerNombre} {primerApellido}
                </span>
                <span className="text-xs text-pizarra">{ETIQUETA_ROL[usuario.rol]}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                salirPreguntando(() =>
                  cerrar.mutate(undefined, { onSuccess: () => void navegar(rutaIngreso, { replace: true }) }),
                )
              }
              disabled={cerrar.isPending}
              className={ESTILO_BOTON.secundario}
            >
              <Icono icono={LogOut} className="size-4.5 max-sm:hidden" />
              {cerrar.isPending ? 'Cerrando…' : 'Cerrar sesión'}
            </button>
          </div>
        </header>
        {conMenu ? (
          <MenuPrincipal
            key={claveDeIdentidad(usuario)}
            opciones={opcionesDelRol(usuario.rol)}
            nombreCorto={usuario.academia.nombreCorto}
          />
        ) : null}
        <div className={`min-w-0 ${conMenu ? 'sm:col-start-2 sm:row-start-2' : ''}`}>
          {aviso || cerrar.isError ? (
            <div className="space-y-3 pb-3 print:hidden">
              {aviso ? (
                <Aviso>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-words">{aviso}</p>
                    {alCerrarAviso ? (
                      <button type="button" onClick={alCerrarAviso} className={ESTILO_BOTON.secundario}>
                        Entendido
                      </button>
                    ) : null}
                  </div>
                </Aviso>
              ) : null}
              {cerrar.isError ? <Alerta>No se pudo cerrar la sesión. {mensajeGeneral(cerrar.error)}</Alerta> : null}
            </div>
          ) : null}
          <ContextoAnchoDePagina value={fijarAncho}>
            <main
              id="contenido"
              // Recibe el foco al usar «Saltar al contenido»; no es un control, así que no lleva anillo.
              tabIndex={-1}
              // Con pie, el hueco de la barra inferior del celular lo deja el pie, que va después.
              className={`pt-2 focus-visible:outline-none print:max-w-none print:p-0 ${logo ? '' : HUECO_AL_FINAL} ${
                ancho === 'amplio' ? '' : 'mx-auto max-w-4xl'
              }`}
            >
              {children}
            </main>
            {logo ? <PieMybraTech className={`pt-6 ${HUECO_AL_FINAL}`} /> : null}
          </ContextoAnchoDePagina>
        </div>
      </div>
    </div>
  );
}
