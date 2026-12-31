import { MENSAJE_INSCRIPCIONES_CERRADAS, MENSAJE_INSCRIPCIONES_CERRADAS_RECEPCION } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { TelefonoAcademia } from '../../componentes/Telefono';
import { Aviso, ESTILO_ENLACE } from '../../componentes/ui';

/**
 * La academia no recibe personas nuevas (spec 049, criterios 22 y 23): se ve igual al abrir el formulario y al enviarlo. No lleva cifras. Al
 * público le dice cómo comunicarse; a recepción, que pida la ampliación, y le deja el camino al panel.
 */
export function InscripcionesCerradas({ telefono, esRecepcion }: { telefono: string | null; esRecepcion: boolean }) {
  return (
    <Aviso>
      <div className="space-y-1">
        <p className="text-base font-semibold">
          {esRecepcion ? MENSAJE_INSCRIPCIONES_CERRADAS_RECEPCION : MENSAJE_INSCRIPCIONES_CERRADAS}
        </p>
        {esRecepcion ? (
          <Link to="/panel" className={ESTILO_ENLACE}>
            Ir al panel
          </Link>
        ) : telefono ? (
          <TelefonoAcademia telefono={telefono} />
        ) : (
          <p>Acércate a recepción.</p>
        )}
      </div>
    </Aviso>
  );
}
