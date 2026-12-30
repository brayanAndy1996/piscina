import type { ReactNode } from 'react';
import { esErrorDeApi } from '../api/cliente';
import { MENSAJE_ACADEMIA_SUSPENDIDA, useAcademiaPublica } from '../modulos/sesion/hooks';
import { useAparienciaDeAcademia } from '../lib/apariencia';
import { mensajeGeneral } from '../lib/errores';
import { llevarALaVistaEnLaVentana, useFocoDeTeclado } from '../lib/foco-a-la-vista';
import { useLogoCargado } from '../lib/logo';
import { FranjaDeAcademia } from './FranjaDeAcademia';
import { MarcaAcademia } from './MarcaAcademia';
import { PieMybraTech } from './PieMybraTech';
import { TelefonoAcademia } from './Telefono';
import { Alerta, Cargando, ESTILO_BOTON } from './ui';

interface Propiedades {
  nombreCorto: string;
  /** `amplio` para el formulario de inscripción; `normal` para el seguimiento. */
  ancho?: 'normal' | 'amplio';
  children: ReactNode;
}

/**
 * El marco de las páginas públicas de una academia (`/a/{nombreCorto}/…`, sin sesión): su nombre y su teléfono arriba, leídos de
 * `GET /api/a/{nombreCorto}` sin caché entre visitas (criterio 45 de 005), y el contenido debajo. Una academia que no existe o está
 * suspendida muestra un mensaje en lugar del contenido (D-27, DR-4 de 001). Con la academia cargada lleva sus colores y la franja (048a).
 */
export function MarcoPublico({ nombreCorto, ancho = 'normal', children }: Propiedades) {
  const academia = useAcademiaPublica(nombreCorto);
  const { alPulsarPuntero, esFocoDeTeclado } = useFocoDeTeclado();
  const columna = ancho === 'amplio' ? 'max-w-3xl' : 'max-w-xl';
  // El logo solo se pide cuando ya hay datos de la academia (spec 022a, criterio 26).
  const logo = useLogoCargado(academia.isSuccess ? nombreCorto : undefined);
  // Los colores de la academia (spec 048a): sin datos, o si no existe o está suspendida, los de siempre.
  useAparienciaDeAcademia(academia.isSuccess ? academia.data.apariencia : undefined);

  if (academia.isPending) {
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <div className="w-full max-w-sm">
          <Cargando texto="Cargando…" textoVisible />
        </div>
      </main>
    );
  }

  if (academia.isError) {
    const suspendida = esErrorDeApi(academia.error, 403, 'ACADEMIA_SUSPENDIDA');
    const inexistente = esErrorDeApi(academia.error, 404);
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <section className="seccion w-full max-w-md animate-entrar p-6 sm:p-8">
          <MarcaAcademia />
          {suspendida || inexistente ? (
            <p role="alert" className="mt-4 text-noche">
              {suspendida
                ? MENSAJE_ACADEMIA_SUSPENDIDA
                : 'No encontramos esa academia. Revisa el enlace que te dieron.'}
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              <Alerta>{mensajeGeneral(academia.error)}</Alerta>
              <button type="button" onClick={() => void academia.refetch()} className={ESTILO_BOTON.secundario}>
                Reintentar
              </button>
            </div>
          )}
        </section>
      </main>
    );
  }

  return (
    <div
      className="min-h-screen [--alto-barra-inferior:0px]"
      onPointerDown={alPulsarPuntero}
      onFocus={(evento) => {
        // Con Tab el navegador no desplaza un campo que ya se ve en parte (cortado por abajo o bajo la barra de acciones): se lleva entero a la vista (DT-71 de 021d, como DT-55 de 021c).
        if (esFocoDeTeclado(evento)) llevarALaVistaEnLaVentana(evento.target);
      }}
    >
      <FranjaDeAcademia />
      <header>
        <div className={`mx-auto ${columna} px-4 py-4`}>
          <MarcaAcademia nombre={academia.data.nombre} logo={logo}>
            <TelefonoAcademia telefono={academia.data.telefono} />
          </MarcaAcademia>
        </div>
      </header>
      <main className={`mx-auto ${columna} px-4 pt-2 pb-10`}>{children}</main>
      {logo ? <PieMybraTech className="px-4 pb-6" /> : null}
    </div>
  );
}
