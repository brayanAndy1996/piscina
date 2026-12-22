import { NOMBRE_TIPO_SANGRE, TIPOS_SANGRE } from '@aquagestion/contratos';
import { useId } from 'react';
import { useWatch } from 'react-hook-form';
import { CampoAreaTexto, CampoCasilla, CampoSelect, CampoTexto } from '../../../componentes/ui';
import { contactoDelApoderado } from '../campos';
import { type FormularioInscripcion, mensajeDeError, propiedadesDe } from './comun';

/**
 * La ficha médica (HU-01). Son datos de salud, de acceso restringido (RN-21, RNF-05). Todo es opcional (lote 037, cambio 4; D-43), salvo el contacto
 * de emergencia de un menor, que puede ser su apoderado. Si se llena uno de los dos datos del contacto, se pide el otro (lote 029, cambio 4).
 */
export function PasoFicha({ form, menor }: { form: FormularioInscripcion; menor: boolean }) {
  const apoderado = useWatch({ control: form.control, name: 'apoderado' });
  const marcada = useWatch({ control: form.control, name: 'fichaMedica.contactoEsApoderado' });
  const usaApoderado = menor && marcada;
  const delApoderado = contactoDelApoderado(apoderado);
  const datosDelApoderado = [delApoderado.nombre, delApoderado.telefono.trim()].filter(Boolean).join(', ');
  const errores = form.formState.errors;
  const errorDelContacto = mensajeDeError(errores, 'fichaMedica.contactoEmergencia');
  const idError = useId();

  /** El error del grupo (menor sin contacto) se borra al escribir en cualquiera de sus dos campos. */
  const propiedadesDelContacto = (campo: 'nombre' | 'telefono') => {
    const ruta = `fichaMedica.contactoEmergencia.${campo}` as const;
    return {
      ...form.register(ruta, {
        onChange: () => form.clearErrors(errorDelContacto ? 'fichaMedica.contactoEmergencia' : ruta),
      }),
      error: mensajeDeError(errores, ruta),
    };
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-pizarra">
        Estos datos son de salud: solo los ve el personal autorizado de la academia.{' '}
        {menor
          ? 'Todo es opcional, menos el contacto de emergencia.'
          : 'Todo es opcional: llena lo que quieras informar o salta este paso.'}
      </p>
      <CampoSelect etiqueta="Tipo de sangre (opcional)" {...propiedadesDe(form, 'fichaMedica.tipoSangre')}>
        <option value="">Sin indicar</option>
        {TIPOS_SANGRE.map((tipo) => (
          <option key={tipo} value={tipo}>
            {NOMBRE_TIPO_SANGRE[tipo]}
          </option>
        ))}
      </CampoSelect>
      <CampoAreaTexto etiqueta="Enfermedades (opcional)" {...propiedadesDe(form, 'fichaMedica.enfermedades')} />
      <CampoAreaTexto etiqueta="Alergias (opcional)" {...propiedadesDe(form, 'fichaMedica.alergias')} />
      <CampoAreaTexto etiqueta="Medicamentos (opcional)" {...propiedadesDe(form, 'fichaMedica.medicamentos')} />
      <CampoTexto etiqueta="Seguro de salud (opcional)" {...propiedadesDe(form, 'fichaMedica.seguro')} />
      <fieldset aria-describedby={errorDelContacto ? idError : undefined} className="min-w-0 space-y-4 border-0 p-0">
        <legend className="titulo-tarjeta">
          {menor ? 'Contacto de emergencia' : 'Contacto de emergencia (opcional)'}
        </legend>
        {menor ? (
          <CampoCasilla
            etiqueta={datosDelApoderado ? `Es el apoderado (${datosDelApoderado})` : 'Es el apoderado'}
            {...form.register('fichaMedica.contactoEsApoderado', {
              onChange: () => form.clearErrors('fichaMedica.contactoEmergencia'),
            })}
          />
        ) : null}
        {errorDelContacto ? (
          <p id={idError} role="alert" className="text-etiqueta font-medium text-error">
            {errorDelContacto}
          </p>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          {usaApoderado ? (
            // Con la casilla marcada se ven, sin poder editarlos, los datos que se enviarán; lo escrito antes se conserva al desmarcarla.
            <div className="contents [&_input]:bg-hundido [&_input]:text-pizarra">
              <CampoTexto
                key="nombre-del-apoderado"
                etiqueta="Nombre del contacto"
                value={delApoderado.nombre}
                disabled
                readOnly
                error={mensajeDeError(errores, 'fichaMedica.contactoEmergencia.nombre')}
              />
              <CampoTexto
                key="celular-del-apoderado"
                etiqueta="Celular del contacto"
                value={delApoderado.telefono}
                disabled
                readOnly
                error={mensajeDeError(errores, 'fichaMedica.contactoEmergencia.telefono')}
              />
            </div>
          ) : (
            <>
              <CampoTexto
                key="nombre-del-contacto"
                etiqueta="Nombre del contacto"
                autoComplete="off"
                {...propiedadesDelContacto('nombre')}
              />
              <CampoTexto
                key="celular-del-contacto"
                etiqueta="Celular del contacto"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                ayuda="9 dígitos, empieza con 9."
                {...propiedadesDelContacto('telefono')}
              />
            </>
          )}
        </div>
      </fieldset>
    </div>
  );
}
