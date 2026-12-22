import { GRADOS_COLEGIO, NOMBRE_GRADO_COLEGIO } from '@aquagestion/contratos';
import { CampoSelect, CampoTexto } from '../../../componentes/ui';
import { useCorreoActivo } from '../../../lib/correo';
import { type FormularioInscripcion, propiedadesDe } from './comun';

/**
 * Paso 1: los datos personales de quien se inscribe (HU-01). El correo, la dirección y el grado son opcionales (DR-5 de 005). La ayuda que
 * promete el enlace por correo solo sale con el correo activo (criterio 12 de 028, D-37): el campo se queda y se guarda para cuando se active.
 */
export function PasoDatos({ form }: { form: FormularioInscripcion }) {
  const correoActivo = useCorreoActivo();
  const fecha = propiedadesDe(form, 'alumno.fechaNacimiento');
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <CampoTexto etiqueta="Nombres" autoComplete="given-name" {...propiedadesDe(form, 'alumno.nombres')} />
        <CampoTexto etiqueta="Apellidos" autoComplete="family-name" {...propiedadesDe(form, 'alumno.apellidos')} />
        <CampoTexto
          etiqueta="DNI"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          ayuda="8 dígitos."
          {...propiedadesDe(form, 'alumno.dni')}
        />
        <CampoTexto
          etiqueta="Fecha de nacimiento"
          type="date"
          autoComplete="bday"
          {...fecha}
          onChange={(evento) => {
            void fecha.onChange(evento);
            // Si deja de ser menor, el contacto de emergencia vuelve a ser opcional (lote 037, criterio 4.7).
            form.clearErrors('fichaMedica.contactoEmergencia');
            // Quien acepta cambia con la edad (la persona o su apoderado): los consentimientos se vuelven a aceptar.
            form.setValue('consentimientos.datosPersonales', false);
            form.setValue('consentimientos.deslinde', false);
            form.setValue('consentimientos.imagen', false);
          }}
        />
        <CampoTexto
          etiqueta="Celular"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          ayuda="9 dígitos, empieza con 9."
          {...propiedadesDe(form, 'alumno.telefono')}
        />
        <CampoTexto
          etiqueta="Correo (opcional)"
          type="email"
          inputMode="email"
          autoComplete="email"
          {...(correoActivo ? { ayuda: 'Si lo escribes, ahí te llega el enlace para seguir tu solicitud.' } : {})}
          {...propiedadesDe(form, 'alumno.correo')}
        />
      </div>
      <CampoTexto
        etiqueta="Dirección (opcional)"
        autoComplete="street-address"
        {...propiedadesDe(form, 'alumno.direccion')}
      />
      <CampoSelect etiqueta="Grado de estudios (opcional)" {...propiedadesDe(form, 'alumno.gradoColegio')}>
        <option value="">Sin indicar</option>
        {GRADOS_COLEGIO.map((grado) => (
          <option key={grado} value={grado}>
            {NOMBRE_GRADO_COLEGIO[grado]}
          </option>
        ))}
      </CampoSelect>
    </div>
  );
}
