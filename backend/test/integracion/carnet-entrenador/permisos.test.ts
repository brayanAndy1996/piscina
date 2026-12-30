// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { MATRIZ_PERMISOS, puede } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppCarnet,
  cuerpoBuscar,
  cuerpoRegenerar,
  RUTA_BUSCAR,
  RUTA_MI_CARNET,
  RUTA_MI_CARNET_PDF,
  rutaCarnet,
  rutaCarnetPdf,
  rutaRegenerarQr,
} from '../../utilidades/escenario-carnet';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { png } from '../../utilidades/inscripciones-005b';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, contarAuditoria, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import { type Escenario035, sembrarAlumno, sembrarBase } from '../asistencia-entrenadores/utilidades';
import {
  AHORA_047,
  carnetEntrenadorDe,
  codigoDe,
  crearApp047,
  type Escenario047,
  instantanea047,
  prepararEscenario047,
  RUTA_CARNETS_ENTRENADORES,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  rutaFotoEntrenador,
  sembrarFoto,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterios 2 a 5 (críticos; 2.1, D-23, D-29, D-44.2, D-45.11 y 12): una sola fila nueva en la matriz, solo del entrenador; quién ve su carnet, la lista y
// el carnet de un entrenador; y el mismo 404 para cualquier `{id}` que no sea un entrenador activo de la academia, en el carnet, el PDF y la foto.

describe('el permiso propio del entrenador no abre las rutas de los alumnos (criterio 2)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    // A propósito no exige nada de la 047a: esto ya se cumple y tiene que seguir cumpliéndose después.
    esc = await sembrarBase({ conAlumnos: false });
    alumnoId = (await sembrarAlumno(esc, [esc.c1.id])).alumnoId;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 2: la matriz suma la fila MI_CARNET_DE_ENTRENADOR, solo del entrenador y con alcance PROPIO', () => {
    const matriz = MATRIZ_PERMISOS as Readonly<Record<string, unknown>>;

    expect(matriz['MI_CARNET_DE_ENTRENADOR']).toEqual({ ENTRENADOR: 'PROPIO' });
    for (const rol of ['ADMIN', 'SECRETARIA', 'ALUMNO']) expect(puede(rol, 'MI_CARNET_DE_ENTRENADOR')).toBe(false);
  });

  it('criterio 2: VER_CARNET no cambia: el entrenador sigue sin celda', () => {
    expect(MATRIZ_PERMISOS.VER_CARNET).toEqual({ ADMIN: 'TODO', SECRETARIA: 'TODO', ALUMNO: 'PROPIO' });
    expect(puede('ENTRENADOR', 'VER_CARNET')).toBe(false);
  });

  it('criterio 2: con la sesión del entrenador, todas las rutas de carnets de alumnos responden 403, también con el id de un alumno suyo, y nada cambia', async () => {
    const cookie = sesiones(ctx, esc).e1;
    const antes = await instantanea047(ctx, esc);
    const respuestas: [string, { status: number; body: Record<string, unknown> | null; texto: string }][] = [];
    for (const ruta of [rutaCarnet(alumnoId), rutaCarnetPdf(alumnoId), RUTA_MI_CARNET, RUTA_MI_CARNET_PDF]) {
      respuestas.push([`GET ${ruta}`, await ctx.http.get(ruta, { cookie })]);
    }
    for (const [ruta, cuerpo] of [
      [rutaRegenerarQr(alumnoId), cuerpoRegenerar()],
      [RUTA_BUSCAR, cuerpoBuscar('Quispe')],
      ['/api/alumnos/lista', {}],
    ] as const) {
      respuestas.push([`POST ${ruta}`, await ctx.http.post(ruta, cuerpo, { cookie })]);
    }
    respuestas.push(['PUT foto del alumno', await subirFotoDeEntrenador(ctx, `/api/alumnos/${alumnoId}/foto`, cookie)]);

    for (const [nombre, respuesta] of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
        403,
        'SIN_PERMISO',
      ]);
    }
    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 4: la secretaria sigue sin GET /api/usuarios (403) y el día de entrenadores sigue sin DNI', async () => {
    const { secretaria } = sesiones(ctx, esc);

    const usuarios = await ctx.http.get('/api/usuarios', { cookie: secretaria });
    const dia = await ctx.http.get('/api/asistencias-entrenadores', { cookie: secretaria });

    expect([usuarios.status, codigoDe(usuarios)]).toEqual([403, 'SIN_PERMISO']);
    expect(dia.status, dia.texto.slice(0, 300)).toBe(200);
    for (const entrenador of [esc.e1, esc.e2]) expect(dia.texto).not.toContain(entrenador.dni);
  });
});

