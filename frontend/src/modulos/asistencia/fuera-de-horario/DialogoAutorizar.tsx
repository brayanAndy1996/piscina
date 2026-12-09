import {
  type AlumnoDeAsistencia,
  type AutorizarAsistencia,
  autorizarAsistenciaSchema,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ErrorDeApi, esErrorDeApi } from '../../../api/cliente';
import { Alerta, Aviso, Cargando, CampoAreaTexto, ESTILO_BOTON, Insignia, Modal } from '../../../componentes/ui';
import { nuevaClaveUuid } from '../../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import type { SalidaDeMarcado } from '../api';
import type { IdentidadDelIntento } from './api';
import { useAutorizarAsistencia, useClasesParaAutorizar } from './hooks';
import {
  AYUDA_DEL_MOTIVO,
  avisoDeClaseNormalPendiente,
  avisoDeOtroNivel,
  MENSAJE_ERROR_DE_LA_LISTA,
  MENSAJE_MOTIVO_INVALIDO,
  MENSAJE_SIN_CLASE_ELEGIDA,
  MENSAJE_SIN_CLASES,
  mensajeDeAutorizacion,
  pideVolverALeerLasClases,
  textoDeCuposLibres,
  TITULO_DEL_DIALOGO,
} from './mensajes';

interface Propiedades {
  alumno: AlumnoDeAsistencia;
  identidad: IdentidadDelIntento;
  alCerrar: () => void;
  /** La API respondió con la asistencia registrada (201 o 200) o con un rechazo de negocio que se muestra como el escaneo. */
  alTerminar: (salida: SalidaDeMarcado) => void;
}

const camposSchema = z.object({
  claseId: z.string({ error: MENSAJE_SIN_CLASE_ELEGIDA }).min(1, MENSAJE_SIN_CLASE_ELEGIDA),
  motivo: z.string().trim().min(3, MENSAJE_MOTIVO_INVALIDO).max(200, MENSAJE_MOTIVO_INVALIDO),
});
type Campos = z.infer<typeof camposSchema>;

/**
 * Autorizar la asistencia de un alumno fuera de su horario (spec 020, criterios 30 a 32): las clases en curso con sus cupos, el motivo y el envío.
 * Las clases se piden al abrir el diálogo (DT-10). La `claveIdempotencia` es nueva al abrir y después de cualquier respuesta 4xx; un reintento tras
 * un error de red usa la misma (DT-11). Las reglas las decide la API: aquí solo se muestran sus respuestas.
 */
