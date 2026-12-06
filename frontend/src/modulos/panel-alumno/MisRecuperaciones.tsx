import { type MiRecuperacion, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { recuperacionEnTexto } from '../cierres/etiquetas';
import { INSIGNIA_ESTADO_AGENDADA } from '../recuperables/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisRecuperaciones } from './hooks';

function Recuperacion({ recuperacion }: { recuperacion: MiRecuperacion }) {
  const estado = INSIGNIA_ESTADO_AGENDADA[recuperacion.estadoVisible];
  const { entrenador } = recuperacion;
  return (
    <li
      data-testid="mi-recuperacion"
      data-estado={recuperacion.estadoVisible}
      className="space-y-1 rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100"
    >
      <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
        <span>{recuperacionEnTexto(recuperacion)}</span>
        <Insignia color={estado.color}>{estado.texto}</Insignia>
      </p>
      <p className="break-words text-slate-800">
        Entrenador: {entrenador.nombres} {entrenador.apellidos} · Nivel {NOMBRE_NIVEL[recuperacion.nivel]}
      </p>
    </li>
  );
}

/**
 * «Mis recuperaciones» del panel del alumno y del apoderado (018b, criterio 36; D-14): las clases en que recepción le agendó recuperar una clase
 * recuperable, con su día, su horario, el entrenador y su estado. Solo lectura; no se muestra si no tiene ninguna. Lo que se muestra lo decide la API.
 */
export function MisRecuperaciones() {
  const idTitulo = useId();
  const consulta = useMisRecuperaciones();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section aria-labelledby={idTitulo} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sky-100 sm:p-6">
        <h2 id={idTitulo} className="text-xl font-semibold text-slate-900">
          Mis recuperaciones
        </h2>
        <Alerta>No pudimos cargar tus recuperaciones. {mensajeGeneral(consulta.error)}</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </section>
    );
  }
  if (datos.recuperaciones.length === 0) return null;

  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-6"
    >
      <h2 id={idTitulo} className="text-xl font-semibold text-slate-900">
        Mis recuperaciones
      </h2>
      <ul aria-label="Tus recuperaciones agendadas" className="space-y-3">
        {datos.recuperaciones.map((recuperacion, indice) => (
          <Recuperacion
            key={`${recuperacion.fecha}-${recuperacion.horaInicio}-${indice}`}
            recuperacion={recuperacion}
          />
        ))}
      </ul>
      <p className="text-sm text-slate-700">
        Llega a tu recuperación y marca tu asistencia con tu carnet, como en una clase normal. Si necesitas cambiarla,
        acércate a recepción.
      </p>
    </section>
  );
}
