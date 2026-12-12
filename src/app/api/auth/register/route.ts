import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcrypt-ts";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { registerSchema } from "@/lib/validations";

export async function GET() {
  try {
    const adminCount = await prisma.user.count({
      where: { role: "ADMIN" },
    });
    return NextResponse.json({ hasAdmin: adminCount > 0 });
  } catch (error) {
    console.error("Check admin error:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { username, password, name, role } = parsed.data;

    // Check if any admin exists in the system
    const adminCount = await prisma.user.count({
      where: { role: "ADMIN" },
    });

    // Solo dos casos permiten crear usuarios:
    //  1) bootstrap: todavía no existe ningún ADMIN (setup inicial).
    //  2) un ADMIN con sesión crea la cuenta.
    // Cualquier otro caso se rechaza: el endpoint es público y antes permitía
    // que cualquiera en la red se creara un ADMIN.
    if (adminCount > 0) {
      const session = await auth();
      if (session?.user?.role !== "ADMIN") {
        return NextResponse.json(
          { error: "No autorizado. Solo un administrador puede crear usuarios." },
          { status: 403 }
        );
      }
    }

    // If no admin exists, force ADMIN role for the first user
    const effectiveRole =
      adminCount === 0 ? ("ADMIN" as const) : role;

    // Check if username is already taken
    const existingUser = await prisma.user.findUnique({
      where: { username },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "El usuario ya existe" },
        { status: 409 }
      );
    }

    const hashedPassword = await hash(password, 10);

    const user = await prisma.user.create({
      data: {
        username,
        password: hashedPassword,
        name,
        role: effectiveRole,
        active: true,
      },
      select: {
        id: true,
        username: true,
        name: true,
        role: true,
        active: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      { message: "Usuario creado exitosamente", user },
      { status: 201 }
    );
  } catch (error) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
