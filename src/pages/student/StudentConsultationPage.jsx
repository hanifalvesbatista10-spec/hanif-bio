import { useCallback, useEffect, useState } from "react";
import MonthCalendar from "../../components/consult/MonthCalendar";
import { memberIcons as icons } from "../../components/member/MemberIcons";
import { brazilDate, calendarUrl, consultAction, dayLabel, endTime, fullLabel, isMissingConsult, isoDay, kindLabel, KINDS, periodOf, PERIODS, timeLabel, weekKey } from "../../services/consult";
import { supabase } from "../../services/supabase";
import "../../styles/consult.css";

// Consultoria individual: o aluno vê só os horários livres, escolhe um e recebe o link da videochamada.
export default function StudentConsultationPage() {
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null); // horário escolhido, aguardando confirmação
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState(null); // duração escolhida; quando só uma cabe, vai sozinha
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(null); // null = o mês do primeiro dia com vaga
  const [date, setDate] = useState(null);

  const load = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc("consult_student_view");
    if (rpcError) {
      if (isMissingConsult(rpcError)) setView({ enabled: false, mine: [], slots: [] });
      else setError("Não foi possível carregar a agenda. Tente de novo em instantes.");
    } else setView(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const book = async (event) => {
    event.preventDefault();
    if (!choice) return setError("Escolha de quanto tempo você precisa.");
    setBusy(true);
    setError("");
    try {
      await consultAction("consult-book", { slotId: selected.id, topic, kind: choice.key });
      setNotice(`${choice.label}: marcado para ${fullLabel(selected.starts_at)}. Enviamos a confirmação para o seu e-mail.`);
      setSelected(null);
      setTopic("");
    } catch (failure) {
      setError(failure.message);
    }
    await load(); // o horário pode ter acabado de ser ocupado
    setBusy(false);
  };

  const cancel = async (booking) => {
    if (!window.confirm(`Cancelar ${booking.kind === "consulta" ? "a consulta" : "o tira-dúvidas"} de ${fullLabel(booking.starts_at)}?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await consultAction("consult-cancel", { bookingId: booking.id });
      setNotice("Cancelado. O horário ficou livre de novo.");
    } catch (failure) {
      setError(failure.message);
    }
    await load();
    setBusy(false);
  };

  if (loading) return <div className="mb-page is-narrow"><div className="mb-card" aria-busy="true"><i className="mb-skel-line" /></div></div>;

  const now = Date.now();
  const mine = view?.mine || [];
  const upcoming = mine.filter((item) => item.status === "booked" && new Date(item.starts_at).getTime() + item.duration_minutes * 60000 > now).reverse();
  const past = mine.filter((item) => !upcoming.includes(item));
  // uma consulta e um tira-dúvidas por semana: cada horário oferece só o que cabe nele e ainda não foi usado naquela semana
  const usedWeeks = Object.fromEntries(
    KINDS.map(({ key }) => [key, new Set(mine.filter((item) => item.status === "booked" && item.kind === key).map((item) => weekKey(item.starts_at)))])
  );
  const optionsFor = (slot) => KINDS.filter(({ key }) => (slot[key] ?? key === "duvida") && !usedWeeks[key].has(weekKey(slot.starts_at))).reverse();
  const byDay = {};
  (view?.slots || [])
    .filter((slot) => optionsFor(slot).length > 0)
    .forEach((slot) => {
      (byDay[isoDay(slot.starts_at)] ||= []).push(slot);
    });
  const days = Object.keys(byDay).sort();
  const shownMonth = month || (days[0] || isoDay(new Date())).slice(0, 7);
  // o dia mostrado embaixo é sempre do mês que está na tela
  const day = byDay[date] && date.startsWith(shownMonth) ? date : days.find((value) => value.startsWith(shownMonth));
  const options = selected ? optionsFor(selected) : [];
  const choice = options.length === 1 ? options[0] : options.find((item) => item.key === kind);

  return (
    <div className="mb-page is-narrow">
      <div className="mb-page-head">
        <h1>Consultoria</h1>
        <p>Atendimento individual por videochamada. Por semana, você pode marcar 1 consulta de 1 hora e 1 tira-dúvidas de 30 minutos. Os horários são de Brasília.</p>
      </div>

      {notice && <div className="mb-alert is-success" role="status">{notice}</div>}
      {error && <div className="mb-alert is-error" role="alert">{error}</div>}

      {upcoming.map((booking) => (
        <section className="mb-card cs-booking" key={booking.id} aria-label={`${kindLabel(booking.kind)} na agenda`}>
          <span className="cs-kicker">{kindLabel(booking.kind)} na agenda</span>
          <h2>{fullLabel(booking.starts_at)}</h2>
          <p>Até {endTime(booking.starts_at, booking.duration_minutes)} ({booking.duration_minutes} minutos){booking.topic ? ` · ${booking.topic}` : ""}</p>
          <div className="cs-actions">
            {booking.meet_url ? (
              <a className="mb-btn" href={booking.meet_url} target="_blank" rel="noreferrer">Entrar na videochamada</a>
            ) : (
              <span className="cs-muted">O link será enviado pelo instrutor.</span>
            )}
            <a className="mb-btn is-ghost" href={calendarUrl(booking)} target="_blank" rel="noreferrer">Adicionar à agenda</a>
            {booking.can_cancel ? (
              <button type="button" className="mb-btn is-ghost" onClick={() => cancel(booking)} disabled={busy}>Cancelar</button>
            ) : (
              <span className="cs-muted">O cancelamento é até {view.cancel_hours} h antes.</span>
            )}
          </div>
        </section>
      ))}

      {!view?.enabled ? (
        <div className="mb-empty">
          <span className="mb-empty-icon">{icons.calendar}</span>
          <h2>A agenda ainda não está aberta</h2>
          <p>Quando o instrutor liberar horários, eles aparecem aqui.</p>
        </div>
      ) : !view.eligible ? (
        <div className="mb-empty">
          <span className="mb-empty-icon">{icons.calendar}</span>
          <h2>A consultoria não está liberada para a sua conta</h2>
          <p>Ela faz parte de alguns cursos. Se acha que deveria ter acesso, fale com o instrutor.</p>
        </div>
      ) : (
        <section className="mb-card" aria-labelledby="cs-free-title">
          <div className="mb-card-head">
            <h2 id="cs-free-title">Marque um horário</h2>
            <p>Marque com pelo menos {view.min_advance_hours} h de antecedência. Cancelamento até {view.cancel_hours} h antes.</p>
          </div>
          {days.length === 0 ? (
            <p className="cs-muted cs-limit">
              Sem horário livre agora. Os horários abrem aos poucos, é preciso marcar com {view.min_advance_hours} h de antecedência e valem 1 consulta e 1 tira-dúvidas por semana.
            </p>
          ) : (
            <>
              <MonthCalendar
                month={shownMonth}
                onMonth={setMonth}
                minMonth={days[0].slice(0, 7)}
                maxMonth={days[days.length - 1].slice(0, 7)}
                selected={day}
                onSelect={(value) => {
                  setDate(value);
                  setSelected(null);
                  setError("");
                  setNotice("");
                }}
                day={(value) => {
                  const count = byDay[value]?.length || 0;
                  return {
                    disabled: !count,
                    className: count ? "is-available" : "",
                    label: `${dayLabel(brazilDate(value, "12:00"))}: ${count ? `${count} ${count === 1 ? "horário livre" : "horários livres"}` : "sem vaga"}`,
                    content: count ? <small aria-hidden="true">{count}</small> : null,
                  };
                }}
              />
              {day ? (
                <div className="cs-day">
                  <h3>{dayLabel(brazilDate(day, "12:00"))}</h3>
                  {PERIODS.map((period) => {
                    const list = byDay[day].filter((slot) => periodOf(slot.starts_at) === period.key);
                    if (!list.length) return null;
                    return (
                      <div className="cs-period" key={period.key}>
                        <h4>{period.label}</h4>
                        <div className="cs-times">
                          {list.map((slot) => (
                            <button
                              key={slot.id}
                              type="button"
                              className={`cs-time${selected?.id === slot.id ? " is-selected" : ""}`}
                              aria-pressed={selected?.id === slot.id}
                              onClick={() => {
                                setSelected(slot);
                            setKind(null);
                                setError("");
                                setNotice("");
                              }}
                            >
                              {timeLabel(slot.starts_at)}
                              <small>{optionsFor(slot).map((item) => (item.minutes === 60 ? "1 h" : "30 min")).join(" ou ")}</small>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {selected && byDay[day].some((slot) => slot.id === selected.id) && (
                    <form className="cs-confirm" onSubmit={book}>
                      <p><strong>{fullLabel(selected.starts_at)}</strong></p>
                    <fieldset className="cs-kinds">
                      <legend>De quanto tempo você precisa?</legend>
                      {options.map((item) => (
                        <label key={item.key} className={`cs-kind-option${choice?.key === item.key ? " is-selected" : ""}`}>
                          <input type="radio" name="duracao" value={item.key} checked={choice?.key === item.key} onChange={() => { setKind(item.key); setError(""); }} />
                          <strong>{item.time}</strong>
                          <span>{item.label}, até {endTime(selected.starts_at, item.minutes)}</span>
                        </label>
                      ))}
                    </fieldset>
                      <label>
                        <span>Sobre o que você quer conversar?</span>
                        <textarea value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={500} rows={3} placeholder="Ex.: dúvidas sobre trauma para a prova do SAMU" />
                      </label>
                      <div className="cs-actions">
                        <button type="submit" className="mb-btn" disabled={busy || !choice}>{busy ? "Marcando..." : "Confirmar horário"}</button>
                        <button type="button" className="mb-btn is-ghost" onClick={() => setSelected(null)} disabled={busy}>Voltar</button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <p className="cs-muted cs-limit">Sem vagas neste mês. Veja o próximo.</p>
              )}
            </>
          )}
        </section>
      )}

      {past.length > 0 && (
        <details className="cs-history">
          <summary>Histórico ({past.length})</summary>
          <ul>
            {past.map((item) => (
              <li key={item.id}>
                <span>{kindLabel(item.kind)}: {fullLabel(item.starts_at)}</span>
                <small>{item.status === "cancelled" ? `Cancelada${item.cancelled_by === "admin" ? " pelo instrutor" : ""}${item.cancel_reason ? `: ${item.cancel_reason}` : ""}` : "Realizada"}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
