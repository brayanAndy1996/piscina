import { Inject, Injectable } from '@nestjs/common';
import {
  type DatosDelAlumno,
  type DuenoDeUnDni,
  type EditarDatosAlumno,
  type RespuestaEdicionDatos,
  respuestaEdicionDatosSchema,
  textosConsentimiento,
  VERSION_CONSENTIMIENTOS,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { verificarClave } from '../../infraestructura/seguridad';
import { ipParaAuditoria } from '../auditoria';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearDnis } from '../inscripciones/bloqueo-dni';
import { solicitudInvalida, textosActualizados } from '../inscripciones/errores';
import { UsuariosService } from '../usuarios';
import {
  escribirDatos,
  guardarValores,
  quienTieneElDni,
  registrarConsentimientosDelApoderado,
} from './datos-escritura';
import { leerAlumnoGuardado, respuestaDeDatos } from './datos-lectura';
import { compararDatos, huellaDe, reglasDeHoy } from './dominio/datos-editables';
import { alumnoNoEncontrado, datosCambiaron, dniEnUsoAlEditar } from './errores';

export const ACCION_ALUMNO_DATOS_EDITADOS = 'ALUMNO_DATOS_EDITADOS';

/** Cuántas veces se repite la edición si, mientras se preparaba, cambiaron el DNI o la contraseña de la cuenta. */
const INTENTOS = 3;

/** La red de los índices únicos: con los bloqueos consultivos casi nunca se llega (criterio 17). */
const RESTRICCIONES_DE_DNI: Readonly<Record<string, DuenoDeUnDni>> = {
  alumnos_academia_id_dni_key: 'ALUMNO',
  usuarios_academia_id_dni_key: 'PERSONAL',
};

/** Lo leído sin bloquear, antes de la transacción: con esto se toman los bloqueos y se comprueba la contraseña. */
interface LecturaPrevia {
  readonly dni: string;
  readonly usuarioId: string | null;
  readonly claveHash: string | null;
}

/** Alguien se adelantó entre la lectura previa y los bloqueos: se repite todo, sin haber escrito nada. */
const REPETIR = Symbol('repetir');

/**
 * La lectura y la edición de los datos de un alumno (spec 042): `GET` y `PUT /api/alumnos/{id}/datos`. La edición es una sola transacción:
 * actor y cuenta → DNI → alumno, y de ahí las decisiones en el orden del contrato (401 → 404 → sin cambios → `DATOS_CAMBIARON` → reglas de hoy →
 * `TEXTOS_ACTUALIZADOS` → `DNI_EN_USO`). Los valores nunca van a la auditoría ni al registro: van a `cambios_datos_alumno`.
 */
