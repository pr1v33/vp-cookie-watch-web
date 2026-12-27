/** Copies part of a page for pasting in an email: its structure and tables, without the page's fonts and colours. */

const KEPT = new Set(['P', 'UL', 'OL', 'LI', 'H2', 'H3', 'STRONG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
const NOT_COPIED = 'no-print';

/** Rebuilds the nodes with bare elements. Containers disappear, what they hold stays. */
function bare(node: Node): Node[] {
  if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(node.textContent ?? '')];
  if (!(node instanceof HTMLElement) || node.classList.contains(NOT_COPIED)) return [];
  const children = [...node.childNodes].flatMap(bare);
  if (!KEPT.has(node.tagName)) return children;
  const out = document.createElement(node.tagName);
  if (node.classList.contains('subject')) {
    const strong = document.createElement('strong');
    strong.append(...children);
    out.append(strong);
  } else out.append(...children);
  if (node.tagName === 'TABLE') {
    // Email apps draw no borders of their own.
    out.setAttribute('border', '1');
    out.setAttribute('cellpadding', '4');
    out.setAttribute('cellspacing', '0');
    out.style.borderCollapse = 'collapse';
  }
  if (node.tagName === 'TH') out.setAttribute('align', 'left');
  return [out];
}

/** Plain text: a blank line between paragraphs, tabs between the cells of a table. */
function plain(nodes: Node[]): string {
  const block = (n: Node): string => {
    if (!(n instanceof HTMLElement)) return n.textContent ?? '';
    if (n instanceof HTMLTableElement) return [...n.rows].map((r) => [...r.cells].map((c) => c.textContent).join('\t')).join('\n');
    if (n.tagName === 'UL' || n.tagName === 'OL') return [...n.children].map((li) => `- ${li.textContent}`).join('\n');
    return n.textContent ?? '';
  };
  return nodes.map(block).filter((s) => s.trim()).join('\n\n') + '\n';
}

export function copyClean(...parts: HTMLElement[]): boolean {
  const nodes = parts.flatMap(bare);
  const holder = document.createElement('div');
  holder.append(...nodes);
  let written = false;
  // A copy event writes this HTML as it is; navigator.clipboard.write() lets the browser add styles back.
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault();
    e.clipboardData?.setData('text/html', holder.innerHTML);
    e.clipboardData?.setData('text/plain', plain(nodes));
    written = e.clipboardData !== null;
  };
  document.addEventListener('copy', onCopy, { once: true });
  const done = document.execCommand('copy');
  document.removeEventListener('copy', onCopy);
  return done && written;
}
