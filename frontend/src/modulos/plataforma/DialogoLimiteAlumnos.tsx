import {
  type AcademiaResumen,
  cambiarLimiteDeAlumnosSchema,
  type RespuestaLimiteDeAlumnos,
} from '@aquagestion/contratos';
import { useForm, useWatch } from 'react-hook-form';
import { Alerta, Aviso, CampoTexto, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { numeroODeTexto } from '../../lib/numeros';
import { textoDeConsumo } from '../limite-alumnos/texto';
import { useCambiarLimiteDeAlumnos, useLimiteDeAlumnos, useRedirigirSiNoAutenticado } from './hooks';
import { mensajeDeLimite } from './mensajes';

interface Propiedades {
  academia: AcademiaResumen;
  alCerrar: () => void;
}

/** «Límite de alumnos» de una academia (spec 049, criterio 24): el valor actual, o vacío si no tiene, y el aviso si queda bajo el consumo. */
export function DialogoLimiteAlumnos({ academia, alCerrar }: Propiedades) {
  const consulta = useLimiteDeAlumnos(academia.id);
  useRedirigirSiNoAutenticado(consulta.error);

  return (
    <Modal titulo={`Límite de alumnos de ${academia.nombre}`} alCerrar={alCerrar}>
      {/* El formulario parte de lo recién leído, no de lo que quedó en la lista. */}
      {!consulta.isFetchedAfterMount ? (
        <div className="mt-3">
          <Cargando texto="Cargando el límite…" textoVisible />
        </div>
      ) : consulta.isError || consulta.data === undefined ? (
        <div className="mt-3 space-y-3">
          <Alerta>{mensajeDeLimite(consulta.error)}</Alerta>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
              Cerrar
            </button>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.primario}>
              Reintentar
            </button>
          </div>
        </div>
      ) : (
        <FormularioDelLimite academiaId={academia.id} actual={consulta.data} alCerrar={alCerrar} />
      )}
    </Modal>
  );
}

/** El texto del campo como lo pide el contrato: vacío es `null` (sin límite). */
function leerLimite(texto: string) {
  return cambiarLimiteDeAlumnosSchema.safeParse({ limite: texto.trim() === '' ? null : numeroODeTexto(texto) });
}

function FormularioDelLimite({
  academiaId,
  actual,
  alCerrar,
}: {
  academiaId: string;
  actual: RespuestaLimiteDeAlumnos;
  alCerrar: () => void;
}) {
  const cambiar = useCambiarLimiteDeAlumnos(academiaId);
  useRedirigirSiNoAutenticado(cambiar.error);
  const { register, handleSubmit, setError, control, formState } = useForm<{ limite: string }>({
    defaultValues: { limite: actual.limite === null ? '' : String(actual.limite) },
  });
  const escrito = leerLimite(useWatch({ control, name: 'limite' }));
  const nuevo = escrito.success ? escrito.data.limite : null;

  const enviar = handleSubmit(({ limite }) => {
    const validado = leerLimite(limite);
    if (!validado.success) {
      setError('limite', { message: validado.error.issues[0]?.message ?? 'El límite no es válido.' });
      return;
    }
    cambiar.mutate(validado.data, { onSuccess: alCerrar });
  });

  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-3 space-y-4">
      <p className="text-noche">Ahora: {textoDeConsumo(actual.limite, actual.activos)}.</p>
      <CampoTexto
        etiqueta="Límite de alumnos activos"
        ayuda="De 1 a 100 000. Déjalo vacío para no poner límite."
        inputMode="numeric"
        autoComplete="off"
        error={formState.errors.limite?.message}
        {...register('limite')}
      />
      {nuevo !== null && nuevo < actual.activos ? (
        <Aviso>Hay {actual.activos} alumnos activos. Nadie pierde su lugar, pero no entrarán personas nuevas.</Aviso>
      ) : null}
      {cambiar.isError ? <Alerta>{mensajeDeLimite(cambiar.error)}</Alerta> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
          Cancelar
        </button>
        <button type="submit" disabled={cambiar.isPending} className={ESTILO_BOTON.primario}>
          {cambiar.isPending ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
