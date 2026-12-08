import { type Caja, type MetodoPago, puede, TOPE_DE_LA_BANDEJA, TOPE_DE_LA_LISTA } from '@aquagestion/contratos';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import {
  BarraDeProgreso,
  Cargando,
  ESTILO_BOTON,
  Insignia,
  MontoAnimado,
  PuntoLatido,
  retrasoEscalonado,
} from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles, parteDelTotal, sumarMontos } from '../../lib/dinero';
import { formatearFechaCalendario, formatearFechaLarga, formatearHora } from '../../lib/fechas';
import { esCajaCerradaDeOtroDia, esCajaDeOtroDia } from '../caja/estado';
import { useCajaActual, useHoyEnLima } from '../caja/hooks';
import { ETIQUETA_METODO } from '../caja/montos';
import { usePagosPendientes } from '../pagos/hooks';
import { rotuloDelPago } from '../pagos/mensajes';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { useSolicitudes } from '../solicitudes/hooks';
import { useAnchoDePagina } from './ancho';

/** Cuántos comprobantes se listan en el inicio: los más antiguos, que son los que llevan más tiempo esperando. */
const COMPROBANTES_VISIBLES = 5;

const METODOS: readonly { metodo: MetodoPago; clave: 'efectivo' | 'yape' | 'transferencia' }[] = [
  { metodo: 'EFECTIVO', clave: 'efectivo' },
  { metodo: 'YAPE', clave: 'yape' },
  { metodo: 'TRANSFERENCIA', clave: 'transferencia' },
];

/** La línea con la fecha de hoy en Lima, para la sección de la cuenta. Cambia sola a medianoche (`useHoyEnLima`). */
export function FechaDeHoy() {
  const hoy = useHoyEnLima();
  return <p className="mt-1 text-cuerpo text-pizarra">Hoy es {formatearFechaLarga(hoy)}</p>;
}

/**
 * El resumen del inicio de la recepción (spec 021b, criterios 51 a 59): un bloque por permiso, con la caja de hoy, los comprobantes por
 * verificar y las solicitudes activas. Solo tiene enlaces: no abre ni cierra la caja, no cobra, no aprueba ni rechaza (PQ-B1). Cada bloque
 * usa el mismo hook y la misma clave de caché que su pantalla, solo muestra la respuesta pedida al entrar (`useRecienPedida`, como `PaginaCaja`) y no pide nada si el rol no tiene su permiso.
 */
export function InicioDeRecepcion() {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const verCaja = puede(usuario.rol, 'ABRIR_CERRAR_CAJA');
  const verPagos = puede(usuario.rol, 'VERIFICAR_PAGOS');
  const verSolicitudes = puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO');
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {verCaja ? <BloqueCaja indice={1} /> : null}
      {verPagos ? <BloqueComprobantes indice={2} /> : null}
      {verSolicitudes ? <BloqueSolicitudes indice={3} /> : null}
    </div>
  );
}

/** Los permisos que muestran el resumen: `PaginaPanel` lo dibuja si el rol tiene alguno. */
export function veInicioDeRecepcion(rol: Parameters<typeof puede>[0]): boolean {
  return (
    puede(rol, 'ABRIR_CERRAR_CAJA') || puede(rol, 'VERIFICAR_PAGOS') || puede(rol, 'REGISTRAR_INSCRIPCION_Y_COBRO')
  );
}

interface PropiedadesBloque {
  titulo: string;
  indice: number;
  /** El bloque de la caja ocupa todo el ancho en tablet y su tercio en la PC. */
  ocupaLaFila?: boolean;
  children: ReactNode;
}

function Bloque({ titulo, indice, ocupaLaFila = false, children }: PropiedadesBloque) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={`seccion flex animate-entrar flex-col gap-4 p-5 sm:p-6 ${ocupaLaFila ? 'sm:col-span-2 lg:col-span-1' : ''}`}
      style={retrasoEscalonado(indice)}
    >
      <h2 id={id} className="titulo-seccion">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Lo que dice un bloque cuando su consulta falla: un texto sin rol de alerta y el enlace a la pantalla, que sí tiene «Reintentar» (DT-21). */
