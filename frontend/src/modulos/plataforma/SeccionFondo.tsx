import {
  type AcademiaResumen,
  FONDO_LADO_RECOMENDADO,
  FONDO_MEDIDAS_SUGERIDAS,
  FONDO_TAMANO_MAXIMO,
  FONDO_TIPOS,
  type FormaDeFondo,
  type RespuestaApariencia,
} from '@aquagestion/contratos';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { SelectorDeArchivo } from '../../componentes/SelectorDeArchivo';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { direccionDelFondo } from '../../lib/apariencia';
import { useQuitarFondo, useRedirigirSiNoAutenticado, useSubirFondo } from './hooks';
import { MENSAJE_FONDO_PESO, MENSAJE_FONDO_TIPO, mensajeDeFondo } from './mensajes';

const TEXTOS = {
  escritorio: {
    titulo: 'Fondo para escritorio',
    para: 'escritorio',
    otra: 'celular',
    unaSola: 'Se usará también en el celular.',
  },
  celular: {
    titulo: 'Fondo para celular',
    para: 'celular',
    otra: 'escritorio',
    unaSola: 'Se usará también en el escritorio.',
  },
} as const;

export const MENSAJE_FONDO_BORROSO = 'Esta imagen puede verse borrosa o muy recortada.';

/** De la otra forma (una cuadrada vale para las dos) o con el lado mayor corto: se avisa, pero se puede guardar (P-5). */
function puedeVerseMal(forma: FormaDeFondo, ancho: number, alto: number): boolean {
  const deOtraForma = forma === 'escritorio' ? alto > ancho : ancho > alto;
  return deOtraForma || Math.max(ancho, alto) < FONDO_LADO_RECOMENDADO;
}

function problemaDe(archivo: Pick<File, 'type' | 'size'>): string | null {
  if (!(FONDO_TIPOS as readonly string[]).includes(archivo.type)) return MENSAJE_FONDO_TIPO;
  if (archivo.size > FONDO_TAMANO_MAXIMO) return MENSAJE_FONDO_PESO;
  return null;
}

/** La imagen elegida y todavía sin guardar, con su dirección local (que se libera al elegir otra, descartar y salir). */
function useImagenElegida() {
  const [elegida, setElegida] = useState<{ archivo: File; url: string } | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  const urlActual = useRef<string | null>(null);
  const liberar = useCallback(() => {
    if (urlActual.current) URL.revokeObjectURL(urlActual.current);
    urlActual.current = null;
  }, []);
  useEffect(() => liberar, [liberar]);

  const elegir = useCallback(
    (archivo: File | null) => {
      liberar();
      const motivo = archivo ? problemaDe(archivo) : null;
      setProblema(motivo);
      if (!archivo || motivo) {
        setElegida(null);
        return;
      }
      const url = URL.createObjectURL(archivo);
      urlActual.current = url;
      setElegida({ archivo, url });
    },
    [liberar],
  );

  return { elegida, problema, elegir };
}

/**
 * Una de las dos imágenes de fondo en el diálogo «Apariencia» (spec 048b, criterio 39): la vigente (la misma dirección pública que ven las
 * familias) o «Sin imagen», elegir otra con su vista previa, «Guardar imagen» y «Quitar» con confirmación. La confirmación va dentro de la
 * sección y no en otra ventana: el diálogo ya es una.
 */
