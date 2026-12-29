import { Inject, Injectable } from '@nestjs/common';
import {
  CAMPOS_DE_LA_EVALUACION,
  type GuardarEvaluacion,
  type RespuestaEvaluacion,
  respuestaEvaluacionSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoVisible } from '../alumnos';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import { mesCambio } from './errores';
import { leerEvaluacionDelEntrenador } from './lectura';
import { insertarPropuesta, leerUltimaPropuestaDelMes, reemplazarPropuesta } from './propuestas';
import { aEvaluacion, type CamposLeidos, camposDeLaEvaluacion } from './respuestas';

/** El único parcial de una `PENDIENTE` por alumno, mes y entrenador: si choca, se repite la transacción una vez y ve la que ganó. */
const RESTRICCION_UNA_PENDIENTE = 'propuestas_evaluacion_una_pendiente_key';

/**
 * El entrenador envía la evaluación del mes en curso (spec 013, criterios 7, 8, 10 y 11, con la 041a, criterios 2, 12, 13 y 16; HU-21, D-43, DT-2). No escribe en `evaluaciones`: crea
 * una versión `PENDIENTE` en `propuestas_evaluacion` para que recepción la confirme, o nada si ese contenido ya está en la pendiente (o en la confirmada, si no hay pendiente). No audita ni
 * cambia el nivel, matrículas, asistencias o pagos.
 *
 * Una sola transacción en `READ COMMITTED` con el orden de bloqueos: `bloquearActorVigente` → la fila del alumno con `FOR UPDATE` (hay dos escrituras que ordenar) → «ahora» y M →
 * `leerAlumnoVisible` (404, el de la 008) → `MES_CAMBIO` → la pendiente y la confirmada → la escritura. Las demás operaciones del alumno empiezan por su fila, así que no se forman ciclos.
 */
@Injectable()
export class EvaluacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(EvaluacionService.name);
  }

  async guardar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: GuardarEvaluacion,
    ip: string | null,
  ): Promise<RespuestaEvaluacion> {
    const actor = actorDeSesion(sesion);
    const enviar = () =>
      this.baseDatos.conAcademia(actor.academiaId, (tx) => this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip));
    try {
      return await enviar();
    } catch (error) {
      if (restriccionDeUnicidadViolada(error) !== RESTRICCION_UNA_PENDIENTE) throw error;
      return enviar();
    }
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: GuardarEvaluacion,
    ip: string | null,
  ): Promise<RespuestaEvaluacion> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. La fila del alumno con `FOR UPDATE`, antes de decidir si es visible (un id que no es UUID no se consulta: `leerAlumnoVisible` responde el mismo 404).
    if (PATRON_UUID.test(alumnoIdPedido)) {
      await tx.cliente.$queryRaw`
        SELECT 1 AS uno FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoIdPedido}::uuid
           FOR UPDATE`;
    }
    // 3. «Ahora» y M, después de los bloqueos.
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);
    // 4. El alumno visible: 404 si no.
    const alumno = await leerAlumnoVisible(tx, alumnoIdPedido);
    // 5. Solo el mes en curso (DT-4).
    const textoMes = textoDelMes(mesEnCurso);
    if (datos.mes !== textoMes) throw mesCambio(textoMes);

    const clave = { alumnoId: alumno.id, entrenadorId: actor.id, ...mesEnCurso };
    const ultima = await leerUltimaPropuestaDelMes(tx, clave);
    const pendiente = ultima?.estado === 'PENDIENTE' ? ultima : null;
    // 6. Si el mismo contenido ya está en la pendiente, o en la confirmada cuando no hay pendiente, no se escribe (un doble clic no duplica).
    if (pendiente !== null) {
      if (tienenElMismoContenido(pendiente, datos)) {
        return this.responder(textoMes, pendiente, pendiente.creadaEn, 'PENDIENTE');
      }
    } else {
      const confirmada = await leerEvaluacionDelEntrenador(tx, alumno.id, actor.id, mesEnCurso);
      if (confirmada !== null && tienenElMismoContenido(confirmada, datos)) {
        return respuestaEvaluacionSchema.parse({
          evaluacion: { ...aEvaluacion(confirmada), estado: 'CONFIRMADA' },
        });
      }
    }
    // 7. Otra versión: la pendiente queda `REEMPLAZADA` y se crea la nueva.
    if (pendiente !== null) await reemplazarPropuesta(tx, pendiente.id, ahora);
    await insertarPropuesta(tx, clave, datos, ahora);
    return this.responder(textoMes, datos, ahora, 'PENDIENTE');
  }

  private responder(mes: string, campos: CamposLeidos, escritaEn: Date, estado: 'PENDIENTE'): RespuestaEvaluacion {
    return respuestaEvaluacionSchema.parse({
      evaluacion: { mes, ...camposDeLaEvaluacion(campos), actualizadaEn: escritaEn.toISOString(), estado },
    });
  }
}

function tienenElMismoContenido(a: CamposLeidos, b: CamposLeidos): boolean {
  return CAMPOS_DE_LA_EVALUACION.every((campo) => a[campo] === b[campo]);
}
