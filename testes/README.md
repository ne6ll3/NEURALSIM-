# Bateria de testes do Lab

Abre o Lab num Chromium real, com memória vazia em cada cenário, e compara com `resultados/referencia.json`.
Não altera nada em `Lab/`.

```
cd testes
npm install && npx playwright install chromium
npm run unitarios     # testa a própria pontuação
npm run comparar      # corre tudo; falha se algum indicador piorar
npm run avaliar -- --detalhe   # mostra cada resposta do conjunto de desenvolvimento
npm run ablacao       # desliga um patch de cada vez
```

`--repetir=3 --gravar-referencia` grava uma nova referência, e só se as três rondas derem o mesmo resultado.
Uma nova referência só deve entrar num pull request que mostre o antes e o depois.

Depois de mudar um ficheiro em `Lab/`, corre `npm run versao`: a página pede os ficheiros com essa versão, para o browser não juntar novos com antigos.
O teste unitário falha se for esquecido.

## O que é medido

| Conjunto | Conteúdo | Para que serve |
|---|---|---|
| `dados/desenvolvimento.json` | 20 factos e 25 perguntas | pode ser visto e usado para corrigir |
| `dados/guia.json` | 20 exemplos do guia de ensino | mede o que o guia promete |
| `dados/reservado.json` | 50 perguntas, 10 por categoria | **não usar para afinar**; só mostra totais |
| `dados/linguagem.json` | 101 frases com a leitura esperada | corre em `npm run unitarios`, sem browser |
| `dados/raciocinio.json` | 288 perguntas com o veredicto esperado | corre com `criticos.js`; falha com uma só conclusão falsa |
| `dados/conversa-pedro.json` e `conversa-pedro-2.json` | 35 linhas cada: as conversas do Pedro no telemóvel e perguntas próximas | corre com `criticos.js`; as falhas desse dia não podem voltar |
| `inventado.js` | classes, regras com condições e excepções inventadas ao acaso, com a resposta certa calculada fora do Lab | 3 mundos correm com `criticos.js`; `node inventado.js 1 40` corre mais |
| `ecras.js` | a página em 10 ecrãs, de 320 a 1440 px | nada fora da vista, cortado ou tapado; corre com `criticos.js` |
| `criticos.js` | 41 casos | integridade, raciocínio, consistência, persistência, carregamento |
| `dados/memoria-antiga.json` | memória gravada pelo Lab anterior à fase 1 | testa a quarentena |
| `desempenho.js` | tempos e memória | informativo, não bloqueia |

## Como se pontua

Regras fixas, sem modelo de linguagem: correcta, incorrecta, incompleta, recusa apropriada, recusa indevida, sem resposta.
Os termos esperados têm de aparecer juntos na mesma frase. Se aparecem dispersos, conta como **coincidência**.
Se a resposta só repete um facto que a própria pergunta acabou de criar, conta como **eco**. Nenhum dos dois é acerto.
Uma resposta certa acompanhada de frases a mais conta como certa, mas é assinalada como "com ruído".

Cada indicador é comparado em separado. Uma melhoria numa categoria nunca compensa uma perda noutra, nem um caso crítico que deixe de passar.

## Limites

- Das 101 frases de `linguagem.json`, 70 foram escritas antes de ver o resultado. À primeira, o intérprete leu bem 60 (36 de 40 e 24 de 30). As 101 passam porque os erros foram corrigidos, logo 100% aqui não é a taxa a esperar em frases novas.
- Das 288 perguntas de `raciocinio.json`, 56 foram escritas antes do motor e 232 depois, em quatro lotes. À primeira, 222 das 232 estavam certas e 4 eram conclusões falsas. Foram corrigidas, logo 100% aqui não é a taxa a esperar em perguntas novas.
- As 50 perguntas reservadas foram escritas pelo Claude, que também vai corrigir o código. Já foram vistas ao validar a pontuação. São diferentes das de desenvolvimento, mas não são independentes: perguntas escritas pelo Pedro dão uma prova mais forte.
- Os tempos são do computador onde a bateria corre. Nenhum telemóvel foi medido.
