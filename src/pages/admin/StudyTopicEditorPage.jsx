import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import StudyText from "../../components/study/StudyText";
import { topicKey } from "../../services/bankModel";
import { loadBank } from "../../services/questionBank";
import { STUDY_CATEGORIES, STUDY_TEMPLATE, isUnwritten, parseStudyText } from "../../services/studyText";
import { loadStudyTopic, saveStudyTopic } from "../../services/studyTopics";
import "../../styles/forms-admin.css";
import "../../styles/study-admin.css";

const FIELDS = ["title", "category", "body", "practice_topic", "reviewed_on"];
const EMPTY = { title: "", category: STUDY_CATEGORIES[0], body: STUDY_TEMPLATE, practice_topic: "", reviewed_on: "", status: "draft" };

const toForm = (row) => ({ ...EMPTY, ...row, practice_topic: row.practice_topic || "", reviewed_on: row.reviewed_on || "" });
const snapshot = (form) => JSON.stringify(FIELDS.map((field) => form[field]));
const withBackup = (base, backup) => ({ ...base, ...Object.fromEntries(FIELDS.map((field) => [field, backup[field] ?? base[field]])) });

// O texto é longo: uma cópia fica no aparelho até salvar, para não se perder ao trocar de tela.
const backupKey = (id) => `estudo-nao-salvo-${id || "novo"}`;
const readBackup = (id) => {
  try {
    return JSON.parse(localStorage.getItem(backupKey(id)));
  } catch {
    return null;
  }
};
const writeBackup = (id, value) => {
  try {
    if (value) localStorage.setItem(backupKey(id), JSON.stringify(value));
    else localStorage.removeItem(backupKey(id));
  } catch { /* sem espaço ou navegação privada: segue sem a cópia */ }
};

