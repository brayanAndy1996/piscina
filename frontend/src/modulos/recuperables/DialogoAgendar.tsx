import { agendarRecuperacionSchema, type ClaseRecuperable, type RecuperacionAgendada } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoSelect, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { cuposEnTexto } from './etiquetas';
import { fechaDeOfertaEnRango, useAgendarRecuperacion, useOfertaDeRecuperacion } from './hooks';
import { type CampoDeAgendar, errorDeCampoDeAgendar, esAgendarSinSalida, mensajeDeAgendar } from './mensajes';

interface Campos {
  fecha: string;
  claseId: string;
}

const CAMPOS: readonly CampoDeAgendar[] = ['fecha', 'claseId'];

function esCampo(campo: string): campo is CampoDeAgendar {
  return CAMPOS.some((candidato) => candidato === campo);
}

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** Hoy de Lima, el que dio la API: la recuperación no puede ser anterior. */
  hoy: string;
  /** La habilitación de la que sale la clase: su fecha límite es el último día que se puede elegir. */
  habilitacion: ClaseRecuperable;
  alCerrar: () => void;
  /** Se llama con la recuperación como quedó (201, o 200 si era un reintento). */
  alTerminar: (recuperacion: RecuperacionAgendada) => void;
}

/**
 * «Agendar recuperación» (HU-36, criterios 24, 25 y 39 de 018b): la fecha y, de la oferta que da la API para ese día, la clase con sus cupos. La oferta
 * ya trae solo clases del nivel del alumno, que no son de su mensualidad y no han empezado; la web no filtra ni decide nada más. Los cupos se muestran
 * como información, nunca bloquean una clase (DT-27): la oferta puede estar vieja y es la API la que decide; ante `SIN_CUPO` la escritura invalida la
 * oferta (ver `useEscrituraDeRecuperables`), que se vuelve a pedir. Los rechazos (cupo, día ocupado, cierre…) se muestran junto a su campo. La `claveIdempotencia` se conserva mientras el pedido sea el mismo: un doble clic o un reintento tras
 * un corte no agenda dos veces.
 */
