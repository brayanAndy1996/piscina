import { FOTO_TIPOS } from '@aquagestion/contratos';
import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { SelectorDeArchivo } from '../../componentes/SelectorDeArchivo';
import { Alerta, Aviso, ESTILO_BOTON } from '../../componentes/ui';
import { nuevaClaveUuid } from '../../lib/uuid';
import { FOTO_ACCEPT } from '../foto/validacion';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useRefrescarFotos, useSubirFoto } from './hooks';
import {
  esSubidaQueCortaElLote,
  esSubidaSinReintento,
  mensajeDeSubida,
  TEXTO_NO_SE_PUDO_ACHICAR,
  TEXTO_FOTOS_PENDIENTES,
  TEXTO_SOLO_JPG_PNG,
} from './mensajes';
import { FotoNoSeAchica, prepararFoto } from './reducirEnNavegador';

interface Propiedades {
  alumnoId: string;
  /** Los nombres del alumno, para los mensajes («Valentina ya tiene las 20 fotos…»). */
  nombre: string;
  /** Cuántas fotos caben todavía este mes (el máximo menos las que lleva el alumno). */
  restantes: number;
  /** Quien puede registrar el uso de imagen lo tiene en la misma página: el aviso de «sin autorización» lo dice así. */
  puedeRegistrar: boolean;
  /** Las fotos de quien sube esperan la aprobación de recepción (041b, criterio 48): se avisa antes y después de subir. */
  quedaPendiente?: boolean;
}

type EstadoDeLaFoto = 'espera' | 'achicando' | 'subiendo' | 'error';

interface Foto {
  /** Identifica la fila en pantalla; no viaja a la API. */
  local: string;
  archivo: File;
  /** La clave de idempotencia de esta foto: se genera al elegirla y se reutiliza en cada reintento hasta recibir 201 o 200 (criterio 13). */
  clave: string;
  estado: EstadoDeLaFoto;
  error: string | null;
  reintentable: boolean;
}

const TEXTO_DEL_ESTADO: Readonly<Record<EstadoDeLaFoto, string>> = {
  espera: 'En espera',
  achicando: 'Preparando la foto…',
  subiendo: 'Subiendo…',
  error: '',
};

function textoDeLaCantidad(n: number, quedaPendiente: boolean): string {
  const subidas = n === 1 ? 'Se subió 1 foto.' : `Se subieron ${n} fotos.`;
  if (!quedaPendiente) return subidas;
  return `${subidas} ${n === 1 ? 'Queda pendiente hasta que recepción la apruebe.' : 'Quedan pendientes hasta que recepción las apruebe.'}`;
}

/**
 * «Subir fotos» (spec 014a, criterio 28; HU-22, RNF-01): elige una o varias fotos JPG o PNG del celular o de la cámara, achica en el navegador las que
 * pasan de 5 MB o de 4 000 píxeles (DT-11) y las sube de a una, cada una con su propia `X-Clave-Idempotencia`, que se reutiliza al reintentar (un corte de
 * red no duplica la foto). Un error de una foto no frena a las demás; uno que vale para todo el lote (el límite del mes, la falta de autorización, que el
 * alumno ya no está activo) corta el lote y lo dice. Al terminar vuelve a pedir la lista.
 */
