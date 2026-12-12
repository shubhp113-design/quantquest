import { useMemo } from 'react';
import katex from 'katex';
import { marked } from 'marked';
import { cn } from '@/lib/cn';

interface MathContentProps {
  content: string;
  className?: string;
  inline?: boolean;
}

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: true,
    });
  } catch {
    return tex;
  }
}

/**
 * Renders mixed Markdown + HTML + LaTeX (supporting $...$, $$...$$, \(...\), \[...\],
 * and \begin{align*}...\end{align*}) safely by extracting math blocks before Markdown parsing.
 */
function parseMathAndMarkdown(input: string, inline: boolean): string {
  if (!input) return '';

  const mathTokens: string[] = [];
  const pushToken = (html: string) => {
    const idx = mathTokens.length;
    mathTokens.push(html);
    return `@@MATH_TOKEN_${idx}@@`;
  };

  let text = input;

  // 1. Standalone LaTeX environments like \begin{align*}...\end{align*}
  text = text.replace(
    /\\begin\{(align\*?|aligned|equation\*?|gather\*?|bmatrix|pmatrix|matrix|cases)\}([\s\S]*?)\\end\{\1\}/g,
    (match) => pushToken(renderLatex(match, true))
  );

  // 2. Display math: $$...$$ and \[...\]
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, true))
  );
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, true))
  );

  // 3. Inline math: \(...\)
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, false))
  );

  // 4. Inline math: $...$ (avoid matching escaped \$ or currency like $50 followed by space)
  text = text.replace(/(?<!\\)\$(?!\$)((?:\\.|[^$\\])+?)(?<!\\)\$/g, (_m, tex: string) => {
    // Skip pure currency spans like "$50 to "
    if (/^\d[\d,.]*\s+/.test(tex)) return `$${tex}$`;
    return pushToken(renderLatex(tex, false));
  });

  // 5. Parse Markdown
  let html = inline
    ? (marked.parseInline(text, { breaks: true }) as string)
    : (marked.parse(text, { breaks: true }) as string);

  // 6. Restore KaTeX HTML
  html = html.replace(/@@MATH_TOKEN_(\d+)@@/g, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return mathTokens[idx] ?? '';
  });

  return html;
}

export function MathContent({ content, className, inline = false }: MathContentProps) {
  const html = useMemo(() => parseMathAndMarkdown(content, inline), [content, inline]);

  if (inline) {
    return (
      <span
        className={cn('inline-block align-baseline', className)}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <div
      className={cn('math-prose text-slate-300', className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
