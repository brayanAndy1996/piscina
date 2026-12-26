import { liberarMesesSchema, type RespuestaLiberarMeses } from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoAreaTexto, CampoSelect, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearListaDeMeses, formatearMes, mesActualEnLima } from '../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useHorarioDelAlumno, useLiberarMeses } from './hooks';
import { mensajeDeHorario, mensajeDeLiberacion } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  alCerrar: () => void;
}

interface Campos {
  desde: string;
  motivo: string;
}

/**
 * «Liberar meses» (039, criterios 45 y 51; P-4): el administrador deja sin efecto los meses pagados desde el que elija, que debe ser posterior al
 * mes en curso, con un motivo. Los meses salen del horario de las mensualidades (`GET /api/alumnos/{id}/horario`, las `VIGENTE` posteriores). No
 * devuelve dinero ni cambia la caja. Repetirlo no hace nada.
 */
export function DialogoLiberarMeses({ alumnoId, nombre, alCerrar }: Propiedades) {
  const horario = useHorarioDelAlumno(alumnoId);
  const liberar = useLiberarMeses(alumnoId);
  useAlPerderSesion(horario.error, liberar.error);
  const [hecho, setHecho] = useState<RespuestaLiberarMeses | null>(null);
  const enCurso = useRef(false);
  const { register, handleSubmit, setError, clearErrors, control, formState } = useForm<Campos>({
    defaultValues: { desde: '', motivo: '' },
  });
  const elegido = useWatch({ control, name: 'desde' });
  const mesEnCurso = mesActualEnLima();
  const pagados = (horario.data?.matriculas ?? [])
    .filter((matricula) => matricula.estado === 'VIGENTE' && matricula.mes > mesEnCurso)
    .map((matricula) => matricula.mes)
    .sort();
  const desde = elegido !== '' && pagados.includes(elegido) ? elegido : (pagados[0] ?? '');
  const afectados = pagados.filter((mes) => mes >= desde);
  const pendiente = liberar.isPending;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const enviar = (campos: Campos) => {
    if (enCurso.current || pendiente || desde === '') return;
    const datos = liberarMesesSchema.safeParse({ desde, motivo: campos.motivo });
    if (!datos.success) {
      const problema = datos.error.issues.find((fila) => fila.path[0] === 'motivo');
      if (problema) setError('motivo', { message: problema.message });
      return;
    }
    enCurso.current = true;
    liberar.mutate(datos.data, {
      onSuccess: setHecho,
      onError: (falla) => {
        for (const { campo, mensaje } of erroresPorCampo(falla)) {
          if (campo === 'motivo' || campo === 'desde') setError(campo, { message: mensaje });
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  if (hecho) {
    return (
      <Modal titulo="Meses liberados" alCerrar={alCerrar}>
        <div className="mt-2 space-y-4">
          <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
            {hecho.mesesLiberados.length > 0
              ? `Se liberaron ${formatearListaDeMeses(hecho.mesesLiberados)} de ${nombre}.`
              : 'Esos meses ya estaban liberados.'}
          </p>
          <p className="text-sm text-pizarra">
            No se devolvió dinero ni cambió la caja. Si le devuelves dinero, regístralo como un egreso.
          </p>
          <div className="flex justify-end">
            <button type="button" onClick={alCerrar} className={ESTILO_BOTON.primario}>
              Cerrar
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const errorGeneral =
    liberar.isError &&
    !esErrorDeApi(liberar.error, 401) &&
    !esErrorDeCambioDeSesion(liberar.error) &&
    erroresPorCampo(liberar.error).length === 0;

  return (
    <Modal titulo="Liberar meses" alCerrar={cerrar}>
      <form onSubmit={(evento) => void handleSubmit(enviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>
        </p>
        <Aviso>
          No devuelve dinero ni cambia la caja. El lugar de esos meses queda libre para otras personas. Si devuelves
          dinero, regístralo como un egreso.
        </Aviso>

        {horario.data === undefined ? (
          horario.isError ? (
            esErrorDeApi(horario.error, 401) ? null : (
              <Alerta>{mensajeDeHorario(horario.error)}</Alerta>
            )
          ) : (
            <Cargando texto="Consultando los meses pagados…" variante="linea" textoVisible />
          )
        ) : pagados.length === 0 ? (
          <p className="text-pizarra">El alumno no tiene meses pagados posteriores al mes en curso.</p>
        ) : (
          <fieldset disabled={pendiente} className="min-w-0 space-y-4">
            <CampoSelect
              etiqueta="Liberar desde"
              error={formState.errors.desde?.message}
              value={desde}
              {...register('desde', { onChange: () => liberar.reset() })}
            >
              {pagados.map((mes) => (
                <option key={mes} value={mes}>
                  {formatearMes(mes)}
                </option>
              ))}
            </CampoSelect>
            <p className="text-sm tabular-nums text-noche">
              Se liberará: <strong>{formatearListaDeMeses(afectados)}</strong>.
            </p>
            <CampoAreaTexto
              etiqueta="Motivo"
              ayuda="De 3 a 200 caracteres. Queda en la auditoría."
              error={formState.errors.motivo?.message}
              {...register('motivo', { onChange: () => clearErrors('motivo') })}
            />
          </fieldset>
        )}

        {errorGeneral ? <Alerta>{mensajeDeLiberacion(liberar.error)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente || pagados.length === 0} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Liberando…' : 'Liberar meses'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
