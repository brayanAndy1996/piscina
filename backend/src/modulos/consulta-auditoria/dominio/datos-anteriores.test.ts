import { describe, expect, it } from 'vitest';
import { compararDatos } from '../../alumnos/dominio/datos-editables';
import { CAMPOS_EDITABLES_EN_PALABRAS } from './datos';
import { describirDatosAnteriores } from './datos-anteriores';

// Spec 036, criterio 23 (unitarias del dominio, no protegidas): «Ver datos anteriores» en palabras.

const SALUD = ['tipoSangre', 'enfermedades', 'alergias', 'medicamentos', 'seguro'].map((c) => `fichaMedica.${c}`);

describe('describirDatosAnteriores', () => {
  it('los de salud nunca llevan valor, aunque llegara uno, y salen solo si `campos` los nombra', () => {
    const conValores = Object.fromEntries(SALUD.map((campo) => [campo, 'Canario']));
    expect(describirDatosAnteriores({ campos: [], antes: conValores, despues: conValores })).toEqual([]);
    const datos = describirDatosAnteriores({ campos: SALUD, antes: conValores, despues: conValores });
    expect(datos).toHaveLength(5);
    expect(datos.every((dato) => 'reservado' in dato)).toBe(true);
    expect(JSON.stringify(datos)).not.toContain('Canario');
  });

  it('cada uno de los 21 campos tiene nombre, en el orden fijo, con «Celular del apoderado»', () => {
    const campos = Object.keys(CAMPOS_EDITABLES_EN_PALABRAS);
    expect(campos).toHaveLength(21);
    const vacios = Object.fromEntries(campos.map((campo) => [campo, null]));
    const datos = describirDatosAnteriores({ campos: [...campos].reverse(), antes: vacios, despues: vacios });
    expect(datos.map((d) => d.dato)).toEqual(Object.values(CAMPOS_EDITABLES_EN_PALABRAS));
    expect(datos.map((d) => d.dato)).toContain('Celular del apoderado');
  });

  it('fechas, listas cerradas, vacíos y valores con otra forma', () => {
    const datos = describirDatosAnteriores({
      campos: null,
      antes: {
        'alumno.fechaNacimiento': '2010-02-03',
        'alumno.gradoColegio': 'PRIMARIA_2',
        'apoderado.parentesco': 'TIO',
        'alumno.correo': '',
        'alumno.dni': 12345678,
        'alumno.inventado': 'Canario',
      },
      despues: { 'alumno.fechaNacimiento': 'ayer', 'alumno.gradoColegio': null, 'alumno.correo': '=1+1' },
    });
    expect(datos).toEqual([
      { dato: 'DNI', antes: 'No se puede mostrar', despues: null },
      { dato: 'Fecha de nacimiento', antes: '03/02/2010', despues: 'No se puede mostrar' },
      { dato: 'Correo', antes: null, despues: '=1+1' },
      { dato: 'Grado del colegio', antes: '2.° de primaria', despues: null },
      { dato: 'Parentesco del apoderado', antes: 'No se puede mostrar', despues: null },
    ]);
  });

  it.each([null, 'texto', 7, [1]])('unas columnas que no son un objeto (%o) no rompen nada', (mal) => {
    expect(describirDatosAnteriores({ campos: mal, antes: mal, despues: mal })).toEqual([]);
  });
});

describe('los 21 campos son los que guarda la edición (042)', () => {
  it('un campo nuevo en la 042 tiene que sumarse aquí y en el CHECK de `cambios_datos_alumno`', () => {
    type Datos = Parameters<typeof compararDatos>[0];
    // Todo cambia: cada valor de un lado difiere del otro.
    const con = (v: string): Datos =>
      ({
        alumno: new Proxy({}, { get: () => v }),
        fichaMedica: new Proxy(
          {},
          { get: (_, campo) => (campo === 'contactoEmergencia' ? { nombre: v, telefono: v } : v) },
        ),
        apoderado: new Proxy({}, { get: () => v }),
      }) as unknown as Datos;

    expect(compararDatos(con('antes'), con('después')).campos.sort()).toEqual(
      Object.keys(CAMPOS_EDITABLES_EN_PALABRAS).sort(),
    );
  });
});
