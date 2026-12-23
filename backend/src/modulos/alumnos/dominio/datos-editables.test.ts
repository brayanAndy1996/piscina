import { describe, expect, it } from 'vitest';
import { compararDatos, type DatosEditables, huellaDe, reglasDeHoy } from './datos-editables';

const HOY = '2026-11-11';

function datos(cambios: Partial<DatosEditables['alumno']> = {}): DatosEditables {
  return {
    alumno: {
      dni: '12345678',
      nombres: 'Valeria',
      apellidos: 'Mendoza Salas',
      fechaNacimiento: '1995-05-20',
      telefono: '987654321',
      correo: null,
      direccion: null,
      gradoColegio: null,
      ...cambios,
    },
    fichaMedica: {
      tipoSangre: null,
      enfermedades: null,
      alergias: null,
      medicamentos: null,
      seguro: null,
      contactoEmergencia: null,
    },
    apoderado: null,
  };
}

const APODERADO = {
  nombres: 'Carmen',
  apellidos: 'Salas',
  dni: '87654321',
  telefono: '955123456',
  parentesco: 'MADRE' as const,
  correo: null,
};
const CONTACTO = { nombre: 'Carmen Salas', telefono: '912345678' };
const campos = (errores: { campo: string }[]) => errores.map((error) => error.campo);

describe('compararDatos', () => {
  it('no encuentra cambios entre dos datos iguales', () => {
    expect(compararDatos(datos(), datos())).toEqual({ campos: [], antes: {}, despues: {} });
  });

  it('da solo los campos que cambiaron, con su valor anterior y el nuevo', () => {
    const despues = datos({ telefono: '911222333' });
    despues.fichaMedica.alergias = 'Polvo';
    expect(compararDatos(datos(), despues)).toEqual({
      campos: ['alumno.telefono', 'fichaMedica.alergias'],
      antes: { 'alumno.telefono': '987654321', 'fichaMedica.alergias': null },
      despues: { 'alumno.telefono': '911222333', 'fichaMedica.alergias': 'Polvo' },
    });
  });

  it('separa el nombre y el celular del contacto', () => {
    const despues = datos();
    despues.fichaMedica.contactoEmergencia = CONTACTO;
    expect(compararDatos(datos(), despues).campos).toEqual([
      'fichaMedica.contactoEmergencia.nombre',
      'fichaMedica.contactoEmergencia.telefono',
    ]);
  });

  it('un apoderado agregado o quitado cuenta entero, también su correo vacío', () => {
    const con = { ...datos(), apoderado: APODERADO };
    const todos = ['nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo'].map((c) => `apoderado.${c}`);
    expect(compararDatos(datos(), con).campos).toEqual(todos);
    expect(compararDatos(con, datos()).campos).toEqual(todos);
    expect(compararDatos(con, datos()).antes['apoderado.correo']).toBeNull();
  });
});

describe('huellaDe', () => {
  it('es un SHA-256 en hexadecimal que cambia con cualquier dato y vuelve con el anterior', () => {
    const original = huellaDe(datos());
    expect(original).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDe(datos())).toBe(original);
    expect(huellaDe(datos({ telefono: '911222333' }))).not.toBe(original);
    expect(huellaDe({ ...datos(), apoderado: APODERADO })).not.toBe(original);
  });
});

describe('reglasDeHoy', () => {
  const menor = (): DatosEditables => {
    const d = datos({ fechaNacimiento: '2014-03-10' });
    d.apoderado = APODERADO;
    d.fichaMedica.contactoEmergencia = CONTACTO;
    return d;
  };

  it('rechaza una fecha futura o de hace más de 100 años', () => {
    for (const fechaNacimiento of ['2026-11-12', '1926-11-10']) {
      expect(campos(reglasDeHoy(datos(), datos({ fechaNacimiento }), HOY, false).errores)).toEqual([
        'alumno.fechaNacimiento',
      ]);
    }
  });

  it('exige a un menor el apoderado y el contacto, los dos a la vez', () => {
    const despues = datos({ fechaNacimiento: '2014-03-10' });
    expect(campos(reglasDeHoy(menor(), despues, HOY, false).errores)).toEqual([
      'apoderado',
      'fichaMedica.contactoEmergencia',
    ]);
    expect(reglasDeHoy(menor(), menor(), HOY, false).errores).toEqual([]);
  });

  it('pide la confirmación solo al pasar a ser menor', () => {
    expect(campos(reglasDeHoy(datos(), menor(), HOY, false).errores)).toEqual(['confirmacionDelApoderado']);
    expect(reglasDeHoy(datos(), menor(), HOY, true)).toEqual({ errores: [], pasaASerMenor: true });
    expect(campos(reglasDeHoy(menor(), menor(), HOY, true).errores)).toEqual(['confirmacionDelApoderado']);
  });

  it('no agrega un apoderado a un mayor, pero conserva el que ya tiene', () => {
    const con = { ...datos(), apoderado: APODERADO };
    expect(campos(reglasDeHoy(datos(), con, HOY, false).errores)).toEqual(['apoderado']);
    expect(reglasDeHoy(con, con, HOY, false).errores).toEqual([]);
    expect(reglasDeHoy(con, datos(), HOY, false).errores).toEqual([]);
  });
});
