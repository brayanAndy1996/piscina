// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { edadEnFecha } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { HOY_012 } from '../../utilidades/escenario-entrenador';
import { codigoDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { filaValida, insertarFila, type RespuestaApi } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  buscarAlumnos,
  cookieDelAlumno041,
  type Escenario041,
  RUTA_BUSCAR,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 6 (crítico; D-43): `POST /api/mis-alumnos/buscar` con `{ texto }` (de 3 a 60 caracteres y al menos una palabra de 3 o más) responde 200 con
// `{ alumnos: [{ id, nombres, apellidos, edad, nivel }], hayMas }`: solo alumnos visibles de la academia, como mucho 20, por apellidos, nombres e id. No
// distingue mayúsculas ni tildes, y `%`, `_` y `\` son texto. El texto va en el cuerpo, no en la dirección, y no queda en ningún registro.
// Criterio 7 (crítico; Ley 29733): no hay lista sin texto, ni páginas, ni total: solo `hayMas`. `"a e i"`, `"  "`, un texto de 2 letras, sin texto o con otra
// clave es 400 `SOLICITUD_INVALIDA`. Buscar un DNI real, su apellido junto al DNI o un teléfono da una lista vacía: la búsqueda no lee esas columnas. `ADMIN`,
// `SECRETARIA` y `ALUMNO`, 403. (El límite de 30 búsquedas por minuto está en `buscador-limite.test.ts`: necesita el almacén de límites real.)

interface Encontrado {
  id: string;
  nombres: string;
  apellidos: string;
  edad: number;
  nivel: string;
}

interface Resultado {
  alumnos: Encontrado[];
  hayMas: boolean;
}

describe('el buscador de alumnos del entrenador (041a, criterios 6 y 7)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario041;
  let sesiones: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'debug', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    sesiones = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function sembrar(
    nombres: string,
    apellidos: string,
    opciones: { estado?: string; academia?: 'A' | 'B'; nivel?: string; nacimiento?: string; id?: string } = {},
  ): Promise<string> {
    const { estado = 'ALUMNO_ACTIVO', academia = 'A', nivel = 'BASICO', nacimiento = '2000-01-15' } = opciones;
    const id = opciones.id ?? randomUUID();
    await insertarFila('propietario', 'alumnos', esc.e[academia].id, {
      ...(await filaValida('alumnos', {})),
      id,
      nombres,
      apellidos,
      estado,
      nivel,
      fecha_nacimiento: nacimiento,
    });
    return id;
  }

  const buscar = (texto: string, cookie: string | undefined = sesiones.e1) => buscarAlumnos(ctx, cookie, texto);

  function resultadoDe(respuesta: RespuestaApi): Resultado {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const resultado = respuesta.body as unknown as Resultado;
    expect(Object.keys(resultado).sort()).toEqual(['alumnos', 'hayMas']);
    for (const alumno of resultado.alumnos) {
      expect(Object.keys(alumno).sort()).toEqual(['apellidos', 'edad', 'id', 'nivel', 'nombres']);
    }
    return resultado;
  }

  const idsDe = async (texto: string): Promise<string[]> =>
    resultadoDe(await buscar(texto)).alumnos.map((alumno) => alumno.id);

  describe('a quién encuentra (criterio 6)', () => {
    it('devuelve id, nombres, apellidos, edad y nivel, de cualquier entrenador o sin entrenador, también con la mensualidad vencida', async () => {
      const id = await sembrar('Nadia', 'Exacta Unica', { nivel: 'INTERMEDIO', nacimiento: '2012-11-16' });

      expect(resultadoDe(await buscar('Exacta'))).toEqual({
        alumnos: [
          {
            id,
            nombres: 'Nadia',
            apellidos: 'Exacta Unica',
            edad: edadEnFecha('2012-11-16', HOY_012),
            nivel: 'INTERMEDIO',
          },
        ],
        hayMas: false,
      });
      expect(await idsDe('Primera')).toEqual([esc.x1.alumnoId]);
      expect(await idsDe('Segunda')).toEqual([esc.x2.alumnoId]);
      expect(await idsDe('Sinprofesor')).toEqual([esc.sinEntrenador.alumnoId]);
      expect(await idsDe('Vencido')).toEqual([esc.vencido.alumnoId]);
    });

    it('ni CLIENTE, ni INACTIVO, ni alumnos de B', async () => {
      const activo = await sembrar('Activa', 'Estadozq');
      const vencida = await sembrar('Vencida', 'Estadozq', { estado: 'ALUMNO_VENCIDO' });
      await sembrar('Cliente', 'Estadozq', { estado: 'CLIENTE' });
      await sembrar('Inactiva', 'Estadozq', { estado: 'INACTIVO' });
      await sembrar('Deotra', 'Estadozq', { academia: 'B' });

      expect(await idsDe('Estadozq')).toEqual([activo, vencida]);
      expect(await idsDe('Cliente Zq')).toEqual([]);
      expect(await idsDe('Inactiva Zq')).toEqual([]);
      expect(await idsDe('Forastera')).toEqual([]);
    });

    it('no distingue mayúsculas ni tildes (ni la ñ), tampoco si el nombre se guardó en NFD, y cada palabra puede estar en cualquier parte', async () => {
      const ana = await sembrar('Ana María', 'Pérez Soto');
      const jose = await sembrar('José', 'Muñoz Álvarez');
      const raul = await sembrar('Raúl'.normalize('NFD'), 'Ibáñez Quispe'.normalize('NFD'));

      for (const texto of ['perez', 'PÉREZ', 'PeReZ', 'perez ana', 'soto maria', '  Pérez   Ana  ']) {
        expect(await idsDe(texto), texto).toEqual([ana]);
      }
      expect(await idsDe('munoz alvarez')).toEqual([jose]);
      expect(await idsDe('MUÑOZ')).toEqual([jose]);
      expect(await idsDe('jose')).toEqual([jose]);
      expect(await idsDe('raul ibanez')).toEqual([raul]);
      expect(await idsDe('Raúl')).toEqual([raul]);
      expect(await idsDe('perez alvarez'), 'todas las palabras tienen que estar').toEqual([]);
    });

    it('`%`, `_` y `\\` son texto, no comodines', async () => {
      const porciento = await sembrar('Uno', 'Cien%to');
      await sembrar('Dos', 'Cienxto');
      const guion = await sembrar('Tres', 'Bajo_guion');
      await sembrar('Cuatro', 'Bajoxguion');
      const barra = await sembrar('Cinco', 'Barra\\inversa');

      expect(await idsDe('Cien%to')).toEqual([porciento]);
      expect(await idsDe('Bajo_guion')).toEqual([guion]);
      expect(await idsDe('Barra\\inversa')).toEqual([barra]);
      for (const texto of ['%%%', '___', '%_%', '\\\\\\', '.*.', '(((']) {
        expect(resultadoDe(await buscar(texto)), texto).toEqual({ alumnos: [], hayMas: false });
      }
    });

    it('ordena por apellidos, nombres e id', async () => {
      const carlaMayor = await sembrar('Carla', 'Castro Ordenzq', { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' });
      const beto = await sembrar('Beto', 'Bravo Ordenzq');
      const carlaMenor = await sembrar('Carla', 'Castro Ordenzq', { id: '00000000-0000-4000-8000-000000000001' });
      const zoe = await sembrar('Zoe', 'Abad Ordenzq');
      const ana = await sembrar('Ana', 'Bravo Ordenzq');

      expect(await idsDe('Ordenzq')).toEqual([zoe, ana, beto, carlaMenor, carlaMayor]);
    });

    it('como mucho 20, los primeros en el orden, y `hayMas` solo si quedan más', async () => {
      const veinte: string[] = [];
      for (let i = 1; i <= 20; i++) veinte.push(await sembrar(`N${String(i).padStart(2, '0')}`, 'Numerosozq'));

      const exactos = resultadoDe(await buscar('Numerosozq'));
      expect(exactos.alumnos.map((alumno) => alumno.id)).toEqual(veinte);
      expect(exactos.hayMas).toBe(false);

      await sembrar('N99', 'Numerosozq');
      await sembrar('N98', 'Numerosozq');
      const masDeVeinte = resultadoDe(await buscar('Numerosozq'));
      expect(masDeVeinte.alumnos.map((alumno) => alumno.id)).toEqual(veinte);
      expect(masDeVeinte.hayMas).toBe(true);
    });

    it('acepta un texto de 3 y de 60 caracteres, y palabras cortas junto a una de 3', async () => {
      for (const texto of ['ana', 'a'.repeat(60), 'de ana', 'a e ana']) {
        const respuesta = await buscar(texto);
        expect(respuesta.status, `«${texto}»: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }
    });

    it('el texto va en el cuerpo y no queda en ningún registro, tampoco si la petición es inválida', async () => {
      lineas.length = 0;

      expect((await buscar('Zorrilandia Primera')).status).toBe(200);
      expect((await buscarAlumnos(ctx, sesiones.e1, { texto: 'Otrorrilandia', pagina: 2 })).status).toBe(400);
      expect((await buscar('Primera', sesiones.secretaria)).status).toBe(403);

      expect(lineas.length, 'hay líneas en debug').toBeGreaterThan(0);
      const registro = lineas.join('\n');
      for (const texto of ['Zorrilandia', 'Otrorrilandia', 'Primera']) {
        expect(registro, texto).not.toContain(texto);
      }
      const enLaDireccion = await ctx.http.post(`${RUTA_BUSCAR}?texto=Primera`, undefined, { cookie: sesiones.e1 });
      expect([enLaDireccion.status, codigoDe(enLaDireccion)]).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('no sirve para copiar el padrón (criterio 7)', () => {
    const invalidos: [string, unknown][] = [
      ['sin cuerpo', undefined],
      ['un cuerpo vacío', {}],
      ['un texto nulo', { texto: null }],
      ['un número', { texto: 12345 }],
      ['una lista', { texto: ['ana'] }],
      ['un texto vacío', { texto: '' }],
      ['solo espacios', { texto: '  ' }],
      ['muchos espacios', { texto: '      ' }],
      ['dos letras', { texto: 'an' }],
      ['dos letras con espacios', { texto: '  an  ' }],
      ['tres letras sueltas', { texto: 'a e i' }],
      ['dos palabras de dos letras', { texto: 'de la' }],
      ['61 caracteres', { texto: 'a'.repeat(61) }],
      ['con `pagina`', { texto: 'ana', pagina: 2 }],
      ['con `limite`', { texto: 'ana', limite: 100 }],
      ['con `academiaId`', { texto: 'ana', academiaId: randomUUID() }],
      ['con `estado`', { texto: 'ana', estado: 'INACTIVO' }],
    ];

    it.each(invalidos)('%s: 400 SOLICITUD_INVALIDA', async (_nombre, cuerpo) => {
      const respuesta = await ctx.http.post(RUTA_BUSCAR, cuerpo, { cookie: sesiones.e1 });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
    });

    it('un DNI real, el apellido junto al DNI, un teléfono o un correo dan una lista vacía (la misma que un texto que no está)', async () => {
      const nada = await buscar('Nadieconesenombre');
      expect(resultadoDe(nada)).toEqual({ alumnos: [], hayMas: false });
      expect(await idsDe('Primera'), 'control: X1 sí aparece por su apellido').toEqual([esc.x1.alumnoId]);

      for (const texto of [
        esc.x1.dni,
        `Primera ${esc.x1.dni}`,
        `${esc.x1.dni} Primera`,
        '987654321',
        'alumno@ejemplo.invalid',
        esc.x1.alumnoId,
      ]) {
        const respuesta = await buscar(texto.slice(0, 60));
        expect([respuesta.status, respuesta.texto], texto).toEqual([200, nada.texto]);
      }
    });

    it('la búsqueda no lee el DNI, el teléfono, el correo, la dirección ni el grado, y no escribe nada', async () => {
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const { resultado, sentencias } = await grabarSentencias(() => buscar(`Primera ${esc.x1.dni}`));

      expect(resultado.status, resultado.texto.slice(0, 300)).toBe(200);
      const deAlumnos = sentencias.filter(
        (sentencia) => /^\s*(select|with)\b/i.test(sentencia) && /\balumnos\b/.test(sentencia),
      );
      expect(deAlumnos.length, 'control: se lee a los alumnos').toBeGreaterThan(0);
      for (const sentencia of deAlumnos.filter((una) => !/\busuarios\b/.test(una))) {
        expect(sentencia).not.toMatch(/\b(dni|telefono|correo|direccion|grado_colegio)\b/);
      }
      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    });

    it('ADMIN, SECRETARIA y ALUMNO reciben 403 SIN_PERMISO, y sin sesión 401; ningún cuerpo trae alumnos', async () => {
      expect((await buscar('Primera')).status, 'control: E1 sí puede').toBe(200);
      for (const [nombre, cookie, estado, codigo] of [
        ['administrador', sesiones.admin, 403, 'SIN_PERMISO'],
        ['secretaria', sesiones.secretaria, 403, 'SIN_PERMISO'],
        ['alumno', cookieDelAlumno041(esc.x1), 403, 'SIN_PERMISO'],
        ['sin sesión', undefined, 401, 'NO_AUTENTICADO'],
      ] as const) {
        const respuesta = await pedirCrudo(ctx.app, 'POST', RUTA_BUSCAR, { cookie, cuerpo: { texto: 'Primera' } });

        expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          estado,
          codigo,
        ]);
        expect(respuesta.texto, nombre).not.toContain(esc.x1.alumnoId);
      }
    });
  });
});
