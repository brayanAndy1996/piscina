import { describe, expect, it } from 'vitest';
import {
  descomponerBusqueda,
  escaparParaLike,
  normalizarPalabra,
  PALABRAS_MAXIMAS_DE_LA_BUSQUEDA,
} from './busqueda-solicitudes';

// Criterio 32 de la 023b (prueba obligatoria, no protegida): cómo se descompone el texto de la búsqueda de solicitudes. Los valores esperados
// están escritos a mano.

describe('descomponerBusqueda: código (criterio 32)', () => {
  it.each([
    ['AQ-7K3M9P', 'AQ-7K3M9P'],
    ['AQ7K3M9P', 'AQ-7K3M9P'],
    ['7K3M9P', 'AQ-7K3M9P'],
    ['  aq-7k3m9p  ', 'AQ-7K3M9P'],
    ['aq 7k3m9p', 'AQ-7K3M9P'],
    ['7k3 m9p', 'AQ-7K3M9P'],
  ])('«%s» es el código %s', (texto, codigo) => {
    expect(descomponerBusqueda(texto).codigo).toBe(codigo);
  });

  it.each([
    ['cinco caracteres', 'AQ-7K3M9'],
    ['siete caracteres', '7K3M9PQ'],
    ['una I, que no es del alfabeto', '7K3M9I'],
    ['una L', '7K3M9L'],
    ['una O', '7K3M9O'],
    ['una U', '7K3M9U'],
    ['un comodín', '7K3M9_'],
    ['otro prefijo', 'XQ-7K3M9P'],
    ['dos guiones', 'AQ--7K3M9P'],
  ])('%s no es un código', (_nombre, texto) => {
    expect(descomponerBusqueda(texto).codigo).toBeNull();
  });

  it('«Andrea» cumple el formato del código y se busca como código y como nombre (casos límite)', () => {
    const busqueda = descomponerBusqueda('Andrea');

    expect(busqueda.codigo).toBe('AQ-ANDREA');
    expect(busqueda.patronesDeNombre).toEqual(['%andrea%']);
  });
});

describe('descomponerBusqueda: DNI (criterio 32)', () => {
  it('son 8 dígitos exactos', () => {
    expect(descomponerBusqueda('12345678').dni).toBe('12345678');
    expect(descomponerBusqueda(' 12345678 ').dni).toBe('12345678');
  });

  it.each(['1234567', '123456789', '1234567a', '1234 5678', '１２３４５６７８', '1234567%'])(
    '«%s» no es un DNI',
    (texto) => {
      expect(descomponerBusqueda(texto).dni).toBeNull();
    },
  );
});

describe('descomponerBusqueda: nombre (criterios 32 y 33)', () => {
  it('cada palabra pasa a minúsculas y sin tildes, entre %', () => {
    expect(descomponerBusqueda('José NÚÑEZ').patronesDeNombre).toEqual(['%jose%', '%nunez%']);
    expect(descomponerBusqueda('PEÑA Güemes').patronesDeNombre).toEqual(['%pena%', '%guemes%']);
    expect(descomponerBusqueda('ÁÉÍÓÚÜÑ').patronesDeNombre).toEqual(['%aeiouun%']);
  });

  it('una tilde descompuesta (letra y marca) se trata como la precompuesta', () => {
    expect(descomponerBusqueda('José').patronesDeNombre).toEqual(['%jose%']);
    expect(descomponerBusqueda('Ñúñez').patronesDeNombre).toEqual(['%nunez%']);
  });

  it('separa por cualquier espacio y descarta los vacíos', () => {
    expect(descomponerBusqueda('  ana \t  lopez ').patronesDeNombre).toEqual(['%ana%', '%lopez%']);
  });

  it('con más de 5 palabras solo cuentan las 5 primeras (DT-14)', () => {
    expect(PALABRAS_MAXIMAS_DE_LA_BUSQUEDA).toBe(5);
    expect(descomponerBusqueda('a1 b2 c3 d4 e5 f6 g7').patronesDeNombre).toEqual([
      '%a1%',
      '%b2%',
      '%c3%',
      '%d4%',
      '%e5%',
    ]);
  });

  it('«%», «_» y «\\» se buscan como texto: viajan escapados', () => {
    expect(descomponerBusqueda('%%').patronesDeNombre).toEqual(['%\\%\\%%']);
    expect(descomponerBusqueda('mar_a').patronesDeNombre).toEqual(['%mar\\_a%']);
    expect(descomponerBusqueda('Lucia\\Paz').patronesDeNombre).toEqual(['%lucia\\\\paz%']);
    expect(descomponerBusqueda("' OR '1'='1").patronesDeNombre).toEqual(["%'%", '%or%', "%'1'='1%"]);
  });
});

describe('escaparParaLike y normalizarPalabra', () => {
  it('escapa la barra, el porcentaje y el guion bajo, y deja el resto', () => {
    expect(escaparParaLike('a\\b%c_d')).toBe('a\\\\b\\%c\\_d');
    expect(escaparParaLike('sin comodines')).toBe('sin comodines');
  });

  it('normalizarPalabra no cambia otras letras ni símbolos', () => {
    expect(normalizarPalabra('Çelik-Ørsted')).toBe('çelik-ørsted');
    expect(normalizarPalabra('Mar_a')).toBe('mar_a');
  });
});
