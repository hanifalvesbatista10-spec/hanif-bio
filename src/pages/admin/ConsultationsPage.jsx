import { useCallback, useEffect, useMemo, useState } from "react";
import MonthCalendar from "../../components/consult/MonthCalendar";
import { brazilDate, buildSlots, consultAction, endTime, fullLabel, isMissingConsult, isoDay, periodOf, PERIODS, timeLabel } from "../../services/consult";
import { supabase } from "../../services/supabase";
import "../../styles/forms-admin.css";
import "../../styles/consult.css";

// Painel > Agenda de consultoria: abrir horários, ver quem marcou e definir as regras (SQL 66).
const WEEKDAYS = [[1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"], [0, "Dom"]];

const today = () => isoDay(new Date());

// Horários que o botão "Abrir manhã/tarde/noite" cria. Ficam guardados neste aparelho.
const DEFAULTS_KEY = "consult-periodos";
const DEFAULTS = { manha: "09:00", tarde: "15:00", noite: "20:00", minutes: 30 };
const loadDefaults = () => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(DEFAULTS_KEY)) };
  } catch {
    return DEFAULTS;
  }
};
const parseTimes = (text) =>
  String(text)
    .split(/[,;\s]+/)
    .map((item) => item.match(/^(\d{1,2})(?::|h)?(\d{2})?h?$/i))
    .filter((match) => match && Number(match[1]) < 24 && Number(match[2] || 0) < 60)
    .map((match) => `${match[1].padStart(2, "0")}:${match[2] || "00"}`);

