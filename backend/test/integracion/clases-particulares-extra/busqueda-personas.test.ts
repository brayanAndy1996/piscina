import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  buscarPersonasApi,
  type Escenario016,
  instantaneaCompleta,
  prepararEscenarioDe016,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';

// Spec 016, criterio 7 (prueba obligatoria, no protegida): `POST /api/clases-particulares/personas` busca por DNI exacto si el texto son 8 dígitos y, si no, por nombre («nombres apellidos» o «apellidos nombres», sin
// distinguir mayúsculas y con `%`, `_` y `\` como texto literal); incluye a los `CLIENTE`, excluye a los `INACTIVO`, trae como mucho 20 con `hayMas` y no devuelve foto, ficha médica ni apoderado.

interface PersonaApi {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  estado: string;
  nivel: string;
}

describe('la búsqueda de la persona de una clase particular (criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const buscar = async (texto: string): Promise<{ personas: PersonaApi[]; hayMas: boolean }> => {
    const respuesta = await buscarPersonasApi(ctx, esc.cookies.admin, texto);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['hayMas', 'personas']);
    return respuesta.body as unknown as { personas: PersonaApi[]; hayMas: boolean };
  };
  const ids = (resultado: { personas: PersonaApi[] }) => resultado.personas.map((p) => p.id);

  describe('DNI o nombre', () => {
    it('un texto de exactamente 8 dígitos busca por ese DNI y nada más', async () => {
      const buscada = await sembrarPersona(A(), { dni: '71234567', nombres: 'Qzxana', apellidos: 'Lunaq Rojas' });
      await sembrarPersona(A(), { dni: '71234568', nombres: 'Qzxbeto', apellidos: 'Lunaq Rojas' });

      expect(ids(await buscar('71234567'))).toEqual([buscada.id]);
    });

    it('un DNI de 8 dígitos que nadie tiene no devuelve nada, aunque el texto aparezca en un nombre', async () => {
      await sembrarPersona(A(), { dni: '71234567', nombres: 'Qzxana', apellidos: 'Lunaq 99887766' });

      const resultado = await buscar('99887766');

      expect(resultado).toEqual({ personas: [], hayMas: false });
    });

    it('un texto de 7 o 9 dígitos, o con un dígito de menos o de más, no es un DNI: busca en el nombre y no encuentra el DNI parcial', async () => {
      await sembrarPersona(A(), { dni: '71234567', nombres: 'Qzxana', apellidos: 'Lunaq Rojas' });

      for (const texto of ['7123456', '712345678', '1234567', '7123 4567']) {
        expect(await buscar(texto), texto).toEqual({ personas: [], hayMas: false });
      }
    });

    it('un texto que no son 8 dígitos busca por nombre, no por DNI', async () => {
      await sembrarPersona(A(), { dni: '71234567', nombres: 'Qzxana', apellidos: 'Lunaq Rojas' });

      expect((await buscar('qzx')).personas).toHaveLength(1);
      expect((await buscar('7123')).personas).toHaveLength(0);
    });
  });

  describe('el nombre', () => {
    it('encuentra en el orden «nombres apellidos» y en el orden «apellidos nombres»', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Qzxana Lucía', apellidos: 'Lunaq Rojas' });
      await sembrarPersona(A(), { nombres: 'Qzxbeto', apellidos: 'Otero Díaz' });

      expect(ids(await buscar('Qzxana Lucía Lunaq'))).toEqual([persona.id]);
      expect(ids(await buscar('Lunaq Rojas Qzxana'))).toEqual([persona.id]);
      expect(ids(await buscar('Lucía Lunaq'))).toEqual([persona.id]);
      expect(ids(await buscar('Rojas Qzxana'))).toEqual([persona.id]);
    });

    it('un orden mezclado que no es ninguno de los dos no encuentra a la persona', async () => {
      await sembrarPersona(A(), { nombres: 'Qzxana Lucía', apellidos: 'Lunaq Rojas' });

      expect((await buscar('Lucía Qzxana')).personas).toEqual([]);
      expect((await buscar('Rojas Lunaq')).personas).toEqual([]);
    });

    it('no distingue mayúsculas de minúsculas', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Qzxana', apellidos: 'Lunaq Rojas' });

      expect(ids(await buscar('QZXANA LUNAQ'))).toEqual([persona.id]);
      expect(ids(await buscar('qzxana lunaq'))).toEqual([persona.id]);
      expect(ids(await buscar('qZxAnA'))).toEqual([persona.id]);
    });

    it('«%», «_» y «\\» son texto literal y no comodines', async () => {
      const porcentaje = await sembrarPersona(A(), { nombres: 'Qzxp', apellidos: 'Cien%Uno' });
      await sembrarPersona(A(), { nombres: 'Qzxp', apellidos: 'CienXUno' });
      const guion = await sembrarPersona(A(), { nombres: 'Qzxg', apellidos: 'Ana_Luz' });
      await sembrarPersona(A(), { nombres: 'Qzxg', apellidos: 'AnaXLuz' });
      const barra = await sembrarPersona(A(), { nombres: 'Qzxb', apellidos: 'Ana\\Luz' });
      await sembrarPersona(A(), { nombres: 'Qzxb', apellidos: 'AnaLuz' });

      expect(ids(await buscar('Cien%Uno'))).toEqual([porcentaje.id]);
      expect(ids(await buscar('Ana_Luz'))).toEqual([guion.id]);
      expect(ids(await buscar('Ana\\Luz'))).toEqual([barra.id]);
      // Solos, tampoco se comportan como «cualquier cosa»: «%%%» y «___» no traen a todos.
      expect((await buscar('%%%')).personas).toEqual([]);
      expect((await buscar('___')).personas).toEqual([]);
      expect((await buscar('\\\\\\')).personas).toEqual([]);
    });
  });

  describe('quién aparece', () => {
    it('incluye a los CLIENTE y a los alumnos activos y vencidos, y excluye a los INACTIVO, por nombre y por DNI', async () => {
      const cliente = await sembrarPersona(A(), {
        estado: 'CLIENTE',
        nombres: 'Qzxa',
        apellidos: 'Persona',
        dni: '70000001',
      });
      const activo = await sembrarPersona(A(), {
        estado: 'ALUMNO_ACTIVO',
        nombres: 'Qzxb',
        apellidos: 'Persona',
        dni: '70000002',
      });
      const vencido = await sembrarPersona(A(), {
        estado: 'ALUMNO_VENCIDO',
        nombres: 'Qzxc',
        apellidos: 'Persona',
        dni: '70000003',
      });
      const inactivo = await sembrarPersona(A(), {
        estado: 'INACTIVO',
        nombres: 'Qzxd',
        apellidos: 'Persona',
        dni: '70000004',
      });

      const porNombre = await buscar('Persona');

      expect(ids(porNombre)).toEqual([cliente.id, activo.id, vencido.id]);
      expect(porNombre.personas.map((p) => p.estado)).toEqual(['CLIENTE', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO']);
      expect(ids(await buscar('70000001'))).toEqual([cliente.id]);
      expect(ids(await buscar('70000004'))).toEqual([]);
      expect(ids(await buscar('Qzxd'))).toEqual([]);
      expect(ids(porNombre)).not.toContain(inactivo.id);
    });
  });

  describe('el tope', () => {
    it('con más de 20 coincidencias devuelve 20 y hayMas, ordenadas por apellidos, nombres e id', async () => {
      for (let i = 0; i < 21; i++) {
        await sembrarPersona(A(), { nombres: `Qzxn${String(i).padStart(2, '0')}`, apellidos: 'Masa Lote' });
      }

      const resultado = await buscar('Masa Lote');

      expect(resultado.hayMas).toBe(true);
      expect(resultado.personas).toHaveLength(20);
      expect(resultado.personas.map((p) => p.nombres)).toEqual(
        Array.from({ length: 20 }, (_, i) => `Qzxn${String(i).padStart(2, '0')}`),
      );
    });

    it('con exactamente 20 coincidencias devuelve las 20 y hayMas es falso', async () => {
      for (let i = 0; i < 20; i++) {
        await sembrarPersona(A(), { nombres: `Qzxn${String(i).padStart(2, '0')}`, apellidos: 'Masa Lote' });
      }

      const resultado = await buscar('Masa Lote');

      expect(resultado.hayMas).toBe(false);
      expect(resultado.personas).toHaveLength(20);
    });
  });

  describe('qué devuelve', () => {
    it('solo id, nombres, apellidos, DNI, estado y nivel: sin foto, ficha médica ni apoderado, y no escribe ni audita', async () => {
      await sembrarPersona(A(), { nombres: 'Qzxana', apellidos: 'Lunaq Rojas', dni: '71234567' });
      const antes = await instantaneaCompleta(ctx, esc);

      const porNombre = await buscarPersonasApi(ctx, esc.cookies.admin, 'Qzxana');
      const porDni = await buscarPersonasApi(ctx, esc.cookies.admin, '71234567');

      for (const respuesta of [porNombre, porDni]) {
        expect(respuesta.status, respuesta.texto).toBe(200);
        const [persona] = (respuesta.body as unknown as { personas: PersonaApi[] }).personas;
        expect(Object.keys(persona ?? {}).sort()).toEqual(['apellidos', 'dni', 'estado', 'id', 'nivel', 'nombres']);
        expect(respuesta.texto).not.toMatch(/foto|ficha|apoderado|telefono|correo|tieneFoto/i);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });
});
