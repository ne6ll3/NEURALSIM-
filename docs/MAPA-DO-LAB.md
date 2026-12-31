# Mapa do Lab

Inventário feito na Fase 0 e revisto nas Fases 1 e 2. Descreve o que existe; não propõe uma reescrita.
As colunas de efeito vêm de `npm run ablacao` (cada patch substituído por um ficheiro vazio, no browser, sem o apagar).

## Percurso de uma mensagem

`script.js` cria um Worker que carrega o núcleo, os dados do léxico e 17 patches. A maioria dos patches envolve
`self.onmessage`, por isso **o último a carregar é o primeiro a receber a mensagem**:

backup → antipattern → reconciliation → import → patternlayer → commands → entityframe → propositions → orchestration → semantic-depth → semanticwalker → context → núcleo

`lexico`, `numeros`, `interprete`, `raciocinio`, `estrutura`, `tempo`, `quantity` e `explorar` não envolvem mensagens: são consultados pelo `propositions`.

O ensino (`PropositionStore.teach`) também é envolvido em cadeia: patternlayer → commands → entityframe → propositions.

## Módulos

| Módulo | Responsabilidade | Precisa de | Recebe → devolve | Efeito medido ao desligar | Estado |
|---|---|---|---|---|---|
| `aio-worker-v4` | ψ, grafo de nós e sinapses, IndexedDB, ciclos | nada | mensagem → decisão e resposta | não se pode desligar | Usado. O texto por proximidade de ψ já não é mostrado como resposta |
| `lexico` + `lexico-pt-*` | classes e forma de base das palavras | nada | palavra → funções possíveis | não se pode desligar | Usado. Não contém significados |
| `interprete` | quem faz o quê a quem, negação, quantificadores, contexto, ambiguidade | lexico | frase → afirmações ou motivo | não se pode desligar | Usado. Só lê, nunca escreve |
| `numeros` | reconhece números por extenso ou em algarismos, analisa a estrutura e dá o valor canónico | nada | texto → valor, tipo e entidade | não se pode desligar | Usado. Não conhece intenções nem a memória |
| `raciocinio` | catálogo de regras e motor: o que se segue do que foi ensinado, e o que não se segue | lexico | afirmação + factos → veredicto, premissas e regra | não se pode desligar | Usado. Só lê, nunca escreve |
| `context` | acto de fala, tópico | núcleo | texto → classificação | nenhum desde a Fase 2 | Deixou de influenciar as respostas factuais |
| `semanticwalker` | percurso por ligações definidoras, `/walk` | propositions, **carregado antes dela** | conceito → caminho | nenhum | **Inactivo**: a verificação de dependência falha e `/walk` não é reconhecido |
| `semantic-depth` | peso da frase, memória emocional, crenças | núcleo, context | mensagem → pesos | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `orchestration` | liga emoção, objectivos, previsão e resposta | núcleo, semantic-depth | envolve 11 funções do núcleo | nenhum acima do ruído | Sem efeito visível nas perguntas |
| `propositions` | factos, relações, inferência, resposta factual | núcleo, context | frase → proposição → resposta | 24 → 1 certas; 20 → 0 factos | **O coração do agente** |
| `entityframe` | pronomes e nomes próprios | propositions | tokens → identidade | nenhum desde a Fase 2 | Usado para "eu" e "tu". Os nomes próprios passaram a ser guardados pelo nome |
| `quantity` | associa cada número à entidade do facto e compara ("quem tem mais luas?") | numeros, interprete, propositions | pergunta → resposta com premissas | por medir | Refeito no PR 8: o campo que gravava não era lido por ninguém |
| `conceitos` | grafo de conceitos: cada proposição aponta para os seus nós e cada nó para as suas proposições. `/grafo` mostra-o | numeros, lexico, propositions | proposição gravada → nós e ligações acertados | não se pode desligar: `propositions` chama-o | Entrega 3, primeira parte. Não grava nada: é refeito ao abrir. Quem o usa nas respostas é o `associar` |
| `estrutura` | acerta a forma antes da leitura ("entorno da", "Das 18 às 0 horas é noite", "Antes de sair, o João come") e, quando falta o verbo ou o sentido não é certo, diz o que falta em vez de guardar | lexico, numeros | frase → frase equivalente, ou pedido de esclarecimento | não se pode desligar | Entrega 2. Só lê |
| `tempo` | responde a "quando", "às 20 horas" e "antes ou depois de", a partir dos factos guardados | estrutura, interprete, propositions | pergunta → resposta com premissas | sem ele, estas perguntas ficam sem resposta | Entrega 2. Só lê; o que falta (por exemplo, quando acaba) é dito |
| `explorar` | "como é", "o que sabes de", proximidade entre conceitos | propositions | pergunta → resposta com razões | por medir | Só lê. A proximidade é calculada, nunca guardada |
| `associar` | usa o grafo de conceitos: o que está ligado a uma coisa, diferenças, caminho entre duas coisas, e o assunto da conversa ("E Júpiter?", "Ela tem um carro?") | conceitos, propositions, explorar | pergunta → proposições escolhidas pelo grafo | `self.GRAFO_DESLIGADO = true`; `node testes/grafo.js` mede a diferença | Entrega 3, segunda parte. Um caminho entre factos não é uma conclusão, e é dito assim |
| `commands` | `/incorrect`, `/correct`, `/mean`, `/oppose`, `/why`… | propositions | comando → alteração | guia 20 → 16; `/mean`, `/why`, `/oppose` | Usado. Inclui `/confirmar` e `/pendentes` |
| `patternlayer` | agrupa correcções parecidas | commands, propositions | disputa → padrão | só `/patterns` | Só ferramenta de consulta, neste teste |
| `import` | importa factos de JSON | propositions | JSON → factos | nenhum | **Sem botão nem chamada na página** |
| `reconciliation` | compara grafo e factos | commands, propositions | conceito → divergência | `/reconcile`, `/why` | Diagnóstico, nunca altera |
| `antipattern` | regista erros confirmados por pessoas | commands, patternlayer | disputa → aviso | `/synaptic`, `/antipattern` | Só com uso prolongado; não foi avaliado |
| `backup` | cópias antes de migrar, repor ou fazer reset; `/copias` | todos, **carregado por último** | memória → cópia verificada | nenhum nas perguntas | Usado no arranque e nos botões CÓPIA e REPOR |

