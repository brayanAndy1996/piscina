import { type Carnet, NOMBRE_NIVEL, resumenDeHorario } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { LogoDeAcademia } from '../../componentes/Distintivo';
import { Insignia } from '../../componentes/ui';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { useUsuario } from '../sesion/contexto';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from './etiquetas';
import { QrDelCarnet } from './QrDelCarnet';

interface Propiedades {
  carnet: Carnet;
  /** Los botones que le tocan a quien mira (descargar, regenerar). El carnet del alumno solo lleva la descarga. */
  acciones?: ReactNode;
}

/**
 * La tarjeta del carnet digital (HU-13, criterios 7 a 10, 19 y 20 de 008): la academia, la foto (o «Foto pendiente», D-24), el nombre, el DNI,
 * el nivel, el plan, el horario, la vigencia y el QR. La usan el panel del alumno y el del personal. Solo muestra lo que trae `carnetSchema`; el
 * texto del QR solo se usa para dibujarlo. Sin acciones de edición (D-14).
 */
export function VistaCarnet({ carnet, acciones }: Propiedades) {
  const { academia, alumno, foto, matricula, qr } = carnet;
  const nombre = `${alumno.nombres} ${alumno.apellidos}`;
  const { nombreCorto } = useUsuario().academia;

  return (
    <article aria-label={`Carnet de ${nombre}`} className="tarjeta destacada mx-auto w-full max-w-md overflow-hidden">
      <header className="flex items-center justify-center gap-3 bg-aqua-profundo px-4 py-3 text-center text-sobre-aqua">
        {/* El logo de la academia (spec 022b, criterio 32): solo cuando carga; sin logo el encabezado es el de siempre. */}
        <LogoDeAcademia nombreCorto={nombreCorto} />
        <div className="min-w-0">
          <p className="break-words text-etiqueta font-semibold uppercase tracking-wide">Carnet de alumno</p>
          <p className="titulo-tarjeta break-words text-sobre-aqua">{academia.nombre}</p>
        </div>
      </header>

      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-center gap-4">
          {foto ? (
            <img
              src={foto}
              alt={`Foto de ${nombre}`}
              className="h-28 w-24 shrink-0 rounded-control border border-borde-suave object-cover"
            />
          ) : (
            <div
              role="img"
              aria-label="Foto pendiente"
              className="flex h-28 w-24 shrink-0 items-center justify-center rounded-control bg-hundido p-2 text-center text-sm font-medium text-pizarra border border-borde-suave"
            >
              Foto pendiente
            </div>
          )}
          <div className="min-w-0 space-y-1">
            <h2 className="titulo-seccion break-words">{nombre}</h2>
            <p className="text-pizarra">
              DNI <span className="font-semibold tabular-nums text-noche">{alumno.dni}</span>
            </p>
            <p className="flex flex-wrap items-center gap-2 text-pizarra">
              <span>Nivel {NOMBRE_NIVEL[alumno.nivel]}</span>
              <Insignia color={COLOR_ESTADO_ALUMNO[alumno.estado]}>{ETIQUETA_ESTADO_ALUMNO[alumno.estado]}</Insignia>
            </p>
          </div>
        </div>

        {matricula ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-pizarra">
            <dt className="font-medium">Plan</dt>
            <dd className="break-words text-noche">{matricula.plan}</dd>
            <dt className="font-medium">Horario</dt>
            <dd className="text-noche">{resumenDeHorario(matricula.clases)}</dd>
            <dt className="font-medium">Vigencia</dt>
            <dd className="text-noche">
              Del {formatearFechaCalendario(matricula.desde)} al {formatearFechaCalendario(matricula.hasta)}{' '}
              <span className={matricula.vigenteHoy ? 'text-exito' : 'text-atencion'}>
                ({matricula.vigenteHoy ? 'vigente hoy' : 'no vigente hoy'})
              </span>
            </dd>
          </dl>
        ) : (
          <p className="rounded-control bg-suave p-3 text-pizarra">Sin matrícula registrada.</p>
        )}

        <section
          aria-label="Código QR"
          className="flex flex-col items-center gap-2 border-t border-dashed border-borde-campo pt-5"
        >
          {qr ? (
            <>
              <QrDelCarnet contenido={qr.contenido} />
              <p className="text-center text-sm text-pizarra">Muestra este QR en la entrada de la piscina.</p>
              <p className="text-center text-etiqueta text-pizarra">
                QR generado el {formatearFechaHora(qr.generadoEn)}
              </p>
            </>
          ) : (
            <p className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-center text-atencion">
              QR sin generar: pide en recepción que lo generen
            </p>
          )}
        </section>

        {acciones ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">{acciones}</div>
        ) : null}
      </div>
    </article>
  );
}