export default function StudyTopicEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [bankTopics, setBankTopics] = useState([]);
  const [tab, setTab] = useState("write");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState(false);
  const [stale, setStale] = useState(null); // cópia não salva feita antes da última versão salva
  const saved = useRef(null);
  const savedForm = useRef(null);

  useEffect(() => {
    let alive = true;
    setForm(null);
    setError("");
    const start = (row) => {
      if (!alive) return;
      const base = toForm(row);
      savedForm.current = base;
      saved.current = snapshot(base);
      const backup = readBackup(id);
      const differs = Boolean(backup) && snapshot(toForm(backup)) !== saved.current;
      // o tema foi salvo depois da cópia (em outro aparelho, por exemplo): quem decide é o administrador
      const older = differs && backup.updated_at !== base.updated_at;
      setStale(older ? backup : null);
      setRecovered(differs && !older);
      setForm(differs && !older ? withBackup(base, backup) : base);
    };
    if (!id) start(EMPTY);
    else {
      loadStudyTopic(id)
        .then((row) => {
          if (row) start(row);
          else if (alive) setError("Este tema não existe mais.");
        })
        .catch((loadError) => alive && setError(loadError.message || "Não foi possível abrir o tema."));
    }
    return () => { alive = false; };
  }, [id]);

  useEffect(() => {
    loadBank()
      .then(({ rows }) => {
        const map = new Map(rows.map((row) => [topicKey(row.topic), row.topic.trim()]));
        setBankTopics([...map.values()].sort((a, b) => a.localeCompare(b, "pt-BR")));
      })
      .catch(() => {});
  }, []);

  const dirty = Boolean(form) && snapshot(form) !== saved.current;

  useEffect(() => {
    if (!form) return undefined;
    if (stale && !dirty) return undefined; // mantém a cópia antiga até ser escolhida ou descartada
    writeBackup(id, dirty ? form : null);
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [form, dirty, id, stale]);

  const blocks = useMemo(() => (tab === "preview" ? parseStudyText(form?.body) : []), [tab, form?.body]);

  const change = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const discard = () => {
    writeBackup(id, null);
    setRecovered(false);
    setForm(savedForm.current);
  };

  const restoreStale = () => {
    setForm(withBackup(savedForm.current, stale));
    setStale(null);
    setRecovered(true);
  };

  const dropStale = () => {
    writeBackup(id, null);
    setStale(null);
  };

  const save = async (status) => {
    setError("");
    if (!form.title.trim()) return setError("Dê um título ao tema.");
    if (!form.category.trim()) return setError("Escolha a categoria.");
    if (status === "published") {
      if (isUnwritten(form.body)) return setError("O tema ainda está sem texto. Escreva antes de publicar.");
      if (form.status !== "published" && !window.confirm("Publicar? Os alunos com curso ativo passam a ver o texto.")) return undefined;
    }
    setBusy(true);
    try {
      await saveStudyTopic(id, {
        title: form.title.trim(),
        category: form.category.trim(),
        body: form.body,
        practice_topic: form.practice_topic.trim() || null,
        reviewed_on: form.reviewed_on || null,
        status,
      });
      writeBackup(id, null);
      const text = status === "published" ? "Tema publicado." : "Rascunho salvo. O aluno não vê.";
      navigate("/admin/estudos-guiados", { state: { message: text } });
    } catch (saveError) {
      setError(saveError.message || "Não foi possível salvar.");
      setBusy(false);
    }
    return undefined;
  };

  if (!form) {
    return (
      <section className="admin-section fa">
        {error ? <><div className="fa-alert is-error" role="alert">{error}</div><Link className="fa-btn is-ghost" to="/admin/estudos-guiados">Voltar</Link></> : <div className="admin-empty">Carregando...</div>}
      </section>
    );
  }

  const published = form.status === "published";

  return (
    <section className="admin-section fa se">
      <div className="fa-top">
        <div>
          <h2>{id ? "Editar tema" : "Novo tema"}</h2>
          <p className="fa-sub">{published ? "Publicado: ao salvar, o aluno vê a versão nova." : "Rascunho: o aluno ainda não vê."}</p>
        </div>
        <div className="fa-top-actions">
          <Link className="fa-btn is-ghost" to="/admin/estudos-guiados">Voltar</Link>
        </div>
      </div>

      {recovered && (
        <div className="fa-alert is-info" role="status">
          Recuperamos o que você tinha escrito e não salvou. <button type="button" className="se-link" onClick={discard}>Descartar e ver o que está salvo</button>
        </div>
      )}

      {stale && (
        <div className="fa-alert is-info" role="status">
          Há um texto não salvo neste aparelho, escrito antes da última versão salva. Abaixo está a versão salva.{" "}
          <button type="button" className="se-link" onClick={restoreStale}>Trazer o texto não salvo</button>{" · "}
          <button type="button" className="se-link" onClick={dropStale}>Descartar</button>
        </div>
      )}

      <fieldset className="se-fields" disabled={busy}>
        <label className="fa-field se-title">
          <span>Título</span>
          <input className="fa-input" value={form.title} onChange={change("title")} placeholder="Ex.: OVACE no adulto" />
        </label>
        <label className="fa-field">
          <span>Categoria</span>
          <input className="fa-input" list="se-categories" value={form.category} onChange={change("category")} />
          <datalist id="se-categories">{STUDY_CATEGORIES.map((name) => <option key={name} value={name} />)}</datalist>
        </label>
        <label className="fa-field">
          <span>Tema do treino (opcional)</span>
          <input className="fa-input" list="se-bank" value={form.practice_topic} onChange={change("practice_topic")} />
          <datalist id="se-bank">{bankTopics.map((name) => <option key={name} value={name} />)}</datalist>
          <small>Igual ao tema no banco de questões.</small>
        </label>
        <label className="fa-field">
          <span>Revisado em</span>
          <input className="fa-input" type="date" value={form.reviewed_on} onChange={change("reviewed_on")} />
        </label>
      </fieldset>

      <div className="se-tabs" role="group" aria-label="Texto do tema">
        <button type="button" aria-pressed={tab === "write"} onClick={() => setTab("write")}>Escrever</button>
        <button type="button" aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>Ver como o aluno</button>
      </div>

      {tab === "write" ? (
        <>
          <textarea className="fa-input se-body" value={form.body} onChange={change("body")} aria-label="Texto do tema" spellCheck="true" readOnly={busy} />
          <p className="se-help">
            <code>## Título</code> abre uma parte (entra no índice). <code>### Subtítulo</code>, <code>- item</code>, <code>1. passo</code>, <code>**negrito**</code>, <code>&gt; destaque</code>, <code>![legenda](/caminho-da-imagem)</code>. Tabela: <code>| coluna | coluna |</code> e, na linha de baixo, <code>|---|---|</code>.
          </p>
        </>
      ) : (
        <div className="se-preview">{blocks.length ? <StudyText blocks={blocks} idPrefix="previa-" /> : <p>Sem texto ainda.</p>}</div>
      )}

      {error && <div className="fa-alert is-error" role="alert">{error}</div>}

      <div className="se-actions">
        <button type="button" className="fa-btn" disabled={busy} onClick={() => save("published")}>{published ? "Salvar" : "Publicar"}</button>
        <button type="button" className="fa-btn is-ghost" disabled={busy} onClick={() => save("draft")}>{published ? "Salvar como rascunho" : "Salvar rascunho"}</button>
      </div>
    </section>
  );
}
