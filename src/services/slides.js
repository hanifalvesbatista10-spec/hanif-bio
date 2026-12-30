// Slides do módulo (SQL 70): um link da Canva por módulo, numa tabela separada porque o aluno só pode ler
// depois da garantia de 7 dias (o nome do módulo ele lê desde o primeiro dia).
import { supabase } from "./supabase";

// { urls: { [moduleId]: url }, available }. Sem a tabela (SQL 70 ainda não rodou) as telas escondem os slides.
export async function fetchModuleSlides(moduleIds) {
  if (moduleIds && moduleIds.length === 0) return { urls: {}, available: false };
  let query = supabase.from("module_slides").select("module_id,url");
  if (moduleIds) query = query.in("module_id", moduleIds);
  const { data, error } = await query;
  if (error) return { urls: {}, available: false };
  return { urls: Object.fromEntries((data || []).map((row) => [row.module_id, row.url])), available: true };
}

// url "" apaga o link do módulo. Só o administrador grava (RLS).
export async function saveModuleSlides(moduleId, url) {
  const { error } = url
    ? await supabase.from("module_slides").upsert({ module_id: moduleId, url, updated_at: new Date().toISOString() })
    : await supabase.from("module_slides").delete().eq("module_id", moduleId);
  return error;
}
