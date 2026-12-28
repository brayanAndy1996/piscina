import type { DiaDeEntrenadores, SesionDelDiaDeEntrenadores } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, CampoTexto, Cargando, ESTILO_BOTON, Insignia } from '../../../componentes/ui';
import { erroresPorCampo } from '../../../lib/errores';
import { formatearFechaHora, formatearFechaLarga, hoyEnLima, mesAnterior, capitalizar } from '../../../lib/fechas';
import { useAlPerderSesion } from '../../sesion/hooks';
import { ETIQUETA_ESTADO_LLEGADA } from '../mensajes';
import { DialogoAnular } from './DialogoAnular';
import { DialogoCambiarQr } from './DialogoCambiarQr';
import { DialogoRegistrarEntrenador, type PedidoDeRegistro } from './DialogoRegistrarEntrenador';
import { useDiaDeEntrenadores } from './hooks';
import { claseEnTexto, ESTADO_DE_SESION, mensajeDeEntrenador, METODO_EN_TEXTO, nombreDeEntrenador } from './textos';

type Dialogo =
  | { tipo: 'REGISTRAR'; pedido: PedidoDeRegistro }
  | {
      tipo: 'ANULAR';
      sesion: SesionDelDiaDeEntrenadores;
      asistencia: NonNullable<SesionDelDiaDeEntrenadores['asistencia']>;
    }
  | { tipo: 'QR'; entrenador: DiaDeEntrenadores['entrenadores'][number] };

/**
 * La pestaña «Entrenadores» de «Asistencia» (spec 035a, criterio 22 b): las clases de un día (de este mes o del anterior, hasta hoy) con
 * quién llegó, y «Registrar llegada», «Registrar reemplazo», «Anular» y «Cambiar su QR». Los estados los da la API; aquí solo se muestran.
 */
export function PestanaEntrenadores() {
  // `null` es «hoy» según la API. `escrito` es lo que hay en el campo mientras se escribe la fecha por partes.
  const [fecha, setFecha] = useState<string | null>(null);
  const [escrito, setEscrito] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const consulta = useDiaDeEntrenadores(fecha);
  useAlPerderSesion(consulta.error);
  const dia = consulta.data;
  const hoy = hoyEnLima();
  const primerDia = `${mesAnterior(hoy.slice(0, 7))}-01`;
  // Solo se pide un día que se puede pedir: al teclear el año, el campo pasa por fechas como 0002-03-08.
  const fueraDeRango = escrito !== null && escrito >= '2000' && (escrito < primerDia || escrito > hoy);
  const errorDeFecha = fueraDeRango
    ? 'Elige un día de este mes o del anterior, hasta hoy.'
    : erroresPorCampo(consulta.error).find(({ campo }) => campo === 'fecha')?.mensaje;

  const terminar = (texto: string) => {
    setDialogo(null);
    setAviso(texto);
  };

  return (
    <section aria-label="Entrenadores" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="sm:w-56">
          <CampoTexto
            etiqueta="Día"
            type="date"
            min={primerDia}
            max={hoy}
            value={escrito ?? dia?.fecha ?? hoy}
            error={errorDeFecha}
            onChange={(evento) => {
              const { value } = evento.target;
              setAviso(null);
              setEscrito(value);
              if (value >= primerDia && value <= hoy) setFecha(value);
            }}
            onBlur={() => {
              // Un campo que quedó a medias vuelve a mostrar el día que se ve.
              if (escrito === '') setEscrito(null);
            }}
          />
        </div>
        <button
          type="button"
          onClick={() => void consulta.refetch()}
          disabled={consulta.isFetching}
          className={ESTILO_BOTON.secundario}
        >
          Actualizar
        </button>
      </div>

      {aviso ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo px-3 py-2 text-exito">
          {aviso}
        </p>
      ) : null}

      {consulta.isError && !errorDeFecha && !esErrorDeApi(consulta.error, 401) ? (
        <div className="space-y-2">
          <Alerta>{mensajeDeEntrenador(consulta.error)}</Alerta>
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Volver a intentar
          </button>
        </div>
      ) : null}

      {dia ? (
        <>
          <h2 className="titulo-seccion">{capitalizar(formatearFechaLarga(dia.fecha))}</h2>
          {dia.sesiones.length === 0 ? (
            <p className="tarjeta p-4 text-noche">Ese día no hay clases con entrenador.</p>
          ) : (
            <ul aria-label="Clases de entrenadores del día" className="grid gap-3 lg:grid-cols-2">
              {dia.sesiones.map((sesion) => (
                <Sesion
                  key={`${sesion.clase.id}|${sesion.clase.horaInicio}`}
                  sesion={sesion}
                  fecha={dia.fecha}
                  alRegistrar={(reemplazo) => {
                    setAviso(null);
                    setDialogo({
                      tipo: 'REGISTRAR',
                      pedido: reemplazo
                        ? {
                            tipo: 'REEMPLAZO_EN_SESION',
                            fecha: dia.fecha,
                            sesion,
                            entrenadores: dia.entrenadores,
                          }
                        : { tipo: 'LLEGADA', fecha: dia.fecha, sesion },
                    });
                  }}
                  alAnular={(asistencia) => {
                    setAviso(null);
                    setDialogo({ tipo: 'ANULAR', sesion, asistencia });
                  }}
                />
              ))}
            </ul>
          )}
          <Codigos
            entrenadores={dia.entrenadores}
            alCambiar={(entrenador) => {
              setAviso(null);
              setDialogo({ tipo: 'QR', entrenador });
            }}
          />
        </>
      ) : consulta.isError ? null : (
        <Cargando texto="Cargando el día de los entrenadores…" />
      )}

      {dialogo?.tipo === 'REGISTRAR' ? (
        <DialogoRegistrarEntrenador
          pedido={dialogo.pedido}
          alCerrar={() => setDialogo(null)}
          alRegistrar={({ resultado }) =>
            terminar(
              `${resultado.asistencia.tipo === 'REEMPLAZO' ? 'Reemplazo registrado' : 'Llegada registrada'}: ${nombreDeEntrenador(resultado.entrenador)} llegó a las ${resultado.asistencia.horaLlegada}${
                resultado.asistencia.estadoLlegada
                  ? ` (${ETIQUETA_ESTADO_LLEGADA[resultado.asistencia.estadoLlegada].toLowerCase()})`
                  : ''
              }.`,
            )
          }
        />
      ) : null}
      {dialogo?.tipo === 'ANULAR' ? (
        <DialogoAnular
          sesion={dialogo.sesion}
          asistencia={dialogo.asistencia}
          alCerrar={() => setDialogo(null)}
          alAnular={() => terminar(`Se anuló la asistencia de ${nombreDeEntrenador(dialogo.asistencia.entrenador)}.`)}
        />
      ) : null}
      {dialogo?.tipo === 'QR' ? (
        <DialogoCambiarQr
          entrenador={dialogo.entrenador}
          alCerrar={() => setDialogo(null)}
          alCambiar={(generadoEn) =>
            terminar(
              `Se cambió el QR de ${nombreDeEntrenador(dialogo.entrenador)} (${formatearFechaHora(generadoEn)}).`,
            )
          }
        />
      ) : null}
    </section>
  );
}

