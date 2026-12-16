import { LOGO_TAMANO_MAXIMO, LOGO_TIPOS } from '@aquagestion/contratos';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { CuadroDeLogo, Distintivo } from '../../componentes/Distintivo';
import { SelectorDeArchivo } from '../../componentes/SelectorDeArchivo';
import { Alerta, Cargando, ESTILO_BOTON } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { useUsuario } from '../sesion/contexto';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { DialogoQuitarLogo } from './DialogoQuitarLogo';
import { useLogo, useSubirLogo } from './hooks';

const MEGABYTES_MAXIMOS = LOGO_TAMANO_MAXIMO / (1024 * 1024);

export const MENSAJE_LOGO_TIPO = 'Elige una imagen JPG o PNG.';
export const MENSAJE_LOGO_PESO = `La imagen pesa más de ${MEGABYTES_MAXIMOS} MB.`;
export const MENSAJE_LOGO_NO_VALIDA = 'La imagen no es válida. Sube un JPG o PNG de al menos 100 × 100 píxeles.';
const AYUDA_LOGO = `JPG o PNG de hasta ${MEGABYTES_MAXIMOS} MB. Se verá en un cuadro pequeño: un logo cuadrado y con fondo transparente se ve mejor.`;
const ACCEPT_LOGO = LOGO_TIPOS.join(',');

/** Lo que se le avisa a la persona antes de enviar el archivo, sin llamar a la API (criterio 22). Las dimensiones las comprueba solo la API. */
function avisoDeLogo(archivo: Pick<File, 'type' | 'size'>): string | null {
  if (!(LOGO_TIPOS as readonly string[]).includes(archivo.type)) return MENSAJE_LOGO_TIPO;
  if (archivo.size > LOGO_TAMANO_MAXIMO) return MENSAJE_LOGO_PESO;
  return null;
}

interface LogoElegido {
  archivo: File;
  /** Dirección local para la vista previa; se libera al elegir otro, al cancelar y al salir. */
  url: string;
}

function useLogoElegido() {
  const [logo, setLogo] = useState<LogoElegido | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const urlActual = useRef<string | null>(null);

  const liberar = useCallback(() => {
    if (urlActual.current) URL.revokeObjectURL(urlActual.current);
    urlActual.current = null;
  }, []);
  useEffect(() => liberar, [liberar]);

  const elegir = useCallback(
    (archivo: File | null) => {
      liberar();
      const problema = archivo ? avisoDeLogo(archivo) : null;
      setAviso(problema);
      if (!archivo || problema) {
        setLogo(null);
        return;
      }
      const url = URL.createObjectURL(archivo);
      urlActual.current = url;
      setLogo({ archivo, url });
    },
    [liberar],
  );

  return { logo, aviso, elegir };
}

/**
 * La sección «Logo» de `/panel/configuracion` (spec 022a, criterios 21 a 23; PQ-2, PQ-3, PQ-5): el logo vigente (o el distintivo genérico),
 * elegir una imagen con su vista previa local, «Guardar logo» y «Quitar logo» con confirmación. Va fuera del formulario de la configuración:
 * no cambia «Guardar cambios» ni su aviso de cambios sin guardar. Solo la ve el administrador (la página ya exige `CONFIGURAR_ACADEMIA`).
 */
