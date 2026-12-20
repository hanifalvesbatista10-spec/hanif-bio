// Regras de uma questão do banco (sem acesso a dados): o que é válido, o que pode ser copiado de uma prova
// e como o modelo do editor vira uma linha de question_bank.
import { hasOptions } from "./forms";
import { blockFromRows, keyFromBlock } from "./formBlocks";
import { hasKey } from "./formsImport";

export const BANK_TYPES = ["choice", "multi_choice", "true_false", "yes_no"];
const FIXED_OPTIONS = { true_false: ["Verdadeiro", "Falso"], yes_no: ["Sim", "Não"] };

// mesmo agrupamento do banco (form_norm): ignora maiúsculas, acentos e espaços sobrando
export const topicKey = (name) =>
  String(name ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const filled = (block) => block.options.map((option) => option.trim()).filter(Boolean);

function hasCorrect(block) {
  if (!hasKey(block)) return false;
  const { correct } = keyFromBlock(block);
  return Array.isArray(correct) ? correct.length > 0 : Boolean(correct);
}

function optionsProblem(block) {
  if (!hasOptions(block.type)) return "";
  const options = filled(block);
  if (options.length < 2) return "few";
  return new Set(options.map(topicKey)).size < options.length ? "repeated" : "";
}

// Motivo para uma pergunta de prova não poder ser copiada ("" = pode). Sem tema pode: ganha o tema do lote.
export function skipReason(block) {
  if (!BANK_TYPES.includes(block.type)) return "Tipo não aceito no treino";
  if (block.annulled) return "Anulada";
  if (!hasCorrect(block)) return "Sem gabarito";
  const options = optionsProblem(block);
  if (options === "few") return "Menos de 2 alternativas";
  if (options === "repeated") return "Alternativas repetidas";
  return "";
}

export function bankProblem(block) {
  if (!BANK_TYPES.includes(block.type)) return "Tipo não aceito no treino";
  if (!block.title.trim()) return "Falta o enunciado.";
  if (!String(block.topic || "").trim()) return "Informe o tema.";
  const options = optionsProblem(block);
  if (options === "few") return "Coloque ao menos 2 alternativas.";
  if (options === "repeated") return "Há alternativas repetidas.";
  if (!hasCorrect(block)) return "Marque a resposta correta.";
  return "";
}

// Texto colado em que duas questões ficaram no mesmo bloco (faltou a linha "---"): o importador juntaria as duas em uma,
// com o gabarito errado. JSON não usa esse separador.
export function mergedQuestions(text) {
  const clean = String(text || "").replace(/\r/g, "").trim();
  if (clean.startsWith("[") || clean.startsWith("{")) return false;
  return clean.split(/\n\s*---+\s*\n/).some((chunk) =>
    (chunk.match(/^\s*(corretas?|resposta correta|gabarito|correct)\s*:/gim) || []).length > 1
    || (chunk.match(/^\s*(quest[aã]o|pergunta)\s*\d+/gim) || []).length > 1);
}

const textOrNull = (value) => String(value || "").trim() || null;

export function bankRowFromBlock(block) {
  const key = keyFromBlock(block);
  return {
    type: block.type,
    title: block.title.trim(),
    description: textOrNull(block.description),
    image_url: block.image_url || null,
    options: hasOptions(block.type) ? filled(block) : FIXED_OPTIONS[block.type],
    correct: key.correct,
    feedback: key.feedback,
    feedback_image_url: key.feedback_image_url,
    topic: String(block.topic || "").trim(),
    subtopic: textOrNull(block.subtopic),
  };
}

export function blockFromBank(row) {
  return blockFromRows(
    { ...row, required: true, points: 1 },
    { correct: row.correct, feedback: row.feedback, feedback_image_url: row.feedback_image_url },
  );
}
