import { type CierreDeLaLista, ESTADOS_CIERRE, type EstadoCierre } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  CampoSelect,
  CampoTexto,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import {
  clasesAfectadasEnTexto,
  ETIQUETA_MOTIVO,
  horarioDelCierre,
  INSIGNIA_ESTADO,
  sinRecuperacionEnTexto,
} from './etiquetas';
import { FormularioCierre } from './FormularioCierre';
import { useListaDeCierres } from './hooks';

const ETIQUETA_FILTRO_ESTADO: Readonly<Record<EstadoCierre, string>> = { VIGENTE: 'Vigentes', ANULADO: 'Anulados' };

/**
 * `/panel/cierres`: los días de cierre de la piscina (HU-41, spec 017a). Solo el administrador (sección 2.1). La web no decide nada: la API decide
 * si el cierre es hacia adelante, si se cruza con otro y cuántas clases afecta.
 */
export function PaginaCierres() {
  return (
    <RequierePermiso permiso="REGISTRAR_DIAS_CIERRE">
      <ContenidoCierres />
    </RequierePermiso>
  );
}

function ContenidoCierres() {
  const [registrando, setRegistrando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // Cada alta empieza con un formulario nuevo: otra clave de idempotencia y sin los datos de la anterior.
  const [altas, setAltas] = useState(0);

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Días de cierre</h1>
        {registrando ? null : (
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setRegistrando(true);
            }}
            className={ESTILO_BOTON.primario}
          >
            Registrar cierre
          </button>
        )}
      </div>
      <p className="text-pizarra">
        Registra los días u horas en que la piscina no atiende (feriados, mantenimiento). Los cierres solo se registran
        hacia adelante. Durante un cierre no se marca asistencia, no se registran faltas y no se descuentan clases de la
        mensualidad.
      </p>

      {aviso ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {aviso}
        </p>
      ) : null}

      {registrando ? (
        <section aria-label="Registrar un cierre" className="seccion p-4 sm:p-6">
          <FormularioCierre
            key={altas}
            alCancelar={() => setRegistrando(false)}
            alTerminar={(cierre) => {
              setAviso(`Cierre del ${formatearFechaCalendario(cierre.fecha)} registrado.`);
              setRegistrando(false);
              setAltas((n) => n + 1);
            }}
          />
        </section>
      ) : null}

      <ListaDeCierres />
    </div>
  );
}

function ListaDeCierres() {
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [estado, setEstado] = useState<EstadoCierre | ''>('');
  const consulta = useListaDeCierres(desde, hasta);
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;
  // El rango que se ve: lo que escribió quien filtra o, si no escribió nada, el que eligió la API por omisión.
  const rangoInvertido = (desde || datos?.desde || '') > (hasta || datos?.hasta || '￿');
  const erroresDelRango = consulta.isError ? erroresPorCampo(consulta.error) : [];
  const errorDeRango = (campo: 'desde' | 'hasta') => erroresDelRango.find((falla) => falla.campo === campo)?.mensaje;
  const hayFiltro = desde !== '' || hasta !== '' || estado !== '';
  const visibles = datos?.cierres.filter((cierre) => estado === '' || cierre.estado === estado) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <form
        aria-label="Filtros de los cierres"
        onSubmit={(evento) => evento.preventDefault()}
        className="tarjeta grid gap-3 p-4 sm:grid-cols-3"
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
          onChange={(evento) => {
            const elegido = ESTADOS_CIERRE.find((candidato) => candidato === evento.target.value);
            setEstado(elegido ?? '');
          }}
        >
          <option value="">Todos los estados</option>
          {ESTADOS_CIERRE.map((valor) => (
            <option key={valor} value={valor}>
              {ETIQUETA_FILTRO_ESTADO[valor]}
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
          {visibles.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">
              {estado === ''
                ? 'No hay cierres en este rango. Registra el primero con «Registrar cierre».'
                : 'No hay cierres con ese estado en este rango.'}
            </p>
          ) : (
            <ul aria-label="Cierres" className="space-y-3">
              {visibles.map((cierre, indice) => (
                <li key={cierre.id} className="tarjeta animate-entrar p-4" style={retrasoEscalonado(indice)}>
                  <TarjetaDeCierre cierre={cierre} />
                </li>
              ))}
            </ul>
          )}
          {datos.hayMas ? (
            <p className="text-sm text-pizarra">
              Se muestran los primeros 500 cierres del rango. Acota las fechas para ver el resto.
            </p>
          ) : null}
        </>
      ) : consulta.isError && erroresDelRango.length === 0 ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar los cierres. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : consulta.isError ? null : (
        <Cargando texto="Cargando cierres…" />
      )}
    </div>
  );
}

function TarjetaDeCierre({ cierre }: { cierre: CierreDeLaLista }) {
  const idTitulo = useId();
  const fecha = formatearFechaCalendario(cierre.fecha);
  const estado = INSIGNIA_ESTADO[cierre.estado];
  const vigente = cierre.estado === 'VIGENTE';
  return (
    <article aria-labelledby={idTitulo}>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={idTitulo} className="titulo-tarjeta tabular-nums">
              Cierre del {fecha}
            </h2>
            <Insignia color={estado.color}>{estado.texto}</Insignia>
          </div>
          <p className="tabular-nums text-noche">
            {horarioDelCierre(cierre)} · {ETIQUETA_MOTIVO[cierre.motivo]}
          </p>
          {cierre.detalle ? <p className="break-words text-pizarra">{cierre.detalle}</p> : null}
          {vigente ? (
            <p className="text-sm tabular-nums text-pizarra">
              {clasesAfectadasEnTexto(cierre.clasesAfectadas)}
              {cierre.clasesSinRecuperacion ? ` · ${sinRecuperacionEnTexto(cierre.clasesSinRecuperacion)}` : ''}
            </p>
          ) : cierre.anulacion ? (
            <p className="break-words text-sm tabular-nums text-pizarra">
              Anulado el {formatearFechaHora(cierre.anulacion.en)}: {cierre.anulacion.motivo}
            </p>
          ) : null}
        </div>
        <Link
          to={`/panel/cierres/${encodeURIComponent(cierre.id)}`}
          aria-label={
            vigente ? `Ver las clases afectadas del cierre del ${fecha}` : `Ver el detalle del cierre del ${fecha}`
          }
          className={`${ESTILO_BOTON.secundario} md:shrink-0`}
        >
          {vigente ? 'Ver las clases afectadas' : 'Ver el detalle'}
        </Link>
      </div>
    </article>
  );
}
