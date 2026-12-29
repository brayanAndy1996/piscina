// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 37 a 39; D-43 y P-4): la secretaria entra a las lecturas (404 con los ids de la otra academia), se suman fotos `PENDIENTE` de las dos y la subida del entrenador queda `PENDIENTE`.)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  cuerpoConsentimiento,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FotoSembrada,
  galeriaDe,
  leerConsentimientosDeImagen,
  leerMultimedia,
  listaDe,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  rutaMiArchivo,
  rutaMiniatura,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { sinNinguno } from '../../utilidades/escenario-entrenador';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 8 (crítico, D-23, D-28): la persona P (mismo DNI, D-28) es entrenadora en A y en B, y la persona Q es alumna en A y en B, con fotos en las dos. Con la sesión de A: ninguna ruta nueva trae ni sirve nada de B; los ids de alumnos y de archivos de B responden 404; la subida y el borrado con ids de B no escriben en B ni
// tocan archivos de B; el consentimiento de Q en B no cuenta en A; la galería de Q en A no trae fotos de B. Con la transacción de A, la lectura de `multimedia` con ids de B no devuelve filas (RLS). La tarea de limpieza (criterio 25) procesa cada academia en su propia transacción y nunca borra un archivo de otra academia (se prueba en `limpieza.test.ts`).
// Suspender B no cambia las respuestas de A.
// Lecturas estrictas elegidas: P y Q tienen el mismo nombre y el mismo DNI en las dos (son la misma persona) y las dos academias se distinguen por el apellido del alumno, la clase (día y hora) y los ids; «no trae ni sirve nada de B» es que el cuerpo no contiene ningún id, apellido ni clave de B y que los bytes de B no salen;
// «no escribe en B» es la instantánea de todas las tablas de B y de los archivos de B igual antes y después; la RLS se comprueba con el rol de la aplicación y el contexto de A (con y sin el filtro de academia) y, como control, con el contexto de B; una sesión firmada con el usuario de B y la academia de A (o al revés) no entra.

const DNI_DE_P = '33000011';
const DNI_DE_Q = '33000012';

