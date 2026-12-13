// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppInscripciones,
  AHORA_005,
  codigoDe,
  contarFilasDeInscripciones,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  instantaneaDeInscripciones,
  type Objeto,
  type RespuestaApi,
  sembrarSolicitud,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import { contarAuditoria, cookieDeUsuario, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 33 de la 023b (crítico, D-23, D-35; DT-9 del plan): `GET /api/solicitudes?buscar=…` corre en la misma consulta de la academia de la sesión, con RLS: nunca
// devuelve solicitudes de otra academia, ni con un código, DNI o nombre que existe en otra. `%`, `_` y `\` se buscan como texto (escapados en el `LIKE`): `buscar=%%` no
// lista todo. El texto viaja como parámetro, nunca concatenado en el SQL. `ENTRENADOR` y `ALUMNO` siguen recibiendo 403 en esta ruta (`REGISTRAR_INSCRIPCION_Y_COBRO`).
// Del criterio 32 (que define qué coincide) se usa solo lo que hace falta para que estas pruebas distingan «no encontró» de «no filtró»: el código `AQ-XXXXXX`,
// `AQXXXXXX` o `XXXXXX`, el DNI de 8 dígitos exacto y las palabras del nombre sin distinguir mayúsculas ni tildes, combinados con el filtro de estado.

const PLAN = { clasesTotales: 12, clasesPorMesPlan: 12, precioPlan: '120.00', monto: '120.00' };
const comoTexto = (r: RespuestaApi): string => r.texto;

describe('búsqueda en la lista de solicitudes: aislamiento y comodines (criterio 33)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  const cookies = {} as Record<RolUsuario | 'ADMIN_B', string>;
  let valeria: SolicitudSembrada;
  let jose: SolicitudSembrada;
  let marguion: SolicitudSembrada;
  let maria: SolicitudSembrada;
  let juanPorcentaje: SolicitudSembrada;
  let juanPerez: SolicitudSembrada;
  let luciaBarra: SolicitudSembrada;
  let camilaCancelada: SolicitudSembrada;
  let clonDeB: SolicitudSembrada;
  let rosalindaDeB: SolicitudSembrada;

  beforeAll(async () => {
    ctx = await crearAppInscripciones({ ahora: AHORA_005 });
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
    cookies.ADMIN = cookieDeUsuario(e.adminA, AHORA_005);
    cookies.SECRETARIA = cookieDeUsuario(e.secretariaA, AHORA_005);
    cookies.ENTRENADOR = cookieDeUsuario(e.entrenadorA, AHORA_005);
    cookies.ALUMNO = cookieDeUsuario(e.alumnoA, AHORA_005);
    cookies.ADMIN_B = cookieDeUsuario(e.adminB, AHORA_005);
    const deA = { planId: e.plan.id, claseIds: [e.lunes.id], ...PLAN };
    const deB = { planId: e.planB.id, claseIds: [e.lunesB.id], ...PLAN };
    valeria = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-7K3M9P',
      dni: '12345678',
      nombres: 'Valeria',
      apellidos: 'Mendoza Salas',
    });
    jose = await sembrarSolicitud(e.A.id, {
      ...deA,
      codigo: 'AQ-2H4J6R',
      dni: '23456789',
      nombres: 'José',
      apellidos: 'Núñez Peña',
    });
    marguion = await sembrarSolicitud(e.A.id, { ...deA, nombres: 'Mar_a', apellidos: 'Lopez' });
    maria = await sembrarSolicitud(e.A.id, { ...deA, nombres: 'Maria', apellidos: 'Lopez' });
    juanPorcentaje = await sembrarSolicitud(e.A.id, { ...deA, nombres: 'Juan%Perez', apellidos: 'Soto' });
    juanPerez = await sembrarSolicitud(e.A.id, { ...deA, nombres: 'Juan', apellidos: 'Perez Soto' });
    luciaBarra = await sembrarSolicitud(e.A.id, { ...deA, nombres: 'Lucia\\Paz', apellidos: 'Rios' });
    camilaCancelada = await sembrarSolicitud(e.A.id, {
      ...deA,
      estado: 'CANCELADA',
      nombres: 'Camila',
      apellidos: 'Cancelada Vera',
    });
    // En B: el mismo código y el mismo DNI que Valeria (cada academia tiene los suyos) y una persona con otro nombre, código y DNI.
    clonDeB = await sembrarSolicitud(e.B.id, {
      ...deB,
      codigo: 'AQ-7K3M9P',
      dni: '12345678',
      nombres: 'Zoila',
      apellidos: 'Ramos Clon',
    });
    rosalindaDeB = await sembrarSolicitud(e.B.id, {
      ...deB,
      codigo: 'AQ-9B8C7D',
      dni: '45678901',
      nombres: 'Rosalinda',
      apellidos: 'Quispe Huanca',
    });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const buscar = (texto: string, resto = '', cookie = cookies.ADMIN): Promise<RespuestaApi> =>
    ctx.http.get(`/api/solicitudes?buscar=${encodeURIComponent(texto)}${resto}`, { cookie });
  const ids = (respuesta: RespuestaApi): string[] => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return (respuesta.body?.['solicitudes'] as Objeto[]).map((s) => s['id'] as string);
  };

  describe('el texto filtra de verdad (control de las demás pruebas)', () => {
    it.each([
      ['el código con guion', 'AQ-7K3M9P'],
      ['el código sin guion', 'AQ7K3M9P'],
      ['solo los seis caracteres', '7K3M9P'],
      ['el código en minúsculas y con espacios alrededor', '  aq-7k3m9p  '],
      ['el DNI', '12345678'],
      ['el nombre', 'valeria'],
      ['el nombre y el apellido, en otro orden y en mayúsculas', 'SALAS VALERIA'],
    ])('%s encuentra solo a Valeria', async (_nombre, texto) => {
      expect(ids(await buscar(texto))).toEqual([valeria.solicitudId]);
    });

    it('el nombre se busca sin tildes ni mayúsculas', async () => {
      expect(ids(await buscar('jose nunez'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('PEÑA'))).toEqual([jose.solicitudId]);
      expect(ids(await buscar('pena'))).toEqual([jose.solicitudId]);
    });

    it('el DNI y el código coinciden exactos: un DNI de 7 dígitos, un código de 5 o uno con otro carácter al final no encuentran nada', async () => {
      for (const texto of ['1234567', '7K3M9', 'AQ-7K3M9', 'AQ-7K3M9Q']) {
        expect(ids(await buscar(texto)), texto).toEqual([]);
      }
    });

    it('se combina con el filtro de estado: lo cancelada no sale con el estado por omisión y sí con CANCELADAS y TODAS', async () => {
      expect(ids(await buscar('camila'))).toEqual([]);
      expect(ids(await buscar('camila', '&estado=CANCELADAS'))).toEqual([camilaCancelada.solicitudId]);
      expect(ids(await buscar('camila', '&estado=TODAS'))).toEqual([camilaCancelada.solicitudId]);
      expect(ids(await buscar('valeria', '&estado=CANCELADAS'))).toEqual([]);
    });
  });

  describe('aislamiento entre academias (D-23)', () => {
    it('un código, un DNI o un nombre que solo existen en B no devuelven nada a A: ni la solicitud ni sus datos', async () => {
      for (const texto of [rosalindaDeB.codigo, 'AQ9B8C7D', '9B8C7D', rosalindaDeB.dni, 'rosalinda', 'quispe huanca']) {
        for (const estado of ['', '&estado=TODAS', '&estado=CANCELADAS', '&estado=VENCIDAS']) {
          const respuesta = await buscar(texto, estado);

          expect(ids(respuesta), `${texto}${estado}`).toEqual([]);
          for (const ajeno of [rosalindaDeB.solicitudId, rosalindaDeB.dni, 'Rosalinda', 'Quispe']) {
            expect(comoTexto(respuesta), `${texto}${estado}`).not.toContain(ajeno);
          }
        }
      }
    });

    it('el mismo código y el mismo DNI en las dos academias: cada una encuentra solo el suyo', async () => {
      expect(clonDeB.codigo).toBe(valeria.codigo);
      expect(clonDeB.dni).toBe(valeria.dni);

      for (const texto of [valeria.codigo, valeria.dni]) {
        const enA = await buscar(texto, '&estado=TODAS');
        const enB = await buscar(texto, '&estado=TODAS', cookies.ADMIN_B);

        expect(ids(enA), texto).toEqual([valeria.solicitudId]);
        expect(comoTexto(enA)).not.toContain('Zoila');
        expect(ids(enB), texto).toEqual([clonDeB.solicitudId]);
        expect(comoTexto(enB)).not.toContain('Valeria');
      }
    });

    it('B sí encuentra lo suyo, y A no encuentra nada de B con el nombre de B ni con un parámetro de academia en la dirección', async () => {
      expect(ids(await buscar('rosalinda', '', cookies.ADMIN_B))).toEqual([rosalindaDeB.solicitudId]);

      for (const resto of [`&academiaId=${e.B.id}`, `&academia_id=${e.B.id}`, `&estado=TODAS&academiaId=${e.B.id}`]) {
        const respuesta = await buscar('rosalinda', resto);
        expect(ids(respuesta), resto).toEqual([]);
        expect(comoTexto(respuesta)).not.toContain(rosalindaDeB.solicitudId);
      }
    });

    it('los comodines tampoco cruzan academias: «%%», «_» y un patrón que calzaría con B no traen nada de B', async () => {
      for (const texto of ['%%', '__', 'ros%', 'r_salinda', '%linda']) {
        const respuesta = await buscar(texto, '&estado=TODAS');
        ids(respuesta);
        expect(comoTexto(respuesta), texto).not.toContain(rosalindaDeB.solicitudId);
        expect(comoTexto(respuesta), texto).not.toContain(clonDeB.solicitudId);
        expect(comoTexto(respuesta), texto).not.toContain('Rosalinda');
      }
    });
  });

  describe('comodines del LIKE y texto malicioso', () => {
    it('«%%» no lista todo: se busca como el texto «%%» y no hay nadie con ese nombre', async () => {
      expect((await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: cookies.ADMIN })).status).toBe(200);

      expect(ids(await buscar('%%', '&estado=TODAS'))).toEqual([]);
      expect(ids(await buscar('%%'))).toEqual([]);
      expect(ids(await buscar('%%%%%%%%'))).toEqual([]);
      expect(ids(await buscar('AQ-%%%%%%'))).toEqual([]);
    });

    it('«_» es un carácter más y no «cualquier carácter»: «mar_a» encuentra a Mar_a y no a Maria', async () => {
      expect(ids(await buscar('mar_a'))).toEqual([marguion.solicitudId]);
      expect(ids(await buscar('mar_a'))).not.toContain(maria.solicitudId);
      expect(ids(await buscar('__'))).toEqual([]);
    });

    it('«%» es un carácter más y no «cualquier cosa»: «n%p» encuentra a Juan%Perez y no a Juan Perez Soto', async () => {
      expect(ids(await buscar('n%p'))).toEqual([juanPorcentaje.solicitudId]);
      expect(ids(await buscar('n%p'))).not.toContain(juanPerez.solicitudId);
      expect(ids(await buscar('%'.repeat(2)))).toEqual([]);
    });

    it('«\\» es un carácter más: «a\\» y «lucia\\paz» encuentran a Lucia\\Paz, y la barra sola o doble no rompe ni lista todo', async () => {
      expect(ids(await buscar('a\\'))).toEqual([luciaBarra.solicitudId]);
      expect(ids(await buscar('lucia\\paz'))).toEqual([luciaBarra.solicitudId]);
      expect(ids(await buscar('\\\\'))).toEqual([]);
      expect(ids(await buscar('\\%'))).toEqual([]);
      expect(ids(await buscar('\\_'))).toEqual([]);
    });

    it('el código con un comodín al final no encuentra el código: «AQ-7K3M9_» y «AQ-7K3M9%» no traen a Valeria', async () => {
      expect(ids(await buscar('AQ-7K3M9_'))).toEqual([]);
      expect(ids(await buscar('AQ-7K3M9%'))).toEqual([]);
      expect(ids(await buscar('7K3M9_'))).toEqual([]);
      expect(ids(await buscar('1234567_'))).toEqual([]);
      expect(ids(await buscar('1234567%'))).toEqual([]);
    });

    it('un texto con comillas y SQL viaja como parámetro: 200 sin resultados, no se rompe ninguna tabla ni se lista todo', async () => {
      const antes = {
        a: await instantaneaDeInscripciones(e.A.id),
        b: await instantaneaDeInscripciones(e.B.id),
        filas: await contarFilasDeInscripciones(e.A.id),
        auditoria: await contarAuditoria(e.A.id),
      };

      for (const texto of [
        "' OR '1'='1",
        "x' OR 1=1 --",
        "'; DROP TABLE solicitudes_inscripcion; --",
        "') UNION SELECT * FROM solicitudes_inscripcion --",
        '$1 $2 {x}',
      ]) {
        const respuesta = await buscar(texto, '&estado=TODAS');

        expect(ids(respuesta), texto).toEqual([]);
        expect(comoTexto(respuesta), texto).not.toContain(rosalindaDeB.solicitudId);
      }

      expect(ids(await buscar('valeria'))).toEqual([valeria.solicitudId]);
      expect(await instantaneaDeInscripciones(e.A.id)).toBe(antes.a);
      expect(await instantaneaDeInscripciones(e.B.id)).toBe(antes.b);
      expect(await contarFilasDeInscripciones(e.A.id)).toEqual(antes.filas);
      expect(await contarAuditoria(e.A.id)).toBe(antes.auditoria);
    });
  });

  describe('permisos', () => {
    it.each(['ENTRENADOR', 'ALUMNO'] as const)(
      '%s recibe 403 SIN_PERMISO con la búsqueda, sin datos de solicitudes',
      async (rol) => {
        expect((await buscar('valeria')).status, 'control: el ADMIN sí puede buscar').toBe(200);

        for (const texto of ['valeria', 'AQ-7K3M9P', '12345678', '%%']) {
          const respuesta = await buscar(texto, '&estado=TODAS', cookies[rol]);

          expect(respuesta.status, `${rol} ${texto}: ${respuesta.texto}`).toBe(403);
          expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
          expect(respuesta.texto).not.toMatch(/Valeria|Mendoza|AQ-|12345678/);
        }
      },
    );

    it.each(['ENTRENADOR', 'ALUMNO'] as const)(
      '%s recibe 403 y no 400 aunque el texto de búsqueda no sea válido: el permiso se comprueba antes',
      async (rol) => {
        expect((await buscar('valeria')).status, 'control').toBe(200);

        for (const texto of ['a', 'x'.repeat(61), 'a\u0007b']) {
          const respuesta = await buscar(texto, '', cookies[rol]);

          expect(respuesta.status, `${rol} ${JSON.stringify(texto)}`).toBe(403);
          expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
        }
      },
    );

    it('sin sesión, 401 NO_AUTENTICADO; ADMIN y SECRETARIA sí buscan', async () => {
      const sin = await ctx.http.get(`/api/solicitudes?buscar=${encodeURIComponent('valeria')}`);

      expect(sin.status, sin.texto).toBe(401);
      expect(codigoDe(sin)).toBe('NO_AUTENTICADO');
      expect(sin.texto).not.toMatch(/Valeria|AQ-/);
      for (const rol of ['ADMIN', 'SECRETARIA'] as const) {
        expect(ids(await buscar('valeria', '', cookies[rol])), rol).toEqual([valeria.solicitudId]);
      }
    });
  });

  it('buscar no escribe ni audita', async () => {
    const antes = {
      a: await instantaneaDeInscripciones(e.A.id),
      auditoria: await contarAuditoria(e.A.id),
    };

    for (const texto of ['valeria', '%%', 'AQ-7K3M9P', 'rosalinda']) expect((await buscar(texto)).status).toBe(200);

    expect(await instantaneaDeInscripciones(e.A.id)).toBe(antes.a);
    expect(await contarAuditoria(e.A.id)).toBe(antes.auditoria);
  });
});
