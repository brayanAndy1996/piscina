import {
  type CajaHistorial,
  type FiltroHistorialCajas,
  filtroHistorialCajasSchema,
  rangoDelHistorial,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Cargando,
  CampoSelect,
  CampoTexto,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAnchoDePagina } from '../panel/ancho';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { mensajesPorCampo } from './campos';
import { etiquetaDelEstado } from './estado';
import { useHistorialCajas, useHoyEnLima } from './hooks';
import { describirCierre, sinCorte } from './montos';

/** `/panel/cajas`: el historial de cajas, con el filtro de fechas (HU-27, criterio 40). Quien tiene `VER_REPORTES_FINANCIEROS`. */
export function PaginaHistorialCajas() {
  return (
    <RequierePermiso permiso="VER_REPORTES_FINANCIEROS">
      <ContenidoDelHistorial />
    </RequierePermiso>
  );
}

interface CamposDelFiltro {
  desde: string;
  hasta: string;
}

/** Solo viajan las fechas que la persona escribió: un campo vacío deja que la API use su valor por defecto (PQ3). */
function filtroDeCampos({ desde, hasta }: CamposDelFiltro): FiltroHistorialCajas {
  const filtro: FiltroHistorialCajas = {};
  if (desde) filtro.desde = desde;
  if (hasta) filtro.hasta = hasta;
  return filtro;
}

function ContenidoDelHistorial() {
  useAnchoDePagina('amplio');
  const [filtro, setFiltro] = useState<FiltroHistorialCajas>({});
  // El filtro por persona trabaja sobre la lista ya cargada (030b, criterio 37): no pide nada a la API.
  const [personaElegida, setPersonaElegida] = useState('');
  const consulta = useHistorialCajas(filtro);
  useAlPerderSesion(consulta.error);
  const verLista = useRecienPedida(consulta);
  const hoy = useHoyEnLima();
  const form = useForm<CamposDelFiltro>({ defaultValues: { desde: '', hasta: '' } });
  const { register, handleSubmit, setError, clearErrors, formState } = form;

  const filtrar = handleSubmit((campos) => {
    const pedido = filtroDeCampos(campos);
    // Primero lo que se escribió (formato y, con las dos fechas, el rango) y después el rango que la API va a aplicar con sus valores por
    // defecto (una sola fecha puede quedar posterior a hoy o a más de 366 días): si algo no vale, se dice junto al campo y no se llama a la API.
    const escrito = filtroHistorialCajasSchema.safeParse(pedido);
    const aplicado = filtroHistorialCajasSchema.safeParse(rangoDelHistorial(pedido, hoy));
    const problema = !escrito.success ? escrito.error : !aplicado.success ? aplicado.error : null;
    if (problema) {
      const mensajes = mensajesPorCampo(problema);
      if (mensajes['desde']) setError('desde', { message: mensajes['desde'] });
      if (mensajes['hasta']) setError('hasta', { message: mensajes['hasta'] });
      return;
    }
    // Con el mismo filtro la clave de la consulta no cambia y no se volvería a pedir: "Filtrar" pide de nuevo.
    if (filtro.desde === pedido.desde && filtro.hasta === pedido.hasta) void consulta.refetch();
    else setFiltro(pedido);
  });

  const respuesta = consulta.data;
  // Una validación del servidor que la web no vio (el reloj de la PC se atrasó, por ejemplo) se muestra junto a su campo.
  const erroresDelServidor = erroresPorCampo(consulta.error).filter(
    ({ campo }) => campo === 'desde' || campo === 'hasta',
  );

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Historial de caja</h1>

      <form
        onSubmit={(evento) => void filtrar(evento)}
        noValidate
        aria-label="Filtro de fechas"
        className="seccion space-y-3 p-4 sm:p-6"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <CampoTexto
            etiqueta="Desde"
            type="date"
            error={formState.errors.desde?.message ?? erroresDelServidor.find((e) => e.campo === 'desde')?.mensaje}
            {...register('desde', { onChange: () => clearErrors('desde') })}
          />
          <CampoTexto
            etiqueta="Hasta"
            type="date"
            error={formState.errors.hasta?.message ?? erroresDelServidor.find((e) => e.campo === 'hasta')?.mensaje}
            {...register('hasta', { onChange: () => clearErrors('hasta') })}
          />
        </div>
        <p className="text-sm text-pizarra">
          Si dejas las fechas vacías, se muestran los últimos 31 días. Puedes pedir hasta 366 días.
        </p>
        <div className="flex sm:justify-end">
          <button type="submit" className={`${ESTILO_BOTON.primario} max-sm:flex-1`}>
            Filtrar
          </button>
        </div>
      </form>

      {verLista && respuesta !== undefined ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) && erroresDelServidor.length === 0 ? (
            <Alerta>No pudimos actualizar el historial. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <p role="status" className="text-noche">
            Mostrando las cajas del {formatearFechaCalendario(respuesta.desde)} al{' '}
            {formatearFechaCalendario(respuesta.hasta)}.
          </p>
          {respuesta.cajas.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">No hay cajas en estas fechas</p>
          ) : (
            <ListaFiltrada
              cajas={respuesta.cajas}
              personaElegida={personaElegida}
              alElegirPersona={setPersonaElegida}
              hoy={hoy}
            />
          )}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) || erroresDelServidor.length > 0 ? null : (
            <Alerta>No se pudo cargar el historial. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando el historial…" />
      )}
    </div>
  );
}

