import { describe, expect, it } from 'vitest';
import { claveDe, donde } from './sitio';

const lugares = { '': 'jv-tournaments', a1: 'sakurai', '#contacto': 'questday', v: 'retrato', n: 'pasos' };
describe('which stop the browser asks for', () => {
  it('an address that is opened leads to its stop, whatever was kept', () => {
    expect(donde({ como: 'abre', clave: '#contacto', hash: '#contacto', lugares })).toBe(6);
    expect(donde({ como: 'abre', clave: '#mis-webs', hash: '#mis-webs', lugares })).toBe(2);
    expect(donde({ como: 'abre', clave: '', hash: '', lugares })).toBe(0);
    expect(donde({ como: 'abre', clave: '#nada', hash: '#nada', lugares })).toBe(0);
  });
  it('reloading leads to the stop where one was, also when no gesture has touched the address', () => {
    expect(donde({ como: 'recarga', clave: '', hash: '', lugares })).toBe(4);
    expect(donde({ como: 'recarga', clave: '#contacto', hash: '#contacto', lugares })).toBe(5);
    expect(donde({ como: 'recarga', clave: '#mis-webs', hash: '#mis-webs', lugares })).toBe(2);
    expect(donde({ como: 'recarga', clave: '', hash: '', lugares: {} })).toBe(0);
  });
  it('back leads to the place one left, not to the one its address says', () => {
    expect(donde({ como: 'atras', clave: 'a1', hash: '#mis-webs', lugares })).toBe(3);
    expect(donde({ como: 'atras', clave: '', hash: '', lugares })).toBe(4);
    expect(donde({ como: 'atras', clave: 'z9', hash: '#mis-webs', lugares })).toBe(2);
  });
  it('an address typed by hand comes without a key, and it rules', () => {
    expect(donde({ como: 'atras', clave: '#contacto', hash: '#contacto', lugares })).toBe(6);
  });
  it('a kept stop that no longer exists is not believed', () => {
    expect(donde({ como: 'recarga', clave: 'x', hash: '#contacto', lugares: { x: 'rally-voley' } })).toBe(6);
  });
  it('a kept stop that moved is found where it is now', () => {
    expect(donde({ como: 'recarga', clave: 'v', hash: '', lugares })).toBe(1);
    expect(donde({ como: 'recarga', clave: 'n', hash: '', lugares })).toBe(6);
  });
  it('knows its key from the state of the history', () => {
    expect(claveDe({ caida: 'a1' }, '#contacto')).toBe('a1');
    expect(claveDe(null, '#contacto')).toBe('#contacto');
    expect(claveDe(null, '')).toBe('');
    expect(claveDe('otro', '')).toBe('');
  });
});
