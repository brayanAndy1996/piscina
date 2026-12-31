import { Inject, Injectable } from '@nestjs/common';
import type { Carnet, RegenerarQr } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerApariencia } from '../apariencia/lectura';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { nuevoTokenQr } from './dominio/token-qr';
import { alumnoNoEncontrado } from './errores';
import { leerFotoComoData } from './foto-como-data';
import { armarCarnet, leerAlumnosParaCarnet, leerMatriculasParaCarnet } from './lectura-del-carnet';
import { leerLogoParaCarnet } from './logo-para-carnet';
import { GENERADOR_PDF_CARNET, type GeneradorPdfCarnet } from './pdf/carnet-pdf';
import { type ColoresDelCarnet, coloresDelCarnet } from './pdf/tarjeta';

/** A quién pertenece el carnet que se lee: un alumno por su id (rutas del personal) o el alumno de una cuenta (`/api/mi-carnet`). */
export type CriterioDeCarnet = { readonly alumnoId: string } | { readonly usuarioId: string };

interface FilaParaRegenerar {
  id: string;
  estado: string;
  qr_token: string | null;
  qr_generado_en: Date | null;
  misma_clave: boolean;
}

/** El carnet leído, con el instante en que se leyó (la fecha de creación del PDF). */
interface CarnetLeido {
  readonly carnet: Carnet;
  readonly ahora: Date;
  /** Los bytes del logo de la academia, solo cuando se pidieron (el PDF). No forma parte del `Carnet`. */
  readonly logo: Buffer | null;
  /** Los colores del PDF: los de la academia cuando se pidieron; si no, los de por defecto. Tampoco forman parte del `Carnet`. */
  readonly colores: ColoresDelCarnet;
}

/**
 * El carnet digital del alumno y la regeneración de su QR (spec 008a; HU-13, RN-05, RN-06, sección 8.6).
 *
 * Lectura (`leer`, criterios 4 a 10): una transacción de la academia de la sesión, solo de lectura y sin bloqueos, que trae al alumno (nunca un
 * `CLIENTE`, RN-05), el nombre de la academia y sus matrículas `VIGENTE` y `FINALIZADA` con su plan y sus clases; la foto se lee del almacén
 * **después** de cerrar la transacción (DT-6) con la academia de la sesión, y si no se puede leer queda `foto: null` y un `warn` con el tipo del
 * error (DT-13). La respuesta se valida con `carnetSchema`: si sobrara un campo, falla en lugar de filtrarlo. No audita.
 *
 * Regeneración (`regenerar`, criterios 13 a 15), en una sola transacción y en este orden: `bloquearActorVigente`, la fila del alumno con
 * `FOR UPDATE`, token nuevo, y la auditoría. Con la misma clave que la última regeneración del alumno no escribe nada (un doble clic no inutiliza
 * el carnet recién impreso, DT-7). Sin correo (DR-5).
 */
