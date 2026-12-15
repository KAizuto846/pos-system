import { describe, it, expect } from 'vitest';
import { decryptSecret, encryptSecret, maskKey } from './config';
import { resolveRange } from './tools';
import { canUseTool, normalizeRole, salesScopeUserId } from './permissions';

describe('agente de IA: config, permisos y rangos (DISENO-MEJORAS-13 §5)', () => {
  it('cifra y descifra la API key, y la enmascara', () => {
    const enc = encryptSecret('sk-super-secreta-1234');
    expect(enc).not.toContain('sk-super');
    expect(decryptSecret(enc)).toBe('sk-super-secreta-1234');
    expect(decryptSecret('v1:basura')).toBe('');
    expect(maskKey('sk-super-secreta-1234')).toBe('sk-…1234');
    expect(maskKey('')).toBe('');
  });

  it('rangos: hoy, ayer, semana, mes y Nd', () => {
    const now = new Date(2026, 11, 15, 18, 0); // mar 15 dic 2026 18:00
    const hoy = resolveRange('hoy', 'hoy', now);
    expect(hoy.from.getDate()).toBe(15);
    expect(hoy.from.getHours()).toBe(0);
    const semana = resolveRange('semana', undefined, now);
    expect(semana.from.getDate()).toBe(9); // 6 días antes
    const mes = resolveRange('mes', undefined, now);
    expect(mes.from.getMonth()).toBe(11);
    expect(mes.from.getDate()).toBe(1);
    const d7 = resolveRange('7d', undefined, now);
    expect(d7.from.getDate()).toBe(8);
    const iso = resolveRange('2026-12-01', '2026-12-05', now);
    expect(iso.from.getDate()).toBe(1);
    expect(iso.to.getDate()).toBe(5);
  });

  it('un CASHIER solo ve sus ventas; ADMIN ve todo; HELPER no entra', () => {
    expect(salesScopeUserId({ userId: 5, userName: 'Ana', role: 'CASHIER' })).toBe(5);
    expect(salesScopeUserId({ userId: 5, userName: 'Ana', role: 'ADMIN' })).toBeUndefined();
    expect(canUseTool('CASHIER', 'ADMIN')).toBe(false);
    expect(canUseTool('CASHIER', 'CASHIER')).toBe(true);
    expect(canUseTool('ADMIN', 'ADMIN')).toBe(true);
    expect(normalizeRole('HELPER')).toBe('HELPER');
    expect(normalizeRole(undefined)).toBe('HELPER');
  });
});

import { parsePhones, getWhatsAppConfig } from "@/lib/whatsapp/config";

describe('canal WhatsApp: lista de permitidos', () => {
  it('normaliza teléfonos E.164 separados por coma o espacio y descarta cortos', async () => {
    expect(parsePhones('5215512345678, 5215587654321; 12345')).toEqual(['5215512345678', '5215587654321']);
    expect(parsePhones('')).toEqual([]);
    expect(parsePhones('+52 155 1234 5678')).toEqual(['5215512345678']);
    const cfg = await getWhatsAppConfig();
    expect(typeof cfg.allowedPhones).toBe('string');
  });
});

import { formatNotifyText } from "@/lib/notify";

describe('avisos por WhatsApp (§5.4)', () => {
  it('formatea pedido y corte con cifras en pesos', () => {
    const t = formatNotifyText('order.created', { orderId: 12, supplier: 'Proveedor Uno', items: 4, total: 1250.5 });
    expect(t).toContain('Pedido #12');
    expect(t).toContain('Proveedor Uno');
    expect(t).toContain('$1,250.50');
    expect(t).toContain('\n');
    const c = formatNotifyText('shift.closed', { userName: 'Ana', sales: 7, total: 890, difference: -12.5 });
    expect(c).toContain('Corte de turno — Ana');
    expect(c).toContain('-12.50');
  });
});

import { isAllowedPhone, parseCommand, RateLimiter } from "@/lib/whatsapp/inbound";

