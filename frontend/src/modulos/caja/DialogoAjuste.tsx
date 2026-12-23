import { type Caja, registrarAjusteSchema, type TipoMovimiento } from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoSelect, CampoTexto, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { nuevaClaveUuid } from '../../lib/uuid';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { mensajesPorCampo } from './campos';
import { useHistorialCajas, useRegistrarAjuste } from './hooks';
import { esErrorQueCambiaLaCaja, mensajeDeCaja } from './mensajes';

interface Campos {
  tipo: TipoMovimiento;
  monto: string;
  motivo: string;
  cajaCorregidaId: string;
}

interface Propiedades {
  /** La caja abierta del administrador: el ajuste entra a ella. */
  caja: Caja;
  alCerrar: () => void;
  /** Se llama con el tipo y el monto del ajuste ya registrado. */
  alRegistrar: (ajuste: { tipo: TipoMovimiento; monto: string }) => void;
  /** Un error que cambió la caja (ya se cerró, pasó la medianoche…): la página se actualiza y muestra el mensaje. */
  alFallar: (error: unknown) => void;
}

const CAMPOS = ['tipo', 'monto', 'motivo', 'cajaCorregidaId'] as const;

const OPCIONES_DE_TIPO: readonly { valor: TipoMovimiento; titulo: string; detalle: string }[] = [
  { valor: 'INGRESO', titulo: 'Entra dinero', detalle: 'Apareció efectivo que no se había registrado.' },
  { valor: 'EGRESO', titulo: 'Sale dinero', detalle: 'Faltó efectivo o se registró de más.' },
];

/**
 * Registrar un ajuste (D-39, criterios 25 a 27 de 030): solo el administrador, siempre en efectivo y sobre su caja abierta. Corrige una caja ya cerrada
 * (de los últimos 31 días) sin tocarla: el ajuste queda en la caja de hoy, con el motivo y la caja que corrige. La clave de idempotencia se genera al abrir
 * el diálogo y se conserva en los reintentos. Una caja que no vale o un efectivo que no alcanza se explican y el diálogo sigue abierto.
 */
