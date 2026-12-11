import { type AlumnoDeLaLista, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { Insignia } from '../../componentes/ui';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { COLOR_ESTADO_MENSUALIDAD, ETIQUETA_ESTADO_MENSUALIDAD } from '../mensualidades/etiquetas';
import { AccionesDeLaFila, type AvisoDeLaLista, ESTADO_DESDE_LA_LISTA } from './AccionesDeLaFila';
import { TEXTO_SIN_MENSUALIDAD } from './etiquetas';

interface Propiedades {
  alumno: AlumnoDeLaLista;
  alAvisar: (aviso: AvisoDeLaLista) => void;
}

/**
 * Un alumno de la lista (spec 025a, criterios 15 y 16; P10): el nombre («Apellidos, Nombres») es el único enlace de la fila con el menú cerrado y lleva a
 * `/panel/alumnos/{id}`; su área se extiende a toda la tarjeta para que en el celular sea fácil de tocar. Debajo, el nivel, el estado del alumno, el de
 * la mensualidad y la foto. Nunca el DNI. A la derecha, el menú «Acciones».
 */
export function FilaDeAlumno({ alumno, alAvisar }: Propiedades) {
  return (
    <div className="tarjeta elevar relative flex flex-col gap-3 p-4 has-[[aria-expanded=true]]:z-20 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/panel/alumnos/${encodeURIComponent(alumno.id)}`}
            state={ESTADO_DESDE_LA_LISTA}
            className="titulo-tarjeta inline-flex min-h-11 items-center break-words rounded-control after:absolute after:inset-0 after:rounded-tarjeta focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
          >
            {alumno.apellidos}, {alumno.nombres}
          </Link>
          <p className="text-pizarra">Nivel {NOMBRE_NIVEL[alumno.nivel]}</p>
        </div>
        <div className="relative z-10 shrink-0">
          <AccionesDeLaFila alumno={alumno} alAvisar={alAvisar} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {alumno.estado === 'CLIENTE' ? (
          <Insignia color="gris">Cliente</Insignia>
        ) : (
          <Insignia color={COLOR_ESTADO_ALUMNO[alumno.estado]}>{ETIQUETA_ESTADO_ALUMNO[alumno.estado]}</Insignia>
        )}
        {alumno.mensualidad ? (
          <Insignia color={COLOR_ESTADO_MENSUALIDAD[alumno.mensualidad]}>
            {ETIQUETA_ESTADO_MENSUALIDAD[alumno.mensualidad]}
          </Insignia>
        ) : (
          <Insignia color="gris">{TEXTO_SIN_MENSUALIDAD}</Insignia>
        )}
        <Insignia color={alumno.tieneFoto ? 'azul' : 'gris'}>
          {alumno.tieneFoto ? 'Con foto' : 'Foto pendiente'}
        </Insignia>
      </div>
    </div>
  );
}
