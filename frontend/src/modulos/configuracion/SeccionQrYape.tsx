import { LOGO_TAMANO_MAXIMO, LOGO_TIPOS } from '@aquagestion/contratos';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { SelectorDeArchivo } from '../../componentes/SelectorDeArchivo';
import { Alerta, Cargando, ESTILO_BOTON } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { pedirQrDelPersonal } from '../qr-yape/api';
import { useImagenDeObjeto } from '../qr-yape/hooks';
import { ImagenQr } from '../qr-yape/ImagenQr';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { DialogoQuitarQrYape } from './DialogoQuitarQrYape';
import { useQrYape, useSubirQrYape } from './hooks';

/** El QR se sube con los mismos límites que el logo (D-43, punto 12): el lector del servidor es el mismo. */
const MEGABYTES_MAXIMOS = LOGO_TAMANO_MAXIMO / (1024 * 1024);

export const MENSAJE_QR_TIPO = 'Elige una imagen JPG o PNG.';
export const MENSAJE_QR_PESO = `La imagen pesa más de ${MEGABYTES_MAXIMOS} MB.`;
export const MENSAJE_QR_NO_VALIDO = 'La imagen no es válida. Sube un JPG o PNG de al menos 100 × 100 píxeles.';

function avisoDeQr(archivo: Pick<File, 'type' | 'size'>): string | null {
  if (!(LOGO_TIPOS as readonly string[]).includes(archivo.type)) return MENSAJE_QR_TIPO;
  if (archivo.size > LOGO_TAMANO_MAXIMO) return MENSAJE_QR_PESO;
  return null;
}