export default function ConsultationsPage() {
  const [settings, setSettings] = useState(null);
  const [limitCourses, setLimitCourses] = useState(false);
  const [products, setProducts] = useState([]);
  const [agenda, setAgenda] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("info");
  const [month, setMonth] = useState(today().slice(0, 7));
  const [selected, setSelected] = useState(today());
  const [defaults, setDefaults] = useState(loadDefaults);
  const [extra, setExtra] = useState({ manha: "", tarde: "", noite: "" }); // horário avulso digitado em cada período
  const [open, setOpen] = useState({ from: today(), to: today(), weekdays: [1, 2, 3, 4, 5], start: "19:00", end: "21:00", minutes: 30, gap: 0 });

  const notify = (type, text) => {
    setMessageType(type);
    setMessage(text);
  };

  const loadAgenda = useCallback(async () => {
    // do começo do mês que está na tela (ou de hoje, o que vier antes), para as próximas conversas nunca sumirem
    const monthStart = brazilDate(`${month}-01`, "00:00");
    const todayStart = brazilDate(today(), "00:00");
    const since = (monthStart < todayStart ? monthStart : todayStart).toISOString();
    const { data, error } = await supabase.rpc("consult_admin_agenda", { p_from: since });
    if (error) {
      if (isMissingConsult(error)) setMissing(true);
      else notify("error", error.message);
    } else setAgenda(data || []);
  }, [month]);

  useEffect(() => {
    const load = async () => {
      const [{ data: row, error }, { data: list }] = await Promise.all([
        supabase.from("consult_settings").select("*").eq("id", 1).maybeSingle(),
        supabase.from("products").select("id,title").order("title"),
      ]);
      if (error && isMissingConsult(error)) setMissing(true);
      else if (error) notify("error", error.message);
      if (row) {
        setSettings(row);
        setLimitCourses((row.product_ids || []).length > 0);
      }
      setProducts(list || []);
      setLoading(false);
    };
    load();
  }, []);

  useEffect(() => {
    loadAgenda();
  }, [loadAgenda]);

  const set = (key, value) => setSettings((current) => ({ ...current, [key]: value }));
  const setOpenField = (key, value) => setOpen((current) => ({ ...current, [key]: value }));
  const preview = useMemo(
    () => buildSlots({ ...open, minutes: Number(open.minutes), gap: Number(open.gap) }).filter((slot) => new Date(slot.starts_at) > new Date()),
    [open]
  );

  const saveSettings = async (event) => {
    event.preventDefault();
    const link = String(settings.meet_url || "").trim();
    if (link && !/^https:\/\//i.test(link)) return notify("error", "O link da videochamada precisa começar com https://");
    if (limitCourses && !(settings.product_ids || []).length) return notify("error", "Marque ao menos um curso, ou escolha “Todos os alunos”.");
    if (settings.enabled && !link && !window.confirm("A agenda está aberta sem link de videochamada: o aluno vai marcar sem receber o link. Salvar mesmo assim?")) return;
    setBusy(true);
    const { error } = await supabase
      .from("consult_settings")
      .update({
        enabled: Boolean(settings.enabled),
        meet_url: link || null,
        min_advance_hours: Number(settings.min_advance_hours),
        cancel_hours: Number(settings.cancel_hours),
        max_open: Number(settings.max_open),
        product_ids: limitCourses ? settings.product_ids : [],
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    setBusy(false);
    if (error) notify("error", /check constraint/i.test(error.message) ? "Confira os números: antecedência e cancelamento de 0 a 240 horas, e de 1 a 10 horários por aluno." : error.message);
    else notify("success", "Regras salvas.");
  };

  const addSlots = async (event) => {
    event.preventDefault();
    if (!preview.length) return notify("error", "Nenhum horário futuro com essas escolhas. Confira as datas, os dias e as horas.");
    if (preview.length > 400) return notify("error", "São mais de 400 horários de uma vez. Diminua o período.");
    setBusy(true);
    const { data, error } = await supabase.rpc("consult_add_slots", { p_slots: preview });
    setBusy(false);
    if (error) return notify("error", error.message);
    notify("success", `${data.created} ${data.created === 1 ? "horário aberto" : "horários abertos"}.${data.skipped ? ` ${data.skipped} já existiam ou se sobrepunham.` : ""}`);
    loadAgenda();
  };

  const setDefault = (key, value) =>
    setDefaults((current) => {
      const next = { ...current, [key]: value };
      try {
        localStorage.setItem(DEFAULTS_KEY, JSON.stringify(next));
      } catch {
        // sem armazenamento no navegador: vale só até fechar a página
      }
      return next;
    });

  // cria os horários "HH:MM" no dia selecionado
  const openTimes = async (times) => {
    const slots = times
      .map((time) => ({ starts_at: brazilDate(selected, time).toISOString(), duration_minutes: Number(defaults.minutes) }))
      .filter((slot) => new Date(slot.starts_at) > new Date());
    if (!slots.length) return notify("error", times.length ? "Esse horário já passou." : "Digite um horário, por exemplo 09:00.");
    setBusy(true);
    const { data, error } = await supabase.rpc("consult_add_slots", { p_slots: slots });
    setBusy(false);
    if (error) return notify("error", error.message);
    if (!data.created) return notify("error", "Não abri: já existe um horário nesse intervalo.");
    notify("success", `${data.created} ${data.created === 1 ? "horário aberto" : "horários abertos"} em ${fullLabel(slots[0].starts_at).split(",").slice(0, 2).join(",")}.${data.skipped ? ` ${data.skipped} já existiam ou se sobrepunham.` : ""}`);
    loadAgenda();
  };

  const removeSlot = async (slot) => {
    if (slot.cancelled > 0 && !window.confirm(`Fechar o horário de ${fullLabel(slot.starts_at)}? O registro do cancelamento também é apagado.`)) return;
    const { error } = await supabase.from("consult_slots").delete().eq("id", slot.id);
    if (error) notify("error", error.message);
    loadAgenda();
  };

  const cancelBooking = async (slot) => {
    const reason = window.prompt(`Cancelar a consultoria de ${slot.booking.name || "aluno"} em ${fullLabel(slot.starts_at)}?\nO aluno recebe um e-mail. Motivo (opcional):`, "");
    if (reason === null) return;
    setBusy(true);
    try {
      await consultAction("consult-cancel", { bookingId: slot.booking.id, reason });
      notify("success", "Consultoria cancelada e aluno avisado por e-mail.");
    } catch (failure) {
      notify("error", failure.message);
    }
    setBusy(false);
    loadAgenda();
  };

  if (loading) return <section className="admin-section">Carregando...</section>;

  if (missing) {
    return (
      <section className="admin-section fa">
        <h2>Agenda de consultoria</h2>
        <div className="fa-alert is-info">Falta ativar no banco: rode o arquivo <strong>supabase/66_agenda_consultorias.sql</strong> no SQL Editor do Supabase e recarregue esta página.</div>
      </section>
    );
  }

  const byDay = {};
  agenda.forEach((slot) => {
    (byDay[isoDay(slot.starts_at)] ||= []).push(slot);
  });
  const upcoming = agenda.filter((slot) => slot.booking && new Date(slot.starts_at) > new Date());
  const daySlots = byDay[selected] || [];
  const dayIsPast = selected < today();
  const selectedName = fullLabel(brazilDate(selected, "12:00").toISOString()).split(",").slice(0, 2).join(",");

  const dayInfo = (date) => {
    const slots = byDay[date] || [];
    const marks = PERIODS.map((period) => {
      const list = slots.filter((slot) => periodOf(slot.starts_at) === period.key);
      return { ...period, total: list.length, booked: list.filter((slot) => slot.booking).length };
    });
    const summary = marks.filter((m) => m.total).map((m) => `${m.label.toLowerCase()}: ${m.total} aberto(s), ${m.booked} marcado(s)`).join("; ");
    return {
      className: date < today() ? "is-past" : "",
      label: `${Number(date.slice(8))}: ${summary || "sem horários"}`,
      content: (
        <i className="cs-marks" aria-hidden="true">
          {marks.map((m) => <b key={m.key} className={m.booked ? "is-booked" : m.total ? "is-open" : ""} />)}
        </i>
      ),
    };
  };

  const goTo = (date) => {
    setMonth(date.slice(0, 7));
    setSelected(date);
  };

  return (
    <section className="admin-section fa">
      <div className="fa-top">
        <div>
          <h2>Agenda de consultoria</h2>
          <p className="fa-sub">
            {settings?.enabled ? "Aberta para os alunos" : "Fechada: os alunos não veem horários"}
            {upcoming.length > 0 && ` · ${upcoming.length} ${upcoming.length === 1 ? "conversa marcada" : "conversas marcadas"}`}
          </p>
        </div>
      </div>

      {message && <div className={`fa-alert is-${messageType}`} role={messageType === "error" ? "alert" : "status"}>{message}</div>}

      {upcoming.length > 0 && (
        <div className="fa-card">
          <h3>Próximas conversas</h3>
          <ul className="cs-next">
            {upcoming.slice(0, 6).map((slot) => (
              <li key={slot.id}>
                <button type="button" onClick={() => goTo(isoDay(slot.starts_at))}>
                  <strong>{fullLabel(slot.starts_at)}</strong>
                  <span>{slot.booking.name || slot.booking.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="fa-card">
        <h3>Sua agenda</h3>
        <p className="fa-help">Toque em um dia para abrir os períodos em que você estará disponível.</p>
        <div className="cs-agenda">
          <div>
            <MonthCalendar month={month} onMonth={setMonth} selected={selected} onSelect={setSelected} day={dayInfo} />
            <p className="cs-legend">Três marcas por dia: manhã, tarde e noite. <b className="is-open" /> aberto <b className="is-booked" /> aluno marcou</p>
          </div>

          <div className="cs-day-panel" aria-live="polite">
            <h4>{selectedName}</h4>
            {!dayIsPast && settings?.min_advance_hours > 0 && brazilDate(selected, "00:00").getTime() < Date.now() + settings.min_advance_hours * 3600000 && (
              <p className="cs-muted">O aluno só vê horários com pelo menos {settings.min_advance_hours} h de antecedência.</p>
            )}
            {PERIODS.map((period) => {
              const list = daySlots.filter((slot) => periodOf(slot.starts_at) === period.key);
              const free = list.filter((slot) => !slot.booking);
              const taken = list.filter((slot) => slot.booking);
              return (
                <section className="cs-period" key={period.key} aria-label={period.label}>
                  <h5>{period.label}</h5>
                  {list.length === 0 && <p className="cs-muted">{dayIsPast ? "Sem horários." : "Fechado."}</p>}
                  {taken.map((slot) => {
                    const phone = String(slot.booking.phone || "").replace(/\D/g, "");
                    return (
                      <div className="cs-booked" key={slot.id}>
                        <strong>{timeLabel(slot.starts_at)} – {endTime(slot.starts_at, slot.duration_minutes)} · {slot.booking.name || slot.booking.email}</strong>
                        <small>
                          {slot.booking.email}
                          {phone.length >= 10 && <> · <a href={`https://wa.me/${phone.startsWith("55") && phone.length > 11 ? phone : `55${phone}`}`} target="_blank" rel="noreferrer">WhatsApp</a></>}
                        </small>
                        {slot.booking.topic && <small>Assunto: {slot.booking.topic}</small>}
                        {new Date(slot.starts_at) > new Date() && (
                          <button type="button" className="fa-btn is-ghost is-small" onClick={() => cancelBooking(slot)} disabled={busy}>Cancelar consultoria</button>
                        )}
                      </div>
                    );
                  })}
                  {free.length > 0 && (
                    <div className="cs-times">
                      {free.map((slot) => (
                        <span className="cs-chip" key={slot.id}>
                          {timeLabel(slot.starts_at)}
                          {new Date(slot.starts_at) > new Date() && (
                            <button type="button" onClick={() => removeSlot(slot)} aria-label={`Fechar o horário das ${timeLabel(slot.starts_at)}`}>×</button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                  {!dayIsPast && (
                    <div className="cs-period-add">
                      {list.length === 0 && (
                        <button type="button" className="fa-btn is-small" disabled={busy} onClick={() => openTimes(parseTimes(defaults[period.key]))}>
                          Abrir {period.label.toLowerCase()} ({parseTimes(defaults[period.key]).join(", ") || "sem horário padrão"})
                        </button>
                      )}
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          openTimes(parseTimes(extra[period.key]));
                          setExtra((current) => ({ ...current, [period.key]: "" }));
                        }}
                      >
                        <input
                          className="fa-input"
                          type="time"
                          value={extra[period.key]}
                          onChange={(event) => setExtra((current) => ({ ...current, [period.key]: event.target.value }))}
                          aria-label={`Outro horário (${period.label.toLowerCase()})`}
                        />
                        <button className="fa-btn is-ghost is-small" disabled={busy || !extra[period.key]}>Adicionar</button>
                      </form>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>

      <details className="fa-card cs-fold">
        <summary>Horários padrão de cada período</summary>
        <div className="fa-grid">
          {PERIODS.map((period) => (
            <label className="fa-field" key={period.key}>
              <span>{period.label}</span>
              <input className="fa-input" value={defaults[period.key]} onChange={(event) => setDefault(period.key, event.target.value)} placeholder="Ex.: 09:00, 10:00" />
            </label>
          ))}
          <label className="fa-field">
            <span>Duração de cada conversa</span>
            <select className="fa-input" value={defaults.minutes} onChange={(event) => setDefault("minutes", Number(event.target.value))}>
              <option value={30}>30 minutos</option>
              <option value={45}>45 minutos</option>
              <option value={60}>1 hora</option>
            </select>
          </label>
        </div>
        <p className="fa-help">São os horários que o botão “Abrir manhã”, “Abrir tarde” e “Abrir noite” cria. Separe mais de um com vírgula. Ficam guardados neste aparelho.</p>
      </details>

      <details className="fa-card cs-fold">
        <summary>Abrir vários dias de uma vez</summary>
        <form onSubmit={addSlots}>
        <div className="fa-grid">
          <label className="fa-field"><span>De</span><input className="fa-input" type="date" value={open.from} min={today()} onChange={(e) => setOpen((c) => ({ ...c, from: e.target.value, to: c.to < e.target.value ? e.target.value : c.to }))} /></label>
          <label className="fa-field"><span>Até</span><input className="fa-input" type="date" value={open.to} min={open.from} onChange={(e) => setOpenField("to", e.target.value)} /></label>
          <div className="fa-field fa-wide">
            <span>Dias da semana</span>
            <div className="fa-checks">
              {WEEKDAYS.map(([day, label]) => (
                <label key={day} className="fa-check">
                  <input type="checkbox" checked={open.weekdays.includes(day)} onChange={(e) => setOpenField("weekdays", e.target.checked ? [...open.weekdays, day] : open.weekdays.filter((item) => item !== day))} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <label className="fa-field"><span>Das</span><input className="fa-input" type="time" value={open.start} onChange={(e) => setOpenField("start", e.target.value)} /></label>
          <label className="fa-field"><span>Às</span><input className="fa-input" type="time" value={open.end} onChange={(e) => setOpenField("end", e.target.value)} /></label>
          <label className="fa-field">
            <span>Duração de cada conversa</span>
            <select className="fa-input" value={open.minutes} onChange={(e) => setOpenField("minutes", Number(e.target.value))}>
              <option value={30}>30 minutos</option>
              <option value={45}>45 minutos</option>
              <option value={60}>1 hora</option>
            </select>
          </label>
          <label className="fa-field">
            <span>Intervalo entre uma e outra</span>
            <select className="fa-input" value={open.gap} onChange={(e) => setOpenField("gap", Number(e.target.value))}>
              <option value={0}>Sem intervalo</option>
              <option value={10}>10 minutos</option>
              <option value={15}>15 minutos</option>
              <option value={30}>30 minutos</option>
            </select>
          </label>
        </div>
        <p className="fa-help">
          {preview.length === 0
            ? "Nenhum horário futuro com essas escolhas."
            : `Serão abertos ${preview.length} ${preview.length === 1 ? "horário" : "horários"} (horário de Brasília), de ${fullLabel(preview[0].starts_at)} a ${fullLabel(preview[preview.length - 1].starts_at)}.`}
        </p>
        <div className="fa-actions"><button className="fa-btn" disabled={busy || !preview.length}>Abrir horários</button></div>
      </form>
      </details>

      {settings && (
        <form className="fa-card" onSubmit={saveSettings}>
          <h3>Regras</h3>
          <div className="fa-grid">
            <div className="fa-field fa-wide fa-checks">
              <label className="fa-check"><input type="checkbox" checked={Boolean(settings.enabled)} onChange={(e) => set("enabled", e.target.checked)} /> Agenda aberta para os alunos</label>
            </div>
            <label className="fa-field fa-wide">
              <span>Link da videochamada (Google Meet ou outro)</span>
              <input className="fa-input" value={settings.meet_url || ""} onChange={(e) => set("meet_url", e.target.value)} placeholder="https://meet.google.com/..." />
              <small>Só o aluno que marcar recebe este link (na área dele e no e-mail).</small>
            </label>
            <label className="fa-field"><span>Antecedência mínima para marcar (horas)</span><input className="fa-input" type="number" min="0" max="240" value={settings.min_advance_hours} onChange={(e) => set("min_advance_hours", e.target.value)} /></label>
            <label className="fa-field"><span>Cancelamento pelo aluno até (horas antes)</span><input className="fa-input" type="number" min="0" max="240" value={settings.cancel_hours} onChange={(e) => set("cancel_hours", e.target.value)} /></label>
            <label className="fa-field"><span>Horários em aberto por aluno</span><input className="fa-input" type="number" min="1" max="10" value={settings.max_open} onChange={(e) => set("max_open", e.target.value)} /></label>
            <label className="fa-field">
              <span>Quem pode marcar</span>
              <select className="fa-input" value={limitCourses ? "some" : "all"} onChange={(e) => setLimitCourses(e.target.value === "some")}>
                <option value="all">Todos os alunos com curso ativo</option>
                <option value="some">Só alunos de cursos que eu escolher</option>
              </select>
            </label>
            {limitCourses && (
              <div className="fa-field fa-wide">
                <div className="fa-courses" role="group" aria-label="Cursos que podem marcar consultoria">
                  {products.map((product) => (
                    <label key={product.id} className="fa-check">
                      <input
                        type="checkbox"
                        checked={(settings.product_ids || []).includes(product.id)}
                        onChange={(e) => set("product_ids", e.target.checked ? [...(settings.product_ids || []), product.id] : settings.product_ids.filter((item) => item !== product.id))}
                      />
                      {product.title}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="fa-actions" style={{ marginTop: 16 }}><button className="fa-btn" disabled={busy}>Salvar regras</button></div>
        </form>
      )}
    </section>
  );
}
