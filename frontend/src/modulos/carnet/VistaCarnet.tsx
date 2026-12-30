import { type Carnet, NOMBRE_NIVEL, resumenDeHorario } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../componentes/ui';
import { formatearFechaCalendario } from '../../lib/fechas';
import { COLOR_ESTADO_ALUMNO, ETIQUETA_ESTADO_ALUMNO } from './etiquetas';
import { EncabezadoDelCarnet, FotoDelCarnet, SeccionDelQr } from './PiezasDelCarnet';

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

  return (
    <article aria-label={`Carnet de ${nombre}`} className="tarjeta destacada mx-auto w-full max-w-md overflow-hidden">
      <EncabezadoDelCarnet titulo="Carnet de alumno" academia={academia.nombre} />

      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <FotoDelCarnet foto={foto} nombre={nombre} />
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

        <SeccionDelQr qr={qr} />

        {acciones ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">{acciones}</div>
        ) : null}
      </div>
    </article>
  );
}
