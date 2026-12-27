import {
  CODIGOS_RECHAZO_ASISTENCIA,
  type AlumnoDeAsistencia,
  type ClasesDeAsistencia,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type RecuperablesDelEscaneo,
} from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../componentes/ui';
import type { RespuestaDeMarcado } from './hooks';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { formatearMes } from '../../lib/fechas';
import { diaYMesCorto, recuperacionEnTexto } from '../cierres/etiquetas';
import { MarcaFueraDeHorario } from './fuera-de-horario/MarcaFueraDeHorario';
import { type ColorDeResultado, MarcoDeResultado } from './MarcoDeResultado';
import { numeroDeRespuesta } from './numero-de-respuesta';
import { detalleDeRechazo, ETIQUETA_ESTADO_LLEGADA, MOTIVO_DE_RECHAZO } from './mensajes';

/**
 * El resultado de marcar (HU-14, criterio 19): verde si quedó registrada, rojo si el alumno no puede ingresar y amarillo si está fuera de su
 * horario o ya marcó hoy. El color nunca va solo: cada uno lleva su título y su motivo escritos. La foto, el nombre y las clases salen de la
 * respuesta; aquí no se calcula nada del negocio.
 */
export function ResultadoAsistencia({
  respuesta,
  acciones,
}: {
  respuesta: RespuestaDeMarcado;
  /** Lo que se ofrece debajo del motivo de un rechazo, como «Ver alumno» (043b). Lo pone la pantalla: esta tarjeta no depende del enrutador. */
  acciones?: ReactNode;
}) {
  const claveDelIcono = numeroDeRespuesta(respuesta);
  if (respuesta.tipo === 'REGISTRADA') {
    const { resultado } = respuesta;
    const { asistencia, alumno, clase, clases } = resultado;
    return (
      <Tarjeta color="verde" titulo="Asistencia registrada" alumno={alumno} claveDelIcono={claveDelIcono}>
        {resultado.recuperacionAgendada ? (
          <>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-medium">
              <Insignia color="azul">Recuperación</Insignia>
              <span>
                {recuperacionEnTexto({ fecha: asistencia.fecha, horaInicio: clase.horaInicio, horaFin: clase.horaFin })}
              </span>
            </p>
            <p className="text-sm">
              Recupera una clase no usada de {formatearMes(resultado.recuperacionAgendada.mesOrigen)}, que vence el{' '}
              {diaYMesCorto(resultado.recuperacionAgendada.fechaLimite)}.
            </p>
          </>
        ) : resultado.recuperacion ? (
          <>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-medium">
              <Insignia color="azul">Recuperación</Insignia>
              <span>{recuperacionEnTexto(resultado.recuperacion)}</span>
            </p>
            <p className="text-sm">
              Recupera la clase cerrada del {NOMBRE_DIA[clase.diaSemana].toLowerCase()}{' '}
              {diaYMesCorto(resultado.recuperacion.fechaCerrada)}.
            </p>
          </>
        ) : resultado.claseExtra ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-medium">
            <Insignia color="azul">Clase extra</Insignia>
            <span>
              Clase de {NOMBRE_DIA[clase.diaSemana]} de {clase.horaInicio} a {clase.horaFin}
            </span>
          </p>
        ) : (
          <p className="text-lg font-medium">
            Clase de {NOMBRE_DIA[clase.diaSemana]} de {clase.horaInicio} a {clase.horaFin}
          </p>
        )}
        {clase.id === null ? <p className="text-lg font-medium text-atencion">{SIN_ENTRENADOR}</p> : null}
        {resultado.fueraDeHorario ? <MarcaFueraDeHorario fueraDeHorario={resultado.fueraDeHorario} /> : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Insignia color={asistencia.estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar'}>
            {ETIQUETA_ESTADO_LLEGADA[asistencia.estadoLlegada]}
          </Insignia>
          <span>Llegó a las {asistencia.horaLlegada}</span>
        </p>
        {resultado.sinPago ? (
          <p className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-lg font-semibold text-atencion">
            Sin pago: {resultado.sinPago.usadas} de {resultado.sinPago.tope}. Avisa a los padres.
          </p>
        ) : null}
        {resultado.recuperacionAgendada ? (
          <p className="text-lg font-semibold">
            {clases.restantes === 1 ? 'Le queda' : 'Le quedan'} {clases.restantes} de {clases.totales}{' '}
            {clases.totales === 1 ? 'recuperable' : 'recuperables'}
          </p>
        ) : (
          <LeQuedan clases={clases} />
        )}
        {resultado.recuperables ? <Recuperables recuperables={resultado.recuperables} /> : null}
        {resultado.siguienteClase ? (
          <p className="rounded-control border border-informacion/30 bg-informacion-fondo px-3 py-2 text-lg font-semibold text-noche">
            También tiene clase de {resultado.siguienteClase.horaInicio} a {resultado.siguienteClase.horaFin}: vuelve a
            marcarla a esa hora.
          </p>
        ) : null}
        {resultado.repetida ? (
          <p className="text-sm">Esta asistencia ya estaba registrada con el mismo intento.</p>
        ) : null}
      </Tarjeta>
    );
  }

  const { codigo, rechazo } = respuesta;
  const color = CODIGOS_RECHAZO_ASISTENCIA[codigo] === 'ROJA' ? 'rojo' : 'amarillo';
  const detalle = detalleDeRechazo(codigo, rechazo, respuesta.horaLocal);
  return (
    <Tarjeta
      color={color}
      titulo={color === 'rojo' ? 'No puede ingresar' : 'Atención'}
      alumno={rechazo.alumno}
      claveDelIcono={claveDelIcono}
    >
      <p className="text-lg font-semibold">{MOTIVO_DE_RECHAZO[codigo]}</p>
      {detalle ? <p className="text-base">{detalle}</p> : null}
      {rechazo.clases ? <LeQuedan clases={rechazo.clases} /> : null}
      {rechazo.recuperables ? <Recuperables recuperables={rechazo.recuperables} /> : null}
      {acciones}
    </Tarjeta>
  );
}

function LeQuedan({ clases }: { clases: ClasesDeAsistencia }) {
  return (
    <p className="text-lg font-semibold">
      Le quedan {clases.restantes} de {clases.totales}
    </p>
  );
}

/** «Recuperables: 2, vencen el 15/11» (018a, criterio 12): las clases recuperables que tiene disponibles y cuándo vence la primera. Solo viene si tiene. */
function Recuperables({ recuperables }: { recuperables: RecuperablesDelEscaneo }) {
  return (
    <p className="text-lg font-semibold">
      Recuperables: {recuperables.disponibles}, vencen el {diaYMesCorto(recuperables.vencenEl)}
    </p>
  );
}

function Tarjeta({
  color,
  titulo,
  alumno,
  claveDelIcono,
  children,
}: {
  color: ColorDeResultado;
  titulo: string;
  alumno: AlumnoDeAsistencia;
  claveDelIcono: number;
  children: ReactNode;
}) {
  const nombre = `${alumno.nombres} ${alumno.apellidos}`;
  return (
    <MarcoDeResultado color={color} titulo={titulo} claveDelIcono={claveDelIcono}>
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
        {alumno.foto ? (
          <img
            src={alumno.foto}
            alt={`Foto de ${nombre}`}
            className="h-40 w-32 shrink-0 self-center rounded-control border border-borde-suave object-cover sm:self-start"
          />
        ) : (
          <div
            role="img"
            aria-label="Foto pendiente"
            className="flex h-40 w-32 shrink-0 items-center justify-center self-center rounded-control border border-borde-suave bg-superficie p-2 text-center text-sm font-medium text-pizarra sm:self-start"
          >
            Foto pendiente
          </div>
        )}
        <div className="min-w-0 space-y-2">
          <p className="break-words text-2xl font-semibold">{nombre}</p>
          <p className="text-lg">Nivel {NOMBRE_NIVEL[alumno.nivel]}</p>
          {children}
        </div>
      </div>
    </MarcoDeResultado>
  );
}
