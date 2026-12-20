import { useEffect, useRef, useState } from "react";
import { bankRowFromBlock, skipReason } from "../../../services/bankModel";
import { fetchFormProducts, isQuestion } from "../../../services/forms";
import { blockFromRows } from "../../../services/formBlocks";
import { saveBankQuestions } from "../../../services/questionBank";
import { supabase } from "../../../services/supabase";
import BankDialog from "./BankDialog";
import CoursePicker from "./CoursePicker";

// Copiar perguntas de uma prova para o banco.
export default function CopyDialog({ products, copiedIds, onSaved, onClose }) {
  const [forms, setForms] = useState([]);
  const [formId, setFormId] = useState("");
  const [items, setItems] = useState([]);
  const [picked, setPicked] = useState([]);
  const [productIds, setProductIds] = useState([]);
  const [topic, setTopic] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const request = useRef("");

  useEffect(() => {
    supabase.from("forms").select("id,title,product_id").order("created_at", { ascending: false })
      .then(({ data, error: listError }) => (listError ? setError(listError.message) : setForms(data || [])));
  }, []);

  const choose = async (id) => {
    setFormId(id);
    setItems([]);
    setPicked([]);
    setError("");
    setLoading(false);
    request.current = id;
    if (!id) return;
    setLoading(true);
    const { data: rows, error: rowsError } = await supabase.from("form_blocks").select("*").eq("form_id", id).order("position");
    const questions = (rows || []).filter((row) => isQuestion(row.type));
    const ids = questions.map((row) => row.id);
    const { data: keys, error: keysError } = ids.length
      ? await supabase.from("form_block_keys").select("*").in("block_id", ids)
      : { data: [] };
    const courses = await fetchFormProducts(forms.filter((form) => form.id === id));
    if (request.current !== id) return; // trocou de prova enquanto carregava
    setLoading(false);
    if (rowsError || keysError) return setError((rowsError || keysError).message);
    // sem saber os cursos da prova, copiar deixaria as questões liberadas para todos
    if (!courses.ready) return setError("Não consegui ler os cursos desta prova. Escolha a prova de novo.");
    const byBlock = Object.fromEntries((keys || []).map((key) => [key.block_id, key]));
    const list = questions.map((row) => {
      const block = blockFromRows(row, byBlock[row.id]);
      const reason = copiedIds.has(row.id) ? "Já está no banco" : skipReason(block);
      return { id: row.id, block, reason };
    });
    setItems(list);
    setPicked(list.filter((item) => !item.reason).map((item) => item.id));
    setProductIds(courses.byForm[id] || []);
  };

  const toggle = (id) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const chosen = items.filter((item) => picked.includes(item.id));
  const needsTopic = chosen.some((item) => !item.block.topic.trim());

  const submit = async () => {
    if (needsTopic && !topic.trim()) return setError("Há questões sem tema: escreva o tema para elas.");
    setSaving(true);
    setError("");
    try {
      const rows = chosen.map((item) => ({
        ...bankRowFromBlock({ ...item.block, topic: item.block.topic.trim() || topic.trim() }),
        source_block_id: item.id,
      }));
      const { added, skipped } = await saveBankQuestions(rows, productIds);
      onSaved(`${added} ${added === 1 ? "questão copiada" : "questões copiadas"}.${skipped ? ` ${skipped} já estavam no banco.` : ""}`);
    } catch (saveError) {
      setError(saveError.message || "Não foi possível copiar.");
      setSaving(false);
    }
  };

  return (
    <BankDialog
      title="Copiar de uma prova"
      busy={saving}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="fa-btn is-ghost" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="button" className="fa-btn" onClick={submit} disabled={saving || !chosen.length}>
            {saving ? "Copiando..." : `Copiar ${chosen.length || ""} ${chosen.length === 1 ? "questão" : "questões"}`}
          </button>
        </>
      )}
    >
      {error && <div className="fa-alert is-error" role="alert">{error}</div>}
      <label className="fa-field">
        <span>Prova</span>
        <select className="fa-input" value={formId} onChange={(event) => choose(event.target.value)}>
          <option value="">Escolha…</option>
          {forms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
        </select>
      </label>

      {loading && <p className="fa-help">Carregando as perguntas…</p>}

      {formId && !loading && items.length === 0 && !error && <p className="fa-help">Esta prova não tem perguntas.</p>}

      {items.length > 0 && (
        <>
          <div className="fa-alert is-info">O aluno vai ver o gabarito destas questões no treino.</div>
          <ul className="qb-pick">
            {items.map((item) => (
              <li key={item.id} className={item.reason ? "is-off" : ""}>
                <label className="fa-check">
                  <input type="checkbox" checked={picked.includes(item.id)} disabled={Boolean(item.reason)} onChange={() => toggle(item.id)} />
                  <span>
                    {item.block.title}
                    <small>{[item.block.topic || "sem tema", item.reason].filter(Boolean).join(" · ")}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {needsTopic && (
            <label className="fa-field">
              <span>Tema para as que estão sem tema</span>
              <input className="fa-input" list="fa-topics" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Ex.: Trauma" />
            </label>
          )}
          <CoursePicker products={products} value={productIds} onChange={setProductIds} />
        </>
      )}
    </BankDialog>
  );
}