describe('la misma persona entrenadora y la misma persona alumna en dos academias no mezclan datos (criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let enA: UsuarioDePrueba;
  let enB: UsuarioDePrueba;
  let claseDeA: ClaseDePrueba;
  let claseDeB: ClaseDePrueba;
  let qEnA: AlumnoDeAsistencia;
  let qEnB: AlumnoDeAsistencia;
  let sinImagenEnA: AlumnoDeAsistencia;
  let fotoQA: FotoSembrada;
  let fotoQB: FotoSembrada;
  let pendienteQA: FotoSembrada;
  let pendienteQB: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const entrenadora = (academiaId: string) =>
      crearUsuarioDePrueba({
        academiaId,
        rol: 'ENTRENADOR',
        dni: DNI_DE_P,
        nombres: 'Paula',
        apellidos: 'PersonaDobleZq',
      });
    enA = await entrenadora(esc.e.A.id);
    enB = await entrenadora(esc.e.B.id);
    claseDeA = await crearClaseDePrueba(esc.e.A.id, enA.id, {
      nivel: 'AVANZADO',
      dia_semana: 5,
      hora_inicio: '19:00',
    });
    claseDeB = await crearClaseDePrueba(esc.e.B.id, enB.id, {
      nivel: 'AVANZADO',
      dia_semana: 2,
      hora_inicio: '18:00',
    });
    qEnA = await crearAlumnoDe014(esc, {
      claseIds: [claseDeA.id],
      dni: DNI_DE_Q,
      nombres: 'Quena',
      apellidos: 'AlumnaDobleZq',
    });
    qEnB = await crearAlumnoDe014(esc, {
      academia: 'B',
      claseIds: [claseDeB.id],
      dni: DNI_DE_Q,
      nombres: 'Quena',
      apellidos: 'AlumnaDobleZq',
    });
    // Un alumno de A sin consentimiento, con otra Q de B que sí lo tiene: el de B no cuenta en A.
    sinImagenEnA = await crearAlumnoDe014(esc, {
      claseIds: [claseDeA.id],
      dni: '33000013',
      nombres: 'Sofia',
      apellidos: 'SinImagenEnAZq',
      imagen: 'ninguna',
    });
    await crearAlumnoDe014(esc, {
      academia: 'B',
      claseIds: [claseDeB.id],
      dni: '33000013',
      nombres: 'Sofia',
      apellidos: 'ConImagenEnBZq',
    });
    await exigirFuncionalidadDe014(ctx);
    fotoQA = await sembrarFoto(ctx, { academiaId: esc.e.A.id, alumnoId: qEnA.alumnoId, subidoPor: enA.id });
    fotoQB = await sembrarFoto(ctx, { academiaId: esc.e.B.id, alumnoId: qEnB.alumnoId, subidoPor: enB.id });
    await exigirModeloDe041b();
    const pendiente = (academiaId: string, alumnoId: string, subidoPor: string) =>
      sembrarFoto(ctx, { academiaId, alumnoId, subidoPor, estado: 'PENDIENTE' });
    pendienteQA = await pendiente(esc.e.A.id, qEnA.alumnoId, enA.id);
    pendienteQB = await pendiente(esc.e.B.id, qEnB.alumnoId, enB.id);
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookieDeP = (academia: 'A' | 'B') =>
    cookieDeUsuario(
      academia === 'A'
        ? { id: enA.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }
        : { id: enB.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' },
      AHORA_012,
    );
  const pedir = (metodo: string, ruta: string, cookie: string, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDeMultimedia(ctx.raiz, esc.e.A.id).concat(archivosDeMultimedia(ctx.raiz, esc.e.B.id)),
  });
  const DE_B = (): string[] => [
    qEnB.alumnoId,
    qEnB.usuarioId,
    fotoQB.id,
    fotoQB.archivoClave,
    fotoQB.miniaturaClave,
    pendienteQB.id,
    pendienteQB.archivoClave,
    claseDeB.id,
    enB.id,
    esc.e.B.id,
    'ConImagenEnBZq',
  ];
  const DE_A = (): string[] => [
    qEnA.alumnoId,
    qEnA.usuarioId,
    fotoQA.id,
    fotoQA.archivoClave,
    fotoQA.miniaturaClave,
    pendienteQA.id,
    pendienteQA.archivoClave,
    claseDeA.id,
    enA.id,
    esc.e.A.id,
    'SinImagenEnAZq',
  ];

  it('las dos cuentas de P y las dos de Q son distintas, con el mismo DNI y cada una en su academia', () => {
    expect(enA.id).not.toBe(enB.id);
    expect(enA.dni).toBe(enB.dni);
    expect(qEnA.alumnoId).not.toBe(qEnB.alumnoId);
    expect(qEnA.dni).toBe(qEnB.dni);
  });

  it('con la sesión de P en A, la lista de Q es la de A y no trae nada de B, y los bytes que sirve son los de A; con la de B, al revés', async () => {
    const deA = await pedir('GET', rutaLista(qEnA.alumnoId), cookieDeP('A'));
    const deB = await pedir('GET', rutaLista(qEnB.alumnoId), cookieDeP('B'));
    const archivoA = await ctx.http.get(rutaArchivo(fotoQA.id), { cookie: cookieDeP('A') });
    const archivoB = await ctx.http.get(rutaArchivo(fotoQB.id), { cookie: cookieDeP('B') });

    expect(
      listaDe(deA)
        .multimedia.map((f) => f.id)
        .sort(),
    ).toEqual([fotoQA.id, pendienteQA.id].sort());
    sinNinguno(deA.texto, DE_B(), 'lista de A');
    expect(
      listaDe(deB)
        .multimedia.map((f) => f.id)
        .sort(),
    ).toEqual([fotoQB.id, pendienteQB.id].sort());
    sinNinguno(deB.texto, DE_A(), 'lista de B');
    expect(archivoA.cuerpo.equals(fotoQA.bytes)).toBe(true);
    expect(archivoB.cuerpo.equals(fotoQB.bytes)).toBe(true);
  });

  it('los ids de alumnos y de archivos de la otra academia responden 404 NO_ENCONTRADO en todas las rutas, y la subida, el borrado y el consentimiento no escriben en ninguna academia ni tocan sus archivos', async () => {
    const antes = await instantanea();

    for (const [cookie, ajeno, foto, ajenos, personal, secretaria, pendiente] of [
      [cookieDeP('A'), qEnB, fotoQB, DE_B(), sesiones.admin, sesiones.secretaria, pendienteQB],
      [cookieDeP('B'), qEnA, fotoQA, DE_A(), sesiones.adminB, sesiones.secretariaB, pendienteQA],
    ] as const) {
      for (const ruta of [
        rutaLista(ajeno.alumnoId),
        rutaArchivo(foto.id),
        rutaMiniatura(foto.id),
        rutaArchivo(pendiente.id),
        rutaMiniatura(pendiente.id),
      ]) {
        const respuesta = await pedir('GET', ruta, secretaria);
        expect([respuesta.status, codigoDe(respuesta)], `secretaria ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
        sinNinguno(respuesta.texto, ajenos, `secretaria ${ruta}`);
      }
      for (const [metodo, ruta] of [
        ['GET', rutaArchivo(pendiente.id)],
        ['DELETE', rutaBorrar(pendiente.id)],
      ] as const) {
        for (const quien of [cookie, personal]) {
          const respuesta = await pedir(metodo, ruta, quien);
          expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
        }
      }
      for (const [metodo, ruta, cuerpo] of [
        ['GET', rutaLista(ajeno.alumnoId), undefined],
        ['GET', rutaArchivo(foto.id), undefined],
        ['GET', rutaMiniatura(foto.id), undefined],
        ['DELETE', rutaBorrar(foto.id), undefined],
      ] as const) {
        for (const quien of [cookie, personal]) {
          const respuesta = await pedir(metodo, ruta, quien, cuerpo);

          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([404, 'NO_ENCONTRADO']);
          sinNinguno(respuesta.texto, ajenos, `${metodo} ${ruta}`);
        }
      }
      for (const quien of [cookie, personal]) {
        const subida = await subirMultimedia(ctx, ajeno.alumnoId, { cookie: quien });
        expect([subida.status, codigoDe(subida)], `subida ${ajeno.alumnoId}`).toEqual([404, 'NO_ENCONTRADO']);
        sinNinguno(subida.texto, ajenos, 'subida');
      }
    }
    for (const [cookie, ajeno] of [
      [sesiones.secretaria, qEnB],
      [sesiones.secretariaB, qEnA],
    ] as const) {
      const consulta = await pedir('GET', rutaConsentimiento(ajeno.alumnoId), cookie);
      const registro = await pedir('POST', rutaConsentimiento(ajeno.alumnoId), cookie, cuerpoConsentimiento(false));

      expect([consulta.status, codigoDe(consulta)]).toEqual([404, 'NO_ENCONTRADO']);
      expect([registro.status, codigoDe(registro)]).toEqual([404, 'NO_ENCONTRADO']);
    }

    expect(await instantanea(), 'ni una fila ni un archivo cambió, en ninguna academia').toEqual(antes);
    expect((await leerConsentimientosDeImagen(esc.e.B.id, qEnB.alumnoId)).map((fila) => fila.aceptado)).toEqual([true]);
  });

  it('el consentimiento de una persona en B no cuenta en A: sin consentimiento en A la subida es 409 SIN_CONSENTIMIENTO_DE_IMAGEN, y con la sesión de B el mismo DNI sí sube', async () => {
    const enLaA = await subirMultimedia(ctx, sinImagenEnA.alumnoId, { cookie: cookieDeP('A') });
    const delAdmin = await subirMultimedia(ctx, sinImagenEnA.alumnoId, { cookie: sesiones.admin });

    expect([enLaA.status, codigoDe(enLaA)], enLaA.texto.slice(0, 200)).toEqual([409, 'SIN_CONSENTIMIENTO_DE_IMAGEN']);
    expect([delAdmin.status, codigoDe(delAdmin)]).toEqual([409, 'SIN_CONSENTIMIENTO_DE_IMAGEN']);
    expect(await multimediaDe(esc.e.A.id, sinImagenEnA.alumnoId)).toEqual([]);
    const enLaB = await subirMultimedia(ctx, qEnB.alumnoId, { cookie: cookieDeP('B') });
    expect(enLaB.status, enLaB.texto.slice(0, 200)).toBe(201);
    const nueva = (enLaB.body as unknown as { multimedia: { id: string } }).multimedia.id;
    expect((await multimediaDe(esc.e.B.id, qEnB.alumnoId)).find((fila) => fila.id === nueva)?.estado).toBe('PENDIENTE');
  });

  it('la galería de Q en A trae solo las fotos de A y la de Q en B solo las de B, aunque comparten DNI; los archivos del otro lado son 404', async () => {
    const enLaA = await pedir('GET', RUTA_MI_GALERIA, qEnA.cookie);
    const enLaB = await pedir('GET', RUTA_MI_GALERIA, qEnB.cookie);

    expect(galeriaDe(enLaA).multimedia.map((f) => f.id)).toEqual([fotoQA.id]);
    sinNinguno(enLaA.texto, DE_B(), 'galería de Q en A');
    expect(galeriaDe(enLaB).multimedia.map((f) => f.id)).toEqual([fotoQB.id]);
    sinNinguno(enLaB.texto, DE_A(), 'galería de Q en B');
    const cruzada = await pedir('GET', rutaMiArchivo(fotoQB.id), qEnA.cookie);
    expect([cruzada.status, codigoDe(cruzada)]).toEqual([404, 'NO_ENCONTRADO']);
  });

  it('con ?academiaId, ?usuarioId, ?alumnoId y las cabeceras de B, la sesión de A sigue viendo solo A, y la de B solo B', async () => {
    for (const [cookie, propio, ajeno, otraAcademia, otroUsuario, ajenos] of [
      [cookieDeP('A'), qEnA, qEnB, esc.e.B.id, enB.id, DE_B()],
      [cookieDeP('B'), qEnB, qEnA, esc.e.A.id, enA.id, DE_A()],
    ] as const) {
      const base = rutaLista(propio.alumnoId);
      const agregados = `academiaId=${otraAcademia}&usuarioId=${otroUsuario}&alumnoId=${ajeno.alumnoId}`;

      const sin = await pedir('GET', base, cookie);
      const con = await pedir('GET', `${base}?${agregados}`, cookie);
      const conCabeceras = await pedirCrudo(ctx.app, 'GET', base, {
        cookie,
        headers: { 'x-academia-id': otraAcademia, 'x-usuario-id': otroUsuario, 'x-alumno-id': ajeno.alumnoId },
      });

      expect(sin.status, `${base}: ${sin.texto.slice(0, 200)}`).toBe(200);
      expect([con.status, con.texto], base).toEqual([200, sin.texto]);
      expect([conCabeceras.status, conCabeceras.texto], base).toEqual([200, sin.texto]);
      sinNinguno(sin.texto, ajenos, base);
    }
  });

  describe('la seguridad a nivel de fila: con la transacción de A no se ven las fotos de B', () => {
    it('las lecturas con el rol de la aplicación y la academia A, con ids de B, no devuelven filas (con y sin el filtro de academia); con la academia B sí devuelven las filas de B', async () => {
      const comoApp = (academiaId: string, sql: string, parametros: unknown[]) =>
        ejecutarComo('app', sql, parametros, { academiaId });
      const deB = (await leerMultimedia(esc.e.B.id)).map((fila) => fila.id).sort();
      const consultas: [string, string, unknown[]][] = [
        ['por id', 'SELECT id::text AS id FROM multimedia WHERE id = $1::uuid', [fotoQB.id]],
        ['por el alumno de B', 'SELECT id::text AS id FROM multimedia WHERE alumno_id = $1::uuid', [qEnB.alumnoId]],
        ['por el entrenador de B', 'SELECT id::text AS id FROM multimedia WHERE subido_por = $1::uuid', [enB.id]],
        ['por la academia de B', 'SELECT id::text AS id FROM multimedia WHERE academia_id = $1::uuid', [esc.e.B.id]],
        [
          'por su clave del almacén',
          'SELECT id::text AS id FROM multimedia WHERE archivo_clave = $1',
          [fotoQB.archivoClave],
        ],
      ];

      for (const [nombre, sql, parametros] of consultas) {
        expect((await comoApp(esc.e.A.id, sql, parametros)).rows, `${nombre} con el contexto de A`).toEqual([]);
      }
      const conB = await comoApp(esc.e.B.id, consultas[3]![1], consultas[3]![2]);
      expect(deB.length, 'control: B tiene fotos').toBeGreaterThanOrEqual(1);
      expect((conB.rows as { id: string }[]).map((fila) => fila.id).sort()).toEqual(deB);
    });

    it('una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: ni 200 ni datos de la otra academia', async () => {
      const mezclada = cookieDeUsuario({ id: enB.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }, AHORA_012);
      const alReves = cookieDeUsuario({ id: enA.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' }, AHORA_012);

      for (const ruta of [
        rutaLista(qEnA.alumnoId),
        rutaLista(qEnB.alumnoId),
        rutaArchivo(fotoQA.id),
        rutaArchivo(fotoQB.id),
      ]) {
        for (const [etiqueta, cookie, ajenos] of [
          ['usuario de B con la academia de A', mezclada, DE_B()],
          ['usuario de A con la academia de B', alReves, DE_A()],
        ] as const) {
          const respuesta = await pedir('GET', ruta, cookie);

          expect(
            [401, 404],
            `${ruta} (${etiqueta}): HTTP ${respuesta.status} ${respuesta.texto.slice(0, 200)}`,
          ).toContain(respuesta.status);
          sinNinguno(respuesta.texto, ajenos, `${ruta} (${etiqueta})`);
        }
      }
    });
  });

  describe('suspender B no cambia las respuestas de A', () => {
    it('las respuestas de A son idénticas con B suspendida; la sesión de B recibe ACADEMIA_SUSPENDIDA', async () => {
      const pedidas: [string, string, string][] = [
        ['GET', rutaLista(qEnA.alumnoId), cookieDeP('A')],
        ['GET', rutaLista(qEnA.alumnoId), sesiones.admin],
        ['GET', RUTA_MI_GALERIA, qEnA.cookie],
        ['GET', rutaConsentimiento(qEnA.alumnoId), sesiones.secretaria],
      ];
      const antes = await Promise.all(pedidas.map(([metodo, ruta, cookie]) => pedir(metodo, ruta, cookie)));
      const archivoAntes = await ctx.http.get(rutaArchivo(fotoQA.id), { cookie: cookieDeP('A') });

      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const despues = await Promise.all(pedidas.map(([metodo, ruta, cookie]) => pedir(metodo, ruta, cookie)));
      const archivoDespues = await ctx.http.get(rutaArchivo(fotoQA.id), { cookie: cookieDeP('A') });
      const deB = await Promise.all([
        pedir('GET', rutaLista(qEnB.alumnoId), cookieDeP('B')),
        pedir('GET', RUTA_MI_GALERIA, qEnB.cookie),
      ]);

      antes.forEach((respuesta, indice) => {
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect([despues[indice]?.status, despues[indice]?.texto]).toEqual([200, respuesta.texto]);
      });
      expect(archivoDespues.cuerpo.equals(archivoAntes.cuerpo)).toBe(true);
      for (const respuesta of deB) {
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      }
    });
  });
});
