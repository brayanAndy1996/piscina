import {
  type ClaseConConteo,
  type ClaseDeLaLista,
  estadoConCarnetSchema,
  NIVELES,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { CampoSelect, ESTILO_BOTON } from '../../componentes/ui';
import { ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { FILTROS_DE_MENSUALIDAD_CON_ETIQUETA } from './etiquetas';
import { type FiltrosDeLaLista, hayFiltros } from './filtros';

interface Propiedades {
  filtros: FiltrosDeLaLista;
  alCambiar: (campo: 'estado' | 'nivel' | 'mensualidad' | 'foto', valor: string) => void;
  alQuitar: () => void;
  /** Las clases activas para elegir (`GET /api/alumnos/clases`); mientras no llegan, o si fallan, solo «Todas». */
  clases?: readonly ClaseConConteo[] | undefined;
  /** La clase de la respuesta de la lista: da el texto de la opción elegida si no está entre `clases` (por ejemplo una clase inactiva). */
  claseDeLaLista?: ClaseDeLaLista | null | undefined;
  alCambiarClase?: (claseId: string) => void;
}

/** «Lunes 18:00 a 19:00 · Básico»: la clase en el selector (criterio 30). */
export function textoDeLaClaseParaElegir(
  clase: Pick<ClaseDeLaLista, 'diaSemana' | 'horaInicio' | 'horaFin' | 'nivel'>,
) {
  return `${NOMBRE_DIA[clase.diaSemana]} ${clase.horaInicio} a ${clase.horaFin} · ${NOMBRE_NIVEL[clase.nivel]}`;
}

/**
 * Los filtros de la lista de alumnos (spec 025a, criterio 17; P9): estado del alumno, nivel, estado de la mensualidad y foto. Cada uno es un selector con la
 * opción «Todos» y se aplica al cambiarlo. «Quitar filtros» aparece solo cuando hay alguno elegido y deja la búsqueda como está.
 * La 025b suma el selector «Clase» (criterio 30): elegirla cambia la lista a la de las personas con cupo en esa clase.
 */
export function FiltrosDeLaLista({
  filtros,
  alCambiar,
  alQuitar,
  clases = [],
  claseDeLaLista,
  alCambiarClase,
}: Propiedades) {
  const laElegidaFalta = filtros.clase !== '' && !clases.some((clase) => clase.id === filtros.clase);
  return (
    <form aria-label="Filtros" onSubmit={(evento) => evento.preventDefault()} className="seccion space-y-3 p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="col-span-2 lg:col-span-4">
          <CampoSelect etiqueta="Clase" value={filtros.clase} onChange={(e) => alCambiarClase?.(e.target.value)}>
            <option value="">Todas</option>
            {laElegidaFalta ? (
              <option value={filtros.clase}>
                {claseDeLaLista?.id === filtros.clase ? textoDeLaClaseParaElegir(claseDeLaLista) : 'Clase elegida'}
              </option>
            ) : null}
            {clases.map((clase) => (
              <option key={clase.id} value={clase.id}>
                {textoDeLaClaseParaElegir(clase)}
              </option>
            ))}
          </CampoSelect>
        </div>
        <CampoSelect etiqueta="Estado" value={filtros.estado} onChange={(e) => alCambiar('estado', e.target.value)}>
          <option value="">Todos</option>
          {estadoConCarnetSchema.options.map((estado) => (
            <option key={estado} value={estado}>
              {ETIQUETA_ESTADO_ALUMNO[estado]}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect etiqueta="Nivel" value={filtros.nivel} onChange={(e) => alCambiar('nivel', e.target.value)}>
          <option value="">Todos</option>
          {NIVELES.map((nivel) => (
            <option key={nivel} value={nivel}>
              {NOMBRE_NIVEL[nivel]}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect
          etiqueta="Mensualidad"
          value={filtros.mensualidad}
          onChange={(e) => alCambiar('mensualidad', e.target.value)}
        >
          <option value="">Todos</option>
          {FILTROS_DE_MENSUALIDAD_CON_ETIQUETA.map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </CampoSelect>
        <CampoSelect etiqueta="Foto" value={filtros.foto} onChange={(e) => alCambiar('foto', e.target.value)}>
          <option value="">Todos</option>
          <option value="con">Con foto</option>
          <option value="sin">Sin foto</option>
        </CampoSelect>
      </div>
      {hayFiltros(filtros) ? (
        <div className="flex justify-end">
          <button type="button" className={ESTILO_BOTON.secundario} onClick={alQuitar}>
            Quitar filtros
          </button>
        </div>
      ) : null}
    </form>
  );
}
