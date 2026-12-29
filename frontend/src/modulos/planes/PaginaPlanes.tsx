import {
  type Bloque,
  BLOQUES,
  horaFinDe,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type EstadoPlan,
  type Plan,
} from '@aquagestion/contratos';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { AvisoSinCupos } from '../configuracion/AvisoSinCupos';
import { DialogoEliminarPlan } from './DialogoEliminarPlan';
import { FormularioPlan } from './FormularioPlan';
import { usePlanes } from './hooks';

type Dialogo = { tipo: 'nuevo' } | { tipo: 'editar'; id: string } | { tipo: 'eliminar'; plan: Plan };

const AVISO_SIN_COMPROBAR = 'No pudimos comprobar si los planes cambiaron. Lo que ves puede estar desactualizado.';

const INSIGNIA_ESTADO: Record<EstadoPlan, { color: 'verde' | 'azul' | 'ambar' | 'gris'; texto: string }> = {
  VIGENTE: { color: 'verde', texto: 'Vigente' },
  PROGRAMADO: { color: 'azul', texto: 'Programado' },
  VENCIDO: { color: 'ambar', texto: 'Vencido' },
  INACTIVO: { color: 'gris', texto: 'Inactivo' },
};

/** `/panel/planes`: los planes que vende la academia (HU-19, RN-07). Solo el administrador (sección 2.1). */
export function PaginaPlanes() {
  return (
    <RequierePermiso permiso="CONFIGURAR_PLANES_HORARIOS_AFORO">
      <ContenidoPlanes />
    </RequierePermiso>
  );
}

function ContenidoPlanes() {
  const consulta = usePlanes();
  useAlPerderSesion(consulta.error);
  const verLista = useRecienPedida(consulta);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  // Lo que se acaba de hacer con un plan («creado», «eliminado»…), para decirlo arriba de la lista.
  const [hecho, setHecho] = useState<string | null>(null);
  const avisoDeHecho = useRef<HTMLParagraphElement>(null);
  const enfocarAviso = useRef(false);
  // Al eliminar o desactivar desde la ventana, el botón que la abrió puede ya no estar: el foco va al aviso.
  useEffect(() => {
    if (!enfocarAviso.current) return;
    enfocarAviso.current = false;
    avisoDeHecho.current?.focus();
  }, [hecho]);
  const planes = consulta.data;
  // El plan que se edita es siempre el último que llegó: el formulario decide qué hacer con una base nueva (criterio 27 de 003).
  const planEditado = dialogo?.tipo === 'editar' ? planes?.find((plan) => plan.id === dialogo.id) : undefined;

  const terminarEliminacion = (texto: string) => {
    enfocarAviso.current = true;
    setHecho(texto);
    setDialogo(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Planes</h1>
        {verLista ? (
          <button
            type="button"
            onClick={() => {
              setHecho(null);
              setDialogo({ tipo: 'nuevo' });
            }}
            className={ESTILO_BOTON.primario}
          >
            Nuevo plan
          </button>
        ) : null}
      </div>
      <p className="text-pizarra">
        Los precios ya incluyen IGV. Un cambio de precio vale solo para las inscripciones y renovaciones nuevas: no
        cambia lo que ya se cobró.
      </p>
      <AvisoSinCupos />
      {hecho ? (
        <p
          ref={avisoDeHecho}
          role="status"
          tabIndex={-1}
          className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium break-words text-exito"
        >
          {hecho}
        </p>
      ) : null}

      {verLista && planes ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? <Alerta>{AVISO_SIN_COMPROBAR}</Alerta> : null}
          <ListaPlanes
            planes={planes}
            alEditar={(plan) => setDialogo({ tipo: 'editar', id: plan.id })}
            alEliminar={(plan) => {
              setHecho(null);
              setDialogo({ tipo: 'eliminar', plan });
            }}
          />
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar los planes. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando planes…" />
      )}

      {dialogo?.tipo === 'nuevo' ? (
        <FormularioPlan
          plan={null}
          alCerrar={() => setDialogo(null)}
          alCrear={(nuevo) => {
            setHecho(`Plan «${nuevo.nombre}» creado.`);
            setDialogo(null);
          }}
        />
      ) : null}
      {dialogo?.tipo === 'editar' && planEditado ? (
        <FormularioPlan key={planEditado.id} plan={planEditado} alCerrar={() => setDialogo(null)} />
      ) : null}
      {dialogo?.tipo === 'eliminar' ? (
        <DialogoEliminarPlan plan={dialogo.plan} alCerrar={() => setDialogo(null)} alTerminar={terminarEliminacion} />
      ) : null}
    </div>
  );
}

