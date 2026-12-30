import { Navigate, Route, Routes } from 'react-router';
import { DetalleCaja } from '../modulos/caja/DetalleCaja';
import { PaginaCarnetAlumno } from '../modulos/alumnos/PaginaCarnetAlumno';
import { PaginaEditarDatos } from '../modulos/alumnos/PaginaEditarDatos';
import { PaginaAlumnos } from '../modulos/alumnos/PaginaAlumnos';
import { PaginaAsistencia } from '../modulos/asistencia/PaginaAsistencia';
import { PaginaAuditoria } from '../modulos/auditoria/PaginaAuditoria';
import { PaginaAsistenciasSinPago } from '../modulos/asistencia/sin-pago/PaginaAsistenciasSinPago';
import { PaginaClasesPorCompletar } from '../modulos/recuperables/por-completar/PaginaClasesPorCompletar';
import { PaginaCaja } from '../modulos/caja/PaginaCaja';
import { PaginaCajasDelDia } from '../modulos/caja/PaginaCajasDelDia';
import { PaginaHistorialCajas } from '../modulos/caja/PaginaHistorialCajas';
import { PaginaCarnetsDeEntrenadores } from '../modulos/carnet/PaginaCarnetsDeEntrenadores';
import { PaginaMiCarnet } from '../modulos/carnet/PaginaMiCarnet';
import { PaginaMiCarnetEntrenador } from '../modulos/carnet/PaginaMiCarnetEntrenador';
import { DetalleCierre } from '../modulos/cierres/DetalleCierre';
import { PaginaCierres } from '../modulos/cierres/PaginaCierres';
import { PaginaClases } from '../modulos/clases/PaginaClases';
import { PaginaClasesParticulares } from '../modulos/clases-particulares/PaginaClasesParticulares';
import { PaginaConfiguracion } from '../modulos/configuracion/PaginaConfiguracion';
import { PaginaAprobaciones } from '../modulos/aprobaciones/PaginaAprobaciones';
import { PaginaEvaluacion } from '../modulos/evaluaciones/PaginaEvaluacion';
import { Inicio } from '../modulos/inicio/Inicio';
import { PaginaMensualidades } from '../modulos/mensualidades/PaginaMensualidades';
import { PaginaInscripcion } from '../modulos/inscripcion/PaginaInscripcion';
import { PaginaPanel } from '../modulos/panel/PaginaPanel';
import { PaginaFichaDelEntrenador } from '../modulos/panel-entrenador/PaginaFichaDelEntrenador';
import { PaginaMiAsistencia } from '../modulos/panel-entrenador/PaginaMiAsistencia';
import { PaginaMiHorario } from '../modulos/panel-entrenador/PaginaMiHorario';
import { PaginaMisAlumnos } from '../modulos/panel-entrenador/PaginaMisAlumnos';
import { PaginaMisPagos } from '../modulos/pagos-entrenadores/PaginaMisPagos';
import { PaginaPagosEntrenadores } from '../modulos/pagos-entrenadores/PaginaPagosEntrenadores';
import { PaginaPagos } from '../modulos/pagos/PaginaPagos';
import { PaginaTicket } from '../modulos/pagos/PaginaTicket';
import { PaginaAsistenciaDeMisClases } from '../modulos/reportes/PaginaAsistenciaDeMisClases';
import { PaginaReportes } from '../modulos/reportes/PaginaReportes';
import { PaginaPlanes } from '../modulos/planes/PaginaPlanes';
import { PaginaAcademias } from '../modulos/plataforma/PaginaAcademias';
import { PaginaIngresar } from '../modulos/plataforma/PaginaIngresar';
import { PaginaConsultaSolicitud } from '../modulos/seguimiento/PaginaConsultaSolicitud';
import { PaginaSeguimiento } from '../modulos/seguimiento/PaginaSeguimiento';
import { PaginaSolicitudes } from '../modulos/solicitudes/PaginaSolicitudes';
import { PaginaCambiarClave } from '../modulos/sesion/PaginaCambiarClave';
import { PaginaIngresarAcademia } from '../modulos/sesion/PaginaIngresarAcademia';
import { RutaConSesion } from '../modulos/sesion/RutaConSesion';
import { PaginaRestablecer } from '../modulos/usuarios/PaginaRestablecer';
import { PaginaUsuarios } from '../modulos/usuarios/PaginaUsuarios';
import { PaginaNoEncontrada } from './PaginaNoEncontrada';

