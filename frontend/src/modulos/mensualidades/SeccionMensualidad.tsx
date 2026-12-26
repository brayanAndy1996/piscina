import { type OfertaRenovacion, puede } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import {
  formatearFechaCalendario,
  formatearMes,
  mesActualEnLima,
  mesAnterior,
  ultimoDiaDelMes,
} from '../../lib/fechas';
import { mesesSeguidos } from '../../lib/meses';
import { useAsistenciaDelMes } from '../asistencia/hooks';
import { PermisoSinPagoEnLaFicha } from '../asistencia/sin-pago/PermisoSinPagoEnLaFicha';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { CuentaEnLaFicha } from '../cuenta/CuentaEnLaFicha';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoLiberarMeses } from './DialogoLiberarMeses';
import { DialogoRenovar } from './DialogoRenovar';
import {
  COLOR_ESTADO_MENSUALIDAD,
  ETIQUETA_ESTADO_MENSUALIDAD,
  textoDeClasesPerdidas,
  textoDeClasesUsadas,
} from './etiquetas';
import { HorarioDeLasMatriculas, TextoDeClases } from './HorarioDeLasMatriculas';
import { useEstadoDeMensualidadDelAlumno, useOfertaRenovacion } from './hooks';
import { mensajeDeOferta } from './mensajes';

interface Propiedades {
  alumnoId: string;
}

/** Qué se puede renovar, en una línea: desde qué mes y hasta cuántos seguidos (039, criterio 39). */
function textoDeRenovacion({ mes, mesesPermitidos }: OfertaRenovacion): string {
  const seguidos = mesesSeguidos(mesesPermitidos, mes);
  return seguidos > 1
    ? `Se puede renovar desde ${formatearMes(mes)}, de 1 a ${seguidos} meses seguidos.`
    : `Se puede renovar ${formatearMes(mes)}.`;
}

/**
 * «Pagado hasta…» y, si hay, desde cuándo vuelve a tener meses pagados (039, criterios 46 y 51): las dos fechas las da la API.
 */
function CoberturaPagada({ pagadoHasta, proximoInicio }: Pick<OfertaRenovacion, 'pagadoHasta' | 'proximoInicio'>) {
  if (pagadoHasta === null && proximoInicio === null) return null;
  return (
    <p className="font-medium tabular-nums text-noche">
      {pagadoHasta !== null ? `Pagado hasta el ${formatearFechaCalendario(pagadoHasta)}.` : null}{' '}
      {proximoInicio !== null ? `Su próximo mes pagado empieza el ${formatearFechaCalendario(proximoInicio)}.` : null}
    </p>
  );
}

/**
 * El estado de la mensualidad del alumno (010b, criterio 31) y, de la última mensualidad cerrada, las clases que no usó (RN-23). El estado lo da
 * la API (`GET /api/mensualidades`): la web no lo calcula. Las clases perdidas son las restantes de la matrícula del mes anterior.
 */
