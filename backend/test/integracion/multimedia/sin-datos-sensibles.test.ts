// spec: 014-multimedia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  cuerpoConsentimiento,
  exigirFuncionalidadDe014,
  type FotoSembrada,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { pedirCrudo, sembrarDatosSensibles } from '../../utilidades/escenario-panel';

// Criterio 20 (crítico, RNF-05, Ley 29733, DR-1 de 012): lo que no llevan las respuestas. Con textos únicos sembrados (DNI, fecha de nacimiento, teléfono, correo y dirección del alumno; apoderado; ficha médica; QR; foto del carnet; la IP y la versión de los consentimientos; el DNI y el correo del entrenador): ninguna respuesta nueva los lleva, ni `archivo_clave`, `miniatura_clave`, `estado`,
// `clave_idempotencia`, `eliminada_por`, el id de quien subió o borró, ni datos de otros alumnos. La galería del alumno tampoco lleva `subidasDelMes`.
// Lecturas estrictas elegidas: se siembran dos alumnos de E1 con todos los datos sensibles (X, con fotos de E1 y del administrador y un consentimiento de la inscripción; Y, con una foto), así que cada respuesta también se comprueba contra lo del otro alumno; «ninguna respuesta nueva» son las listas del administrador y de E1, la galería del alumno, la subida (201), el borrado (204), la consulta y el registro del consentimiento, las
// respuestas del archivo (solo las cabeceras: el cuerpo es una imagen) y los errores (403 y 404); los identificadores que sí pueden salir son el del alumno de la dirección (o de la sesión) y los ids de sus fotos; los nombres de quien subió sí salen (`subidoPor`), pero no su id ni su DNI; el nombre de quien registró el consentimiento no sale; las claves de las filas (`estado`, `archivoClave`, `miniaturaClave`,
// `claveIdempotencia`, `eliminadaPor`, `eliminadaEn`, `archivosBorradosEn`, `registradoPor`) no son claves de ninguna respuesta (se buscan como texto entrecomillado).

const CLAVES_DE_LA_FILA = [
  'estado',
  'archivoClave',
  'miniaturaClave',
  'archivo_clave',
  'miniatura_clave',
  'claveIdempotencia',
  'clave_idempotencia',
  'eliminadaPor',
  'eliminada_por',
  'eliminadaEn',
  'archivosBorradosEn',
  'registradoPor',
  'registrado_por',
  'subidoPorId',
  'academiaId',
  'academia_id',
];

