import { type MiPanel, type MensualidadDelPanel, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId, type ReactNode } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Anillo, Cargando, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { formatearFechaCalendario } from '../../lib/fechas';
import { MiProgreso } from '../evaluaciones/MiProgreso';
import { MisFotos } from '../multimedia/MisFotos';
import { useAlPerderSesion } from '../sesion/hooks';
import { COLOR_ESTADO_MENSUALIDAD, ETIQUETA_ESTADO_MENSUALIDAD } from '../mensualidades/etiquetas';
import {
  TEXTO_INACTIVO,
  TEXTO_PARA_RENOVAR,
  TEXTO_SIN_MENSUALIDAD,
  TEXTO_SOLO_LECTURA,
  mensajeDelPanel,
  textoDeClase,
  textoDeClases,
  textoDeEdad,
  textoDelSiguiente,
} from './etiquetas';
import { useMiPanel } from './hooks';
import { MiAsistencia } from './MiAsistencia';
import { MisCierres } from './MisCierres';
import { MisRecuperables } from './MisRecuperables';
import { MisRecuperaciones } from './MisRecuperaciones';
import { useFocoEnLaSeccion } from './foco';
import { AvisoDeClasesPorProgramar } from './AvisoDeClasesPorProgramar';
import { TarjetaDelCarnet } from './TarjetaDelCarnet';

