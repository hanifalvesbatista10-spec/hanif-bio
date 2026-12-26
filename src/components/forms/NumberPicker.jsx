import { useState } from "react";
import { NUMBERS, PICK_COUNT, formatGame, pad, toggleNumber } from "../../services/numberPick";
import { isQuestion } from "../../services/forms";

// Volante no lugar das perguntas: nome + 6 números. O jogo é gravado como texto na primeira pergunta do formulário.
export default function NumberPicker({ blocks, onSubmit, sending, error, initialName = "" }) {
  const [name, setName] = useState(initialName);
  const [game, setGame] = useState([]);
  const [localError, setLocalError] = useState("");
  const question = blocks.find((block) => isQuestion(block.type));
  const missing = PICK_COUNT - game.length;

  const submit = (event) => {
    event.preventDefault();
    if (!name.trim()) return setLocalError("Escreva o seu nome.");
    if (missing > 0) return setLocalError(missing === 1 ? "Falta 1 número." : `Faltam ${missing} números.`);
    setLocalError("");
    onSubmit([{ block_id: question?.id, value: formatGame(game) }], { name: name.trim(), game: formatGame(game) });
  };

  if (!question) return <p className="pf-state">Este formulário ainda não está pronto.</p>;

  return (
    <form className="np" onSubmit={submit} noValidate>
      <label className="np-name">
        <span>Seu nome</span>
        <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
      </label>

      <p className="np-count" aria-live="polite">
        {game.length === 0 ? `Escolha ${PICK_COUNT} números` : missing > 0 ? `${formatGame(game)} · ${missing === 1 ? "falta 1" : `faltam ${missing}`}` : formatGame(game)}
      </p>

      <div className="np-grid" role="group" aria-label="Números de 1 a 60">
        {NUMBERS.map((number) => {
          const chosen = game.includes(number);
          return (
            <button
              type="button"
              key={number}
              className={chosen ? "is-chosen" : ""}
              aria-pressed={chosen}
              disabled={!chosen && missing === 0}
              onClick={() => {
                setGame((current) => toggleNumber(current, number));
                setLocalError("");
              }}
            >
              {pad(number)}
            </button>
          );
        })}
      </div>

      {(localError || error) && <div className="np-error" role="alert">{localError || error}</div>}

      <div className="np-actions">
        <button type="button" className="np-clear" onClick={() => setGame([])} disabled={game.length === 0 || sending}>Limpar</button>
        <button type="submit" className="np-send" disabled={sending}>{sending ? "Enviando..." : "Enviar meu jogo"}</button>
      </div>
    </form>
  );
}
