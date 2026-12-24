import type { Clase } from '@aquagestion/contratos';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { mensajeGeneral } from '../../lib/errores';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { avisoDeClasesCreadas } from './campos';
import { FormularioClase } from './FormularioClase';
import { type AlumnosPorClase, type ClaseNueva, GrillaSemanal } from './GrillaSemanal';
import { useClasesDeLaLista } from '../alumnos/hooks';
import { SeccionAperturas } from './SeccionAperturas';
import { AvisoSinCupos } from '../configuracion/AvisoSinCupos';
import { useClases, useOcupacion } from './hooks';

type Dialogo = { tipo: 'nueva'; inicial?: ClaseNueva } | { tipo: 'editar'; id: string };

const AVISO_SIN_COMPROBAR = 'No pudimos comprobar si las clases cambiaron. Lo que ves puede estar desactualizado.';

/** `/panel/clases`: la semana de clases con su entrenador y el cupo de cada hora (HU-17; 038b, criterio 41). Solo el administrador (sección 2.1). */
export function PaginaClases() {
  return (
    <RequierePermiso permiso="CONFIGURAR_PLANES_HORARIOS_AFORO">
      <ContenidoClases />
    </RequierePermiso>
  );
}

function ContenidoClases() {
  useAnchoDePagina('amplio');
  const consulta = useClases();
  const ocupacionConsulta = useOcupacion();
  const alumnosConsulta = useClasesDeLaLista();
  useAlPerderSesion(consulta.error, ocupacionConsulta.error, alumnosConsulta.error);
  const verGrilla = useRecienPedida(consulta);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [creada, setCreada] = useState<Clase[] | null>(null);
  const clases = consulta.data;
  const ocupacion = ocupacionConsulta.data;
  // Las personas de cada clase para «Ver alumnos (N)»: informativas, sin ellas el enlace no lleva número (criterio 31).
  const alumnos = useMemo<AlumnosPorClase | undefined>(
    () =>
      alumnosConsulta.data
        ? new Map(
            alumnosConsulta.data.clases.flatMap((fila) => (fila.id === null ? [] : [[fila.id, fila.total] as const])),
          )
        : undefined,
    [alumnosConsulta.data],
  );
  // La clase que se edita es siempre la última que llegó: el formulario decide qué hacer con una base nueva (criterio 27 de 003).
  const claseEditada = dialogo?.tipo === 'editar' ? clases?.find((clase) => clase.id === dialogo.id) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Clases y horarios</h1>
        {verGrilla ? (
          <button
            type="button"
            onClick={() => {
              setCreada(null);
              setDialogo({ tipo: 'nueva' });
            }}
            className={ESTILO_BOTON.primario}
          >
            Nueva clase
          </button>
        ) : null}
      </div>
      <p className="text-pizarra">
        Las clases duran un bloque de 1 hora, de 06:00 a 21:00. Cada bloque muestra cuántos lugares de la piscina están
        ocupados frente al cupo de esa hora, que se escribe en Configuración; «Inscritos» es el mes con más inscritos de
        la clase. Toca una clase para cambiar su entrenador o su estado. Quien se inscribió a un día y hora sin clase
        sale como «Sin entrenador asignado» y se une solo cuando la creas. «Ver alumnos (N)» cuenta a las personas que
        tienen su cupo en la clase este mes, incluidas las que aún no pagan; por eso puede diferir de «Inscritos».
      </p>
      <AvisoSinCupos />
      {creada && creada.length > 0 ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {avisoDeClasesCreadas(creada)}
        </p>
      ) : null}

      {verGrilla && clases ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? <Alerta>{AVISO_SIN_COMPROBAR}</Alerta> : null}
          {clases.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">
              Todavía no hay clases. Crea la primera con «Nueva clase».
            </p>
          ) : null}
          {ocupacionConsulta.isError && !esErrorDeApi(ocupacionConsulta.error, 401) ? (
            <p className="text-sm text-atencion">
              No pudimos cargar la ocupación de cada hora. Por ahora se ven solo las clases.
            </p>
          ) : null}
          <GrillaSemanal
            clases={clases}
            ocupacion={ocupacion}
            alumnos={alumnos}
            mesEnCurso={ocupacionConsulta.data?.mes}
            alElegir={(clase) => setDialogo({ tipo: 'editar', id: clase.id })}
            alCrear={(inicial) => {
              setCreada(null);
              setDialogo({ tipo: 'nueva', inicial });
            }}
          />
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar las clases. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando clases…" />
      )}

      <SeccionAperturas />

      {dialogo?.tipo === 'nueva' ? (
        <FormularioClase
          clase={null}
          inicial={dialogo.inicial}
          alCerrar={() => setDialogo(null)}
          alCrear={(nuevas) => {
            setCreada(nuevas);
            setDialogo(null);
          }}
        />
      ) : null}
      {dialogo?.tipo === 'editar' && claseEditada ? (
        <FormularioClase key={claseEditada.id} clase={claseEditada} alCerrar={() => setDialogo(null)} />
      ) : null}
    </div>
  );
}
