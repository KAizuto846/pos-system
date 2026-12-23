'use client';

// Mi cuenta: foto de perfil + datos del usuario. Accesible con el botón de
// foto en la esquina inferior izquierda de la barra lateral.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { ArrowLeft, Camera, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AccountPage() {
 const router = useRouter();
 const { data: session, update } = useSession();
 const [avatar, setAvatar] = useState<string | null>(null);
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const fileRef = useRef<HTMLInputElement>(null);

 const load = useCallback(async () => {
 try {
 const res = await fetch('/api/me/avatar', { cache: 'no-store' });
 if (res.ok) {
 const data = await res.json();
 setAvatar(data.avatar ?? null);
 }
 } finally {
 setLoading(false);
 }
 }, []);

 useEffect(() => { void load(); }, [load]);

 const pickFile = () => fileRef.current?.click();

 const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
 const file = e.target.files?.[0];
 e.target.value = '';
 if (!file) return;
 if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
 toast.error('Usa una imagen PNG o JPG');
 return;
 }
 if (file.size > 8 * 1024 * 1024) {
 toast.error('La imagen es demasiado grande (máx 8 MB)');
 return;
 }
 setSaving(true);
 try {
 // Se redimensiona en el navegador (canvas) a 256x256 JPEG. Así no se
 // depende de `sharp` en el servidor, que en Windows empaquetado no
 // encontraba su binario nativo y hacía fallar la subida.
 const dataUrl = await new Promise<string>((resolve, reject) => {
 const url = URL.createObjectURL(file);
 const img = new Image();
 img.onload = () => {
 try {
 const S = 256;
 const canvas = document.createElement('canvas');
 canvas.width = S;
 canvas.height = S;
 const ctx = canvas.getContext('2d');
 if (!ctx) throw new Error('sin canvas');
 const scale = Math.max(S / img.width, S / img.height);
 const w = img.width * scale;
 const h = img.height * scale;
 ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
 resolve(canvas.toDataURL('image/jpeg', 0.82));
 } catch (err) {
 reject(err instanceof Error ? err : new Error('No se pudo procesar la imagen'));
 } finally {
 URL.revokeObjectURL(url);
 }
 };
 img.onerror = () => {
 URL.revokeObjectURL(url);
 reject(new Error('No se pudo leer la imagen'));
 };
 img.src = url;
 });
 const res = await fetch('/api/me/avatar', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ image: dataUrl }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(data.error || 'No se pudo guardar la foto');
 return;
 }
 setAvatar(data.avatar);
 // Refresca la sesión JWT para que el sidebar vea la foto nueva al instante
 await update({ avatar: data.avatar });
 toast.success('Foto de perfil actualizada');
 } catch {
 toast.error('Error al procesar la imagen');
 } finally {
 setSaving(false);
 }
 };

 const removeAvatar = async () => {
 setSaving(true);
 try {
 const res = await fetch('/api/me/avatar', { method: 'DELETE' });
 if (!res.ok) {
 toast.error('No se pudo eliminar la foto');
 return;
 }
 setAvatar(null);
 await update({ avatar: null });
 toast.success('Foto eliminada');
 } finally {
 setSaving(false);
 }
 };

 const name = session?.user?.name || '';
 const initial = name.trim().charAt(0).toUpperCase() || 'U';

 return (
 <div className="mx-auto max-w-xl space-y-6">
 <div className="flex items-center gap-3">
 <Button variant="outline" size="icon" onClick={() => router.back()} title="Regresar" aria-label="Regresar" className="h-9 w-9 flex-shrink-0">
 <ArrowLeft className="h-4 w-4" />
 </Button>
 <div>
 <h1 className="text-h1 font-semibold tracking-tight text-fg">Mi cuenta</h1>
 <p className="mt-1 text-body text-fg-muted">Tu información y foto de perfil</p>
 </div>
 </div>

 <Card>
 <CardHeader>
 <CardTitle className="text-lg text-fg">Foto de perfil</CardTitle>
 <CardDescription>
 Se muestra en la barra lateral junto a tu nombre. Se recorta a un cuadrado automáticamente.
 </CardDescription>
 </CardHeader>
 <CardContent className="flex flex-col items-center gap-4">
 {loading ? (
 <div className="flex h-32 w-32 items-center justify-center rounded-full border border-line bg-surface-3">
 <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
 </div>
 ) : (
 <>
 {avatar ? (
 // eslint-disable-next-line @next/next/no-img-element
 <img
 src={avatar}
 alt="Mi foto de perfil"
 className="h-32 w-32 rounded-full object-cover ring-2 ring-line"
 />
 ) : (
 <div className="flex h-32 w-32 items-center justify-center rounded-full bg-primary/15 text-4xl font-semibold text-primary">
 {initial}
 </div>
 )}
 <input
 ref={fileRef}
 type="file"
 accept="image/png,image/jpeg,image/webp"
 className="hidden"
 onChange={onFile}
 />
 <div className="flex items-center gap-2">
 <Button onClick={pickFile} disabled={saving} className="gap-2">
 {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
 {avatar ? 'Cambiar foto' : 'Subir foto'}
 </Button>
 {avatar && (
 <Button variant="outline" onClick={removeAvatar} disabled={saving} className="gap-2">
 <Trash2 className="h-4 w-4" />
 Quitar
 </Button>
 )}
 </div>
 </>
 )}
 </CardContent>
 </Card>

 <Card>
 <CardHeader>
 <CardTitle className="text-lg text-fg">Mis datos</CardTitle>
 </CardHeader>
 <CardContent className="space-y-2 text-sm">
 <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
 <span className="text-fg-subtle">Nombre</span>
 <span className="font-medium text-fg">{name || '—'}</span>
 </div>
 <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
 <span className="text-fg-subtle">Rol</span>
 <span className="font-medium text-fg">{session?.user?.role || '—'}</span>
 </div>
 </CardContent>
 </Card>
 </div>
 );
}
