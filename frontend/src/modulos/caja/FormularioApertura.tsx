import { abrirCajaSchema, type Caja } from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, BarraDeAcciones, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { mensajesPorCampo } from './campos';
import { useAbrirCaja } from './hooks';
import { esErrorQueCambiaLaCaja, mensajeDeCaja } from './mensajes';

interface Propiedades {
  /** Se llama con la caja ya abierta cuando la API responde 201 (o 200 en un reintento). */
  alAbrir: (caja: Caja) => void;
  /** Un error que cambió la caja (ya estaba abierta, la de ayer sigue sin cerrar…): la página se actualiza y muestra el mensaje. */
  alFallar: (error: unknown) => void;
  /** Después de cerrar la caja de hoy: se abre una caja nueva, no la misma. */
  otra?: boolean;
}

/**
 * "Abrir tu caja" (HU-25, criterio 38 a de 006 y 26 de 040): pide el efectivo con el que empieza el día, sin proponer ningún monto. La clave de idempotencia se genera al mostrar el
 * formulario y se conserva en los reintentos: un doble clic o una respuesta perdida no abre dos cajas (criterio 16).
 */
export function FormularioApertura({ alAbrir, alFallar, otra = false }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const form = useForm<{ montoInicial: string }>({ defaultValues: { montoInicial: '' } });
  const { register, handleSubmit, setError, clearErrors, formState } = form;
  const abrir = useAbrirCaja();
  useAlPerderSesion(abrir.error);
  const pendiente = abrir.isPending;

  const enviar = handleSubmit(async ({ montoInicial }) => {
    const validado = abrirCajaSchema.safeParse({ claveIdempotencia: clave, montoInicial: montoInicial.trim() });
    if (!validado.success) {
      const mensajes = mensajesPorCampo(validado.error);
      setError('montoInicial', { message: mensajes['montoInicial'] ?? 'El monto inicial no es válido.' });
      return;
    }
    // `mutateAsync` y no los callbacks de `mutate`: al abrirse la caja, la página reemplaza este formulario y esos callbacks no se llamarían.
    try {
      alAbrir(await abrir.mutateAsync(validado.data));
    } catch (falla) {
      if (esErrorQueCambiaLaCaja(falla)) {
        alFallar(falla);
        return;
      }
      for (const { campo, mensaje } of erroresPorCampo(falla)) {
        if (campo === 'montoInicial' || campo === '') setError('montoInicial', { message: mensaje });
      }
    }
  });

  const errorGeneral =
    abrir.isError &&
    !esErrorQueCambiaLaCaja(abrir.error) &&
    !esErrorDeApi(abrir.error, 401) &&
    !esErrorDeCambioDeSesion(abrir.error) &&
    erroresPorCampo(abrir.error).length === 0;

  return (
    <section aria-label="Abrir caja" className="seccion space-y-4 p-4 sm:p-6">
      <h2 className="titulo-seccion">{otra ? 'Abrir otra caja' : 'Abrir tu caja'}</h2>
      <p className="text-pizarra">
        {otra
          ? 'Tu caja anterior ya está cerrada. La nueva empieza aparte: registra el efectivo con el que empiezas.'
          : 'Todavía no abriste tu caja de hoy. Antes de cobrar, registra el efectivo con el que empiezas el día.'}
      </p>
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="space-y-4">
        <fieldset disabled={pendiente} className="min-w-0">
          <legend className="sr-only">Apertura de la caja</legend>
          <CampoTexto
            etiqueta="Monto inicial (S/)"
            inputMode="decimal"
            autoComplete="off"
            ayuda="El efectivo con el que empiezas el día: lo que te entregan el dueño o el administrador. Puede ser 0. En efectivo no hay monedas de menos de S/ 0.10."
            error={formState.errors.montoInicial?.message}
            {...register('montoInicial', { onChange: () => clearErrors('montoInicial') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeCaja(abrir.error)}</Alerta> : null}
        <BarraDeAcciones className="sm:justify-end">
          <button type="submit" disabled={pendiente} className={`${ESTILO_BOTON.primario} max-sm:flex-1`}>
            {pendiente ? 'Abriendo…' : 'Abrir caja'}
          </button>
        </BarraDeAcciones>
      </form>
    </section>
  );
}
