import { useMemo } from 'react';
import katex from 'katex';
import { marked } from 'marked';
import { cn } from '@/lib/cn';

interface MathContentProps {
  content: string;
  className?: string;
  inline?: boolean;
}

const MATH_TOKEN_START = '\uE000MATH';
const DOLLAR_TOKEN = '\uE000DOLLAR\uE001';
const TOKEN_END = '\uE001';

const CURRENCY_WORDS_RE =
  /\b(?:to|or|and|for|each|per|in|on|of|with|an|the|more|less|if|at|by|from|into|is|are|was|were|be|will|would|can|you|he|she|it|they|we|his|her|their|your|share|shares|dollar|dollars|ounce|ounces|year|years|month|months|day|days|week|weeks)\b(?:\s+\S|\s*$)/;

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      output: 'html',
      throwOnError: false,
      strict: false,
      trust: true,
    });
  } catch {
    return tex;
  }
}

function normalizeText(input: string): string {
  let text = input
    .replace(/\u0080/g, '€')
    .replace(/\u0085/g, '…')
    .replace(/[\u0091\u0092]/g, "'")
    .replace(/[\u0093\u0094]/g, '"')
    .replace(/\u0095/g, '•')
    .replace(/\u0096/g, '–')
    .replace(/\u0097/g, '—')
    .replace(/\u00a0/g, ' ');

  // Strip empty spacer display blocks like $$\$$ or $$\\$$
  text = text.replace(/\$\$\s*\\\\\s*\$\$/g, '\n\n');

  // Repair unbalanced leading $$<short>$ when $$ count is odd (e.g. $$9$, $$\dfrac{1}{4}$)
  const ddMatches = text.match(/\$\$/g);
  if (ddMatches && ddMatches.length % 2 === 1) {
    text = text.replace(
      /(^|(?<=\s|<br>|<br\/>|<br \/>))\$\$([^\n$]{1,80}?)\$(?!\$)/gi,
      (_m, prefix: string, inner: string) => `${prefix}$${inner}$`
    );
  }

  return text;
}

function isCurrencySpan(inner: string): boolean {
  if (!inner) return true;
  if (inner.includes('\n') && !/\\begin\{/.test(inner)) return true;
  if (!/^\d[\d,]*(?:\.\d+)?[kKmMbB]?(?:\s+|$)/.test(inner)) return false;
  if (inner.includes('\n')) return true;

  const plain = inner
    .replace(/\\text\{[^}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .trim();

  if (/^\d{1,3}(?:,\d{3})+/.test(inner) && /[a-zA-Z]{2,}/.test(plain)) {
    return true;
  }

  const proseWords = plain.match(/\b[a-z]{2,}\b/g) ?? [];
  if (proseWords.length >= 2) return true;
  if (CURRENCY_WORDS_RE.test(plain)) return true;

  return false;
}

function isEscaped(text: string, idx: number): boolean {
  let backslashes = 0;
  for (let k = idx - 1; k >= 0 && text[k] === '\\'; k--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

/**
 * Renders mixed Markdown + HTML + LaTeX (supporting $...$, $$...$$, \(...\), \[...\],
 * and LaTeX environments) safely by extracting math blocks in strict display -> inline -> env -> $...$ order.
 */
function parseMathAndMarkdown(input: string, inline: boolean): string {
  if (!input) return '';

  const mathTokens: string[] = [];
  const pushToken = (html: string) => {
    const idx = mathTokens.length;
    mathTokens.push(html);
    return `${MATH_TOKEN_START}${idx}${TOKEN_END}`;
  };

  let text = normalizeText(input);

  // Pass 1: Display math ($$...$$ and \[...\]) FIRST so inner \begin{cases} etc. are never pre-tokenized
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, true))
  );
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, true))
  );

  // Pass 2: Inline \(...\)
  text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_m, tex: string) =>
    pushToken(renderLatex(tex, false))
  );

  // Pass 3: Currency-aware single $...$ scanner (runs before standalone env extraction so inline $\lambda = \begin{bmatrix}...\end{bmatrix}$ stays intact)
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '\uE000') {
      const endTok = text.indexOf(TOKEN_END, i);
      if (endTok !== -1) {
        out += text.slice(i, endTok + 1);
        i = endTok + 1;
        continue;
      }
    }

    if (text[i] === '\\' && text[i + 1] === '$') {
      out += DOLLAR_TOKEN;
      i += 2;
      continue;
    }

    if (text[i] === '$' && !isEscaped(text, i) && text[i + 1] !== '$') {
      // Search for closing unescaped single $ before a paragraph break or tokenized block
      let closeIdx = -1;
      for (let j = i + 1; j < text.length; j++) {
        if (text[j] === '\uE000') break;
        if (text[j] === '\n' && text[j + 1] === '\n') break;
        if (
          text[j] === '<' &&
          /^<br\s*\/?>\s*<br\s*\/?>/i.test(text.slice(j, j + 16))
        ) {
          break;
        }
        if (text[j] === '$' && !isEscaped(text, j) && text[j + 1] !== '$') {
          closeIdx = j;
          break;
        }
      }

      if (closeIdx !== -1) {
        const inner = text.slice(i + 1, closeIdx);
        if (!isCurrencySpan(inner)) {
          out += pushToken(renderLatex(inner, false));
          i = closeIdx + 1;
          continue;
        }
      }

      out += DOLLAR_TOKEN;
      i += 1;
      continue;
    }

    out += text[i];
    i += 1;
  }

  // Pass 4: Standalone LaTeX environments not already inside display/inline delimiters
  out = out.replace(
    /\\begin\{(align\*?|aligned|equation\*?|gather\*?|bmatrix|pmatrix|matrix|cases)\}([\s\S]*?)\\end\{\1\}/g,
    (match) => pushToken(renderLatex(match, true))
  );

  // Pass 5: Parse Markdown
  let html = inline
    ? (marked.parseInline(out, { breaks: true }) as string)
    : (marked.parse(out, { breaks: true }) as string);

  // Pass 6: Restore KaTeX HTML and literal dollar signs
  html = html.replace(/\uE000MATH(\d+)\uE001/g, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return mathTokens[idx] ?? '';
  });
  html = html.replace(/\uE000DOLLAR\uE001/g, '$');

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
      className={cn('math-prose text-[var(--text-secondary)]', className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