describe('quién ve el carnet del entrenador (criterios 3 a 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const rutasPropias = [RUTA_MI_CARNET_ENTRENADOR, RUTA_MI_CARNET_ENTRENADOR_PDF];
  const rutasDelPersonal = () => [
    RUTA_CARNETS_ENTRENADORES,
    rutaCarnetEntrenador(esc.e1.id),
    rutaCarnetEntrenadorPdf(esc.e1.id),
  ];
  const todas = () => [...rutasPropias, ...rutasDelPersonal()];

  /** Cada ruta, con esa sesión, responde ese estado y ese código, sin DNI ni token en el cuerpo. */
  async function rechazadas(rutas: string[], cookie: string | undefined, estado: number, codigo: string) {
    for (const ruta of rutas) {
      const respuesta = await ctx.http.get(ruta, { cookie });
      expect([respuesta.status, codigoDe(respuesta)], `${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
        estado,
        codigo,
      ]);
      expect(respuesta.cacheControl, ruta).toBe('no-store');
      expect(respuesta.texto).not.toContain(esc.e1.dni);
      expect(respuesta.texto).not.toContain('AQE1:');
    }
  }

  it('criterio 3: E1 y E2 reciben cada uno su carnet y su PDF', async () => {
    const cookies = sesiones(ctx, esc);

    for (const [cookie, entrenador] of [
      [cookies.e1, esc.e1],
      [cookies.e2, esc.e2],
    ] as const) {
      const carnet = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie }));
      expect(carnet.entrenador.id).toBe(entrenador.id);
      expect(carnet.entrenador.dni).toBe(entrenador.dni);
      const pdf = await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie });
      expect(pdf.status, pdf.texto.slice(0, 300)).toBe(200);
    }
  });

  it('criterio 3: ADMIN, SECRETARIA y ALUMNO reciben 403 SIN_PERMISO en las rutas propias del entrenador', async () => {
    const cookies = sesiones(ctx, esc);

    for (const cookie of [cookies.admin, cookies.secretaria, cookies.alumno]) {
      await rechazadas(rutasPropias, cookie, 403, 'SIN_PERMISO');
    }
  });

  it('criterios 4 y 5: ADMIN y SECRETARIA ven la lista, el carnet y el PDF', async () => {
    const cookies = sesiones(ctx, esc);

    for (const cookie of [cookies.admin, cookies.secretaria]) {
      for (const ruta of rutasDelPersonal()) {
        const respuesta = await ctx.http.get(ruta, { cookie });
        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      }
    }
  });

  it('criterios 4 y 5: ENTRENADOR (también con su propio id) y ALUMNO reciben 403 SIN_PERMISO en las del personal, aunque el id no exista', async () => {
    const cookies = sesiones(ctx, esc);
    const rutas = [
      ...rutasDelPersonal(),
      rutaCarnetEntrenador(esc.e2.id),
      rutaCarnetEntrenador(randomUUID()),
      rutaCarnetEntrenador('no-es-un-uuid'),
    ];

    await rechazadas(rutas, cookies.e1, 403, 'SIN_PERMISO');
    await rechazadas(rutas, cookies.alumno, 403, 'SIN_PERMISO');
  });

  it('criterios 3 a 5: sin sesión, con la del Superadmin o con una cookie rota, 401 NO_AUTENTICADO', async () => {
    for (const cookie of [undefined, cookieDeSesion(esc.superadmin, AHORA_047), 'aq_sesion=no-es-un-token']) {
      await rechazadas(todas(), cookie, 401, 'NO_AUTENTICADO');
    }
  });

  it('criterio 3: con la contraseña por cambiar, 403 CAMBIO_DE_CLAVE_OBLIGATORIO', async () => {
    await actualizarUsuario(esc.A.id, esc.e1.id, { debe_cambiar_clave: true });
    await actualizarUsuario(esc.A.id, esc.secretaria.id, { debe_cambiar_clave: true });
    const cookies = sesiones(ctx, esc);

    await rechazadas(rutasPropias, cookies.e1, 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO');
    await rechazadas(rutasDelPersonal(), cookies.secretaria, 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO');
  });

  it('criterio 3: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA', async () => {
    await fijarEstadoDeAcademia(esc.A.id, 'SUSPENDIDA');
    const cookies = sesiones(ctx, esc);

    await rechazadas(rutasPropias, cookies.e1, 403, 'ACADEMIA_SUSPENDIDA');
    await rechazadas(rutasDelPersonal(), cookies.admin, 403, 'ACADEMIA_SUSPENDIDA');
  });

  it('criterio 3: un entrenador desactivado ya no ve su carnet (401)', async () => {
    const cookies = sesiones(ctx, esc);
    await actualizarUsuario(esc.A.id, esc.e1.id, { estado: 'INACTIVO' });

    await rechazadas(rutasPropias, cookies.e1, 401, 'NO_AUTENTICADO');
  });

  it('criterio 3: ningún parámetro, cabecera ni cuerpo cambia «mi carnet» por el de otro', async () => {
    const cookie = sesiones(ctx, esc).e1;
    await sembrarFoto(ctx, esc.A.id, esc.e2.id);
    const propio = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie }));
    expect(propio.foto).toBeNull();
    const intentos: [string, Parameters<typeof pedirCrudo>[2], Parameters<typeof pedirCrudo>[3]][] = [];
    for (const [nombre, id] of [
      ['e2', esc.e2.id],
      ['e1B', esc.e1B.id],
    ] as const) {
      intentos.push(
        [`?id=${nombre}`, `${RUTA_MI_CARNET_ENTRENADOR}?id=${id}`, { cookie }],
        [`?entrenadorId=${nombre}`, `${RUTA_MI_CARNET_ENTRENADOR}?entrenadorId=${id}`, { cookie }],
        [
          `cabeceras ${nombre}`,
          RUTA_MI_CARNET_ENTRENADOR,
          { cookie, headers: { 'x-entrenador-id': id, 'x-usuario-id': id, 'x-academia-id': esc.B.id } },
        ],
        [`cuerpo ${nombre}`, RUTA_MI_CARNET_ENTRENADOR, { cookie, cuerpo: { id, entrenadorId: id } }],
      );
    }
    intentos.push(['?academiaId=B', `${RUTA_MI_CARNET_ENTRENADOR}?academiaId=${esc.B.id}`, { cookie }]);

    for (const [nombre, ruta, opciones] of intentos) {
      const respuesta = await pedirCrudo(ctx.app, 'GET', ruta, opciones);
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      expect(respuesta.body, nombre).toEqual(propio);
    }
  });

  it('criterio 5: el personal recibe el mismo carnet que ese entrenador ve en el suyo', async () => {
    await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const cookies = sesiones(ctx, esc);
    const propio = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e1 }));
    expect(propio.foto).not.toBeNull();
    expect(propio.qr).not.toBeNull();

    for (const cookie of [cookies.admin, cookies.secretaria]) {
      const delPersonal = carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie }));
      expect(delPersonal).toEqual(propio);
    }
  });

  it('criterio 5: un id que no es un entrenador activo de la academia responde el mismo 404, con el mismo cuerpo, en el carnet, el PDF y la foto, y nada cambia', async () => {
    const { alumnoId } = await sembrarAlumno(esc, [esc.c1.id]);
    await sembrarFoto(ctx, esc.A.id, esc.e2.id);
    await sembrarFoto(ctx, esc.B.id, esc.e1B.id);
    await actualizarUsuario(esc.A.id, esc.e2.id, { estado: 'INACTIVO' });
    const cookies = sesiones(ctx, esc);
    const ids: [string, string][] = [
      ['no es UUID', 'no-es-un-uuid'],
      ['no existe', randomUUID()],
      ['un entrenador de B', esc.e1B.id],
      ['un alumno', alumnoId],
      ['la cuenta de un alumno', esc.alumnoUsuario.id],
      ['una secretaria', esc.secretaria.id],
      ['un administrador', esc.admin.id],
      ['un entrenador desactivado', esc.e2.id],
    ];
    const antes = await instantanea047(ctx, esc);
    const auditoriaAntes = await contarAuditoria(esc.A.id);
    const cuerpos = new Set<string>();

    for (const cookie of [cookies.admin, cookies.secretaria]) {
      for (const [nombre, id] of ids) {
        const respuestas = [
          await ctx.http.get(rutaCarnetEntrenador(id), { cookie }),
          await ctx.http.get(rutaCarnetEntrenadorPdf(id), { cookie }),
          await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(id), cookie, { cuerpo: png(100, 100) }),
        ];
        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
          cuerpos.add(respuesta.texto);
        }
      }
    }

    expect([...cuerpos], 'todos los 404 tienen el mismo cuerpo').toHaveLength(1);
    expect(await instantanea047(ctx, esc)).toBe(antes);
    expect(await contarAuditoria(esc.A.id)).toBe(auditoriaAntes);
  });
});
