"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
 Dialog,
 DialogContent,
 DialogDescription,
 DialogHeader,
 DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Banknote, KeyRound, Lock, Unlock } from "lucide-react";

// Modal bloqueante de "Inicio de caja".
// Consulta /api/cash-opening al montar; si `required` es true obliga al usuario
// a registrar con cuánto dinero empieza antes de poder usar la app.
// No se puede cerrar con Esc, clic fuera ni con la X (la X se oculta).
// Escape: si el admin activó la palabra clave (/api/cash-escape), un enlace
// despliega un campo que, con la palabra correcta, cierra el modal sin abrir caja.
export default function CashOpeningModal({
 onRequiredChange,
}: {
 onRequiredChange?: (required: boolean) => void;
}) {
 const [open, setOpen] = useState(false);
 const [checking, setChecking] = useState(true);
 const [amount, setAmount] = useState("0");
 const [hours, setHours] = useState<number | null>(null);
 const [error, setError] = useState("");
 const [saving, setSaving] = useState(false);

 // Escape por palabra clave (viene en la MISMA respuesta de /api/cash-opening:
 // sin segunda consulta, el botón está disponible desde el primer render)
 const [escapeEnabled, setEscapeEnabled] = useState(false);
 const [escaping, setEscaping] = useState(false);
 const [showEscape, setShowEscape] = useState(false);
 const [escapeInput, setEscapeInput] = useState("");
 const [escapeError, setEscapeError] = useState("");

 // Callback en ref: evita re-ejecutar la consulta si el padre pasa una
 // función nueva en cada render (protege contra bucles de fetch).
 const onRequiredChangeRef = useRef(onRequiredChange);
 onRequiredChangeRef.current = onRequiredChange;

 const applyRequired = useCallback((required: boolean) => {
 setOpen(required);
 onRequiredChangeRef.current?.(required);
 }, []);

 const check = useCallback(async () => {
 try {
 const res = await fetch("/api/cash-opening", { cache: "no-store" });
 if (!res.ok) {
 // Si la consulta falla no bloqueamos la app; se reintenta al recargar.
 return;
 }
 const data = (await res.json()) as {
 required?: boolean;
 hours?: number;
 lastCashOpening?: string | null;
 escape?: { enabled?: boolean };
 };
 setHours(typeof data.hours === "number" ? data.hours : null);
 // El escape viene en la misma respuesta: disponible desde el primer render
 if (typeof data.escape?.enabled === "boolean") {
 setEscapeEnabled(data.escape.enabled);
 }
 applyRequired(Boolean(data.required));
 } catch (e) {
 console.error("No se pudo consultar la apertura de caja:", e);
 } finally {
 setChecking(false);
 }
 }, [applyRequired]);

 useEffect(() => {
 void check();
 }, [check]);

 const submit = async () => {
 if (saving) return;
 const value = Number(amount);
 if (amount.trim() === "" || !Number.isFinite(value) || value < 0) {
 setError("Ingresa un monto válido (no puede ser negativo).");
 return;
 }
 if (value > 10_000_000) {
 setError("El monto es demasiado grande.");
 return;
 }

 setSaving(true);
 setError("");
 try {
 const res = await fetch("/api/cash-opening", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ amount: value }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 setError(
 (data as { error?: string }).error || "No se pudo registrar la apertura de caja."
 );
 return;
 }
 applyRequired(false);
 } catch (e) {
 console.error("Error al registrar la apertura de caja:", e);
 setError("Error de conexión. Inténtalo de nuevo.");
 } finally {
 setSaving(false);
 }
 };

 const tryEscape = async () => {
 const guess = escapeInput.trim();
 if (!guess || escaping) return;
 setEscaping(true);
 setEscapeError("");
 try {
 const res = await fetch("/api/cash-opening/escape", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ keyword: guess }),
 });
 const data = (await res.json().catch(() => ({}))) as { error?: string };
 if (!res.ok) {
 setEscapeError(data.error || "Palabra incorrecta.");
 return;
 }
 setEscapeInput("");
 setShowEscape(false);
 applyRequired(false);
 } catch {
 setEscapeError("Error de conexión. Inténtalo de nuevo.");
 } finally {
 setEscaping(false);
 }
 };

 if (!open) return null;

 return (
 <Dialog
 open={open}
 // Ignorar intentos de cierre (clic en overlay, Esc): el modal es obligatorio.
 onOpenChange={(next) => {
 if (next) setOpen(true);
 }}
 >
 <DialogContent
 className="max-w-md [&>button]:hidden"
 onEscapeKeyDown={(e) => e.preventDefault()}
 onPointerDownOutside={(e) => e.preventDefault()}
 onInteractOutside={(e) => e.preventDefault()}
 >
 <DialogHeader className="items-center text-center sm:text-center">
 <div className="mx-auto mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-brand-strong/15">
 <Banknote className="h-6 w-6 text-brand-strong" />
 </div>
 <DialogTitle className="text-lg">Inicio de caja</DialogTitle>
 <DialogDescription>
 Registra con cuánto dinero inicias tu caja para continuar.
 </DialogDescription>
 </DialogHeader>

 <form
 onSubmit={(e) => {
 e.preventDefault();
 void submit();
 }}
 className="space-y-4"
 >
 <div className="space-y-2">
 <Label htmlFor="cash-opening-amount">Dinero inicial</Label>
 <div className="relative">
 <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-fg-muted">
 $
 </span>
 <Input
 id="cash-opening-amount"
 type="number"
 inputMode="decimal"
 min={0}
 step="0.01"
 autoFocus
 value={amount}
 onChange={(e) => {
 setAmount(e.target.value);
 if (error) setError("");
 }}
 className="h-14 pl-9 text-center text-2xl font-semibold"
 aria-invalid={error ? true : undefined}
 />
 </div>
 {error ? (
 <p className="text-center text-xs text-danger-600">{error}</p>
 ) : (
 <p className="flex items-center justify-center gap-1.5 text-center text-caption text-fg-subtle">
 <Lock className="h-3 w-3" />
 Debes registrar la apertura para usar el sistema.
 </p>
 )}
 </div>

 <Button type="submit" className="h-12 w-full text-body" disabled={saving || checking}>
 {saving ? "Registrando…" : "Iniciar caja"}
 </Button>

 {hours ? (
 <p className="text-center text-caption text-fg-subtle">
 Se te pedirá de nuevo cada {hours} {hours === 1 ? "hora" : "horas"}.
 </p>
 ) : null}
 </form>

 {/* Escape por palabra clave (se activa en Administración) */}
 {!showEscape && (
 <button
 type="button"
 onClick={() => setShowEscape(true)}
 className="flex w-full items-center justify-center gap-1.5 pt-1 text-small text-fg-subtle transition-colors hover:text-fg-muted"
 >
 <KeyRound className="h-3 w-3" />
 Tengo una palabra clave
 </button>
 )}

 {showEscape && (
 <div className="space-y-2 rounded-lg border border-line bg-canvas p-3">
 <Label htmlFor="cash-escape-input" className="text-small text-fg-muted">
 Palabra clave
 </Label>
 <div className="flex gap-2">
 <Input
 id="cash-escape-input"
 type="password"
 value={escapeInput}
 onChange={(e) => {
 setEscapeInput(e.target.value);
 if (escapeError) setEscapeError("");
 }}
 onKeyDown={(e) => {
 if (e.key === "Enter") {
 e.preventDefault();
 void tryEscape();
 }
 }}
 className="h-9 text-body"
 placeholder="Escríbela aquí"
 autoFocus
 aria-invalid={escapeError ? true : undefined}
 />
 <Button
 type="button"
 variant="outline"
 className="h-9 shrink-0 gap-1.5"
 onClick={() => void tryEscape()}
 disabled={!escapeInput.trim() || escaping}
 >
 <Unlock className="h-3.5 w-3.5" />
 {escaping ? "Validando…" : "Desbloquear"}
 </Button>
 </div>
 {escapeError ? (
 <p className="text-xs text-danger-600">{escapeError}</p>
 ) : escapeEnabled ? (
 <p className="text-caption text-fg-subtle">
 Continúa sin registrar la apertura. Quedará registrado en la auditoría que usaste la palabra clave.
 </p>
 ) : (
 <p className="text-caption text-fg-subtle">
 La palabra clave aún no está activada. Un administrador puede activarla en
 Administración → Palabra clave de escape.
 </p>
 )}
 </div>
 )}

 </DialogContent>
 </Dialog>
 );
}
