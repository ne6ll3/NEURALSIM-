# Mapa do Lab

Inventário feito na Fase 0 e revisto nas Fases 1 e 2. Descreve o que existe; não propõe uma reescrita.
As colunas de efeito vêm de `npm run ablacao` (cada patch substituído por um ficheiro vazio, no browser, sem o apagar).

## Percurso de uma mensagem

`script.js` cria um Worker que carrega o núcleo, os dados do léxico e 15 patches. A maioria dos patches envolve
`self.onmessage`, por isso **o último a carregar é o primeiro a receber a mensagem**:

backup → antipattern → reconciliation → import → patternlayer → commands → quantity → entityframe → propositions → orchestration → semantic-depth → semanticwalker → context → núcleo

`lexico` e `interprete` carregam logo a seguir ao núcleo e não envolvem mensagens: são consultados pelo `propositions`.

O ensino (`PropositionStore.teach`) também é envolvido em cadeia: patternlayer → commands → quantity → entityframe → propositions.

## Módulos

| Módulo | Responsabilidade | Precisa de | Recebe → devolve | Efeito medido ao desligar | Estado |
|---|---|---|---|---|---|
| `aio-worker-v4` | ψ, grafo de nós e sinapses, IndexedDB, ciclos | nada | mensagem → decisão e resposta | não se pode desligar | Usado. O texto por proximidade de ψ já não é mostrado como resposta |
| `lexico` + `lexico-pt-*` | classes e forma de base das palavras | nada | palavra → funções possíveis | não se pode desligar | Usado. Não contém significados |
| `interprete` | quem faz o quê a quem, negação, quantificadores, contexto, ambiguidade | lexico | frase → afirmações ou motivo | não se pode desligar | Usado. Só lê, nunca escreve |
| `context` | acto de fala, tópico | núcleo | texto → classificação | nenhum desde a Fase 2 | Deixou de influenciar as respostas factuais |
| `semanticwalker` | percurso por ligações definidoras, `/walk` | propositions, **carregado antes dela** | conceito → caminho | nenhum | **Inactivo**: a verificação de dependência falha e `/walk` não é reconhecido |
| `semantic-depth` | peso da frase, memória emocional, crenças | núcleo, context | mensagem → pesos | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `orchestration` | liga emoção, objectivos, previsão e resposta | núcleo, semantic-depth | envolve 11 funções do núcleo | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `propositions` | factos, relações, inferência, resposta factual | núcleo, context | frase → proposição → resposta | 24 → 1 certas; 20 → 0 factos | **O coração do agente** |
| `entityframe` | pronomes e nomes próprios | propositions | tokens → identidade | nenhum desde a Fase 2 | Usado para "eu" e "tu". Os nomes próprios passaram a ser guardados pelo nome |
| `quantity` | extrai números para um campo do facto | propositions | tokens → `quantity` | nenhum | A frase do teste, "Duas moléculas de água…", não guardou quantidade |
| `commands` | `/incorrect`, `/correct`, `/mean`, `/oppose`, `/why`… | propositions | comando → alteração | guia 20 → 16; `/mean`, `/why`, `/oppose` | Usado. Inclui `/confirmar` e `/pendentes` |
| `patternlayer` | agrupa correcções parecidas | commands, propositions | disputa → padrão | só `/patterns` | Só ferramenta de consulta, neste teste |
| `import` | importa factos de JSON | propositions | JSON → factos | nenhum | **Sem botão nem chamada na página** |
| `reconciliation` | compara grafo e factos | commands, propositions | conceito → divergência | `/reconcile`, `/why` | Diagnóstico, nunca altera |
| `antipattern` | regista erros confirmados por pessoas | commands, patternlayer | disputa → aviso | `/synaptic`, `/antipattern` | Só com uso prolongado; não foi avaliado |
| `backup` | cópias antes de migrar, repor ou fazer reset; `/copias` | todos, **carregado por último** | memória → cópia verificada | nenhum nas perguntas | Usado no arranque e nos botões CÓPIA e REPOR |

"Ruído": entre execuções iguais, o texto de uma resposta pode variar. A pontuação não varia.
"Sem efeito medido" quer dizer sem efeito **nesta bateria**, e não que o módulo possa ser apagado.

## Riscos de sobreposição

1. **Falha a meio do carregamento: resolvido na Fase 1.** Se um ficheiro falha, o Worker é encerrado e recomeça só com o núcleo.
   A página diz qual falhou, e a memória de factos fica desligada e intacta.
2. **Dependência de ordem não verificada.** O `semanticwalker` está inactivo desde que foi colocado antes de `propositions`, sem aviso.
3. **Duas memórias.** O grafo e as proposições guardam coisas diferentes sobre a mesma frase.
4. **Base de dados partilhada.** O nome `AIO_Brain_v4` é o mesmo do SemanticSoft-Mobroh. Não usar os dois na mesma origem ao mesmo tempo.

## Estados de um facto

| Estado | Significado | Serve para responder e inferir |
|---|---|---|
| ensinado | dito por uma pessoa | sim |
| inferido | concluído de premissas utilizáveis | sim |
| contestado | há uma afirmação oposta por esclarecer | não |
| pendente | hipótese, conclusão que perdeu uma premissa ou quarentena | não |
| corrigido | uma pessoa indicou que estava errado | não |

Cada mudança fica em `history`, com data, motivo e confiança anterior. Os campos são novos, mas o esquema da IndexedDB
continua na versão 4. O que se esquece com `/forget` fica arquivado, não é apagado.

## Como uma frase é guardada (Fase 2)

Campos novos em cada facto, sem mudar o esquema da base de dados: `preposicao`, `quantificador`, `parcial`, `tempo`, `complementos`,
`desconhecidas`, `superficie` (sujeito, verbo e objecto tal como foram ditos) e `frase`. Os factos antigos não têm estes campos e continuam a funcionar.

- Um verbo que não corresponde a uma relação nativa guarda-se pelo próprio verbo (`bombear`), sem significado atribuído.
- "Alguns", "nem todos", "raramente", passado, contexto e complementos ficam no facto e impedem que ele sirva de regra geral.
- A comparação ignora plural e maiúsculas. O facto mantém a forma original.
- Uma frase com duas leituras, um pronome sem referente ou uma palavra sem lugar **não é guardada**, e a resposta diz porquê.

### O que o intérprete não lê

Frases com "que", "quem" ou "cujo" no meio, ordens, e verbos que não estejam no léxico. Não resolve o sentido de uma palavra
com vários significados ("banco"), nem distingue a posse da matéria em "de". Em todos estes casos guarda a frase como foi dita ou não guarda.

## O que ainda se perde ao recarregar

Os sinónimos ensinados, as crenças emergentes e o grafo de negação só existem durante a sessão. Nenhum deles guarda factos.

## Decisões adiadas

Nenhum módulo foi desligado nem removido. Antes de remover: desligar numa experiência, correr a bateria e decidir com o Pedro.
