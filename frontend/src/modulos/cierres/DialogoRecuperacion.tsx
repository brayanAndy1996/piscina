import {
  asignarRecuperacionSchema,
  type Cierre,
  type ClaseAfectada,
  HORA_MAXIMA_DE_CIERRE,
  HORA_MINIMA_DE_CIERRE,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, CampoSelect, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { hoyEnLima, ultimoDiaDelMes } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { diaYMesCorto, horasEnPunto, nombreDelDia } from './etiquetas';
import { useAsignarRecuperacion } from './hooks';
import {
  alumnosConClaseEseDia,
  type CampoDeLaRecuperacion,
  errorDeCampoDeLaRecuperacion,
  esRecuperacionSinSalida,
  mensajeDeRecuperacion,
} from './mensajes';

const HORAS_DE_INICIO = horasEnPunto(HORA_MINIMA_DE_CIERRE, HORA_MAXIMA_DE_CIERRE - 1);

interface Campos {
  fecha: string;
  horaInicio: string;
  motivo: string;
}

const CAMPOS: readonly CampoDeLaRecuperacion[] = ['fecha', 'horaInicio', 'motivo'];

function esCampo(campo: string): campo is CampoDeLaRecuperacion {
  return CAMPOS.some((candidato) => candidato === campo);
}

interface Propiedades {
  cierre: Cierre;
  clase: ClaseAfectada;
  alCerrar: () => void;
  /** Se llama cuando la API confirmó la recuperación; `cambio` dice si era un cambio y no la primera asignación. */
  alTerminar: (cambio: boolean) => void;
}

/**
 * «Asignar recuperación» o «Cambiar recuperación» de una clase del cierre (HU-41, criterio 26 de 017b): la fecha, la hora de inicio en punto (la
 * duración es de una hora) y, al cambiarla, el motivo. Valida con el esquema compartido; que sea futura, del mismo mes, otro día de la semana, que
 * la piscina esté abierta, que el entrenador esté libre y que ningún alumno tenga ya clase ese día lo decide la API, y aquí se muestra junto al
 * campo. El `PUT` es idempotente: repetirlo con lo mismo no cambia nada.
 */
export function DialogoRecuperacion({ cierre, clase, alCerrar, alTerminar }: Propiedades) {
  const actual = clase.recuperacion ?? null;
  const cambio = actual !== null;
  const titulo = cambio ? 'Cambiar recuperación' : 'Asignar recuperación';
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { fecha: actual?.fecha ?? '', horaInicio: actual?.horaInicio ?? '', motivo: '' },
  });
  const guardar = useAsignarRecuperacion();
  const enCurso = useRef(false);
  useAlPerderSesion(guardar.error);
  const pendiente = guardar.isPending;
  const sinSalida = guardar.isError && esRecuperacionSinSalida(guardar.error);
  const mes = cierre.fecha.slice(0, 7);
  const hoy = hoyEnLima();
  const contexto = { fechaDelCierre: cierre.fecha, diaDeLaClase: nombreDelDia(clase.diaSemana) };

  const alEditar = () => {
    clearErrors(['fecha', 'horaInicio', 'motivo']);
    if (guardar.isError) guardar.reset();
  };

  const alEnviar = (campos: Campos) => {
    if (enCurso.current || pendiente) return;
    const motivo = campos.motivo.trim();
    const validado = asignarRecuperacionSchema.safeParse({
      fecha: campos.fecha,
      horaInicio: campos.horaInicio,
      ...(cambio ? { motivo } : {}),
    });
    const problemas: Partial<Record<CampoDeLaRecuperacion, string>> = {};
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = String(problema.path[0] ?? '');
        if (esCampo(campo) && problemas[campo] === undefined) problemas[campo] = problema.message;
      }
    }
    if (campos.fecha === '') problemas.fecha = 'Elige la fecha de la recuperación.';
    if (campos.horaInicio === '') problemas.horaInicio = 'Elige la hora de inicio.';
    if (cambio && motivo === '') problemas.motivo = 'Escribe por qué cambias la recuperación.';
    if (actual && campos.fecha === actual.fecha && campos.horaInicio === actual.horaInicio) {
      problemas.fecha = 'Es la misma fecha y hora que ya tiene. Elige otra para cambiarla.';
    }
    if (!validado.success || Object.keys(problemas).length > 0) {
      for (const campo of CAMPOS) {
        const mensaje = problemas[campo];
        if (mensaje) setError(campo, { message: mensaje });
      }
      return;
    }
    enCurso.current = true;
    guardar.mutate(
      { cierreId: cierre.id, claseId: clase.id, datos: validado.data },
      {
        onSuccess: () => alTerminar(cambio),
        onError: (falla) => {
          const deCampo = errorDeCampoDeLaRecuperacion(falla, contexto);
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

  const alumnos = alumnosConClaseEseDia(guardar.error);
  const errorGeneral =
    guardar.isError &&
    !esErrorDeApi(guardar.error, 401) &&
    !esErrorDeCambioDeSesion(guardar.error) &&
    errorDeCampoDeLaRecuperacion(guardar.error, contexto) === null &&
    erroresPorCampo(guardar.error).length === 0;

  return (
    <Modal titulo={titulo} alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Clase cerrada del {contexto.diaDeLaClase.toLowerCase()} {diaYMesCorto(cierre.fecha)}, {clase.horaInicio} a{' '}
          {clase.horaFin} · {NOMBRE_NIVEL[clase.nivel]}. La recuperación dura una hora, con el mismo entrenador, y es
          para todos los alumnos de la clase.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de la recuperación</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Fecha de la recuperación"
              type="date"
              min={hoy > `${mes}-01` ? hoy : `${mes}-01`}
              max={ultimoDiaDelMes(mes)}
              ayuda="Del mismo mes que la clase cerrada y otro día de la semana, de lunes a sábado."
              error={formState.errors.fecha?.message}
              {...register('fecha', { onChange: alEditar })}
            />
            <CampoSelect
              etiqueta="Hora de inicio"
              error={formState.errors.horaInicio?.message}
              {...register('horaInicio', { onChange: alEditar })}
            >
              <option value="">Elige la hora</option>
              {HORAS_DE_INICIO.map((hora) => (
                <option key={hora} value={hora}>
                  {hora}
                </option>
              ))}
            </CampoSelect>
          </div>
          {cambio ? (
            <CampoAreaTexto
              etiqueta="Motivo del cambio"
              ayuda="De 3 a 200 caracteres. Queda en la auditoría."
              error={formState.errors.motivo?.message}
              {...register('motivo', { onChange: alEditar })}
            />
          ) : null}
        </fieldset>
        {errorGeneral && alumnos.length > 0 ? (
          <div
            role="alert"
            className="rounded-control border border-error/30 bg-error-fondo px-3 py-2 text-sm text-error"
          >
            <p>{mensajeDeRecuperacion(guardar.error)}</p>
            <ul aria-label="Alumnos con clase ese día" className="mt-2 list-disc space-y-0.5 pl-5">
              {alumnos.map((nombre, indice) => (
                <li key={`${nombre}-${indice}`} className="break-words">
                  {nombre}
                </li>
              ))}
            </ul>
          </div>
        ) : errorGeneral ? (
          <Alerta>{mensajeDeRecuperacion(guardar.error)}</Alerta>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : 'Guardar recuperación'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