export function DialogoAgendar({ alumnoId, nombre, hoy, habilitacion, alCerrar, alTerminar }: Propiedades) {
  const { register, handleSubmit, setError, setValue, clearErrors, control, formState } = useForm<Campos>({
    defaultValues: { fecha: '', claseId: '' },
  });
  const fecha = useWatch({ control, name: 'fecha' });
  const oferta = useOfertaDeRecuperacion(alumnoId, habilitacion.id, fecha, hoy, habilitacion.fechaLimite);
  /** Una fecha a medio teclear o fuera de la habilitación no pide oferta: se dice en lugar de quedarse buscando. */
  const fueraDeRango = fecha !== '' && !fechaDeOfertaEnRango(fecha, hoy, habilitacion.fechaLimite);
  const agendar = useAgendarRecuperacion(alumnoId);
  const enCurso = useRef(false);
  /** El último pedido enviado y su clave: el mismo pedido reintentado usa la misma clave. */
  const ultimo = useRef<{ firma: string; clave: string } | null>(null);
  useAlPerderSesion(agendar.error);
  useAlPerderSesion(oferta.error);
  const pendiente = agendar.isPending;
  const sinSalida = agendar.isError && esAgendarSinSalida(agendar.error);
  const clases = oferta.data?.fecha === fecha ? oferta.data.clases : null;

  const alEditar = () => {
    clearErrors(['fecha', 'claseId']);
    if (agendar.isError) agendar.reset();
  };

  /** Otra fecha es otra oferta: la clase elegida antes ya no vale, aunque la nueva lista la traiga. */
  const alCambiarLaFecha = () => {
    setValue('claseId', '');
    alEditar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente) return;
    const problemas: Partial<Record<CampoDeAgendar, string>> = {};
    const claseElegida = clases?.find((clase) => clase.id === campos.claseId);
    if (campos.fecha === '') problemas.fecha = 'Elige la fecha de la recuperación.';
    else if (!claseElegida) problemas.claseId = 'Elige la clase de la lista.';
    if (Object.keys(problemas).length > 0 || !claseElegida) {
      for (const campo of CAMPOS) {
        const mensaje = problemas[campo];
        if (mensaje) setError(campo, { message: mensaje });
      }
      return;
    }
    const firma = JSON.stringify([claseElegida.id, campos.fecha]);
    if (ultimo.current?.firma !== firma) ultimo.current = { firma, clave: nuevaClaveUuid() };
    const validado = agendarRecuperacionSchema.safeParse({
      claseId: claseElegida.id,
      fecha: campos.fecha,
      claveIdempotencia: ultimo.current.clave,
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = String(problema.path[0] ?? '');
        if (campo === 'fecha') setError('fecha', { message: 'Elige una fecha válida.' });
        else setError('claseId', { message: 'Elige la clase de la lista.' });
      }
      return;
    }
    enCurso.current = true;
    agendar.mutate(
      { id: habilitacion.id, datos: validado.data },
      {
        onSuccess: alTerminar,
        onError: (falla) => {
          const deCampo = errorDeCampoDeAgendar(falla);
          if (deCampo) {
            setError(deCampo.campo, { message: deCampo.mensaje });
            return;
          }
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (esCampo(campo)) setError(campo, { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    agendar.isError &&
    !esErrorDeApi(agendar.error, 401) &&
    !esErrorDeCambioDeSesion(agendar.error) &&
    errorDeCampoDeAgendar(agendar.error) === null &&
    erroresPorCampo(agendar.error).length === 0;

  return (
    <Modal titulo="Agendar recuperación" alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-slate-700">
          Alumno: <strong className="break-words text-slate-900">{nombre}</strong>. Usa 1 de las{' '}
          {habilitacion.disponibles} {habilitacion.disponibles === 1 ? 'disponible' : 'disponibles'} de{' '}
          {formatearMes(habilitacion.mesOrigen)}, que vencen el {formatearFechaCalendario(habilitacion.fechaLimite)}.
          Solo se ofrecen clases de su nivel, con cupo, que aún no han empezado.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de la recuperación</legend>
          <CampoTexto
            etiqueta="Fecha de la recuperación"
            type="date"
            min={hoy}
            max={habilitacion.fechaLimite}
            error={formState.errors.fecha?.message}
            {...register('fecha', { onChange: alCambiarLaFecha })}
          />
          <CampoSelect
            etiqueta="Clase"
            disabled={pendiente || sinSalida || clases === null || clases.length === 0}
            error={formState.errors.claseId?.message}
            {...register('claseId', { onChange: alEditar })}
          >
            <option value="">
              {fecha === ''
                ? 'Primero elige la fecha'
                : fueraDeRango
                  ? 'Elige una fecha dentro del rango'
                  : clases === null
                    ? oferta.isError
                      ? 'No se pudo cargar'
                      : 'Buscando clases…'
                    : clases.length === 0
                      ? 'Sin clases ese día'
                      : 'Elige una clase'}
            </option>
            {(clases ?? []).map((clase) => (
              <option key={clase.id} value={clase.id}>
                {clase.horaInicio} a {clase.horaFin} ·{' '}
                {clase.cuposRestantes === 0 ? 'sin cupos' : cuposEnTexto(clase.cuposRestantes)} · con{' '}
                {clase.entrenador.nombres} {clase.entrenador.apellidos}
              </option>
            ))}
          </CampoSelect>
          {clases !== null && clases.length === 0 ? (
            <p role="status" className="text-sm text-slate-700">
              No hay clases del nivel del alumno con cupo ese día. Prueba con otra fecha, entre hoy y el{' '}
              {formatearFechaCalendario(habilitacion.fechaLimite)}.
            </p>
          ) : null}
          {oferta.isError && !esErrorDeApi(oferta.error, 401) ? (
            <div className="space-y-2">
              <Alerta>No pudimos cargar las clases de ese día. {mensajeGeneral(oferta.error)}</Alerta>
              <button type="button" onClick={() => void oferta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            </div>
          ) : null}
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeAgendar(agendar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Agendando…' : 'Confirmar recuperación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
