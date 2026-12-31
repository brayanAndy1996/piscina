import type { AcademiaResumen } from '@aquagestion/contratos';
import { useState } from 'react';
import { DialogoAdministradores } from './DialogoAdministradores';
import { DialogoApariencia } from './DialogoApariencia';
import { DialogoReactivar, DialogoSuspender } from './DialogosAcademia';
import { DialogoEnlaces } from './DialogoEnlaces';
import { FormularioNuevaAcademia } from './FormularioNuevaAcademia';
import { formatearFecha } from '../../lib/fechas';
import {
  RUTA_INGRESAR,
  useAcademias,
  useCerrarSesion,
  useRedirigirSiNoAutenticado,
  useSesionPlataforma,
} from './hooks';
import { mensajeGeneral } from '../../lib/errores';
import { Distintivo } from '../../componentes/Distintivo';
import { Alerta, Cargando, ESTILO_BOTON, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { useNavigate } from 'react-router';

type Accion =
  | { tipo: 'nueva' }
  | { tipo: 'suspender'; academia: AcademiaResumen }
  | { tipo: 'reactivar'; academia: AcademiaResumen }
  | { tipo: 'administradores'; academia: AcademiaResumen }
  | { tipo: 'apariencia'; academia: AcademiaResumen }
  | { tipo: 'enlaces'; academia: AcademiaResumen };

/** `/plataforma/academias`: las academias de la plataforma y sus acciones (crear, suspender, reactivar, ver sus enlaces, elegir su apariencia). */
export function PaginaAcademias() {
  const navegar = useNavigate();
  const sesion = useSesionPlataforma();
  const academias = useAcademias();
  const cerrar = useCerrarSesion();
  const [accion, setAccion] = useState<Accion | null>(null);
  useRedirigirSiNoAutenticado(sesion.error, academias.error, cerrar.error);

  function cerrarSesion() {
    cerrar.mutate(undefined, { onSuccess: () => void navegar(RUTA_INGRESAR, { replace: true }) });
  }

  return (
    <div className="min-h-screen">
      <header className="bg-superficie shadow-tarjeta">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Distintivo />
            <div className="min-w-0">
              <p className="text-lg leading-tight font-bold text-noche">Mybra Tech · Plataforma</p>
              {sesion.data ? (
                <p className="truncate text-etiqueta text-pizarra">{sesion.data.superadmin.correo}</p>
              ) : null}
            </div>
          </div>
          <button type="button" onClick={cerrarSesion} disabled={cerrar.isPending} className={ESTILO_BOTON.secundario}>
            {cerrar.isPending ? 'Cerrando…' : 'Cerrar sesión'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="titulo-pagina">Academias</h1>
          <button type="button" onClick={() => setAccion({ tipo: 'nueva' })} className={ESTILO_BOTON.primario}>
            Nueva academia
          </button>
        </div>

        {cerrar.isError ? (
          <div className="mt-4">
            <Alerta>No se pudo cerrar la sesión. {mensajeGeneral(cerrar.error)}</Alerta>
          </div>
        ) : null}

        <div className="mt-4">
          <ListaAcademias
            consulta={academias}
            alSuspender={(academia) => setAccion({ tipo: 'suspender', academia })}
            alReactivar={(academia) => setAccion({ tipo: 'reactivar', academia })}
            alAdministradores={(academia) => setAccion({ tipo: 'administradores', academia })}
            alEnlaces={(academia) => setAccion({ tipo: 'enlaces', academia })}
            alApariencia={(academia) => setAccion({ tipo: 'apariencia', academia })}
          />
        </div>
      </main>

      {accion?.tipo === 'nueva' ? (
        <FormularioNuevaAcademia
          alCerrar={() => setAccion(null)}
          alCrear={(academia) => setAccion({ tipo: 'enlaces', academia })}
        />
      ) : null}
      {accion?.tipo === 'enlaces' ? (
        <DialogoEnlaces academia={accion.academia} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'suspender' ? (
        <DialogoSuspender academia={accion.academia} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'reactivar' ? (
        <DialogoReactivar academia={accion.academia} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'administradores' ? (
        <DialogoAdministradores academia={accion.academia} alCerrar={() => setAccion(null)} />
      ) : null}
      {accion?.tipo === 'apariencia' ? (
        <DialogoApariencia academia={accion.academia} alCerrar={() => setAccion(null)} />
      ) : null}
    </div>
  );
}

interface PropiedadesLista {
  consulta: ReturnType<typeof useAcademias>;
  alSuspender: (academia: AcademiaResumen) => void;
  alReactivar: (academia: AcademiaResumen) => void;
  alAdministradores: (academia: AcademiaResumen) => void;
  alEnlaces: (academia: AcademiaResumen) => void;
  alApariencia: (academia: AcademiaResumen) => void;
}

function ListaAcademias({
  consulta,
  alSuspender,
  alReactivar,
  alAdministradores,
  alEnlaces,
  alApariencia,
}: PropiedadesLista) {
  if (consulta.isPending) {
    return <Cargando texto="Cargando academias…" textoVisible />;
  }
  if (consulta.isError) {
    return (
      <div className="space-y-3">
        <Alerta>No se pudieron cargar las academias. {mensajeGeneral(consulta.error)}</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Reintentar
        </button>
      </div>
    );
  }
  if (consulta.data.length === 0) {
    return (
      <p className="tarjeta p-6 text-center text-pizarra">
        Todavía no hay academias. Crea la primera con «Nueva academia».
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {consulta.data.map((academia, posicion) => (
        <li key={academia.id} className="tarjeta animate-entrar p-4" style={retrasoEscalonado(posicion)}>
          <FilaAcademia
            academia={academia}
            alSuspender={alSuspender}
            alReactivar={alReactivar}
            alAdministradores={alAdministradores}
            alEnlaces={alEnlaces}
            alApariencia={alApariencia}
          />
        </li>
      ))}
    </ul>
  );
}

interface PropiedadesFila {
  academia: AcademiaResumen;
  alSuspender: (academia: AcademiaResumen) => void;
  alReactivar: (academia: AcademiaResumen) => void;
  alAdministradores: (academia: AcademiaResumen) => void;
  alEnlaces: (academia: AcademiaResumen) => void;
  alApariencia: (academia: AcademiaResumen) => void;
}

function FilaAcademia({
  academia,
  alSuspender,
  alReactivar,
  alAdministradores,
  alEnlaces,
  alApariencia,
}: PropiedadesFila) {
  const suspendida = academia.estado === 'SUSPENDIDA';
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="titulo-tarjeta min-w-0 break-words">{academia.nombre}</h2>
          <Insignia color={suspendida ? 'ambar' : 'verde'}>{suspendida ? 'Suspendida' : 'Activa'}</Insignia>
        </div>
        <p className="mt-1 text-sm break-words text-pizarra">
          <span className="font-mono break-all">{academia.nombreCorto}</span>
          <span aria-hidden="true"> · </span>
          <span>Creada el {formatearFecha(academia.creadaEn)}</span>
        </p>
        {suspendida ? (
          <p className="mt-1 text-sm break-words text-atencion">
            {academia.suspendidaEn ? `Suspendida el ${formatearFecha(academia.suspendidaEn)}. ` : null}
            {academia.motivoSuspension ? `Motivo: ${academia.motivoSuspension}` : null}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <button
          type="button"
          onClick={() => alAdministradores(academia)}
          aria-label={`Administradores de ${academia.nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Administradores
        </button>
        {/* Una academia suspendida no admite ver ni cambiar su apariencia (048, DR-5). */}
        {suspendida ? null : (
          <button
            type="button"
            onClick={() => alApariencia(academia)}
            aria-label={`Apariencia de ${academia.nombre}`}
            className={ESTILO_BOTON.secundario}
          >
            Apariencia
          </button>
        )}
        <button
          type="button"
          onClick={() => alEnlaces(academia)}
          aria-label={`Enlaces de ${academia.nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Enlaces
        </button>
        {suspendida ? (
          <button
            type="button"
            onClick={() => alReactivar(academia)}
            aria-label={`Reactivar ${academia.nombre}`}
            className={ESTILO_BOTON.primario}
          >
            Reactivar
          </button>
        ) : (
          <button
            type="button"
            onClick={() => alSuspender(academia)}
            aria-label={`Suspender ${academia.nombre}`}
            className={ESTILO_BOTON.peligro}
          >
            Suspender
          </button>
        )}
      </div>
    </div>
  );
}
