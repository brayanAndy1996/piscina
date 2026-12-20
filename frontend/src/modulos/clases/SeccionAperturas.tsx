import type { MesDeApertura } from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { capitalizar, formatearMes } from '../../lib/fechas';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { limitesDeLaApertura, mensajeMesNoPermitido, sePuedeAbrirHoy, textoDeLaApertura } from './aperturas';
import { useAperturas, useProgramarApertura } from './hooks';

const MENSAJE_FECHA_VACIA = 'Elige el día desde el que se abre.';

/**
 * «Inscripción anticipada» (031b, D-40; criterio 25): para el mes siguiente y el que le sigue, desde cuándo se pueden inscribir los
 * clientes nuevos, con «Abrir desde…», «Abrir hoy» y «Quitar apertura». Lo que se muestra y los límites del campo salen de la API.
 */
export function SeccionAperturas() {
  const consulta = useAperturas();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  return (
    <section aria-labelledby="titulo-inscripcion-anticipada" className="flex flex-col gap-3">
      <h2 id="titulo-inscripcion-anticipada" className="text-lg font-semibold text-noche">
        Inscripción anticipada
      </h2>
      <p className="text-pizarra">
        Elige desde qué día los clientes nuevos pueden inscribirse al mes siguiente, antes de que empiece la ventana de
        renovación. Desde ese día solo usan los cupos libres: los lugares de quienes renuevan siguen apartados.
      </p>
      {datos ? (
        <div className="grid gap-4 md:grid-cols-2">
          {datos.meses.map((mes) => (
            <TarjetaDeApertura key={mes.mes} mes={mes} hoy={datos.hoy} />
          ))}
        </div>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudo cargar la inscripción anticipada. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando la inscripción anticipada…" />
      )}
    </section>
  );
}

interface CamposApertura {
  abreEl: string;
}

function TarjetaDeApertura({ mes, hoy }: { mes: MesDeApertura; hoy: string }) {
  const { min, max } = limitesDeLaApertura(mes.mes);
  const nombre = capitalizar(formatearMes(mes.mes));
  const [eligiendo, setEligiendo] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const { register, handleSubmit, setError, clearErrors, reset, formState } = useForm<CamposApertura>({
    defaultValues: { abreEl: mes.abreEl ?? '' },
  });
  const programar = useProgramarApertura();
  useAlPerderSesion(programar.error);
  const pendiente = programar.isPending;
  const errorDelCampo = formState.errors.abreEl?.message;

  const cerrarCampo = () => {
    setEligiendo(false);
    clearErrors();
    reset({ abreEl: mes.abreEl ?? '' });
  };

  // Un 400 va junto al campo; un 409 (el mes ya no se puede programar) también, si está a la vista, y si no, como aviso de la tarjeta.
  const alFallar = (error: unknown) => {
    if (esErrorDeApi(error, 401) || esErrorDeCambioDeSesion(error)) return;
    const mensajeDelCampo = esErrorDeApi(error, 409, 'MES_NO_PERMITIDO')
      ? mensajeMesNoPermitido(error)
      : erroresPorCampo(error).find((fila) => fila.campo === 'abreEl')?.mensaje;
    if (mensajeDelCampo) {
      if (eligiendo) setError('abreEl', { message: mensajeDelCampo });
      else setErrorGeneral(mensajeDelCampo);
      return;
    }
    setErrorGeneral(mensajeGeneral(error));
  };

  const escribir = (abreEl: string | null) => {
    setErrorGeneral(null);
    clearErrors();
    programar.mutate(
      { mes: mes.mes, abreEl },
      {
        onSuccess: () => {
          setEligiendo(false);
        },
        onError: alFallar,
      },
    );
  };

  const enviar = handleSubmit((campos) => {
    if (!campos.abreEl) return setError('abreEl', { message: MENSAJE_FECHA_VACIA });
    escribir(campos.abreEl);
  });

  return (
    <article
      aria-label={`Inscripción anticipada de ${formatearMes(mes.mes)}`}
      className="tarjeta flex flex-col gap-3 p-4"
    >
      <h3 className="font-semibold text-noche">{nombre}</h3>
      <p>{textoDeLaApertura(mes)}</p>
      {eligiendo ? (
        <form onSubmit={(evento) => void enviar(evento)} noValidate className="flex flex-col gap-3">
          <CampoTexto
            etiqueta={`Abrir ${formatearMes(mes.mes)} desde`}
            type="date"
            min={min}
            max={max}
            disabled={pendiente}
            error={errorDelCampo}
            {...register('abreEl', { onChange: () => clearErrors() })}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={cerrarCampo} disabled={pendiente} className={ESTILO_BOTON.secundario}>
              Cancelar
            </button>
            <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
              {pendiente ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={() => {
              setErrorGeneral(null);
              clearErrors();
              reset({ abreEl: mes.abreEl ?? '' });
              setEligiendo(true);
            }}
            disabled={pendiente}
            className={ESTILO_BOTON.secundario}
          >
            Abrir desde…
          </button>
          {sePuedeAbrirHoy(mes, hoy) ? (
            <button type="button" onClick={() => escribir(hoy)} disabled={pendiente} className={ESTILO_BOTON.primario}>
              Abrir hoy
            </button>
          ) : null}
          {mes.abreEl ? (
            <button type="button" onClick={() => escribir(null)} disabled={pendiente} className={ESTILO_BOTON.peligro}>
              Quitar apertura
            </button>
          ) : null}
        </div>
      )}
      {errorGeneral ? <Alerta>{errorGeneral}</Alerta> : null}
    </article>
  );
}
