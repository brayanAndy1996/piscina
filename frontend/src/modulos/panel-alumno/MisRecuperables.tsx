import type { MiClaseRecuperable } from '@aquagestion/contratos';
import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { clasesEnTexto, INSIGNIA_ESTADO_RECUPERABLE, textoDelVencimiento } from '../recuperables/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisRecuperables } from './hooks';

function Habilitacion({ habilitacion }: { habilitacion: MiClaseRecuperable }) {
  const estado = INSIGNIA_ESTADO_RECUPERABLE[habilitacion.estadoVisible];
  return (
    <li
      data-testid="mi-clase-recuperable"
      data-estado={habilitacion.estadoVisible}
      className="space-y-1 rounded-control border border-separador bg-suave p-3"
    >
      <p className="flex flex-wrap items-center gap-2 font-medium text-noche">
        <span>
          {clasesEnTexto(habilitacion.cantidad)} de {formatearMes(habilitacion.mesOrigen)}
        </span>
        <Insignia color={estado.color}>{estado.texto}</Insignia>
      </p>
      <p className="text-noche tabular-nums">
        Usadas: {habilitacion.usadas} · Te quedan: {habilitacion.disponibles}
      </p>
      <p className="text-noche">
        {textoDelVencimiento(habilitacion.estadoVisible, formatearFechaCalendario(habilitacion.fechaLimite))}
      </p>
      <p className="break-words text-sm text-pizarra">Motivo: {habilitacion.motivo}</p>
    </li>
  );
}

/**
 * «Clases recuperables» del panel del alumno y del apoderado (018a, criterio 13; D-14): las clases que la academia le habilitó, con cuántas le quedan y
 * hasta cuándo. Solo lectura; no se muestra si no tiene ninguna. Lo que se muestra (y qué está vencida o agotada) lo decide la API.
 */
export function MisRecuperables({ indice = 0 }: { indice?: number }) {
  const idTitulo = useId();
  const consulta = useMisRecuperables();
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
          Clases recuperables
        </h2>
        <Alerta>No pudimos cargar tus clases recuperables. {mensajeGeneral(consulta.error)}</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </section>
    );
  }
  if (datos.claseRecuperables.length === 0) return null;

  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-3 seccion animate-entrar p-4 sm:p-6"
      style={retrasoEscalonado(indice)}
    >
      <h2 id={idTitulo} className="titulo-seccion">
        Clases recuperables
      </h2>
      <ul aria-label="Tus clases recuperables" className="space-y-3">
        {datos.claseRecuperables.map((habilitacion, indice) => (
          <Habilitacion
            key={`${habilitacion.mesOrigen}-${habilitacion.fechaLimite}-${indice}`}
            habilitacion={habilitacion}
          />
        ))}
      </ul>
      <p className="text-sm text-pizarra">
        Las clases que no uses antes de la fecha límite se pierden. Para usarlas, acércate a recepción.
      </p>
    </section>
  );
}
