import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { compare } from "bcrypt-ts";
import { prisma } from "@/lib/db";
import { loginSchema } from "@/lib/validations";
import { logAudit } from "@/lib/audit";
import { clearLoginFailures, isLoginBlocked, recordLoginFailure, throttleIds } from "@/lib/login-throttle";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // AUTH-01: duración explícita de sesión (8 h) con renovación deslizante
  // cada hora como máximo.
  session: { strategy: "jwt", maxAge: 8 * 60 * 60, updateAge: 60 * 60 },
  // Deriva la URL base del Host de cada request: el login funciona tanto desde
  // localhost como desde http://IP-LAN:PUERTO (acceso desde el teléfono).
  trustHost: true,
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      credentials: {
        username: { label: "Usuario" },
        password: { label: "Contraseña", type: "password" },
      },
      authorize: async (credentials, request) => {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const { username, password } = parsed.data;
        const ip =
          request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          request?.headers.get("x-real-ip") ||
          undefined;
        const ids = throttleIds(username, ip);

        // AUTH-01: bloqueo temporal antes de tocar bcrypt o la BD de usuarios.
        const throttle = await isLoginBlocked(ids);
        if (throttle.blocked) {
          void logAudit({
            userId: 0,
            userName: username,
            userRole: "",
            action: "login_blocked",
            entity: "user",
            entityId: null,
            description: `Login bloqueado temporalmente (${throttle.retryAfterSec}s)`,
            ip,
          });
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { username },
        });

        const failLogin = async (reason: string) => {
          await recordLoginFailure(ids);
          void logAudit({
            userId: user?.id ?? 0,
            userName: user?.name || username,
            userRole: user?.role || "",
            action: "login_failed",
            entity: "user",
            entityId: user?.id ?? null,
            description: `Intento de inicio de sesión fallido (${reason})`,
            ip,
          });
          return null;
        };

        if (!user || !user.active) return failLogin("usuario inexistente o inactivo");

        const isValid = await compare(password, user.password);
        if (!isValid) return failLogin("contraseña incorrecta");

        // Login correcto: se limpia el contador de intentos.
        await clearLoginFailures(ids);

        // Registrar el inicio de sesión en el registro de auditoría
        void logAudit({
          userId: user.id,
          userName: user.name || user.username,
          userRole: user.role,
          action: "login",
          entity: "user",
          entityId: user.id,
          description: `Inicio de sesión de ${user.name || user.username}`,
          ip,
        });

        return {
          id: String(user.id),
          name: user.name,
          email: user.username,
          role: user.role,
          avatar: user.avatar ?? null,
        };
      },
        }),
        ],
        callbacks: {
        jwt({ token, user }) {
        if (user) {
        token.id = user.id;
        token.role = (user as { role: string }).role;
        // El avatar NUNCA viaja en el token: vive dentro de la cookie de sesión
        // (~4KB máx) y una foto de apenas 19KB en base64 la revienta. Sucedido en
        // producción: el login de ESE usuario moría para siempre y "rompía la
        // página" al entrar. El session callback de abajo lo trae fresco del DB
        // en cada request — el token no lo necesita.
        }
        // Auto-sanación de sesiones viejas cuyo token sí traía el avatar: al
        // re-firmarse el token la cookie se encoge sola y el login se recupera
        // sin borrar cookies a mano.
        if ("avatar" in token) delete (token as Record<string, unknown>).avatar;
        return token;
        },
        async session({ session, token }) {
        if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        // Avatar fresco del DB (1 query liviana; permite ver la foto nueva
        // sin re-login tras cambiarla)
        try {
        const u = await prisma.user.findUnique({
        where: { id: Number(token.id) },
        select: { avatar: true },
        });
        session.user.avatar = u?.avatar ?? null;
        } catch {
        session.user.avatar = null;
        }
        }
        return session;
        },
        },
});

declare module "next-auth" {
 interface User {
 role?: string;
 avatar?: string | null;
 }
 interface Session {
 user: {
 id: string;
 name?: string | null;
 email?: string | null;
 role?: string;
 avatar?: string | null;
 };
 }
}
