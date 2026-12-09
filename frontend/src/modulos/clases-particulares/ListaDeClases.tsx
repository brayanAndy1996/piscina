import { ESTADOS_CLASE_PARTICULAR, type ClaseParticular, type EstadoClaseParticular } from '@aquagestion/contratos';
import { useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoSelect, CampoTexto, Cargando, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useHoyEnLima } from '../caja/hooks';
import { useAlPerderSesion } from '../sesion/hooks';
import { ETIQUETA_ESTADO, estaEnVerificacion, nombreDeLaPersona } from './etiquetas';
import { useListaDeClasesParticulares } from './hooks';
import { TarjetaDeClase } from './TarjetaDeClase';

export type AccionDeGestion = 'editar' | 'autorizar' | 'reprogramar' | 'cancelar';

interface Propiedades {
  alAccion: (accion: AccionDeGestion, clase: ClaseParticular) => void;
}

/** Los botones de una clase según su estado (DR-7): creada se edita, autoriza o cancela; autorizada, se reprograma o cancela; pagada, solo se reprograma. */
function BotonesDeGestion({
  clase,
  alAccion,
}: {
  clase: ClaseParticular;
  alAccion: (accion: AccionDeGestion, clase: ClaseParticular) => void;
}) {
  const nombre = nombreDeLaPersona(clase);
  const boton = (accion: AccionDeGestion, texto: string, estilo: keyof typeof ESTILO_BOTON = 'secundario') => (
    <button
      type="button"
      onClick={() => alAccion(accion, clase)}
      aria-label={`${texto} la clase de ${nombre} del ${formatearFechaCalendario(clase.fecha)} a las ${clase.horaInicio}`}
      className={ESTILO_BOTON[estilo]}
    >
      {texto}
    </button>
  );
  switch (clase.estado) {
    case 'CREADA':
      return (
        <>
          {boton('editar', 'Editar')}
          {boton('cancelar', 'Cancelar')}
          {boton('autorizar', 'Autorizar', 'primario')}
        </>
      );
    case 'AUTORIZADA':
      return (
        <>
          {boton('reprogramar', 'Reprogramar')}
          {boton('cancelar', 'Cancelar')}
        </>
      );
    case 'PAGADA':
      return boton('reprogramar', 'Reprogramar');
    default:
      return null;
  }
}

/**
 * La pestaña «Todas» (criterio 16 de 016): las clases con fecha en el rango, por omisión de 31 días atrás a 92 adelante (lo decide la API), con
 * filtro por estado. Los estados y las acciones salen de lo que responde la API.
 */
export function ListaDeClases({ alAccion }: Propiedades) {
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [estado, setEstado] = useState<EstadoClaseParticular | ''>('');
  const hoy = useHoyEnLima();
  const consulta = useListaDeClasesParticulares({
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
    ...(estado ? { estado } : {}),
  });
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;
  // El rango que se ve: lo que escribió quien filtra o, si no escribió nada, el que eligió la API por omisión.
  const rangoInvertido = (desde || datos?.desde || '') > (hasta || datos?.hasta || '\uffff');
  const erroresDelRango = consulta.isError ? erroresPorCampo(consulta.error) : [];
  const errorDeRango = (campo: 'desde' | 'hasta' | 'estado') =>
    erroresDelRango.find((error) => error.campo === campo)?.mensaje;
  const hayFiltro = desde !== '' || hasta !== '' || estado !== '';

  return (
    <div className="flex flex-col gap-4">
      <form
        aria-label="Filtros de las clases particulares"
        onSubmit={(evento) => evento.preventDefault()}
        className="seccion grid gap-3 p-4 sm:grid-cols-3 sm:p-5"
      >
        <CampoTexto
          etiqueta="Desde"
          type="date"
          value={desde || datos?.desde || ''}
          max={hasta || datos?.hasta || undefined}
          error={rangoInvertido ? 'La fecha inicial no puede ser posterior a la final.' : errorDeRango('desde')}
          onChange={(evento) => setDesde(evento.target.value)}
        />
        <CampoTexto
          etiqueta="Hasta"
          type="date"
          value={hasta || datos?.hasta || ''}
          min={desde || datos?.desde || undefined}
          error={rangoInvertido ? undefined : errorDeRango('hasta')}
          onChange={(evento) => setHasta(evento.target.value)}
        />
        <CampoSelect
          etiqueta="Estado"
          value={estado}
          error={errorDeRango('estado')}
          onChange={(evento) => {
            const elegido = ESTADOS_CLASE_PARTICULAR.find((candidato) => candidato === evento.target.value);
            setEstado(elegido ?? '');
          }}
        >
          <option value="">Todos los estados</option>
          {ESTADOS_CLASE_PARTICULAR.map((valor) => (
            <option key={valor} value={valor}>
              {ETIQUETA_ESTADO[valor]}
            </option>
          ))}
        </CampoSelect>
        {hayFiltro ? (
          <div className="sm:col-span-3">
            <button
              type="button"
              onClick={() => {
                setDesde('');
                setHasta('');
                setEstado('');
              }}
              className={ESTILO_BOTON.secundario}
            >
              Quitar los filtros
            </button>
          </div>
        ) : null}
      </form>

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) && erroresDelRango.length === 0 && !rangoInvertido ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.clasesParticulares.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">
              No hay clases particulares en este rango. Crea la primera en «Nueva clase».
            </p>
          ) : (
            <ul aria-label="Clases particulares" className="flex flex-col gap-3">
              {datos.clasesParticulares.map((clase, indice) => (
                <li key={clase.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <TarjetaDeClase
                    clase={clase}
                    hoy={hoy}
                    acciones={<BotonesDeGestion clase={clase} alAccion={alAccion} />}
                  />
                  {estaEnVerificacion(clase) ? (
                    <p className="mt-2 px-2 text-sm text-pizarra">
                      Hay un comprobante por verificar: apruébalo o recházalo en «Pagos por verificar».
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {datos.hayMas ? (
            <p className="text-sm text-pizarra">
              Se muestran las primeras 500 clases del rango. Acota las fechas para ver el resto.
            </p>
          ) : null}
        </>
      ) : consulta.isError && erroresDelRango.length === 0 ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar las clases. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : consulta.isError ? null : (
        <Cargando texto="Cargando clases…" />
      )}
    </div>
  );
}
