// La asistencia de los entrenadores de ejemplo de `delfines` (spec 035a, criterio 22 e): el QR de sus entrenadores y un lunes pasado, el último sin cierre, con
// una llegada puntual, otra tarde, una falta y quien la cubrió. No depende del día en que se siembre. Solo agrega lo que falta: con alguna asistencia o falta
// ya registrada no escribe ninguna (ni la de una app en uso).
import { randomUUID } from 'node:crypto';
import { type crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { diaIsoEnLima, instanteEnLima } from '../src/modulos/asistencia/dominio/ventana';
import { nuevoTokenDeQr } from '../src/modulos/asistencia-entrenadores/qr';

const SECRETARIA = '10000002';
const MARIO = '10000003';
const PAULA = '10000005';
const MOTIVO_DEL_REEMPLAZO = 'Mario tuvo que retirarse (ejemplo)';

/** El último lunes anterior a `hoy` sin un cierre vigente (`AAAA-MM-DD`). */
export function lunesDeEjemplo(hoy: string, cerrados: ReadonlySet<string>): string {
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  for (let atras = 1; ; atras++) {
    const fecha = new Date(Date.UTC(anio, mes - 1, dia - atras)).toISOString().slice(0, 10);
    if (diaIsoEnLima(fecha) === 1 && !cerrados.has(fecha)) return fecha;
  }
}

export async function sembrarAsistenciaDeEntrenadores(
  cliente: ReturnType<typeof crearClienteDelDueno>,
  academiaId: string,
  hoy: string,
): Promise<string[]> {
  return enAcademia(cliente, academiaId, async (tx) => {
    const lineas: string[] = [];
    const sinQr = await tx.$queryRaw<{ id: string }[]>`
      SELECT u.id::text AS id FROM usuarios u
       WHERE u.academia_id = ${academiaId}::uuid AND u.rol = 'ENTRENADOR'::rol_usuario
         AND NOT EXISTS (SELECT 1 FROM qr_entrenadores q WHERE q.academia_id = u.academia_id AND q.entrenador_id = u.id)`;
    for (const entrenador of sinQr) {
      await tx.$executeRaw`
        INSERT INTO qr_entrenadores (academia_id, entrenador_id, token, generado_en)
        VALUES (${academiaId}::uuid, ${entrenador.id}::uuid, ${nuevoTokenDeQr()}, now())`;
    }
    lineas.push(
      sinQr.length > 0
        ? `QR de los entrenadores de ejemplo agregados a delfines: ${sinQr.length}`
        : 'Los entrenadores de ejemplo de delfines ya tenían su QR',
    );

    const yaHay = await tx.$queryRaw<{ n: number }[]>`
      SELECT (SELECT count(*) FROM asistencias_entrenador WHERE academia_id = ${academiaId}::uuid)::int
           + (SELECT count(*) FROM faltas_entrenador WHERE academia_id = ${academiaId}::uuid)::int AS n`;
    if ((yaHay[0]?.n ?? 0) > 0) return [...lineas, 'La asistencia de entrenadores de ejemplo de delfines ya existía'];

    const personas = await tx.$queryRaw<{ dni: string; id: string }[]>`
      SELECT dni, id::text AS id FROM usuarios
       WHERE academia_id = ${academiaId}::uuid AND dni IN (${SECRETARIA}, ${MARIO}, ${PAULA})`;
    const id = (dni: string) => personas.find((persona) => persona.dni === dni)?.id;
    const [secretaria, mario, paula] = [id(SECRETARIA), id(MARIO), id(PAULA)];
    const clases = await tx.$queryRaw<{ id: string; entrenador_id: string; hora_inicio: string; nivel: string }[]>`
      SELECT id::text AS id, entrenador_id::text AS entrenador_id, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, nivel::text AS nivel
        FROM clases WHERE academia_id = ${academiaId}::uuid AND dia_semana = 1 AND activo`;
    const clase = (nivel: string, hora: string, entrenadorId: string | undefined) =>
      clases.find((c) => c.nivel === nivel && c.hora_inicio === hora && c.entrenador_id === entrenadorId)?.id;
    const basico = clase('BASICO', '18:00', mario);
    const intermedioDePaula = clase('INTERMEDIO', '18:00', paula);
    const intermedioDeMario = clase('INTERMEDIO', '19:00', mario);
    if (!secretaria || !mario || !paula || !basico || !intermedioDePaula || !intermedioDeMario) {
      return [
        ...lineas,
        'No se agregó la asistencia de entrenadores de ejemplo a delfines: faltan sus clases de los lunes',
      ];
    }
    const cierres = await tx.$queryRaw<{ fecha: string }[]>`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha FROM cierres
       WHERE academia_id = ${academiaId}::uuid AND estado = 'VIGENTE'::estado_cierre`;
    const lunes = lunesDeEjemplo(hoy, new Set(cierres.map((cierre) => cierre.fecha)));
    const a = (hora: string) => instanteEnLima(lunes, hora);

    const asistencias = [
      { entrenador: mario, clase: basico, inicio: '18:00', tipo: 'TITULAR', llegada: '17:50', estado: 'PUNTUAL' },
      {
        entrenador: paula,
        clase: intermedioDePaula,
        inicio: '18:00',
        tipo: 'TITULAR',
        llegada: '18:17',
        estado: 'TARDE',
      },
      {
        entrenador: paula,
        clase: intermedioDeMario,
        inicio: '19:00',
        tipo: 'REEMPLAZO',
        llegada: '19:05',
        estado: null,
      },
    ];
    for (const fila of asistencias) {
      const aMano = fila.tipo === 'REEMPLAZO';
      await tx.$executeRaw`
        INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, estado_llegada, metodo, motivo,
                                            registrado_por, registrado_en, clave_idempotencia)
        VALUES (${randomUUID()}::uuid, ${academiaId}::uuid, ${fila.entrenador}::uuid, ${fila.clase}::uuid, ${lunes}::date, ${fila.inicio}::time(0),
                (${fila.inicio}::time(0) + INTERVAL '1 hour')::time(0), ${fila.tipo}::tipo_asistencia_entrenador, ${a(fila.llegada)}::timestamptz, ${fila.estado}::estado_llegada,
                ${aMano ? 'MANUAL' : 'QR'}::metodo_asistencia, ${aMano ? MOTIVO_DEL_REEMPLAZO : null}, ${secretaria}::uuid, ${a(fila.llegada)}::timestamptz,
                ${randomUUID()}::uuid)`;
    }
    await tx.$executeRaw`
      INSERT INTO faltas_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, registrada_en)
      VALUES (${randomUUID()}::uuid, ${academiaId}::uuid, ${mario}::uuid, ${intermedioDeMario}::uuid, ${lunes}::date, '19:00', '20:00', ${a('20:00')}::timestamptz)`;
    return [...lineas, `Asistencia de entrenadores de ejemplo agregada a delfines, el lunes ${lunes}`];
  });
}
