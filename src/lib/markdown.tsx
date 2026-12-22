// Render mínimo de Markdown para las respuestas del agente (sin dependencias).
// Escapa todo texto; soporta encabezados, negritas, cursivas, código, listas,
// tablas simples, enlaces y saltos de línea. Devuelve React nodes.

import React from 'react';

function inline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Tokens inline en orden: código, negrita, cursiva, enlace.
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\n]+\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith('`')) {
      nodes.push(
        <code key={`${keyPrefix}-c${i}`} className="rounded bg-surface-3 px-1 py-0.5 font-mono text-[12px] text-fg">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(<strong key={`${keyPrefix}-b${i}`} className="font-semibold text-fg">{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      nodes.push(<em key={`${keyPrefix}-i${i}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (mm) {
        nodes.push(
          <a key={`${keyPrefix}-a${i}`} href={mm[2]} target="_blank" rel="noreferrer" className="text-brand underline">
            {mm[1]}
          </a>
        );
      } else nodes.push(token);
    } else {
      nodes.push(token);
    }
    last = m.index + token.length;
    i++;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function renderMarkdown(src: string): React.ReactNode {
  const lines = (src || '').replace(/\r\n/g, '\n').split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Bloque de código ```
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i++;
      }
      i++; // saltar cierre
      out.push(
        <pre key={`pre-${blockKey++}`} className="my-1.5 overflow-x-auto rounded-md bg-surface-3 p-2 font-mono text-[12px] text-fg">
          {code.join('\n')}
        </pre>
      );
      continue;
    }

    // Tabla simple: | a | b | seguida de | --- | --- |
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      const splitRow = (r: string) =>
        r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push(
        <div key={`tbl-${blockKey++}`} className="my-1.5 overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr>
                {header.map((h, hi) => (
                  <th key={hi} className="border border-line px-1.5 py-1 text-left font-semibold text-fg">{inline(h, `th${hi}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, ci) => (
                    <td key={ci} className="border border-line px-1.5 py-1 text-fg-muted">{inline(c, `td${ri}-${ci}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Encabezados
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const cls = level <= 2 ? 'text-[15px] font-semibold text-fg mt-2 mb-1' : 'text-[14px] font-semibold text-fg mt-1.5 mb-0.5';
      out.push(<p key={`h-${blockKey++}`} className={cls}>{inline(h[2], `h${blockKey}`)}</p>);
      i++;
      continue;
    }

    // Listas (vinetas o numeradas)
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
        i++;
      }
      out.push(
        <ul key={`ul-${blockKey++}`} className="my-1 list-disc space-y-0.5 pl-5">
          {items.map((it, ii) => (
            <li key={ii} className="text-[13px] leading-snug text-fg">{inline(it, `li${ii}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Línea vacía
    if (!line.trim()) {
      i++;
      continue;
    }

    // Párrafo: junta líneas consecutivas hasta una vacía o inicio de bloque
    const para: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('```')
    ) {
      para.push(lines[i]);
      i++;
    }
    out.push(
      <p key={`p-${blockKey++}`} className="my-1 whitespace-pre-wrap text-[13px] leading-relaxed text-fg">
        {inline(para.join('\n'), `p${blockKey}`)}
      </p>
    );
  }

  return <>{out}</>;
}
