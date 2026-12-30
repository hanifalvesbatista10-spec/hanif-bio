import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { icons } from "../../components/admin/AdminIcons";
import RowActions from "../../components/admin/RowActions";
import EbookDialog from "../../components/admin/EbookDialog";
import { supabase } from "../../services/supabase";
import { createMuxUpload, deleteMuxAsset, formatDuration, getMuxUploadState } from "../../services/mux";
import { uploadFileToR2 } from "../../services/r2";
import { fetchModuleSlides, saveModuleSlides } from "../../services/slides";
import { parseSlidesLink } from "../../services/slidesLink";
import { dropUploads, enqueueUpload, getUploads, getUploadsVersion, isUploadActive, subscribeUploads, updateUpload } from "../../services/uploadQueue";
import { youtubeId } from "../../services/video";
import { byOrder, fetchLessonsAndLinks, fetchModules, groupByModule, lessonsForProduct, productIdsOfLesson } from "../../services/lessons";

const statusLabels = { draft: "Rascunho", published: "Publicada" };
const muxStatusLabels = {
  uploading: "Envio não concluído",
  processing: "Processando no Mux",
  ready: "Vídeo Mux pronto",
  errored: "Erro no Mux",
};
const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';
const MAX_FILE_GB = 5;

function emptyLesson(productId, position) {
  return {
    id: null, product_id: productId, product_ids: [productId], topics_text: "", title: "", description: "", video_url: "", duration: "",
    status: "draft", position, video_provider: "youtube", available_in_hold: false, content_type: "video", module_id: null,
  };
}

function isMux(lesson) {
  return lesson.video_provider === "mux";
}

// O aviso "ao vivo" para o aluno vale por 6 horas (SQL 32); passado isso, o botão continua "Encerrar ao
// vivo" pronto, mas o selo aqui avisa que ninguém mais está vendo como ao vivo.
function isLiveFresh(lesson) {
  return Boolean(lesson.is_live && lesson.live_started_at && Date.now() - new Date(lesson.live_started_at).getTime() < 6 * 60 * 60 * 1000);
}

