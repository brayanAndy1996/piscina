import { resumenDeHorario } from '@aquagestion/contratos';
import { useId } from 'react';
import { Link } from 'react-router';
import { Esqueleto, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useMiCarnet } from '../carnet/hooks';
import { QrDelCarnet } from '../carnet/QrDelCarnet';
import { useAlPerderSesion } from '../sesion/hooks';

/**
 * La tarjeta del carnet del inicio del alumno (spec 021c, criterio 88; PQ-C1, DT-40): el QR a 144 px, el plan, el horario y la vigencia, con el aspecto
 * de `VistaCarnet`. No muestra el nombre, la academia, el DNI ni la foto: el `h1` y «Mis datos» ya los tienen. Usa `useMiCarnet`, el mismo hook de
 * «Mi carnet». Un error o la carga no son una alerta: el error del panel es la única alerta posible arriba (criterio 88). Solo lectura (D-14).
 */
export function TarjetaDelCarnet({ indice = 0 }: { indice?: number }) {
  const id = useId();
  const consulta = useMiCarnet();
  useAlPerderSesion(consulta.error);
  const carnet = consulta.data;

  return (
    <section
      aria-labelledby={id}
      className="tarjeta destacada animate-entrar overflow-hidden"
      style={retrasoEscalonado(indice)}
    >
      <div className="bg-aqua-profundo px-4 py-3 sm:px-6">
        <h2 id={id} className="titulo-seccion text-sobre-aqua">
          Carnet digital
        </h2>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
        {carnet ? (
          <>
            {carnet.matricula ? (
              <div className="flex flex-col items-center gap-4 min-[480px]:flex-row min-[480px]:items-start">
                {carnet.qr ? (
                  <div className="shrink-0">
                    <QrDelCarnet contenido={carnet.qr.contenido} className="w-36" />
                  </div>
                ) : null}
                <div className="min-w-0 flex-1 space-y-3 self-stretch">
                  {carnet.qr ? null : (
                    <p className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-atencion">
                      QR sin generar: pide en recepción que lo generen
                    </p>
                  )}
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-pizarra">
                    <dt className="font-medium">Plan</dt>
                    <dd className="break-words text-noche">{carnet.matricula.plan}</dd>
                    <dt className="font-medium">Horario</dt>
                    <dd className="break-words text-noche">{resumenDeHorario(carnet.matricula.clases)}</dd>
                    <dt className="font-medium">Vigencia</dt>
                    <dd className="text-noche">
                      Del <span className="tabular-nums">{formatearFechaCalendario(carnet.matricula.desde)}</span> al{' '}
                      <span className="tabular-nums">{formatearFechaCalendario(carnet.matricula.hasta)}</span>{' '}
                      <span className={carnet.matricula.vigenteHoy ? 'text-exito' : 'text-atencion'}>
                        ({carnet.matricula.vigenteHoy ? 'vigente hoy' : 'no vigente hoy'})
                      </span>
                    </dd>
                  </dl>
                </div>
              </div>
            ) : (
              <>
                <p className="rounded-control bg-suave p-3 text-pizarra">Sin matrícula registrada.</p>
                {carnet.qr ? null : (
                  <p className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-atencion">
                    QR sin generar: pide en recepción que lo generen
                  </p>
                )}
              </>
            )}
          </>
        ) : consulta.isError ? (
          <p className="text-pizarra">No se pudo cargar el carnet.</p>
        ) : (
          <div>
            <div aria-hidden="true" className="flex items-start gap-4">
              <Esqueleto className="size-36 shrink-0" />
              <div className="flex-1 space-y-2">
                <Esqueleto className="h-4 w-4/5" />
                <Esqueleto className="h-4 w-3/5" />
              </div>
            </div>
            <span className="sr-only">Cargando el carnet…</span>
          </div>
        )}
        <Link to="/panel/mi-carnet" className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}>
          Ver el carnet en grande
        </Link>
      </div>
    </section>
  );
}
