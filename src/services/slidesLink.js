// Confere o que o dono colou no campo de slides do módulo e devolve o endereço limpo da apresentação na Canva.
// Aceita o link de "Compartilhar > Incorporar" (ou o código HTML inteiro). Link de EDIÇÃO é recusado: quem o
// tiver pode mexer na apresentação, e o aluno consegue ver o endereço. A mesma regra está no banco (SQL 70).
const DESIGN = /^https:\/\/(?:www\.)?canva\.com\/design\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?\/(view|watch|edit)(?:[?#].*)?$/i;

// { url } quando serve (url "" = campo vazio, módulo sem slides) ou { error } com a mensagem para a tela.
export function parseSlidesLink(input) {
  let text = String(input || "").trim();
  if (!text) return { url: "" };
  if (text.startsWith("<")) text = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(text)?.[1] || text;
  if (/^https?:\/\/canva\.link\//i.test(text)) {
    return { error: "Esse é o link curto (canva.link). Na Canva, use Compartilhar → Incorporar e cole o link que aparecer lá." };
  }
  const match = DESIGN.exec(text);
  if (!match) return { error: "Não reconheci uma apresentação da Canva. Cole o link de Compartilhar → Incorporar." };
  const [, id, token, mode] = match;
  if (mode.toLowerCase() === "edit") {
    return { error: "Esse é o link de edição, que deixa mexer na apresentação. Cole o de Compartilhar → Incorporar." };
  }
  return { url: `https://www.canva.com/design/${id}/${token ? `${token}/` : ""}${mode.toLowerCase()}` };
}