export function SubirFotos({ alumnoId, nombre, restantes, puedeRegistrar, quedaPendiente = false }: Propiedades) {
  const idEntrada = useId();
  const idCamara = useId();
  const [cola, setCola] = useState<Foto[]>([]);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [resumen, setResumen] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const subir = useSubirFoto();
  const refrescar = useRefrescarFotos();
  useAlPerderSesion(subir.error);
  // Una sola tanda a la vez, aunque se pulse dos veces antes de que la pantalla se pinte, y sin seguir subiendo si la sección se cierra.
  const enCurso = useRef(false);
  const activo = useRef(true);
  useEffect(() => {
    activo.current = true;
    return () => {
      activo.current = false;
    };
  }, []);

  const cambiar = (local: string, cambios: Partial<Foto>) =>
    setCola((actual) => actual.map((foto) => (foto.local === local ? { ...foto, ...cambios } : foto)));

  const correr = async (lote: readonly Foto[]) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    setResumen(null);
    let subidas = 0;
    const corte: string[] = [];
    try {
      for (const [indice, foto] of lote.entries()) {
        if (!activo.current) break;
        cambiar(foto.local, { estado: 'achicando', error: null });
        let imagen: Blob;
        try {
          imagen = await prepararFoto(foto.archivo);
        } catch (falla) {
          const mensaje =
            falla instanceof FotoNoSeAchica ? TEXTO_NO_SE_PUDO_ACHICAR : 'No pudimos preparar la foto. Elige otra.';
          cambiar(foto.local, { estado: 'error', error: mensaje, reintentable: false });
          continue;
        }
        if (!activo.current) break;
        cambiar(foto.local, { estado: 'subiendo' });
        try {
          await subir.mutateAsync({ alumnoId, imagen, clave: foto.clave });
          subidas += 1;
          setCola((actual) => actual.filter((otra) => otra.local !== foto.local));
        } catch (falla) {
          // La sesión ya no vale o cambió: la web lleva a pedirla otra vez; no se sigue ni se dice nada aquí.
          if (esErrorDeApi(falla, 401) || esErrorDeCambioDeSesion(falla)) {
            setCola((actual) => actual.filter((otra) => otra.estado === 'error'));
            break;
          }
          cambiar(foto.local, {
            estado: 'error',
            error: mensajeDeSubida(falla, nombre, puedeRegistrar),
            reintentable: !esSubidaSinReintento(falla),
          });
          if (esSubidaQueCortaElLote(falla)) {
            const sinSubir = lote.slice(indice + 1);
            if (sinSubir.length > 0) {
              const quitar = new Set(sinSubir.map((otra) => otra.local));
              setCola((actual) => actual.filter((otra) => !quitar.has(otra.local)));
              corte.push(
                sinSubir.length === 1
                  ? 'No se subió la otra foto que elegiste.'
                  : `No se subieron las otras ${sinSubir.length} fotos que elegiste.`,
              );
            }
            break;
          }
        }
      }
    } finally {
      enCurso.current = false;
      if (activo.current) {
        setOcupado(false);
        setResumen(subidas > 0 ? textoDeLaCantidad(subidas, quedaPendiente) : null);
        if (corte.length > 0) setAvisos((actual) => [...actual, ...corte]);
      }
      await refrescar();
    }
  };

  const elegir = (archivos: File[]) => {
    if (archivos.length === 0 || enCurso.current) return;
    const nuevos: string[] = [];
    const validos = archivos.filter((archivo) => {
      const sirve = (FOTO_TIPOS as readonly string[]).includes(archivo.type);
      if (!sirve) nuevos.push(`${archivo.name}: ${TEXTO_SOLO_JPG_PNG}`);
      return sirve;
    });
    // Sin lugar para todas: se suben las primeras y se dice cuántas quedaron fuera (la API vuelve a comprobar el límite con la hora de la subida).
    const lugar = Math.max(restantes - cola.length, 0);
    const aceptados = validos.slice(0, lugar);
    if (validos.length > aceptados.length) {
      nuevos.push(
        lugar === 0
          ? 'No hay lugar para más fotos este mes.'
          : `Solo hay lugar para ${lugar} ${lugar === 1 ? 'foto más' : 'fotos más'} este mes: subimos las primeras ${lugar}.`,
      );
    }
    setAvisos(nuevos);
    if (aceptados.length === 0) return;
    const lote: Foto[] = aceptados.map((archivo) => ({
      local: nuevaClaveUuid(),
      archivo,
      clave: nuevaClaveUuid(),
      estado: 'espera',
      error: null,
      reintentable: false,
    }));
    setCola((actual) => [...actual, ...lote]);
    void correr(lote);
  };

  const reintentar = (foto: Foto) => {
    setAvisos([]);
    void correr([foto]);
  };
  const quitar = (local: string) => setCola((actual) => actual.filter((foto) => foto.local !== local));

  const alCambiar = (evento: ChangeEvent<HTMLInputElement>) => {
    const archivos = [...(evento.target.files ?? [])];
    // Se vacía el selector para poder elegir de nuevo la misma foto después de corregirla.
    evento.target.value = '';
    elegir(archivos);
  };

  return (
    <div className="space-y-3">
      {quedaPendiente ? <p className="text-sm text-pizarra">{TEXTO_FOTOS_PENDIENTES}</p> : null}
      <fieldset disabled={ocupado} className="min-w-0 space-y-3">
        <legend className="sr-only">Subir fotos</legend>
        <div>
          <label htmlFor={idEntrada} className="block text-etiqueta font-semibold text-noche">
            Subir fotos
          </label>
          <SelectorDeArchivo
            id={idEntrada}
            texto="Elegir fotos"
            icono="imagen"
            accept={FOTO_ACCEPT}
            multiple
            onChange={alCambiar}
            aria-describedby={`${idEntrada}-ayuda`}
          />
          <p id={`${idEntrada}-ayuda`} className="mt-1 text-etiqueta text-pizarra">
            Fotos JPG o PNG, de la galería o de la cámara. Las muy grandes se achican antes de subirlas.
          </p>
        </div>
        {/* En el celular, un acceso directo a la cámara; en una PC no hace falta (el selector de arriba ya la ofrece). */}
        <div className="hidden pointer-coarse:block">
          <label htmlFor={idCamara} className="block text-etiqueta font-semibold text-noche">
            Tomar una foto
          </label>
          <SelectorDeArchivo
            id={idCamara}
            texto="Abrir la cámara"
            icono="camara"
            accept={FOTO_ACCEPT}
            capture="environment"
            onChange={alCambiar}
          />
        </div>
      </fieldset>

      {avisos.map((aviso) => (
        <Aviso key={aviso}>{aviso}</Aviso>
      ))}

      {cola.length > 0 ? (
        <ul aria-label="Fotos por subir" className="space-y-2">
          {cola.map((foto) => (
            <li key={foto.local} className="space-y-2 rounded-control border border-separador bg-suave p-3">
              <p className="break-words font-medium text-noche">{foto.archivo.name}</p>
              {foto.estado === 'error' ? (
                <>
                  <Alerta>{foto.error}</Alerta>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    {foto.reintentable ? (
                      <button
                        type="button"
                        disabled={ocupado}
                        onClick={() => reintentar(foto)}
                        aria-label={`Volver a intentar con ${foto.archivo.name}`}
                        className={ESTILO_BOTON.secundario}
                      >
                        Volver a intentar
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => quitar(foto.local)}
                      aria-label={`Quitar ${foto.archivo.name}`}
                      className={ESTILO_BOTON.secundario}
                    >
                      Quitar
                    </button>
                  </div>
                </>
              ) : (
                <p role="status" className="text-sm text-pizarra">
                  {TEXTO_DEL_ESTADO[foto.estado]}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {resumen ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo p-3 text-exito">
          {resumen}
        </p>
      ) : null}
    </div>
  );
}
