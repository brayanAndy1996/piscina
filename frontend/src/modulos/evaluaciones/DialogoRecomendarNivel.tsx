import {
  NIVELES,
  NOMBRE_NIVEL,
  type NivelNatacion,
  type Recomendacion,
  recomendarNivelSchema,
} from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, CampoSelect, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { TEXTO_LO_VERA_LA_FAMILIA } from '../aprobaciones/EstadoDePropuesta';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { aUnaLinea } from './campos';
import { esRecomendacionSinSalida, mensajeDeRecomendar } from './etiquetas';
import { useRecomendarNivel } from './hooks';

export interface RecomendacionInicial {
  nivelPropuesto: NivelNatacion;
  motivo: string;
}

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** El nivel general del alumno al abrir: el que se propone tiene que ser otro. */
  nivelActual: NivelNatacion;
  /** Con qué se abre al corregir una rechazada (041a, criterio 32). */
  inicial?: RecomendacionInicial;
  alCerrar: () => void;
  /** Se llama con la recomendación cuando la API responde 201 (o 200, si ya estaba). */
  alRecomendar: (recomendacion: Recomendacion) => void;
}

interface Campos {
  nivelPropuesto: string;
  motivo: string;
}

/**
 * «Recomendar cambio de nivel» (spec 013, criterio 14; HU-21, D-07, DR-6). El entrenador elige el nivel que propone (cualquiera menos el actual, para
 * subir o bajar) y escribe el motivo (de 3 a 300 caracteres). La recomendación queda pendiente hasta que recepción la apruebe o la rechace: aquí no se
 * cambia ningún nivel. Valida con el esquema compartido. Mientras el envío va en camino no se manda otro (la API también lo repite sin duplicar).
 */
export function DialogoRecomendarNivel({
  alumnoId,
  nombre,
  nivelActual,
  inicial,
  alCerrar,
  alRecomendar,
}: Propiedades) {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: {
      // Si el alumno ya está en el nivel que se propuso, hay que elegir otro.
      nivelPropuesto: inicial && inicial.nivelPropuesto !== nivelActual ? inicial.nivelPropuesto : '',
      motivo: inicial?.motivo ?? '',
    },
  });
  const enCurso = useRef(false);
  const recomendar = useRecomendarNivel();
  useAlPerderSesion(recomendar.error);
  const pendiente = recomendar.isPending;
  const sinSalida = recomendar.isError && esRecomendacionSinSalida(recomendar.error);

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente) return;
    const validado = recomendarNivelSchema.safeParse({
      nivelPropuesto: campos.nivelPropuesto,
      motivo: aUnaLinea(campos.motivo),
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = problema.path[0] === 'motivo' ? 'motivo' : 'nivelPropuesto';
        setError(campo, {
          message: campo === 'nivelPropuesto' ? 'Elige el nivel que propones.' : problema.message,
        });
      }
      return;
    }
    enCurso.current = true;
    recomendar.mutate(
      { alumnoId, datos: validado.data },
      {
        onSuccess: alRecomendar,
        onError: (falla) => {
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'motivo' || campo === 'nivelPropuesto') setError(campo, { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  const errorGeneral =
    recomendar.isError &&
    !esErrorDeApi(recomendar.error, 401) &&
    !esErrorDeCambioDeSesion(recomendar.error) &&
    erroresPorCampo(recomendar.error).length === 0;

  return (
    <Modal titulo="Recomendar cambio de nivel" alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>
          <br />
          Nivel actual: <strong className="text-noche">{NOMBRE_NIVEL[nivelActual]}</strong>
        </p>
        <p
          role="note"
          className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-sm text-noche"
        >
          Recepción revisará tu recomendación y la aprobará o la rechazará. El nivel del alumno no cambia hasta
          entonces. {TEXTO_LO_VERA_LA_FAMILIA}
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Recomendación de cambio de nivel</legend>
          <CampoSelect
            etiqueta="Nivel propuesto"
            error={formState.errors.nivelPropuesto?.message}
            {...register('nivelPropuesto', { onChange: () => clearErrors('nivelPropuesto') })}
          >
            <option value="">Elige un nivel</option>
            {NIVELES.filter((nivel) => nivel !== nivelActual).map((nivel) => (
              <option key={nivel} value={nivel}>
                {NOMBRE_NIVEL[nivel]}
              </option>
            ))}
          </CampoSelect>
          <CampoAreaTexto
            etiqueta="Motivo"
            ayuda="De 3 a 300 caracteres. Por ejemplo: «Domina el crol y la respiración» o «Todavía no se desenvuelve en esta clase»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeRecomendar(recomendar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Enviando…' : 'Enviar recomendación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
