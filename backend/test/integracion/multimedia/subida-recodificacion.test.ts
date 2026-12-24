// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 39): la foto de un entrenador queda `PENDIENTE` y la del administrador `VISIBLE`, con él como quien resolvió.)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  CLAVES_DE_MULTIMEDIA,
  CLAVES_DEL_AUTOR,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  fotoPorId,
  leerClave,
  MES_ACTUAL,
  multimediaDe,
  type MultimediaApi,
  prepararEscenarioDeMultimedia,
  rutaArchivo,
  rutaMiniatura,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { sinTablas } from '../../utilidades/escenario-evaluaciones';
import { cargarSharp, jpeg, metadatosDe, png, TEXTO_MARCADO } from '../../utilidades/inscripciones-005b';

// Criterio 9 (crítico, HU-22, RNF-05: fotos de menores): `POST /api/multimedia/alumnos/{id}` con la imagen como cuerpo binario (`image/jpeg` o `image/png`) y `X-Clave-Idempotencia`, para un alumno que la sesión puede subir y con consentimiento, responde 201 con `{ multimedia }` (`id`, `mes` (M de Lima), `tipo`, `ancho`, `alto`, `subidaEn`,
// `subidoPor` con `nombres` y `apellidos`). Lo guardado nunca es el archivo subido: la foto se recodifica como JPEG de como mucho 1 600 píxeles de lado mayor y la miniatura de como mucho 400, sin agrandar, con la orientación aplicada y sin metadatos (EXIF, GPS, XMP, ICC, comentarios). Una foto con coordenadas GPS y un comentario marcado en su EXIF, un PNG con
// un trozo `tEXt` marcado y un JPEG con datos después de `FF D9` se guardan sin ellos; 3 000 × 2 000 → 1 600 × 1 067 y 400 × 267; 300 × 200 no se agranda; la orientación EXIF 6 se aplica. No cambia `alumnos`, matrículas, clases, asistencias, evaluaciones ni pagos.
// Lecturas estrictas elegidas: «lo guardado» son los archivos de las dos claves de la fila (se leen del almacén de pruebas); «sin metadatos» es que `sharp(...).metadata()` no da `exif`, `xmp`, `icc`, `iptc` ni `orientation`, y los bytes no contienen el texto marcado, `Exif`, `ns.adobe.com`, `tEXt`, `IEND` ni lo pegado después del final; el lado mayor es min(límite, lado mayor ya orientado) con una
// tolerancia de 1 píxel en el lado menor; la respuesta repite el ancho y el alto de la foto guardada (no los del archivo subido); «no cambia nada más» es la instantánea de todas las tablas menos `multimedia`, que incluye `auditoria` (la subida no se audita, DR-4); el archivo y la miniatura que sirven las rutas del criterio 19 son los guardados.