describe('entrantes de WhatsApp: allowlist, comandos y límite', () => {
  it('allowlist acepta el número exacto o con lada de país', () => {
    expect(isAllowedPhone('5215512345678', '5215512345678')).toBe(true);
    expect(isAllowedPhone('5512345678', '5215512345678')).toBe(true);
    expect(isAllowedPhone('5219999999999', '5215512345678')).toBe(false);
    expect(isAllowedPhone('', '5215512345678')).toBe(false);
  });

  it('comandos sin IA', () => {
    expect(parseCommand('/ayuda')).toEqual({ cmd: 'ayuda' });
    expect(parseCommand('/p 7501234567890')).toEqual({ cmd: 'producto', arg: '7501234567890' });
    expect(parseCommand('/PRODUCTO jabon')).toEqual({ cmd: 'producto', arg: 'jabon' });
    expect(parseCommand('/stock')).toEqual({ cmd: 'stock' });
    expect(parseCommand('/reporte semana')).toEqual({ cmd: 'reporte', range: 'semana' });
    expect(parseCommand('/reporte')).toEqual({ cmd: 'reporte', range: 'hoy' });
    expect(parseCommand('¿cuánto vendí hoy?')).toBeNull();
  });

  it('rate limit: 20 por hora por número y 300 por día global', () => {
    const rl = new RateLimiter(20, 300);
    const t0 = new Date(2026, 11, 15, 10, 0).getTime();
    for (let i = 0; i < 20; i++) expect(rl.check('521', t0 + i).ok).toBe(true);
    expect(rl.check('521', t0 + 30).ok).toBe(false);
    expect(rl.check('521', t0 + 3600_001).ok).toBe(true);
    const rl2 = new RateLimiter(100, 300);
    for (let i = 0; i < 300; i++) rl2.check('num' + i, t0 + i);
    expect(rl2.check('nuevo', t0 + 500).reason).toBe('rate-limit-dia');
  });
});

import { inSendWindow, renderTemplate } from "@/lib/campaigns";

describe('campañas: ventana horaria y plantilla', () => {
  it('ventana 09:00–20:00 y ventana que cruza medianoche', () => {
    expect(inSendWindow('09:00', '20:00', new Date(2026, 11, 15, 10, 0))).toBe(true);
    expect(inSendWindow('09:00', '20:00', new Date(2026, 11, 15, 21, 0))).toBe(false);
    expect(inSendWindow('09:00', '20:00', new Date(2026, 11, 15, 8, 59))).toBe(false);
    expect(inSendWindow('22:00', '06:00', new Date(2026, 11, 15, 23, 30))).toBe(true);
    expect(inSendWindow('22:00', '06:00', new Date(2026, 11, 15, 12, 0))).toBe(false);
  });

  it('reemplaza {{nombre}}, {{negocio}}, {{fecha}} y deja lo desconocido visible', () => {
    const t = renderTemplate('Hola {{nombre}}, hoy {{fecha}} en {{negocio}}. {{raro}}', { nombre: 'Ana', negocio: 'Abarrotes Riz', fecha: '15/12/2026' });
    expect(t).toBe('Hola Ana, hoy 15/12/2026 en Abarrotes Riz. {{raro}}');
  });
});

import { queryFromQuestion, searchCatalog, looksLikeStockQuestion } from "@/lib/whatsapp/catalog";

describe('catálogo para clientes: búsqueda difusa (§7.4)', () => {
  const items = [
    { id: 1, name: 'Paracetamol 500 mg', price: 45, stock: 12, active: true },
    { id: 2, name: 'Paracetamol jarabe 120 ml', price: 78, stock: 0, active: true },
    { id: 3, name: 'Ibuprofeno 400 mg', price: 60, stock: 5, active: true },
    { id: 4, name: 'Jabón Zote 200 g', price: 18, stock: 9, active: false },
  ];
  it('extrae la consulta de la pregunta', () => {
    expect(queryFromQuestion('¿Tienen paracetamol?')).toBe('paracetamol');
    expect(queryFromQuestion('Hola, bueno días, ¿tienen algo de ibuprofeno por favor?')).toContain('ibuprofeno');
    expect(looksLikeStockQuestion('¿Tienen paracetamol?')).toBe(true);
    expect(looksLikeStockQuestion('gracias')).toBe(false);
  });
  it('encuentra el producto correcto y prioriza el que tiene existencias', () => {
    const r = searchCatalog('paracetamol', items, 3);
    expect(r[0].item.name).toBe('Paracetamol 500 mg');
    expect(r[0].item.stock).toBe(12);
    const r2 = searchCatalog('paraacetamol', items, 3); // error de dedo
    expect(r2[0].item.name).toContain('Paracetamol');
  });
  it('no inventa: consulta sin parecido devuelve vacío y excluye productos inactivos', () => {
    expect(searchCatalog('llanta de auto', items)).toHaveLength(0);
    expect(searchCatalog('zote', items)).toHaveLength(0);
  });
});
