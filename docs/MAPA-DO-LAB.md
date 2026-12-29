# Mapa do Lab

Inventário feito na Fase 0, sobre o commit `61f2762`. Descreve o que existe; não propõe uma reescrita.
As colunas de efeito vêm de `npm run ablacao` (cada patch substituído por um ficheiro vazio, no browser, sem o apagar).

## Percurso de uma mensagem

`script.js` cria um Worker que carrega o núcleo e 12 patches, por esta ordem. A maioria dos patches envolve
`self.onmessage`, por isso **o último a carregar é o primeiro a receber a mensagem**:

antipattern → reconciliation → import → patternlayer → commands → quantity → entityframe → propositions → orchestration → semantic-depth → semanticwalker → context → núcleo

O ensino (`PropositionStore.teach`) também é envolvido em cadeia: patternlayer → commands → quantity → entityframe → propositions.

## Módulos

| Módulo | Responsabilidade | Precisa de | Recebe → devolve | Efeito medido ao desligar | Estado |
|---|---|---|---|---|---|
| `aio-worker-v4` | ψ, grafo de nós e sinapses, IndexedDB, ciclos | nada | mensagem → decisão e resposta | não se pode desligar | Usado. A resposta por proximidade de ψ é a origem de muitas respostas ao acaso |
| `context` | acto de fala, tópico | núcleo | texto → classificação | 9 → 7 respostas certas; 9 textos mudam | Usado e necessário |
| `semanticwalker` | percurso por ligações definidoras, `/walk` | propositions, **carregado antes dela** | conceito → caminho | nenhum | **Inactivo**: a verificação de dependência falha e `/walk` não é reconhecido |
| `semantic-depth` | peso da frase, memória emocional, crenças | núcleo, context | mensagem → pesos | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `orchestration` | liga emoção, objectivos, previsão e resposta | núcleo, semantic-depth | envolve 11 funções do núcleo | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `propositions` | factos, relações, inferência, resposta factual | núcleo, context | frase → proposição → resposta | 9 → 1 certas; 9 → 0 factos | **O coração do agente** |
| `entityframe` | pronomes e nomes próprios | propositions | tokens → identidade | 9 → **10** certas sem ele | Usado, mas prejudica uma pergunta do conjunto |
| `quantity` | extrai números para um campo do facto | propositions | tokens → `quantity` | nenhum | A frase do teste, "Duas moléculas de água…", não guardou quantidade |
| `commands` | `/incorrect`, `/correct`, `/mean`, `/oppose`, `/why`… | propositions | comando → alteração | guia 14 → 10; `/mean`, `/why`, `/oppose` | Usado. A correcção por negação não fica guardada |
| `patternlayer` | agrupa correcções parecidas | commands, propositions | disputa → padrão | só `/patterns` | Só ferramenta de consulta, neste teste |
| `import` | importa factos de JSON | propositions | JSON → factos | nenhum | **Sem botão nem chamada na página** |
| `reconciliation` | compara grafo e factos | commands, propositions | conceito → divergência | `/reconcile`, `/why` | Diagnóstico, nunca altera |
| `antipattern` | regista erros confirmados por pessoas | commands, patternlayer | disputa → aviso | `/synaptic`, `/antipattern` | Só com uso prolongado; não foi avaliado |

"Ruído": entre execuções iguais, o texto de uma resposta pode variar. A pontuação não varia.
"Sem efeito medido" quer dizer sem efeito **nesta bateria**, e não que o módulo possa ser apagado.

## Riscos de sobreposição

1. **Falha a meio do carregamento.** Se um patch lança um erro, os seguintes não carregam, mas os anteriores ficam.
   O painel diz "A correr apenas com aio-worker-v4.js", o que é falso. Caso crítico `falha_de_patch_nao_deixa_agente_a_meio`.
2. **Dependência de ordem não verificada.** O `semanticwalker` está inactivo desde que foi colocado antes de `propositions`, sem aviso.
3. **Duas memórias.** O grafo e as proposições guardam coisas diferentes sobre a mesma frase.
4. **Base de dados partilhada.** O nome `AIO_Brain_v4` é o mesmo do SemanticSoft-Mobroh. Não usar os dois na mesma origem ao mesmo tempo.

## Decisões adiadas

Nenhum módulo foi desligado nem removido. Antes de remover: desligar numa experiência, correr a bateria e decidir com o Pedro.