describe('lo que no llevan las respuestas nuevas (criterio 20)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x: AlumnoDeAsistencia;
  let y: AlumnoDeAsistencia;
  let fotoDeX: FotoSembrada;
  let fotoDelAdmin: FotoSembrada;
  let fotoDeY: FotoSembrada;
  let sensibles: { textos: string[]; identificadores: string[] };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const A = esc.e.A.id;
    x = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ximena',
      apellidos: 'ConDatosXZq',
    });
    y = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1b.id],
      conApoderado: true,
      fechaNacimiento: '2012-02-20',
      nombres: 'Yago',
      apellidos: 'ConDatosYZq',
    });
    for (const alumno of [x, y]) {
      await ejecutarComo(
        'propietario',
        `UPDATE alumnos SET grado_colegio = 'SECUNDARIA_4'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A, alumno.alumnoId],
        { academiaId: A },
      );
    }
    // `sembrarDatosSensibles` deja en cada alumno un consentimiento `IMAGEN` aceptado (con su IP y su versión únicas): así los dos pueden recibir fotos.
    const deX = await sembrarDatosSensibles(esc, x, { n: 1, conApoderado: true });
    const deY = await sembrarDatosSensibles(esc, y, { n: 2, conApoderado: true });
    sensibles = {
      textos: [...deX.textos, ...deY.textos, '2013-08-17', '2012-02-20', 'SECUNDARIA_4'],
      identificadores: [...deX.identificadores, ...deY.identificadores],
    };
    await exigirFuncionalidadDe014(ctx);
    fotoDeX = await sembrarFoto(ctx, { academiaId: A, alumnoId: x.alumnoId, subidoPor: esc.E1.id });
    fotoDelAdmin = await sembrarFoto(ctx, { academiaId: A, alumnoId: x.alumnoId, subidoPor: esc.e.adminA.id });
    fotoDeY = await sembrarFoto(ctx, { academiaId: A, alumnoId: y.alumnoId, subidoPor: esc.E1.id });
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (metodo: string, ruta: string, cookie: string, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
  /** Los DNI que ninguna respuesta lleva: el de los dos alumnos, el de E1 y E2 y los de recepción. */
  const dnis = () => [x.dni, y.dni, esc.E1.dni, esc.E2.dni, esc.e.secretariaA.dni, esc.e.adminA.dni];
  /** Los textos sembrados y los DNI, más los de las claves del almacén y los de la fila. */
  const prohibidos = () => [
    ...sensibles.textos,
    ...dnis(),
    fotoDeX.archivoClave,
    fotoDeX.miniaturaClave,
    fotoDelAdmin.archivoClave,
    fotoDelAdmin.miniaturaClave,
    fotoDeY.archivoClave,
    fotoDeY.miniaturaClave,
    fotoDeX.claveIdempotencia,
    fotoDelAdmin.claveIdempotencia,
    'academias/',
    '/multimedia/',
  ];
  /** Los identificadores sembrados y los de quienes subieron o borraron, menos los que la ruta sí lleva. */
  const identificadoresSin = (propios: readonly string[]) =>
    [...sensibles.identificadores, esc.E1.id, esc.E2.id, esc.e.adminA.id, esc.e.secretariaA.id].filter(
      (id) => !propios.includes(id),
    );
  const sinClavesDeLaFila = (texto: string, nombre: string) => {
    for (const clave of CLAVES_DE_LA_FILA) {
      expect(texto, `${nombre} lleva la clave «${clave}»`).not.toContain(`"${clave}"`);
    }
  };

  it('GET /api/multimedia/alumnos/{id} (administrador): trae los datos de las fotos y de quien las subió (solo nombres), y nada de lo sembrado, de las claves ni de Y', async () => {
    const respuesta = await pedir('GET', rutaLista(x.alumnoId), sesiones.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto, 'trae datos: las dos fotos y el nombre de quien subió').toContain(fotoDeX.id);
    expect(respuesta.texto).toContain(fotoDelAdmin.id);
    expect(respuesta.texto).toContain(esc.E1.apellidos);
    sinNinguno(respuesta.texto, prohibidos(), 'lista del administrador');
    sinNinguno(
      respuesta.texto,
      identificadoresSin([x.alumnoId, fotoDeX.id, fotoDelAdmin.id]),
      'lista del administrador',
    );
    sinNinguno(respuesta.texto, ['ConDatosYZq', y.alumnoId, fotoDeY.id], 'lista del administrador (el otro alumno)');
    sinClavesDeLaFila(respuesta.texto, 'la lista del administrador');
  });

  it('GET /api/multimedia/alumnos/{id} (E1): solo las que subió, sin ninguno de los textos sembrados, de las claves ni de Y, y sin las del administrador', async () => {
    const respuesta = await pedir('GET', rutaLista(x.alumnoId), sesiones.e1);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto).toContain(fotoDeX.id);
    expect(respuesta.texto, 'no trae la del administrador').not.toContain(fotoDelAdmin.id);
    sinNinguno(respuesta.texto, prohibidos(), 'lista de E1');
    sinNinguno(respuesta.texto, identificadoresSin([x.alumnoId, fotoDeX.id]), 'lista de E1');
    sinNinguno(
      respuesta.texto,
      ['ConDatosYZq', y.alumnoId, fotoDeY.id, esc.e.adminA.apellidos],
      'lista de E1 (el otro alumno y el administrador)',
    );
    sinClavesDeLaFila(respuesta.texto, 'la lista de E1');
  });

  it('GET /api/mi-panel/multimedia: las de X de los dos autores, sin subidasDelMes, sin ningún dato sembrado, sin claves y sin nada de Y', async () => {
    const respuesta = await pedir('GET', RUTA_MI_GALERIA, x.cookie);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto).toContain(fotoDeX.id);
    expect(respuesta.texto).toContain(fotoDelAdmin.id);
    expect(respuesta.texto, 'la galería no lleva subidasDelMes').not.toMatch(/subidasDelMes|usadas|maximo/);
    sinNinguno(respuesta.texto, prohibidos(), 'galería del alumno');
    sinNinguno(respuesta.texto, identificadoresSin([fotoDeX.id, fotoDelAdmin.id]), 'galería del alumno');
    sinNinguno(respuesta.texto, ['ConDatosYZq', y.alumnoId, fotoDeY.id], 'galería del alumno (el otro alumno)');
    sinClavesDeLaFila(respuesta.texto, 'la galería del alumno');
  });

  it('POST /api/multimedia/alumnos/{id} (201): la foto nueva con su id, su mes y quien la subió por su nombre; nada más', async () => {
    const respuesta = await subirMultimedia(ctx, x.alumnoId, { cookie: sesiones.e1 });

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(201);
    sinNinguno(respuesta.texto, prohibidos(), 'subida');
    sinNinguno(respuesta.texto, identificadoresSin([]), 'subida');
    sinNinguno(
      respuesta.texto,
      ['ConDatosYZq', y.alumnoId, fotoDeY.id, x.alumnoId],
      'subida (ni el alumno: la respuesta es solo la foto)',
    );
    sinClavesDeLaFila(respuesta.texto, 'la subida');
  });

  it('DELETE /api/multimedia/{id} (204) no lleva cuerpo alguno', async () => {
    const respuesta = await pedir('DELETE', rutaBorrar(fotoDeX.id), sesiones.e1);

    expect(respuesta.status).toBe(204);
    expect(respuesta.texto).toBe('');
  });

  it('GET y POST /api/alumnos/{id}/consentimiento-imagen: sin la IP, la versión, quién lo registró (ni su nombre, ni su id, ni su DNI) ni ningún otro dato sembrado', async () => {
    const consulta = await pedir('GET', rutaConsentimiento(x.alumnoId), sesiones.secretaria);
    const registro = await pedir(
      'POST',
      rutaConsentimiento(x.alumnoId),
      sesiones.secretaria,
      cuerpoConsentimiento(false),
    );
    const despues = await pedir('GET', rutaConsentimiento(x.alumnoId), sesiones.admin);

    for (const [nombre, respuesta] of [
      ['la consulta', consulta],
      ['el registro', registro],
      ['la consulta de después', despues],
    ] as const) {
      expect([200, 201], `${nombre}: ${respuesta.texto.slice(0, 300)}`).toContain(respuesta.status);
      sinNinguno(respuesta.texto, prohibidos(), nombre);
      sinNinguno(
        respuesta.texto,
        [
          ...identificadoresSin([x.alumnoId]),
          esc.e.secretariaA.nombres,
          esc.e.secretariaA.apellidos,
          esc.e.adminA.apellidos,
        ],
        `${nombre} (quién registró)`,
      );
      sinNinguno(respuesta.texto, ['ConDatosYZq', y.alumnoId], `${nombre} (el otro alumno)`);
      sinClavesDeLaFila(respuesta.texto, nombre);
    }
  });

  it('las cabeceras de los archivos no llevan claves, rutas ni datos del alumno; los errores (403 y 404) tampoco', async () => {
    const respuestas = [
      await ctx.http.get(`/api/multimedia/${fotoDeX.id}/archivo`, { cookie: sesiones.e1 }),
      await ctx.http.get(`/api/multimedia/${fotoDeX.id}/miniatura`, { cookie: sesiones.admin }),
      await ctx.http.get(`/api/mi-panel/multimedia/${fotoDeX.id}/archivo`, { cookie: x.cookie }),
      await ctx.http.get(`/api/multimedia/${fotoDeY.id}/archivo`, { cookie: sesiones.e2 }),
      await ctx.http.get(`/api/mi-panel/multimedia/${fotoDeY.id}/archivo`, { cookie: x.cookie }),
      await ctx.http.get(rutaLista(x.alumnoId), { cookie: sesiones.secretaria }),
      await ctx.http.get(rutaLista(x.alumnoId), { cookie: x.cookie }),
      await ctx.http.get(RUTA_MI_GALERIA, { cookie: sesiones.e1 }),
    ];

    for (const respuesta of respuestas) {
      const visto = `${respuesta.headers.get('content-type')?.startsWith('image/') ? '' : respuesta.texto}\n${JSON.stringify(
        Object.fromEntries(respuesta.headers.entries()),
      )}`;
      sinNinguno(visto, prohibidos(), `HTTP ${respuesta.status}`);
      sinNinguno(
        visto,
        identificadoresSin([]).filter((id) => id !== x.alumnoId),
        `HTTP ${respuesta.status}`,
      );
      sinNinguno(visto, ['ConDatosXZq', 'ConDatosYZq'], `HTTP ${respuesta.status} (nombres de alumnos)`);
    }
  });
});
