// Volante: a pessoa escolhe 6 números de 1 a 60 (formulário público com settings.layout = "numbers").
export const PICK_COUNT = 6;
export const NUMBERS = Array.from({ length: 60 }, (_, index) => index + 1);

export const pad = (number) => String(number).padStart(2, "0");

// toca uma vez marca, toca de novo desmarca; com 6 marcados, o sétimo não entra
export function toggleNumber(game, number) {
  if (game.includes(number)) return game.filter((item) => item !== number);
  return game.length < PICK_COUNT ? [...game, number] : game;
}

export const formatGame = (game) => [...game].sort((a, b) => a - b).map(pad).join(" - ");
