// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 38 y 45; D-43): la galería sigue trayendo solo las `VISIBLE`; se suman fotos `PENDIENTE` y `RECHAZADA` del alumno, que no salen, no se sirven y no cambian la respuesta ni en un byte. No se quitó ni se cambió nada más.)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import {
  type AppCarnet,
  cambiarAlumno,
  crearAppCarnet,
  fijarQr,
  RUTA_MI_CARNET,
} from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  CLAVES_DE_LA_GALERIA,
  CLAVES_DE_MULTIMEDIA,
  CLAVES_DEL_AUTOR,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirFuncionalidadDe041b,
  exigirModeloDe041b,
  type FotoSembrada,
  galeriaDe,
  idsDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaRechazarFoto,
  sembrarConsentimientoImagen,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { archivosBajo } from '../../utilidades/inscripciones-005b';

// Criterio 18 (crítico, RN-19, RN-29, D-14, DR-7): la galería del alumno. `GET /api/mi-panel/multimedia` responde 200 con `miMultimediaSchema` (estricto): `consentimientoImagen` y `multimedia` (todas las `VISIBLE` del alumno de la sesión, de cualquier autor y mes, incluido M, ordenadas por mes descendente, `subidaEn` descendente e id; cada una con `multimediaSchema`).
// La respuesta es idéntica con los agregados del criterio 5 (se prueba en `el-404-es-identico.test.ts`). Hermanos: con la sesión de X1 no aparece nada de X2, y `GET /api/mi-panel/multimedia/{id de X2}/archivo` responde 404. Sin alumno de la sesión, 404 (011). Un alumno `INACTIVO` ve su galería (DR-4 de 011). Después de 20 lecturas de las tres rutas de `/api/mi-panel/multimedia`, ninguna tabla cambia y no hay
// auditoría; `POST`, `PUT`, `PATCH` y `DELETE` sobre ellas responden 404 como una ruta inexistente.
// Lecturas estrictas elegidas: `mes` es el texto `AAAA-MM` del año y mes de la fila; `subidaEn` es una fecha ISO igual a la de `creado_en` de la fila sembrada (las filas sembradas llevan la misma fecha en `creado_en` y `actualizado_en`); `consentimientoImagen` es `true` solo si la fila `IMAGEN` más reciente del alumno está aceptada; «el 404 de 011» es el mismo estado, código y texto que `GET /api/mi-carnet`
// con la misma cookie; «como una ruta inexistente» es el mismo estado, código y texto que el mismo método sobre una dirección que no existe, con y sin cuerpo; «ninguna tabla cambia» es la instantánea de todas las tablas de A y de B más los archivos del almacén.

