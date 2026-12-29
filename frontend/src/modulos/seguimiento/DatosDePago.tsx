import type { DatosDePagoPublicos } from '@aquagestion/contratos';
import { BotonCopiar } from '../../componentes/BotonCopiar';
import { ESTILO_BOTON } from '../../componentes/ui';
import type { QrDeSolicitud } from '../qr-yape/hooks';
import { ImagenQr } from '../qr-yape/ImagenQr';

/** Si hay algo de Yape que mostrar: el número, el titular o un QR que no falló (sin QR o si la imagen falla, solo el número). */
function hayYape(datos: DatosDePagoPublicos | undefined, qr: QrDeSolicitud) {
  return Boolean(datos?.yapeNumero || datos?.yapeTitular || (qr && qr.imagen.estado !== 'error'));
}

function hayTransferencia(datos: DatosDePagoPublicos | undefined) {
  return Boolean(
    datos?.transferenciaBanco || datos?.transferenciaCuenta || datos?.transferenciaCci || datos?.transferenciaTitular,
  );
}

export function hayDatosDePago(datos: DatosDePagoPublicos | undefined, qr: QrDeSolicitud): boolean {
  return hayYape(datos, qr) || hayTransferencia(datos);
}

/** El QR de Yape para escanearlo o guardarlo (lote 037b, criterio 6.9). */
function QrParaPagar({ qr, academia }: { qr: NonNullable<QrDeSolicitud>; academia: string }) {
  const { imagen, fallar } = qr;
  if (imagen.estado === 'error') return null;
  if (imagen.estado === 'cargando') {
    return <div aria-hidden="true" className="esqueleto mx-auto aspect-square w-full max-w-80" />;
  }
  return (
    <div className="space-y-2">
      <div className="mx-auto max-w-80 overflow-hidden rounded-control bg-superficie p-2">
        <ImagenQr src={imagen.url} alt={`Código QR de Yape de ${academia}`} alFallar={fallar} />
      </div>
      <div className="flex justify-center">
        <a
          href={imagen.url}
          download="qr-yape.png"
          className={`${ESTILO_BOTON.secundario} w-full text-center sm:w-auto`}
        >
          Guardar imagen del QR
        </a>
      </div>
    </div>
  );
}

/**
 * Un dato de pago. Por defecto va en grande, para leerlo y teclearlo en el celular (lote 046, criterio 4.1): etiqueta a 18 px, valor a
 * 20 px en negrita y, si es un número (`copiar`), a 24 px con su «Copiar», que copia solo el número. `compacto` es el tamaño de recepción.
 */
function Dato({
  etiqueta,
  valor,
  compacto,
  claseCompacta,
  copiar,
}: {
  etiqueta: string;
  valor: string;
  compacto: boolean;
  claseCompacta: string;
  /** Qué se copia, para el nombre del botón («número de Yape»). Sin él, el dato no es un número. */
  copiar?: string;
}) {
  if (compacto) {
    return (
      <div>
        <dt className="text-pizarra">{etiqueta}</dt>
        <dd className={claseCompacta}>{valor}</dd>
      </div>
    );
  }
  return (
    <div>
      <dt className="text-lg text-pizarra">{etiqueta}</dt>
      {copiar ? (
        <dd className="space-y-1.5">
          {/* Un CCI tiene 20 dígitos: con el interletrado apretado entra en una línea a 360 px sin bajar de 24 px. */}
          <span
            className={`block font-mono text-2xl font-bold break-all text-noche tabular-nums ${valor.length > 14 ? 'tracking-tighter' : ''}`}
          >
            {valor}
          </span>
          <BotonCopiar texto={valor} etiqueta="Copiar" detalle={copiar} />
        </dd>
      ) : (
        <dd className="text-xl font-bold break-words text-noche">{valor}</dd>
      )}
    </div>
  );
}

/**
 * Los datos de pago de la academia, solo los que tienen valor (criterio 53 de 007b): Yape, con el QR y el número, y la cuenta bancaria.
 * La confirmación de la inscripción y el seguimiento usan el mismo bloque.
 */
export function DatosDePago({
  datos,
  qr,
  academia,
  nivel: Titulo,
  compacto = false,
}: {
  datos: DatosDePagoPublicos | undefined;
  qr: QrDeSolicitud;
  academia: string;
  /** El nivel de los títulos «Yape» y «Transferencia» según lo que tengan arriba. */
  nivel: 'h2' | 'h3';
  /** El tamaño de la confirmación en recepción (lote 046, criterio 4.2). */
  compacto?: boolean;
}) {
  if (!datos || !hayDatosDePago(datos, qr)) return null;
  return (
    // Con QR, una sola columna: a media anchura el código queda chico para escanearlo desde otra pantalla. En grande, también: a media
    // anchura el CCI se parte.
    <div
      className={`grid items-start gap-3 ${!compacto || (qr && qr.imagen.estado !== 'error') ? '' : 'sm:grid-cols-2'}`}
    >
      {hayYape(datos, qr) ? (
        <section aria-label="Datos para pagar con Yape" className="hundido min-w-0 space-y-3 p-3">
          <Titulo className="titulo-tarjeta">Yape</Titulo>
          {qr ? <QrParaPagar qr={qr} academia={academia} /> : null}
          <dl className={compacto ? 'space-y-1 text-sm' : 'space-y-3'}>
            {datos.yapeNumero ? (
              <Dato
                etiqueta="Número"
                valor={datos.yapeNumero}
                compacto={compacto}
                claseCompacta="font-mono text-lg font-semibold text-noche tabular-nums"
                copiar="número de Yape"
              />
            ) : null}
            {datos.yapeTitular ? (
              <Dato
                etiqueta="A nombre de"
                valor={datos.yapeTitular}
                compacto={compacto}
                claseCompacta="break-words text-noche"
              />
            ) : null}
          </dl>
          {qr?.imagen.estado === 'lista' && datos.yapeTitular ? (
            <p className="text-sm break-words text-noche">
              Al escanear, Yape te muestra a quién le pagas: comprueba que sea {datos.yapeTitular}.
            </p>
          ) : null}
        </section>
      ) : null}
      {hayTransferencia(datos) ? (
        <section aria-label="Datos para pagar por transferencia" className="hundido min-w-0 p-3">
          <Titulo className="titulo-tarjeta">Transferencia</Titulo>
          <dl className={compacto ? 'mt-1 space-y-1 text-sm' : 'mt-1 space-y-3'}>
            {datos.transferenciaBanco ? (
              <Dato
                etiqueta="Banco"
                valor={datos.transferenciaBanco}
                compacto={compacto}
                claseCompacta="break-words text-noche"
              />
            ) : null}
            {datos.transferenciaCuenta ? (
              <Dato
                etiqueta="Número de cuenta"
                valor={datos.transferenciaCuenta}
                compacto={compacto}
                claseCompacta="font-mono break-all text-noche tabular-nums"
                copiar="número de cuenta"
              />
            ) : null}
            {datos.transferenciaCci ? (
              <Dato
                etiqueta="CCI"
                valor={datos.transferenciaCci}
                compacto={compacto}
                claseCompacta="font-mono break-all text-noche tabular-nums"
                copiar="CCI"
              />
            ) : null}
            {datos.transferenciaTitular ? (
              <Dato
                etiqueta="Titular"
                valor={datos.transferenciaTitular}
                compacto={compacto}
                claseCompacta="break-words text-noche"
              />
            ) : null}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
