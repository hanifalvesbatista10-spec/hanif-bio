// Estudos Guiados (SQL 69). O administrador grava; o aluno com curso ativo lê os publicados (RLS).
import { fetchAllRows } from "./paging";
import { supabase } from "./supabase";

const missing = (error) => /study_topics|42P01|PGRST205/i.test(`${error?.code || ""} ${error?.message || ""}`)
  && /does not exist|not find|42P01|PGRST205/i.test(`${error?.code || ""} ${error?.message || ""}`);

const LIST_FIELDS = "id,title,category,practice_topic,status,reviewed_on,updated_at";

// { ready: false } enquanto o SQL 69 não for rodado.
export async function loadStudyTopics({ publishedOnly = false } = {}) {
  const { data, error } = await fetchAllRows(() => {
    let query = supabase.from("study_topics").select(LIST_FIELDS).order("category").order("title").order("id");
    if (publishedOnly) query = query.eq("status", "published");
    return query;
  });
  if (error) {
    if (missing(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data };
}

export async function loadStudyTopic(id) {
  const { data, error } = await supabase.from("study_topics").select(`${LIST_FIELDS},body`).eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveStudyTopic(id, row) {
  const values = { ...row, updated_at: new Date().toISOString() };
  const request = id
    ? supabase.from("study_topics").update(values).eq("id", id)
    : supabase.from("study_topics").insert(values);
  const { data, error } = await request.select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("O tema não foi salvo. Confira se ele ainda existe e se você continua conectado.");
  return data[0].id;
}

export async function setStudyStatus(id, status) {
  return saveStudyTopic(id, { status });
}

export async function deleteStudyTopic(id) {
  const { error } = await supabase.from("study_topics").delete().eq("id", id);
  if (error) throw error;
}
