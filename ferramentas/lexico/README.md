# Léxico do Lab

`Lab/lexico-pt-dados.js` é gerado e não se edita à mão. Diz que classes pode ter uma palavra e qual é a sua forma de base.
**Não contém significados.** `Lab/lexico-pt-angola.js` é escrito à mão e pode ser corrigido directamente.

| Fonte | O que se usa | Licença |
|---|---|---|
| [Dicionário europeu da Universidade do Minho](http://natura.di.uminho.pt/) (npm `dictionary-pt-pt@2.0.0`) | lemas, classes e formas irregulares | GPL 2.0, LGPL 2.1 ou MPL 1.1; aqui usado sob a [MPL 1.1](https://www.mozilla.org/MPL/1.1/) |
| [MorphoBr](https://github.com/LR-POR/MorphoBr) (commit `ccd83db`) | formas irregulares em falta e 531 nomes que se confundem com verbos | Apache 2.0 |

Os avisos originais estão em `licencas/`. O ficheiro gerado continua sob a MPL 1.1; a origem é este gerador mais as duas fontes.

```
npm pack dictionary-pt-pt@2.0.0        # descompactar numa pasta
git clone https://github.com/LR-POR/MorphoBr
node construir.js <pasta do dicionário> <pasta do MorphoBr>
```

Porque não o MorphoBr inteiro: tem cerca de 84 mil nomes, na maioria derivações raras, e na versão usada as conjugações
regulares não vêm nos ficheiros de verbos. As regras de `Lab/aio-patch-lexico.js` calculam as formas regulares, e só as
irregulares ficam guardadas. Uma palavra que falte é aceite como nome e marcada como desconhecida.
