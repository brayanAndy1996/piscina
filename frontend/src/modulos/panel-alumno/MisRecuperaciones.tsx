import { type MiRecuperacion, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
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
      className="space-y-1 rounded-control border border-separador bg-suave p-3"
    >
      <p className="flex flex-wrap items-center gap-2 font-medium text-noche">
        <span>{recuperacionEnTexto(recuperacion)}</span>
        {recuperacion.claseExtra ? <Insignia color="azul">Clase extra</Insignia> : null}
        <Insignia color={estado.color}>{estado.texto}</Insignia>
      </p>
      <p className="break-words text-noche">
        Entrenador: {entrenador.nombres} {entrenador.apellidos} · Nivel {NOMBRE_NIVEL[recuperacion.nivel]}
      </p>
    </li>
  );
}

/** El título y los textos según lo que trae la lista: recuperaciones, clases extra de su plan (045a, criterio 23) o las dos. */
function textosDe(recuperaciones: readonly MiRecuperacion[]) {
  const extras = recuperaciones.filter((una) => una.claseExtra).length;
  if (extras === 0) {
    return {
      titulo: 'Mis recuperaciones',
      lista: 'Tus recuperaciones agendadas',
      nota: 'Llega a tu recuperación y marca tu asistencia con tu carnet, como en una clase normal. Si necesitas cambiarla, acércate a recepción.',
    };
  }
  const nota =
    'Llega a cada clase y marca tu asistencia con tu carnet. Si tienes dos el mismo día, márcalas una por una. Si necesitas cambiar alguna, acércate a recepción.';
  return extras === recuperaciones.length
    ? { titulo: 'Mis clases extra', lista: 'Tus clases extra', nota }
    : { titulo: 'Mis recuperaciones y clases extra', lista: 'Tus recuperaciones y clases extra', nota };
}

/**
 * «Mis recuperaciones» del panel del alumno y del apoderado (018b, criterio 36; D-14): las clases en que recepción le agendó recuperar una clase
 * recuperable y sus clases extra (045a), con su día, su horario, el entrenador y su estado. Solo lectura; no se muestra si no tiene ninguna. Lo que se muestra lo decide la API.
 */
export function MisRecuperaciones({ indice = 0 }: { indice?: number }) {
  const idTitulo = useId();
  const consulta = useMisRecuperaciones();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section
        aria-labelledby={idTitulo}
        className="space-y-3 seccion animate-entrar p-4 sm:p-6"
        style={retrasoEscalonado(indice)}
      >
        <h2 id={idTitulo} className="titulo-seccion">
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
  const textos = textosDe(datos.recuperaciones);

  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-3 seccion animate-entrar p-4 sm:p-6"
      style={retrasoEscalonado(indice)}
    >
      <h2 id={idTitulo} className="titulo-seccion">
        {textos.titulo}
      </h2>
      <ul aria-label={textos.lista} className="space-y-3">
        {datos.recuperaciones.map((recuperacion, indice) => (
          <Recuperacion
            key={`${recuperacion.fecha}-${recuperacion.horaInicio}-${indice}`}
            recuperacion={recuperacion}
          />
        ))}
      </ul>
      <p className="text-sm text-pizarra">{textos.nota}</p>
    </section>
  );
}
