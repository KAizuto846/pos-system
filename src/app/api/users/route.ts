import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { userSchema } from "@/lib/validations";
import { hash } from "bcrypt-ts";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const users = await prisma.user.findMany({
      select: {
        id: true,
        username: true,
        name: true,
        role: true,
        active: true,
        recoveryEmail: true,
        whatsappPhone: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return Response.json(users);
  } catch (error) {
    console.error("Error listing users:", error);
    return Response.json({ error: "Error al obtener usuarios" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = userSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        { error: "Datos inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (!data.password) {
      return Response.json(
        { error: "La contraseña es requerida" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { username: data.username },
    });

    if (existing) {
      return Response.json(
        { error: "El nombre de usuario ya existe" },
        { status: 409 }
      );
    }

 const hashedPassword = await hash(data.password, 10);
 const phoneDigits = (data.phone || "").replace(/[^\d]/g, "");
 if (phoneDigits) {
 const taken = await prisma.user.findUnique({ where: { whatsappPhone: phoneDigits }, select: { id: true } });
 if (taken) return Response.json({ error: "Ese teléfono ya está vinculado a otro usuario" }, { status: 409 });
 }

    const user = await prisma.user.create({
      data: {
        username: data.username,
        password: hashedPassword,
        name: data.name,
        role: data.role,
        active: data.active,
        ...(data.recoveryEmail ? { recoveryEmail: data.recoveryEmail } : {}),
 ...(phoneDigits ? { whatsappPhone: phoneDigits } : {}),
      },
      select: {
        id: true,
        username: true,
        name: true,
        role: true,
        active: true,
        recoveryEmail: true,
        whatsappPhone: true,
        createdAt: true,
      },
    });

    broadcast("user:change", { id: user.id });
    void logChange(getDeviceId(), "CREATE", "user", user.id, {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      active: user.active,
    });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "user",
      entityId: user.id,
      description: `Usuario creado: ${user.name || user.username} (${user.role})`,
      after: { username: user.username, name: user.name, role: user.role, active: user.active, recoveryEmail: user.recoveryEmail, phone: user.whatsappPhone },
      ip: getClientIp(request),
    });
    return Response.json(user, { status: 201 });
  } catch (error) {
    console.error("Error creating user:", error);
    return Response.json({ error: "Error al crear usuario" }, { status: 500 });
  }
}
