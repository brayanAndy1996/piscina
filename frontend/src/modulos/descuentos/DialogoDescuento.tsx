import { type Descuento, normalizarCodigoDescuento } from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  CampoCasilla,
  CampoSelect,
  CampoTexto,
  ESTILO_BOTON,
  GrupoCasillas,
  Modal,
} from '../../componentes/ui';
import { campoRaiz } from '../../lib/base-de-llenado';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { usePlanes } from '../planes/hooks';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import {
  aCamposDescuento,
  camposDeDescuentoNuevo,
  type CampoDescuento,
  cambiosDeDescuento,
  type CamposDescuento,
  type ErroresDescuento,
  esCampoDescuento,
  validarCambiosDeDescuento,
  validarDescuentoNuevo,
} from './campos';
import { useActualizarDescuento, useCrearDescuento } from './hooks';

export const MENSAJE_CODIGO_EN_USO =
  'Ya hay un código con ese texto en tu academia (también cuenta entre los desactivados, y no importan mayúsculas, espacios ni guiones).';

interface Propiedades {
  /** El código que se edita, o `null` para crear uno nuevo. */
  descuento: Descuento | null;
  alCerrar: () => void;
  /** Se llama con el texto del código cuando se guardó (alta o edición). */
  alGuardar: (codigo: string, creado: boolean) => void;
}

/**
 * «Nuevo código» y «Editar» (HU-10, RN-12): el texto, la descripción, el tipo y el valor, las fechas, los usos y los planes. Muestra el texto
 * normalizado mientras se escribe, valida con los esquemas compartidos y pone junto a cada campo los errores 400 y 409 de la API. Lo que se edita
 * vale solo para lo que se aplique después: lo ya aplicado conserva su tipo y su valor (criterio 9).
 */