type PersonaDeCaja = CajaHistorial['abiertaPor'];

function nombreDe(persona: PersonaDeCaja): string {
  return `${persona.nombres} ${persona.apellidos}`;
}

/** Las personas que abrieron las cajas de la lista, sin repetir y en orden alfabético por apellidos y nombres. */
function personasDe(cajas: readonly CajaHistorial[]): PersonaDeCaja[] {
  const porId = new Map<string, PersonaDeCaja>();
  for (const { abiertaPor } of cajas) porId.set(abiertaPor.id, abiertaPor);
  return [...porId.values()].sort((a, b) =>
    `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'),
  );
}

/** La lista con su filtro por persona ("Abierta por"). Una persona que ya no está en la lista (otro rango de fechas) equivale a "Todas". */
function ListaFiltrada({
  cajas,
  personaElegida,
  alElegirPersona,
  hoy,
}: {
  cajas: readonly CajaHistorial[];
  personaElegida: string;
  alElegirPersona: (id: string) => void;
  hoy: string;
}) {
  const personas = personasDe(cajas);
  const persona = personas.find(({ id }) => id === personaElegida);
  const visibles = persona ? cajas.filter((caja) => caja.abiertaPor.id === persona.id) : cajas;
  return (
    <>
      <div className="max-w-sm">
        <CampoSelect
          etiqueta="Abierta por"
          value={persona?.id ?? ''}
          onChange={(evento) => alElegirPersona(evento.target.value)}
        >
          <option value="">Todas las personas</option>
          {personas.map((otra) => (
            <option key={otra.id} value={otra.id}>
              {nombreDe(otra)}
            </option>
          ))}
        </CampoSelect>
      </div>
      {persona ? (
        <p aria-live="polite" className="text-sm text-pizarra">
          {visibles.length === 1 ? '1 caja' : `${visibles.length} cajas`} de {nombreDe(persona)}.
        </p>
      ) : null}
      <ul aria-label="Cajas" className="grid gap-3 lg:tarjeta lg:gap-0 lg:divide-y lg:divide-separador">
        {visibles.map((caja, indice) => (
          <FilaDeCaja key={caja.id} caja={caja} hoy={hoy} indice={indice} />
        ))}
      </ul>
    </>
  );
}

function Dato({ titulo, children }: { titulo: string; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-pizarra">{titulo}</dt>
      <dd className="break-words font-semibold tabular-nums text-noche">{children}</dd>
    </div>
  );
}

/** Una caja de la lista: el enlace del título cubre toda la tarjeta, así el nombre accesible del enlace es corto. */
function FilaDeCaja({ caja, hoy, indice }: { caja: CajaHistorial; hoy: string; indice: number }) {
  const estado = etiquetaDelEstado(caja, hoy);
  const cierre = caja.ultimoCierre;
  return (
    <li
      className="relative animate-entrar p-4 max-lg:tarjeta sm:p-5 lg:px-6 lg:hover:bg-suave"
      style={retrasoEscalonado(indice)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="titulo-tarjeta">
            <Link
              to={`/panel/cajas/${encodeURIComponent(caja.id)}`}
              className="inline-flex min-h-11 items-center rounded-control tabular-nums text-noche after:absolute after:inset-0 after:content-['']"
            >
              Caja del {formatearFechaCalendario(caja.fecha)}
            </Link>
          </h2>
          <p className="break-words text-sm text-pizarra">
            Abierta por {caja.abiertaPor.nombres} {caja.abiertaPor.apellidos}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Insignia color={estado.color}>{estado.texto}</Insignia>
          {cierre?.tardio ? <Insignia color="ambar">Tardío</Insignia> : null}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Dato titulo="Monto inicial">{formatearSoles(caja.montoInicial)}</Dato>
        <Dato titulo="Ingresos en efectivo">{formatearSoles(caja.totalIngresos.efectivo)}</Dato>
        <Dato titulo="Ingresos por Yape">{formatearSoles(caja.totalIngresos.yape)}</Dato>
        <Dato titulo="Ingresos por transferencia">{formatearSoles(caja.totalIngresos.transferencia)}</Dato>
        <Dato titulo="Egresos">{formatearSoles(caja.totalEgresos.efectivo)}</Dato>
        {cierre ? (
          <>
            <Dato titulo="Efectivo contado">{formatearSoles(cierre.montoDeclarado)}</Dato>
            <Dato titulo="Yape declarado">{formatearSoles(cierre.declaradoYape)}</Dato>
            <Dato titulo="Transferencia declarada">{formatearSoles(cierre.declaradoTransferencia)}</Dato>
            <Dato titulo="Diferencia">{sinCorte(describirCierre(cierre))}</Dato>
          </>
        ) : (
          <Dato titulo="Cierre">Sin cerrar</Dato>
        )}
      </dl>
    </li>
  );
}