function Sesion({
  sesion,
  fecha,
  alRegistrar,
  alAnular,
}: {
  sesion: SesionDelDiaDeEntrenadores;
  fecha: string;
  alRegistrar: (reemplazo: boolean) => void;
  alAnular: (asistencia: NonNullable<SesionDelDiaDeEntrenadores['asistencia']>) => void;
}) {
  const idTitulo = useId();
  const { clase, titular, asistencia } = sesion;
  const estado = ESTADO_DE_SESION[sesion.estado];
  const puedeRegistrar = asistencia === null && sesion.estado !== 'CERRADA';
  // Una seguida de hoy o de ayer ya cuenta como registrada para su titular (DT-16): solo se ofrece el reemplazo.
  const puedeRegistrarLlegada = puedeRegistrar && (sesion.estado !== 'SEGUIDA' || fecha < fechaDeAyer(hoyEnLima()));
  const sufijo = `${nombreDeEntrenador(titular)}, ${claseEnTexto(clase)}`;

  return (
    <li aria-labelledby={idTitulo} className="tarjeta flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={idTitulo} className="titulo-tarjeta tabular-nums">
          {claseEnTexto(clase)}
        </h3>
        <Insignia color={estado.color}>{estado.texto}</Insignia>
      </div>
      <p className="break-words font-semibold text-noche">{nombreDeEntrenador(titular)}</p>
      {asistencia ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-noche">
          {asistencia.estadoLlegada ? (
            <Insignia color={asistencia.estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar'}>
              {ETIQUETA_ESTADO_LLEGADA[asistencia.estadoLlegada]}
            </Insignia>
          ) : null}
          <span>
            {asistencia.tipo === 'REEMPLAZO' ? `Lo cubre ${nombreDeEntrenador(asistencia.entrenador)}. ` : ''}
            Llegó a las {asistencia.horaLlegada}, {METODO_EN_TEXTO[asistencia.metodo]}.
          </span>
        </p>
      ) : null}
      {estado.nota ? <p className="text-sm text-pizarra">{estado.nota}</p> : null}
      {puedeRegistrar || asistencia ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {puedeRegistrarLlegada ? (
            <button
              type="button"
              onClick={() => alRegistrar(false)}
              aria-label={`Registrar llegada de ${sufijo}`}
              className={ESTILO_BOTON.primario}
            >
              Registrar llegada
            </button>
          ) : null}
          {puedeRegistrar ? (
            <button
              type="button"
              onClick={() => alRegistrar(true)}
              aria-label={`Registrar reemplazo de ${sufijo}`}
              className={ESTILO_BOTON.secundario}
            >
              Registrar reemplazo
            </button>
          ) : null}
          {asistencia ? (
            <button
              type="button"
              onClick={() => alAnular(asistencia)}
              aria-label={`Anular la asistencia de ${nombreDeEntrenador(asistencia.entrenador)}, ${claseEnTexto(clase)}`}
              className={ESTILO_BOTON.peligro}
            >
              Anular
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** El día de calendario anterior a `hoy` (`AAAA-MM-DD`); es texto, sin zona horaria. */
function fechaDeAyer(hoy: string): string {
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia - 1)).toISOString().slice(0, 10);
}

function Codigos({
  entrenadores,
  alCambiar,
}: {
  entrenadores: DiaDeEntrenadores['entrenadores'];
  alCambiar: (entrenador: DiaDeEntrenadores['entrenadores'][number]) => void;
}) {
  const id = useId();
  if (entrenadores.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="titulo-seccion">
        QR de los entrenadores
      </h2>
      <p className="text-sm text-pizarra">Cámbialo si se perdió o lo compartió: el anterior deja de servir.</p>
      <ul aria-label="Entrenadores activos" className="tarjeta divide-y divide-separador px-4">
        {entrenadores.map((entrenador) => (
          <li key={entrenador.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="min-w-0 break-words font-medium text-noche">{nombreDeEntrenador(entrenador)}</span>
            <button
              type="button"
              onClick={() => alCambiar(entrenador)}
              aria-label={`Cambiar su QR de ${nombreDeEntrenador(entrenador)}`}
              className={ESTILO_BOTON.secundario}
            >
              Cambiar su QR
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
