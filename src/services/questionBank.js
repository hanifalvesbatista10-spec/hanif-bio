// Banco de questões (SQL 68) no painel. Só o administrador lê e grava (RLS).
import { fetchAllRows } from "./paging";
import { supabase } from "./supabase";

const missing = (error) => /question_bank|does not exist|42P01|PGRST205/i.test(`${error?.code || ""} ${error?.message || ""}`);

export async function loadBank() {
  const { data, error } = await fetchAllRows(() =>
    supabase.from("question_bank").select("*, question_bank_products(product_id)").order("created_at", { ascending: false }).order("id"));
  if (error) {
    if (missing(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data.map((row) => ({ ...row, product_ids: (row.question_bank_products || []).map((link) => link.product_id) })) };
}

// Questão e cursos são gravados juntos no banco (funções do SQL 68): se algo falhar, não sobra nada pela metade.
// Questão já copiada de uma prova (mesma origem) é pulada.
export async function saveBankQuestions(rows, productIds = []) {
  if (!rows.length) return { added: 0, skipped: 0 };
  const { data, error } = await supabase.rpc("question_bank_add", { p_rows: rows, p_product_ids: productIds });
  if (error) throw error;
  return { added: data, skipped: rows.length - data };
}

export async function updateBankQuestion(id, row, productIds) {
  const { error } = await supabase.rpc("question_bank_update", { p_id: id, p_row: row, p_product_ids: productIds });
  if (error) throw error;
}

export async function setBankActive(id, active) {
  const { error } = await supabase.from("question_bank").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function deleteBankQuestion(id) {
  const { error } = await supabase.from("question_bank").delete().eq("id", id);
  if (error) throw error;
}
