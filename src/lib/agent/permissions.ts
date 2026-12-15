// Permisos del agente (§5.2.5): el rol acota los datos que puede ver.
// El agente NO tiene tools de escritura; esto solo decide alcance de lectura.

export type AgentRole = "ADMIN" | "CASHIER" | "HELPER" | "CUSTOMER";

export interface ToolContext {
  userId: number;
  userName: string;
  role: AgentRole;
}

const RANK: Record<AgentRole, number> = { CUSTOMER: 0, HELPER: 1, CASHIER: 2, ADMIN: 3 };

export function roleAtLeast(role: string, min: AgentRole): boolean {
  const r = (role in RANK ? role : "HELPER") as AgentRole;
  return RANK[r] >= RANK[min];
}

/** ¿Puede el rol usar la tool (según su rol mínimo)? */
export function canUseTool(role: string, minRole: AgentRole): boolean {
  return roleAtLeast(role, minRole);
}

/**
 * Alcance de ventas: un CASHIER solo ve las suyas; ADMIN ve todo el negocio.
 * Devuelve el filtro de userId para Prisma (undefined = sin filtro).
 */
export function salesScopeUserId(ctx: ToolContext): number | undefined {
  return ctx.role === "ADMIN" ? undefined : ctx.userId;
}

export function normalizeRole(role: string | null | undefined): AgentRole {
  if (role === "ADMIN") return "ADMIN";
  if (role === "CASHIER") return "CASHIER";
  return "HELPER";
}