export function SeccionLogo() {
  const usuario = useUsuario();
  const consulta = useLogo();
  const subir = useSubirLogo();
  const { logo: elegido, aviso, elegir } = useLogoElegido();
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);
  const idEntrada = useId();
  const idAviso = `${idEntrada}-aviso`;
  const idAyuda = `${idEntrada}-ayuda`;
  const entrada = useRef<HTMLInputElement>(null);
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
        setMensaje('Logo guardado.');
      },
    });
  }

  function cancelar() {
    elegir(null);
    limpiarEntrada();
    subir.reset();
  }

  const errorDeSubida =
    subir.isError && !esErrorDeApi(subir.error, 401) && !esErrorDeCambioDeSesion(subir.error) ? subir.error : null;
  const mensajeDeError = errorDeSubida
    ? esErrorDeApi(errorDeSubida, 400, 'IMAGEN_NO_VALIDA')
      ? MENSAJE_LOGO_NO_VALIDA
      : esErrorDeApi(errorDeSubida, 413)
        ? MENSAJE_LOGO_PESO
        : mensajeGeneral(errorDeSubida)
    : null;
  const errorGeneral =
    errorDeSubida && !esErrorDeApi(errorDeSubida, 400, 'IMAGEN_NO_VALIDA') && !esErrorDeApi(errorDeSubida, 413);

  return (
    <section aria-labelledby={`${idEntrada}-titulo`} className="seccion min-w-0 space-y-4 p-4 sm:p-6">
      <div>
        <h2 id={`${idEntrada}-titulo`} className="titulo-seccion">
          Logo
        </h2>
        <p className="text-sm text-pizarra">
          Se muestra junto al nombre de tu academia en el panel, en las páginas de inscripción y de seguimiento y en el
          ingreso.
        </p>
      </div>

      {consulta.isPending ? (
        <Cargando texto="Cargando el logo…" rol={null} variante="linea" />
      ) : consulta.isError ? (
        // Sin rol de alerta ni «Reintentar»: la sección es secundaria y no debe competir con los avisos del formulario de la configuración.
        // Subir un logo nuevo sigue disponible.
        <div className="flex flex-wrap items-center gap-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <p className="min-w-0 text-sm text-atencion">No pudimos consultar el logo de tu academia.</p>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Consultar de nuevo
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {vigente ? (
            <>
              <Distintivo tamano="grande" nombreCorto={usuario.academia.nombreCorto} />
              <p className="min-w-0 text-noche">
                Logo actual: {vigente.ancho} × {vigente.alto} píxeles.
              </p>
              <button type="button" onClick={() => setQuitando(true)} className={ESTILO_BOTON.peligro}>
                Quitar logo
              </button>
            </>
          ) : (
            <>
              <Distintivo tamano="grande" />
              <p className="min-w-0 text-pizarra">Tu academia todavía no tiene logo.</p>
            </>
          )}
        </div>
      )}

      <div>
        <label htmlFor={idEntrada} className="block text-etiqueta font-semibold text-noche">
          {elegido ? 'Cambiar la imagen' : 'Imagen del logo'}
        </label>
        <SelectorDeArchivo
          ref={entrada}
          id={idEntrada}
          texto="Elegir imagen"
          icono="imagen"
          accept={ACCEPT_LOGO}
          disabled={subir.isPending}
          aria-invalid={aviso ? true : undefined}
          aria-describedby={aviso ? `${idAyuda} ${idAviso}` : idAyuda}
          onChange={(evento) => {
            const archivo = evento.target.files?.[0] ?? null;
            setMensaje(null);
            subir.reset();
            elegir(archivo);
            // Un archivo que no sirve no queda en el selector: así se puede volver a elegir el mismo después de corregirlo.
            if (archivo && avisoDeLogo(archivo)) evento.target.value = '';
          }}
        />
        <p id={idAyuda} className="mt-1.5 text-sm text-pizarra">
          {AYUDA_LOGO}
        </p>
        {aviso ? (
          <p id={idAviso} role="alert" className="mt-1.5 text-etiqueta font-medium text-error">
            {aviso}
          </p>
        ) : null}
      </div>

      {elegido ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <CuadroDeLogo src={elegido.url} tamano="grande" alt="Vista previa del logo elegido" />
            <p className="min-w-0 text-sm break-all text-noche">{elegido.archivo.name}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={guardar} disabled={subir.isPending} className={ESTILO_BOTON.primario}>
              {subir.isPending ? 'Guardando…' : 'Guardar logo'}
            </button>
            <button type="button" onClick={cancelar} disabled={subir.isPending} className={ESTILO_BOTON.secundario}>
              Cancelar
            </button>
          </div>
        </div>
      ) : null}

      {mensajeDeError ? (
        <div className="space-y-3">
          <Alerta>{mensajeDeError}</Alerta>
          {errorGeneral && elegido ? (
            <button type="button" onClick={guardar} disabled={subir.isPending} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          ) : null}
        </div>
      ) : null}
      {mensaje ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {mensaje}
        </p>
      ) : null}

      {quitando ? (
        <DialogoQuitarLogo
          alCerrar={() => setQuitando(false)}
          alQuitar={() => {
            subir.reset();
            setMensaje('Logo quitado.');
          }}
        />
      ) : null}
    </section>
  );
}
