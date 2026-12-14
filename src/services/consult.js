// Agenda de consultoria (SQL 66): o aluno marca um horário com o instrutor.
// Ler os horários é direto no banco (função consult_student_view); marcar e cancelar passam pela /api/meeting, que avisa o
// instrutor no Telegram e manda o e-mail ao aluno. Em `npm run dev` as rotas /api não existem (só no site publicado).
import { supabase } from "./supabase";

export const CONSULT_TZ = "America/Sao_Paulo"; // Brasília (mesmo horário do Ceará)

const format = (options) => (iso) => new Intl.DateTimeFormat("pt-BR", { timeZone: CONSULT_TZ, ...options }).format(new Date(iso));

export const dayLabel = format({ weekday: "long", day: "2-digit", month: "long" });
export const timeLabel = format({ hour: "2-digit", minute: "2-digit" });
export const dayKey = format({ year: "numeric", month: "2-digit", day: "2-digit" });
export const fullLabel = (iso) => `${dayLabel(iso)}, ${timeLabel(iso)}`;

export const endTime = (iso, minutes) => timeLabel(new Date(new Date(iso).getTime() + minutes * 60 * 1000).toISOString());

// [{ key, label, items: [...] }] na ordem em que os itens chegam
export function groupByDay(items, getDate = (item) => item.starts_at) {
  const groups = [];
  items.forEach((item) => {
    const iso = getDate(item);
    const key = dayKey(iso);
    let group = groups.find((entry) => entry.key === key);
    if (!group) {
      group = { key, label: dayLabel(iso), items: [] };
      groups.push(group);
    }
    group.items.push(item);
  });
  return groups;
}

// Data e hora escolhidas no painel, sempre no horário de Brasília (o Brasil não tem horário de verão desde 2019).
export const brazilDate = (date, time) => new Date(`${date}T${time}:00-03:00`);

// Lista de horários a abrir: de `from` a `to`, nos dias da semana marcados, entre `start` e `end`.
export function buildSlots({ from, to, weekdays, start, end, minutes, gap = 0 }) {
  const slots = [];
  if (!from || !start || !end || !(minutes > 0)) return slots;
  const last = brazilDate(to || from, "12:00");
  for (let day = brazilDate(from, "12:00"); day <= last && slots.length < 500; day = new Date(day.getTime() + 86400000)) {
    const date = day.toISOString().slice(0, 10);
    if (!weekdays.includes(day.getUTCDay())) continue;
    const limit = brazilDate(date, end).getTime();
    for (let at = brazilDate(date, start).getTime(); at + minutes * 60000 <= limit; at += (minutes + gap) * 60000) {
      slots.push({ starts_at: new Date(at).toISOString(), duration_minutes: minutes });
    }
  }
  return slots;
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function calendarUrl({ starts_at: startsAt, duration_minutes: minutes, meet_url: meetUrl }) {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + minutes * 60 * 1000);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: "Consultoria com Hanif Alves",
    dates: `${stamp(start)}/${stamp(end)}`,
    details: meetUrl ? `Videochamada: ${meetUrl}` : "",
    location: meetUrl || "",
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export const isMissingConsult = (error) => /does not exist|PGRST202|PGRST205|42P01|42883|schema cache/i.test(`${error?.message || ""} ${error?.code || ""}`);

export async function consultAction(action, payload) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Sua sessão expirou. Entre novamente.");

  let response;
  try {
    response = await fetch("/api/meeting", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error("Sem conexão. Confira a sua internet e tente de novo.");
  }
  const type = response.headers.get("content-type") || "";
  const body = type.includes("application/json") ? await response.json().catch(() => null) : null;
  if (!body) throw new Error("Marcar e cancelar só funciona no site publicado.");
  if (!response.ok) throw new Error(body.message || "Não foi possível concluir agora.");
  return body;
}