@Injectable()
export class CarnetService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    @Inject(GENERADOR_PDF_CARNET) private readonly generador: GeneradorPdfCarnet,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CarnetService.name);
  }

  /** El carnet de un alumno de la academia, o 404 `NO_ENCONTRADO` si no hay uno (id que no es UUID, inexistente, de otra academia o `CLIENTE`). */
  async leer(academiaId: string, criterio: CriterioDeCarnet): Promise<Carnet> {
    return (await this.leerConFecha(academiaId, criterio, false)).carnet;
  }

  /**
   * El PDF del carnet: los datos se leen como en `leer` (la transacción ya terminó) y después se dibuja con el generador inyectado. Con logo (spec 022b, criterio 31), la fila
   * de `logos_academia` se lee en la misma transacción y el archivo después de cerrarla; si no se puede leer, el PDF sale sin logo y queda un `warn`. El color de los encabezados de la
   * academia (spec 048, criterio 17) se lee también en esa transacción.
   */
  async pdf(academiaId: string, criterio: CriterioDeCarnet): Promise<Buffer> {
    const { carnet, ahora, logo, colores } = await this.leerConFecha(academiaId, criterio, true);
    return this.generador.generar({
      carnet,
      contenidoQr: carnet.qr?.contenido ?? null,
      generadoEn: ahora,
      logo,
      colores,
    });
  }

  async regenerar(sesion: SesionVerificada, idPedido: string, datos: RegenerarQr, ip: string | null): Promise<Carnet> {
    const actor = actorDeSesion(sesion);
    await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      // Un id que no es UUID no se consulta: el mismo 404 que uno inexistente, de otra academia o de un cliente (criterio 5).
      if (!PATRON_UUID.test(idPedido)) throw alumnoNoEncontrado();
      const filas = await tx.cliente.$queryRaw<FilaParaRegenerar[]>`
        SELECT id::text AS id, estado::text AS estado, qr_token, qr_generado_en,
               (qr_clave_idempotencia IS NOT NULL AND qr_clave_idempotencia = ${datos.claveIdempotencia}::uuid) AS misma_clave
          FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${idPedido}::uuid
           FOR UPDATE`;
      const alumno = filas[0];
      if (!alumno || alumno.estado === 'CLIENTE') throw alumnoNoEncontrado();
      // Un reintento con la misma clave: nada se escribe ni se audita (criterio 14).
      if (alumno.misma_clave) return;

      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        UPDATE alumnos
           SET qr_token = ${nuevoTokenQrDistinto(alumno.qr_token)},
               qr_generado_en = ${ahora}::timestamptz,
               qr_clave_idempotencia = ${datos.claveIdempotencia}::uuid,
               actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumno.id}::uuid`;
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CARNET_QR_REGENERADO',
        entidad: 'alumno',
        entidadId: alumno.id,
        datosAntes: { qrGeneradoEn: alumno.qr_generado_en?.toISOString() ?? null },
        datosDespues: { qrGeneradoEn: ahora.toISOString() },
        motivo: datos.motivo,
        ip,
      });
    });
    // Después de confirmar: el carnet como quedó (con la foto, que se lee fuera de la transacción).
    return this.leer(actor.academiaId, { alumnoId: idPedido });
  }

  private async leerConFecha(academiaId: string, criterio: CriterioDeCarnet, paraPdf: boolean): Promise<CarnetLeido> {
    const porId = 'alumnoId' in criterio;
    const valor = porId ? criterio.alumnoId : criterio.usuarioId;
    // Un id que no es UUID no se consulta: el mismo 404 (criterio 5).
    if (!PATRON_UUID.test(valor)) throw alumnoNoEncontrado();

    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const leido = await this.baseDatos.conAcademia(academiaId, async (tx) => {
      const [alumno] = porId
        ? await leerAlumnosParaCarnet(tx, { alumnoIds: [valor], sinClientes: true })
        : await leerAlumnosParaCarnet(tx, { usuarioId: valor });
      if (!alumno) throw alumnoNoEncontrado();
      const matriculas = await leerMatriculasParaCarnet(tx, [alumno.id]);
      // El logo de la academia (solo para el PDF): la fila en la misma transacción, el archivo después de cerrarla.
      const filasDeLogo = paraPdf
        ? await tx.cliente.$queryRaw<{ clave: string }[]>`
            SELECT clave FROM logos_academia WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`
        : [];
      const apariencia = paraPdf ? await leerApariencia(tx) : undefined;
      return { alumno, matriculas, claveDeLogo: filasDeLogo[0]?.clave ?? null, apariencia };
    });
    const { alumno } = leido;
    // La foto, fuera de toda transacción y con la academia de la sesión (DT-6, criterio 9).
    const foto = await leerFotoComoData(this.almacen, this.registro, academiaId, alumno.foto_clave);

    // El logo, también fuera de toda transacción y con la academia de la sesión (spec 022b, criterio 31).
    const logo = await leerLogoParaCarnet(this.almacen, this.registro, academiaId, leido.claveDeLogo);

    const carnet = armarCarnet(alumno, leido.matriculas, foto, hoy);
    return { carnet, ahora, logo, colores: coloresDelCarnet(leido.apariencia?.colorEncabezados) };
  }
}

/** Un token nuevo, distinto del anterior (con 256 bits al azar, coincidir es imposible en la práctica; se comprueba igual). */
function nuevoTokenQrDistinto(anterior: string | null): string {
  let token = nuevoTokenQr();
  while (token === anterior) token = nuevoTokenQr();
  return token;
}
