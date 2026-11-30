import type { Descuento, EstadoDescuento } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { DialogoDescuento } from './DialogoDescuento';
import { formatearValorDeDescuento } from './formato';
import { useActualizarDescuento, useDescuentos } from './hooks';

type Dialogo = { tipo: 'nuevo' } | { tipo: 'editar'; id: string };

const AVISO_SIN_COMPROBAR = 'No pudimos comprobar si los códigos cambiaron. Lo que ves puede estar desactualizado.';

const INSIGNIA_ESTADO: Record<EstadoDescuento, { color: 'verde' | 'azul' | 'ambar' | 'gris' | 'rojo'; texto: string }> =
  {
    VIGENTE: { color: 'verde', texto: 'Vigente' },
    PROGRAMADO: { color: 'azul', texto: 'Programado' },
    VENCIDO: { color: 'ambar', texto: 'Vencido' },
    AGOTADO: { color: 'rojo', texto: 'Agotado' },
    INACTIVO: { color: 'gris', texto: 'Inactivo' },
  };

/** `/panel/descuentos`: los códigos de descuento de la academia (HU-10, RN-12). Solo el administrador (sección 2.1, DR-1). */
export function PaginaDescuentos() {
  return (
    <RequierePermiso permiso="CREAR_CODIGOS_DESCUENTO">
      <ContenidoDescuentos />
    </RequierePermiso>
  );
}

