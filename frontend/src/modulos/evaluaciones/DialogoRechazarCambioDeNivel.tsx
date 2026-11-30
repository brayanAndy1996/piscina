import { NOMBRE_NIVEL, rechazarCambioNivelSchema } from '@aquagestion/contratos';
import type { BandejaCambiosDeNivel } from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { aUnaLinea } from './campos';
import { esResolucionYaHecha, mensajeDeResolver } from './etiquetas';
import { useRechazarCambioDeNivel } from './hooks';

type Pendiente = BandejaCambiosDeNivel['pendientes'][number];

interface Propiedades {
  pendiente: Pendiente;
  alCerrar: () => void;
  /** Se llama cuando la API responde 200: la recomendación quedó rechazada. */
  alRechazar: (pendiente: Pendiente) => void;
}

interface Campos {
  motivo: string;
}

/**
 * Rechazar una recomendación de cambio de nivel (spec 013, criterios 18 y 29; HU-21, DR-6). El motivo es obligatorio (de 3 a 200 caracteres) y queda
 * en la auditoría; el nivel del alumno no cambia. Valida con el esquema compartido. Mientras el rechazo va en camino no se envía otro. Si otra persona
 * ya la resolvió, lo dice y la bandeja se vuelve a pedir.
 */
export function DialogoRechazarCambioDeNivel({ pendiente, alCerrar, alRechazar }: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { motivo: '' },
  });
  const enCurso = useRef(false);
  const rechazar = useRechazarCambioDeNivel();
  useAlPerderSesion(rechazar.error);
  const enviando = rechazar.isPending;
  const sinSalida = rechazar.isError && esResolucionYaHecha(rechazar.error);
  const nombre = `${pendiente.alumno.nombres} ${pendiente.alumno.apellidos}`;

  const cerrar = () => {
    if (!enviando) alCerrar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || enviando) return;
    const validado = rechazarCambioNivelSchema.safeParse({ motivo: aUnaLinea(campos.motivo) });
    if (!validado.success) {
      setError('motivo', { message: validado.error.issues[0]?.message ?? 'Escribe el motivo del rechazo.' });
      return;
    }
    enCurso.current = true;
    rechazar.mutate(
      { id: pendiente.id, datos: validado.data },
      {
        onSuccess: () => alRechazar(pendiente),
        onError: (falla) => {
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'motivo') setError('motivo', { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    rechazar.isError &&
    !esErrorDeApi(rechazar.error, 401) &&
    !esErrorDeCambioDeSesion(rechazar.error) &&
    erroresPorCampo(rechazar.error).length === 0;

  return (
    <Modal titulo={`Rechazar el cambio de nivel de ${nombre}`} alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-slate-700">
          {NOMBRE_NIVEL[pendiente.nivelActual]} → {NOMBRE_NIVEL[pendiente.nivelPropuesto]}, recomendado por{' '}
          {pendiente.entrenador.nombres} {pendiente.entrenador.apellidos}. El nivel del alumno no cambia.
        </p>
        <fieldset disabled={enviando || sinSalida} className="min-w-0">
          <legend className="sr-only">Motivo del rechazo</legend>
          <CampoAreaTexto
            etiqueta="Motivo del rechazo"
            ayuda="De 3 a 200 caracteres. Por ejemplo: «Todavía no cumple lo del nivel» o «Prefiero esperar a la próxima evaluación»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeResolver(rechazar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={enviando} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={enviando || sinSalida} className={ESTILO_BOTON.peligro}>
            {enviando ? 'Rechazando…' : 'Rechazar la recomendación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
