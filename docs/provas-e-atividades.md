# Provas, simulados e atividades

Painel: **Provas e atividades** (menu lateral). Aluno: aba **Atividades** na Área do aluno.

## Antes de usar (uma vez)

Rode `supabase/21_provas_e_atividades.sql` e depois `supabase/23_fechar_funcoes_internas.sql` no SQL Editor do Supabase (podem rodar mais de uma vez). O 21:
- tira o **gabarito** da tabela pública e o guarda numa tabela privada (antes qualquer visitante conseguia ler as respostas certas);
- cria tentativas, cronômetro, correção manual, liberação de nota e as funções usadas pelo site.
Depois de rodar, faça o deploy do site. Provas e pesquisas que você já tinha continuam funcionando (gabaritos são migrados sozinhos).

## Criar uma prova

1. **Provas e atividades → Criar novo.**
2. **Informações:** título, instruções, tipo (Prova, Simulado, Atividade, Tarefa, Pesquisa) e situação.
3. **Quem responde e como:**
   - *Só alunos logados* (padrão): aparece em Atividades. Opções: só quem tem acesso a um produto, tentativas, tempo de prova,
     nota mínima, abrir/encerrar em data, embaralhar perguntas e alternativas.
   - *Qualquer pessoa com o link* (`/f/endereço`): para pesquisas e coletas. Sem tempo, tentativas ou liberação de nota.
4. **Nota e comentários para o aluno:** escolha quando liberar:
   - *Na hora do envio* (se não houver questão para você corrigir);
   - *Só quando eu liberar* (individual ou todos de uma vez, em Resultados);
   - *Em uma data marcada*.
   Antes da liberação o aluno só vê que a prova foi enviada. Dá para mostrar o gabarito e os comentários só quando ele usar todas as tentativas.
5. **Perguntas:** escolha o tipo e clique em Adicionar (ou importe várias, abaixo).
6. **Publicar.** Rascunho não aparece para ninguém.

## Tipos de pergunta

| Tipo | Como corrige |
| --- | --- |
| Múltipla escolha, Verdadeiro/falso, Sim/não | Automático (marque a correta) |
| Várias corretas | Automático; opção de **nota parcial** (acerto soma, erro desconta) |
| Resposta curta | Automático; liste as variações aceitas (ignora maiúsculas e acentos) |
| Numérica | Automático; com **diferença aceita** (ex.: 75 ± 5) |
| Discursiva e Envio de arquivo | **Você corrige** em Resultados (nota de 0 até os pontos + comentário) |
| Escala 0 a 10 | Não tem nota (pesquisa) |
| Título, Texto, Imagem | Só conteúdo |

Cada pergunta tem: **pontos**, **tema** (para o desempenho por tema), **comentário da questão** (com imagem, aparece depois da liberação),
**obrigatória** e **anular questão** (todos ganham os pontos).

## Importar várias perguntas (questões comentadas)

Em Perguntas → **Importar várias de uma vez** → **Copiar instruções para a IA**. Cole o comando na IA (ChatGPT, Claude...), troque os trechos entre colchetes e cole o resultado de volta no site. Formato aceito:

```
### MÓDULO: Biossegurança e Avaliação da Cena

QUESTÃO 1
Enunciado da questão:
A) Alternativa
B) Alternativa
C) Alternativa
D) Alternativa
CORRETA: C
EXPLICAÇÃO: Comentário que o aluno lê depois da correção.

---

QUESTÃO 2
...
```

- **`### MÓDULO: ...`** (opcional) vira uma seção na prova e o **tema** das questões seguintes (usado no desempenho por tema).
- **`EXPLICAÇÃO:`** (ou `COMENTÁRIO:`) é o comentário da questão. O aluno o vê depois da liberação.
- **`CORRETA:`** aceita a letra (`C`) ou várias (`A, C`, com `TIPO: várias corretas`).
- **`TEMA:`** (assunto geral, ex.: Trauma) e **`SUBTEMA:`** (a parte que a questão cobra, ex.: `B - Respiração`) alimentam a ficha de desempenho do aluno (Usuários → Desempenho). Sem `TEMA:`, vale o nome do módulo.
- Sem `PONTOS:`, cada questão vale 1. Também dá para usar `TIPO:`, `TEMA:`, `NOTA PARCIAL: sim`, `TOLERÂNCIA:` e `OBRIGATÓRIA:`. Aceita JSON.
- Depois de importar, revise: questões sem resposta correta marcada ficam sinalizadas.

## Corrigir e liberar (Resultados)

- Abas **Respostas** e **Por questão** (% de acerto, alternativas mais marcadas, desempenho por tema).
- Filtro **Para corrigir**. **Corrigir** abre a resposta: dê a nota e um comentário por questão; **Próxima para corrigir** pula para a seguinte.
- **Liberar N resultados** libera todos os já corrigidos; no menu da linha dá para liberar ou **ocultar** um por um.
- Cada questão tem **Ajustar nota** (vale para as automáticas também). Há um **comentário geral** para o aluno.
- **Mais ações → Recalcular todas as notas:** use depois de corrigir um gabarito, mudar pontos ou anular uma questão. Notas dadas à mão são mantidas.
- **Exportar planilha (CSV)** com nota, situação e respostas.
- Excluir uma resposta devolve a tentativa ao aluno.

## Regras que valem a pena saber

- O **tempo** começa quando o aluno clica em Começar. Se a página recarregar, o relógio continua e as respostas voltam do rascunho salvo no aparelho.
  Ao chegar a zero, o envio é automático (o servidor aceita até 60 segundos de folga).
- As **perguntas de provas de alunos** só são lidas por quem tem uma tentativa em andamento (e pelo admin). O gabarito nunca vai para o navegador do aluno antes da liberação.
- **Editar uma prova já respondida:** as perguntas mantêm o mesmo código, então as respostas não se perdem. Se você **remover** uma pergunta, as respostas dela são apagadas (o painel avisa).
  Mudou gabarito ou pontos? Use *Recalcular todas as notas*.
- Envios de arquivo ficam em um espaço privado; só o aluno e o admin acessam.
- O aluno com **uma só tentativa** que precisar refazer: exclua a resposta dele em Resultados.

## Banco de questões e treino do aluno

Antes de usar, rode `supabase/68_banco_de_questoes.sql` no SQL Editor do Supabase (pode rodar mais de uma vez).

**Painel → Banco de questões.** É um acervo separado das provas. Três jeitos de alimentar:
- **+ Nova questão**;
- **Importar várias**, no mesmo formato de texto das provas (coloque `TEMA:` em cada uma ou escolha um tema para o lote);
- **Copiar de uma prova.** O aluno passa a ver o gabarito dessas questões no treino.

Entram múltipla escolha, várias corretas, verdadeiro ou falso e sim ou não. Toda questão tem **tema**. Sem curso marcado, vale para qualquer aluno com algum curso ativo. **Desativar** tira do sorteio sem apagar. A cópia não acompanha correções feitas depois na prova: edite também no banco.

**Aluno → Atividades → Montar treino.** Escolhe os assuntos e 10, 20 ou 30 questões, vê a correção e o comentário a cada resposta e um resumo no final. Não vale nota nem certificado. Como o gabarito aparece na hora, quem treina muito acaba conhecendo o banco todo: não coloque nele questão de prova que ainda vai aplicar.
