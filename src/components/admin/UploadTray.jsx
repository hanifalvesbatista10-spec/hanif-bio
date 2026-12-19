import { useState, useSyncExternalStore } from "react";
import { cancelUpload, dismissUpload, getUploads, isUploadActive, retryUpload, subscribeUploads } from "../../services/uploadQueue";
import "../../styles/upload-tray.css";

const statusText = {
  queued: () => "Na fila",
  sending: (job) => (job.uploaded ? "Ligando o vídeo à aula..." : `Enviando... ${job.progress}%`),
  done: (job) => (job.publish ? "Enviado. A aula foi publicada e o Mux está processando." : "Enviado. O Mux está processando."),
  failed: (job) => job.error,
};

// Quadro de envios no canto do painel. Aparece só quando há vídeo na fila ou terminado há pouco.
export default function UploadTray() {
  const jobs = useSyncExternalStore(subscribeUploads, getUploads);
  const [collapsed, setCollapsed] = useState(false);
  if (jobs.length === 0) return null;

  const active = jobs.filter(isUploadActive);
  const current = jobs.find((job) => job.status === "sending");
  const failed = jobs.filter((job) => job.status === "failed").length;
  const title = active.length
    ? `Enviando ${active.length} ${active.length === 1 ? "vídeo" : "vídeos"}${current ? ` · ${current.progress}%` : ""}`
    : failed
      ? `${failed} ${failed === 1 ? "envio falhou" : "envios falharam"}`
      : "Envio concluído";

  const cancel = (job) => {
    const extra = job.isNew ? "\n\nA aula continua como rascunho, sem o vídeo." : "\n\nA aula continua com o que tinha antes.";
    if (window.confirm(`Cancelar o envio de “${job.title}”?${extra}`)) cancelUpload(job.id);
  };

  return (
    <aside className="adm-uploads" aria-label="Envios de vídeo">
      <button type="button" className="adm-uploads-head" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}>
        <strong aria-live="polite">{title}</strong>
        <span>{collapsed ? "Mostrar" : "Minimizar"}</span>
      </button>

      {!collapsed && (
        <ul>
          {jobs.map((job) => (
            <li key={job.id} className={`is-${job.status}`}>
              <strong>{job.title}</strong>
              {isUploadActive(job) && (
                <div className="adm-progress-bar" role="progressbar" aria-label={`Envio de ${job.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progress}>
                  <span style={{ width: `${job.progress}%` }} />
                </div>
              )}
              <small>{statusText[job.status](job)}</small>
              <div>
                {job.status === "failed" && <button type="button" onClick={() => retryUpload(job.id)}>Tentar de novo</button>}
                {isUploadActive(job) ? (
                  <button type="button" onClick={() => cancel(job)}>Cancelar</button>
                ) : (
                  <button type="button" onClick={() => dismissUpload(job.id)}>Fechar</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {active.length > 0 && <p>Pode continuar usando o painel. Não recarregue nem feche esta aba.</p>}
    </aside>
  );
}
