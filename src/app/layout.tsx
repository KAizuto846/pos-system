import { TOKENS } from "@/lib/palette";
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
import { themeCss } from "@/lib/themes";
import { Instrument_Sans, Geist_Mono } from "next/font/google";

const fontSans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

// Tema por usuario: se decide en SSR con la sesión activa y se fija como
// clase en <html> — sin flash de tema incorrecto ni dependencia de
// localStorage. El usuario lo cambia desde su dashboard (UserThemeToggle).

export const metadata: Metadata = {
  title: "Helios — Punto de venta",
  description: "Helios — punto de venta, inventario, caja y reportes",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Helios" },
 openGraph: { title: "Helios — Punto de venta", description: "Helios — punto de venta, inventario, caja y reportes", images: ["/og.svg"] },
 twitter: { card: "summary_large_image", title: "Helios — Punto de venta", images: ["/og.svg"] },
};

export const viewport: Viewport = {
  themeColor: TOKENS.canvas,
};

export default async function RootLayout({
 children,
}: {
 children: React.ReactNode;
}) {
 // La sesión decide la clase inicial de <html>: el tema guardado del
 // usuario ("dark" o "light"). Sin sesión (login) → claro por defecto.
 let themeClass = "";
 let paletteId = "emerald";
 let fontId = "sistema";
 try {
 const session = await auth();
 if (session?.user) {
 const user = await prisma.user.findUnique({
 where: { id: Number(session.user.id) },
 select: { theme: true },
 });
 if (user?.theme === "dark") themeClass = "dark";
 }
 // Paleta y fuente del negocio (Configuración): se leen de la BD en cada
 // petición y se inyectan como CSS en el <head>, de modo que el color elegido
 // sobrevive a cerrar la app, cambiar de equipo o limpiar cookies/storage.
 const settingRows = await prisma.appSetting.findMany({
 where: { key: { in: ["businessPalette", "businessFont"] } },
 select: { key: true, value: true },
 });
 const settingMap: Record<string, string> = {};
 for (const row of settingRows) settingMap[row.key] = row.value;
 paletteId = settingMap.businessPalette || "emerald";
 fontId = settingMap.businessFont || "sistema";
 } catch {
 // Sin BD o sin sesión: claro por defecto
 }
 const themeStyles = themeCss(paletteId, fontId);
 return (
 <html
 lang="es"
 className={`${themeClass} ${fontSans.variable} ${fontMono.variable}`}
 data-palette={paletteId}
 data-font={fontId}
 >
 <head>
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
 <style id="pos-theme" dangerouslySetInnerHTML={{ __html: themeStyles }} />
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