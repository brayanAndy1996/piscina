import { useState } from 'react';
import { useAlumnoDelPago, useCuentaDelAlumno } from './hooks';
import { ReactivarCuenta } from './ReactivarCuenta';

/** El pago ya quedó hecho; solo no se sabe si la cuenta sigue bloqueada. */
function CuentaSinConsultar() {
  return (
    <p className="text-sm text-pizarra">No pudimos consultar si su cuenta está bloqueada. Revísala en su ficha.</p>
  );
}

/**
 * Al terminar «Renovar» o al aprobar un pago de una cuenta bloqueada (043a, criterio 20 b): pagar no la reactiva, así que se avisa y, si ya se
 * puede, se ofrece «Reactivar cuenta». Con la cuenta abierta no muestra nada.
 */
export function CuentaTrasElPago({ alumnoId, enRevision = false }: { alumnoId: string; enRevision?: boolean }) {
  const consulta = useCuentaDelAlumno(alumnoId);
  // Lo que se leyó antes del pago no sirve: se espera la respuesta pedida al mostrar el resultado.
  const cuenta = consulta.isFetchedAfterMount ? consulta.data : undefined;
  // Una vez vista bloqueada se sigue mostrando, para que el resultado de reactivar no desaparezca cuando la cuenta vuelve a estar abierta.
  const [vistaBloqueada, setVistaBloqueada] = useState(false);
  if (cuenta?.estado === 'BLOQUEADA' && !vistaBloqueada) setVistaBloqueada(true);
  if (!vistaBloqueada && consulta.isError) return <CuentaSinConsultar />;
  if (!vistaBloqueada || !cuenta) return null;
  const bloqueada = cuenta.estado === 'BLOQUEADA';

  // Ya reactivada queda solo el resultado, sin el recuadro de atención; el elemento es el mismo para no perder ese resultado.
  return (
    <section
      aria-label="Cuenta del alumno"
      className={bloqueada ? 'space-y-2 rounded-tarjeta border border-atencion/30 bg-atencion-fondo p-4' : undefined}
    >
      {bloqueada ? (
        <p className="text-sm font-semibold text-atencion">
          {cuenta.puedeReactivar
            ? 'Su cuenta sigue bloqueada: pagar no la reactiva sola.'
            : enRevision
              ? 'Su cuenta sigue bloqueada: se podrá reactivar cuando se apruebe el comprobante.'
              : 'Su cuenta sigue bloqueada y todavía no se puede reactivar.'}
        </p>
      ) : null}
      <ReactivarCuenta alumnoId={alumnoId} puedeReactivar={cuenta.puedeReactivar} />
    </section>
  );
}

/** Lo mismo al aprobar un pago de la bandeja, que no lleva el id del alumno. */
export function CuentaTrasAprobar({ pagoId, dni }: { pagoId: string; dni: string }) {
  const { data: alumnoId, isError } = useAlumnoDelPago(pagoId, dni);
  if (isError || alumnoId === null) return <CuentaSinConsultar />;
  return alumnoId ? <CuentaTrasElPago alumnoId={alumnoId} /> : null;
}
