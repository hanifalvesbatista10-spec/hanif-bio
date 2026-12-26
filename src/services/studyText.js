// Estudos Guiados: regras sem tela e sem banco. O texto de um tema é escrito num campo só, com marcações simples
// (## título, - lista, 1. passos, **negrito**, | tabela |, ![legenda](imagem)), e vira blocos aqui. Nada de HTML: a tela monta elementos.

export const STUDY_CATEGORIES = ["Clínico", "Trauma", "Procedimentos", "Pediatria", "Obstetrícia"];

export const STUDY_TEMPLATE = `## Resumo


## 1. A ocorrência


## 2. Chegada na cena

**Segurança vem antes de tocar na vítima.**

**EPIs obrigatórios:**

## 3. Avaliação


## 4. Suporte básico


## 5. Suporte avançado


## Por que isso funciona


## Materiais


## Erros comuns


## Fontes

`;

const HEADING = /^(#{1,3})\s+(.*)$/;
const LIST_ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const TABLE_DIVIDER = /^\|?[\s:|-]+\|?$/;
// imagem numa linha só: ![legenda](endereço). Só arquivo do próprio site (/...) ou https; o resto continua como texto.
const IMAGE = /^!\[([^\]]*)\]\(((?:\/(?![\/\\])|https:\/\/)[^\s)]+)\)$/;

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());

const newList = (marker) => ({ type: "list", ordered: /\d/.test(marker), start: /\d/.test(marker) ? parseInt(marker, 10) : 1, items: [] });

export function parseStudyText(source) {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let sections = 0;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) { index += 1; continue; }

    const heading = trimmed.match(HEADING);
    if (heading) {
      const major = heading[1].length < 3;
      if (major) sections += 1;
      blocks.push({ type: major ? "h2" : "h3", text: heading[2].trim(), ...(major ? { id: `parte-${sections}` } : {}) });
      index += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) { blocks.push({ type: "hr" }); index += 1; continue; }

    const image = trimmed.match(IMAGE);
    if (image) { blocks.push({ type: "img", alt: image[1].trim(), src: image[2] }); index += 1; continue; }

    if (trimmed.startsWith("|")) {
      const rows = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) { rows.push(lines[index].trim()); index += 1; }
      const hasHead = rows.length > 1 && TABLE_DIVIDER.test(rows[1]);
      blocks.push({ type: "table", head: hasHead ? cells(rows[0]) : [], rows: (hasHead ? rows.slice(2) : rows).map(cells) });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoted = [];
      while (index < lines.length && lines[index].trim().startsWith(">")) { quoted.push(lines[index].trim().replace(/^>\s?/, "")); index += 1; }
      blocks.push({ type: "quote", lines: quoted });
      continue;
    }

    const first = line.match(LIST_ITEM);
    if (first) {
      const list = newList(first[2]);
      const base = first[1].length;
      while (index < lines.length) {
        const current = lines[index];
        const match = current.match(LIST_ITEM);
        const last = list.items[list.items.length - 1];
        if (match && match[1].length >= base + 2 && last) {
          // item recuado: sublista do item anterior
          if (!last.children) last.children = { ...newList(match[2]), indent: match[1].length };
          last.children.items.push({ text: match[3].trim(), children: null });
        } else if (match) {
          if (/\d/.test(match[2]) !== list.ordered) break;
          list.items.push({ text: match[3].trim(), children: null });
        } else if (/^\s{2,}[^\s>|]/.test(current) && last) {
          // linha quebrada: mais recuada que o subitem, continua o subitem; senão, o item
          const inChild = last.children && current.match(/^\s*/)[0].length > last.children.indent;
          const target = inChild ? last.children.items[last.children.items.length - 1] : last;
          target.text += ` ${current.trim()}`;
        } else break;
        index += 1;
      }
      blocks.push(list);
      continue;
    }

    const paragraph = [];
    while (index < lines.length) {
      const text = lines[index].trim();
      if (!text || HEADING.test(text) || text.startsWith("|") || text.startsWith(">") || IMAGE.test(text) || LIST_ITEM.test(lines[index])) break;
      paragraph.push(text);
      index += 1;
    }
    blocks.push({ type: "p", lines: paragraph });
  }
  return blocks;
}

// Partes de uma linha: texto, negrito, itálico e link (só http/https; qualquer outra coisa fica como texto).
// o asterisco só vira itálico se abrir e fechar junto da palavra ("dose*" de nota de rodapé continua asterisco)
const INLINE = /\*\*(.+?)\*\*|(?<![\p{L}\p{N}*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\p{L}\p{N}*])|\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/u;

export function parseInline(text) {
  const parts = [];
  let rest = String(text || "");
  while (rest) {
    const match = rest.match(INLINE);
    if (!match) { parts.push({ type: "text", text: rest }); break; }
    if (match.index > 0) parts.push({ type: "text", text: rest.slice(0, match.index) });
    if (match[1] !== undefined) parts.push({ type: "bold", parts: parseInline(match[1]) });
    else if (match[2] !== undefined) parts.push({ type: "italic", parts: parseInline(match[2]) });
    else parts.push({ type: "link", href: match[4], parts: parseInline(match[3]) });
    rest = rest.slice(match.index + match[0].length);
  }
  return parts;
}

// Nada escrito além do modelo: não dá para publicar.
export const isUnwritten = (body) => !String(body || "").trim() || String(body).replace(/\r\n?/g, "\n").trim() === STUDY_TEMPLATE.trim();

export const searchKey = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Temas agrupados por categoria: primeiro as categorias padrão, na ordem delas; as outras em ordem alfabética.
export function groupTopics(topics) {
  const groups = new Map();
  topics.forEach((topic) => {
    const name = (topic.category || "").trim() || "Outros";
    const key = searchKey(name);
    if (!groups.has(key)) groups.set(key, { key, name, topics: [] });
    groups.get(key).topics.push(topic);
  });
  const rank = (group) => {
    const at = STUDY_CATEGORIES.findIndex((name) => searchKey(name) === group.key);
    return at < 0 ? STUDY_CATEGORIES.length : at;
  };
  return [...groups.values()]
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "pt-BR"))
    .map((group) => ({ ...group, topics: [...group.topics].sort((a, b) => a.title.localeCompare(b.title, "pt-BR")) }));
}

export const formatReviewed = (date) => (date ? String(date).slice(0, 10).split("-").reverse().join("/") : "");
