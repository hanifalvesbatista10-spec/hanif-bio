// Conversão entre as linhas do banco e o modelo do editor de perguntas (provas e banco de questões).
import { hasOptions } from "./forms";
import { emptyBlock } from "./formsImport";

const norm = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

export const numberOrNull = (value) => {
  const text = String(value ?? "").trim().replace(",", ".");
  if (text === "") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};

// linhas do banco -> modelo do editor
export function blockFromRows(row, key) {
  const options = Array.isArray(row.options) ? row.options : [];
  const correct = key?.correct;
  const block = {
    ...emptyBlock(row.type),
    id: row.id,
    isNew: false,
    title: row.title || "",
    description: row.description || "",
    image_url: row.image_url || "",
    required: Boolean(row.required),
    points: Number(row.points) || 0,
    topic: row.topic || "",
    subtopic: row.subtopic || "",
    options: hasOptions(row.type) ? options : [],
    tolerance: key?.tolerance ?? "",
    partial_credit: Boolean(key?.partial_credit),
    annulled: Boolean(key?.annulled),
    feedback: key?.feedback || "",
    feedback_image_url: key?.feedback_image_url || "",
  };
  if (correct === null || correct === undefined) return block;
  if (row.type === "choice") block.correct_idx = options.findIndex((option) => norm(option) === norm(correct));
  else if (row.type === "multi_choice") block.correct_set = (Array.isArray(correct) ? correct : [correct]).map((c) => options.findIndex((option) => norm(option) === norm(c))).filter((i) => i >= 0);
  else if (row.type === "true_false" || row.type === "yes_no") block.tf = String(correct);
  else if (row.type === "short_text") block.accepted_text = (Array.isArray(correct) ? correct : [correct]).join("\n");
  else if (row.type === "number") block.number_value = String(correct);
  return block;
}

// modelo do editor -> gabarito
export function keyFromBlock(block) {
  let correct = null;
  const options = block.options.map((option) => option.trim());
  if (block.type === "choice" && block.correct_idx >= 0) correct = options[block.correct_idx] || null;
  else if (block.type === "multi_choice" && block.correct_set.length) correct = [...block.correct_set].sort((a, b) => a - b).map((i) => options[i]).filter(Boolean);
  else if ((block.type === "true_false" || block.type === "yes_no") && block.tf) correct = block.tf;
  else if (block.type === "short_text") {
    const lines = block.accepted_text.split("\n").map((line) => line.trim()).filter(Boolean);
    correct = lines.length > 1 ? lines : lines[0] || null;
  } else if (block.type === "number") correct = numberOrNull(block.number_value);
  return {
    block_id: block.id,
    correct,
    tolerance: block.type === "number" ? numberOrNull(block.tolerance) : null,
    partial_credit: block.type === "multi_choice" ? Boolean(block.partial_credit) : false,
    annulled: Boolean(block.annulled),
    feedback: block.feedback.trim() || null,
    feedback_image_url: block.feedback_image_url || null,
  };
}
