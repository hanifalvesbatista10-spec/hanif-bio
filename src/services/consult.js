// Agenda de consultoria (SQL 66 e 67): o aluno marca um horário com o instrutor.
// Ler os horários é direto no banco (função consult_student_view); marcar e cancelar passam pela /api/meeting, que avisa o
// instrutor no Telegram e manda o e-mail ao aluno. Em `npm run dev` as rotas /api não existem (só no site publicado).
import { supabase } from "./supabase";

export const CONSULT_TZ = "America/Sao_Paulo"; // Brasília (mesmo horário do Ceará)

const format = (options) => (iso) => new Intl.DateTimeFormat("pt-BR", { timeZone: CONSULT_TZ, ...options }).format(new Date(iso));

export const dayLabel = format({ weekday: "long", day: "2-digit", month: "long" });
export const timeLabel = format({ hour: "2-digit", minute: "2-digit" });
export const fullLabel = (iso) => `${dayLabel(iso)}, ${timeLabel(iso)}`;

export const endTime = (iso, minutes) => timeLabel(new Date(new Date(iso).getTime() + minutes * 60 * 1000).toISOString());

// Os dois atendimentos, com duração fixa (a mesma regra está no banco, SQL 67).
export const KINDS = [
  { key: "consulta", label: "Consulta", time: "1 hora", minutes: 60 },
  { key: "duvida", label: "Tira-dúvidas", time: "30 minutos", minutes: 30 },
];
export const kindLabel = (kind) => KINDS.find((item) => item.key === kind)?.label || "Consultoria";

// Os horários que o instrutor abre são blocos deste tamanho; a consulta usa dois seguidos.
export const SLOT_MINUTES = 30;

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

// ---------- Calendário do mês e períodos do dia ----------
export const PERIODS = [
  { key: "manha", label: "Manhã" },
  { key: "tarde", label: "Tarde" },
  { key: "noite", label: "Noite" },
];

// "2026-12-16" no horário de Brasília
export const isoDay = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: CONSULT_TZ }).format(new Date(date));

// manhã até 11:59, tarde até 17:59, noite a partir das 18:00
export function periodOf(iso) {
  const hour = Number(timeLabel(iso).slice(0, 2));
  return hour < 12 ? "manha" : hour < 18 ? "tarde" : "noite";
}

// Faixa de cada período (o dono ajusta no painel) e os limites que separam manhã, tarde e noite.
export const DEFAULT_RANGES = { manha: ["08:00", "12:00"], tarde: ["14:00", "18:00"], noite: ["19:00", "22:00"] };
export const PERIOD_LIMITS = { manha: ["00:00", "12:00"], tarde: ["12:00", "18:00"], noite: ["18:00", "24:00"] };

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// Todos os horários de conversa que cabem na faixa do período, sem sair dos limites dele.
export function periodTimes(period, [from, to], minutes) {
  const [min, max] = PERIOD_LIMITS[period].map(toMinutes);
  const times = [];
  if (!from || !to) return times;
  for (let at = Math.max(toMinutes(from), min); at + minutes <= Math.min(toMinutes(to), max); at += minutes) {
    times.push(`${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`);
  }
  return times;
}

// month = "2026-12". Semanas de segunda a domingo; null = espaço antes do dia 1.
export function monthCells(month) {
  const first = new Date(`${month}-01T12:00:00Z`);
  const total = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const blanks = (first.getUTCDay() + 6) % 7;
  return [...Array(blanks).fill(null), ...Array.from({ length: total }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
}

export function shiftMonth(month, delta) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export const monthTitle = (month) => format({ month: "long", year: "numeric" })(`${month}-15T12:00:00Z`);

// Segunda-feira da semana de um horário (o limite de uma consulta e um tira-dúvidas é por semana).
export function weekKey(iso) {
  const day = new Date(`${isoDay(iso)}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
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
