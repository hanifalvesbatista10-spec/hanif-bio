import { useCallback, useEffect, useMemo, useState } from "react";
import CopyDialog from "../../components/admin/bank/CopyDialog";
import ImportDialog from "../../components/admin/bank/ImportDialog";
import QuestionDialog from "../../components/admin/bank/QuestionDialog";
import RowActions from "../../components/admin/RowActions";
import { topicKey } from "../../services/bankModel";
import { blockLabel } from "../../services/forms";
import { deleteBankQuestion, loadBank, setBankActive } from "../../services/questionBank";
import { supabase } from "../../services/supabase";
import "../../styles/forms-admin.css";
import "../../styles/question-bank.css";

const PAGE = 50;

export default function QuestionBankPage() {
  const [rows, setRows] = useState([]);
  const [products, setProducts] = useState([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const [course, setCourse] = useState("");
  const [shownCount, setShownCount] = useState(PAGE);
  const [dialog, setDialog] = useState(null); // { kind: "question" | "import" | "copy", row? }

  const notify = (type, text) => setMessage({ type, text });

  const load = useCallback(async () => {
    try {
      const [bank, { data: productRows }] = await Promise.all([
        loadBank(),
        supabase.from("products").select("id,title").order("title"),
      ]);
      setReady(bank.ready);
      setRows(bank.rows);
      setProducts(productRows || []);
    } catch (error) {
      notify("error", error.message || "Não foi possível carregar o banco.");
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const topics = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      const key = topicKey(row.topic);
      const entry = map.get(key) || { key, name: row.topic.trim(), total: 0 };
      entry.total += 1;
      map.set(key, entry);
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [rows]);

  const shown = useMemo(() => {
    const term = topicKey(query);
    return rows.filter((row) =>
      (!topic || topicKey(row.topic) === topic)
      && (!course || row.product_ids.includes(course))
      && (!term || topicKey(`${row.title} ${row.topic} ${row.subtopic || ""}`).includes(term)));
  }, [rows, query, topic, course]);

  useEffect(() => { setShownCount(PAGE); }, [query, topic, course]);

  const productName = useMemo(() => Object.fromEntries(products.map((product) => [product.id, product.title])), [products]);
  const copiedIds = useMemo(() => new Set(rows.map((row) => row.source_block_id).filter(Boolean)), [rows]);

  const toggleActive = async (row) => {
    try {
      await setBankActive(row.id, !row.active);
      notify("success", row.active ? "Questão desativada: saiu do sorteio." : "Questão ativada.");
      load();
    } catch (error) {
      notify("error", error.message);
    }
  };

  const remove = async (row) => {
    if (!window.confirm("Apagar esta questão do banco? Ela some também dos treinos. Não dá para desfazer.")) return;
    try {
      await deleteBankQuestion(row.id);
      notify("success", "Questão apagada.");
      load();
    } catch (error) {
      notify("error", error.message);
    }
  };

  const saved = (text, options) => {
    if (!options?.keepOpen) setDialog(null);
    notify("success", text);
    load();
  };

  return (
    <section className="admin-section fa qb">
      <div className="fa-top">
        <div>
          <h2>Banco de questões</h2>
          <p className="fa-sub">Questões do modo treino. O aluno vê o gabarito e o comentário logo depois de responder.</p>
        </div>
        {ready && (
          <div className="fa-top-actions">
            <button className="fa-btn is-ghost" type="button" onClick={() => setDialog({ kind: "copy" })}>Copiar de uma prova</button>
            <button className="fa-btn is-ghost" type="button" onClick={() => setDialog({ kind: "import" })}>Importar várias</button>
            <button className="fa-btn" type="button" onClick={() => setDialog({ kind: "question" })}>+ Nova questão</button>
          </div>
        )}
      </div>

      {message && <div className={`fa-alert is-${message.type}`} role="status">{message.text}</div>}
      {!ready && <div className="fa-alert is-info">Falta ativar o banco de questões: rode o arquivo supabase/68_banco_de_questoes.sql no Supabase.</div>}

      <datalist id="fa-topics">{topics.map((item) => <option key={item.key} value={item.name} />)}</datalist>
      <datalist id="fa-subtopics">{[...new Set(rows.map((row) => row.subtopic).filter(Boolean))].map((name) => <option key={name} value={name} />)}</datalist>

      {ready && (
        <div className="fa-toolbar">
          <select className="fa-input" value={topic} onChange={(event) => setTopic(event.target.value)} aria-label="Filtrar por tema">
            <option value="">Todos os temas ({rows.length})</option>
            {topics.map((item) => <option key={item.key} value={item.key}>{item.name} ({item.total})</option>)}
          </select>
          <select className="fa-input" value={course} onChange={(event) => setCourse(event.target.value)} aria-label="Filtrar por curso">
            <option value="">Todos os cursos</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.title}</option>)}
          </select>
          <input className="fa-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar no enunciado…" aria-label="Buscar" />
        </div>
      )}

      {loading ? (
        <div className="admin-empty">Carregando...</div>
      ) : !ready ? null : shown.length === 0 ? (
        <div className="admin-empty">{rows.length === 0 ? "O banco está vazio. Crie uma questão, importe várias ou copie de uma prova." : "Nada encontrado com esse filtro."}</div>
      ) : (
        <ul className="qb-list">
          {shown.slice(0, shownCount).map((row) => (
            <li key={row.id} className={row.active ? "" : "is-off"}>
              <div>
                <strong>{row.title}</strong>
                <small>
                  {[row.topic, row.subtopic, blockLabel(row.type),
                    row.product_ids.length ? row.product_ids.map((id) => productName[id] || "curso").join(", ") : "Todos os alunos",
                  ].filter(Boolean).join(" · ")}
                </small>
                {!row.active && <span className="fa-pill">Desativada</span>}
              </div>
              <RowActions
                label={`Ações de ${row.title}`}
                primary={{ label: "Editar", onClick: () => setDialog({ kind: "question", row }) }}
                items={[
                  { label: row.active ? "Desativar" : "Ativar", onClick: () => toggleActive(row) },
                  { label: "Apagar", danger: true, onClick: () => remove(row) },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {shown.length > shownCount && (
        <button type="button" className="fa-btn is-ghost qb-more" onClick={() => setShownCount((count) => count + PAGE)}>Mostrar mais ({shown.length - shownCount})</button>
      )}

      {dialog?.kind === "question" && <QuestionDialog row={dialog.row || null} products={products} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog?.kind === "import" && <ImportDialog products={products} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog?.kind === "copy" && <CopyDialog products={products} copiedIds={copiedIds} onSaved={saved} onClose={() => setDialog(null)} />}
    </section>
  );
}
