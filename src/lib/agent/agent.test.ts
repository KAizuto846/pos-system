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
