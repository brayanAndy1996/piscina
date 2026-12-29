import { useCallback, useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import {
  borrarBorrador,
  type CamposDelBorrador,
  ESPERA_DE_GUARDADO_MS,
  guardarBorrador,
  hayAlgoEscrito,
} from './borrador';
import { CAMPOS_INICIALES, type CamposInscripcion, type Paso } from './campos';

interface Opciones {
  nombreCorto: string;
  form: UseFormReturn<CamposInscripcion>;
  paso: Paso;
  claveIdempotencia: string;
}

/**
 * Guarda el borrador de la inscripción en la pestaña (lote 029, cambio 3): cada cambio del formulario o del paso, con una espera corta, y de
 * inmediato si la página se cierra o se recarga antes de que termine la espera. Devuelve si hay algo escrito y las dos formas de borrarlo:
 * `reiniciar` (el botón «Borrar datos y empezar de nuevo»: el formulario sigue en uso) y `cerrar` (el envío ya se registró: no se guarda más).
 */
export function useBorrador({ nombreCorto, form, paso, claveIdempotencia }: Opciones) {
  const [hayEscrito, setHayEscrito] = useState(() => hayAlgoEscrito(form.getValues()));
  const temporizador = useRef<number | undefined>(undefined);
  const suspendido = useRef(false);
  const ultimo = useRef({ paso, claveIdempotencia });
  const primeraVez = useRef(true);

  useEffect(() => {
    ultimo.current = { paso, claveIdempotencia };
  }, [paso, claveIdempotencia]);

  const detener = useCallback(() => {
    window.clearTimeout(temporizador.current);
    temporizador.current = undefined;
  }, []);

  const escribir = useCallback(() => {
    detener();
    if (suspendido.current) return;
    const { quien, alumno, fichaMedica, inscripcion, ...resto } = form.getValues();
    // De una persona mayor no se guarda el apoderado: no es parte de su inscripción (en la página sigue escrito).
    const apoderado = quien === 'MAYOR' ? CAMPOS_INICIALES.apoderado : resto.apoderado;
    const campos: CamposDelBorrador = { quien, alumno, fichaMedica, apoderado, inscripcion };
    guardarBorrador(nombreCorto, { ...ultimo.current, campos });
  }, [detener, form, nombreCorto]);

  const programar = useCallback(() => {
    if (suspendido.current) return;
    detener();
    temporizador.current = window.setTimeout(escribir, ESPERA_DE_GUARDADO_MS);
  }, [detener, escribir]);

  // Cada cambio del formulario.
  useEffect(() => {
    const suscripcion = form.watch(() => {
      setHayEscrito(hayAlgoEscrito(form.getValues()));
      programar();
    });
    return () => suscripcion.unsubscribe();
  }, [form, programar]);

  // Cada cambio de paso o de clave. Abrir la página no renueva el vencimiento del borrador recuperado.
  useEffect(() => {
    if (primeraVez.current) {
      primeraVez.current = false;
      return;
    }
    programar();
  }, [paso, claveIdempotencia, programar]);

  // Al cerrar o recargar la página, o al salir de ella, lo pendiente se guarda ya.
  useEffect(() => {
    const guardarLoPendiente = () => {
      if (temporizador.current !== undefined) escribir();
    };
    window.addEventListener('pagehide', guardarLoPendiente);
    return () => {
      window.removeEventListener('pagehide', guardarLoPendiente);
      guardarLoPendiente();
    };
  }, [escribir]);

  /** Borra el borrador y deja el formulario en uso: lo que se escriba después se guarda otra vez. */
  const reiniciar = useCallback(() => {
    detener();
    borrarBorrador(nombreCorto);
    setHayEscrito(false);
  }, [detener, nombreCorto]);

  /** Borra el borrador y no guarda más: la solicitud ya quedó registrada. */
  const cerrar = useCallback(() => {
    suspendido.current = true;
    detener();
    borrarBorrador(nombreCorto);
  }, [detener, nombreCorto]);

  return { hayEscrito, reiniciar, cerrar };
}
