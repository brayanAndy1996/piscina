import { Inject, Injectable } from '@nestjs/common';
import {
  type CarnetDeEntrenador,
  carnetDeEntrenadorSchema,
  type CarnetsDeEntrenadores,
  carnetsDeEntrenadoresSchema,
  contenidoQrEntrenador,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { fechaDeBaseONula } from '../../comun/fechas';
import { reducirJpeg } from '../../comun/http/recodificar-imagen';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { type ColoresDelCarnet, coloresDelCarnet, leerFotoComoData, leerLogoParaCarnet } from '../alumnos';
import { leerApariencia } from '../apariencia/lectura';
import { entrenadorNoEncontrado } from './errores';
import { GENERADOR_PDF_CARNET_ENTRENADOR, type GeneradorPdfCarnetEntrenador } from './generador-entrenador';

/** Lado mayor de las miniaturas de la lista (DT-5). */
const LADO_MINIATURA = 160;
const COLADOR = new Intl.Collator('es');
const MENSAJE_DE_FOTO = 'No se pudo leer la foto del entrenador';

interface FilaDelEntrenador {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  foto_clave: string | null;
  qr_token: string | null;
  qr_generado_en: Date | null;
  academia_nombre: string;
}

interface FilaDeLaLista {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  foto_clave: string | null;
  tiene_qr: boolean;
}

interface CarnetLeido {
  readonly carnet: CarnetDeEntrenador;
  /** Los bytes del logo de la academia, solo cuando se pidieron (el PDF). */
  readonly logo: Buffer | null;
  /** Los colores del PDF: los de la academia cuando se pidieron; si no, los de por defecto. */
  readonly colores: ColoresDelCarnet;
}

/**
 * El carnet del entrenador (spec 047a, criterios 3 a 8 y 15; D-44 punto 2). Solo lee: ni escribe ni audita. «Entrenador con carnet» es un usuario `ENTRENADOR` `ACTIVO` de la academia de la sesión (DT-6).
 *
 * Cada lectura es una transacción corta y los archivos (foto y logo) se leen después de cerrarla, con la academia de la sesión. El token del QR solo sale por `leer` (y dentro del PDF); la lista solo dice si
 * tiene QR. La respuesta se valida con su esquema: si sobrara un campo, falla en lugar de filtrarlo.
 */
@Injectable()
export class CarnetEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    @Inject(GENERADOR_PDF_CARNET_ENTRENADOR) private readonly generador: GeneradorPdfCarnetEntrenador,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CarnetEntrenadorService.name);
  }

  /** El carnet de un entrenador de la academia, o 404 `NO_ENCONTRADO` si no hay uno con carnet. */
  async leer(academiaId: string, entrenadorId: string): Promise<CarnetDeEntrenador> {
    return (await this.leerCarnet(academiaId, entrenadorId, false)).carnet;
  }

  /** El PDF del carnet: los datos se leen como en `leer` (la transacción ya terminó) y después se dibuja con el generador inyectado. */
  async pdf(academiaId: string, entrenadorId: string): Promise<Buffer> {
    const ahora = this.reloj.ahora();
    const { carnet, logo, colores } = await this.leerCarnet(academiaId, entrenadorId, true);
    const contenidoQr = carnet.qr?.contenido ?? null;
    return this.generador.generar({ carnet, contenidoQr, generadoEn: ahora, logo, colores });
  }

  /** «Carnets de entrenadores»: los entrenadores activos por apellidos, con miniatura y si tienen QR. */
  async lista(academiaId: string): Promise<CarnetsDeEntrenadores> {
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) =>
        tx.cliente.$queryRaw<FilaDeLaLista[]>`
          SELECT u.id::text AS id, u.nombres, u.apellidos, u.dni, f.clave AS foto_clave, (q.token IS NOT NULL) AS tiene_qr
            FROM usuarios u
            LEFT JOIN qr_entrenadores q ON q.academia_id = u.academia_id AND q.entrenador_id = u.id
            LEFT JOIN fotos_entrenadores f ON f.academia_id = u.academia_id AND f.entrenador_id = u.id
           WHERE u.academia_id = ${tx.academiaId}::uuid AND u.rol = 'ENTRENADOR'::rol_usuario AND u.estado = 'ACTIVO'::estado_usuario`,
    );
    filas.sort(
      (a, b) =>
        COLADOR.compare(a.apellidos, b.apellidos) || COLADOR.compare(a.nombres, b.nombres) || a.id.localeCompare(b.id),
    );

    const entrenadores: unknown[] = [];
    // De una en una y sin transacción abierta (criterio 4).
    for (const fila of filas) {
      entrenadores.push({
        id: fila.id,
        nombres: fila.nombres,
        apellidos: fila.apellidos,
        dni: fila.dni,
        foto: await this.miniatura(academiaId, fila.foto_clave),
        tieneQr: fila.tiene_qr,
      });
    }
    return carnetsDeEntrenadoresSchema.parse({ entrenadores });
  }

  private async miniatura(academiaId: string, clave: string | null): Promise<string | null> {
    if (clave === null) return null;
    try {
      const bytes = await this.almacen.leer(academiaId, clave);
      const reducida = await reducirJpeg(bytes, LADO_MINIATURA, { rapido: true });
      return `data:image/jpeg;base64,${reducida.toString('base64')}`;
    } catch (error) {
      // Solo el tipo del error: su mensaje lleva la ruta del archivo.
      this.registro.warn({ academiaId, error: { tipo: tipoDeError(error) } }, MENSAJE_DE_FOTO);
      return null;
    }
  }

  private async leerCarnet(academiaId: string, entrenadorId: string, paraPdf: boolean): Promise<CarnetLeido> {
    // Un id que no es UUID no se consulta: el mismo 404 (criterio 5).
    if (!PATRON_UUID.test(entrenadorId)) throw entrenadorNoEncontrado();
    const leido = await this.baseDatos.conAcademia(academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<FilaDelEntrenador[]>`
        SELECT u.id::text AS id, u.nombres, u.apellidos, u.dni, f.clave AS foto_clave,
               q.token AS qr_token, q.generado_en AS qr_generado_en, ac.nombre AS academia_nombre
          FROM usuarios u
          JOIN academias ac ON ac.id = u.academia_id
          LEFT JOIN qr_entrenadores q ON q.academia_id = u.academia_id AND q.entrenador_id = u.id
          LEFT JOIN fotos_entrenadores f ON f.academia_id = u.academia_id AND f.entrenador_id = u.id
         WHERE u.academia_id = ${tx.academiaId}::uuid AND u.id = ${entrenadorId}::uuid
           AND u.rol = 'ENTRENADOR'::rol_usuario AND u.estado = 'ACTIVO'::estado_usuario`;
      const fila = filas[0];
      if (!fila) throw entrenadorNoEncontrado();
      const filasDeLogo = paraPdf
        ? await tx.cliente.$queryRaw<{ clave: string }[]>`
            SELECT clave FROM logos_academia WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`
        : [];
      // El color de los encabezados (spec 048, criterio 17), en la misma transacción que los datos del carnet.
      const apariencia = paraPdf ? await leerApariencia(tx) : undefined;
      return { fila, claveDeLogo: filasDeLogo[0]?.clave ?? null, apariencia };
    });
    const { fila } = leido;

    // Con la transacción cerrada y con la academia de la sesión (criterio 6).
    const foto = await leerFotoComoData(this.almacen, this.registro, academiaId, fila.foto_clave, MENSAJE_DE_FOTO);
    const logo = await leerLogoParaCarnet(this.almacen, this.registro, academiaId, leido.claveDeLogo);
    const generadoEn = fechaDeBaseONula(fila.qr_generado_en);

    const carnet = carnetDeEntrenadorSchema.parse({
      academia: { nombre: fila.academia_nombre },
      entrenador: { id: fila.id, nombres: fila.nombres, apellidos: fila.apellidos, dni: fila.dni },
      foto,
      qr:
        fila.qr_token !== null && generadoEn !== null
          ? { contenido: contenidoQrEntrenador(fila.qr_token), generadoEn: generadoEn.toISOString() }
          : null,
    });
    return { carnet, logo, colores: coloresDelCarnet(leido.apariencia?.colorEncabezados) };
  }
}