/** Las secciones del inicio entran escalonadas (criterio 87): el `indice` es su posición, de la que sale el retraso (hasta 6). */
function Seccion({ titulo, indice, children }: { titulo: string; indice: number; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="space-y-3 seccion animate-entrar p-4 sm:p-6"
      style={retrasoEscalonado(indice)}
    >
      <h2 id={id} className="titulo-seccion">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** «Pagado hasta» y desde cuándo vuelve a tener un mes pagado (039, criterio 46): las dos fechas las da la API. */
function PagadoHasta({ mensualidad }: { mensualidad: MiPanel['mensualidad'] }) {
  const { pagadoHasta, proximoInicio, siguiente } = mensualidad;
  // El próximo inicio que ya dice «Tu mensualidad empieza el…» no se repite.
  const proximo = proximoInicio !== null && siguiente?.desde !== proximoInicio ? proximoInicio : null;
  if (pagadoHasta === null && proximo === null) return null;
  return (
    <p className="font-medium text-noche tabular-nums">
      {pagadoHasta !== null ? `Pagado hasta el ${formatearFechaCalendario(pagadoHasta)}.` : null}{' '}
      {proximo !== null ? `Tu próximo mes pagado empieza el ${formatearFechaCalendario(proximo)}.` : null}
    </p>
  );
}

/** El plan, el horario y las clases de una mensualidad. */
function Detalle({ mensualidad }: { mensualidad: MensualidadDelPanel }) {
  return (
    <>
      <p className="titulo-tarjeta break-words">{mensualidad.plan.nombre}</p>
      <ul aria-label="Días y horas de tus clases" className="space-y-1 text-noche">
        {mensualidad.clases.map((clase) => (
          <li key={`${clase.diaSemana}-${clase.horaInicio}`}>{textoDeClase(clase)}</li>
        ))}
      </ul>
    </>
  );
}

function MiMensualidad({ panel }: { panel: MiPanel }) {
  const { alumno, mensualidad } = panel;
  const { estado, actual, siguiente } = mensualidad;

  if (alumno.estado === 'INACTIVO') {
    return <p className="text-noche">{TEXTO_INACTIVO}</p>;
  }

  if (estado !== null && actual !== null) {
    // El anillo va a la izquierda desde tablet y arriba en el celular (criterio 89); el detalle conserva su texto y su orden.
    return (
      <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-6">
        <Anillo
          valor={actual.clasesUsadas}
          total={actual.clasesTotales}
          nombre={`Usó ${actual.clasesUsadas} de ${actual.clasesTotales} clases`}
          texto={`${actual.clasesUsadas}/${actual.clasesTotales}`}
          className="size-30 justify-self-center sm:justify-self-start"
        />
        <div className="min-w-0 space-y-3">
          <p>
            <Insignia color={COLOR_ESTADO_MENSUALIDAD[estado]}>{ETIQUETA_ESTADO_MENSUALIDAD[estado]}</Insignia>
          </p>
          <Detalle mensualidad={actual} />
          <p className="text-noche">{textoDeClases(actual)}</p>
          <p className="font-medium text-noche tabular-nums">
            {estado === 'VENCIDO' ? 'Venció el' : 'Vence el'} {formatearFechaCalendario(actual.hasta)}
          </p>
          {siguiente ? <p className="text-noche">{textoDelSiguiente(siguiente.mes, siguiente.estado)}</p> : null}
          <PagadoHasta mensualidad={mensualidad} />
          {estado === 'POR_VENCER' || estado === 'VENCIDO' ? <p className="text-noche">{TEXTO_PARA_RENOVAR}</p> : null}
        </div>
      </div>
    );
  }

  if (siguiente) {
    return (
      <>
        <p className="font-medium text-noche">Tu mensualidad empieza el {formatearFechaCalendario(siguiente.desde)}.</p>
        <Detalle mensualidad={siguiente} />
        <p className="text-noche">{textoDelSiguiente(siguiente.mes, siguiente.estado)}</p>
        <PagadoHasta mensualidad={mensualidad} />
      </>
    );
  }

  return (
    <>
      <p className="text-noche">{TEXTO_SIN_MENSUALIDAD}</p>
      <PagadoHasta mensualidad={mensualidad} />
    </>
  );
}

/**
 * El panel del alumno y de su apoderado en `/panel` (spec 011, HU-06, D-08, D-14): el aviso de las clases que faltan programar (045b), sus datos, su mensualidad, sus clases recuperables (018a), su progreso (013), sus fotos (014a) y su asistencia. Solo lectura: no
 * tiene campos ni acciones de edición; la contraseña y «Mi carnet» están en el inicio. No pide ningún id (la API usa la sesión) y no usa el
 * reloj del navegador: el mes en curso y los meses salen de la API (DT-7).
 */
export function PanelDelAlumno() {
  const consulta = useMiPanel();
  useAlPerderSesion(consulta.error);
  const panel = consulta.data;
  useFocoEnLaSeccion(panel !== undefined);

  if (!panel) {
    if (consulta.isError) {
      if (esErrorDeApi(consulta.error, 401)) return null;
      return (
        <div className="space-y-3">
          <Alerta>{mensajeDelPanel(consulta.error)}</Alerta>
          {esErrorDeApi(consulta.error, 404) ? null : (
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          )}
        </div>
      );
    }
    return <Cargando texto="Cargando tu panel…" />;
  }

  const { alumno } = panel;
  return (
    <div className="space-y-6">
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar tu panel. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}

      <AvisoDeClasesPorProgramar />

      <TarjetaDelCarnet />

      <Seccion titulo="Mis datos" indice={1}>
        <p className="titulo-tarjeta break-words">
          {alumno.nombres} {alumno.apellidos}
        </p>
        <ul className="space-y-1 text-noche">
          <li className="tabular-nums">DNI: {alumno.dni}</li>
          <li>{textoDeEdad(alumno.edad)}</li>
          <li>Nivel: {NOMBRE_NIVEL[alumno.nivel]}</li>
        </ul>
      </Seccion>

      <Seccion titulo="Mi mensualidad" indice={2}>
        <MiMensualidad panel={panel} />
      </Seccion>

      <MisCierres indice={3} />

      <MisRecuperables indice={4} />

      <MisRecuperaciones indice={5} />

      <div id="mi-nivel" tabIndex={-1} className="outline-none">
        <div className="animate-entrar" style={retrasoEscalonado(5)}>
          <MiProgreso />
        </div>
      </div>

      <MisFotos indice={5} />

      <div id="mi-asistencia" tabIndex={-1} className="outline-none">
        <div className="animate-entrar" style={retrasoEscalonado(5)}>
          <MiAsistencia mesEnCurso={panel.mesEnCurso} mesesDeAsistencia={panel.mesesDeAsistencia} />
        </div>
      </div>

      <p className="text-sm text-pizarra">{TEXTO_SOLO_LECTURA}</p>
    </div>
  );
}