function EstadoDeLaMensualidad({ alumnoId, oferta }: { alumnoId: string; oferta: OfertaRenovacion }) {
  const mesEnCurso = mesActualEnLima();
  const inactivo = oferta.alumno.estado === 'INACTIVO';
  // El listado no trae a un alumno inactivo: no se pide.
  const estado = useEstadoDeMensualidadDelAlumno(alumnoId, !inactivo);
  const cerrada = useAsistenciaDelMes(alumnoId, mesAnterior(mesEnCurso));
  useAlPerderSesion(estado.error);
  useAlPerderSesion(cerrada.error);
  const fila = estado.data?.fila ?? null;
  const perdidas = cerrada.data?.matricula?.clasesRestantes ?? 0;

  return (
    <div className="space-y-1">
      <p className="text-etiqueta font-semibold text-pizarra">Estado de la mensualidad</p>
      {inactivo ? (
        <p className="text-pizarra">El alumno está inactivo: no tiene estado de mensualidad.</p>
      ) : fila ? (
        <div className="space-y-1">
          <p>
            <Insignia color={COLOR_ESTADO_MENSUALIDAD[fila.estado]}>
              {ETIQUETA_ESTADO_MENSUALIDAD[fila.estado]}
            </Insignia>
          </p>
          <p className="text-noche">
            {fila.estado === 'VENCIDO' ? 'Su última mensualidad fue la de ' : 'Mensualidad de '}
            {formatearMes(fila.mensualidad.mes)} ·{' '}
            {textoDeClasesUsadas(fila.mensualidad.clasesUsadas, fila.mensualidad.clasesTotales)}.
          </p>
          {fila.siguiente ? (
            <p className="text-sm text-pizarra">
              Mes siguiente, {formatearMes(fila.siguiente.mes)}:{' '}
              {fila.siguiente.estado === 'PAGADA' ? 'pagada' : 'con el pago por verificar'}.
            </p>
          ) : null}
        </div>
      ) : estado.data && oferta.proximoInicio !== null ? (
        // Solo tiene meses pagados que aún no empiezan (043a, criterio 20 b): la fecha está en «Renovación».
        <p>
          <Insignia color="azul">Por empezar</Insignia>
        </p>
      ) : estado.data ? (
        <p className="text-pizarra">
          Sin mensualidad pagada ni por verificar en {formatearMes(mesEnCurso)} ni en{' '}
          {formatearMes(mesAnterior(mesEnCurso))}.
        </p>
      ) : estado.isError ? (
        esErrorDeApi(estado.error, 401) ? null : (
          <p className="text-pizarra">No pudimos consultar el estado de la mensualidad.</p>
        )
      ) : (
        <Cargando texto="Consultando el estado…" variante="linea" textoVisible />
      )}
      {perdidas > 0 ? (
        <p className="text-sm text-noche">
          {textoDeClasesPerdidas(perdidas)} en {formatearMes(mesAnterior(mesEnCurso))}; se perdieron al cerrar el mes.
        </p>
      ) : null}
    </div>
  );
}

/**
 * «Le quedan 9 de 12» del mes en curso, ya con lo que se descontó de las asistencias sin pago al cobrar (043b, criterios 33 y 39). Las dos cifras las da
 * la API en la asistencia del mes, la misma consulta de la sección «Asistencia»; sin mensualidad vigente ese mes no dice nada.
 */
function LeQuedanDelMes({ alumnoId, mes }: { alumnoId: string; mes: string }) {
  const consulta = useAsistenciaDelMes(alumnoId, mes);
  useAlPerderSesion(consulta.error);
  const matricula = consulta.data?.matricula;
  if (!matricula) return null;
  return (
    <p className="font-semibold tabular-nums text-noche">
      Le quedan {matricula.clasesRestantes} de {matricula.clasesTotales}
    </p>
  );
}

/**
 * La sección «Mensualidad» de `/panel/alumnos/{id}` (010a, criterio 20; 039, criterio 51): la mensualidad del mes en curso (plan y clases),
 * el estado de la cuenta con «Reactivar cuenta» (043a), «Asistir sin pago» si M no está pagado (043b), «Pagado hasta», desde qué mes se puede renovar, el botón «Renovar» y, solo para el administrador, «Liberar meses». Solo para quien puede cobrar (`REGISTRAR_INSCRIPCION_Y_COBRO`); la página decide si la muestra.
 * Todo lo que dice sale de la oferta de la API: la web no calcula montos.
 */
