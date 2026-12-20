import { useState } from "react";
import { bankProblem, bankRowFromBlock, mergedQuestions } from "../../../services/bankModel";
import { AI_PROMPT, isQuestion } from "../../../services/forms";
import { parseImport } from "../../../services/formsImport";
import { saveBankQuestions } from "../../../services/questionBank";
import BankDialog from "./BankDialog";
import CoursePicker from "./CoursePicker";

// Importar várias de uma vez, no mesmo formato de texto das provas.
export default function ImportDialog({ products, onSaved, onClose }) {
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
  const [productIds, setProductIds] = useState([]);
  const [rejected, setRejected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      setError("");
      setDone("Instruções copiadas. Cole na IA e troque os trechos entre colchetes.");
    } catch {
      window.prompt("Copie o texto:", AI_PROMPT);
    }
  };

  // fechar sem querer não pode jogar fora um texto colado
  const close = () => {
    if (!text.trim() || window.confirm("Fechar sem importar o texto colado?")) onClose();
  };

  const submit = async () => {
    setError("");
    setDone("");
    setRejected([]);
    if (mergedQuestions(text)) return setError("Há mais de uma questão no mesmo bloco. Separe cada uma com uma linha só com ---");
    let blocks;
    try {
      blocks = parseImport(text).blocks.filter((block) => isQuestion(block.type));
    } catch (parseError) {
      return setError(parseError.message);
    }
    const ready = [];
    const refused = [];
    blocks.forEach((block) => {
      const withTopic = { ...block, topic: block.topic.trim() || topic.trim() };
      const problem = bankProblem(withTopic);
      if (problem) refused.push({ title: block.title, problem });
      else ready.push(bankRowFromBlock(withTopic));
    });
    if (!ready.length) {
      setRejected(refused);
      return setError("Nenhuma questão pôde ser importada. Veja os motivos abaixo.");
    }
    setSaving(true);
    try {
      const { added } = await saveBankQuestions(ready, productIds);
      const message = `${added} ${added === 1 ? "questão importada" : "questões importadas"}.`;
      if (!refused.length) return onSaved(message);
      // as recusadas ficam à vista; o texto é limpo para não importar as boas de novo
      setText("");
      setRejected(refused);
      setDone(`${message} ${refused.length} ficaram de fora:`);
      onSaved(message, { keepOpen: true });
    } catch (saveError) {
      setError(saveError.message || "Não foi possível importar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BankDialog
      title="Importar questões"
      busy={saving}
      onClose={close}
      footer={(
        <>
          <button type="button" className="fa-btn is-ghost" onClick={close} disabled={saving}>Fechar</button>
          <button type="button" className="fa-btn" onClick={submit} disabled={saving || !text.trim()}>{saving ? "Importando..." : "Importar"}</button>
        </>
      )}
    >
      {error && <div className="fa-alert is-error" role="alert">{error}</div>}
      {done && <div className="fa-alert is-success" role="status">{done}</div>}
      {rejected.length > 0 && (
        <ul className="qb-rejected">
          {rejected.map((item, index) => <li key={index}><strong>{item.problem}</strong> {item.title.slice(0, 90)}</li>)}
        </ul>
      )}
      <button type="button" className="fa-link-btn" onClick={copyPrompt}>Copiar instruções para a IA</button>
      <label className="fa-field">
        <span>Cole aqui as questões</span>
        <textarea className="fa-input" rows={10} value={text} onChange={(event) => setText(event.target.value)} placeholder={"QUESTÃO 1\nEnunciado...\nA) ...\nB) ...\nCORRETA: B\nEXPLICAÇÃO: ...\nTEMA: Trauma\n---\nQUESTÃO 2\n..."} />
      </label>
      <label className="fa-field">
        <span>Tema para as que vierem sem tema</span>
        <input className="fa-input" list="fa-topics" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Ex.: Trauma" />
      </label>
      <CoursePicker products={products} value={productIds} onChange={setProductIds} />
    </BankDialog>
  );
}
