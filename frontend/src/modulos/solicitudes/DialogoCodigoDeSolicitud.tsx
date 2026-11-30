import {
  aplicarDescuentoSchema,
  LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA,
  type SolicitudPanel,
} from '@aquagestion/contratos';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo } from '../../lib/errores';
import { motivoDelError } from '../descuentos/formato';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useAplicarDescuento, useQuitarDescuento } from './hooks';
import { esCodigoSinSalida, mensajeDeCodigo } from './mensajes';

interface Propiedades {
  solicitud: SolicitudPanel;
  alCerrar: () => void;
  /** Se llama con la solicitud ya cambiada cuando la API responde 200. */
  alCambiar: (solicitud: SolicitudPanel) => void;
}

/**
 * Aplicar un código de descuento a una solicitud que espera el pago (HU-10, criterio 21 de 015): recepción escribe el código y la API lo valida
 * (existe, vigente, aplica al plan, con usos, y los usos del alumno si ya existe). Si la solicitud ya tiene un código, este lo reemplaza. La web no
 * calcula el descuento: muestra el total que responde la API.
 */
export function DialogoAplicarCodigo({ solicitud, alCerrar, alCambiar }: Propiedades) {
  const form = useForm<{ codigo: string }>({ defaultValues: { codigo: '' } });
  const { register, handleSubmit, setError, clearErrors, formState } = form;
  const aplicar = useAplicarDescuento();
  useAlPerderSesion(aplicar.error);
  const pendiente = aplicar.isPending;
  const sinSalida = aplicar.isError && esCodigoSinSalida(aplicar.error);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const enviar = handleSubmit(({ codigo }) => {
    if (pendiente) return;
    const validado = aplicarDescuentoSchema.safeParse({ codigo: codigo.trim() });
    if (!validado.success) {
      setError('codigo', { message: validado.error.issues[0]?.message ?? 'El código no es válido.' });
      return;
    }
    aplicar.mutate(
      { id: solicitud.id, datos: validado.data },
      {
        onSuccess: alCambiar,
        onError: (falla) => {
          if (motivoDelError(falla) !== null) {
            setError('codigo', { message: mensajeDeCodigo(falla) });
            return;
          }
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'codigo' || campo === '') setError('codigo', { message: mensaje });
          }
        },
      },
    );
  });

  const errorGeneral =
    aplicar.isError &&
    motivoDelError(aplicar.error) === null &&
    !esErrorDeApi(aplicar.error, 401) &&
    !esErrorDeCambioDeSesion(aplicar.error) &&
    erroresPorCampo(aplicar.error).length === 0;

  return (
    <Modal titulo={`Aplicar un código a la solicitud ${solicitud.codigo}`} alCerrar={cerrar}>
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-2 space-y-4">
        <div className="space-y-1 text-slate-700">
          <p>
            Cliente:{' '}
            <strong className="break-words text-slate-900">
              {solicitud.nombres} {solicitud.apellidos}
            </strong>
          </p>
          <p>
            Total actual: <strong className="text-slate-900">{formatearSoles(solicitud.monto)}</strong>
            {solicitud.descuento ? ` (con el código ${solicitud.descuento.codigo})` : ''}
          </p>
          <p className="text-sm">
            {solicitud.descuento ? `El código nuevo reemplaza a ${solicitud.descuento.codigo}. ` : ''}
            El sistema revisa que el código exista, esté vigente, aplique al plan y tenga usos. El descuento se calcula
            sobre el monto de la solicitud y el total se redondea hacia arriba al sol entero.
          </p>
        </div>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0">
          <legend className="sr-only">Código de descuento</legend>
          <CampoTexto
            etiqueta="Código de descuento"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA}
            error={formState.errors.codigo?.message}
            {...register('codigo', { onChange: () => clearErrors('codigo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeCodigo(aplicar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Aplicando…' : 'Aplicar código'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Quitar el código de una solicitud sin pagar (criterio 21): el total vuelve al monto sin descuento y el uso del código se libera. */
export function DialogoQuitarCodigo({ solicitud, alCerrar, alCambiar }: Propiedades) {
  const quitar = useQuitarDescuento();
  useAlPerderSesion(quitar.error);
  const pendiente = quitar.isPending;
  const sinSalida = quitar.isError && esCodigoSinSalida(quitar.error);
  const descuento = solicitud.descuento;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const errorGeneral = quitar.isError && !esErrorDeApi(quitar.error, 401) && !esErrorDeCambioDeSesion(quitar.error);

  return (
    <Modal titulo={`Quitar el código de la solicitud ${solicitud.codigo}`} alCerrar={cerrar}>
      <div className="mt-2 space-y-4">
        <p className="text-slate-700">
          {descuento ? (
            <>
              Se quitará el código <strong className="font-mono text-slate-900">{descuento.codigo}</strong> de la
              solicitud de {solicitud.nombres} {solicitud.apellidos}. El total pasará de{' '}
              {formatearSoles(solicitud.monto)} a {formatearSoles(descuento.totalSinDescuento)} y el uso del código
              queda libre.
            </>
          ) : (
            'La solicitud no tiene un código aplicado.'
          )}
        </p>
        {errorGeneral ? <Alerta>{mensajeDeCodigo(quitar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="button"
            onClick={() => quitar.mutate({ id: solicitud.id }, { onSuccess: alCambiar })}
            disabled={pendiente || sinSalida}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Quitando…' : 'Quitar código'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