export function DialogoAjuste({ caja, alCerrar, alRegistrar, alFallar }: Propiedades) {
  const [clave] = useState(nuevaClaveUuid);
  const form = useForm<Campos>({ defaultValues: { tipo: 'INGRESO', monto: '', motivo: '', cajaCorregidaId: '' } });
  const { register, handleSubmit, setError, clearErrors, formState } = form;
  const registrar = useRegistrarAjuste();
  useAlPerderSesion(registrar.error);
  // Las cajas de los últimos 31 días (el rango por defecto de la API): de ahí se eligen las cerradas.
  const historial = useHistorialCajas({});
  const cerradas = (historial.data?.cajas ?? []).filter((candidata) => candidata.estado === 'CERRADA');
  const pendiente = registrar.isPending;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const enviar = handleSubmit(async (campos) => {
    const validado = registrarAjusteSchema.safeParse({
      claveIdempotencia: clave,
      tipo: campos.tipo,
      monto: campos.monto.trim(),
      motivo: campos.motivo,
      cajaCorregidaId: campos.cajaCorregidaId,
    });
    if (!validado.success) {
      const mensajes = mensajesPorCampo(validado.error);
      for (const campo of CAMPOS) {
        const mensaje = mensajes[campo];
        if (!mensaje) continue;
        setError(campo, {
          message:
            campo === 'cajaCorregidaId' && campos.cajaCorregidaId === '' ? 'Elige la caja que corriges.' : mensaje,
        });
      }
      return;
    }
    // `mutateAsync` y no los callbacks de `mutate`: con el ajuste hecho, la página cierra este diálogo y esos callbacks no se llamarían.
    try {
      const respuesta = await registrar.mutateAsync({ cajaId: caja.id, datos: validado.data });
      alRegistrar({ tipo: respuesta.movimiento.tipo, monto: respuesta.movimiento.monto });
    } catch (falla) {
      if (esErrorQueCambiaLaCaja(falla)) {
        alFallar(falla);
        return;
      }
      if (esErrorDeApi(falla, 409, 'CAJA_CORREGIDA_NO_VALIDA')) {
        // La lista pudo quedar vieja (otra persona la abrió o la cerró): se vuelve a pedir y se elige de nuevo.
        void historial.refetch();
        return;
      }
      for (const { campo, mensaje } of erroresPorCampo(falla)) {
        const propio = CAMPOS.find((nombre) => nombre === campo);
        if (propio) setError(propio, { message: mensaje });
      }
    }
  });

  const errorGeneral =
    registrar.isError &&
    !esErrorQueCambiaLaCaja(registrar.error) &&
    !esErrorDeApi(registrar.error, 401) &&
    !esErrorDeCambioDeSesion(registrar.error) &&
    erroresPorCampo(registrar.error).length === 0;

  return (
    <Modal titulo="Registrar ajuste" alCerrar={cerrar}>
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          El ajuste corrige una caja ya cerrada sin cambiarla: queda en tu caja, siempre en efectivo, con su motivo.
          Efectivo disponible en tu caja:{' '}
          <strong className="tabular-nums text-noche">{formatearSoles(caja.resumen.esperado.efectivo)}</strong>.
        </p>
        <fieldset disabled={pendiente} className="min-w-0 space-y-3">
          <legend className="sr-only">Datos del ajuste</legend>
          <div role="radiogroup" aria-label="Qué pasó con el dinero" className="grid gap-2 sm:grid-cols-2">
            {OPCIONES_DE_TIPO.map(({ valor, titulo, detalle }) => (
              <label
                key={valor}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo has-[:disabled]:cursor-not-allowed"
              >
                <input
                  type="radio"
                  value={valor}
                  className="mt-1 size-5 shrink-0 accent-aqua-profundo"
                  {...register('tipo')}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{titulo}</span>
                  <span className="block text-sm text-pizarra">{detalle}</span>
                </span>
              </label>
            ))}
          </div>
          <CampoTexto
            etiqueta="Monto (S/)"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            ayuda="En efectivo no hay monedas de menos de S/ 0.10."
            error={formState.errors.monto?.message}
            {...register('monto', { onChange: () => clearErrors('monto') })}
          />
          {historial.isPending ? (
            <Cargando texto="Buscando las cajas cerradas…" rol={null} variante="linea" textoVisible />
          ) : historial.isError ? (
            <div className="space-y-2">
              <Alerta>No se pudieron cargar las cajas cerradas. {mensajeGeneral(historial.error)}</Alerta>
              <button type="button" onClick={() => void historial.refetch()} className={ESTILO_BOTON.secundario}>
                Reintentar
              </button>
            </div>
          ) : cerradas.length === 0 ? (
            <Aviso>No hay cajas cerradas en los últimos 31 días para corregir.</Aviso>
          ) : (
            <CampoSelect
              etiqueta="Caja que corriges"
              error={formState.errors.cajaCorregidaId?.message}
              {...register('cajaCorregidaId', { onChange: () => clearErrors('cajaCorregidaId') })}
            >
              <option value="">Elige una caja cerrada</option>
              {cerradas.map((cerrada) => (
                <option key={cerrada.id} value={cerrada.id}>
                  {formatearFechaCalendario(cerrada.fecha)} · {cerrada.abiertaPor.nombres}{' '}
                  {cerrada.abiertaPor.apellidos}
                </option>
              ))}
            </CampoSelect>
          )}
          <CampoTexto
            etiqueta="Motivo"
            autoComplete="off"
            ayuda="Qué se corrige y por qué. De 3 a 200 caracteres."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>
        {errorGeneral ? <Alerta>{mensajeDeCaja(registrar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button
            type="submit"
            disabled={pendiente || historial.isPending || cerradas.length === 0}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Registrando…' : 'Registrar ajuste'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