function formatSize(bytes) {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

// Janela de edição: só abre ao clicar em "Editar" ou "Nova aula" e fecha ao salvar.
function LessonDialog({ lesson, products, sharing, holdAvailable, modulesAvailable, productModules, currentProductId, saving, phase, sendingVideo, error, onSave, onClose }) {
  const [draft, setDraft] = useState(lesson);
  const [file, setFile] = useState(null);
  const [attachFile, setAttachFile] = useState(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const dialogRef = useRef(null);
  const firstFieldRef = useRef(null);
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(lesson) || Boolean(file) || Boolean(attachFile) || removeAttachment,
    [draft, lesson, file, attachFile, removeAttachment]
  );

  const requestClose = useCallback(() => {
    if (saving) return;
    if (dirty && !window.confirm("Descartar as alterações desta aula?")) return;
    onClose();
  }, [dirty, saving, onClose]);

  // O fechamento muda a cada alteração do formulário; o efeito abaixo guarda a versão atual em uma ref para
  // rodar só uma vez. Se ele dependesse de requestClose, o foco voltaria ao título na primeira letra digitada.
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    const html = document.documentElement;
    const previous = document.activeElement;
    html.classList.add("adm-scroll-lock");
    firstFieldRef.current?.focus();

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE));
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      html.classList.remove("adm-scroll-lock");
      previous?.focus?.();
    };
  }, []);

  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const pdf = draft.content_type === "pdf";
  const mux = !pdf && isMux(draft);
  const hasMuxVideo = Boolean(lesson.mux_upload_id) && !["uploading", "errored"].includes(lesson.mux_status);

  const pickFile = (event) => {
    const picked = event.target.files?.[0] || null;
    if (picked && !picked.type.startsWith("video/")) {
      window.alert("Escolha um arquivo de vídeo (MP4, MOV, MKV...).");
      event.target.value = "";
      return;
    }
    if (picked && picked.size > MAX_FILE_GB * 1024 ** 3) {
      window.alert(`O arquivo passa de ${MAX_FILE_GB} GB. Reduza ou comprima o vídeo antes de enviar.`);
      event.target.value = "";
      return;
    }
    setFile(picked);
  };

  const pickAttachment = (event) => {
    const picked = event.target.files?.[0] || null;
    if (picked && picked.type !== "application/pdf") {
      window.alert("Escolha um arquivo em PDF.");
      event.target.value = "";
      return;
    }
    if (picked && picked.size > 50 * 1024 * 1024) {
      window.alert("O arquivo passa de 50 MB. Reduza o PDF antes de enviar.");
      event.target.value = "";
      return;
    }
    setAttachFile(picked);
    setRemoveAttachment(false);
  };

  const submit = (event) => {
    event.preventDefault();
    onSave(draft, file, attachFile, removeAttachment);
  };

  return (
    <div className="adm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <div className="adm-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="lesson-dialog-title">
        <form onSubmit={submit}>
          <header className="adm-dialog-head">
            <h3 id="lesson-dialog-title">{draft.id ? "Editar aula" : "Nova aula"}</h3>
            <button type="button" className="adm-icon-button" aria-label="Fechar" onClick={requestClose} disabled={saving}>{icons.close}</button>
          </header>

          <div className="adm-dialog-body">
            <label>Título<input ref={firstFieldRef} value={draft.title} onChange={(e) => set("title", e.target.value)} required disabled={saving} /></label>

            {sendingVideo && <p className="adm-hint" role="status">Um vídeo desta aula está sendo enviado agora. Acompanhe no quadro de envios.</p>}

            <fieldset className="adm-provider" disabled={saving}>
              <legend>Tipo de conteúdo</legend>
              <label className={`adm-provider-option ${!pdf ? "is-active" : ""}`}>
                <input type="radio" name="content_type" checked={!pdf} onChange={() => set("content_type", "video")} />
                <span>
                  <strong>Vídeo</strong>
                  <small>Aula gravada (YouTube ou Mux).</small>
                </span>
              </label>
              <label className={`adm-provider-option ${pdf ? "is-active" : ""}`}>
                <input type="radio" name="content_type" checked={pdf} onChange={() => set("content_type", "pdf")} />
                <span>
                  <strong>PDF</strong>
                  <small>O aluno lê o PDF dentro da aula e pode baixar.</small>
                </span>
              </label>
            </fieldset>

            {!pdf && (
            <>
            <fieldset className="adm-provider" disabled={saving}>
              <legend>Onde o vídeo fica hospedado</legend>
              <label className={`adm-provider-option ${!mux ? "is-active" : ""}`}>
                <input type="radio" name="provider" checked={!mux} onChange={() => set("video_provider", "youtube")} />
                <span>
                  <strong>YouTube</strong>
                  <small>Cole o link. Simples, mas quem tem o link pode repassar.</small>
                </span>
              </label>
              <label className={`adm-provider-option ${mux ? "is-active" : ""}`}>
                <input type="radio" name="provider" checked={mux} onChange={() => set("video_provider", "mux")} />
                <span>
                  <strong>Mux · protegido</strong>
                  <small>Envie o arquivo. Só quem tem acesso ativo assiste, com link que expira.</small>
                </span>
              </label>
            </fieldset>

            {mux ? (
              <div className="adm-mux-box">
                {hasMuxVideo && !sendingVideo && (
                  <p className="adm-mux-current">
                    Vídeo atual: <strong>{muxStatusLabels[lesson.mux_status] || "enviado"}</strong>
                    {lesson.duration_seconds ? ` · ${formatDuration(lesson.duration_seconds)}` : ""}
                  </p>
                )}
                <label>
                  {hasMuxVideo ? "Substituir o vídeo (opcional)" : "Arquivo de vídeo"}
                  <input type="file" accept="video/*" onChange={pickFile} disabled={saving} />
                </label>
                {file && <p className="adm-hint">{file.name} · {formatSize(file.size)}</p>}
                {saving && phase && <p className="adm-hint" role="status">{phase}</p>}
                <p className="adm-hint">Ao salvar, a janela fecha e o vídeo sobe em segundo plano: você continua organizando as aulas. Só não recarregue nem feche a aba até o envio terminar.</p>
              </div>
            ) : (
              <label>Link do vídeo (YouTube)<input value={draft.video_url || ""} onChange={(e) => set("video_url", e.target.value)} placeholder="https://www.youtube.com/watch?v=..." required={!mux} disabled={saving} /></label>
            )}
            </>
            )}

            <label>Descrição<textarea rows={3} value={draft.description || ""} onChange={(e) => set("description", e.target.value)} disabled={saving} /></label>

            {modulesAvailable && (
              <label>
                Módulo neste curso
                <select value={draft.module_id || ""} onChange={(e) => set("module_id", e.target.value || null)} disabled={saving}>
                  <option value="">Sem módulo</option>
                  {productModules.map((item) => (
                    <option key={item.id} value={item.id}>{item.title}</option>
                  ))}
                </select>
                {productModules.length === 0 && <small className="adm-hint">Ainda não há módulos neste curso. Crie em “+ Novo módulo”, na página de aulas.</small>}
              </label>
            )}

            <div className="adm-mux-box">
              {lesson.attachment_file_name && !attachFile && !removeAttachment && (
                <p className="adm-mux-current">Material atual: <strong>{lesson.attachment_file_name}</strong></p>
              )}
              <label>
                {pdf
                  ? (lesson.attachment_file_name ? "Substituir o PDF da aula" : "Arquivo PDF da aula")
                  : (lesson.attachment_file_name ? "Substituir o material (opcional)" : "Material da aula (PDF, opcional)")}
                <input type="file" accept="application/pdf" onChange={pickAttachment} disabled={saving} />
              </label>
              {attachFile && <p className="adm-hint">{attachFile.name} · {formatSize(attachFile.size)}</p>}
              {!pdf && !attachFile && lesson.attachment_file_path && !removeAttachment && (
                <button type="button" className="admin-button adm-ghost" disabled={saving} onClick={() => setRemoveAttachment(true)}>
                  Remover material atual
                </button>
              )}
              {removeAttachment && <p className="adm-hint">O material será removido ao salvar.</p>}
              <p className="adm-hint">
                {pdf ? "Este PDF é o conteúdo da aula. " : ""}Fica num armazenamento privado — só quem tem acesso a esta aula consegue ler e baixar.
              </p>
            </div>
            <label>
              Temas que esta aula ensina (um por linha, opcional)
              <textarea
                rows={3}
                value={draft.topics_text || ""}
                onChange={(e) => set("topics_text", e.target.value)}
                placeholder={"Trauma\nTrauma > B - Respiração"}
                disabled={saving}
              />
              <small className="adm-hint">Quando o aluno for mal num tema, o site indica esta aula para ele rever. Use os mesmos nomes de Tema e Subtema das perguntas. Um tema inteiro ("Trauma") ou uma parte ("Trauma &gt; B - Respiração").</small>
            </label>
            <div className="form-grid three">
              <label>Duração<input value={draft.duration || ""} onChange={(e) => set("duration", e.target.value)} placeholder={mux ? "Automática ao ficar pronto" : pdf ? "Ex: 20 páginas" : "Ex: 12min"} disabled={saving} /></label>
              <label>
                Status
                <select value={draft.status} onChange={(e) => set("status", e.target.value)} disabled={saving}>
                  {Object.entries(statusLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label>Ordem neste curso<input type="number" min="0" value={draft.position} onChange={(e) => set("position", e.target.value)} disabled={saving} /></label>
            </div>
            {draft.status === "draft" && (
              <p className="adm-hint">Rascunho: o aluno não vê esta aula até você publicar.</p>
            )}
            {holdAvailable && (
              <>
                <label className="adm-check-row">
                  <input type="checkbox" checked={Boolean(draft.available_in_hold)} onChange={(e) => set("available_in_hold", e.target.checked)} disabled={saving} />
                  Disponível durante a garantia de 7 dias (neste curso)
                </label>
                <small className="adm-hint">
                  Nos primeiros 7 dias depois da compra, o aluno só vê as aulas marcadas assim (se o curso tiver a garantia ativada em Produtos). Boa
                  para as primeiras aulas, como amostra; deixe desmarcado nas aulas que valem mais.
                </small>
              </>
            )}

            {sharing ? (
              <fieldset className="adm-share" disabled={saving}>
                <legend>Em quais cursos esta aula aparece</legend>
                <div className="adm-share-list">
                  {products.map((item) => {
                    const checked = draft.product_ids.includes(item.id);
                    return (
                      <label key={item.id} className={checked ? "is-checked" : ""}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => set("product_ids", checked ? draft.product_ids.filter((id) => id !== item.id) : [...draft.product_ids, item.id])}
                        />
                        <span>{item.title}{item.id === currentProductId ? " (este curso)" : ""}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="adm-hint">
                  A aula é uma só: mudar o vídeo, o texto ou tirar do ar vale para todos os cursos marcados. Cada curso tem a sua ordem.
                  Quem tem acesso a qualquer um deles assiste.
                </p>
              </fieldset>
            ) : (
              <p className="adm-hint">Para colocar a mesma aula em mais de um curso, rode supabase/22_aulas_compartilhadas.sql no Supabase.</p>
            )}
            {error && <div className="admin-alert error" role="alert">{error}</div>}
          </div>

          <footer className="adm-dialog-foot">
            <button type="button" className="admin-button adm-ghost" onClick={requestClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="admin-button primary" disabled={saving}>{saving ? "Salvando..." : "Salvar aula"}</button>
          </footer>
        </form>
      </div>
    </div>
  );
}

// Janela para colocar as aulas selecionadas em outros cursos de uma vez (a aula é uma só; cada curso tem a sua ordem e o seu módulo).
function BulkCourseDialog({ courses, count, saving, onConfirm, onClose }) {
  const [picked, setPicked] = useState([]);
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("adm-scroll-lock");
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      html.classList.remove("adm-scroll-lock");
    };
  }, [onClose, saving]);
  const toggle = (id) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <div className="adm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="adm-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-course-title">
        <header className="adm-dialog-head">
          <h3 id="bulk-course-title">Adicionar {count} {count === 1 ? "aula" : "aulas"} a outros cursos</h3>
          <button type="button" className="adm-icon-button" aria-label="Fechar" onClick={onClose} disabled={saving}>{icons.close}</button>
        </header>
        <div className="adm-dialog-body">
          <p className="adm-hint">
            As aulas continuam neste curso e passam a aparecer também nos cursos marcados, no fim da lista e sem módulo (você organiza depois).
            É a mesma aula: mudar o vídeo ou o texto vale para todos.
          </p>
          <div className="adm-share-list">
            {courses.map((item) => (
              <label key={item.id} className={picked.includes(item.id) ? "is-checked" : ""}>
                <input type="checkbox" checked={picked.includes(item.id)} onChange={() => toggle(item.id)} disabled={saving} />
                <span>{item.title}</span>
              </label>
            ))}
          </div>
        </div>
        <footer className="adm-dialog-foot">
          <button type="button" className="admin-button adm-ghost" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="button" className="admin-button primary" disabled={saving || picked.length === 0} onClick={() => onConfirm(picked)}>
            {saving ? "Adicionando..." : picked.length ? `Adicionar a ${picked.length} ${picked.length === 1 ? "curso" : "cursos"}` : "Adicionar"}
          </button>
        </footer>
      </div>
    </div>
  );
}

// Janela para criar ou renomear um módulo.
function ModuleDialog({ module, slidesUrl, slidesAvailable, saving, onSave, onClose }) {
  const [title, setTitle] = useState(module?.title || "");
  const [link, setLink] = useState(slidesUrl || "");
  const slides = parseSlidesLink(link);
  const inputRef = useRef(null);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("adm-scroll-lock");
    inputRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      html.classList.remove("adm-scroll-lock");
    };
  }, [onClose, saving]);

  const submit = (event) => {
    event.preventDefault();
    if (title.trim() && !slides.error) onSave(title.trim(), slides.url);
  };

  return (
    <div className="adm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="adm-dialog" role="dialog" aria-modal="true" aria-labelledby="module-title">
        <form onSubmit={submit}>
          <header className="adm-dialog-head">
            <h3 id="module-title">{module ? "Editar módulo" : "Novo módulo"}</h3>
            <button type="button" className="adm-icon-button" aria-label="Fechar" onClick={onClose} disabled={saving}>{icons.close}</button>
          </header>
          <div className="adm-dialog-body">
            <label>
              Nome do módulo
              <input ref={inputRef} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Emergências Clínicas" maxLength={120} required disabled={saving} />
            </label>
            <p className="adm-hint">O módulo agrupa aulas no menu do aluno, com contador de aulas concluídas.</p>
            {slidesAvailable && (
              <>
                <label>
                  Slides do módulo na Canva (opcional)
                  <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Cole o link de Compartilhar → Incorporar" aria-invalid={Boolean(slides.error)} disabled={saving} />
                </label>
                {slides.error ? (
                  <p className="adm-hint adm-slides-error" role="alert">{slides.error}</p>
                ) : slides.url ? (
                  <p className="adm-hint"><a href={slides.url} target="_blank" rel="noreferrer">Abrir para conferir</a>. Quem tiver este link consegue ver a apresentação; evite imagem que identifique paciente.</p>
                ) : (
                  <p className="adm-hint">Na Canva: Compartilhar → Incorporar. O aluno vê os slides dentro do módulo.</p>
                )}
              </>
            )}
          </div>
          <footer className="adm-dialog-foot">
            <button type="button" className="admin-button adm-ghost" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="admin-button primary" disabled={saving || !title.trim() || Boolean(slides.error)}>{saving ? "Salvando..." : module ? "Salvar" : "Criar módulo"}</button>
          </footer>
        </form>
      </div>
    </div>
  );
}