export function SeccionFondo({
  academia,
  forma,
  fondos,
}: {
  academia: AcademiaResumen;
  forma: FormaDeFondo;
  fondos: RespuestaApariencia['fondos'];
}) {
  const textos = TEXTOS[forma];
  const vigente = fondos[forma];
  const subir = useSubirFondo(academia.id, forma);
  const quitar = useQuitarFondo(academia.id, forma);
  useRedirigirSiNoAutenticado(subir.error, quitar.error);
  const { elegida, problema, elegir } = useImagenElegida();
  const [medidas, setMedidas] = useState<{ url: string; ancho: number; alto: number } | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const id = useId();
  const idEntrada = `${id}-entrada`;
  const idAyuda = `${id}-ayuda`;
  const idProblema = `${id}-problema`;
  const entrada = useRef<HTMLInputElement>(null);
  const cancelarQuitar = useRef<HTMLButtonElement>(null);
  const ocupado = subir.isPending || quitar.isPending;

  // Tras guardar, descartar o quitar desaparece el botón pulsado: el foco vuelve al selector de archivo, cuando ya esté habilitado.
  const devolverFoco = useRef(false);
  useEffect(() => {
    if (!devolverFoco.current || ocupado || confirmando) return;
    devolverFoco.current = false;
    entrada.current?.focus();
  });
  useEffect(() => {
    if (confirmando) cancelarQuitar.current?.focus();
  }, [confirmando]);

  const sugeridas = FONDO_MEDIDAS_SUGERIDAS[forma];
  const url = elegida?.url ?? (vigente ? direccionDelFondo(academia.nombreCorto, forma, vigente.version) : null);
  const avisar = elegida && medidas?.url === elegida.url && puedeVerseMal(forma, medidas.ancho, medidas.alto);
  const unaSola = vigente && !fondos[textos.otra];

  function limpiarEntrada() {
    if (entrada.current) entrada.current.value = '';
  }

  function olvidarResultado() {
    setMensaje(null);
    subir.reset();
    quitar.reset();
  }

  function guardar() {
    if (!elegida) return;
    olvidarResultado();
    subir.mutate(elegida.archivo, {
      onSuccess: () => {
        elegir(null);
        limpiarEntrada();
        devolverFoco.current = true;
        setMensaje('Imagen guardada.');
      },
    });
  }

  function descartar() {
    elegir(null);
    limpiarEntrada();
    olvidarResultado();
    devolverFoco.current = true;
  }

  function confirmarQuitar() {
    olvidarResultado();
    quitar.mutate(undefined, {
      onSuccess: () => {
        setConfirmando(false);
        devolverFoco.current = true;
        setMensaje('Imagen quitada.');
      },
    });
  }

  const error = subir.error ?? quitar.error;

  return (
    <section aria-labelledby={`${id}-titulo`} className="min-w-0 space-y-3">
      <div>
        <h3 id={`${id}-titulo`} className="text-cuerpo font-bold text-noche">
          {textos.titulo}
        </h3>
        <p id={idAyuda} className="text-etiqueta text-pizarra">
          Sugerida: {sugeridas.ancho} × {sugeridas.alto} píxeles. JPG o PNG de hasta {FONDO_TAMANO_MAXIMO / 1024 / 1024}{' '}
          MB.
        </p>
      </div>

      <VistaDelFondo
        key={url ?? 'sin-imagen'}
        forma={forma}
        url={url}
        descripcion={
          elegida ? `Vista previa de la imagen elegida para ${textos.para}` : `Imagen actual para ${textos.para}`
        }
        nombre={academia.nombre}
        alMedir={(ancho, alto) => {
          if (url) setMedidas({ url, ancho, alto });
        }}
      />
      {elegida ? <p className="text-sm break-all text-noche">Sin guardar: {elegida.archivo.name}</p> : null}
      {avisar ? (
        <p
          role="status"
          className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-sm text-atencion"
        >
          {MENSAJE_FONDO_BORROSO}
        </p>
      ) : null}
      {unaSola && !elegida ? <p className="text-sm text-pizarra">{textos.unaSola}</p> : null}

      <div>
        <label htmlFor={idEntrada} className="block text-etiqueta font-semibold text-noche">
          Imagen para {textos.para}
        </label>
        <SelectorDeArchivo
          ref={entrada}
          id={idEntrada}
          texto={url ? 'Cambiar' : 'Elegir imagen'}
          icono="imagen"
          accept={FONDO_TIPOS.join(',')}
          disabled={ocupado}
          aria-invalid={problema ? true : undefined}
          aria-describedby={problema ? `${idAyuda} ${idProblema}` : idAyuda}
          onChange={(evento) => {
            const archivo = evento.target.files?.[0] ?? null;
            olvidarResultado();
            setConfirmando(false);
            elegir(archivo);
            // Un archivo que no sirve no queda en el selector: así se puede volver a elegir el mismo después de corregirlo.
            if (archivo && problemaDe(archivo)) evento.target.value = '';
          }}
        />
        {problema ? (
          <p id={idProblema} role="alert" className="mt-1.5 text-etiqueta font-medium text-error">
            {problema}
          </p>
        ) : null}
      </div>

      {elegida ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" onClick={guardar} disabled={ocupado} className={ESTILO_BOTON.primario}>
            {subir.isPending ? 'Guardando…' : 'Guardar imagen'}
          </button>
          <button type="button" onClick={descartar} disabled={ocupado} className={ESTILO_BOTON.secundario}>
            Descartar
          </button>
        </div>
      ) : null}

      {vigente && !elegida && !confirmando ? (
        <button
          type="button"
          onClick={() => {
            olvidarResultado();
            setConfirmando(true);
          }}
          aria-label={`Quitar el fondo para ${textos.para}`}
          className={`${ESTILO_BOTON.peligro} w-full sm:w-auto`}
        >
          Quitar
        </button>
      ) : null}

      {vigente && confirmando ? (
        <div
          role="group"
          aria-label={`¿Quitar el fondo para ${textos.para}?`}
          className="space-y-2 rounded-control border border-borde-suave p-3"
        >
          <p className="text-sm font-semibold text-noche">¿Quitar el fondo para {textos.para}?</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
            <button
              ref={cancelarQuitar}
              type="button"
              onClick={() => {
                setConfirmando(false);
                quitar.reset();
                devolverFoco.current = true;
              }}
              disabled={quitar.isPending}
              className={ESTILO_BOTON.secundario}
            >
              No, dejarla
            </button>
            <button
              type="button"
              onClick={confirmarQuitar}
              disabled={quitar.isPending}
              className={ESTILO_BOTON.peligro}
            >
              {quitar.isPending ? 'Quitando…' : 'Sí, quitar'}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <Alerta>
          {subir.error ? 'No se pudo guardar la imagen.' : 'No se pudo quitar la imagen.'} {mensajeDeFondo(error)}
        </Alerta>
      ) : null}
      {mensaje ? (
        <p role="status" className="text-cuerpo font-semibold text-exito">
          {mensaje}
        </p>
      ) : null}
    </section>
  );
}

