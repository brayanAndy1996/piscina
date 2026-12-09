import {
  HORA_MAXIMA_DE_CIERRE,
  HORA_MINIMA_DE_CIERRE,
  MOTIVOS_CIERRE,
  type Cierre,
  registrarCierreSchema,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, CampoCasilla, CampoSelect, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { hoyEnLima } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { ETIQUETA_MOTIVO, horasEnPunto } from './etiquetas';
import { useRegistrarCierre } from './hooks';
import { errorDeCampoDelCierre, mensajeDeRegistroDeCierre } from './mensajes';

interface CamposCierre {
  fecha: string;
  todoElDia: boolean;
  horaInicio: string;
  horaFin: string;
  motivo: string;
  detalle: string;
}

type CampoDelCierre = keyof CamposCierre;

const CAMPOS: readonly CampoDelCierre[] = ['fecha', 'todoElDia', 'horaInicio', 'horaFin', 'motivo', 'detalle'];

function esCampo(campo: string): campo is CampoDelCierre {
  return CAMPOS.some((candidato) => candidato === campo);
}

const HORAS_DE_INICIO = horasEnPunto(HORA_MINIMA_DE_CIERRE, HORA_MAXIMA_DE_CIERRE - 1);
const HORAS_DE_FIN = horasEnPunto(HORA_MINIMA_DE_CIERRE + 1, HORA_MAXIMA_DE_CIERRE);

const VALORES_INICIALES: CamposCierre = {
  fecha: '',
  todoElDia: true,
  horaInicio: '',
  horaFin: '',
  motivo: '',
  detalle: '',
};

interface Propiedades {
  /** Se llama con el cierre como quedó. */
  alTerminar: (cierre: Cierre) => void;
  alCancelar: () => void;
}

/**
 * «Registrar cierre» (HU-41, criterio 7 de 017a): la fecha, «Todo el día» o una franja en horas enteras de 08:00 a 20:00, el motivo y el
 * detalle (obligatorio con «Otro»). Valida con el esquema compartido; que el cierre sea hacia adelante, que no se cruce con otro y el
 * resto lo decide la API. La clave de idempotencia se genera al abrir y no cambia entre intentos.
 */
export function FormularioCierre({ alTerminar, alCancelar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const { register, handleSubmit, setError, clearErrors, control, formState } = useForm<CamposCierre>({
    defaultValues: VALORES_INICIALES,
  });
  const todoElDia = useWatch({ control, name: 'todoElDia' });
  const registrar = useRegistrarCierre();
  useAlPerderSesion(registrar.error);
  const pendiente = registrar.isPending;
  const hoy = hoyEnLima();

  const error = (campo: CampoDelCierre) => formState.errors[campo]?.message;
  // Un error del servidor deja de valer en cuanto cambia lo que lo causa.
  const alEditar = () => clearErrors(['fecha', 'horaInicio', 'horaFin', 'motivo', 'detalle']);

  const alFallar = (falla: unknown) => {
    const deCampo = errorDeCampoDelCierre(falla);
    if (deCampo) {
      setError(deCampo.campo, { message: deCampo.mensaje });
      return;
    }
    for (const { campo, mensaje } of erroresPorCampo(falla)) {
      if (esCampo(campo)) setError(campo, { message: mensaje });
    }
  };

  const alEnviar = (campos: CamposCierre) => {
    if (pendiente) return;
    const detalle = campos.detalle.trim();
    const validado = registrarCierreSchema.safeParse({
      claveIdempotencia: clave,
      fecha: campos.fecha,
      todoElDia: campos.todoElDia,
      ...(campos.todoElDia ? {} : { horaInicio: campos.horaInicio, horaFin: campos.horaFin }),
      motivo: campos.motivo === '' ? undefined : campos.motivo,
      ...(detalle === '' ? {} : { detalle }),
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = String(problema.path[0] ?? '');
        if (esCampo(campo)) setError(campo, { message: mensajeDelProblema(campo, campos, problema.message) });
      }
      return;
    }
    registrar.mutate(validado.data, { onSuccess: alTerminar, onError: alFallar });
  };

  const errorGeneral =
    registrar.isError &&
    !esErrorDeApi(registrar.error, 401) &&
    !esErrorDeCambioDeSesion(registrar.error) &&
    errorDeCampoDelCierre(registrar.error) === null &&
    erroresPorCampo(registrar.error).length === 0;

  return (
    <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="space-y-4">
      <fieldset disabled={pendiente} className="min-w-0 space-y-4">
        <legend className="sr-only">Datos del cierre</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <CampoTexto
            etiqueta="Fecha"
            type="date"
            min={hoy}
            error={error('fecha')}
            {...register('fecha', { onChange: alEditar })}
          />
          <div className="sm:self-end">
            <CampoCasilla etiqueta="Todo el día" {...register('todoElDia', { onChange: alEditar })} />
          </div>
        </div>

        {todoElDia ? null : (
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoSelect
              etiqueta="Hora de inicio"
              error={error('horaInicio')}
              {...register('horaInicio', { onChange: alEditar })}
            >
              <option value="">Elige la hora</option>
              {HORAS_DE_INICIO.map((hora) => (
                <option key={hora} value={hora}>
                  {hora}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect
              etiqueta="Hora de fin"
              error={error('horaFin')}
              {...register('horaFin', { onChange: alEditar })}
            >
              <option value="">Elige la hora</option>
              {HORAS_DE_FIN.map((hora) => (
                <option key={hora} value={hora}>
                  {hora}
                </option>
              ))}
            </CampoSelect>
          </div>
        )}

        <CampoSelect etiqueta="Motivo" error={error('motivo')} {...register('motivo', { onChange: alEditar })}>
          <option value="">Elige el motivo</option>
          {MOTIVOS_CIERRE.map((motivo) => (
            <option key={motivo} value={motivo}>
              {ETIQUETA_MOTIVO[motivo]}
            </option>
          ))}
        </CampoSelect>

        <CampoAreaTexto
          etiqueta="Detalle"
          ayuda="De 3 a 200 caracteres. Obligatorio con el motivo «Otro»."
          error={error('detalle')}
          {...register('detalle', { onChange: alEditar })}
        />
        <p className="rounded-control border border-informacion/25 bg-informacion-fondo px-3 py-2 text-sm text-informacion">
          Los alumnos y entrenadores verán el motivo y el detalle del cierre.
        </p>
      </fieldset>

      {errorGeneral ? <Alerta>{mensajeDeRegistroDeCierre(registrar.error)}</Alerta> : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={alCancelar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
          Cancelar
        </button>
        <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
          {pendiente ? 'Guardando…' : 'Guardar cierre'}
        </button>
      </div>
    </form>
  );
}

const MENSAJE_SI_FALTA: Readonly<Partial<Record<CampoDelCierre, string>>> = {
  fecha: 'Elige la fecha del cierre.',
  horaInicio: 'Elige la hora en que empieza el cierre.',
  horaFin: 'Elige la hora en que termina el cierre.',
  motivo: 'Elige el motivo del cierre.',
};

/** Un campo vacío se dice «Elige…»; el resto de los problemas dicen lo que dice el esquema compartido. */
function mensajeDelProblema(campo: CampoDelCierre, campos: CamposCierre, mensaje: string): string {
  const vacio = campos[campo] === '';
  return (vacio ? MENSAJE_SI_FALTA[campo] : undefined) ?? mensaje;
}
