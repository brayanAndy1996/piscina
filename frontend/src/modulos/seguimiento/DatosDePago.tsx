import type { DatosDePagoPublicos } from '@aquagestion/contratos';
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
 * Los datos de pago de la academia, solo los que tienen valor (criterio 53 de 007b): Yape, con el QR y el número, y la cuenta bancaria.
 * La confirmación de la inscripción y el seguimiento usan el mismo bloque.
 */
export function DatosDePago({
  datos,
  qr,
  academia,
  nivel: Titulo,
}: {
  datos: DatosDePagoPublicos | undefined;
  qr: QrDeSolicitud;
  academia: string;
  /** El nivel de los títulos «Yape» y «Transferencia» según lo que tengan arriba. */
  nivel: 'h2' | 'h3';
}) {
  if (!datos || !hayDatosDePago(datos, qr)) return null;
  return (
    // Con QR, una sola columna: a media anchura el código queda chico para escanearlo desde otra pantalla.
    <div className={`grid items-start gap-3 ${qr && qr.imagen.estado !== 'error' ? '' : 'sm:grid-cols-2'}`}>
      {hayYape(datos, qr) ? (
        <section aria-label="Datos para pagar con Yape" className="hundido min-w-0 space-y-3 p-3">
          <Titulo className="titulo-tarjeta">Yape</Titulo>
          {qr ? <QrParaPagar qr={qr} academia={academia} /> : null}
          <dl className="space-y-1 text-sm">
            {datos.yapeNumero ? (
              <div>
                <dt className="text-pizarra">Número</dt>
                <dd className="font-mono text-lg font-semibold text-noche tabular-nums">{datos.yapeNumero}</dd>
              </div>
            ) : null}
            {datos.yapeTitular ? (
              <div>
                <dt className="text-pizarra">A nombre de</dt>
                <dd className="break-words text-noche">{datos.yapeTitular}</dd>
              </div>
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
          <dl className="mt-1 space-y-1 text-sm">
            {datos.transferenciaBanco ? (
              <div>
                <dt className="text-pizarra">Banco</dt>
                <dd className="break-words text-noche">{datos.transferenciaBanco}</dd>
              </div>
            ) : null}
            {datos.transferenciaCuenta ? (
              <div>
                <dt className="text-pizarra">Número de cuenta</dt>
                <dd className="font-mono break-all text-noche tabular-nums">{datos.transferenciaCuenta}</dd>
              </div>
            ) : null}
            {datos.transferenciaCci ? (
              <div>
                <dt className="text-pizarra">CCI</dt>
                <dd className="font-mono break-all text-noche tabular-nums">{datos.transferenciaCci}</dd>
              </div>
            ) : null}
            {datos.transferenciaTitular ? (
              <div>
                <dt className="text-pizarra">Titular</dt>
                <dd className="break-words text-noche">{datos.transferenciaTitular}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
