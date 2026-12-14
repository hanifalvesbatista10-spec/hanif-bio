import { isoDay, monthCells, monthTitle, shiftMonth } from "../../services/consult";

const WEEK = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

// Calendário de um mês. `day(data)` devolve { disabled, label, className, content } de cada dia ("2026-12-16").
export default function MonthCalendar({ month, onMonth, minMonth, maxMonth, selected, onSelect, day }) {
  const today = isoDay(new Date());

  return (
    <div className="cs-cal">
      <div className="cs-cal-head">
        <button type="button" onClick={() => onMonth(shiftMonth(month, -1))} disabled={minMonth && month <= minMonth} aria-label="Mês anterior">‹</button>
        <strong aria-live="polite">{monthTitle(month)}</strong>
        <button type="button" onClick={() => onMonth(shiftMonth(month, 1))} disabled={maxMonth && month >= maxMonth} aria-label="Próximo mês">›</button>
      </div>
      <div className="cs-cal-grid">
        {WEEK.map((name) => <span className="cs-cal-week" key={name} aria-hidden="true">{name}</span>)}
        {monthCells(month).map((date, index) => {
          if (!date) return <span key={`vazio-${index}`} />;
          const info = day(date);
          return (
            <button
              key={date}
              type="button"
              className={`cs-cal-day ${info.className || ""}${date === today ? " is-today" : ""}${date === selected ? " is-selected" : ""}`}
              disabled={info.disabled}
              aria-pressed={date === selected}
              aria-label={info.label}
              data-date={date}
              onClick={() => onSelect(date)}
            >
              <span>{Number(date.slice(8))}</span>
              {info.content}
            </button>
          );
        })}
      </div>
    </div>
  );
}