function NoSePudoCargar({ ruta, texto }: { ruta: string; texto: string }) {
  return (
    <>
      <p className="text-pizarra">No se pudo cargar.</p>
      <EnlaceDelBloque ruta={ruta} texto={texto} />
    </>
  );
}

function EnlaceDelBloque({ ruta, texto, primario = false }: { ruta: string; texto: string; primario?: boolean }) {
  return (
    <Link to={ruta} className={`${primario ? ESTILO_BOTON.primario : ESTILO_BOTON.secundario} mt-auto self-start`}>
      {texto}
    </Link>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Caja de hoy
// ---------------------------------------------------------------------------------------------------------------------

function BloqueCaja({ indice }: { indice: number }) {
  const consulta = useCajaActual();
  useAlPerderSesion(consulta.error);
  const hoy = useHoyEnLima();
  // Solo con la respuesta pedida al entrar: nunca un instante de la caché del paso anterior (criterio 58).
  const caja = useRecienPedida(consulta) ? consulta.data : undefined;

  if (caja === undefined) {
    return (
      <Bloque titulo="Caja de hoy" indice={indice} ocupaLaFila>
        {consulta.isError ? (
          <NoSePudoCargar ruta="/panel/caja" texto="Ver la caja" />
        ) : (
          <Cargando texto="Cargando el resumen de la caja…" rol={null} />
        )}
      </Bloque>
    );
  }

  if (caja === null || esCajaCerradaDeOtroDia(caja, hoy)) {
    return (
      <Bloque titulo="Caja de hoy" indice={indice} ocupaLaFila>
        <p className="text-pizarra">Todavía no se abrió la caja de hoy.</p>
        <EnlaceDelBloque ruta="/panel/caja" texto="Abrir la caja" primario />
      </Bloque>
    );
  }

  return <ResumenDeLaCajaDeHoy caja={caja} hoy={hoy} indice={indice} />;
}

function ResumenDeLaCajaDeHoy({ caja, hoy, indice }: { caja: Caja; hoy: string; indice: number }) {
  const deOtroDia = esCajaDeOtroDia(caja, hoy);
  const { ingresos } = caja.resumen;
  // Las sumas y las partes se hacen en céntimos enteros sobre el texto, nunca con coma flotante (DT-20).
  const total = sumarMontos(ingresos.efectivo, ingresos.yape, ingresos.transferencia);
  const cantidad = caja.movimientos.filter((movimiento) => movimiento.tipo === 'INGRESO').length;
  const cerrada = caja.estado === 'CERRADA';
  return (
    <Bloque
      titulo={deOtroDia ? `Caja del ${formatearFechaCalendario(caja.fecha)}` : 'Caja de hoy'}
      indice={indice}
      ocupaLaFila
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Insignia color={cerrada ? 'gris' : deOtroDia ? 'ambar' : 'aqua'}>{cerrada ? 'Cerrada' : 'Abierta'}</Insignia>
        {deOtroDia ? null : (
          <span className="text-sm tabular-nums text-pizarra">desde las {formatearHora(caja.abiertaEn)}</span>
        )}
      </div>
      {deOtroDia ? (
        <p className="font-semibold text-atencion">Sigue abierta: ciérrala antes de abrir la de hoy.</p>
      ) : cerrada ? (
        <p className="text-pizarra">La caja de hoy ya está cerrada.</p>
      ) : null}
      <div>
        <p className="text-etiqueta font-semibold text-pizarra">Ingresos</p>
        <p className="text-3xl font-extrabold tabular-nums text-noche">
          <MontoAnimado monto={total} />
        </p>
        <p className="text-sm tabular-nums text-pizarra">{cantidad === 1 ? '1 ingreso' : `${cantidad} ingresos`}</p>
      </div>
      <div className="space-y-3">
        {METODOS.map(({ metodo, clave }) => (
          <BarraDeProgreso
            key={metodo}
            etiqueta={ETIQUETA_METODO[metodo]}
            texto={formatearSoles(ingresos[clave])}
            porcentaje={parteDelTotal(ingresos[clave], total)}
          />
        ))}
      </div>
      <EnlaceDelBloque ruta="/panel/caja" texto="Ver la caja" />
    </Bloque>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Comprobantes por verificar
// ---------------------------------------------------------------------------------------------------------------------

function textoDeComprobantes(cantidad: number): string {
  if (cantidad === 0) return 'Ninguno por verificar';
  if (cantidad >= TOPE_DE_LA_BANDEJA) return `${TOPE_DE_LA_BANDEJA} o más por verificar`;
  return `${cantidad} por verificar`;
}

function BloqueComprobantes({ indice }: { indice: number }) {
  const consulta = usePagosPendientes();
  useAlPerderSesion(consulta.error);
  const pagos = useRecienPedida(consulta) ? consulta.data : undefined;

  if (pagos === undefined) {
    return (
      <Bloque titulo="Comprobantes por verificar" indice={indice}>
        {consulta.isError ? (
          <NoSePudoCargar ruta="/panel/pagos" texto="Ir a la bandeja" />
        ) : (
          <Cargando texto="Cargando los comprobantes…" rol={null} />
        )}
      </Bloque>
    );
  }

  return (
    <Bloque titulo="Comprobantes por verificar" indice={indice}>
      <p className="flex items-center gap-2.5 text-2xl font-extrabold tabular-nums text-noche">
        {pagos.length > 0 ? <PuntoLatido /> : null}
        {textoDeComprobantes(pagos.length)}
      </p>
      {pagos.length > 0 ? (
        <ul aria-label="Comprobantes más antiguos" className="divide-y divide-separador">
          {pagos.slice(0, COMPROBANTES_VISIBLES).map((pago) => (
            <li key={pago.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-noche">
                  {pago.cliente.nombres} {pago.cliente.apellidos}
                </p>
                <p className="break-words text-sm text-pizarra">{rotuloDelPago(pago)}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-bold tabular-nums text-noche">{formatearSoles(pago.monto)}</p>
                <p className="text-sm text-pizarra">{ETIQUETA_METODO[pago.metodo]}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <EnlaceDelBloque ruta="/panel/pagos" texto="Ir a la bandeja" />
    </Bloque>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Solicitudes activas
// ---------------------------------------------------------------------------------------------------------------------

function textoDeSolicitudes(cantidad: number): string {
  if (cantidad === 0) return 'Ninguna activa';
  if (cantidad >= TOPE_DE_LA_LISTA) return `${TOPE_DE_LA_LISTA} o más activas`;
  return cantidad === 1 ? '1 activa' : `${cantidad} activas`;
}

function BloqueSolicitudes({ indice }: { indice: number }) {
  const consulta = useSolicitudes('ACTIVAS');
  useAlPerderSesion(consulta.error);
  const solicitudes = useRecienPedida(consulta) ? consulta.data : undefined;

  if (solicitudes === undefined) {
    return (
      <Bloque titulo="Solicitudes activas" indice={indice}>
        {consulta.isError ? (
          <NoSePudoCargar ruta="/panel/solicitudes" texto="Ir a las solicitudes" />
        ) : (
          <Cargando texto="Cargando las solicitudes…" rol={null} />
        )}
      </Bloque>
    );
  }

  const cuenta = (estado: string) => solicitudes.filter((solicitud) => solicitud.estado === estado).length;
  const porCobrar = cuenta('PENDIENTE_PAGO');
  const enVerificacion = cuenta('EN_VERIFICACION');
  const rechazadas = cuenta('PAGO_RECHAZADO');
  return (
    <Bloque titulo="Solicitudes activas" indice={indice}>
      <p className="text-2xl font-extrabold tabular-nums text-noche">{textoDeSolicitudes(solicitudes.length)}</p>
      {porCobrar + enVerificacion + rechazadas > 0 ? (
        <div className="flex flex-wrap gap-2">
          {porCobrar > 0 ? <Insignia color="ambar">{porCobrar} por cobrar</Insignia> : null}
          {enVerificacion > 0 ? <Insignia color="aqua">{enVerificacion} en verificación</Insignia> : null}
          {rechazadas > 0 ? <Insignia color="rojo">{rechazadas} con pago rechazado</Insignia> : null}
        </div>
      ) : null}
      <EnlaceDelBloque ruta="/panel/solicitudes" texto="Ir a las solicitudes" />
    </Bloque>
  );
}
