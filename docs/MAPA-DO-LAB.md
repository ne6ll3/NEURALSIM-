# Mapa do Lab

Inventário feito na Fase 0 e revisto na Fase 1. Descreve o que existe; não propõe uma reescrita.
As colunas de efeito vêm de `npm run ablacao` (cada patch substituído por um ficheiro vazio, no browser, sem o apagar).

## Percurso de uma mensagem

`script.js` cria um Worker que carrega o núcleo e 13 patches, por esta ordem. A maioria dos patches envolve
`self.onmessage`, por isso **o último a carregar é o primeiro a receber a mensagem**:

backup → antipattern → reconciliation → import → patternlayer → commands → quantity → entityframe → propositions → orchestration → semantic-depth → semanticwalker → context → núcleo

O ensino (`PropositionStore.teach`) também é envolvido em cadeia: patternlayer → commands → quantity → entityframe → propositions.

## Módulos

| Módulo | Responsabilidade | Precisa de | Recebe → devolve | Efeito medido ao desligar | Estado |
|---|---|---|---|---|---|
| `aio-worker-v4` | ψ, grafo de nós e sinapses, IndexedDB, ciclos | nada | mensagem → decisão e resposta | não se pode desligar | Usado. A resposta por proximidade de ψ é a origem de muitas respostas ao acaso |
| `context` | acto de fala, tópico | núcleo | texto → classificação | 14 → 13 respostas certas; 11 textos mudam | Usado e necessário |
| `semanticwalker` | percurso por ligações definidoras, `/walk` | propositions, **carregado antes dela** | conceito → caminho | nenhum | **Inactivo**: a verificação de dependência falha e `/walk` não é reconhecido |
| `semantic-depth` | peso da frase, memória emocional, crenças | núcleo, context | mensagem → pesos | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `orchestration` | liga emoção, objectivos, previsão e resposta | núcleo, semantic-depth | envolve 11 funções do núcleo | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `propositions` | factos, relações, inferência, resposta factual | núcleo, context | frase → proposição → resposta | 14 → 1 certas; 15 → 0 factos | **O coração do agente** |
| `entityframe` | pronomes e nomes próprios | propositions | tokens → identidade | 14 → **15** certas sem ele | Usado, mas prejudica uma pergunta do conjunto |
| `quantity` | extrai números para um campo do facto | propositions | tokens → `quantity` | nenhum | A frase do teste, "Duas moléculas de água…", não guardou quantidade |
| `commands` | `/incorrect`, `/correct`, `/mean`, `/oppose`, `/why`… | propositions | comando → alteração | guia 14 → 10; `/mean`, `/why`, `/oppose` | Usado. Inclui `/confirmar` e `/pendentes` |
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

## O que ainda se perde ao recarregar

Os sinónimos ensinados, as crenças emergentes e o grafo de negação só existem durante a sessão. Nenhum deles guarda factos.

## Decisões adiadas

Nenhum módulo foi desligado nem removido. Antes de remover: desligar numa experiência, correr a bateria e decidir com o Pedro.
