'use client';

// Globo global del agente de IA: visible en toda la interfaz para cualquier
// usuario con sesión. Las respuestas se muestran en Markdown. La imagen de
// publicidad NO se genera aquí: vive en Mensajes y anuncios → Crear publicidad.

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bot, MessageCircle, Send, X, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { renderMarkdown } from '@/lib/markdown';
import { cn } from '@/lib/utils';

interface BubbleMsg {
  role: 'user' | 'assistant';
  content: string;
  tools?: string[];
}

export default function AgentBubble() {
  const pathname = usePathname();
 // En el POS el panel derecho (botón Cobrar) ocupa la esquina inferior derecha:
 // el globo y su panel se abren a la izquierda para no tapar el cobro.
 const onPos = Boolean(pathname && pathname.startsWith('/pos'));
 const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<BubbleMsg[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [open, messages]);

  const ask = async () => {
    const q = question.trim();
    if (!q || asking) return;
    setAsking(true);
    setQuestion('');
    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, conversationId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo consultar al agente');
      setConversationId(d.conversationId ?? null);
      setMessages((prev) => [...prev, { role: 'assistant', content: d.reply || '(sin respuesta)', tools: d.tools || [] }]);
    } catch (e) {
      setMessages((prev) => [...prev, { role: 'assistant', content: e instanceof Error ? e.message : 'Error' }]);
    } finally {
      setAsking(false);
    }
  };

  const reset = () => {
    setConversationId(null);
    setMessages([]);
  };

  return (
    <>
      {/* Panel */}
      {open && (
        <div className={cn("fixed bottom-20 z-40 flex h-[min(70vh,560px)] w-[min(92vw,400px)] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl", onPos ? "left-4 lg:left-[272px]" : "right-4")}>
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-brand" />
              <span className="text-body font-semibold text-fg">Asistente del POS</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={reset}
                title="Nueva conversación"
                className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Cerrar"
                className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {messages.length === 0 ? (
              <p className="text-small text-fg-muted">
                Pregunta por ventas, stock, pedidos o clientes. Ejemplo: «¿cuánto vendí hoy?» o «¿qué productos están bajo mínimo?».
              </p>
            ) : (
              messages.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={cn(
                      'max-w-[92%] rounded-lg px-3 py-2',
                      m.role === 'user' ? 'bg-primary/20 text-small text-fg' : 'border border-line bg-surface-2 text-fg'
                    )}
                  >
                    {m.role === 'user' ? (
                      <p className="whitespace-pre-wrap text-small">{m.content}</p>
                    ) : (
                      <div className="agent-markdown">{renderMarkdown(m.content)}</div>
                    )}
                    {m.tools && m.tools.length > 0 && (
                      <p className="mt-1 text-caption text-fg-subtle">Herramientas: {m.tools.join(', ')}</p>
                    )}
                  </div>
                </div>
              ))
            )}
            {asking && <p className="text-small text-fg-subtle">Pensando…</p>}
            <div ref={endRef} />
          </div>

          <div className="flex items-end gap-2 border-t border-line p-2">
            <textarea
              ref={inputRef}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void ask();
                }
              }}
              rows={1}
              placeholder="Escribe tu pregunta…"
              disabled={asking}
              className="max-h-24 min-h-9 flex-1 resize-none rounded-md border border-line bg-surface px-2.5 py-1.5 text-small text-fg outline-none focus:border-brand-strong"
            />
            <Button size="icon" onClick={() => void ask()} disabled={asking || !question.trim()} title="Enviar" aria-label="Enviar mensaje">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Botón flotante */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={open ? 'Cerrar asistente' : 'Abrir asistente'}
        className={cn("fixed bottom-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-colors hover:bg-primary/90", onPos ? "left-4 lg:left-[272px]" : "right-4")}
        aria-label="Asistente del POS"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
      </button>
    </>
  );
}