interface AccionesDePlan {
  alEditar: (plan: Plan) => void;
  alEliminar: (plan: Plan) => void;
}

function ListaPlanes({ planes, ...acciones }: { planes: readonly Plan[] } & AccionesDePlan) {
  if (planes.length === 0) {
    return (
      <p className="tarjeta p-6 text-center text-pizarra">Todavía no hay planes. Crea el primero con «Nuevo plan».</p>
    );
  }
  return (
    <ul className="space-y-3">
      {planes.map((plan, indice) => (
        <li key={plan.id} className="tarjeta animate-entrar p-4" style={retrasoEscalonado(indice)}>
          <FilaPlan plan={plan} {...acciones} />
        </li>
      ))}
    </ul>
  );
}

function franjasEnTexto(franjas: readonly Bloque[]): string {
  if (franjas.length === BLOQUES.length)
    return `Todas las franjas (${BLOQUES[0]} a ${horaFinDe(BLOQUES[BLOQUES.length - 1] ?? '20:00')})`;
  return franjas.map((franja) => `${franja} a ${horaFinDe(franja)}`).join(', ');
}

function vigenciaEnTexto(plan: Plan): string {
  const { vigenciaInicio: inicio, vigenciaFin: fin } = plan;
  if (inicio && fin) return `Del ${formatearFechaCalendario(inicio)} al ${formatearFechaCalendario(fin)}`;
  if (inicio) return `Desde el ${formatearFechaCalendario(inicio)}, sin fecha de fin`;
  if (fin) return `Hasta el ${formatearFechaCalendario(fin)}`;
  return 'Sin fechas de vigencia';
}

function FilaPlan({ plan, alEditar, alEliminar }: { plan: Plan } & AccionesDePlan) {
  const estado = INSIGNIA_ESTADO[plan.estado];
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="titulo-tarjeta min-w-0 break-words">{plan.nombre}</h2>
          <Insignia color={estado.color}>{estado.texto}</Insignia>
        </div>
        <p className="text-noche">
          <span className="text-xl font-semibold tabular-nums">{formatearSoles(plan.precio)}</span>
          <span className="text-sm text-pizarra"> · IGV incluido</span>
        </p>
        <p className="text-sm text-pizarra">
          {plan.vecesPorSemana} {plan.vecesPorSemana === 1 ? 'vez' : 'veces'} por semana · {plan.clasesPorMes}{' '}
          {plan.clasesPorMes === 1 ? 'clase' : 'clases'} al mes · {plan.duracionMinutos} min
        </p>
        <p className="text-sm text-pizarra">Días: {plan.diasPermitidos.map((dia) => NOMBRE_DIA[dia]).join(', ')}</p>
        <p className="text-sm text-pizarra">Franjas: {franjasEnTexto(plan.franjasPermitidas)}</p>
        <p className="text-sm text-pizarra">
          Niveles: {plan.nivelesAplicables.map((nivel) => NOMBRE_NIVEL[nivel]).join(', ')}
        </p>
        <p className="text-sm text-pizarra">{vigenciaEnTexto(plan)}</p>
      </div>
      <div className="flex flex-wrap gap-3 md:shrink-0">
        <button
          type="button"
          onClick={() => alEditar(plan)}
          aria-label={`Editar el plan ${plan.nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Editar
        </button>
        <button
          type="button"
          onClick={() => alEliminar(plan)}
          aria-label={`Eliminar el plan ${plan.nombre}`}
          className={ESTILO_BOTON.peligro}
        >
          Eliminar
        </button>
      </div>
    </div>
  );
}
