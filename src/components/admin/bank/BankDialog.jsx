import { useEffect, useRef } from "react";

// Janela das telas do banco de questões: trava a rolagem, fecha no Esc e no fundo (menos enquanto salva).
export default function BankDialog({ title, busy, onClose, footer, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("adm-scroll-lock");
    ref.current?.focus();
    return () => html.classList.remove("adm-scroll-lock");
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div className="adm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="adm-dialog fa" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="adm-dialog-head">
          <h3>{title}</h3>
          <button type="button" className="fa-icon-btn" aria-label="Fechar" onClick={onClose} disabled={busy}>×</button>
        </header>
        <div className="qb-body">{children}</div>
        {footer && <footer className="adm-dialog-foot">{footer}</footer>}
      </div>
    </div>
  );
}