"Ruído": entre execuções iguais, o texto de uma resposta pode variar. A pontuação não varia.
"Sem efeito medido" quer dizer sem efeito **nesta bateria**, e não que o módulo possa ser apagado.

## Números: quem faz o quê

| Papel | Onde |
|---|---|
| Reconhecer palavras numéricas | `Numeros.reconhecer` |
| Analisar a estrutura ("vinte e cinco mil") | `Numeros.analisar` |
| Valor canónico | `Numeros.canonico` |
| Perceber o que se pede | `Interprete.perguntar`, `Interprete.compararQuantidades` |
| Associar o número a uma entidade | `Numeros.quantidade` (na frase) e `Quantidades` (na memória) |

## Três graus de resposta

| Resposta | Quando |
|---|---|
| "Sim" / "Não" | foi ensinado, ou segue-se de "todos", de uma classe ou de uma regra com condições |
| "Em princípio, sim/não" | segue-se de uma regra geral sem "todos" ("os líquidos congelam"). Vence a classe mais próxima, e uma excepção vence sempre. Não é guardada nem serve de premissa |
| "Não sei" | nada do que foi ensinado o permite dizer, ou há duas regras gerais opostas |

## Grafo, sinapses e proposições

`node testes/auditoria.js memoria.json [memória anterior]` mede a relação entre os três. Na memória de 2026-12-31, os nós são
mensagens inteiras, nenhuma proposição aponta para um nó, e as respostas não dependem do grafo.

Desde a Entrega 3 há um segundo grafo, o de conceitos (`conceitos`), com um nó por entidade ou conceito e o índice nos dois
sentidos. Na mesma memória dá 49 nós para as 75 proposições, sem órfãos. O antigo fica guardado e deixa de crescer: um nó
novo já não é uma mensagem. Os dois só se distinguem nas tabelas: `nodes` e `synapses` são o antigo.
A confiança da decisão e a da metacognição são estados internos: não dizem se a resposta está certa.

## Definições

"Um Y é um X que A, B e C" guarda a frase inteira e liga-a aos factos A, B e C (campo `definicao` do facto "Y é X").
Cumprir tudo dá "em princípio, sim"; falhar uma condição dá "em princípio, não"; faltar saber uma dá "ainda não sei".
Uma parte ilegível fica registada e impede a conclusão positiva. Uma regra com contra-exemplos conhecidos só dá "em princípio".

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

- "X é um Y que faz Z" são duas afirmações: "X é um Y" e "X faz Z". As outras frases com "que" não são guardadas, porque nelas quem age pode ser outro.

### O que o intérprete não lê