export function Rutas() {
  return (
    <Routes>
      <Route path="/" element={<Inicio />} />
      <Route path="/plataforma" element={<Navigate to="/plataforma/academias" replace />} />
      <Route path="/plataforma/ingresar" element={<PaginaIngresar />} />
      <Route path="/plataforma/academias" element={<PaginaAcademias />} />
      <Route path="/a/:nombreCorto/ingresar" element={<PaginaIngresarAcademia />} />
      <Route path="/a/:nombreCorto/inscripcion" element={<PaginaInscripcion />} />
      <Route path="/a/:nombreCorto/solicitud" element={<PaginaConsultaSolicitud />} />
      <Route path="/a/:nombreCorto/solicitud/:token" element={<PaginaSeguimiento />} />
      <Route element={<RutaConSesion />}>
        <Route path="/cambiar-clave" element={<PaginaCambiarClave />} />
        <Route path="/panel" element={<PaginaPanel />} />
        <Route path="/panel/usuarios" element={<PaginaUsuarios />} />
        <Route path="/panel/auditoria" element={<PaginaAuditoria />} />
        <Route path="/panel/restablecer" element={<PaginaRestablecer />} />
        <Route path="/panel/configuracion" element={<PaginaConfiguracion />} />
        <Route path="/panel/planes" element={<PaginaPlanes />} />
        <Route path="/panel/cierres" element={<PaginaCierres />} />
        <Route path="/panel/cierres/:id" element={<DetalleCierre />} />
        <Route path="/panel/clases" element={<PaginaClases />} />
        <Route path="/panel/clases-particulares" element={<PaginaClasesParticulares />} />
        <Route path="/panel/solicitudes" element={<PaginaSolicitudes />} />
        <Route path="/panel/pagos" element={<PaginaPagos />} />
        <Route path="/panel/pagos/:id/ticket" element={<PaginaTicket />} />
        <Route path="/panel/pagos-entrenadores" element={<PaginaPagosEntrenadores />} />
        <Route path="/panel/mis-pagos" element={<PaginaMisPagos />} />
        <Route path="/panel/caja" element={<PaginaCaja />} />
        <Route path="/panel/cajas" element={<PaginaHistorialCajas />} />
        <Route path="/panel/cajas/dia" element={<PaginaCajasDelDia />} />
        <Route path="/panel/cajas/:id" element={<DetalleCaja />} />
        <Route path="/panel/reportes" element={<PaginaReportes />} />
        <Route path="/panel/alumnos" element={<PaginaAlumnos />} />
        <Route path="/panel/alumnos/:id" element={<PaginaCarnetAlumno />} />
        <Route path="/panel/alumnos/:id/editar" element={<PaginaEditarDatos />} />
        <Route path="/panel/mensualidades" element={<PaginaMensualidades />} />
        <Route path="/panel/asistencia" element={<PaginaAsistencia />} />
        <Route path="/panel/asistencias-sin-pago" element={<PaginaAsistenciasSinPago />} />
        <Route path="/panel/clases-por-completar" element={<PaginaClasesPorCompletar />} />
        <Route path="/panel/mi-carnet" element={<PaginaMiCarnet />} />
        <Route path="/panel/mi-carnet-de-entrenador" element={<PaginaMiCarnetEntrenador />} />
        <Route path="/panel/carnets-de-entrenadores" element={<PaginaCarnetsDeEntrenadores />} />
        <Route path="/panel/mi-horario" element={<PaginaMiHorario />} />
        <Route path="/panel/mi-asistencia" element={<PaginaMiAsistencia />} />
        <Route path="/panel/asistencia-de-mis-clases" element={<PaginaAsistenciaDeMisClases />} />
        <Route path="/panel/mis-alumnos" element={<PaginaMisAlumnos />} />
        <Route path="/panel/mis-alumnos/:id" element={<PaginaFichaDelEntrenador />} />
        <Route path="/panel/mis-alumnos/:id/evaluacion" element={<PaginaEvaluacion />} />
        <Route path="/panel/aprobaciones" element={<PaginaAprobaciones />} />
        {/* La dirección de la bandeja de la 013 (041a, criterio 33). */}
        <Route path="/panel/cambios-de-nivel" element={<Navigate to="/panel/aprobaciones" replace />} />
      </Route>
      <Route path="*" element={<PaginaNoEncontrada />} />
    </Routes>
  );
}