describe('la galería del alumno (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x1: AlumnoDeAsistencia;
  let x2: AlumnoDeAsistencia;
  let fotosDeX1: FotoSembrada[];
  let fotoDeX2: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    x1 = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Hermana', apellidos: 'GaleriaUnoZq' });
    x2 = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Hermano', apellidos: 'GaleriaDosZq' });
    await exigirFuncionalidadDe014(ctx);
    const A = esc.e.A.id;
    const de = (subidoPor: string, mes: number, hora: string, anio = 2026) =>
      sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor,
        anio,
        mes,
        creadaEn: new Date(`${anio}-${String(mes).padStart(2, '0')}-10T${hora}:00.000Z`),
      });
    // Tres meses y tres autores, sembradas en desorden; más una eliminada, una descartada y una reservada que no salen.
    fotosDeX1 = [
      await de(esc.E1.id, 9, '15:00'),
      await de(esc.E2.id, 11, '15:00'),
      await de(esc.e.adminA.id, 11, '17:00'),
      await de(esc.E1.id, 10, '16:00'),
      await de(esc.E1.id, 11, '13:00'),
      await de(esc.E1.id, 12, '15:00', 2025),
    ];
    await sembrarFoto(ctx, { academiaId: A, alumnoId: x1.alumnoId, subidoPor: esc.E1.id, estado: 'ELIMINADA' });
    await sembrarFoto(ctx, { academiaId: A, alumnoId: x1.alumnoId, subidoPor: esc.E1.id, estado: 'DESCARTADA' });
    await sembrarFoto(ctx, { academiaId: A, alumnoId: x1.alumnoId, subidoPor: esc.E1.id, estado: 'SUBIENDO' });
    fotoDeX2 = await sembrarFoto(ctx, { academiaId: A, alumnoId: x2.alumnoId, subidoPor: esc.E1.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (ruta: string, cookie: string = x1.cookie, metodo = 'GET', cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosBajo(ctx.raiz),
  });

  it('responde 200 con exactamente consentimientoImagen y multimedia; cada foto con la forma de multimediaSchema, sin ningún campo de más', async () => {
    const respuesta = await pedir(RUTA_MI_GALERIA);

    const galeria = galeriaDe(respuesta);
    expect(Object.keys(galeria).sort()).toEqual(CLAVES_DE_LA_GALERIA);
    expect(galeria.consentimientoImagen).toBe(true);
    for (const foto of galeria.multimedia) {
      expect(Object.keys(foto).sort()).toEqual(CLAVES_DE_MULTIMEDIA);
      expect(Object.keys(foto.subidoPor).sort()).toEqual(CLAVES_DEL_AUTOR);
      expect(foto.tipo).toBe('FOTO');
      expect(foto.mes).toMatch(/^\d{4}-\d{2}$/);
    }
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('trae todas las VISIBLE del alumno, de cualquier autor y de cualquier mes (también el mes en curso), y ninguna eliminada, descartada ni reservada', async () => {
    const galeria = galeriaDe(await pedir(RUTA_MI_GALERIA));

    expect(idsDe(galeria).sort()).toEqual(fotosDeX1.map((foto) => foto.id).sort());
    const meses = new Set(galeria.multimedia.map((foto) => foto.mes));
    expect([...meses].sort()).toEqual(['2025-12', '2026-09', '2026-10', '2026-11']);
    const autores = new Set(galeria.multimedia.map((foto) => `${foto.subidoPor.nombres} ${foto.subidoPor.apellidos}`));
    expect(autores).toEqual(
      new Set([
        `${esc.E1.nombres} ${esc.E1.apellidos}`,
        `${esc.E2.nombres} ${esc.E2.apellidos}`,
        `${esc.e.adminA.nombres} ${esc.e.adminA.apellidos}`,
      ]),
    );
  });

  it('las ordena por mes descendente, por subidaEn descendente y por id; subidaEn es la fecha de subida de cada foto', async () => {
    const galeria = galeriaDe(await pedir(RUTA_MI_GALERIA));

    const esperado = [...fotosDeX1]
      .sort(
        (a, b) =>
          b.anio * 100 + b.mes - (a.anio * 100 + a.mes) ||
          b.creadaEn.getTime() - a.creadaEn.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((foto) => foto.id);
    expect(idsDe(galeria)).toEqual(esperado);
    for (const foto of galeria.multimedia) {
      const sembrada = fotosDeX1.find((s) => s.id === foto.id)!;
      expect(new Date(foto.subidaEn).getTime()).toBe(sembrada.creadaEn.getTime());
      expect(foto.mes).toBe(`${sembrada.anio}-${String(sembrada.mes).padStart(2, '0')}`);
    }
  });

  it('con la sesión de X1 no aparece nada de X2 y su archivo y su miniatura responden 404; con la de X2, al revés', async () => {
    const deX1 = galeriaDe(await pedir(RUTA_MI_GALERIA, x1.cookie));
    const deX2 = galeriaDe(await pedir(RUTA_MI_GALERIA, x2.cookie));

    expect(idsDe(deX1)).not.toContain(fotoDeX2.id);
    expect(idsDe(deX2)).toEqual([fotoDeX2.id]);
    for (const [cookie, id] of [
      [x1.cookie, fotoDeX2.id],
      [x2.cookie, fotosDeX1[0]!.id],
    ] as const) {
      for (const ruta of [rutaMiArchivo(id), rutaMiMiniatura(id)]) {
        const respuesta = await pedir(ruta, cookie);
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([404, 'NO_ENCONTRADO']);
      }
    }
  });

  describe('041b, criterio 45: las pendientes y las rechazadas no existen para la familia', () => {
    beforeEach(exigirModeloDe041b);

    const propia = (estado: 'PENDIENTE' | 'RECHAZADA') =>
      sembrarFoto(ctx, { academiaId: A(), alumnoId: x1.alumnoId, subidoPor: esc.E1.id, estado });

    it('no salen en la galería y su archivo y su miniatura responden 404 aunque tenga el id', async () => {
      const ocultas = [await propia('PENDIENTE'), await propia('RECHAZADA')];

      const galeria = galeriaDe(await pedir(RUTA_MI_GALERIA));

      expect(idsDe(galeria).sort()).toEqual(fotosDeX1.map((foto) => foto.id).sort());
      for (const foto of ocultas) {
        for (const ruta of [rutaMiArchivo(foto.id), rutaMiMiniatura(foto.id)]) {
          const respuesta = await pedir(ruta);
          expect([respuesta.status, codigoDe(respuesta)], `${foto.estado} ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
        }
      }
    });

    it('la respuesta es idéntica byte a byte antes y después de que E1 suba una y de que recepción la rechace', async () => {
      await exigirFuncionalidadDe041b(ctx);
      const antes = await pedir(RUTA_MI_GALERIA);
      expect(antes.status, antes.texto.slice(0, 200)).toBe(200);

      const subida = await subirMultimedia(ctx, x1.alumnoId, { cookie: sesiones.e1 });
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
      const conPendiente = await pedir(RUTA_MI_GALERIA);
      const id = (subida.body as unknown as { multimedia: { id: string } }).multimedia.id;
      const rechazo = await pedir(rutaRechazarFoto(id), sesiones.secretaria, 'POST', {
        motivo: 'La foto no se ve bien',
      });
      expect(rechazo.status, rechazo.texto.slice(0, 200)).toBe(200);
      const conRechazada = await pedir(RUTA_MI_GALERIA);

      expect(conPendiente.texto, 'con la pendiente').toBe(antes.texto);
      expect(conRechazada.texto, 'con la rechazada').toBe(antes.texto);
    });
  });

  describe('el consentimientoImagen de la respuesta', () => {
    it.each([
      ['aceptado en la inscripción', 'aceptada', true],
      ['sin fila IMAGEN', 'ninguna', false],
      ['con la fila de la inscripción en aceptado = false', 'rechazada', false],
    ] as const)('un alumno con el consentimiento %s: %s', async (_nombre, imagen, esperado) => {
      const alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], imagen });

      const galeria = galeriaDe(await pedir(RUTA_MI_GALERIA, alumno.cookie));

      expect(galeria.consentimientoImagen).toBe(esperado);
      expect(galeria.multimedia).toEqual([]);
    });

    it('después de que recepción registre la revocación es false, y después de una nueva autorización, true', async () => {
      const alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id] });
      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: false,
        aceptadoEn: new Date('2026-11-10T15:00:00.000Z'),
      });
      expect(galeriaDe(await pedir(RUTA_MI_GALERIA, alumno.cookie)).consentimientoImagen).toBe(false);

      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: true,
        aceptadoEn: new Date('2026-11-12T15:00:00.000Z'),
      });

      expect(galeriaDe(await pedir(RUTA_MI_GALERIA, alumno.cookie)).consentimientoImagen).toBe(true);
    });
  });

  describe('el alumno de la sesión', () => {
    it('una cuenta ALUMNO sin ficha de alumno recibe 404 NO_ENCONTRADO, el mismo cuerpo de /api/mi-carnet, en las tres rutas', async () => {
      const carnet = await pedir(RUTA_MI_CARNET, sesiones.alumno);
      expect([carnet.status, codigoDe(carnet)], 'control: el carnet').toEqual([404, 'NO_ENCONTRADO']);

      for (const ruta of [RUTA_MI_GALERIA, rutaMiArchivo(fotosDeX1[0]!.id), rutaMiMiniatura(fotosDeX1[0]!.id)]) {
        const respuesta = await pedir(ruta, sesiones.alumno);

        expect([respuesta.status, respuesta.texto], ruta).toEqual([404, carnet.texto]);
      }
    });

    it('un alumno INACTIVO ve su galería y sus archivos (DR-4 de 011)', async () => {
      const inactivo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      const foto = await sembrarFoto(ctx, { academiaId: A(), alumnoId: inactivo.alumnoId, subidoPor: esc.E1.id });

      const galeria = await pedir(RUTA_MI_GALERIA, inactivo.cookie);
      const archivo = await ctx.http.get(rutaMiArchivo(foto.id), { cookie: inactivo.cookie });

      expect(idsDe(galeriaDe(galeria))).toEqual([foto.id]);
      expect(archivo.status).toBe(200);
      expect(archivo.cuerpo.equals(foto.bytes)).toBe(true);
    });

    it('un alumno que pasó a CLIENTE después de tener cuenta recibe 404 como en el resto del panel', async () => {
      await fijarQr(A(), x1.alumnoId, { token: null });
      await cambiarAlumno(A(), x1.alumnoId, { estado: 'CLIENTE' });

      const respuesta = await pedir(RUTA_MI_GALERIA, x1.cookie);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('es de solo lectura (D-14)', () => {
    it('20 lecturas de las tres rutas de /api/mi-panel/multimedia no cambian ninguna tabla, ningún archivo ni dejan auditoría', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());
      const rutas = [RUTA_MI_GALERIA, rutaMiArchivo(fotosDeX1[0]!.id), rutaMiMiniatura(fotosDeX1[0]!.id)];

      for (let vez = 0; vez < 20; vez += 1) {
        for (const ruta of rutas) {
          const respuesta = await ctx.http.get(ruta, { cookie: x1.cookie });
          expect(respuesta.status, `vez ${vez + 1} ${ruta}: ${respuesta.texto.slice(0, 120)}`).toBe(200);
        }
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      '%s sobre las tres rutas responde 404 como una ruta inexistente (con y sin cuerpo) y no cambia nada',
      async (metodo) => {
        const antes = await instantanea();
        const foto = fotosDeX1[0]!.id;
        const rutas = [RUTA_MI_GALERIA, rutaMiArchivo(foto), rutaMiMiniatura(foto), rutaMiArchivo(randomUUID())];

        for (const ruta of rutas) {
          for (const cuerpo of [undefined, {}, { aceptado: false, alumnoId: x2.alumnoId }]) {
            const inexistente = await pedir('/api/mi-panel/ruta-que-no-existe-014', x1.cookie, metodo, cuerpo);
            const respuesta = await pedir(ruta, x1.cookie, metodo, cuerpo);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${metodo} ${ruta}: ${respuesta.texto.slice(0, 160)}`,
            ).toEqual([404, 'NO_ENCONTRADO']);
            expect(respuesta.texto, `${metodo} ${ruta}`).toBe(inexistente.texto);
          }
        }
        expect(await instantanea()).toEqual(antes);
      },
    );
  });
});
