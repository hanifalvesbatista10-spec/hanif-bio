import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import StudyText from "../../components/study/StudyText";
import { formatReviewed, groupTopics, parseStudyText, searchKey } from "../../services/studyText";
import { loadStudyTopic, loadStudyTopics } from "../../services/studyTopics";
import { supabase } from "../../services/supabase";
import "../../styles/study.css";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const scrollTo = (element) => element?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });

function TopicBody({ topic, state, trainName, onRetry }) {
  const blocks = useMemo(() => parseStudyText(state?.body), [state?.body]);
  const sections = blocks.filter((block) => block.type === "h2");
  const prefix = `tema-${topic.id}-`;

  if (!state || state.loading) return <p className="sg-note">Abrindo o tema...</p>;
  if (state.error) {
    return (
      <p className="sg-note" role="alert">
        {state.error} <button type="button" className="sg-link" onClick={onRetry}>Tentar de novo</button>
      </p>
    );
  }

  const jump = (id) => {
    const target = document.getElementById(`${prefix}${id}`);
    scrollTo(target);
    target?.focus({ preventScroll: true });
  };

  return (
    <>
      {sections.length > 2 && (
        <nav className="sg-index" aria-label={`Partes de ${topic.title}`}>
          {sections.map((section) => (
            <button key={section.id} type="button" onClick={() => jump(section.id)}>{section.text.replace(/\*/g, "")}</button>
          ))}
        </nav>
      )}
      <StudyText blocks={blocks} idPrefix={prefix} />
      <footer className="sg-foot">
        {topic.reviewed_on && <span>Revisado em {formatReviewed(topic.reviewed_on)}</span>}
        {trainName && <Link className="mb-btn" to={`/minha-area/treino?tema=${encodeURIComponent(trainName)}`}>Treinar questões deste tema</Link>}
      </footer>
    </>
  );
}

export default function StudentStudyPage() {
  const [data, setData] = useState(null); // { ready, rows, error }
  const [bodies, setBodies] = useState({});
  const [trainTopics, setTrainTopics] = useState([]);
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const openId = params.get("tema");
  const category = params.get("categoria");
  const headRefs = useRef({});

  const load = () => {
    setData(null);
    loadStudyTopics({ publishedOnly: true })
      .then(setData)
      .catch(() => setData({ ready: true, rows: [], error: "Não foi possível carregar os temas." }));
  };

  useEffect(() => {
    load();
    // temas que têm questões para treinar; se falhar, só o botão de treino deixa de aparecer
    supabase.rpc("practice_topics").then(({ data: home }) => setTrainTopics(home?.topics || []), () => {});
  }, []);

  const fetchBody = (id) => {
    setBodies((current) => ({ ...current, [id]: { loading: true } }));
    loadStudyTopic(id)
      .then((topic) => {
        if (!topic) throw new Error("missing");
        setBodies((current) => ({ ...current, [id]: { body: topic.body } }));
      })
      .catch(() => setBodies((current) => ({ ...current, [id]: { error: "Não foi possível abrir este tema." } })));
  };

  const openTopic = data?.rows.find((topic) => topic.id === openId) || null;

  useEffect(() => {
    if (openTopic && !bodies[openTopic.id]) fetchBody(openTopic.id);
  }, [openTopic?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id) => {
    const next = new URLSearchParams(params);
    if (openId === id) next.delete("tema");
    else next.set("tema", id);
    setParams(next, { replace: true });
    // ao abrir, o título do tema vai para o topo (um tema aberto acima pode ter fechado)
    if (openId !== id) requestAnimationFrame(() => scrollTo(headRefs.current[id]));
  };

  const allGroups = useMemo(() => groupTopics(data?.rows || []), [data]);
  // categoria que não existe (endereço antigo ou digitado) vale como "todas"
  const selected = allGroups.find((group) => group.key === category) || null;

  const groups = useMemo(() => {
    const term = searchKey(query);
    return (selected ? [selected] : allGroups)
      .map((group) => ({ ...group, topics: group.topics.filter((topic) => !term || searchKey(`${topic.title} ${topic.category}`).includes(term)) }))
      .filter((group) => group.topics.length > 0);
  }, [allGroups, selected, query]);

  const chooseCategory = (key) => {
    const next = new URLSearchParams(params);
    if (key) next.set("categoria", key);
    else next.delete("categoria");
    next.delete("tema");
    setParams(next, { replace: true });
  };

  const trainNameFor = (topic) => (topic.practice_topic
    ? trainTopics.find((entry) => searchKey(entry.name) === searchKey(topic.practice_topic))?.name || ""
    : "");

  return (
    <div className="mb-page is-narrow">
      <div className="mb-page-head">
        <h1>Estudos Guiados</h1>
        <p>Toque num tema para ver o passo a passo, da chegada na cena à conduta.</p>
      </div>

      {data === null && <div className="mb-list" aria-hidden="true"><div className="mb-row is-skeleton"><i /></div></div>}

      {data?.error && (
        <div className="mb-alert is-error" role="alert">
          {data.error} <button type="button" className="sg-link" onClick={load}>Tentar de novo</button>
        </div>
      )}

      {data && !data.error && data.rows.length === 0 && (
        <p className="sg-empty">Ainda não há temas para você. Eles aparecem aqui quando são publicados, para quem tem um curso ativo.</p>
      )}

      {data?.rows.length > 0 && (
        <>
          <div className="sg-filters">
            <input className="sg-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar tema" aria-label="Buscar tema" />
            <select className="sg-category" value={selected?.key || ""} onChange={(event) => chooseCategory(event.target.value)} aria-label="Categoria">
              <option value="">Todas as categorias ({data.rows.length})</option>
              {allGroups.map((group) => (
                <option key={group.key} value={group.key}>{group.name} ({group.topics.length})</option>
              ))}
            </select>
          </div>
          {groups.length === 0 && (
            <p className="sg-empty">
              {selected ? "Nenhum tema com esse nome nesta categoria. " : "Nenhum tema com esse nome."}
              {selected && <button type="button" className="sg-link" onClick={() => chooseCategory("")}>Buscar em todas</button>}
            </p>
          )}
          {groups.map((group) => (
            <section key={group.key} className="sg-group">
              <h2>{group.name}</h2>
              <ul>
                {group.topics.map((topic) => {
                  const open = openId === topic.id;
                  return (
                    <li key={topic.id} className={open ? "is-open" : ""}>
                      <button
                        type="button"
                        className="sg-head"
                        ref={(element) => { headRefs.current[topic.id] = element; }}
                        aria-expanded={open}
                        aria-controls={`sg-${topic.id}`}
                        onClick={() => toggle(topic.id)}
                      >
                        <span>{topic.title}</span>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                      {open && (
                        <div id={`sg-${topic.id}`} className="sg-body">
                          <TopicBody topic={topic} state={bodies[topic.id]} trainName={trainNameFor(topic)} onRetry={() => fetchBody(topic.id)} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
