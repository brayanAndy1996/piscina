import type { AcademiaResumen } from '@aquagestion/contratos';
import { BotonCopiar } from '../../componentes/BotonCopiar';
import { Aviso, ESTILO_BOTON, Modal } from '../../componentes/ui';

interface Propiedades {
  academia: AcademiaResumen;
  alCerrar: () => void;
}

/**
 * Los enlaces de ingreso e inscripción de una academia, para copiarlos o mandarlos por WhatsApp (lote 046, cambio 3). Son direcciones
 * públicas armadas con el nombre corto y el dominio actual: no se pide nada al servidor (D-29). Los mensajes nunca llevan un DNI, y
 * WhatsApp se abre sin número de destino: la persona elige a quién escribirle (D-08).
 */
export function DialogoEnlaces({ academia, alCerrar }: Propiedades) {
  const base = `${window.location.origin}/a/${academia.nombreCorto}`;
  const ingreso = `${base}/ingresar`;
  const inscripcion = `${base}/inscripcion`;
  return (
    <Modal titulo={`Enlaces de ${academia.nombre}`} alCerrar={alCerrar}>
      <div className="mt-3 space-y-3">
        {academia.estado === 'SUSPENDIDA' ? (
          <Aviso>La academia está suspendida: sus páginas no están disponibles hasta que la reactives.</Aviso>
        ) : null}
        <p className="text-pizarra">
          Antes de enviar el enlace de ingreso, comprueba que la academia tenga administrador. Si no lo tiene, créalo en
          «Administradores».
        </p>
        <Enlace
          titulo="Enlace de ingreso"
          detalle="el enlace de ingreso"
          direccion={ingreso}
          mensaje={`Hola, este es el enlace para entrar a ${academia.nombre}:\n${ingreso}\nTu usuario y tu primera contraseña son tu DNI. Al entrar por primera vez se te pedirá cambiarla.`}
        />
        <Enlace
          titulo="Enlace de inscripción"
          detalle="el enlace de inscripción"
          direccion={inscripcion}
          mensaje={`Hola, inscríbete en ${academia.nombre} desde este enlace:\n${inscripcion}`}
        />
      </div>
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
          Cerrar
        </button>
      </div>
    </Modal>
  );
}

function Enlace({
  titulo,
  detalle,
  direccion,
  mensaje,
}: {
  titulo: string;
  /** Completa el nombre accesible de «Copiar» y de «Enviar por WhatsApp», que se repiten. */
  detalle: string;
  direccion: string;
  mensaje: string;
}) {
  return (
    <section aria-label={titulo} className="hundido space-y-2 p-3">
      <h3 className="titulo-tarjeta">{titulo}</h3>
      <p className="font-mono text-sm break-all text-noche">{direccion}</p>
      <div className="flex flex-wrap items-center gap-2">
        <BotonCopiar texto={direccion} etiqueta="Copiar" detalle={detalle} />
        <a
          href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Enviar por WhatsApp ${detalle} (se abre en otra pestaña)`}
          className={`${ESTILO_BOTON.secundario} py-2 text-center`}
        >
          Enviar por WhatsApp
        </a>
      </div>
    </section>
  );
}
