import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import RowActions from "../../components/admin/RowActions";
import { formatReviewed, groupTopics, isUnwritten, searchKey } from "../../services/studyText";
import { deleteStudyTopic, loadStudyTopic, loadStudyTopics, setStudyStatus } from "../../services/studyTopics";
import "../../styles/forms-admin.css";
import "../../styles/question-bank.css";

export default function StudyTopicsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [rows, setRows] = useState([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState(location.state?.message ? { type: "success", text: location.state.message } : null);

  const load = useCallback(async () => {
    try {
      const result = await loadStudyTopics();
      setReady(result.ready);
      setRows(result.rows);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      setMessage({ type: "error", text: error.message || "Não foi possível carregar os temas." });
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => {
    const term = searchKey(query);
    return groupTopics(rows.filter((row) => !term || searchKey(`${row.title} ${row.category}`).includes(term)));
  }, [rows, query]);

  const run = async (action, done) => {
    try {
      await action();
      setMessage({ type: "success", text: done });
      load();
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    }
  };

  const toggle = (row) => {
    if (row.status === "published") return run(() => setStudyStatus(row.id, "draft"), "O tema saiu da área do aluno e voltou a rascunho.");
    if (!window.confirm(`Publicar "${row.title}"? Os alunos com curso ativo passam a ver o texto.`)) return undefined;
    return run(async () => {
      const topic = await loadStudyTopic(row.id);
      if (isUnwritten(topic?.body)) throw new Error("O tema ainda está sem texto. Escreva antes de publicar.");
      await setStudyStatus(row.id, "published");
    }, "Tema publicado.");
  };

  const remove = (row) => {
    if (!window.confirm(`Apagar o tema "${row.title}"? O texto é perdido e não dá para desfazer.`)) return;
    run(() => deleteStudyTopic(row.id), "Tema apagado.");
  };

  return (
    <section className="admin-section fa qb">
      <div className="fa-top">
        <div>
          <h2>Estudos Guiados</h2>
          <p className="fa-sub">Temas de estudo da área do aluno. Só os publicados aparecem, para quem tem um curso ativo.</p>
        </div>
        {ready && (
          <div className="fa-top-actions">
            <Link className="fa-btn" to="/admin/estudos-guiados/novo">+ Novo tema</Link>
          </div>
        )}
      </div>

      {message && <div className={`fa-alert is-${message.type}`} role="status">{message.text}</div>}
      {!ready && <div className="fa-alert is-info">Falta ativar os Estudos Guiados: rode o arquivo supabase/69_estudos_guiados.sql no Supabase.</div>}

      {ready && rows.length > 0 && (
        <div className="fa-toolbar">
          <input className="fa-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar tema…" aria-label="Buscar tema" />
        </div>
      )}

      {loading ? (
        <div className="admin-empty">Carregando...</div>
      ) : !ready || (failed && rows.length === 0) ? null : groups.length === 0 ? (
        <div className="admin-empty">{rows.length === 0 ? "Nenhum tema ainda. Crie o primeiro." : "Nada encontrado com essa busca."}</div>
      ) : (
        groups.map((group) => (
          <div key={group.key}>
            <h3 className="qb-group">{group.name}</h3>
            <ul className="qb-list">
              {group.topics.map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.title}</strong>
                    <small>{row.reviewed_on ? `Revisado em ${formatReviewed(row.reviewed_on)}` : "Sem data de revisão"}</small>
                    <span className={`fa-pill is-${row.status === "published" ? "published" : "draft"}`}>{row.status === "published" ? "Publicado" : "Rascunho"}</span>
                  </div>
                  <RowActions
                    label={`Ações de ${row.title}`}
                    primary={{ label: "Editar", onClick: () => navigate(`/admin/estudos-guiados/${row.id}`) }}
                    items={[
                      { label: row.status === "published" ? "Voltar a rascunho" : "Publicar", onClick: () => toggle(row) },
                      { label: "Apagar", danger: true, onClick: () => remove(row) },
                    ]}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
