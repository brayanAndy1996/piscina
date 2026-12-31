import { Inject, Injectable } from '@nestjs/common';
import {
  consultaDeCarnetsSchema,
  type ResumenDeCarnets,
  resumenDeCarnetsSchema,
  TOPE_DE_CARNETS_POR_ARCHIVO,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { reducirJpeg } from '../../comun/http/recodificar-imagen';
import { ValidarCon } from '../../comun/validacion';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import {
  armarCarnet,
  type ColoresDelCarnet,
  coloresDelCarnet,
  exigirAlcanceDelCarnet,
  leerAlumnosParaCarnet,
  leerLogoParaCarnet,
  leerMatriculasParaCarnet,
  type Tarjeta,
} from '../alumnos';
import { leerApariencia } from '../apariencia/lectura';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { errorDeAborto } from '../caja';
import { type ArchivoExportado, conPlazo, LecturaSinRespuesta, PLAZO_DE_LECTURA_MS } from '../reportes';
import { ColaDeCarnets } from './cola-de-carnets';
import { nombreDelArchivo, partesDe, tramoDeParte } from './dominio/partes';
import { GENERADOR_PDF_CARNETS, type GeneradorPdfCarnets } from './generador-del-lote';
import { armarCarnetDeEntrenador, leerEntrenadoresParaCarnet } from './lectura-de-entrenadores';
import { leerClaveDeLogo, leerQuienEntra } from './lectura-del-lote';

/** El lado mayor, en píxeles, de cada foto del archivo (DT-5). */
const LADO_DE_LA_FOTO = 300;
/** Con esta cantidad de lecturas sin respuesta el almacén se da por caído: 500 y se libera el turno (criterio 38). */
const MAXIMO_DE_LECTURAS_SIN_RESPUESTA = 3;

/** Lo que el servicio necesita del controlador: la señal de la descarga abandonada, la nueva comprobación de la sesión y la IP. */
export interface OpcionesDeLaDescarga {
  readonly senal: AbortSignal;
  readonly volverAVerificar: () => Promise<SesionVerificada>;
  readonly ip: string | null;
}

/** El mes en curso de Lima (`AAAA-MM-DD` de hoy, año y mes). */
function mesDeHoy(ahora: Date): { hoy: string; mes: string; anio: number; numero: number } {
  const hoy = hoyEnLima(ahora);
  return { hoy, mes: hoy.slice(0, 7), anio: Number(hoy.slice(0, 4)), numero: Number(hoy.slice(5, 7)) };
}

function parteNoEncontrada(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

/** Lo que lee de la base una parte, antes de tocar ningún archivo. */
interface LecturaDeLaParte {
  readonly partes: number;
  readonly claveDeLogo: string | null;
  /** Los colores de la academia (spec 048, criterio 17), leídos una sola vez para todo el archivo. */
  readonly colores: ColoresDelCarnet;
  /** Cada tarjeta con la clave de su foto, en el orden del archivo. */
  readonly pendientes: readonly {
    readonly claveDeFoto: string | null;
    readonly armar: (foto: string | null) => Tarjeta;
  }[];
  readonly alumnos: number;
  readonly entrenadores: number;
}

/**
 * «Descargar todos los carnets» (spec 047b, criterios 29 a 40; D-44 punto 9): el archivo con más datos personales del sistema. El orden:
 * 1. el alcance y `parte` (403 antes que 400), sin leer la base;
 * 2. el turno de `ColaDeCarnets` (429 sin leer nada), esperado sin ninguna transacción abierta;
 * 3. la sesión y el alcance se vuelven a comprobar: quien esperó puede haber dejado de poder;
 * 4. «ahora» y el mes de Lima, y una sola transacción `REPEATABLE READ`, sin bloqueos: quién entra, el tramo de la parte y, solo de esos, sus datos;
 * 5. con la transacción cerrada, el logo y las fotos, de una en una, con plazo y con la señal del cliente;
 * 6. el generador;
 * 7. con el archivo armado y la conexión viva, la auditoría en su propia transacción. Solo después se entrega.
 * El archivo vive solo en memoria y el turno se libera siempre.
 */
@Injectable()
export class DescargaDeCarnetsService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    @Inject(GENERADOR_PDF_CARNETS) private readonly generador: GeneradorPdfCarnets,
    private readonly cola: ColaDeCarnets,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DescargaDeCarnetsService.name);
  }

  /** A quién traería la descarga ahora. No lee archivos ni audita. */
  async resumen(academiaId: string): Promise<ResumenDeCarnets> {
    const { mes, anio, numero } = mesDeHoy(this.reloj.ahora());
    const { quien, claveDeLogo } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => ({ quien: await leerQuienEntra(tx, anio, numero), claveDeLogo: await leerClaveDeLogo(tx) }),
      { aislamiento: 'RepeatableRead' },
    );
    const personas = [...quien.alumnos, ...quien.entrenadores];
    return resumenDeCarnetsSchema.parse({
      mes,
      alumnos: quien.alumnos.length,
      entrenadores: quien.entrenadores.length,
      sinFoto: personas.filter((persona) => !persona.tieneFoto).length,
      sinQr: personas.filter((persona) => !persona.tieneQr).length,
      conDorso: claveDeLogo !== null,
      partes: partesDe(personas.length, TOPE_DE_CARNETS_POR_ARCHIVO),
    });
  }

  async descargar(
    sesion: SesionVerificada,
    cruda: Record<string, string | string[]>,
    opciones: OpcionesDeLaDescarga,
  ): Promise<ArchivoExportado> {
    const parte = this.parteDe(sesion, cruda);
    const { senal } = opciones;
    const liberarTurno = await this.cola.turno(
      { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId },
      senal,
    );
    try {
      const vigente = await opciones.volverAVerificar();
      exigirAlcanceDelCarnet(vigente, 'TODO');
      exigirQueSigaViva(senal);

      const academiaId = vigente.usuario.academiaId;
      // El mes se decide una vez, con el turno ya recibido (criterio 30).
      const ahora = this.reloj.ahora();
      const lectura = await this.leerParte(academiaId, ahora, parte);
      exigirQueSigaViva(senal);
      const { logo, tarjetas } = await this.leerArchivos(academiaId, lectura, senal);

      const contenido = await this.generador.generar(
        { tarjetas, generadoEn: ahora, logo, colores: lectura.colores },
        senal,
      );
      exigirQueSigaViva(senal);
      await this.registrarDescarga(vigente, lectura, parte, opciones.ip);
      return { nombreArchivo: nombreDelArchivo(parte, lectura.partes), tipo: 'application/pdf', contenido };
    } finally {
      liberarTurno();
    }
  }

  /** El alcance (403) y después los parámetros (400), sin leer la base. */
  private parteDe(sesion: SesionVerificada, cruda: Record<string, string | string[]>): number {
    exigirAlcanceDelCarnet(sesion, 'TODO');
    return new ValidarCon(consultaDeCarnetsSchema).transform(cruda).parte ?? 1;
  }

  private leerParte(academiaId: string, ahora: Date, parte: number): Promise<LecturaDeLaParte> {
    const { hoy, anio, numero } = mesDeHoy(ahora);
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const quien = await leerQuienEntra(tx, anio, numero);
        const todos = quien.alumnos.length + quien.entrenadores.length;
        const tramo = tramoDeParte(todos, parte, TOPE_DE_CARNETS_POR_ARCHIVO);
        if (!tramo) throw parteNoEncontrada();
        const idsDeAlumnos = quien.alumnos.slice(tramo.desde, tramo.hasta).map((persona) => persona.id);
        const idsDeEntrenadores = quien.entrenadores
          .slice(Math.max(0, tramo.desde - quien.alumnos.length), Math.max(0, tramo.hasta - quien.alumnos.length))
          .map((persona) => persona.id);

        const alumnos = await leerAlumnosParaCarnet(tx, { alumnoIds: idsDeAlumnos, sinClientes: false });
        const matriculas = await leerMatriculasParaCarnet(tx, idsDeAlumnos);
        const entrenadores = await leerEntrenadoresParaCarnet(tx, idsDeEntrenadores);
        const claveDeLogo = await leerClaveDeLogo(tx);
        const apariencia = await leerApariencia(tx);

        const matriculasDe = new Map<string, typeof matriculas>();
        for (const fila of matriculas) {
          const delAlumno = matriculasDe.get(fila.alumno_id);
          if (delAlumno) delAlumno.push(fila);
          else matriculasDe.set(fila.alumno_id, [fila]);
        }
        const alumnoPorId = new Map(alumnos.map((fila) => [fila.id, fila]));
        const entrenadorPorId = new Map(entrenadores.map((fila) => [fila.id, fila]));
        const pendientes: LecturaDeLaParte['pendientes'][number][] = [];
        for (const id of idsDeAlumnos) {
          const fila = alumnoPorId.get(id);
          if (!fila) continue;
          pendientes.push({
            claveDeFoto: fila.foto_clave,
            armar: (foto) => {
              const carnet = armarCarnet(fila, matriculasDe.get(id) ?? [], foto, hoy);
              return { tipo: 'ALUMNO', carnet, contenidoQr: carnet.qr?.contenido ?? null };
            },
          });
        }
        for (const id of idsDeEntrenadores) {
          const fila = entrenadorPorId.get(id);
          if (!fila) continue;
          pendientes.push({
            claveDeFoto: fila.foto_clave,
            armar: (foto) => {
              const carnet = armarCarnetDeEntrenador(fila, foto);
              return { tipo: 'ENTRENADOR', carnet, contenidoQr: carnet.qr?.contenido ?? null };
            },
          });
        }
        return {
          partes: partesDe(todos, TOPE_DE_CARNETS_POR_ARCHIVO).length,
          claveDeLogo,
          colores: coloresDelCarnet(apariencia?.colorEncabezados),
          pendientes,
          alumnos: idsDeAlumnos.length,
          entrenadores: idsDeEntrenadores.length,
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /** El logo y las fotos, de una en una y sin transacción abierta. Si el cliente cortó, deja de leer, también a mitad de una lectura. */
  private async leerArchivos(
    academiaId: string,
    lectura: LecturaDeLaParte,
    senal: AbortSignal,
  ): Promise<{ logo: Buffer | null; tarjetas: Tarjeta[] }> {
    let sinRespuesta = 0;
    // El almacén de siempre, con plazo y con la señal del cliente.
    const almacen: AlmacenArchivos = {
      guardar: (...argumentos) => this.almacen.guardar(...argumentos),
      borrar: (...argumentos) => this.almacen.borrar(...argumentos),
      leer: async (academia, clave) => {
        try {
          return await conPlazo(this.almacen.leer(academia, clave), senal, PLAZO_DE_LECTURA_MS);
        } catch (error) {
          if (error instanceof LecturaSinRespuesta) sinRespuesta += 1;
          throw error;
        }
      },
    };
    const exigirQueSiga = (): void => {
      exigirQueSigaViva(senal);
      if (sinRespuesta >= MAXIMO_DE_LECTURAS_SIN_RESPUESTA) throw new LecturaSinRespuesta();
    };

    const logo = await leerLogoParaCarnet(almacen, this.registro, academiaId, lectura.claveDeLogo);
    exigirQueSiga();
    const tarjetas: Tarjeta[] = [];
    for (const { claveDeFoto, armar } of lectura.pendientes) {
      const foto = claveDeFoto === null ? null : await this.foto(almacen, academiaId, claveDeFoto, senal);
      exigirQueSiga();
      tarjetas.push(armar(foto));
    }
    return { logo, tarjetas };
  }

  /** La foto reducida, como `data:`, o `null` si falta o no se puede leer («Foto pendiente»). */
  private async foto(
    almacen: AlmacenArchivos,
    academiaId: string,
    clave: string,
    senal: AbortSignal,
  ): Promise<string | null> {
    try {
      const reducida = await reducirJpeg(await almacen.leer(academiaId, clave), LADO_DE_LA_FOTO, { rapido: true });
      return `data:image/jpeg;base64,${reducida.toString('base64')}`;
    } catch (error) {
      // Solo corta la descarga si cortó el cliente: un `AbortError` propio del almacén es una foto que no se pudo leer.
      if (senal.aborted) throw error;
      // Solo la academia y el tipo del error: el mensaje lleva la ruta del archivo.
      this.registro.warn(
        { academiaId, error: { tipo: tipoDeError(error) } },
        'No se pudo leer una foto para la descarga de los carnets',
      );
      return null;
    }
  }

  /** Quién, cuándo, desde qué IP, cuántos y qué parte, sin nombres, DNI ni ids (criterio 35). Si la persona dejó de estar vigente, 401 y sin archivo. */
  private async registrarDescarga(
    vigente: SesionVerificada,
    lectura: LecturaDeLaParte,
    parte: number,
    ip: string | null,
  ): Promise<void> {
    const actor = actorDeSesion(vigente);
    await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, this.reloj.ahora(), {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CARNETS_DESCARGADOS',
        entidad: 'carnet',
        entidadId: null,
        datosDespues: {
          alumnos: lectura.alumnos,
          entrenadores: lectura.entrenadores,
          parte,
          partes: lectura.partes,
        },
        ip,
      });
    });
  }
}

/** Lanza el `AbortError` de la descarga abandonada si el cliente ya cortó la conexión. */
function exigirQueSigaViva(senal: AbortSignal): void {
  if (senal.aborted) throw errorDeAborto();
}