export function DialogoAutorizar({ alumno, identidad, alCerrar, alTerminar }: Propiedades) {
  const [clave, setClave] = useState(nuevaClaveUuid);
  const enCurso = useRef(false);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const consulta = useClasesParaAutorizar(alumno.id, true);
  const autorizar = useAutorizarAsistencia();
  useAlPerderSesion(consulta.error, autorizar.error);
  const { register, handleSubmit, setValue, control, formState } = useForm<Campos>({
    resolver: zodResolver(camposSchema),
    defaultValues: { motivo: '' },
  });
  const claseId = useWatch({ control, name: 'claseId' });
  const pendiente = autorizar.isPending;
  const datos = consulta.data;
  const elegida = datos?.clases.find((clase) => clase.id === claseId);
  const nombre = `${alumno.nombres} ${alumno.apellidos}`;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente) return;
    const cuerpo = autorizarAsistenciaSchema.safeParse(
      identidad.tipo === 'QR'
        ? { contenido: identidad.contenido, claseId: campos.claseId, motivo: campos.motivo, claveIdempotencia: clave }
        : { alumnoId: identidad.alumnoId, claseId: campos.claseId, motivo: campos.motivo, claveIdempotencia: clave },
    );
    if (!cuerpo.success) {
      // Lo único que la web deja pasar y el contrato no: un motivo sin caracteres visibles.
      setErrorLocal(MENSAJE_MOTIVO_INVALIDO);
      return;
    }
    const envio: AutorizarAsistencia = cuerpo.data;
    enCurso.current = true;
    autorizar.mutate(envio, {
      onSuccess: alTerminar,
      onError: (error) => {
        // Una respuesta 4xx es del negocio: el intento siguiente es otro y lleva otra clave. Un corte de red o un 5xx conserva la clave.
        if (error instanceof ErrorDeApi && error.estado >= 400 && error.estado < 500) setClave(nuevaClaveUuid());
        if (pideVolverALeerLasClases(error)) {
          setValue('claseId', '');
          void consulta.refetch();
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };
  const sinAlerta = esErrorDeApi(autorizar.error, 401) || esErrorDeCambioDeSesion(autorizar.error);

  return (
    <Modal titulo={TITULO_DEL_DIALOGO} alCerrar={cerrar} ancho="amplio">
      <div className="mt-2 space-y-4">
        <p className="break-words text-noche">
          <strong>{nombre}</strong> · Nivel {NOMBRE_NIVEL[alumno.nivel]}
        </p>

        {consulta.isPending ? <Cargando texto="Cargando las clases en curso…" /> : null}

        {consulta.isError ? (
          <div className="space-y-3">
            {esErrorDeApi(consulta.error, 401) ? null : <Alerta>{MENSAJE_ERROR_DE_LA_LISTA}</Alerta>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
                Cancelar
              </button>
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.primario}>
                Reintentar
              </button>
            </div>
          </div>
        ) : null}

        {datos && datos.clases.length === 0 ? (
          <div className="space-y-4">
            <p className="text-pizarra">{MENSAJE_SIN_CLASES}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
                Cerrar
              </button>
            </div>
          </div>
        ) : null}

        {datos && datos.clases.length > 0 ? (
          <form
            noValidate
            onSubmit={(evento) => {
              setErrorLocal(null);
              void handleSubmit(alEnviar)(evento);
            }}
            className="space-y-4"
          >
            <fieldset disabled={pendiente} className="min-w-0 space-y-4">
              <fieldset className="min-w-0">
                <legend className="text-etiqueta font-semibold text-noche">Clases en curso</legend>
                <div className="mt-1 space-y-2">
                  {datos.clases.map((clase) => {
                    const sinCupo = clase.cuposLibres === 0;
                    return (
                      <label
                        key={clase.id}
                        className={`flex min-h-11 items-start gap-3 rounded-control border-2 border-separador p-3 text-cuerpo has-[:checked]:border-aqua-profundo has-[:checked]:bg-destacada ${sinCupo ? 'cursor-not-allowed bg-hundido text-texto-desactivado' : 'cursor-pointer bg-superficie text-noche'}`}
                      >
                        <input
                          type="radio"
                          value={clase.id}
                          disabled={sinCupo}
                          aria-invalid={formState.errors.claseId ? true : undefined}
                          className="mt-0.5 size-5 shrink-0 accent-aqua-profundo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
                          {...register('claseId')}
                        />
                        <span className="min-w-0 space-y-1">
                          <span className="block break-words font-semibold">
                            {clase.horaInicio} a {clase.horaFin} · Nivel {NOMBRE_NIVEL[clase.nivel]} ·{' '}
                            {clase.entrenador.nombres} {clase.entrenador.apellidos}
                          </span>
                          <span className="flex flex-wrap items-center gap-2 text-etiqueta">
                            {sinCupo ? (
                              <Insignia color="gris">Sin cupo</Insignia>
                            ) : (
                              textoDeCuposLibres(clase.cuposLibres)
                            )}
                            {clase.nivelDistinto ? <Insignia color="ambar">Otro nivel</Insignia> : null}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {formState.errors.claseId ? (
                  <p role="alert" className="mt-1 text-etiqueta font-medium text-error">
                    {MENSAJE_SIN_CLASE_ELEGIDA}
                  </p>
                ) : null}
              </fieldset>

              {datos.claseNormalPendiente ? (
                <Aviso>
                  {avisoDeClaseNormalPendiente(
                    datos.claseNormalPendiente.horaInicio,
                    datos.claseNormalPendiente.horaFin,
                  )}
                </Aviso>
              ) : null}
              {elegida?.nivelDistinto ? (
                <Aviso>{avisoDeOtroNivel(NOMBRE_NIVEL[elegida.nivel], NOMBRE_NIVEL[datos.alumno.nivel])}</Aviso>
              ) : null}

              <CampoAreaTexto
                etiqueta="Motivo"
                ayuda={AYUDA_DEL_MOTIVO}
                error={formState.errors.motivo ? MENSAJE_MOTIVO_INVALIDO : (errorLocal ?? undefined)}
                {...register('motivo')}
              />
            </fieldset>

            {autorizar.isError && !sinAlerta ? <Alerta>{mensajeDeAutorizacion(autorizar.error)}</Alerta> : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
                Cancelar
              </button>
              <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
                {pendiente ? 'Registrando…' : 'Autorizar y registrar'}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </Modal>
  );
}
