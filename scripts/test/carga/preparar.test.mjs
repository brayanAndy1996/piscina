// Pruebas de lo que no necesita base de la preparación de la base de carga (spec 026, criterios 5, 6 y 22).
import { describe, expect, it } from 'vitest';
import { argumentosDeSiembra, leerDatosAjenos, rutaDeTsx } from '../../carga/preparar.mjs';

describe('argumentosDeSiembra', () => {
  it('pasa solo los parámetros que se dieron, en orden fijo', () => {
    expect(argumentosDeSiembra({ alumnos: '50', semilla: '7' })).toEqual(['--semilla', '7', '--alumnos', '50']);
    expect(argumentosDeSiembra({ confirmar: 'x_carga' })).toEqual([]);
  });
});

describe('rutaDeTsx', () => {
  it('encuentra la CLI de tsx del backend', () => {
    expect(rutaDeTsx()).toMatch(/tsx/);
  });
});

describe('leerDatosAjenos', () => {
  it('cuenta como vacía una base sin tablas, sin consultar nada más', async () => {
    const consultas = [];
    const cliente = {
      query: async (texto) => {
        consultas.push(texto);
        return { rows: [{ academias: false, superadmins: false }] };
      },
    };
    expect(await leerDatosAjenos(cliente)).toEqual({ academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 0 });
    expect(consultas).toHaveLength(1);
  });
});