// Janela para reaproveitar aulas que já existem em outros cursos.
function ReuseDialog({ product, candidates, saving, onAdd, onClose }) {
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState("");
  const searchRef = useRef(null);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("adm-scroll-lock");
    searchRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      html.classList.remove("adm-scroll-lock");
    };
  }, [onClose, saving]);

  const term = query.trim().toLowerCase();
  const shown = candidates.filter((item) => !term || item.lesson.title.toLowerCase().includes(term));
  const toggle = (id) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <div className="adm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="adm-dialog" role="dialog" aria-modal="true" aria-labelledby="reuse-title">
        <header className="adm-dialog-head">
          <h3 id="reuse-title">Adicionar aula de outro curso</h3>
          <button type="button" className="adm-icon-button" aria-label="Fechar" onClick={onClose} disabled={saving}>{icons.close}</button>
        </header>
        <div className="adm-dialog-body">
          <p className="adm-hint">
            Escolha as aulas que já existem para colocá-las também em “{product?.title}”. É a mesma aula: mudou o vídeo ou o texto, muda em todos os cursos.
          </p>
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar pelo título…" aria-label="Buscar aula" />
          {candidates.length === 0 ? (
            <div className="admin-empty">Não há aulas de outros cursos para adicionar.</div>
          ) : shown.length === 0 ? (
            <div className="admin-empty">Nenhuma aula com esse nome.</div>
          ) : (
            <ul className="adm-reuse-list">
              {shown.map(({ lesson, courses }) => (
                <li key={lesson.id}>
                  <label className={picked.includes(lesson.id) ? "is-checked" : ""}>
                    <input type="checkbox" checked={picked.includes(lesson.id)} onChange={() => toggle(lesson.id)} disabled={saving} />
                    <span>
                      <strong>{lesson.title}</strong>
                      <small>{courses.join(", ")}{lesson.status === "published" ? "" : " · rascunho"}</small>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="adm-dialog-foot">
          <button type="button" className="admin-button adm-ghost" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="button" className="admin-button primary" disabled={saving || picked.length === 0} onClick={() => onAdd(picked)}>
            {saving ? "Adicionando..." : picked.length ? `Adicionar ${picked.length} ${picked.length === 1 ? "aula" : "aulas"}` : "Adicionar"}
          </button>
        </footer>
      </div>
    </div>
  );
}

export default function LessonsPage() {
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState("");
  const [allLessons, setAllLessons] = useState([]);
  const [links, setLinks] = useState([]);
  const [sharing, setSharing] = useState(true);
  const [holdAvailable, setHoldAvailable] = useState(false);
  const [modules, setModules] = useState([]);
  const [modulesAvailable, setModulesAvailable] = useState(false);
  const [slides, setSlides] = useState({ urls: {}, available: false }); // slides por módulo (SQL 70)
  const [moduleEditing, setModuleEditing] = useState(null); // null fechado, {} novo, módulo para renomear ({ moveIds } = novo com as aulas selecionadas)
  const [selected, setSelected] = useState(() => new Set()); // aulas marcadas para ações em lote
  const [courseDialog, setCourseDialog] = useState(false);
  const [dragIds, setDragIds] = useState([]);
  const [dropMark, setDropMark] = useState(null); // { lessonId, after } ou { moduleId }
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");
  const [editing, setEditing] = useState(null);
  const [reusing, setReusing] = useState(false);
  const [ebookOpen, setEbookOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const syncing = useRef(new Set());
  const uploads = useSyncExternalStore(subscribeUploads, getUploads);
  const uploadsVersion = useSyncExternalStore(subscribeUploads, getUploadsVersion);
  const uploadOf = (lessonId) => uploads.find((job) => job.lessonId === lessonId && isUploadActive(job));

  const notify = (type, text) => {
    setMessageType(type);
    setMessage(text);
  };

  const load = useCallback(async () => {
    const [productsResult, lessonData, moduleData, slidesData] = await Promise.all([
      supabase.from("products").select("id,title,ebook_file_path,ebook_file_name").order("title", { ascending: true }),
      fetchLessonsAndLinks(),
      fetchModules(),
      fetchModuleSlides(),
    ]);
    setSlides(slidesData);
    setModules(moduleData.modules);
    setModulesAvailable(moduleData.available && Boolean(lessonData.modulesAvailable));

    if (productsResult.data) {
      setProducts(productsResult.data);
      setProductId((current) => current || productsResult.data[0]?.id || "");
    }

    if (lessonData.error) {
      notify(
        "error",
        lessonData.error.message.includes("does not exist") || lessonData.error.message.includes("relation")
          ? "O banco ainda não tem a tabela de aulas. Execute supabase/12_area_de_membros.sql no SQL Editor e tente novamente."
          : `Erro ao carregar: ${lessonData.error.message}`
      );
    } else {
      setAllLessons(lessonData.lessons);
      setLinks(lessonData.links);
      setSharing(lessonData.sharing);
      setHoldAvailable(Boolean(lessonData.holdAvailable));
    }
    setLoading(false);
  }, []);

  // recarrega também quando um envio em segundo plano muda uma aula
  useEffect(() => {
    load();
  }, [load, uploadsVersion]);

  useEffect(() => {
    setSelected(new Set());
  }, [productId]);

  const lessons = useMemo(() => lessonsForProduct(allLessons, links, productId), [allLessons, links, productId]);
  const productModules = useMemo(() => modules.filter((item) => item.product_id === productId).sort(byOrder), [modules, productId]);
  const groups = useMemo(() => groupByModule(lessons, modulesAvailable ? productModules : [], { keepEmpty: true }), [lessons, productModules, modulesAvailable]);
  const publishedCount = lessons.filter((lesson) => lesson.status === "published").length;
  const product = products.find((item) => item.id === productId);
  const titleOf = useCallback((id) => products.find((item) => item.id === id)?.title || "Curso removido", [products]);
  const countFor = (id) => links.filter((link) => link.product_id === id).length;
  const coursesOf = useCallback((lessonId) => productIdsOfLesson(links, lessonId), [links]);

  const replaceLesson = useCallback(
    (saved) =>
      setAllLessons((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved]
      ),
    []
  );

  // Pergunta ao Mux como está o vídeo e grava o resultado na aula (só o admin escreve).
  const syncMuxLesson = useCallback(
    async (lesson, { silent = false } = {}) => {
      if (!lesson.mux_upload_id || syncing.current.has(lesson.id)) return;
      syncing.current.add(lesson.id);
      try {
        const info = await getMuxUploadState(lesson.mux_upload_id);
        let patch = null;
        if (info.state === "ready") {
          patch = {
            mux_status: "ready",
            mux_asset_id: info.assetId,
            mux_playback_id: info.playbackId,
            duration_seconds: info.durationSeconds || null,
            ...(lesson.duration?.trim() ? {} : { duration: formatDuration(info.durationSeconds) || null }),
          };
        } else if (info.state === "errored") {
          patch = { mux_status: "errored" };
        } else if (info.state === "processing" && (lesson.mux_status !== "processing" || lesson.mux_asset_id !== info.assetId)) {
          patch = { mux_status: "processing", mux_asset_id: info.assetId };
        }
        if (patch) {
          const { data, error } = await supabase.from("product_lessons").update(patch).eq("id", lesson.id).select("*").single();
          if (error) throw error;
          replaceLesson(data);
          if (!silent && info.state === "ready") notify("success", `“${lesson.title}” está pronta no Mux.`);
          if (!silent && info.state === "errored") notify("error", `O Mux não conseguiu processar “${lesson.title}”. Envie o vídeo novamente.`);
        } else if (!silent) {
          notify("success", "Ainda processando no Mux. Tente de novo em instantes.");
        }
      } catch (error) {
        if (!silent) notify("error", error.message || "Não foi possível consultar o Mux.");
      } finally {
        syncing.current.delete(lesson.id);
      }
    },
    [replaceLesson]
  );

  // Enquanto houver vídeo processando, consulta o Mux a cada 6 segundos.
  const pendingIds = allLessons
    .filter((lesson) => isMux(lesson) && lesson.mux_upload_id && ["uploading", "processing"].includes(lesson.mux_status) && !uploadOf(lesson.id))
    .map((lesson) => lesson.id)
    .join(",");

  useEffect(() => {
    if (!pendingIds) return undefined;
    const run = () => {
      allLessons
        .filter((lesson) => pendingIds.split(",").includes(lesson.id))
        .forEach((lesson) => syncMuxLesson(lesson, { silent: true }));
    };
    run();
    const timer = setInterval(run, 6000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingIds, syncMuxLesson]);

  const nextPositionIn = (id) => links.filter((link) => link.product_id === id).reduce((max, link) => Math.max(max, Number(link.position) || 0), 0) + 1;

  // Tira o e-book do produto (o aluno deixa de ver o download). O arquivo antigo continua guardado no R2, sem link.
  const removeEbook = async () => {
    if (!product?.ebook_file_path) return;
    if (!window.confirm(`Remover o e-book "${product.ebook_file_name || "arquivo"}" de "${product.title}"? O aluno deixa de ver o download.`)) return;
    const { error } = await supabase.from("products").update({ ebook_file_path: null, ebook_file_name: null }).eq("id", product.id);
    if (error) return notify("error", `Não foi possível remover o e-book: ${error.message}`);
    notify("success", "E-book removido.");
    load();
  };

  const openNew = () => {
    setDialogError("");
    setEditing(emptyLesson(productId, nextPositionIn(productId)));
  };

  const openEdit = (lesson) => {
    setDialogError("");
    const job = uploadOf(lesson.id);
    setEditing({ ...lesson, ...(job?.isNew && job.publish ? { status: "published" } : {}), position: lesson.position ?? 0, product_ids: coursesOf(lesson.id), topics_text: (lesson.topics || []).join("\n"), available_in_hold: Boolean(lesson.available_in_hold) });
  };

  const saveLesson = async (form, file, attachFile, removeAttachment) => {
    const current = form.id ? allLessons.find((item) => item.id === form.id) : null;
    // Um envio em segundo plano pode ter trocado a origem da aula com a janela aberta: se o administrador
    // não mexeu nela, vale a que está no banco (senão o vídeo recém-enviado seria desfeito e apagado).
    const untouched = current && !file && ["video_provider", "content_type", "video_url"].every((key) => form[key] === editing?.[key]);
    const row = untouched ? { ...form, video_provider: current.video_provider, content_type: current.content_type, video_url: current.video_url } : form;
    const title = row.title.trim();
    const pdf = row.content_type === "pdf";
    const mux = !pdf && isMux(row);
    const videoUrl = (row.video_url || "").trim();
    const original = row.id ? allLessons.find((item) => item.id === row.id) : null;
    const selected = sharing ? row.product_ids : [productId];

    if (!title) {
      setDialogError("Preencha o título da aula.");
      return;
    }
    if (pdf && !attachFile && (!original?.attachment_file_path || removeAttachment)) {
      setDialogError("Escolha o arquivo PDF da aula.");
      return;
    }
    if (!pdf && !mux && !videoUrl) {
      setDialogError("Cole o link do vídeo do YouTube.");
      return;
    }
    if (mux && !file && !original?.mux_upload_id) {
      setDialogError("Escolha o arquivo de vídeo para enviar ao Mux.");
      return;
    }
    if (selected.length === 0) {
      setDialogError("Escolha ao menos um curso para esta aula aparecer.");
      return;
    }

    setSaving(true);
    setDialogError("");

    const payload = {
      title,
      description: row.description?.trim() || null,
      duration: row.duration?.trim() || null,
      status: row.status,
      position: Number(row.position) || 0,
      video_provider: mux ? "mux" : "youtube",
      content_type: pdf ? "pdf" : "video",
    };
    if (!row.id) payload.product_id = selected.includes(productId) ? productId : selected[0];
    const topics = (row.topics_text || "").split("\n").map((line) => line.trim()).filter(Boolean);
    if (topics.length || (original && "topics" in original)) payload.topics = topics;

    let replacedAssetId = null;
    const sendVideo = mux && Boolean(file);
    let newUpload = null; // aula nova: o banco exige o endereço de envio já na gravação
    const job = row.id ? uploadOf(row.id) : null;
    // Mudou a origem da aula enquanto o vídeo subia: o envio deixa de valer.
    const dropJob = Boolean(job) && !sendVideo && (job.isNew
      ? !mux
      : (row.content_type || "video") !== (original?.content_type || "video") || row.video_provider !== original?.video_provider || videoUrl !== (original?.video_url || "").trim());
    if (job?.isNew && !dropJob && !sendVideo) {
      // segue como rascunho até o vídeo chegar; a escolha de publicar fica guardada no envio
      payload.status = original.status;
    }

    try {
      if (pdf) {
        payload.video_url = null;
        if (original && isMux(original) && original.content_type !== "pdf") {
          // Trocou de vídeo Mux para PDF: limpa os campos do Mux e apaga o vídeo para não gerar cobrança.
          replacedAssetId = original.mux_asset_id || null;
          Object.assign(payload, { mux_upload_id: null, mux_asset_id: null, mux_playback_id: null, mux_status: null, duration_seconds: null });
        }
      } else if (mux) {
        if (!file) {
          payload.video_url = null;
        } else if (!original) {
          setPhase("Preparando envio...");
          newUpload = await createMuxUpload();
          Object.assign(payload, { video_url: null, mux_upload_id: newUpload.uploadId, mux_status: "uploading", status: "draft" });
        } else {
          // Troca de vídeo: a aula continua como está até o arquivo novo chegar (a fila atualiza depois).
          delete payload.video_provider;
          delete payload.content_type;
        }
      } else {
        payload.video_url = videoUrl;
        if (original && isMux(original)) {
          // Trocou de Mux para YouTube: limpa os campos do Mux.
          replacedAssetId = original.mux_asset_id || null;
          Object.assign(payload, { mux_upload_id: null, mux_asset_id: null, mux_playback_id: null, mux_status: null, duration_seconds: null });
        }
      }

      if (attachFile) {
        setPhase("Enviando material...");
        const { key, name } = await uploadFileToR2({ kind: "lesson", file: attachFile });
        payload.attachment_file_path = key;
        payload.attachment_file_name = name;
      } else if (removeAttachment) {
        payload.attachment_file_path = null;
        payload.attachment_file_name = null;
      }

      setPhase("Salvando aula...");
      const result = row.id
        ? await supabase.from("product_lessons").update(payload).eq("id", row.id).select("*").single()
        : await supabase.from("product_lessons").insert(payload).select("*").single();

      if (result.error) {
        const text = result.error.message || "";
        throw new Error(
          text.includes("topics")
            ? "O banco ainda não tem os temas das aulas. Execute supabase/26_desempenho_turma_e_aluno.sql no Supabase e salve de novo."
            : text.includes("mux_") || text.includes("video_source") || text.includes("provider_check") || text.includes("null value")
            ? "O banco ainda não está pronto para o Mux. Execute supabase/14_mux_video.sql no SQL Editor do Supabase e tente de novo."
            : text.includes("content_type") || text.includes("video_source_check")
            ? "O banco ainda não tem aulas em PDF. Execute supabase/55_modulos_conclusao_e_aula_pdf.sql no SQL Editor do Supabase e tente de novo."
          : text.includes("attachment_file_path")
            ? "O banco ainda não tem o material da aula. Execute supabase/41_material_da_aula.sql no SQL Editor do Supabase e tente de novo."
            : `Erro ao salvar: ${text}`
        );
      }

      const saved = result.data;

      if (sendVideo) {
        enqueueUpload({
          lessonId: saved.id,
          title: saved.title,
          file,
          upload: newUpload,
          isNew: !original || Boolean(job?.isNew),
          publish: (!original || Boolean(job?.isNew)) && row.status === "published",
          replacedAssetId: original?.mux_asset_id || null,
        });
      } else if (dropJob) {
        dropUploads(saved.id);
      } else if (job) {
        updateUpload(saved.id, { title: saved.title, ...(job.isNew ? { publish: row.status === "published" } : {}) });
      }

      // Em quais cursos a aula aparece (e em que posição de cada um)
      if (sharing) {
        const existing = links.filter((link) => link.lesson_id === saved.id);
        const removed = existing.filter((link) => !selected.includes(link.product_id)).map((link) => link.product_id);
        const rows = selected
          .filter((id) => id === productId || !existing.some((link) => link.product_id === id))
          .map((id) => ({
            lesson_id: saved.id,
            product_id: id,
            position: id === productId ? Number(row.position) || 0 : nextPositionIn(id),
            // precisa ir em TODAS as linhas do lote (ou em nenhuma): um upsert com algumas linhas tendo o
            // campo e outras não faz o PostgREST mandar null nas que não têm, e a coluna é not null.
            ...(holdAvailable ? { available_in_hold: id === productId ? Boolean(row.available_in_hold) : false } : {}),
            ...(modulesAvailable ? { module_id: id === productId ? row.module_id || null : null } : {}),
          }));
        if (rows.length) {
          const { error } = await supabase.from("product_lesson_links").upsert(rows, { onConflict: "lesson_id,product_id" });
          if (error) throw new Error(`A aula foi salva, mas não consegui atualizar os cursos: ${error.message}`);
        }
        if (removed.length) {
          const { error } = await supabase.from("product_lesson_links").delete().eq("lesson_id", saved.id).in("product_id", removed);
          if (error) throw new Error(`A aula foi salva, mas não consegui tirá-la de alguns cursos: ${error.message}`);
        }
      }

      await load();
      setEditing(null);
      const tail = sendVideo
        ? `O vídeo está subindo em segundo plano.${!original && row.status === "published" ? " Ela publica sozinha quando o envio terminar." : ""}`
        : pdf
        ? saved.status === "published" ? "O aluno já pode ler o PDF." : "Ela continua como rascunho."
        : saved.status === "published" ? "O aluno já pode vê-la." : "Ela continua como rascunho.";
      const where = sharing && selected.length > 1 ? ` Aparece em ${selected.length} cursos.` : "";
      notify("success", `Aula “${saved.title}” salva. ${tail}${where}`);

      // O vídeo antigo no Mux deixa de ser usado: apaga para não gerar cobrança.
      if (replacedAssetId) deleteMuxAsset(replacedAssetId).catch(() => {});
    } catch (error) {
      setDialogError(error.message || "Não foi possível salvar a aula.");
    } finally {
      setSaving(false);
      setPhase("");
    }
  };

  const toggleStatus = async (lesson) => {
    const next = lesson.status === "published" ? "draft" : "published";
    const others = coursesOf(lesson.id).filter((id) => id !== productId);
    setBusyId(lesson.id);
    const { data, error } = await supabase.from("product_lessons").update({ status: next }).eq("id", lesson.id).select("*").single();
    if (error) notify("error", `Erro ao alterar status: ${error.message}`);
    else {
      replaceLesson(data);
      updateUpload(lesson.id, { publish: next === "published" });
      const shared = others.length ? ` Isso vale também para: ${others.map(titleOf).join(", ")}.` : "";
      notify("success", (next === "published" ? `“${lesson.title}” publicada.` : `“${lesson.title}” voltou para rascunho e saiu da área do aluno.`) + shared);
    }
    setBusyId(null);
  };

  const toggleLive = async (lesson) => {
    const next = !lesson.is_live;
    setBusyId(lesson.id);
    const { data, error } = await supabase
      .from("product_lessons")
      .update({ is_live: next, live_started_at: next ? new Date().toISOString() : lesson.live_started_at })
      .eq("id", lesson.id)
      .select("*")
      .single();
    if (error) {
      notify(
        "error",
        error.message.includes("is_live") || error.message.includes("live_started_at")
          ? "O banco ainda não tem aulas ao vivo. Execute supabase/32_aulas_ao_vivo.sql no SQL Editor e tente de novo."
          : `Erro ao alterar: ${error.message}`
      );
    } else {
      replaceLesson(data);
      notify("success", next ? `“${lesson.title}” está ao vivo agora. O aviso some sozinho depois de 6 horas.` : `“${lesson.title}” não está mais marcada como ao vivo.`);
    }
    setBusyId(null);
  };

  const removeLesson = async (lesson) => {
    const hasAsset = isMux(lesson) && lesson.mux_asset_id;
    const courses = coursesOf(lesson.id);
    const shared = courses.length > 1 ? `\n\nEla está em ${courses.length} cursos (${courses.map(titleOf).join(", ")}) e será apagada de TODOS. Para tirar só deste curso, use “Remover deste curso”.` : "";
    const extra = hasAsset ? "\n\nO vídeo também será apagado do Mux." : "";
    if (!window.confirm(`Excluir a aula “${lesson.title}” definitivamente?${shared}${extra}`)) return;
    setBusyId(lesson.id);
    const { error } = await supabase.from("product_lessons").delete().eq("id", lesson.id);
    if (error) {
      notify("error", `Erro ao excluir: ${error.message}`);
    } else {
      dropUploads(lesson.id);
      setAllLessons((current) => current.filter((item) => item.id !== lesson.id));
      setLinks((current) => current.filter((link) => link.lesson_id !== lesson.id));
      if (hasAsset) {
        try {
          await deleteMuxAsset(lesson.mux_asset_id);
          notify("success", "Aula excluída e vídeo removido do Mux.");
        } catch {
          notify("error", "Aula excluída, mas não consegui apagar o vídeo no Mux. Remova-o pelo painel do Mux para não gerar cobrança.");
        }
      } else {
        notify("success", "Aula excluída.");
      }
    }
    setBusyId(null);
  };

  // Tira a aula só deste curso; ela continua nos outros.
  const unlinkLesson = async (lesson) => {
    if (!window.confirm(`Tirar “${lesson.title}” de “${product?.title}”? Ela continua nos outros cursos.`)) return;
    setBusyId(lesson.id);
    const { error } = await supabase.from("product_lesson_links").delete().eq("lesson_id", lesson.id).eq("product_id", productId);
    if (error) notify("error", `Erro ao remover: ${error.message}`);
    else {
      setLinks((current) => current.filter((link) => !(link.lesson_id === lesson.id && link.product_id === productId)));
      notify("success", `“${lesson.title}” saiu de “${product?.title}”.`);
    }
    setBusyId(null);
  };

  const addExisting = async (ids) => {
    setSaving(true);
    let position = nextPositionIn(productId);
    const rows = ids.map((id) => ({ lesson_id: id, product_id: productId, position: position++ }));
    const { error } = await supabase.from("product_lesson_links").upsert(rows, { onConflict: "lesson_id,product_id" });
    setSaving(false);
    if (error) return notify("error", `Erro ao adicionar: ${error.message}`);
    setLinks((current) => [...current.filter((link) => !(link.product_id === productId && ids.includes(link.lesson_id))), ...rows]);
    setReusing(false);
    notify("success", `${ids.length} ${ids.length === 1 ? "aula adicionada" : "aulas adicionadas"} em “${product?.title}”, no fim da lista.`);
  };

  // Troca a ordem com a aula vizinha do mesmo módulo e renumera 1..n o curso todo (na ordem em que o aluno vê).
  const move = async (lesson, direction) => {
    const group = groups.find((item) => item.lessons.some((entry) => entry.id === lesson.id));
    if (!group) return;
    const index = group.lessons.findIndex((entry) => entry.id === lesson.id);
    const target = index + direction;
    if (target < 0 || target >= group.lessons.length) return;
    const swapped = group.lessons.slice();
    [swapped[index], swapped[target]] = [swapped[target], swapped[index]];
    const flat = groups.flatMap((item) => (item === group ? swapped : item.lessons));
    const updates = flat
      .map((entry, i) => ({ lesson: entry, position: i + 1 }))
      .filter(({ lesson: entry, position }) => entry.position !== position);

    setBusyId(lesson.id);
    const results = await Promise.all(
      updates.map(({ lesson: entry, position }) =>
        sharing
          ? supabase.from("product_lesson_links").update({ position }).eq("lesson_id", entry.id).eq("product_id", productId)
          : supabase.from("product_lessons").update({ position }).eq("id", entry.id)
      )
    );
    const failed = results.find((result) => result.error);
    if (failed) notify("error", `Erro ao reordenar: ${failed.error.message}`);
    else {
      setLinks((current) =>
        current.map((link) => {
          const hit = updates.find(({ lesson: entry }) => entry.id === link.lesson_id && link.product_id === productId);
          return hit ? { ...link, position: hit.position } : link;
        })
      );
      notify("success", "Ordem atualizada.");
    }
    setBusyId(null);
  };

  // ---------------- organização em lote (caixinhas, seletor da linha e arrastar e soltar)
  // Monta a ordem desejada: tira as aulas `ids` de onde estão e coloca no módulo `toModuleId` (null = sem módulo), antes da aula `beforeId`
  // (ou no fim). A primeira posição é sempre o grupo "sem módulo", como o aluno vê.
  const arrangeMove = (ids, toModuleId, beforeId = null) => {
    const base = groups.map((group) => ({ moduleId: group.module?.id || null, ids: group.lessons.map((item) => item.id).filter((id) => !ids.includes(id)) }));
    if (!base.some((group) => group.moduleId === null)) base.unshift({ moduleId: null, ids: [] });
    let target = base.find((group) => group.moduleId === (toModuleId || null));
    if (!target) {
      target = { moduleId: toModuleId, ids: [] };
      base.push(target);
    }
    const order = groups.flatMap((group) => group.lessons.map((item) => item.id));
    const moving = order.filter((id) => ids.includes(id));
    const at = beforeId ? target.ids.indexOf(beforeId) : -1;
    if (at >= 0) target.ids.splice(at, 0, ...moving);
    else target.ids.push(...moving);
    return base;
  };

  // Grava a nova organização do curso: renumera 1..n na ordem em que o aluno vê e atualiza o módulo de cada aula que mudou.
  const commitLayout = async (arrangement, okText) => {
    const byId = new Map(lessons.map((item) => [item.id, item]));
    const updates = [];
    let position = 0;
    arrangement.forEach((group) => {
      group.ids.forEach((id) => {
        position += 1;
        const item = byId.get(id);
        if (!item) return;
        const moduleId = group.moduleId || null;
        if (item.position !== position || (item.module_id || null) !== moduleId) updates.push({ id, position, moduleId });
      });
    });
    if (updates.length === 0) return true;
    setBusyId("bulk");
    const results = await Promise.all(
      updates.map((update) =>
        sharing
          ? supabase
              .from("product_lesson_links")
              .update(modulesAvailable ? { position: update.position, module_id: update.moduleId } : { position: update.position })
              .eq("lesson_id", update.id)
              .eq("product_id", productId)
          : supabase.from("product_lessons").update({ position: update.position }).eq("id", update.id)
      )
    );
    const failed = results.find((result) => result.error);
    setBusyId(null);
    if (failed) {
      notify("error", `Não foi possível reorganizar: ${failed.error.message}`);
      return false;
    }
    setLinks((current) =>
      current.map((link) => {
        const hit = link.product_id === productId ? updates.find((update) => update.id === link.lesson_id) : null;
        return hit ? { ...link, position: hit.position, ...(modulesAvailable ? { module_id: hit.moduleId } : {}) } : link;
      })
    );
    if (okText) notify("success", okText);
    return true;
  };

  const moduleName = (moduleId) => (moduleId ? productModules.find((item) => item.id === moduleId)?.title || "o módulo" : "sem módulo");

  const moveIds = async (ids, moduleId, beforeId = null, label = null) => {
    if (ids.length === 0) return;
    const done = await commitLayout(arrangeMove(ids, moduleId, beforeId), `${ids.length} ${ids.length === 1 ? "aula movida" : "aulas movidas"} para ${moduleId ? `“${label || moduleName(moduleId)}”` : "fora de módulo"}.`);
    if (done) setSelected(new Set());
  };

  const toggleSelected = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleGroup = (group) =>
    setSelected((current) => {
      const next = new Set(current);
      const all = group.lessons.length > 0 && group.lessons.every((item) => next.has(item.id));
      group.lessons.forEach((item) => (all ? next.delete(item.id) : next.add(item.id)));
      return next;
    });

  const allSelected = lessons.length > 0 && lessons.every((item) => selected.has(item.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(lessons.map((item) => item.id)));

  // Ordena as aulas de cada módulo pelo número do título ("AULA 2" antes de "AULA 10").
  const sortByTitleNumber = async (onlyModuleId) => {
    const key = (item) => {
      const match = String(item.title).match(/(\d+)/);
      return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
    };
    const arrangement = groups.map((group) => {
      const touch = onlyModuleId === undefined || (group.module?.id || null) === onlyModuleId;
      const ordered = touch
        ? group.lessons.slice().sort((a, b) => key(a) - key(b) || String(a.title).localeCompare(String(b.title), "pt-BR", { numeric: true }))
        : group.lessons;
      return { moduleId: group.module?.id || null, ids: ordered.map((item) => item.id) };
    });
    if (!arrangement.some((group) => group.moduleId === null)) arrangement.unshift({ moduleId: null, ids: [] });
    const done = await commitLayout(arrangement, "Aulas ordenadas pelo número do título.");
    if (!done) return;
  };

  const bulkStatus = async (status) => {
    const ids = [...selected];
    const shared = ids.filter((id) => coursesOf(id).length > 1).length;
    const verb = status === "published" ? "Publicar" : "Tirar do ar";
    const extra = shared ? `\n\n${shared} dela(s) também está(ão) em outros cursos e muda(m) em todos.` : "";
    if (!window.confirm(`${verb} ${ids.length} ${ids.length === 1 ? "aula" : "aulas"}?${extra}`)) return;
    setBusyId("bulk");
    const { error } = await supabase.from("product_lessons").update({ status }).in("id", ids);
    setBusyId(null);
    if (error) return notify("error", `Não foi possível alterar: ${error.message}`);
    ids.forEach((id) => updateUpload(id, { publish: status === "published" }));
    setAllLessons((current) => current.map((item) => (ids.includes(item.id) ? { ...item, status } : item)));
    notify("success", status === "published" ? `${ids.length} publicada(s). O aluno já pode ver.` : `${ids.length} voltaram para rascunho e saíram da área do aluno.`);
    setSelected(new Set());
  };

  const bulkAddToCourses = async (courseIds) => {
    const ids = [...selected];
    setSaving(true);
    const rows = [];
    courseIds.forEach((courseId) => {
      let position = nextPositionIn(courseId);
      ids.forEach((lessonId) => {
        if (links.some((link) => link.lesson_id === lessonId && link.product_id === courseId)) return;
        rows.push({ lesson_id: lessonId, product_id: courseId, position: position++, ...(modulesAvailable ? { module_id: null } : {}) });
      });
    });
    if (rows.length === 0) {
      setSaving(false);
      setCourseDialog(false);
      return notify("success", "As aulas selecionadas já estavam nesses cursos.");
    }
    const { error } = await supabase.from("product_lesson_links").upsert(rows, { onConflict: "lesson_id,product_id" });
    setSaving(false);
    if (error) return notify("error", `Não foi possível adicionar: ${error.message}`);
    setLinks((current) => [...current, ...rows.map((row) => ({ available_in_hold: false, module_id: null, ...row }))]);
    setCourseDialog(false);
    setSelected(new Set());
    notify("success", `${rows.length} ligação(ões) criada(s): as aulas já aparecem nos outros cursos, no fim da lista e sem módulo.`);
  };

  // Arrastar e soltar (computador). Arrastar uma aula marcada leva todas as marcadas.
  const startDrag = (event, lesson) => {
    const ids = selected.has(lesson.id) ? [...selected] : [lesson.id];
    setDragIds(ids);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", ids.join(","));
  };
  const endDrag = () => {
    setDragIds([]);
    setDropMark(null);
  };
  const overLesson = (event, lesson) => {
    if (dragIds.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    setDropMark((current) => (current?.lessonId === lesson.id && current.after === after ? current : { lessonId: lesson.id, after }));
  };
  const dropOnLesson = async (event, lesson, group) => {
    if (dragIds.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const ids = dragIds;
    const after = dropMark?.after;
    endDrag();
    if (ids.includes(lesson.id)) return;
    const siblings = group.lessons.map((item) => item.id).filter((id) => !ids.includes(id));
    const at = siblings.indexOf(lesson.id);
    const beforeId = after ? siblings[at + 1] ?? null : lesson.id;
    await moveIds(ids, group.module?.id || null, beforeId);
  };
  const overGroup = (event, group) => {
    if (dragIds.length === 0) return;
    event.preventDefault();
    setDropMark({ moduleId: group.module?.id || null });
  };
  const dropOnGroup = async (event, group) => {
    if (dragIds.length === 0) return;
    event.preventDefault();
    const ids = dragIds;
    endDrag();
    await moveIds(ids, group.module?.id || null, null);
  };

  // ---------------- módulos
  const saveModule = async (title, slidesUrl) => {
    setSaving(true);
    const editingModule = moduleEditing?.id ? moduleEditing : null;
    const result = editingModule
      ? await supabase.from("product_modules").update({ title }).eq("id", editingModule.id).select("*").single()
      : await supabase
          .from("product_modules")
          .insert({ product_id: productId, title, position: productModules.reduce((max, item) => Math.max(max, Number(item.position) || 0), 0) + 1 })
          .select("*")
          .single();
    setSaving(false);
    if (result.error) return notify("error", `Não foi possível salvar o módulo: ${result.error.message}`);
    setModules((current) => (editingModule ? current.map((item) => (item.id === result.data.id ? result.data : item)) : [...current, result.data]));
    // o módulo já está salvo; se só o link falhar, avisa sem perder o resto
    let slidesError = null;
    if (slides.available && slidesUrl !== (slides.urls[result.data.id] || "")) {
      slidesError = await saveModuleSlides(result.data.id, slidesUrl);
      if (!slidesError) setSlides((current) => ({ ...current, urls: { ...current.urls, [result.data.id]: slidesUrl } }));
    }
    const toMove = moduleEditing?.moveIds || null;
    setModuleEditing(null);
    if (toMove && !editingModule) {
      await moveIds(toMove, result.data.id, null, title);
      if (slidesError) notify("error", `Módulo criado, mas o link dos slides não foi salvo: ${slidesError.message}`);
      return;
    }
    if (slidesError) return notify("error", `Módulo salvo, mas o link dos slides não: ${slidesError.message}`);
    notify("success", editingModule ? "Módulo salvo." : `Módulo “${title}” criado. Marque as aulas e use “Mover para o módulo…”, ou arraste as aulas para dentro dele.`);
  };

  const moveModule = async (item, direction) => {
    const index = productModules.findIndex((entry) => entry.id === item.id);
    const target = index + direction;
    if (target < 0 || target >= productModules.length) return;
    const reordered = productModules.slice();
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    const updates = reordered.map((entry, i) => ({ id: entry.id, position: i + 1 })).filter(({ id, position }) => productModules.find((entry) => entry.id === id).position !== position);
    setBusyId(item.id);
    const results = await Promise.all(updates.map(({ id, position }) => supabase.from("product_modules").update({ position }).eq("id", id)));
    const failed = results.find((result) => result.error);
    if (failed) notify("error", `Erro ao reordenar o módulo: ${failed.error.message}`);
    else setModules((current) => current.map((entry) => updates.find(({ id }) => id === entry.id) ? { ...entry, position: updates.find(({ id }) => id === entry.id).position } : entry));
    setBusyId(null);
  };

  const removeModule = async (item) => {
    const inside = lessons.filter((lesson) => lesson.module_id === item.id).length;
    const extra = inside ? `\n\nAs ${inside} aula(s) dele NÃO são apagadas: ficam sem módulo.` : "";
    if (!window.confirm(`Excluir o módulo “${item.title}”?${extra}`)) return;
    setBusyId(item.id);
    const { error } = await supabase.from("product_modules").delete().eq("id", item.id);
    if (error) notify("error", `Erro ao excluir o módulo: ${error.message}`);
    else {
      setModules((current) => current.filter((entry) => entry.id !== item.id));
      setLinks((current) => current.map((link) => (link.module_id === item.id ? { ...link, module_id: null } : link)));
      notify("success", `Módulo “${item.title}” excluído.`);
    }
    setBusyId(null);
  };

  const candidates = useMemo(() => {
    if (!sharing) return [];
    const here = new Set(links.filter((link) => link.product_id === productId).map((link) => link.lesson_id));
    return allLessons
      .filter((lesson) => !here.has(lesson.id))
      .map((lesson) => ({ lesson, courses: coursesOf(lesson.id).map(titleOf) }))
      .filter((item) => item.courses.length > 0)
      .sort((a, b) => a.lesson.title.localeCompare(b.lesson.title, "pt-BR"));
  }, [sharing, links, allLessons, productId, coursesOf, titleOf]);

  return (
    <section className="admin-section">
      <div className="admin-section-head">
        <div>
          <span>ÁREA DE MEMBROS</span>
          <h2>Aulas por produto</h2>
        </div>
        <div className="adm-head-actions">
          {sharing && (
            <button type="button" className="admin-button adm-ghost" onClick={() => setReusing(true)} disabled={!productId}>Adicionar aula de outro curso</button>
          )}
          {modulesAvailable && (
            <button type="button" className="admin-button" onClick={() => setModuleEditing({})} disabled={!productId}>+ Novo módulo</button>
          )}
          <button type="button" className="admin-button" onClick={() => setEbookOpen(true)} disabled={!productId}>+ E-book (PDF)</button>
          <button type="button" className="admin-button primary" onClick={openNew} disabled={!productId}>+ Nova aula</button>
        </div>
      </div>

      <div className="adm-controls is-single">
        <label>
          Produto
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((item) => (
              <option key={item.id} value={item.id}>{item.title} ({countFor(item.id)} aula{countFor(item.id) === 1 ? "" : "s"})</option>
            ))}
          </select>
        </label>
      </div>

      <div className="adm-facts">
        <span><strong>{lessons.length}</strong> aula(s) cadastrada(s)</span>
        <span><strong>{publishedCount}</strong> publicada(s) — o aluno vê</span>
        <span><strong>{lessons.length - publishedCount}</strong> rascunho(s)</span>
        <Link to={`/admin/auditoria${productId ? `?produto=${productId}` : ""}`}>Abrir auditoria →</Link>
      </div>

      {!sharing && !loading && (
        <div className="admin-alert" role="status">
          Para usar a mesma aula em vários cursos, rode <strong>supabase/22_aulas_compartilhadas.sql</strong> no SQL Editor do Supabase.
        </div>
      )}

      {message && <div className={`admin-alert ${messageType === "error" ? "error" : ""}`} role="status">{message}</div>}

      {product?.ebook_file_path && (
        <div className="adm-ebook-card" role="group" aria-label="E-book do produto">
          <div>
            <strong>E-book do produto</strong>
            <span>{product.ebook_file_name || "arquivo.pdf"}</span>
            <small>O aluno que comprou baixa na página do curso.</small>
          </div>
          <div className="adm-ebook-actions">
            <button type="button" className="admin-button" onClick={() => setEbookOpen(true)}>Substituir</button>
            <button type="button" className="admin-button adm-ghost" onClick={removeEbook}>Remover</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="admin-empty">Carregando...</div>
      ) : lessons.length === 0 && productModules.length === 0 && product?.ebook_file_path ? (
        <p className="adm-hint">Este produto entrega só o e-book acima. Se quiser, também pode cadastrar aulas com “+ Nova aula”.</p>
      ) : lessons.length === 0 && productModules.length === 0 ? (
        <div className="admin-empty">
          Nenhuma aula cadastrada para {product ? `“${product.title}”` : "este produto"} ainda.
          <br />
          <button type="button" className="admin-button primary" style={{ marginTop: 14 }} onClick={openNew}>Cadastrar a primeira aula</button>
          <button type="button" className="admin-button" style={{ marginTop: 14, marginLeft: 8 }} onClick={() => setEbookOpen(true)}>Enviar um e-book (PDF)</button>
        </div>
      ) : (
        <>
        <div className="adm-bulk-toolbar">
          <label className="adm-check-row">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            Selecionar todas
          </label>
          <button type="button" className="adm-action" onClick={() => sortByTitleNumber()} disabled={busyId === "bulk"}>Ordenar pelo número do título</button>
          <small className="adm-hint">Marque aulas para mover de módulo ou de curso em lote. No computador, também dá para arrastar.</small>
        </div>
        <div className="adm-modules">
        {groups.map((group) => (
        <div
          className={`adm-module-group${dropMark && "moduleId" in dropMark && dropMark.moduleId === (group.module?.id || null) ? " is-drop" : ""}`}
          key={group.module?.id || "sem-modulo"}
          onDragOver={(event) => overGroup(event, group)}
          onDrop={(event) => dropOnGroup(event, group)}
        >
          {group.module ? (
            <div className="adm-module-head">
              <label className="adm-module-check" title="Selecionar as aulas deste módulo">
                <input type="checkbox" checked={group.lessons.length > 0 && group.lessons.every((item) => selected.has(item.id))} onChange={() => toggleGroup(group)} disabled={group.lessons.length === 0} aria-label={`Selecionar as aulas do módulo ${group.module.title}`} />
              </label>
              <div>
                <strong>{group.module.title}</strong>
                <small>{group.lessons.length} aula{group.lessons.length === 1 ? "" : "s"}{slides.urls[group.module.id] ? " · com slides" : ""}</small>
              </div>
              <div className="adm-module-actions">
                <div className="adm-lesson-move">
                  <button type="button" aria-label="Subir módulo" disabled={productModules[0]?.id === group.module.id || busyId === group.module.id} onClick={() => moveModule(group.module, -1)}>↑</button>
                  <button type="button" aria-label="Descer módulo" disabled={productModules[productModules.length - 1]?.id === group.module.id || busyId === group.module.id} onClick={() => moveModule(group.module, 1)}>↓</button>
                </div>
                <RowActions
                  label={`Ações do módulo ${group.module.title}`}
                  primary={{ label: slides.available ? "Nome e slides" : "Renomear", onClick: () => setModuleEditing(group.module) }}
                  items={[
                    { label: "Ordenar aulas pelo número do título", onClick: () => sortByTitleNumber(group.module.id) },
                    { label: "Excluir módulo", danger: true, disabled: busyId === group.module.id, onClick: () => removeModule(group.module) },
                  ]}
                />
              </div>
            </div>
          ) : (
            modulesAvailable && productModules.length > 0 && (
              <div className="adm-module-head is-loose">
                <label className="adm-module-check" title="Selecionar as aulas sem módulo">
                  <input type="checkbox" checked={group.lessons.length > 0 && group.lessons.every((item) => selected.has(item.id))} onChange={() => toggleGroup(group)} disabled={group.lessons.length === 0} aria-label="Selecionar as aulas sem módulo" />
                </label>
                <div>
                  <strong>Aulas sem módulo</strong>
                  <small>Aparecem no topo do menu do aluno. Escolha um módulo ao editar a aula.</small>
                </div>
              </div>
            )
          )}
          {group.lessons.length === 0 && <p className="adm-hint adm-module-empty">Nenhuma aula neste módulo. Edite uma aula e escolha este módulo.</p>}
          <ol className="adm-lesson-list" aria-label={group.module ? `Aulas do módulo ${group.module.title}` : `Aulas de ${product?.title || "produto"}`}>
          {group.lessons.map((lesson, index) => {
            const id = youtubeId(lesson.video_url);
            const isPdf = lesson.content_type === "pdf";
            const mux = !isPdf && isMux(lesson);
            const published = lesson.status === "published";
            const job = uploadOf(lesson.id);
            const waiting = mux && ["uploading", "processing"].includes(lesson.mux_status);
            const sending = job ? (job.status === "queued" ? "Na fila de envio" : `Enviando ${job.progress}%`) : "";
            const courses = coursesOf(lesson.id);
            const others = courses.filter((courseId) => courseId !== productId);
            return (
              <li
                key={lesson.id}
                className={`adm-lesson ${published ? "" : "is-draft"}${selected.has(lesson.id) ? " is-selected" : ""}${dragIds.includes(lesson.id) ? " is-dragging" : ""}${dropMark?.lessonId === lesson.id ? (dropMark.after ? " is-drop-after" : " is-drop-before") : ""}`}
                draggable={busyId !== "bulk"}
                onDragStart={(event) => startDrag(event, lesson)}
                onDragEnd={endDrag}
                onDragOver={(event) => overLesson(event, lesson)}
                onDrop={(event) => dropOnLesson(event, lesson, group)}
              >
                <div className="adm-lesson-order">
                  <input
                    type="checkbox"
                    className="adm-lesson-check"
                    checked={selected.has(lesson.id)}
                    onChange={() => toggleSelected(lesson.id)}
                    aria-label={`Selecionar a aula ${lesson.title}`}
                  />
                  <span aria-label={`Ordem ${lesson.position}`}>{lesson.position}</span>
                  <div className="adm-lesson-move">
                    <button type="button" aria-label="Subir aula" disabled={index === 0 || busyId === lesson.id} onClick={() => move(lesson, -1)}>↑</button>
                    <button type="button" aria-label="Descer aula" disabled={index === group.lessons.length - 1 || busyId === lesson.id} onClick={() => move(lesson, 1)}>↓</button>
                  </div>
                </div>

                <div className={`adm-lesson-thumb ${mux ? "is-mux" : ""}`}>
                  {job ? (
                    <span>{job.status === "queued" ? "Na fila" : `${job.progress}%`}</span>
                  ) : isPdf ? (
                    <span>PDF</span>
                  ) : mux ? (
                    <span>{lesson.mux_status === "uploading" ? "Sem vídeo" : waiting ? "Processando…" : lesson.mux_status === "errored" ? "Erro" : "Mux"}</span>
                  ) : id ? (
                    <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" />
                  ) : (
                    <span>Sem miniatura</span>
                  )}
                </div>

                <div className="adm-lesson-info">
                  <strong>{lesson.title}</strong>
                  {lesson.description && <p>{lesson.description}</p>}
                  {modulesAvailable && productModules.length > 0 && (
                    <label className="adm-inline-module">
                      Módulo
                      <select value={lesson.module_id || ""} onChange={(event) => moveIds([lesson.id], event.target.value || null)} disabled={busyId === "bulk"}>
                        <option value="">Sem módulo</option>
                        {productModules.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                      </select>
                    </label>
                  )}
                  <small>
                    {lesson.duration || "Sem duração"} ·{" "}
                    {job ? (
                      <span className="adm-provider-tag is-uploading">{sending}{job.isNew && job.publish ? " · publica ao terminar" : ""}</span>
                    ) : isPdf ? (lesson.attachment_file_name ? `PDF: ${lesson.attachment_file_name}` : "PDF sem arquivo") : mux ? (
                      <span className={`adm-provider-tag is-${lesson.mux_status || "none"}`}>{muxStatusLabels[lesson.mux_status] || "Mux"}</span>
                    ) : id ? "Vídeo do YouTube" : "Link fora do padrão do YouTube"}
                  </small>
                  {(lesson.topics || []).length > 0 && <small className="adm-shared-tag" style={{ background: "#eef6ee", color: "#1d5b32" }}>Ensina: {lesson.topics.join(" · ")}</small>}
                  {lesson.available_in_hold && <small className="adm-shared-tag" style={{ background: "#fff0f2", color: "#a60d25" }}>Amostra da garantia (7 dias)</small>}
                  {others.length > 0 && (
                    <small className="adm-shared-tag" title="Esta aula é uma só: editar ou tirar do ar vale para todos os cursos">
                      Também em: {others.map(titleOf).join(", ")}
                    </small>
                  )}
                </div>

                <div className="adm-lesson-status">
                  {lesson.is_live && (
                    <span className="adm-live-badge" title={isLiveFresh(lesson) ? "Aparece como ao vivo para os alunos" : "Marcada, mas já passou de 6h: os alunos não veem mais o aviso"}>
                      <i /> AO VIVO{!isLiveFresh(lesson) && " (expirou)"}
                    </span>
                  )}
                  <span className={`status-badge ${lesson.status}`}>{statusLabels[lesson.status] || lesson.status}</span>
                </div>

                <div className="adm-lesson-actions">
                  <RowActions
                    label={`Ações da aula ${lesson.title}`}
                    primary={{ label: "Editar", onClick: () => openEdit(lesson) }}
                    items={[
                      { label: published ? "Tirar do ar" : "Publicar", disabled: busyId === lesson.id, onClick: () => toggleStatus(lesson) },
                      { label: lesson.is_live ? "Encerrar ao vivo" : "Marcar como ao vivo agora", hidden: !published, disabled: busyId === lesson.id, onClick: () => toggleLive(lesson) },
                      { label: "Atualizar status do vídeo", hidden: !(mux && (waiting || lesson.mux_status === "errored")), onClick: () => syncMuxLesson(lesson) },
                      { label: "Ver como aluno", to: `/admin/area-de-membros?produto=${productId}&aula=${lesson.id}` },
                      { label: "Tirar só deste curso", hidden: !(sharing && courses.length > 1), disabled: busyId === lesson.id, onClick: () => unlinkLesson(lesson) },
                      { label: courses.length > 1 ? "Excluir de todos os cursos" : "Excluir aula", danger: true, disabled: busyId === lesson.id, onClick: () => removeLesson(lesson) },
                    ]}
                  />
                </div>
              </li>
            );
          })}
          </ol>
        </div>
        ))}
        </div>
        </>
      )}

      {selected.size > 0 && (
        <div className="adm-bulkbar" role="region" aria-label="Ações em lote">
          <strong>{selected.size} {selected.size === 1 ? "aula selecionada" : "aulas selecionadas"}</strong>
          {modulesAvailable && (
            <select
              value=""
              aria-label="Mover as aulas selecionadas para um módulo"
              disabled={busyId === "bulk"}
              onChange={(event) => {
                const value = event.target.value;
                if (!value) return;
                if (value === "__new") setModuleEditing({ moveIds: [...selected] });
                else moveIds([...selected], value === "__none" ? null : value);
              }}
            >
              <option value="">Mover para o módulo…</option>
              <option value="__none">Sem módulo</option>
              {productModules.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              <option value="__new">+ Novo módulo com estas aulas…</option>
            </select>
          )}
          {sharing && <button type="button" className="admin-button" onClick={() => setCourseDialog(true)} disabled={busyId === "bulk"}>Adicionar a outros cursos…</button>}
          <button type="button" className="admin-button" onClick={() => bulkStatus("published")} disabled={busyId === "bulk"}>Publicar</button>
          <button type="button" className="admin-button" onClick={() => bulkStatus("draft")} disabled={busyId === "bulk"}>Tirar do ar</button>
          <button type="button" className="admin-button adm-ghost" onClick={() => setSelected(new Set())}>Limpar seleção</button>
        </div>
      )}

      {editing && (
        <LessonDialog
          key={editing.id || "new"}
          lesson={editing}
          holdAvailable={holdAvailable}
          modulesAvailable={modulesAvailable}
          productModules={productModules}
          products={products}
          sharing={sharing}
          currentProductId={productId}
          saving={saving}
          phase={phase}
          sendingVideo={Boolean(editing.id && uploadOf(editing.id))}
          error={dialogError}
          onSave={saveLesson}
          onClose={() => setEditing(null)}
        />
      )}

      {ebookOpen && product && (
        <EbookDialog
          product={product}
          onClose={() => setEbookOpen(false)}
          onSaved={(text) => {
            setEbookOpen(false);
            notify("success", text);
            load();
          }}
        />
      )}
      {courseDialog && (
        <BulkCourseDialog
          courses={products.filter((item) => item.id !== productId)}
          count={selected.size}
          saving={saving}
          onConfirm={bulkAddToCourses}
          onClose={() => setCourseDialog(false)}
        />
      )}
      {moduleEditing && <ModuleDialog key={moduleEditing.id || "novo"} module={moduleEditing.id ? moduleEditing : null} slidesUrl={slides.urls[moduleEditing.id]} slidesAvailable={slides.available} saving={saving} onSave={saveModule} onClose={() => setModuleEditing(null)} />}
      {reusing && <ReuseDialog product={product} candidates={candidates} saving={saving} onAdd={addExisting} onClose={() => setReusing(false)} />}
    </section>
  );
}