@Injectable()
export class DatosAlumnoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly usuarios: UsuariosService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DatosAlumnoService.name);
  }

  /** Solo lectura, sin bloqueos y sin auditar (criterio 5). */
  async leer(academiaId: string, alumnoId: string): Promise<DatosDelAlumno> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const hoy = hoyEnLima(this.reloj.ahora());
    const guardado = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => leerAlumnoGuardado(tx, alumnoId, { bloquear: false }),
      { aislamiento: 'RepeatableRead' },
    );
    if (guardado === null) throw alumnoNoEncontrado();
    return respuestaDeDatos(guardado, hoy);
  }

  async editar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: EditarDatosAlumno,
    ip: string | null,
  ): Promise<RespuestaEdicionDatos> {
    const academiaId = sesion.usuario.academiaId;
    const alumnoId = PATRON_UUID.test(alumnoIdPedido) ? alumnoIdPedido.toLowerCase() : null;
    for (let intento = 0; intento < INTENTOS; intento++) {
      const previa = alumnoId === null ? null : await this.leerPrevia(academiaId, alumnoId);
      // El hash tarda decenas de milisegundos: se comprueba fuera de la transacción, y solo si el DNI va a cambiar (criterio 15).
      const claveEsElDni =
        previa?.claveHash != null && previa.dni !== datos.alumno.dni
          ? await verificarClave(previa.claveHash, datos.alumno.dni)
          : false;
      let resultado: RespuestaEdicionDatos | typeof REPETIR;
      try {
        resultado = await this.baseDatos.conAcademia(academiaId, (tx) =>
          this.editarEnTransaccion(tx, { sesion, alumnoId, datos, ip, previa, claveEsElDni }),
        );
      } catch (error) {
        const en = RESTRICCIONES_DE_DNI[restriccionDeUnicidadViolada(error) ?? ''];
        throw en === undefined ? error : dniEnUsoAlEditar(en);
      }
      if (resultado !== REPETIR) return resultado;
    }
    throw datosCambiaron();
  }

  private leerPrevia(academiaId: string, alumnoId: string): Promise<LecturaPrevia | null> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<{ dni: string; usuario_id: string | null; clave_hash: string | null }[]>`
        SELECT a.dni, a.usuario_id::text AS usuario_id, u.clave_hash
          FROM alumnos a
          LEFT JOIN usuarios u ON u.academia_id = a.academia_id AND u.id = a.usuario_id
         WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${alumnoId}::uuid AND a.estado <> 'CLIENTE'::estado_alumno`;
      const fila = filas[0];
      return fila ? { dni: fila.dni, usuarioId: fila.usuario_id, claveHash: fila.clave_hash } : null;
    });
  }

  private async editarEnTransaccion(
    tx: TransaccionAcademia,
    contexto: {
      sesion: SesionVerificada;
      alumnoId: string | null;
      datos: EditarDatosAlumno;
      ip: string | null;
      previa: LecturaPrevia | null;
      claveEsElDni: boolean;
    },
  ): Promise<RespuestaEdicionDatos | typeof REPETIR> {
    const { sesion, alumnoId, datos, ip, previa, claveEsElDni } = contexto;
    const actor = actorDeSesion(sesion);
    // 1. Quien pide y la cuenta del alumno, en una sentencia y por `id` (401 antes que cualquier 404 o 409). Va también sin cambio de DNI, para
    //    que el orden de bloqueos sea uno solo.
    await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: previa?.usuarioId ?? undefined, registro: this.registro, ip },
    );
    if (alumnoId === null) throw alumnoNoEncontrado();
    // 2. El DNI de hoy y el enviado, en orden fijo. 3. El alumno.
    if (previa !== null) await bloquearDnis(tx, [previa.dni, datos.alumno.dni]);
    const antes = await leerAlumnoGuardado(tx, alumnoId, { bloquear: true });
    if (antes === null) throw alumnoNoEncontrado();
    if (
      previa === null ||
      antes.datos.alumno.dni !== previa.dni ||
      antes.usuarioId !== previa.usuarioId ||
      (antes.cuenta?.claveHash ?? null) !== previa.claveHash
    ) {
      return REPETIR;
    }

    // 4. «Ahora», después de los bloqueos, y las decisiones en el orden del contrato.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const despues = { alumno: datos.alumno, fichaMedica: datos.fichaMedica, apoderado: datos.apoderado };
    const comparacion = compararDatos(antes.datos, despues);
    if (comparacion.campos.length === 0) {
      return respuestaEdicionDatosSchema.parse({ datos: respuestaDeDatos(antes, hoy), cambios: [] });
    }
    if (datos.version !== huellaDe(antes.datos)) throw datosCambiaron();
    const { errores, pasaASerMenor } = reglasDeHoy(
      antes.datos,
      despues,
      hoy,
      datos.confirmacionDelApoderado !== undefined,
    );
    if (errores.length > 0) throw solicitudInvalida(errores);
    if (pasaASerMenor && datos.confirmacionDelApoderado?.version !== VERSION_CONSENTIMIENTOS) {
      throw textosActualizados(VERSION_CONSENTIMIENTOS, textosConsentimiento(sesion.academia.nombre, { menor: true }));
    }
    const cambiaElDni = despues.alumno.dni !== antes.datos.alumno.dni;
    if (cambiaElDni) {
      const en = await quienTieneElDni(tx, despues.alumno.dni, { alumnoId, usuarioId: antes.usuarioId });
      if (en !== null) throw dniEnUsoAlEditar(en);
    }

    // 5. Las escrituras: las filas que cambian, la cuenta, los consentimientos, la auditoría y los valores.
    await escribirDatos(tx, alumnoId, despues, comparacion, ahora);
    const { nombres, apellidos, dni } = despues.alumno;
    const cambiaLaCuenta =
      cambiaElDni || nombres !== antes.datos.alumno.nombres || apellidos !== antes.datos.alumno.apellidos;
    if (antes.usuarioId !== null && cambiaLaCuenta) {
      await this.usuarios.identidadDelAlumno(tx, antes.usuarioId, {
        dni,
        nombres,
        apellidos,
        exigirCambioDeClave: claveEsElDni,
        ahora,
      });
    }
    const consentimientos = pasaASerMenor
      ? await registrarConsentimientosDelApoderado(tx, {
          alumnoId,
          registradoPor: actor.id,
          ip: ipParaAuditoria(ip),
          ahora,
        })
      : [];
    const auditoriaId = await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: ACCION_ALUMNO_DATOS_EDITADOS,
      entidad: 'alumno',
      entidadId: alumnoId,
      datosDespues: {
        campos: comparacion.campos,
        sesionesCerradas: cambiaElDni && antes.usuarioId !== null,
        pasaASerMenor,
        consentimientos,
      },
      ip,
    });
    await guardarValores(tx, { auditoriaId, alumnoId, comparacion, ahora });

    const guardado = await leerAlumnoGuardado(tx, alumnoId, { bloquear: false });
    if (guardado === null) throw new Error('El alumno editado no se pudo volver a leer.');
    return respuestaEdicionDatosSchema.parse({ datos: respuestaDeDatos(guardado, hoy), cambios: comparacion.campos });
  }
}
