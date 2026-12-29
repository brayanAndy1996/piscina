import {
  type CifrasDeEntrenador,
  type MiAsistenciaDeEntrenador,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type RegistroDeMiAsistencia,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  CampoSelect,
  Cargando,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import {
  capitalizar,
  diaDeLaSemanaDeFecha,
  formatearFechaCalendario,
  formatearMes,
  mesAnterior,
} from '../../lib/fechas';
import { InsigniaDeResultado } from '../asistencia/entrenadores/resultados';
import { ETIQUETA_ESTADO_LLEGADA } from '../asistencia/mensajes';
import { BloqueDeTotales, Dato } from '../reportes/Bloques';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { useMiAsistencia } from './hooks';

/**
 * `/panel/mi-asistencia` (spec 035b, criterios 28 y 29; P-7): el entrenador ve sus llegadas, tardanzas, faltas y reemplazos de este mes y del anterior. Solo
 * para quien tiene `VER_REPORTES_ASISTENCIA` con alcance `SUS_CLASES`. Solo lectura, sin motivos, sin quién lo reemplazó y sin montos. Los meses salen de la
 * API, no del reloj del celular.
 */
export function PaginaMiAsistencia() {
  return (
    <RequierePermiso permiso="VER_REPORTES_ASISTENCIA" alcance="SUS_CLASES">
      <ContenidoMiAsistencia />
    </RequierePermiso>
  );
}

const CIFRAS: readonly { clave: keyof CifrasDeEntrenador; titulo: string }[] = [
  { clave: 'dictadas', titulo: 'Dictadas' },
  { clave: 'tardanzas', titulo: 'Tardanzas' },
  { clave: 'faltas', titulo: 'Faltas' },
  { clave: 'faltasReemplazadas', titulo: 'Faltas reemplazadas' },
  { clave: 'reemplazos', titulo: 'Reemplazos que hiciste' },
  { clave: 'particulares', titulo: 'Clases particulares' },
];

function ContenidoMiAsistencia() {
  const [verAnterior, setVerAnterior] = useState(false);
  // El mes en curso lo dice la primera respuesta; el anterior sale de él.
  const actual = useMiAsistencia(null);
  const mesEnCurso = actual.data?.mes;
  const anterior = mesEnCurso === undefined ? null : mesAnterior(mesEnCurso);
  const otra = useMiAsistencia(anterior, { activa: verAnterior && anterior !== null });
  const consulta = verAnterior ? otra : actual;
  useAlPerderSesion(actual.error, otra.error);
  const datos = consulta.data;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Mi asistencia</h1>
      <p className="text-pizarra">
        Solo puedes verla. Aquí aparecen las clases ya terminadas. Si ves un error, avisa en recepción.
      </p>

      {mesEnCurso !== undefined && anterior !== null ? (
        <div className="sm:w-56">
          <CampoSelect
            etiqueta="Mes"
            value={verAnterior ? 'anterior' : 'este'}
            onChange={(evento) => setVerAnterior(evento.target.value === 'anterior')}
          >
            <option value="este">{capitalizar(formatearMes(mesEnCurso))}</option>
            <option value="anterior">{capitalizar(formatearMes(anterior))}</option>
          </CampoSelect>
        </div>
      ) : null}

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar tu asistencia. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <Registros datos={datos} />
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>No se pudo cargar tu asistencia. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando tu asistencia…" />
      )}
    </div>
  );
}

function Registros({ datos }: { datos: MiAsistenciaDeEntrenador }) {
  const { mes, registros, totales } = datos;
  return (
    <>
      <h2 className="titulo-seccion">{capitalizar(formatearMes(mes))}</h2>
      <BloqueDeTotales titulo="Totales del mes" indice={1}>
        {CIFRAS.map(({ clave, titulo }) => (
          <Dato key={clave} titulo={titulo}>
            {String(totales[clave])}
          </Dato>
        ))}
      </BloqueDeTotales>

      {registros.length === 0 ? (
        <p className="tarjeta p-4 text-noche">Todavía no hay clases registradas en {formatearMes(mes)}.</p>
      ) : (
        <ul aria-label={`Tus clases de ${formatearMes(mes)}`} className="grid gap-3 lg:grid-cols-2">
          {registros.map((registro, indice) => (
            <Registro
              key={`${registro.fecha}-${registro.clase.id}-${registro.resultado}-${registro.horaInicio}`}
              registro={registro}
              indice={indice}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function Registro({ registro, indice }: { registro: RegistroDeMiAsistencia; indice: number }) {
  const { fecha, clase, horaInicio, horaFin, resultado, horaLlegada, estadoLlegada, reemplazada } = registro;
  return (
    <li className="tarjeta flex animate-entrar flex-col gap-2 p-4" style={retrasoEscalonado(indice)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="titulo-tarjeta">
          {NOMBRE_DIA[diaDeLaSemanaDeFecha(fecha)]} {formatearFechaCalendario(fecha)}
        </h3>
        <InsigniaDeResultado resultado={resultado} />
      </div>
      <p className="tabular-nums text-noche">
        {horaInicio} a {horaFin} · {NOMBRE_NIVEL[clase.nivel]}
      </p>
      {horaLlegada === null ? null : (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-noche">
          <span>Llegaste a las {horaLlegada}</span>
          {estadoLlegada === null ? null : (
            <Insignia color={estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar'}>
              {ETIQUETA_ESTADO_LLEGADA[estadoLlegada]}
            </Insignia>
          )}
        </p>
      )}
      {reemplazada ? <p className="text-sm text-pizarra">Otra persona te reemplazó.</p> : null}
    </li>
  );
}