export function SeccionMensualidad({ alumnoId }: Propiedades) {
  const idTitulo = useId();
  const usuario = useUsuario();
  const puedeCambiarHorario = puede(usuario.rol, 'MODIFICAR_HORARIO_ALUMNO');
  const puedeLiberar = puede(usuario.rol, 'EXCEPCIONES_ADMINISTRADOR');
  const [liberando, setLiberando] = useState(false);
  const consulta = useOfertaRenovacion(alumnoId, null);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState(false);
  const oferta = consulta.data;
  const mesEnCurso = mesActualEnLima();
  const inactivo = oferta?.alumno.estado === 'INACTIVO';
  const puedeRenovar = oferta !== undefined && oferta.mesesPermitidos.length > 0 && !inactivo;
  // Con M pagado, «pagado hasta» llega al menos al fin del mes en curso; si no, termina antes (039, criterio 46).
  const mesSinPagar =
    oferta !== undefined && (oferta.pagadoHasta === null || oferta.pagadoHasta < ultimoDiaDelMes(mesEnCurso));
  // Meses pagados posteriores al mes en curso: pagado hasta después de su fin, o un mes pagado más adelante.
  const hayMesesPorLiberar =
    oferta !== undefined &&
    (oferta.proximoInicio !== null ||
      (oferta.pagadoHasta !== null && oferta.pagadoHasta > ultimoDiaDelMes(mesEnCurso)));

  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-4 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={idTitulo} className="titulo-seccion">
          Mensualidad
        </h2>
        {oferta ? (
          <button
            type="button"
            disabled={!puedeRenovar}
            onClick={() => setDialogo(true)}
            className={ESTILO_BOTON.primario}
          >
            Renovar
          </button>
        ) : null}
      </div>

      {oferta ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la mensualidad. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <div className="space-y-1">
            <p className="text-etiqueta font-semibold text-pizarra">Estado del alumno</p>
            <Insignia color={COLOR_ESTADO_ALUMNO[oferta.alumno.estado]}>
              {ETIQUETA_ESTADO_ALUMNO[oferta.alumno.estado]}
            </Insignia>
          </div>
          <CuentaEnLaFicha alumnoId={alumnoId} />
          <PermisoSinPagoEnLaFicha alumnoId={alumnoId} disponible={mesSinPagar && !inactivo} />
          <EstadoDeLaMensualidad alumnoId={alumnoId} oferta={oferta} />
          <div>
            <p className="text-etiqueta font-semibold text-pizarra">Mes en curso: {formatearMes(mesEnCurso)}</p>
            {oferta.mensualidadActual ? (
              <div className="mt-1 space-y-1">
                <p className="text-noche">
                  Mensualidad de {formatearMes(oferta.mensualidadActual.mes)} ·{' '}
                  <strong>{oferta.mensualidadActual.plan.nombre}</strong>
                </p>
                <TextoDeClases clases={oferta.mensualidadActual.clases} />
                <LeQuedanDelMes alumnoId={alumnoId} mes={mesEnCurso} />
              </div>
            ) : (
              <p className="mt-1 text-pizarra">No tiene mensualidad en {formatearMes(mesEnCurso)}.</p>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-etiqueta font-semibold text-pizarra">Renovación</p>
            <CoberturaPagada pagadoHasta={oferta.pagadoHasta} proximoInicio={oferta.proximoInicio} />
            {inactivo ? (
              <p className="text-pizarra">El alumno está inactivo y no puede renovar.</p>
            ) : oferta.mesesPermitidos.length > 0 ? (
              <p className="text-noche">{textoDeRenovacion(oferta)}</p>
            ) : (
              <p className="text-pizarra">
                No hay meses por renovar: el alumno ya tiene sus mensualidades registradas, pagadas o por verificar.
              </p>
            )}
            {puedeLiberar && hayMesesPorLiberar ? (
              <button type="button" onClick={() => setLiberando(true)} className={ESTILO_BOTON.peligro}>
                Liberar meses
              </button>
            ) : null}
          </div>
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>{mensajeDeOferta(consulta.error)}</Alerta>
            {esErrorDeApi(consulta.error, 404) || esErrorDeApi(consulta.error, 403) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando la mensualidad…" />
      )}

      {/* La lectura del horario es independiente de la oferta: si la oferta falla, el cambio de horario sigue a la vista. */}
      {puedeCambiarHorario ? <HorarioDeLasMatriculas alumnoId={alumnoId} /> : null}

      {dialogo && oferta ? (
        <DialogoRenovar alumnoId={alumnoId} ofertaInicial={oferta} alCerrar={() => setDialogo(false)} />
      ) : null}
      {liberando && oferta ? (
        <DialogoLiberarMeses
          alumnoId={alumnoId}
          nombre={`${oferta.alumno.nombres} ${oferta.alumno.apellidos}`}
          alCerrar={() => setLiberando(false)}
        />
      ) : null}
    </section>
  );
}