export function DialogoDescuento({ descuento, alCerrar, alGuardar }: Propiedades) {
  const editando = descuento !== null;
  const form = useForm<CamposDescuento>({
    defaultValues: descuento ? aCamposDescuento(descuento) : camposDeDescuentoNuevo(),
  });
  const { register, handleSubmit, setValue, setError, clearErrors, control, formState } = form;
  const valores = useWatch({ control });
  const planes = usePlanes();

  const crear = useCrearDescuento();
  const actualizar = useActualizarDescuento();
  const escritura = editando ? actualizar : crear;
  const pendiente = crear.isPending || actualizar.isPending;
  useAlPerderSesion(crear.error, actualizar.error);
  const [sinCambios, setSinCambios] = useState(false);

  const actuales: CamposDescuento = {
    ...(descuento ? aCamposDescuento(descuento) : camposDeDescuentoNuevo()),
    ...valores,
  };
  const normalizado = editando ? null : normalizarCodigoDescuento(actuales.codigo);

  const alEditar = (campo: CampoDescuento) => {
    clearErrors(campo);
    setSinCambios(false);
  };

  const ponerErrores = (errores: ErroresDescuento) => {
    for (const [campo, mensaje] of Object.entries(errores)) {
      if (esCampoDescuento(campo)) setError(campo, { message: mensaje });
    }
  };

  const alFallar = (error: unknown) => {
    if (esErrorDeApi(error, 409, 'CODIGO_DESCUENTO_DUPLICADO')) {
      setError('codigo', { message: MENSAJE_CODIGO_EN_USO });
      return;
    }
    if (esErrorDeApi(error, 409, 'USOS_MENORES_QUE_LOS_USADOS')) {
      const usos = (error.detalles as { usos?: unknown } | undefined)?.usos;
      setError('usosMaximos', {
        message:
          typeof usos === 'number'
            ? `El código ya tiene ${usos} ${usos === 1 ? 'uso' : 'usos'}: los usos máximos no pueden ser menos.`
            : 'Los usos máximos no pueden ser menos que los usos actuales del código.',
      });
      return;
    }
    if (esErrorDeApi(error, 409, 'PLANES_NO_ENCONTRADOS')) {
      setError('planIds', { message: 'Alguno de los planes elegidos ya no existe. Vuelve a elegirlos.' });
      return;
    }
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      const raiz = campoRaiz(campo);
      if (esCampoDescuento(raiz)) setError(raiz, { message: mensaje });
    }
  };

  const enviar = handleSubmit((enviados) => {
    const campos: CamposDescuento = {
      ...(descuento ? aCamposDescuento(descuento) : camposDeDescuentoNuevo()),
      ...enviados,
    };
    if (descuento === null) {
      const validado = validarDescuentoNuevo(campos);
      if (!validado.correcto) return ponerErrores(validado.errores);
      crear.mutate(validado.datos, { onError: alFallar, onSuccess: () => alGuardar(validado.datos.codigo, true) });
      return;
    }
    if (Object.keys(cambiosDeDescuento(campos, descuento)).length === 0) {
      setSinCambios(true);
      return;
    }
    const validado = validarCambiosDeDescuento(campos, descuento);
    if (!validado.correcto) return ponerErrores(validado.errores);
    actualizar.mutate(
      { id: descuento.id, cambios: validado.datos },
      { onError: alFallar, onSuccess: () => alGuardar(descuento.codigo, false) },
    );
  });

  const errorGeneral =
    escritura.isError &&
    !esErrorDeApi(escritura.error, 401) &&
    !esErrorDeCambioDeSesion(escritura.error) &&
    !esErrorDeApi(escritura.error, 409, 'CODIGO_DESCUENTO_DUPLICADO') &&
    !esErrorDeApi(escritura.error, 409, 'USOS_MENORES_QUE_LOS_USADOS') &&
    !esErrorDeApi(escritura.error, 409, 'PLANES_NO_ENCONTRADOS') &&
    erroresPorCampo(escritura.error).length === 0;

  const error = (campo: CampoDescuento) => formState.errors[campo]?.message;
  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const opcionesDePlanes = (planes.data ?? []).map((plan) => ({
    valor: plan.id,
    etiqueta: plan.activo ? plan.nombre : `${plan.nombre} (inactivo)`,
  }));

  return (
    <Modal titulo={editando ? 'Editar código' : 'Nuevo código'} alCerrar={cerrar} ancho="amplio">
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-4 space-y-5">
        <fieldset disabled={pendiente} className="min-w-0 space-y-5">
          <legend className="sr-only">Datos del código de descuento</legend>
          {editando ? (
            <CampoTexto
              etiqueta="Código"
              value={descuento.codigo}
              readOnly
              ayuda="El texto de un código no se puede cambiar. Para usar otro, crea uno nuevo."
            />
          ) : (
            <CampoTexto
              etiqueta="Código"
              autoComplete="off"
              autoCapitalize="characters"
              ayuda={
                normalizado
                  ? `Se guardará como ${normalizado}.`
                  : 'De 4 a 20 letras o números, sin tildes ni símbolos. Los espacios y guiones se quitan, y las minúsculas pasan a mayúsculas.'
              }
              error={error('codigo')}
              {...register('codigo', { onChange: () => alEditar('codigo') })}
            />
          )}
          <CampoTexto
            etiqueta="Descripción (opcional)"
            autoComplete="off"
            ayuda="Una nota para ti, hasta 200 caracteres. El cliente no la ve."
            error={error('descripcion')}
            {...register('descripcion', { onChange: () => alEditar('descripcion') })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoSelect
              etiqueta="Tipo de descuento"
              error={error('tipo')}
              {...register('tipo', { onChange: () => alEditar('tipo') })}
            >
              <option value="PORCENTAJE">Porcentaje (%)</option>
              <option value="MONTO_FIJO">Monto fijo (S/)</option>
            </CampoSelect>
            <CampoTexto
              etiqueta={actuales.tipo === 'PORCENTAJE' ? 'Porcentaje' : 'Monto (S/)'}
              inputMode="decimal"
              autoComplete="off"
              ayuda={
                actuales.tipo === 'PORCENTAJE'
                  ? 'Un número entero de 1 a 99. Por ejemplo: 10.'
                  : 'Soles con IGV incluido y hasta dos decimales. Por ejemplo: 20.00. Si el descuento deja el total en cero, se cobra S/ 1.00.'
              }
              error={error('valor')}
              {...register('valor', { onChange: () => alEditar('valor') })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Vale desde"
              type="date"
              ayuda="Cuenta el día completo (hora de Lima)."
              error={error('fechaInicio')}
              {...register('fechaInicio', { onChange: () => alEditar('fechaInicio') })}
            />
            <CampoTexto
              etiqueta="Vale hasta"
              type="date"
              ayuda="Este día todavía vale."
              error={error('fechaFin')}
              {...register('fechaFin', { onChange: () => alEditar('fechaFin') })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto
              etiqueta="Usos máximos"
              inputMode="numeric"
              autoComplete="off"
              ayuda="De 1 a 10000 inscripciones o renovaciones en total."
              error={error('usosMaximos')}
              {...register('usosMaximos', { onChange: () => alEditar('usosMaximos') })}
            />
            <CampoTexto
              etiqueta="Usos por alumno (opcional)"
              inputMode="numeric"
              autoComplete="off"
              ayuda="De 1 a 100. Vacío, sin límite por alumno."
              error={error('usosPorAlumno')}
              {...register('usosPorAlumno', { onChange: () => alEditar('usosPorAlumno') })}
            />
          </div>
          <div className="space-y-2">
            <CampoCasilla
              etiqueta="Todos los planes"
              ayuda="Incluye también los planes que crees después."
              checked={actuales.todosLosPlanes}
              onChange={(evento) => {
                setValue('todosLosPlanes', evento.target.checked, { shouldDirty: true });
                alEditar('planIds');
              }}
            />
            {!actuales.todosLosPlanes ? (
              planes.isError ? (
                <Alerta>No se pudieron cargar los planes. {mensajeGeneral(planes.error)}</Alerta>
              ) : planes.isPending ? (
                <p role="status" className="text-sm text-slate-700">
                  Cargando planes…
                </p>
              ) : (
                <GrupoCasillas
                  leyenda="Planes donde vale el código"
                  error={error('planIds')}
                  opciones={opcionesDePlanes}
                  seleccionados={actuales.planIds}
                  alCambiar={(nuevos) => {
                    setValue('planIds', nuevos, { shouldDirty: true });
                    alEditar('planIds');
                  }}
                />
              )
            ) : null}
          </div>
          <CampoCasilla
            etiqueta="Código activo"
            ayuda="Un código desactivado se informa como «no existe»; lo ya aplicado no cambia."
            error={error('activo')}
            {...register('activo', { onChange: () => alEditar('activo') })}
          />
        </fieldset>

        {sinCambios ? (
          <p role="status" className="rounded-2xl bg-slate-50 p-4 text-slate-800 ring-1 ring-slate-200">
            No hay cambios que guardar.
          </p>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeGeneral(escritura.error)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Cancelar
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear código'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
