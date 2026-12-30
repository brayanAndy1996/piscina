import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import { Cargando, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { QrDelCarnet } from '../carnet/QrDelCarnet';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMiQr } from './hooks';

/** La marca que, al imprimir, deja en la hoja solo el QR (ver `estilos.css`). */
const MARCA_DE_IMPRESION = 'mi-qr';

const RUTA_DE_MI_ASISTENCIA = '/panel/mi-asistencia';
const RUTA_DE_MI_CARNET = '/panel/mi-carnet-de-entrenador';

/**
 * «Mi QR» en el inicio del entrenador (spec 035a, criterio 22 c): grande, para mostrarlo en recepción o imprimirlo. El contenido solo se
 * dibuja: no se escribe como texto ni se guarda. Como el resto del inicio del entrenador, la carga y el error no llevan `role="status"` ni
 * `role="alert"` (DT-21, DT-41).
 */
export function MiQr() {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useMiQr();
  useAlPerderSesion(consulta.error);
  const imprimir = useImprimirSoloElQr();
  const datos = consulta.data;

  return (
    <section
      aria-labelledby={id}
      className="hoja-mi-qr seccion flex animate-entrar flex-col items-center gap-3 p-5 text-center sm:p-6"
      style={retrasoEscalonado(1)}
    >
      <h2 id={id} className="titulo-seccion">
        Mi QR
      </h2>
      {datos ? (
        datos.qr ? (
          <>
            <p className="text-noche print:hidden">Muéstralo en recepción cuando llegues.</p>
            <QrDelCarnet
              contenido={datos.qr.contenido}
              alt="Mi código QR de entrenador"
              mensajeDeError="No pudimos dibujar tu QR. Vuelve a abrir la página."
              className="w-64 sm:w-72"
            />
            <p className="break-words text-xl font-bold text-noche">
              {datos.entrenador.nombres} {datos.entrenador.apellidos}
            </p>
            {/* Solo en el papel: de qué academia es. */}
            <p className="hidden text-noche print:block">Entrenador · {usuario.academia.nombre}</p>
            <button type="button" onClick={imprimir} className={`${ESTILO_BOTON.secundario} print:hidden`}>
              Imprimir
            </button>
          </>
        ) : (
          <p className="text-noche">Todavía no tienes un QR. Pídelo en recepción.</p>
        )
      ) : consulta.isError ? (
        <p className="text-pizarra">No se pudo cargar tu QR.</p>
      ) : (
        <Cargando texto="Cargando tu QR…" rol={null} />
      )}
      {/* Se abren desde aquí y no desde el menú, que sigue con sus cuatro opciones (035b, criterio 29; 047a, criterio 25). */}
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <Link to={RUTA_DE_MI_CARNET} className={ESTILO_BOTON.secundario}>
          Ver mi carnet
        </Link>
        <Link to={RUTA_DE_MI_ASISTENCIA} className={ESTILO_BOTON.secundario}>
          Ver mi asistencia
        </Link>
      </div>
    </section>
  );
}

/** Imprime la página dejando solo el QR. La marca se quita al terminar de imprimir o al salir de la página. */
function useImprimirSoloElQr(): () => void {
  const quitar = useRef<(() => void) | null>(null);
  useEffect(() => () => quitar.current?.(), []);
  return () => {
    const raiz = document.documentElement;
    const limpiar = () => {
      delete raiz.dataset['imprimir'];
      window.removeEventListener('afterprint', limpiar);
    };
    quitar.current = limpiar;
    raiz.dataset['imprimir'] = MARCA_DE_IMPRESION;
    window.addEventListener('afterprint', limpiar);
    window.print();
  };
}
