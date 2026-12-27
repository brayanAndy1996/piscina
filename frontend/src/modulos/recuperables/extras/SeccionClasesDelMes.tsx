import type { ClasesExtraDelAlumno, MesDeClasesExtra, RecuperacionAgendada } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Insignia } from '../../../componentes/ui';
import { formatearFechaCalendario, formatearMes } from '../../../lib/fechas';
import { recuperacionEnTexto } from '../../cierres/etiquetas';
import { useAlPerderSesion } from '../../sesion/hooks';
import { INSIGNIA_ESTADO_AGENDADA } from '../etiquetas';
import { DialogoClasesExtra } from './DialogoClasesExtra';
import { DialogoQuitarExtra } from './DialogoQuitarExtra';
import { useClasesExtraDelAlumno } from './hooks';
import { mensajeDeLaSeccionDeExtras, notaDeFechasDeMas, resumenDelMes } from './mensajes';

interface Propiedades {
  alumnoId: string;
  nombre: string;
}

type Dialogo =
  | { tipo: 'asignar' }
  | { tipo: 'cambiar'; extra: RecuperacionAgendada }
  | { tipo: 'quitar'; extra: RecuperacionAgendada };

function Extra({
  extra,
  alCambiar,
  alQuitar,
}: {
  extra: RecuperacionAgendada;
  alCambiar: () => void;
  alQuitar: () => void;
}) {
  const estado = INSIGNIA_ESTADO_AGENDADA[extra.estadoVisible];
  const texto = recuperacionEnTexto(extra);
  return (
    <li
      data-testid="clase-extra"
      data-estado={extra.estadoVisible}
      className="flex flex-col gap-2 rounded-control border border-separador bg-suave p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex flex-wrap items-center gap-2 text-noche">
        <span className="font-medium">{texto}</span>
        <Insignia color={estado.color}>{estado.texto}</Insignia>
      </p>
      {extra.estadoVisible === 'PENDIENTE' ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={alCambiar}
            aria-label={`Cambiar la clase extra del ${texto}`}
            className={ESTILO_BOTON.secundario}
          >
            Cambiar
          </button>
          <button
            type="button"
            onClick={alQuitar}
            aria-label={`Quitar la clase extra del ${texto}`}
            className={ESTILO_BOTON.secundario}
          >
            Quitar
          </button>
        </div>
      ) : null}
    </li>
  );
}

function DelMes({ mes }: { mes: MesDeClasesExtra }) {
  const nota = notaDeFechasDeMas(mes);
  return (
    <div className="space-y-1">
      <p className="text-lg font-semibold text-noche tabular-nums">{resumenDelMes(mes)}</p>
      <p className="text-sm text-pizarra">
        Las clases de {formatearMes(mes.hasta.slice(0, 7))} se pueden usar hasta el{' '}
        {formatearFechaCalendario(mes.hasta)}.
      </p>
      {nota ? <p className="text-sm text-pizarra">{nota}</p> : null}
    </div>
  );
}

/** Lo que se ve con los datos ya cargados: el resumen y las extras, sin las canceladas. */
function Contenido({ datos, alAbrir }: { datos: ClasesExtraDelAlumno; alAbrir: (dialogo: Dialogo) => void }) {
  const { mes } = datos;
  const extras = datos.clasesExtra.filter((extra) => extra.estadoVisible !== 'CANCELADA');
  if (mes === null) {
    return <p className="text-noche">No tiene una mensualidad vigente este mes: no hay clases extra que asignar.</p>;
  }
  return (
    <>
      <DelMes mes={mes} />
      {extras.length > 0 ? (
        <ul aria-label="Clases extra" className="space-y-2">
          {extras.map((extra) => (
            <Extra
              key={extra.id}
              extra={extra}
              alCambiar={() => alAbrir({ tipo: 'cambiar', extra })}
              alQuitar={() => alAbrir({ tipo: 'quitar', extra })}
            />
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * «Clases del mes» de `/panel/alumnos/{id}` (spec 045a, criterio 24; `AGENDAR_RECUPERACION`): cuántas clases le quedan, cuántas caen en su horario y cuántas faltan programar, sus clases extra y
 * «Asignar clases extra», «Cambiar» y «Quitar». La web no calcula nada: todo lo da la API.
 */
export function SeccionClasesDelMes({ alumnoId, nombre }: Propiedades) {
  const idTitulo = useId();
  const consulta = useClasesExtraDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const datos = consulta.data;
  const porAsignar = datos?.mes?.porAsignar ?? 0;

  const abrir = (nuevo: Dialogo) => {
    setHecho(null);
    setDialogo(nuevo);
  };
  const cerrar = () => setDialogo(null);
  const terminar = (mensaje: string) => {
    setDialogo(null);
    setHecho(mensaje);
  };

  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-4 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={idTitulo} className="titulo-seccion">
          Clases del mes
        </h2>
        {porAsignar > 0 ? (
          <button type="button" onClick={() => abrir({ tipo: 'asignar' })} className={ESTILO_BOTON.primario}>
            Asignar clases extra
          </button>
        ) : null}
      </div>

      {hecho ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo px-3 py-2 text-exito">
          {hecho}
        </p>
      ) : null}

      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar las clases del mes. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <Contenido datos={datos} alAbrir={abrir} />
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeLaSeccionDeExtras(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) || esErrorDeApi(consulta.error, 403) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando las clases del mes…" />
      )}

      {dialogo?.tipo === 'quitar' ? (
        <DialogoQuitarExtra
          alumnoId={alumnoId}
          nombre={nombre}
          extra={dialogo.extra}
          alCerrar={cerrar}
          alTerminar={terminar}
        />
      ) : dialogo ? (
        <DialogoClasesExtra
          alumnoId={alumnoId}
          nombre={nombre}
          porAsignar={porAsignar}
          cambiando={dialogo.tipo === 'cambiar' ? dialogo.extra : undefined}
          alCerrar={cerrar}
          alTerminar={terminar}
        />
      ) : null}
    </section>
  );
}
