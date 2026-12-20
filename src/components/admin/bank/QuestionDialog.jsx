import { useState } from "react";
import QuestionEditor from "../../forms/QuestionEditor";
import { bankProblem, bankRowFromBlock, blockFromBank } from "../../../services/bankModel";
import { uploadFormImage } from "../../../services/forms";
import { emptyBlock } from "../../../services/formsImport";
import { saveBankQuestions, updateBankQuestion } from "../../../services/questionBank";
import BankDialog from "./BankDialog";
import CoursePicker from "./CoursePicker";

// Criar (row = null) ou editar uma questão do banco.
export default function QuestionDialog({ row, products, onSaved, onClose }) {
  const [block, setBlock] = useState(() => (row ? blockFromBank(row) : emptyBlock("choice")));
  const [productIds, setProductIds] = useState(() => row?.product_ids || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const change = (patch) => setBlock((current) => ({ ...current, ...patch }));

  const uploadImage = async (file, field) => {
    if (!file) return;
    try {
      change({ [field]: await uploadFormImage(file, "forms") });
    } catch (uploadError) {
      setError(uploadError.message);
    }
  };

  const close = () => {
    const dirty = row || block.title.trim();
    if (!dirty || window.confirm("Fechar sem salvar?")) onClose();
  };

  const save = async () => {
    const problem = bankProblem(block);
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    try {
      if (row) await updateBankQuestion(row.id, bankRowFromBlock(block), productIds);
      else await saveBankQuestions([bankRowFromBlock(block)], productIds);
      onSaved(row ? "Questão salva." : "Questão criada.");
    } catch (saveError) {
      setError(saveError.message || "Não foi possível salvar.");
      setSaving(false);
    }
  };

  return (
    <BankDialog
      title={row ? "Editar questão" : "Nova questão"}
      busy={saving}
      onClose={close}
      footer={(
        <>
          <button type="button" className="fa-btn is-ghost" onClick={close} disabled={saving}>Cancelar</button>
          <button type="button" className="fa-btn" onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar questão"}</button>
        </>
      )}
    >
      {error && <div className="fa-alert is-error" role="alert">{error}</div>}
      <QuestionEditor variant="bank" block={block} index={0} total={1} number={1} open onChange={change} onUploadImage={uploadImage} />
      <CoursePicker products={products} value={productIds} onChange={setProductIds} />
    </BankDialog>
  );
}
