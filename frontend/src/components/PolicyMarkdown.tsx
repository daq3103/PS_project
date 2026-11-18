import { Fragment, type ReactNode } from "react";

const listItem = /^( *)([-+*]|\d+[.)]) +(.+)$/;
const heading = /^(#{1,6}) +(.+)$/;
const tableDivider = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/;

function safeHref(href: string) {
  if (/[\s\\\p{Cc}]/u.test(href)) return undefined;
  if (/^\/(?!\/)/.test(href) || href.startsWith("#")) return href;
  try {
    const { protocol } = new URL(href);
    if (["https:", "http:", "mailto:", "tel:"].includes(protocol)) return href;
  } catch {
    return undefined;
  }
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokens = /\x60([^\x60\n]+)\x60|\[([^\[\]\n]+)\]\(([^\s()]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|\b_([^_\n]+)_\b/g;
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, code, label, url, bold, boldUnderscore, italic, italicUnderscore] = match;
    const key = match.index;
    nodes.push(text.slice(end, key));
    if (code !== undefined) {
      nodes.push(<code key={key} className="break-words rounded bg-paper px-1">{code}</code>);
    } else if (label !== undefined) {
      const href = safeHref(url);
      nodes.push(href ? <a key={key} className="text-forest underline" href={href}>{label}</a> : label);
    } else if (bold !== undefined || boldUnderscore !== undefined) {
      nodes.push(<strong key={key}>{inline(bold ?? boldUnderscore)}</strong>);
    } else {
      nodes.push(<em key={key}>{inline(italic ?? italicUnderscore)}</em>);
    }
    end = key + token.length;
  }
  nodes.push(text.slice(end));
  return nodes;
}

function cells(line: string) {
  return line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
}

function parseList(lines: string[], start: number, depth = 0) {
  const first = lines[start].match(listItem)!;
  const indent = first[1].length;
  const numbered = /^\d/.test(first[2]);
  const items: ReactNode[] = [];
  let index = start;
  while (index < lines.length) {
    const item = lines[index].match(listItem);
    if (!item || item[1].length !== indent || /^\d/.test(item[2]) !== numbered) break;
    const key = index++;
    const next = lines[index]?.match(listItem);
    let nested: ReactNode;
    if (next && next[1].length > indent && depth < 8) {
      const result = parseList(lines, index, depth + 1);
      nested = result.node;
      index = result.index;
    }
    items.push(<li key={key}>{inline(item[3])}{nested}</li>);
  }
  const classes = "my-2 space-y-1 pl-6";
  return {
    node: numbered
      ? <ol start={Number.parseInt(first[2], 10)} className={`list-decimal ${classes}`}>{items}</ol>
      : <ul className={`list-disc ${classes}`}>{items}</ul>,
    index,
  };
}

function startsTable(lines: string[], index: number) {
  return lines[index].includes("|") && tableDivider.test(lines[index + 1]?.trim() ?? "");
}

// Render the policy Markdown subset as React text and elements. HTML is always text.
export function PolicyMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const key = index;
    const line = lines[index].trim();
    const match = line.match(heading);
    if (!line) {
      index++;
    } else if (match) {
      const level = Math.max(2, match[1].length - 1);
      const Tag = `h${level}` as "h2" | "h3" | "h4" | "h5";
      blocks.push(<Tag key={key} className="mt-6 font-display text-xl text-ink">{inline(match[2])}</Tag>);
      index++;
    } else if (startsTable(lines, index)) {
      const headers = cells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index].includes("|")) rows.push(cells(lines[index++]));
      blocks.push(
        <div key={key} className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-paper">
              <tr>{headers.map((cell, i) => <th key={i} scope="col" className="border border-line p-2">{inline(cell)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, i) => <tr key={i}>
                {headers.map((_, j) => <td key={j} className="border border-line p-2">{inline(row[j] ?? "")}</td>)}
              </tr>)}
            </tbody>
          </table>
        </div>,
      );
    } else if (listItem.test(lines[index])) {
      const list = parseList(lines, index);
      blocks.push(<Fragment key={key}>{list.node}</Fragment>);
      index = list.index;
    } else {
      const paragraph = [line];
      index++;
      while (index < lines.length && lines[index].trim() &&
        !heading.test(lines[index].trim()) && !listItem.test(lines[index]) && !startsTable(lines, index)) {
        paragraph.push(lines[index++].trim());
      }
      blocks.push(<p key={key}>{inline(paragraph.join(" "))}</p>);
    }
  }
  return <div className="space-y-4 break-words leading-7 text-ink">{blocks}</div>;
}
