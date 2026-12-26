import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { memberIcons as icons } from "../../components/member/MemberIcons";
import { friendlyFormError, seededShuffle } from "../../services/forms";
import { searchKey } from "../../services/studyText";
import { supabase } from "../../services/supabase";
import "../../styles/practice.css";

const QUANTITIES = [10, 20, 30];

const asList = (value) => (Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]);
const sameText = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const includesText = (list, option) => list.some((item) => sameText(item, option));

async function call(name, params) {
  const { data, error } = await supabase.rpc(name, params);
  if (error) throw new Error(friendlyFormError(error));
  return data;
}

export default function StudentPracticePage() {
  const [home, setHome] = useState(null); // { topics, open }
  const [session, setSession] = useState(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState([]);
  const [chosenTopics, setChosenTopics] = useState([]);
  const [quantity, setQuantity] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showResult, setShowResult] = useState(false);
  const questionRef = useRef(null);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("tema"); // vindo de um tema dos Estudos Guiados

  const loadHome = async () => {
    try {
      setHome(await call("practice_topics"));
    } catch (loadError) {
      setError(loadError.message);
      setHome({ topics: [], open: null });
    }
  };

  useEffect(() => { loadHome(); }, []);

  // já deixa marcado o assunto que o aluno estava estudando (uma vez só)
  useEffect(() => {
    if (!wanted || !home) return;
    const match = home.topics.find((entry) => searchKey(entry.name) === searchKey(wanted));
    if (match) setChosenTopics([match.key]);
    setParams({}, { replace: true });
  }, [home]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = session?.items[index] || null;

  // cada questão nova começa sem marcação e no topo
  useEffect(() => {
    setPicked([]);
    if (item) questionRef.current?.scrollIntoView({ block: "nearest" });
  }, [item?.question_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => {
    if (!item) return [];
    const list = asList(item.options);
    if (item.type !== "choice" && item.type !== "multi_choice") return list;
    return seededShuffle(list, `${session.session_id}-${item.question_id}`);
  }, [item, session?.session_id]);

  const open = (data) => {
    const firstPending = data.items.findIndex((entry) => !entry.answered);
    setSession(data);
    setIndex(firstPending < 0 ? 0 : firstPending);
    setShowResult(firstPending < 0);
  };

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (actionError) {
      setError(actionError.message);
    }
    setBusy(false);
  };

  const start = () => run(async () => open(await call("practice_start", { p_topics: chosenTopics, p_quantity: quantity })));
  const resume = () => run(async () => open(await call("practice_get", { p_session_id: home.open.session_id })));

  // mantém a tela na questão atual; se ela saiu do treino, vai para a próxima pendente
  const showAt = (data, questionId) => {
    const at = data.items.findIndex((entry) => entry.question_id === questionId);
    if (at < 0) return open(data);
    setSession(data);
    setIndex(at);
  };

  const answer = () => run(async () => {
    try {
      showAt(await call("practice_answer", {
        p_session_id: session.session_id,
        p_question_id: item.question_id,
        p_answer: item.type === "multi_choice" ? picked : picked[0],
      }), item.question_id);
    } catch (answerError) {
      // a questão pode ter sido desativada ou o acesso ter mudado: recarrega para o aluno não ficar preso nela
      const fresh = await call("practice_get", { p_session_id: session.session_id }).catch(() => null);
      if (fresh) showAt(fresh, item.question_id);
      throw answerError;
    }
  });

  const next = () => {
    const pending = session.items.findIndex((entry, position) => position > index && !entry.answered);
    const anyPending = pending >= 0 ? pending : session.items.findIndex((entry) => !entry.answered);
    if (anyPending < 0) setShowResult(true);
    else setIndex(anyPending);
  };

  const restart = () => {
    setSession(null);
    setShowResult(false);
    setChosenTopics([]);
    setError("");
    setHome(null);
    loadHome();
  };

  const toggleOption = (option) => {
    if (item.type !== "multi_choice") return setPicked([option]);
    setPicked((current) => (current.includes(option) ? current.filter((entry) => entry !== option) : [...current, option]));
  };

  const toggleTopic = (key) => setChosenTopics((current) => (current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]));
  const available = (home?.topics || []).filter((entry) => chosenTopics.includes(entry.key)).reduce((sum, entry) => sum + Number(entry.total), 0);

  const head = (
    <div className="mb-page-head">
      <h1>Treinar questões</h1>
      <p>Escolha o assunto e a quantidade. Você vê a correção a cada resposta. O treino não vale nota.</p>
    </div>
  );

  const alert = error && <div className="mb-alert is-error" role="alert">{error}</div>;

  if (!home && !session) {
    return (
      <div className="mb-page is-narrow">
        {head}
        <div className="mb-list" aria-hidden="true"><div className="mb-row is-skeleton"><i /></div></div>
      </div>
    );
  }

  // ---------- montar o treino ----------
  if (!session) {
    return (
      <div className="mb-page is-narrow">
        <Link className="pr-back" to="/minha-area/atividades">← Atividades</Link>
        {head}
        {alert}

        {home.open && (
          <div className="pr-card pr-open">
            <span>Você tem um treino em aberto: {home.open.answered} de {home.open.total} respondidas.</span>
            <button type="button" className="mb-btn is-small" onClick={resume} disabled={busy}>Continuar</button>
          </div>
        )}

        {home.topics.length === 0 ? (
          <div className="mb-empty">
            <span className="mb-empty-icon">{icons.activities}</span>
            <h2>Ainda não há questões para treinar</h2>
            <p>Quando o instrutor liberar questões para os seus cursos, elas aparecem aqui.</p>
          </div>
        ) : (
          <div className="pr-card">
            <fieldset className="pr-set">
              <legend>Assunto</legend>
              <div className="pr-topics">
                {home.topics.map((entry) => (
                  <label key={entry.key} className={chosenTopics.includes(entry.key) ? "is-checked" : ""}>
                    <input type="checkbox" checked={chosenTopics.includes(entry.key)} onChange={() => toggleTopic(entry.key)} />
                    <span>{entry.name}</span>
                    <small>{entry.total}</small>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="pr-set">
              <legend>Quantidade de questões</legend>
              <div className="pr-quantity">
                {QUANTITIES.map((value) => (
                  <label key={value} className={quantity === value ? "is-checked" : ""}>
                    <input type="radio" name="quantidade" checked={quantity === value} onChange={() => setQuantity(value)} />
                    {value}
                  </label>
                ))}
              </div>
            </fieldset>

            {chosenTopics.length > 0 && available < quantity && (
              <p className="pr-note">Há {available} {available === 1 ? "questão" : "questões"} nos assuntos marcados. O treino vai ter {available}.</p>
            )}

            <button type="button" className="mb-btn" onClick={start} disabled={busy || chosenTopics.length === 0}>
              {busy ? "Sorteando..." : "Gerar simulado"}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---------- resultado ----------
  if (showResult || !item) {
    const answered = session.items.filter((entry) => entry.answered);
    const right = answered.filter((entry) => entry.is_correct).length;
    const byTopic = new Map();
    answered.forEach((entry) => {
      const name = entry.topic.trim();
      const total = byTopic.get(name.toLowerCase()) || { name, right: 0, total: 0 };
      total.total += 1;
      if (entry.is_correct) total.right += 1;
      byTopic.set(name.toLowerCase(), total);
    });
    const wrong = answered.filter((entry) => !entry.is_correct);
    return (
      <div className="mb-page is-narrow">
        {head}
        <div className="pr-card pr-score">
          <strong>{right} de {answered.length}</strong>
          <span>{answered.length === 0 ? "Este treino não tem mais questões disponíveis." : `acertos (${Math.round((right / answered.length) * 100)}%)`}</span>
        </div>

        {byTopic.size > 0 && (
          <div className="pr-card">
            <h2>Por assunto</h2>
            <ul className="pr-by-topic">
              {[...byTopic.values()].map((entry) => <li key={entry.name}><span>{entry.name}</span><strong>{entry.right} de {entry.total}</strong></li>)}
            </ul>
          </div>
        )}

        {wrong.length > 0 && (
          <div className="pr-card">
            <h2>Para revisar</h2>
            <ul className="pr-wrong">
              {wrong.map((entry) => (
                <li key={entry.question_id}>
                  <strong>{entry.title}</strong>
                  <span>Sua resposta: {asList(entry.answer).join(", ")}</span>
                  <span className="pr-right">Correta: {asList(entry.correct).join(", ")}</span>
                  {entry.feedback && <p>{entry.feedback}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="pr-actions">
          <button type="button" className="mb-btn" onClick={restart}>Treinar de novo</button>
          <Link className="mb-btn is-ghost" to="/minha-area/atividades">Voltar às atividades</Link>
        </div>
      </div>
    );
  }

  // ---------- responder ----------
  const correct = asList(item.correct);
  const given = asList(item.answer);
  const doneCount = session.items.filter((entry) => entry.answered).length;

  return (
    <div className="mb-page is-narrow">
      <div className="pr-top">
        <button type="button" className="pr-back" onClick={restart} disabled={busy}>← Sair do treino</button>
        <span>Questão {index + 1} de {session.items.length}</span>
      </div>
      <div className="pr-progress" role="progressbar" aria-valuemin={0} aria-valuemax={session.items.length} aria-valuenow={doneCount} aria-label="Respondidas">
        <span style={{ width: `${(doneCount / session.items.length) * 100}%` }} />
      </div>
      {alert}

      <article className="pr-card" ref={questionRef}>
        <span className="pr-topic">{[item.topic, item.subtopic].filter(Boolean).join(" · ")}</span>
        <h2 className="pr-title">{item.title}</h2>
        {item.description && <p className="pr-desc">{item.description}</p>}
        {item.image_url && <img className="pr-image" src={item.image_url} alt="Imagem da questão" />}
        {item.type === "multi_choice" && !item.answered && <p className="pr-note">Marque todas as corretas.</p>}

        <div className="pr-options">
          {options.map((option) => {
            const marked = item.answered ? includesText(given, option) : picked.includes(option);
            const isRight = item.answered && includesText(correct, option);
            const isWrong = item.answered && marked && !isRight;
            return (
              <label key={option} className={[marked ? "is-checked" : "", isRight ? "is-right" : "", isWrong ? "is-wrong" : ""].filter(Boolean).join(" ")}>
                <input
                  type={item.type === "multi_choice" ? "checkbox" : "radio"}
                  name={item.question_id}
                  checked={marked}
                  disabled={item.answered || busy}
                  onChange={() => toggleOption(option)}
                />
                <span>{option}</span>
                {isRight && <em>Correta</em>}
                {isWrong && <em>Sua resposta</em>}
              </label>
            );
          })}
        </div>

        {item.answered && (
          <div className={`pr-feedback ${item.is_correct ? "is-ok" : "is-bad"}`} role="status">
            <strong>{item.is_correct ? "Você acertou." : "Não foi dessa vez."}</strong>
            {item.feedback && <p>{item.feedback}</p>}
            {item.feedback_image_url && <img className="pr-image" src={item.feedback_image_url} alt="Imagem do comentário" />}
          </div>
        )}

        {item.answered ? (
          <button type="button" className="mb-btn" onClick={next}>
            {session.items.some((entry) => !entry.answered) ? "Próxima" : "Ver resultado"}
          </button>
        ) : (
          <button type="button" className="mb-btn" onClick={answer} disabled={busy || picked.length === 0}>
            {busy ? "Corrigindo..." : "Responder"}
          </button>
        )}
      </article>
    </div>
  );
}
