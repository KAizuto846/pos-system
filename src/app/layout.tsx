import type { Metadata, Viewport } from "next";
import "./globals.css";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ToasterProvider } from "@/components/ui/toast";
import SessionProvider from "@/components/SessionProvider";
import QueryProvider from "@/components/QueryProvider";
import { RealtimeProvider } from "@/components/RealtimeProvider";
import { UpdateNotification } from "@/components/UpdateNotification";
import { ThemeApplier } from "@/components/ThemeApplier";
import { Instrument_Sans, Geist_Mono } from "next/font/google";

const fontSans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

// Tema por usuario: se decide en SSR con la sesión activa y se fija como
// clase en <html> — sin flash de tema incorrecto ni dependencia de
// localStorage. El usuario lo cambia desde su dashboard (UserThemeToggle).

export const metadata: Metadata = {
  title: "POS System - Punto de Venta",
  description: "Sistema de Punto de Venta moderno, rápido y robusto",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "POS System" },
};

export const viewport: Viewport = {
  themeColor: "#059669",
};

export default async function RootLayout({
 children,
}: {
 children: React.ReactNode;
}) {
 // La sesión decide la clase inicial de <html>: el tema guardado del
 // usuario ("dark" o "light"). Sin sesión (login) → claro por defecto.
 let themeClass = "";
 try {
 const session = await auth();
 if (session?.user) {
 const user = await prisma.user.findUnique({
 where: { id: Number(session.user.id) },
 select: { theme: true },
 });
 if (user?.theme === "dark") themeClass = "dark";
 }
 } catch {
 // Sin BD o sin sesión: claro por defecto
 }
 return (
 <html lang="es" className={`${themeClass} ${fontSans.variable} ${fontMono.variable}`}>
 <head>
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body>
        <SessionProvider>
          <QueryProvider>
            <RealtimeProvider>
              <UpdateNotification />
              {children}
              <ToasterProvider />
            </RealtimeProvider>
          </QueryProvider>
        </SessionProvider>
        <ThemeApplier />
      </body>
    </html>
  );
}