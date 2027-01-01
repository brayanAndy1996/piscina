import { type AvisoDeLimite, puede } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Aviso } from '../../componentes/ui';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { useConsumoDeAlumnos } from './hooks';
import { textoDeConsumo } from './texto';

/** Los textos de los avisos (spec 049, criterio 21). Cuál toca lo decide la API. */
const TEXTO_DEL_AVISO: Record<Exclude<AvisoDeLimite, 'NINGUNO'>, string> = {
  CERCA: 'Tu academia está cerca de su límite de alumnos. Pide la ampliación a Mybra Tech.',
  COMPLETO:
    'No se aceptan inscripciones nuevas: los alumnos activos y las inscripciones en curso llegaron al límite. Pide la ampliación a Mybra Tech. Tus alumnos pueden renovar con normalidad.',
};

/**
 * El consumo de alumnos de la academia, en el inicio y en la lista de alumnos (spec 049, criterios 20 y 21). Solo para quien inscribe y cobra
 * (`ADMIN` y `SECRETARIA`): a los demás roles ni se les pide.
 */
export function ConsumoDeAlumnos() {
  const usuario = useUsuario();
  if (!puede(usuario.rol, 'REGISTRAR_INSCRIPCION_Y_COBRO')) return null;
  return <Consumo />;
}

function Consumo() {
  const consulta = useConsumoDeAlumnos();
  useAlPerderSesion(consulta.error);
  if (esErrorDeApi(consulta.error, 401) || esErrorDeApi(consulta.error, 403)) return null;
  const datos = consulta.data;
  if (datos === undefined) {
    // Sin `role="alert"`: es un dato de apoyo y el resto de la pantalla sigue funcionando.
    return consulta.isError ? <p className="text-sm text-pizarra">No pudimos cargar el consumo de alumnos.</p> : null;
  }
  return (
    <section aria-label="Consumo de alumnos" className="tarjeta flex flex-col gap-2 p-4">
      <div>
        <p className="text-lg font-bold tabular-nums text-noche">{textoDeConsumo(datos.limite, datos.activos)}</p>
        <p className="text-sm text-pizarra">Con este mes o el siguiente pagado</p>
      </div>
      {datos.aviso === 'NINGUNO' ? null : <Aviso>{TEXTO_DEL_AVISO[datos.aviso]}</Aviso>}
    </section>
  );
}
