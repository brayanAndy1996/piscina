import type { Multimedia } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, retrasoEscalonado } from '../../componentes/ui';
import { CargaDelProgreso } from '../evaluaciones/CargaDelProgreso';
import { useAlPerderSesion } from '../sesion/hooks';
import { DescargarTodas } from './DescargarTodas';
import { GaleriaPorMes } from './GaleriaPorMes';
import { useMisFotos } from './hooks';
import { mensajeDeMisFotos, TEXTO_AUTORIZAR_EN_RECEPCION, TEXTO_SIN_FOTOS } from './mensajes';
import { VisorDeFoto } from './VisorDeFoto';

const ESTILO_SECCION = 'space-y-4 seccion animate-entrar p-4 sm:p-6';

/**
 * «Mis fotos» del panel del alumno y del apoderado (spec 014a, criterio 29; RN-19, RN-29, D-14, DR-7): la galería por mes con el nombre de quien subió cada
 * foto y la foto completa al tocarla, también las del mes en curso. Solo lectura: sin botones de subir ni de borrar; si hace falta borrar una, se pide al
 * administrador. No pide ningún id (la API usa la sesión) y no usa el reloj del navegador. Sin autorización de uso de imagen, además, dice cómo darla.
 */
export function MisFotos({ indice = 0 }: { indice?: number }) {
  const id = useId();
  const consulta = useMisFotos();
  useAlPerderSesion(consulta.error);
  const [abierta, setAbierta] = useState<Multimedia | null>(null);
  const datos = consulta.data;

  if (!datos) {
    return (
      <CargaDelProgreso
        titulo="Mis fotos"
        cargando="tus fotos"
        error={consulta.error}
        mensaje={mensajeDeMisFotos}
        reintentar={() => void consulta.refetch()}
      />
    );
  }

  return (
    <section aria-labelledby={id} className={ESTILO_SECCION} style={retrasoEscalonado(indice)}>
      <h2 id={id} className="titulo-seccion">
        Mis fotos
      </h2>
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar tus fotos. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}
      {datos.multimedia.length === 0 ? (
        <p className="text-noche">{TEXTO_SIN_FOTOS}</p>
      ) : (
        <>
          <DescargarTodas fotos={datos.multimedia} />
          <GaleriaPorMes fotos={datos.multimedia} origen="propio" mostrarAutor alAbrir={setAbierta} />
        </>
      )}
      {datos.consentimientoImagen ? null : <Aviso>{TEXTO_AUTORIZAR_EN_RECEPCION}</Aviso>}
      {abierta ? <VisorDeFoto foto={abierta} origen="propio" alCerrar={() => setAbierta(null)} /> : null}
    </section>
  );
}
