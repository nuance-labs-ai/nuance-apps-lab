/**
 * Markdown as HTML that is safe to put in the page.
 *
 * The board shows prose the model wrote, and the model reads the web, so the
 * text is not trusted: every character is escaped first, and only the tags
 * written here ever come out. Links open in a new tab and go to http or
 * https addresses only.
 *
 * The subset is what answers are written in: headings, paragraphs, lists,
 * quotes, rules, fenced code, tables, and inline code, bold, italic, links.
 */

const escape = (text) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : null);

/**
 * Inline markup. The text is escaped, then code spans and links are set
 * aside as they are found, so nothing inside them is read as markup.
 */
function inline(text) {
  const spans = [];
  const aside = (html) => `\u0000${spans.push(html) - 1}\u0000`;
  const link = (href, label) => aside(`<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  return escape(text)
    .replace(/`([^`\n]+)`/g, (whole, code) => aside(`<code>${code}</code>`))
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (whole, label, url) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      return href ? link(href, label) : label;
    })
    .replace(/(^|[\s(])(https?:\/\/[^\s<)\u0000]+[^\s<).,;:!?\u0000])/g, (whole, lead, url) => lead + link(url.replace(/&amp;/g, "&"), url))
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/\u0000(\d+)\u0000/g, (whole, index) => spans[Number(index)]);
}

const cells = (row) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

const isRule = (line) => /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line);
const isDivider = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** A list starting at `lines[at]`, with items indented deeper nested inside. */
function list(lines, at) {
  const first = ITEM.exec(lines[at]);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let i = at;
  while (i < lines.length) {
    const item = ITEM.exec(lines[i]);
    if (!item || item[1].length < indent) break;
    if (item[1].length > indent) {
      const nested = list(lines, i);
      items[items.length - 1] += nested.html;
      i = nested.next;
      continue;
    }
    items.push(inline(item[3]));
    i += 1;
    // A line indented under an item, that is no item itself, continues it.
    while (i < lines.length && lines[i].trim() !== "" && !ITEM.test(lines[i]) && /^\s+/.test(lines[i])) {
      items[items.length - 1] += ` ${inline(lines[i].trim())}`;
      i += 1;
    }
  }
  const tag = ordered ? "ol" : "ul";
  return { html: `<${tag}>${items.map((item) => `<li>${item}</li>`).join("")}</${tag}>`, next: i };
}

/**
 * @param {string} source markdown, possibly still being written
 * @returns {string} HTML made only of the tags this file writes
 */
export function markdown(source) {
  const lines = String(source ?? "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i += 1;
      continue;
    }
    const fence = /^\s{0,3}(```+|~~~+)\s*([\w+#.-]*)/.exec(line);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i += 1;
      const language = fence[2] ? ` data-language="${escape(fence[2])}"` : "";
      out.push(`<pre${language}><code>${escape(body.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (isRule(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const quoted = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      out.push(`<blockquote>${markdown(quoted.join("\n"))}</blockquote>`);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isDivider(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") rows.push(cells(lines[i++]));
      out.push(
        `<div class="table"><table><thead><tr>${head.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows.map((row) => `<tr>${head.map((unused, at) => `<td>${inline(row[at] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`,
      );
      continue;
    }
    if (ITEM.test(line)) {
      const made = list(lines, i);
      out.push(made.html);
      i = made.next;
      continue;
    }
    const paragraph = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s{0,3}(#{1,6}\s|```|~~~|>)/.test(lines[i]) &&
      !isRule(lines[i]) &&
      !(ITEM.test(lines[i]) && paragraph.length > 0)
    ) {
      paragraph.push(lines[i++].trim());
    }
    // A line no block above took still has to be read, or the loop would not move.
    if (paragraph.length === 0) paragraph.push(lines[i++].trim());
    out.push(`<p>${inline(paragraph.join(" "))}</p>`);
  }
  return out.join("\n");
}
