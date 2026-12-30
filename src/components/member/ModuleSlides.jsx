import { useEffect, useState } from "react";

// Apresentação da Canva aberta dentro da área do aluno. "Ampliar" só troca o CSS do mesmo quadro (não recarrega,
// então o aluno continua no slide em que estava) e vale no iPhone, que não tem tela cheia para isso.
export default function ModuleSlides({ url }) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return undefined;
    const html = document.documentElement;
    html.classList.add("mb-scroll-lock");
    const onKey = (event) => {
      if (event.key === "Escape") setExpanded(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      html.classList.remove("mb-scroll-lock");
      document.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  return (
    <div className={`mb-slides${expanded ? " is-expanded" : ""}`}>
      <div className="mb-slides-bar">
        <p className="mb-slides-hint">{expanded ? "Vire o celular para ver maior." : "Use as setas para passar os slides."}</p>
        <button type="button" className="mb-btn is-ghost is-small" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Fechar" : "Ampliar"}
        </button>
      </div>
      <div className="mb-slides-frame">
        <iframe src={`${url}?embed`} title="Slides do módulo" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      </div>
    </div>
  );
}
