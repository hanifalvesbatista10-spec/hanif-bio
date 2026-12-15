// Agenda de consultoria (SQL 66 e 67): marcar e cancelar passam por aqui para o aviso ao instrutor (Telegram) e o e-mail ao aluno
// nunca serem pulados. Chamado por api/meeting.js (ação "consult-book" / "consult-cancel"), sem criar função nova na Vercel.
import { HttpError, sendJson } from "./mux.js";
import { sb, siteUrl } from "./checkout.js";
import { sendTelegram } from "./notify.js";
import { resendConfig, sendEmail } from "./resend.js";
import { escapeHtml } from "./buyerEmails.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TZ = "America/Sao_Paulo";

const when = (iso) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// consulta = 1 hora; duvida = tira-dúvidas de 30 minutos (SQL 67)
const kindName = (booking) => (booking.kind === "consulta" ? "Consulta" : "Tira-dúvidas");

const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function calendarUrl(booking) {
  const start = new Date(booking.starts_at);
  const end = new Date(start.getTime() + booking.duration_minutes * 60 * 1000);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: "Consultoria com Hanif Alves",
    dates: `${stamp(start)}/${stamp(end)}`,
    details: booking.meet_url ? `Videochamada: ${booking.meet_url}` : "",
    location: booking.meet_url || "",
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

// Regras do banco (raise exception) viram mensagem para a pessoa; função ausente vira aviso de SQL não rodado.
async function rpc(name, body) {
  try {
    return await sb(`rpc/${name}`, { method: "POST", body });
  } catch (error) {
    const message = String(error.message || "").replace(/^Supabase \d+: /, "");
    if (error.status === 404) throw new HttpError(503, "consult_not_ready", "A agenda de consultoria ainda não foi ativada.");
    if (error.status === 400) throw new HttpError(400, "consult_rule", message);
    console.error(`consult ${name}:`, error.message);
    throw new HttpError(500, "consult_error", "Não foi possível concluir agora. Tente de novo em instantes.");
  }
}

async function notifyOwner(title, booking, extra = []) {
  await sendTelegram(
    [
      title,
      `Tipo: ${kindName(booking)}`,
      `Aluno: ${booking.name || "Sem nome"} (${booking.email || "sem e-mail"})`,
      ...(booking.phone ? [`WhatsApp: ${booking.phone}`] : []),
      `Quando: ${when(booking.starts_at)} (${booking.duration_minutes} min)`,
      ...(booking.topic ? [`Assunto: ${booking.topic}`] : []),
      ...extra,
    ].join("\n")
  );
}

async function emailStudent(subject, booking, inner) {
  const { apiKey, from } = resendConfig();
  if (!apiKey || !from || !booking.email) return false;
  const first = String(booking.name || "").trim().split(/\s+/)[0] || "";
  await sendEmail({
    to: booking.email,
    subject,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0b1b2d">
      <p>Olá${first ? `, ${escapeHtml(first)}` : ""}!</p>${inner}
      <p style="color:#7b8c9c;font-size:13px;margin-top:28px">Hanif Alves · APH Hardcore</p></div>`,
  });
  return true;
}

const button = (url, label) =>
  `<p style="margin:22px 0"><a href="${escapeHtml(url)}" style="background:#d6152d;color:#ffffff;padding:13px 24px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block">${escapeHtml(label)}</a></p>`;

// O aviso nunca derruba a marcação: se o Telegram ou o e-mail falharem, fica registrado no log.
async function quietly(task, label) {
  try {
    await task();
  } catch (error) {
    console.error(`consult ${label}:`, error.message);
  }
}

export async function consultAction(res, body, user) {
  if (body.action === "consult-book") {
    const slotId = String(body.slotId || "");
    if (!UUID.test(slotId)) throw new HttpError(400, "invalid_slot", "Horário inválido.");
    const kind = String(body.kind || "duvida");
    if (!["consulta", "duvida"].includes(kind)) throw new HttpError(400, "invalid_kind", "Escolha entre consulta e tira-dúvidas.");
    const booking = await rpc("consult_book", { p_user: user.id, p_slot: slotId, p_topic: String(body.topic || ""), p_kind: kind });

    await quietly(() => notifyOwner("📅 Nova consultoria marcada", booking, booking.meet_url ? [`Link: ${booking.meet_url}`] : ["⚠️ Sem link de videochamada: cadastre no painel."]), "telegram");
    await quietly(
      () =>
        emailStudent(
          `Consultoria marcada: ${when(booking.starts_at)}`,
          booking,
          `<p>${booking.kind === "consulta" ? "Sua consulta está marcada" : "Seu tira-dúvidas está marcado"} para <strong>${escapeHtml(when(booking.starts_at))}</strong> (horário de Brasília), com duração de ${booking.duration_minutes} minutos.</p>
           ${booking.meet_url ? button(booking.meet_url, "Link da videochamada") : "<p>O link da videochamada será enviado pelo instrutor.</p>"}
           <p><a href="${escapeHtml(calendarUrl(booking))}" style="color:#d6152d">Adicionar à minha agenda</a></p>
           <p style="color:#55687a;font-size:14px">Para cancelar, use a área do aluno: ${escapeHtml(`${siteUrl()}/minha-area/consultoria`)}</p>`
        ),
      "email"
    );
    return sendJson(res, 200, { ok: true, booking: { id: booking.id, starts_at: booking.starts_at, meet_url: booking.meet_url } });
  }

  if (body.action === "consult-cancel") {
    const bookingId = String(body.bookingId || "");
    if (!UUID.test(bookingId)) throw new HttpError(400, "invalid_booking", "Marcação inválida.");
    const booking = await rpc("consult_cancel", { p_user: user.id, p_booking: bookingId, p_reason: String(body.reason || "") });
    const byAdmin = booking.cancelled_by === "admin";

    if (!byAdmin) await quietly(() => notifyOwner("❌ Consultoria cancelada pelo aluno", booking, booking.cancel_reason ? [`Motivo: ${booking.cancel_reason}`] : []), "telegram");
    await quietly(
      () =>
        emailStudent(
          `Consultoria cancelada: ${when(booking.starts_at)}`,
          booking,
          `<p>A consultoria de <strong>${escapeHtml(when(booking.starts_at))}</strong> foi cancelada${byAdmin ? " pelo instrutor" : ""}.</p>
           ${booking.cancel_reason ? `<p>Motivo: ${escapeHtml(booking.cancel_reason)}</p>` : ""}
           ${button(`${siteUrl()}/minha-area/consultoria`, "Escolher outro horário")}`
        ),
      "email"
    );
    return sendJson(res, 200, { ok: true });
  }

  throw new HttpError(400, "invalid_action", "Ação inválida.");
}
