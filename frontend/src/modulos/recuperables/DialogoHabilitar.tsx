import {
  CANTIDAD_MAXIMA_DE_RECUPERABLES,
  type ClaseRecuperable,
  habilitarRecuperablesSchema,
  type MesAnteriorDeRecuperables,
} from '@aquagestion/contratos';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoAreaTexto, CampoTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes, nombreDelMes, ultimoDiaDelMes } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useHabilitarRecuperables } from './hooks';
import { type CampoDeHabilitar, errorDeCampoDeHabilitar, esHabilitarSinSalida, mensajeDeHabilitar } from './mensajes';

interface Campos {
  cantidad: string;
  fechaLimite: string;
  motivo: string;
}

const CAMPOS: readonly CampoDeHabilitar[] = ['cantidad', 'fechaLimite', 'motivo'];

function esCampo(campo: string): campo is CampoDeHabilitar {
  return CAMPOS.some((candidato) => candidato === campo);
}

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** Hoy de Lima, el que dio la API: la fecha límite no puede ser anterior. */
  hoy: string;
  /** El mes anterior de la ficha: de él salen las clases no usadas. */
  mesAnterior: MesAnteriorDeRecuperables;
  alCerrar: () => void;
  /** Se llama con la habilitación como quedó (201, o 200 si era un reintento). */
  alTerminar: (claseRecuperable: ClaseRecuperable) => void;
}

/**
 * «Pasar clases de marzo» (HU-35; criterio 15 de 018a y criterio 33 de 045b): las clases no usadas del mes anterior quedan para usarse hasta el último día
 * del mes en curso. Ya vienen puestas todas las no usadas y ese último día; el motivo lo verá la familia. Valida con el esquema compartido; que la cantidad
 * no pase de las no usadas, que la fecha esté dentro de lo permitido y el resto lo decide la API, y aquí se muestra junto al campo. La `claveIdempotencia`
 * se genera al enviar y se conserva mientras el pedido sea el mismo: un doble clic o un reintento tras un corte no pasa las clases dos veces; si se cambia
 * algo, el pedido es otro y lleva otra clave.
 */
export function DialogoHabilitar({ alumnoId, nombre, hoy, mesAnterior, alCerrar, alTerminar }: Propiedades) {
  const maximo = Math.min(mesAnterior.noUsadas, CANTIDAD_MAXIMA_DE_RECUPERABLES);
  // El último día del mes en curso de Lima (045b, criterio 27): `hoy` lo da la API.
  const hasta = ultimoDiaDelMes(hoy.slice(0, 7));
  const mesDeOrigen = nombreDelMes(mesAnterior.mes);
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { cantidad: String(maximo), fechaLimite: hasta, motivo: '' },
  });
  const habilitar = useHabilitarRecuperables(alumnoId);
  const enCurso = useRef(false);
  /** El último pedido enviado y su clave: el mismo pedido reintentado usa la misma clave. */
  const ultimo = useRef<{ firma: string; clave: string } | null>(null);
  useAlPerderSesion(habilitar.error);
  const pendiente = habilitar.isPending;
  const sinSalida = habilitar.isError && esHabilitarSinSalida(habilitar.error);

  const alEditar = () => {
    clearErrors(['cantidad', 'fechaLimite', 'motivo']);
    if (habilitar.isError) habilitar.reset();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente) return;
    const cantidad = campos.cantidad.trim() === '' ? Number.NaN : Number(campos.cantidad);
    const firma = JSON.stringify([cantidad, campos.fechaLimite, campos.motivo.trim()]);
    if (ultimo.current?.firma !== firma) ultimo.current = { firma, clave: nuevaClaveUuid() };
    const validado = habilitarRecuperablesSchema.safeParse({
      claveIdempotencia: ultimo.current.clave,
      cantidad,
      fechaLimite: campos.fechaLimite,
      motivo: campos.motivo,
    });
    const problemas: Partial<Record<CampoDeHabilitar, string>> = {};
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        const campo = String(problema.path[0] ?? '');
        if (esCampo(campo) && problemas[campo] === undefined) problemas[campo] = problema.message;
      }
    }
    if (Number.isNaN(cantidad)) problemas.cantidad = 'Escribe cuántas clases pasas.';
    else if (cantidad > mesAnterior.noUsadas) {
      problemas.cantidad = `Solo puedes pasar hasta ${mesAnterior.noUsadas} ${mesAnterior.noUsadas === 1 ? 'clase' : 'clases'}: son las que el alumno no usó el mes anterior.`;
    }
    if (campos.fechaLimite === '') problemas.fechaLimite = 'Elige la fecha límite.';
    if (campos.motivo.trim() === '') problemas.motivo = 'Escribe el motivo (de 3 a 200 caracteres).';
    if (!validado.success || Object.keys(problemas).length > 0) {
      for (const campo of CAMPOS) {
        const mensaje = problemas[campo];
        if (mensaje) setError(campo, { message: mensaje });
      }
      return;
    }
    enCurso.current = true;
    habilitar.mutate(
      { alumnoId, datos: validado.data },
      {
        onSuccess: alTerminar,
        onError: (falla) => {
          const deCampo = errorDeCampoDeHabilitar(falla);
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
    habilitar.isError &&
    !esErrorDeApi(habilitar.error, 401) &&
    !esErrorDeCambioDeSesion(habilitar.error) &&
    errorDeCampoDeHabilitar(habilitar.error) === null &&
    erroresPorCampo(habilitar.error).length === 0;

  return (
    <Modal titulo={`Pasar clases de ${mesDeOrigen}`} alCerrar={() => !pendiente && alCerrar()}>
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>. De {formatearMes(mesAnterior.mes)} no
          usó {mesAnterior.noUsadas} {mesAnterior.noUsadas === 1 ? 'clase' : 'clases'} de {mesAnterior.clasesTotales}.
          Las que pases quedan aparte y no descuentan de su plan de este mes.
        </p>
        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de las clases que se pasan</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Cantidad de clases"
              type="number"
              inputMode="numeric"
              min={1}
              max={maximo}
              ayuda={`Hasta ${maximo}, las que no usó.`}
              error={formState.errors.cantidad?.message}
              {...register('cantidad', { onChange: alEditar })}
            />
            <CampoTexto
              etiqueta="Fecha límite"
              type="date"
              min={hoy}
              max={hasta}
              ayuda={`Como mucho el ${formatearFechaCalendario(hasta)}, el último día de este mes. Las que no use antes se pierden.`}
              error={formState.errors.fechaLimite?.message}
              {...register('fechaLimite', { onChange: alEditar })}
            />
          </div>
          <CampoAreaTexto
            etiqueta="Motivo"
            ayuda="La familia verá este motivo (el alumno y su apoderado). De 3 a 200 caracteres. Por ejemplo: «Estuvo enfermo todo el mes». Queda en la auditoría."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: alEditar })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeHabilitar(habilitar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={alCerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button type="submit" disabled={pendiente || sinSalida} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Pasando…' : 'Pasar clases'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
