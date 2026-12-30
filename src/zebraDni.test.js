import { describe, it, expect } from 'vitest';
import { evaluar, parseDni, calcularEdad, personaId, mailValido, armarCsv } from '../dni/dni.js';

describe('Zebra DNI', () => {
  it('lee los tres formatos de DNI', () => {
    expect(parseDni('00123456789@PEREZ@ANA MARIA@F@40111222@B@05/03/1998@10/10/2015@270')).toMatchObject({ apellido: 'PEREZ', fechaNacimiento: '05/03/1998' });
    expect(parseDni('@25111222@A@1@GOMEZ@LUIS@ARGENTINA@01/02/1976@M@01/01/2010@x@y@z@w@v')).toMatchObject({ apellido: 'GOMEZ', dni: '25111222' });
    expect(parseDni('00123456789@PEREZ@ANA@40111222@B@05/03/98@10/10/24@aaa.bbb.ccc')).toMatchObject({ fechaNacimiento: '05/03/1998' });
    expect(parseDni('https://un-qr-cualquiera.com')).toBeNull();
  });
  it('cumple 18 el día del cumpleaños, no antes', () => {
    const f = dias => { const d = new Date(); d.setDate(d.getDate() + dias); return [d.getDate(), d.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('/') + '/' + (d.getFullYear() - 18); };
    expect(calcularEdad(f(0))).toBe(18);
    expect(calcularEdad(f(1))).toBe(17);
  });
  it('evalúa edad mínima, autorizados y el piso de 18', () => {
    const nac = a => `01/01/${new Date().getFullYear() - a}`;
    const p = { nombre: 'MARIA LAURA', apellido: 'PEREZ', fechaNacimiento: nac(22) };
    const aut = [{ nombre: 'María', apellido: 'Perez', fechaNacimiento: '' }];
    expect(evaluar(p, 20, []).estado).toBe('apto');
    expect(evaluar(p, 25, []).estado).toBe('no');
    expect(evaluar(p, 25, aut).estado).toBe('autorizado');
    expect(evaluar(p, 25, [{ ...aut[0], fechaNacimiento: nac(23) }]).estado).toBe('no');
    expect(evaluar({ ...p, nombre: 'JUANA' }, 25, aut).estado).toBe('no');
    expect(evaluar({ fechaNacimiento: nac(22) }, 25, aut).estado).toBe('no');
    expect(evaluar({ ...p, fechaNacimiento: nac(17) }, 25, aut).estado).toBe('no');
    expect(evaluar({ ...p, fechaNacimiento: nac(17) }, 10, []).estado).toBe('no');
  });
  it('reconoce a la misma persona sin usar el número de DNI', () => {
    const a = { apellido: 'NÚÑEZ', nombre: 'JOSÉ LUIS', fechaNacimiento: '05/03/1998', dni: '40111222' };
    expect(personaId(a)).toBe(personaId({ ...a, apellido: 'Nuñez', nombre: 'Jose Luis' }));
    expect(personaId(a)).not.toContain('40111222');
  });
  it('valida mails', () => {
    expect(mailValido('ana@gmail.com')).toBe(true);
    ['ana', 'ana@gmail', 'a b@gmail.com', '@gmail.com'].forEach(m => expect(mailValido(m)).toBe(false));
  });
  it('arma el CSV sin repetidos, sin fórmulas y solo con quien aceptó', () => {
    const c = armarCsv([{ mail: 'a@x.com', nombre: 'VIEJO', acepta: true, ms: 1 }, { mail: 'A@x.com', nombre: '=1+1', acepta: true, ms: 2 }, { mail: 'b@x.com', acepta: false }]);
    expect(c.split('\r\n')).toHaveLength(2);
    expect(c).toContain(`"'=1+1"`);
  });
});