function ContenidoDescuentos() {
  const consulta = useDescuentos();
  useAlPerderSesion(consulta.error);
  const verLista = useRecienPedida(consulta);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const descuentos = consulta.data?.descuentos;
  const editado = dialogo?.tipo === 'editar' ? descuentos?.find((descuento) => descuento.id === dialogo.id) : undefined;

  return (
    <div className="space-y-4">
      <Link to="/panel" className="inline-block text-sky-800 underline">
        ← Volver al inicio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">Códigos de descuento</h1>
        {verLista ? (
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setDialogo({ tipo: 'nuevo' });
            }}
            className={ESTILO_BOTON.primario}
          >
            Nuevo código
          </button>
        ) : null}
      </div>
      <p className="text-slate-700">
        El descuento se aplica sobre el monto de la inscripción o renovación y el total se redondea hacia arriba al sol
        entero. Nunca se cobra menos de S/ 1.00. Un cambio en un código vale solo para lo que se aplique después.
      </p>
      {aviso ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-200">
          {aviso}
        </p>
      ) : null}

      {verLista && consulta.data ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? <Alerta>{AVISO_SIN_COMPROBAR}</Alerta> : null}
          <ListaDescuentos
            descuentos={consulta.data.descuentos}
            alEditar={(descuento) => {
              setAviso(null);
              setDialogo({ tipo: 'editar', id: descuento.id });
            }}
            alCambiarEstado={(mensaje) => setAviso(mensaje)}
          />
          {consulta.data.hayMas ? (
            <p className="text-sm text-slate-700">Se muestran los 500 códigos más recientes.</p>
          ) : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar los códigos. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <p role="status" className="text-slate-700">
          Cargando códigos…
        </p>
      )}

      {dialogo?.tipo === 'nuevo' ? (
        <DialogoDescuento
          descuento={null}
          alCerrar={() => setDialogo(null)}
          alGuardar={(codigo) => {
            setAviso(`Código «${codigo}» creado.`);
            setDialogo(null);
          }}
        />
      ) : null}
      {dialogo?.tipo === 'editar' && editado ? (
        <DialogoDescuento
          key={editado.id}
          descuento={editado}
          alCerrar={() => setDialogo(null)}
          alGuardar={(codigo) => {
            setAviso(`Código «${codigo}» guardado.`);
            setDialogo(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ListaDescuentos({
  descuentos,
  alEditar,
  alCambiarEstado,
}: {
  descuentos: readonly Descuento[];
  alEditar: (descuento: Descuento) => void;
  alCambiarEstado: (mensaje: string) => void;
}) {
  if (descuentos.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-6 text-center text-slate-700 ring-1 ring-sky-100">
        Todavía no hay códigos de descuento. Crea el primero con «Nuevo código».
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {descuentos.map((descuento) => (
        <li key={descuento.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100">
          <FilaDescuento descuento={descuento} alEditar={alEditar} alCambiarEstado={alCambiarEstado} />
        </li>
      ))}
    </ul>
  );
}

function vigenciaEnTexto(descuento: Descuento): string {
  return `Del ${formatearFechaCalendario(descuento.fechaInicio)} al ${formatearFechaCalendario(descuento.fechaFin)}`;
}

function planesEnTexto(descuento: Descuento): string {
  return descuento.planes === null ? 'Todos los planes' : descuento.planes.map((plan) => plan.nombre).join(', ');
}

function FilaDescuento({
  descuento,
  alEditar,
  alCambiarEstado,
}: {
  descuento: Descuento;
  alEditar: (descuento: Descuento) => void;
  alCambiarEstado: (mensaje: string) => void;
}) {
  const estado = INSIGNIA_ESTADO[descuento.estado];
  const cambiar = useActualizarDescuento();
  useAlPerderSesion(cambiar.error);
  const alternar = () =>
    cambiar.mutate(
      { id: descuento.id, cambios: { activo: !descuento.activo } },
      {
        onSuccess: () =>
          alCambiarEstado(`Código «${descuento.codigo}» ${descuento.activo ? 'desactivado' : 'reactivado'}.`),
      },
    );
  const errorAlCambiar = cambiar.isError && !esErrorDeApi(cambiar.error, 401);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 break-all font-mono text-lg font-semibold text-slate-900">{descuento.codigo}</h2>
            <Insignia color={estado.color}>{estado.texto}</Insignia>
          </div>
          {descuento.descripcion ? <p className="break-words text-slate-800">{descuento.descripcion}</p> : null}
          <p className="text-slate-900">
            <span className="text-xl font-semibold">{formatearValorDeDescuento(descuento.tipo, descuento.valor)}</span>
            <span className="text-sm text-slate-700">
              {descuento.tipo === 'PORCENTAJE' ? ' de descuento' : ' de descuento fijo'}
            </span>
          </p>
          <p className="text-sm text-slate-700">{vigenciaEnTexto(descuento)}</p>
          <p className="text-sm text-slate-700">Planes: {planesEnTexto(descuento)}</p>
          <p className="text-sm text-slate-700">
            {descuento.usos} de {descuento.usosMaximos} usados
            {descuento.usosPorAlumno !== null
              ? ` · hasta ${descuento.usosPorAlumno} ${descuento.usosPorAlumno === 1 ? 'vez' : 'veces'} por alumno`
              : ''}
          </p>
          <p className="text-sm text-slate-700">
            {descuento.usosConfirmados} {descuento.usosConfirmados === 1 ? 'uso' : 'usos'} con pago confirmado ·
            descontado:{' '}
            <span className="whitespace-nowrap font-medium text-slate-900">
              {formatearSoles(descuento.montoDescontado)}
            </span>
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row md:shrink-0">
          <button
            type="button"
            onClick={() => alEditar(descuento)}
            aria-label={`Editar el código ${descuento.codigo}`}
            className={ESTILO_BOTON.secundario}
          >
            Editar
          </button>
          <button
            type="button"
            onClick={alternar}
            disabled={cambiar.isPending}
            aria-label={`${descuento.activo ? 'Desactivar' : 'Reactivar'} el código ${descuento.codigo}`}
            className={descuento.activo ? ESTILO_BOTON.secundario : ESTILO_BOTON.primario}
          >
            {cambiar.isPending ? 'Guardando…' : descuento.activo ? 'Desactivar' : 'Reactivar'}
          </button>
        </div>
      </div>
      {errorAlCambiar ? <Alerta>{mensajeGeneral(cambiar.error)}</Alerta> : null}
    </div>
  );
}