Frases com "quem" ou "cujo" no meio, regras com "ou" nas condições, ordens, e verbos que não estejam no léxico. Não resolve o sentido de uma palavra
com vários significados ("banco"), nem distingue a posse da matéria em "de". Em todos estes casos guarda a frase como foi dita ou não guarda.

## Como o agente raciocina (Fase 3)

O catálogo está no início de `Lab/aio-patch-raciocinio.js`. Uma relação que lá não esteja não permite concluir nada.

| Regra | Exemplo | Quando se aplica |
|---|---|---|
| classe | o pardal é uma ave, a ave é um animal → o pardal é um animal | sempre |
| universal | todos os metais conduzem → o cobre conduz | só com "todos" ou "nenhum" |
| com condições | todo o corpo celeste que não tem luz própria e tem luas é um planeta; quem tem asas voa | só com todas as condições provadas; se falta uma, a resposta diz qual |
| herança | a ave tem asas → o pardal tem asas | `ter`, `conter`, `precisar de` e qualidades; dá "em princípio", e o que se conclui a partir dela também |
| transitiva | o dedo faz parte da mão, a mão faz parte do corpo | `ficar em` (certa); `fazer parte de` e `conter` (em princípio) |
| cadeia (não conclui) | a energia gera fogo, o fogo causa destruição | `causar`, `permitir`, `precisar de`, `depender de`: mostra a cadeia e responde "não sei ao certo" |
| circunstância contrariada | os líquidos congelam a 0 ºC, o álcool não congela a 0 ºC | a regra deixa de servir para o álcool, também noutros valores |
| comparação | mais alto do que | com a mesma qualidade; também responde "não" ao contrário |
| simétrica | opõe-se a, é parecido com | nos dois sentidos, sem encadear |
| inversa | o dedo faz parte da mão → a mão tem dedos | só neste sentido |
| identidade | Luanda é a capital de Angola | os dois nomes valem o mesmo; não passa para os membros de uma classe |
| generalização | tem um gato, o gato é um animal → tem um animal | `ter`, `conter`, `causar`, `comer`, `beber` |
| classes incompatíveis | nenhum réptil é mamífero, o cão é mamífero → não é réptil | sempre |

- **Não passa de uma classe para os membros:** o que se faz ou se pode fazer ("as aves voam"), o que se diz da espécie ("é raro", "é uma espécie")
  e o que vale só em parte, no passado ou num contexto. O agente responde "Não sei ao certo" e mostra o que sabe em geral.
- **Excepções:** o mais específico vence. "O pinguim não voa" passa à frente de "todas as aves voam", também para cada pinguim.
  Uma excepção ensinada depois retira a conclusão já guardada.
  A resposta diz de que regra é excepção, se essa regra tiver sido ensinada ("as aves voam" ou "as aves podem voar").
- **Conclusões opostas** sem uma mais específica do que a outra: responde que não sabe e mostra os dois lados.
- As respostas são calculadas na altura, só a partir de factos ensinados. As conclusões guardadas nunca servem de premissa.

### Confiança

`c = qualidade · n / (n + m + 0,25)`, com n fontes independentes a favor e m contra. O valor 0,25 é um ponto de partida experimental, sem prova de que seja o melhor.

- Uma pessoa conta uma vez, por mais que repita. Uma correcção ou `/confirmar` conta mais uma vez, e só uma.
- Um ficheiro importado só conta como fonte nova se indicar `source`.
- Numa conclusão, multiplicam-se as confianças das premissas, e por 0,8 quando a regra admite excepções.
- `fireCount` regista o uso e não entra na conta. A confiança não é uma probabilidade medida: serve para comparar factos.

Campos novos: `fontes`, `qualidade` e `regra`. O esquema da base de dados não muda. Um facto antigo a 100% passa a 80% ao carregar
(uma fonte). O registo no disco só muda quando o facto volta a ser usado ou alterado.

### O que o raciocínio não faz

Não deduz por exclusão de partes, não usa "se… então…", não conta nem faz contas, e não sabe que "novo" é o contrário de "velho".
"É médico" e "é azul" têm a mesma forma: só trata a palavra como classe se houver sinal disso no que foi ensinado.

## O que ainda se perde ao recarregar

Os sinónimos ensinados, as crenças emergentes e o grafo de negação só existem durante a sessão. Nenhum deles guarda factos.

## Decisões adiadas

Nenhum módulo foi desligado nem removido. Antes de remover: desligar numa experiência, correr a bateria e decidir com o Pedro.