describe('la subida recodifica la imagen sin metadatos y la guarda con dos claves (criterio 9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'RecodificaZq' });
    await exigirFuncionalidadDe014(ctx);
    await exigirModeloDe041b();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  /** Sube la imagen como E1 y devuelve la foto de la respuesta, la fila y los dos archivos guardados. */
  async function subirYLeer(cuerpo: Buffer, tipo: 'image/jpeg' | 'image/png', cookie: string = sesiones.e1) {
    const respuesta = await subirMultimedia(ctx, alumno.alumnoId, { cookie, cuerpo, tipo });
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(201);
    const foto = (respuesta.body as unknown as { multimedia: MultimediaApi }).multimedia;
    const fila = (await fotoPorId(A(), foto.id))!;
    expect(fila, 'la fila de la foto').toBeDefined();
    return {
      respuesta,
      foto,
      fila,
      guardada: leerClave(ctx.raiz, fila.archivo_clave),
      miniatura: leerClave(ctx.raiz, fila.miniatura_clave),
    };
  }

  /** Lo que vale para cualquier archivo guardado (la foto o la miniatura). */
  async function comprobarGuardado(guardado: Buffer, subido: Buffer, nombre: string): Promise<void> {
    expect([...guardado.subarray(0, 3)], `${nombre}: empieza con FF D8 FF`).toEqual([0xff, 0xd8, 0xff]);
    const metadatos = await metadatosDe(guardado);
    expect(metadatos.format, nombre).toBe('jpeg');
    for (const metadato of ['exif', 'icc', 'iptc', 'xmp', 'orientation'] as const) {
      expect(metadatos[metadato], `${nombre} lleva ${metadato}`).toBeUndefined();
    }
    expect(guardado.equals(subido), `${nombre} es el archivo original`).toBe(false);
    for (const texto of [
      TEXTO_MARCADO,
      'Exif',
      'ns.adobe.com',
      'COLA-',
      'PK\u0003\u0004',
      'tEXt',
      'IEND',
      'POLIGLOTA',
    ]) {
      expect(guardado.includes(Buffer.from(texto, 'latin1')), `${nombre} contiene ${JSON.stringify(texto)}`).toBe(
        false,
      );
    }
  }

  it('el administrador y E1 reciben 201 con la foto en su forma exacta: mes en curso, tipo FOTO, las medidas de lo guardado, la fecha y el nombre de quien la subió', async () => {
    const delE1 = await subirYLeer(png(400, 300), 'image/png');
    const delAdmin = await subirYLeer(await jpeg(500, 400), 'image/jpeg', sesiones.admin);

    for (const { foto, fila } of [delE1, delAdmin]) {
      expect(Object.keys(foto).sort()).toEqual(CLAVES_DE_MULTIMEDIA);
      expect(Object.keys(foto.subidoPor).sort()).toEqual(CLAVES_DEL_AUTOR);
      expect(foto).toMatchObject({ mes: MES_ACTUAL, tipo: 'FOTO', ancho: fila.ancho, alto: fila.alto });
      expect(Number.isNaN(Date.parse(foto.subidaEn)), `subidaEn «${foto.subidaEn}» es una fecha`).toBe(false);
      expect(fila).toMatchObject({ anio: 2026, mes: 11, tipo: 'FOTO', alumno_id: alumno.alumnoId });
    }
    expect(delE1.fila).toMatchObject({ estado: 'PENDIENTE', resuelta_por: null, resuelta_en: null });
    expect(delAdmin.fila).toMatchObject({ estado: 'VISIBLE', resuelta_por: esc.e.adminA.id });
    expect(delAdmin.fila.resuelta_en?.getTime()).toBe(AHORA_012.getTime());
    expect(delE1.foto.subidoPor).toEqual({ nombres: esc.E1.nombres, apellidos: esc.E1.apellidos });
    expect(delE1.fila.subido_por).toBe(esc.E1.id);
    expect(delAdmin.foto.subidoPor).toEqual({ nombres: esc.e.adminA.nombres, apellidos: esc.e.adminA.apellidos });
    expect(delAdmin.fila.subido_por).toBe(esc.e.adminA.id);
    expect(archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId)).toHaveLength(4);
  });

  it('una foto JPEG con coordenadas GPS, comentario, XMP y perfil de color se guarda sin ninguno de ellos (la foto y la miniatura)', async () => {
    const subido = await jpeg(1200, 900, { gps: true, comentario: TEXTO_MARCADO, xmp: TEXTO_MARCADO, icc: true });
    const original = await metadatosDe(subido);
    // Control de la propia prueba: lo subido sí lleva los metadatos.
    expect(original.exif, 'la foto de prueba no lleva EXIF').toBeDefined();
    expect(original.xmp, 'la foto de prueba no lleva XMP').toBeDefined();
    expect(original.icc, 'la foto de prueba no lleva perfil de color').toBeDefined();
    expect(subido.includes(Buffer.from(TEXTO_MARCADO))).toBe(true);

    const { guardada, miniatura } = await subirYLeer(subido, 'image/jpeg');

    await comprobarGuardado(guardada, subido, 'la foto');
    await comprobarGuardado(miniatura, subido, 'la miniatura');
    const medidas = await metadatosDe(guardada);
    expect([medidas.width, medidas.height]).toEqual([1200, 900]);
  });

  it('un PNG con un trozo tEXt con el texto marcado se guarda como JPEG sin ese texto (la foto y la miniatura)', async () => {
    const subido = png(1000, 700, { texto: TEXTO_MARCADO });
    expect(subido.includes(Buffer.from(TEXTO_MARCADO))).toBe(true);

    const { guardada, miniatura } = await subirYLeer(subido, 'image/png');

    await comprobarGuardado(guardada, subido, 'la foto');
    await comprobarGuardado(miniatura, subido, 'la miniatura');
  });

  it('un JPEG con datos después del final de la imagen (FF D9) se guarda sin ellos y las dos terminan en FF D9', async () => {
    const subido = await jpeg(600, 400, { despues: Buffer.from(`COLA-DEL-JPEG ${TEXTO_MARCADO}`) });
    expect(subido.includes(Buffer.from('COLA-DEL-JPEG'))).toBe(true);

    const { guardada, miniatura } = await subirYLeer(subido, 'image/jpeg');

    await comprobarGuardado(guardada, subido, 'la foto');
    await comprobarGuardado(miniatura, subido, 'la miniatura');
    expect([...guardada.subarray(guardada.length - 2)], 'la foto termina en FF D9').toEqual([0xff, 0xd9]);
    expect([...miniatura.subarray(miniatura.length - 2)], 'la miniatura termina en FF D9').toEqual([0xff, 0xd9]);
  });

  it('un archivo poliglota (un PNG válido con otro contenido pegado después de IEND) se guarda solo como la imagen recodificada', async () => {
    const pegado = Buffer.concat([
      Buffer.from('PK\u0003\u0004', 'latin1'),
      Buffer.from(`POLIGLOTA ${TEXTO_MARCADO} contenido de otro formato`, 'latin1'),
    ]);
    const subido = png(300, 200, { despues: pegado });

    const { guardada, miniatura } = await subirYLeer(subido, 'image/png');

    await comprobarGuardado(guardada, subido, 'la foto');
    await comprobarGuardado(miniatura, subido, 'la miniatura');
  });

  it.each([
    ['3000 × 2000: la foto a 1 600 × 1 067 y la miniatura a 400 × 267', 3000, 2000, [1600, 1067], [400, 267]],
    ['2000 × 3000 (vertical): 1 067 × 1 600 y 267 × 400', 2000, 3000, [1067, 1600], [267, 400]],
    ['1600 × 1200 (el borde de la foto): 1 600 × 1 200 y 400 × 300', 1600, 1200, [1600, 1200], [400, 300]],
    ['300 × 200 no se agranda: 300 × 200 las dos', 300, 200, [300, 200], [300, 200]],
    ['400 × 400 (el borde de la miniatura): 400 × 400 las dos', 400, 400, [400, 400], [400, 400]],
  ] as const)('un JPEG de %s', async (_nombre, ancho, alto, foto, miniatura) => {
    const {
      guardada,
      miniatura: guardadaMiniatura,
      foto: respuesta,
      fila,
    } = await subirYLeer(await jpeg(ancho, alto), 'image/jpeg');

    const medidasFoto = await metadatosDe(guardada);
    const medidasMiniatura = await metadatosDe(guardadaMiniatura);
    expect([medidasFoto.width, medidasFoto.height], 'la foto').toEqual(foto);
    expect([medidasMiniatura.width, medidasMiniatura.height], 'la miniatura').toEqual(miniatura);
    expect([respuesta.ancho, respuesta.alto], 'la respuesta repite las medidas de la foto guardada').toEqual(foto);
    expect([fila.ancho, fila.alto], 'la fila guarda las medidas de la foto guardada').toEqual(foto);
  });

  it('la orientación EXIF 6 se aplica: un JPEG de 600 × 400 con orientación 6 se guarda de 400 × 600 (miniatura de 267 × 400), sin orientación, y la respuesta dice 400 × 600', async () => {
    const subido = await jpeg(600, 400, { orientacion: 6 });
    expect((await metadatosDe(subido)).orientation, 'la foto de prueba no lleva orientación').toBe(6);

    const { guardada, miniatura, foto } = await subirYLeer(subido, 'image/jpeg');

    const medidas = await metadatosDe(guardada);
    expect([medidas.width, medidas.height]).toEqual([400, 600]);
    expect(medidas.orientation).toBeUndefined();
    const medidasMiniatura = await metadatosDe(miniatura);
    expect(
      [medidasMiniatura.width, medidasMiniatura.height],
      'la miniatura también va girada y su lado mayor es como mucho 400 (400 × 600 → 267 × 400)',
    ).toEqual([267, 400]);
    expect([foto.ancho, foto.alto]).toEqual([400, 600]);
  });

  it('una foto de la cámara de 4000 × 3000 (dentro del límite de la API) se guarda a 1 600 × 1 200 y a 400 × 300', async () => {
    const subido = await jpeg(4000, 3000, { gps: true });

    const { guardada, miniatura } = await subirYLeer(subido, 'image/jpeg');

    expect(subido.length, 'la foto de prueba cabe en el límite de 5 MB').toBeLessThanOrEqual(5_242_880);
    const medidas = await metadatosDe(guardada);
    expect([medidas.width, medidas.height]).toEqual([1600, 1200]);
    const medidasMiniatura = await metadatosDe(miniatura);
    expect([medidasMiniatura.width, medidasMiniatura.height]).toEqual([400, 300]);
  });

  it('la imagen guardada conserva la imagen: el color promedio sigue siendo el de la foto subida', async () => {
    const { guardada, miniatura } = await subirYLeer(
      await jpeg(500, 500, { color: { r: 200, g: 40, b: 40 } }),
      'image/jpeg',
    );

    const sharp = await cargarSharp();
    for (const archivo of [guardada, miniatura]) {
      const { channels } = await sharp(archivo).stats();
      const [rojo, verde, azul] = channels.map((canal) => canal.mean);
      expect(rojo).toBeGreaterThan(170);
      expect(verde).toBeLessThan(80);
      expect(azul).toBeLessThan(80);
    }
  });

  it('las rutas de archivo y miniatura sirven exactamente lo guardado, y la foto guardada nunca es el archivo subido', async () => {
    const subido = await jpeg(800, 600, { gps: true, comentario: TEXTO_MARCADO });

    const { foto, guardada, miniatura } = await subirYLeer(subido, 'image/jpeg');

    const archivo = await ctx.http.get(rutaArchivo(foto.id), { cookie: sesiones.e1 });
    const delaMiniatura = await ctx.http.get(rutaMiniatura(foto.id), { cookie: sesiones.e1 });
    expect(archivo.cuerpo.equals(guardada)).toBe(true);
    expect(delaMiniatura.cuerpo.equals(miniatura)).toBe(true);
    expect(guardada.equals(subido)).toBe(false);
    expect(guardada.includes(Buffer.from(TEXTO_MARCADO))).toBe(false);
  });

  it('subir una foto no cambia alumnos, matrículas, clases, asistencias, evaluaciones, pagos, consentimientos ni la auditoría: solo agrega la fila de multimedia y sus dos archivos', async () => {
    const antes = sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia']);

    await subirYLeer(png(400, 300), 'image/png');

    expect(sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia'])).toEqual(antes);
    expect(await multimediaDe(A(), alumno.alumnoId)).toHaveLength(1);
    expect(archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId)).toHaveLength(2);
  });
});