/** Cómo se verá: la imagen recortada a la forma de la pantalla, con el velo del fondo liso y una tarjeta de ejemplo encima. */
function VistaDelFondo({
  forma,
  url,
  descripcion,
  nombre,
  alMedir,
}: {
  forma: FormaDeFondo;
  url: string | null;
  descripcion: string;
  nombre: string;
  alMedir: (ancho: number, alto: number) => void;
}) {
  const [fallo, setFallo] = useState(false);
  const marco = forma === 'escritorio' ? 'aspect-video w-full' : 'mx-auto aspect-[9/16] w-40';
  return (
    <div className={`relative overflow-hidden rounded-control border border-borde-suave bg-fondo ${marco}`}>
      {url && !fallo ? (
        <>
          <img
            src={url}
            alt={descripcion}
            onLoad={(evento) => alMedir(evento.currentTarget.naturalWidth, evento.currentTarget.naturalHeight)}
            onError={() => setFallo(true)}
            className="absolute inset-0 size-full object-cover object-center"
          />
          <div aria-hidden="true" className="absolute inset-0 bg-fondo/35" />
          <div className="absolute inset-0 grid place-items-center p-3">
            <div
              aria-hidden="true"
              className="max-w-full rounded-tarjeta bg-superficie px-3 py-2 text-center shadow-tarjeta"
            >
              <p className="text-etiqueta font-bold break-words text-noche">{nombre}</p>
              <p className="text-etiqueta text-pizarra">Tarjeta de ejemplo</p>
            </div>
          </div>
        </>
      ) : (
        <p className="absolute inset-0 grid place-items-center p-3 text-center text-sm text-pizarra">
          {url ? 'No pudimos mostrar la imagen.' : 'Sin imagen'}
        </p>
      )}
    </div>
  );
}