function useQrElegido() {
  const [elegido, setElegido] = useState<{ archivo: File; url: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // La dirección local de la vista previa se libera al elegir otra imagen, al cancelar y al salir.
  const urlActual = useRef<string | null>(null);
  const liberar = useCallback(() => {
    if (urlActual.current) URL.revokeObjectURL(urlActual.current);
    urlActual.current = null;
  }, []);
  useEffect(() => liberar, [liberar]);

  const elegir = useCallback(
    (archivo: File | null) => {
      liberar();
      const problema = archivo ? avisoDeQr(archivo) : null;
      setAviso(problema);
      if (!archivo || problema) {
        setElegido(null);
        return;
      }
      const url = URL.createObjectURL(archivo);
      urlActual.current = url;
      setElegido({ archivo, url });
    },
    [liberar],
  );

  return { elegido, aviso, elegir };
}

/**
 * El QR guardado, pedido con la sesión. Si no se puede traer o pintar, se dice sin más: se puede subir otro igual. La dirección es siempre
 * la misma, así que quien lo usa le pone como `key` la fecha del QR para que se pida otra vez al cambiarlo.
 */
function QrGuardado() {
  const { imagen, fallar } = useImagenDeObjeto(pedirQrDelPersonal);
  useAlPerderSesion(imagen.estado === 'error' ? imagen.error : null);
  if (imagen.estado === 'cargando') {
    return <div aria-hidden="true" className="esqueleto aspect-square w-full max-w-64" />;
  }
  if (imagen.estado === 'error') {
    return <p className="text-sm text-atencion">No pudimos mostrar la imagen del QR guardado.</p>;
  }
  return (
    <div className="w-full max-w-64 overflow-hidden rounded-control border border-borde-suave bg-superficie p-2">
      <ImagenQr src={imagen.url} alt="QR de Yape guardado" alFallar={fallar} />
    </div>
  );
}

/**
 * La sección «QR de Yape» de `/panel/configuracion` (lote 037b, criterio 6.8): el QR vigente, elegir una imagen con su vista previa,
 * «Guardar QR» y «Quitar QR» con confirmación. Va fuera del formulario de la configuración, como el logo.
 */
export function SeccionQrYape() {
  const consulta = useQrYape();
  const subir = useSubirQrYape();
  const { elegido, aviso, elegir } = useQrElegido();
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);
  const idEntrada = useId();
  const idAviso = `${idEntrada}-aviso`;
  const idAyuda = `${idEntrada}-ayuda`;
  const entrada = useRef<HTMLInputElement>(null);
  // Tras «Guardar QR», «Cancelar» o «Quitar» desaparece el botón pulsado: el foco vuelve al selector de archivo, cuando ya esté habilitado
  // y el diálogo cerrado.
  const devolverFoco = useRef(false);
  useEffect(() => {
    if (!devolverFoco.current || subir.isPending || quitando) return;
    devolverFoco.current = false;
    entrada.current?.focus();
  });
  useAlPerderSesion(consulta.error, subir.error);

  const vigente = consulta.data ?? null;

  function limpiarEntrada() {
    if (entrada.current) entrada.current.value = '';
  }

  function guardar() {
    if (!elegido) return;
    setMensaje(null);
    subir.mutate(elegido.archivo, {
      onSuccess: () => {
        elegir(null);
        limpiarEntrada();
        devolverFoco.current = true;
        setMensaje('QR guardado.');
      },
    });
  }

  function cancelar() {
    elegir(null);
    limpiarEntrada();
    devolverFoco.current = true;
    subir.reset();
  }

  const errorDeSubida =
    subir.isError && !esErrorDeApi(subir.error, 401) && !esErrorDeCambioDeSesion(subir.error) ? subir.error : null;
  const mensajeDeError = errorDeSubida
    ? esErrorDeApi(errorDeSubida, 400, 'IMAGEN_NO_VALIDA')
      ? MENSAJE_QR_NO_VALIDO
      : esErrorDeApi(errorDeSubida, 413)
        ? MENSAJE_QR_PESO
        : mensajeGeneral(errorDeSubida)
    : null;

  return (
    <section aria-labelledby={`${idEntrada}-titulo`} className="seccion min-w-0 space-y-4 p-4 sm:p-6">
      <div>
        <h2 id={`${idEntrada}-titulo`} className="titulo-seccion">
          QR de Yape
        </h2>
        <p className="text-sm text-pizarra">
          Sube el QR que te da Yape para la cuenta de la academia. Es el que verán quienes paguen.
        </p>
      </div>

      {consulta.isPending ? (
        <Cargando texto="Cargando el QR…" rol={null} variante="linea" />
      ) : consulta.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <p className="min-w-0 text-sm text-atencion">No pudimos consultar el QR de tu academia.</p>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Consultar el QR de nuevo
          </button>
        </div>
      ) : vigente ? (
        <div className="space-y-3">
          <QrGuardado key={vigente.actualizadoEn} />
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 text-noche">
              QR actual: {vigente.ancho} × {vigente.alto} píxeles.
            </p>
            <button type="button" onClick={() => setQuitando(true)} className={ESTILO_BOTON.peligro}>
              Quitar QR
            </button>
          </div>
        </div>
      ) : (
        <p className="text-pizarra">Tu academia todavía no tiene QR de Yape.</p>
      )}

      <div>
        <label htmlFor={idEntrada} className="block text-etiqueta font-semibold text-noche">
          {vigente ? 'Cambiar el QR' : 'Imagen del QR'}
        </label>
        <SelectorDeArchivo
          ref={entrada}
          id={idEntrada}
          texto="Elegir imagen"
          icono="imagen"
          accept={LOGO_TIPOS.join(',')}
          disabled={subir.isPending}
          aria-invalid={aviso ? true : undefined}
          aria-describedby={aviso ? `${idAyuda} ${idAviso}` : idAyuda}
          onChange={(evento) => {
            const archivo = evento.target.files?.[0] ?? null;
            setMensaje(null);
            subir.reset();
            elegir(archivo);
            // Un archivo que no sirve no queda en el selector: así se puede volver a elegir el mismo después de corregirlo.
            if (archivo && avisoDeQr(archivo)) evento.target.value = '';
          }}
        />
        <p id={idAyuda} className="mt-1.5 text-sm text-pizarra">
          JPG o PNG de hasta {MEGABYTES_MAXIMOS} MB.
        </p>
        {aviso ? (
          <p id={idAviso} role="alert" className="mt-1.5 text-etiqueta font-medium text-error">
            {aviso}
          </p>
        ) : null}
      </div>

      {elegido ? (
        <div className="space-y-3">
          <p className="text-sm break-all text-noche">Comprueba que sea el QR correcto: {elegido.archivo.name}</p>
          <div className="w-full max-w-64 overflow-hidden rounded-control border border-borde-suave bg-superficie p-2">
            <ImagenQr src={elegido.url} alt="Vista previa del QR elegido" />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={guardar} disabled={subir.isPending} className={ESTILO_BOTON.primario}>
              {subir.isPending ? 'Guardando…' : 'Guardar QR'}
            </button>
            <button type="button" onClick={cancelar} disabled={subir.isPending} className={ESTILO_BOTON.secundario}>
              Cancelar
            </button>
          </div>
        </div>
      ) : null}

      {mensajeDeError ? <Alerta>{mensajeDeError}</Alerta> : null}
      {mensaje ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {mensaje}
        </p>
      ) : null}

      {quitando ? (
        <DialogoQuitarQrYape
          alCerrar={() => setQuitando(false)}
          alQuitar={() => {
            devolverFoco.current = true;
            subir.reset();
            setMensaje('QR quitado.');
          }}
        />
      ) : null}
    </section>
  );
}
