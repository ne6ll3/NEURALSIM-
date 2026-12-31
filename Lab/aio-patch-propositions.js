// ============================================================================
// AIO-PATCH — PROPOSITION STORE
// Proposições como unidades de memória com tipo de relação e proveniência.
// Aplica sobre aio-worker-v4.js via importScripts() ou concatenação.
//
// Substitui a lógica de montagem de resposta do SyntacticPlanner:
// em vez de buscar nós próximos na KD-Tree e compor,
// consulta proposições verificadas e emite apenas o que foi ensinado
// ou inferido com confiança suficiente.
// ============================================================================

// ============================================================================
// RELATION TYPES — tipos de relação entre proposições
// Cada tipo tem: código, inverso, compatibilidade com outros tipos
// ============================================================================
const RelationTypes = {
  // IS — EQUIVALÊNCIA pura. Simétrica por natureza: "A é B" tende a
  // implicar proximidade total. Usar apenas quando A e B são
  // verdadeiramente intercambiáveis no contexto, não para categorização.
  IS:       { code: 'IS',       label: 'é',        inverse: 'IS',       combinesWith: ['IS','HAS','ENABLES'] },
  CAUSES:   { code: 'CAUSES',   label: 'causa',     inverse: 'CAUSED_BY',combinesWith: ['CAUSES','ENABLES'] },
  HAS:      { code: 'HAS',      label: 'tem',       inverse: 'BELONGS',  combinesWith: ['HAS','IS'] },
  ENABLES:  { code: 'ENABLES',  label: 'permite',   inverse: 'REQUIRES', combinesWith: ['ENABLES','CAUSES'] },
  REQUIRES: { code: 'REQUIRES', label: 'requer',    inverse: 'ENABLES',  combinesWith: ['REQUIRES','IS'] },
  OPPOSES:  { code: 'OPPOSES',  label: 'opõe-se a', inverse: 'OPPOSES',  combinesWith: [] },
  PART_OF:  { code: 'PART_OF',  label: 'faz parte de', inverse: 'HAS',  combinesWith: ['PART_OF','IS'] },

  // CATEGORY — pertença ASSIMÉTRICA a uma classe. "Fogo é-um-tipo-de
  // fenómeno" NÃO implica "fenómeno é-um-tipo-de fogo". Distinto de IS
  // precisamente para evitar a poluição que identificaste: múltiplos
  // conceitos podem pertencer à mesma categoria sem se tornarem
  // equivalentes entre si.
  CATEGORY: { code: 'CATEGORY', label: 'é um tipo de', inverse: 'HAS_INSTANCE', combinesWith: ['CATEGORY'] },

  // CONTAINS — composição/continência explícita. "Fogo contém energia"
  // é uma relação parte-todo distinta de posse genérica (HAS) e
  // transitiva por natureza: se A contém B e B contém C, A contém C.
  CONTAINS: { code: 'CONTAINS', label: 'contém',    inverse: 'PART_OF',  combinesWith: ['CONTAINS'] },

  // PREVENTS — causalidade NEGATIVA. Distinto de CAUSES precisamente
  // porque "água extingue fogo" NÃO é "água causa fogo" — é o oposto
  // semântico: o sujeito termina/impede/remove o objecto, não o produz.
  // Cobre tanto "impedir o início" quanto "terminar o que já existe" sob
  // uma única etiqueta aproximada — distinguir os dois sentidos com
  // precisão exigiria dois tipos de relação separados, o que não se
  // justifica ainda pelo volume de uso. Documentado como limitação
  // conhecida, não escondido.
  PREVENTS: { code: 'PREVENTS', label: 'impede/termina', inverse: 'PREVENTED_BY', combinesWith: ['PREVENTS'] },

  // SIMILAR — semelhança/analogia. Nunca implica identidade — por
  // design, mantém-se sempre como relação fraca, nunca combina
  // transitivamente com outras relações (analogias não se encadeiam
  // com segurança: "A parece-se com B" + "B parece-se com C" NÃO
  // garante "A parece-se com C").
  SIMILAR:  { code: 'SIMILAR',  label: 'é semelhante a', inverse: 'SIMILAR', combinesWith: [] },

  UNKNOWN:  { code: 'UNKNOWN',  label: '→',         inverse: 'UNKNOWN',  combinesWith: ['UNKNOWN'] },
};

// Detecta o tipo de relação a partir do verbo/cópula da proposição
// ============================================================================
// OPERADORES NATIVOS — mapa centralizado verbo→operador
// Substitui as listas ad-hoc anteriores. Cobre infinitivo E formas
// conjugadas mais comuns para evitar o gap "produz" vs "produzir".
// ============================================================================
const BUILTIN_VERB_OPERATORS = {
  // IS — equivalência/identidade
  'é':'IS', 'são':'IS', 'era':'IS', 'será':'IS', 'ser':'IS',
  'is':'IS', 'are':'IS', 'was':'IS', 'were':'IS',
  // CAUSES — causalidade/produção (infinitivo + conjugado)
  'causa':'CAUSES', 'causar':'CAUSES', 'provoca':'CAUSES', 'provocar':'CAUSES',
  'gera':'CAUSES', 'gerar':'CAUSES', 'origina':'CAUSES', 'originar':'CAUSES',
  'produz':'CAUSES', 'produzir':'CAUSES', 'cria':'CAUSES', 'criar':'CAUSES',
  'emite':'CAUSES', 'emitir':'CAUSES',
  'produces':'CAUSES', 'causes':'CAUSES', 'creates':'CAUSES', 'generates':'CAUSES',
  // HAS — posse/composição
  'tem':'HAS', 'ter':'HAS', 'têm':'HAS', 'possui':'HAS', 'possuir':'HAS',
  'has':'HAS', 'have':'HAS', 'contains':'HAS',
  // ENABLES — permissão/activação
  'permite':'ENABLES', 'permitir':'ENABLES', 'possibilita':'ENABLES', 'possibilitar':'ENABLES',
  'activa':'ENABLES', 'activar':'ENABLES', 'enables':'ENABLES', 'allows':'ENABLES', 'activates':'ENABLES',
  // REQUIRES — requisito/dependência
  'requer':'REQUIRES', 'requerer':'REQUIRES', 'necessita':'REQUIRES', 'necessitar':'REQUIRES',
  'precisa':'REQUIRES', 'precisar':'REQUIRES', 'requires':'REQUIRES', 'needs':'REQUIRES', 'depends':'REQUIRES',
  // OPPOSES — oposição/contradição
  'opõe':'OPPOSES', 'opor':'OPPOSES', 'contradiz':'OPPOSES', 'contradizer':'OPPOSES',
  'nega':'OPPOSES', 'negar':'OPPOSES', 'opposes':'OPPOSES', 'contradicts':'OPPOSES', 'negates':'OPPOSES',
  // PART_OF — composição/pertença
  'pertence':'PART_OF', 'pertencer':'PART_OF', 'integra':'PART_OF', 'integrar':'PART_OF',
  'belongs':'PART_OF', 'integrates':'PART_OF',
  // CONTAINS — continência explícita (distinto de HAS genérico)
  'contém':'CONTAINS', 'conter':'CONTAINS', 'contem':'CONTAINS',
  'engloba':'CONTAINS', 'englobar':'CONTAINS',
  // SIMILAR — semelhança/analogia (nunca implica identidade)
  'parece':'SIMILAR', 'parecer':'SIMILAR', 'assemelha':'SIMILAR', 'assemelhar':'SIMILAR',
  'lembra':'SIMILAR', 'lembrar':'SIMILAR',
  // PREVENTS (família destrutiva/preventiva) — CORRIGIDO: estes verbos NÃO
  // são CAUSES. "Água extingue fogo" é causalidade NEGATIVA — água não
  // produz fogo, água ACABA com o fogo. Mapear para CAUSES faria o
  // sistema renderizar "Água causa fogo", factualmente invertido. Este
  // erro foi apanhado por teste isolado antes de entrega, não em produção.
  'destrói':'PREVENTS', 'destruir':'PREVENTS', 'destruição':'PREVENTS',
  'extingue':'PREVENTS', 'extinguir':'PREVENTS', 'extinção':'PREVENTS',
  'apaga':'PREVENTS', 'apagar':'PREVENTS',
  'elimina':'PREVENTS', 'eliminar':'PREVENTS', 'eliminação':'PREVENTS',
  'impede':'PREVENTS', 'impedir':'PREVENTS',
  'bloqueia':'PREVENTS', 'bloquear':'PREVENTS',
  'interrompe':'PREVENTS', 'interromper':'PREVENTS',
  'remove':'PREVENTS', 'remover':'PREVENTS',
  'anula':'PREVENTS', 'anular':'PREVENTS',
  'destroys':'PREVENTS', 'extinguishes':'PREVENTS', 'eliminates':'PREVENTS',
  'blocks':'PREVENTS', 'prevents':'PREVENTS', 'removes':'PREVENTS',
};

// Verbos de estado/mudança tratados como IS para comparação semântica
const STATE_VERBS = ['parar','estagnar','mover','fluir','mudar','permanecer',
                      'continuar','cessar','persistir','stop','stagnate','flow','change'];

// ── SYNONYM REGISTRY ─────────────────────────────────────────────────────────
// Quando ensinas "produzir é emitir ou gerar", as três formas passam a
// resolver para o mesmo operador. Prioridade máxima na detecção — um
// sinónimo ensinado explicitamente pesa mais do que o mapa nativo.
const SynonymRegistry = (() => {
  const _verbToOperator = new Map(); // forma verbal → código do operador
  const _groups         = new Map(); // operador → Set de formas que o activam

  function register(verbForms, operatorCode, strength = 1.0) {
    if (!RelationTypes[operatorCode]) return false;
    if (!_groups.has(operatorCode)) _groups.set(operatorCode, new Set());
    for (const v of verbForms) {
      const vLower = v.toLowerCase();
      _verbToOperator.set(vLower, { operator: operatorCode, strength });
      _groups.get(operatorCode).add(vLower);
    }
    return true;
  }

  function resolveOperator(verbForm) {
    const entry = _verbToOperator.get((verbForm || '').toLowerCase());
    return entry ? entry.operator : null;
  }

  function resolveStrength(verbForm) {
    const entry = _verbToOperator.get((verbForm || '').toLowerCase());
    return entry ? entry.strength : 1.0;
  }

  function synonymsOf(operatorCode) {
    return Array.from(_groups.get(operatorCode) || []);
  }

  function size() { return _verbToOperator.size; }

  return { register, resolveOperator, resolveStrength, synonymsOf, size };
})();

// Resolve o operador nativo de UM verbo isolado (infinitivo ou conjugado)
function resolveBuiltinOperator(verbForm) {
  return BUILTIN_VERB_OPERATORS[(verbForm || '').toLowerCase()] || null;
}

const ARTIGOS = new Set(['o','a','os','as','um','uma','uns','umas']);

function detectRelationType(tokens) {
  const forms = tokens.map(t => t.form.toLowerCase());

  // 1. Sinónimos ensinados explicitamente — prioridade máxima
  for (const f of forms) {
    const synOp = SynonymRegistry.resolveOperator(f);
    if (synOp) return RelationTypes[synOp];
  }

  // 2. Operadores nativos (infinitivo + conjugado)
  for (const f of forms) {
    const builtinOp = resolveBuiltinOperator(f);
    if (builtinOp) return RelationTypes[builtinOp];
  }

  // 3. Marcador causal genérico do tokenizer
  if (tokens.some(t => t.roles && t.roles.isCausal))
    return RelationTypes.CAUSES;

  // 4. Verbos de estado/mudança → IS
  if (forms.some(f => STATE_VERBS.includes(f)))
    return RelationTypes.IS;

  // 5. Defesa em profundidade — 'e' isolado em frase curta como cópula residual
  if (forms.includes('e') && tokens.length >= 3) {
    const eIdx = forms.indexOf('e');
    if (eIdx > 0 && eIdx < forms.length - 1 && tokens.length <= 4) {
      return RelationTypes.IS;
    }
  }

  return RelationTypes.UNKNOWN;
}

// ============================================================================
// OPERAÇÃO PEDIDA — decide, antes de tocar na memória, o que a mensagem faz.
//   perguntar → só lê;  supor → fica pendente, nunca serve de premissa;
//   ensinar   → guarda; comando → tratado pelo CommandParser (corrigir, etc.)
// Na dúvida entre perguntar e ensinar, não guarda: uma pergunta guardada como
// facto é pior do que uma frase que tem de ser repetida.
// ============================================================================
const PERGUNTA_INICIAL = /^(e |mas |então )?(o que|o quê|qual|quais|quem|quant[oa]s?|onde|aonde|porquê|por que|para que|de que|do que|a que|em que|será que|explica(-me| me)?|descreve(-me)?|fala-me|fala me|what|who|where|which|why|how)(?=[\s,]|$)/i;
const HIPOTESE = /(^|[\s,])(talvez|se calhar|possivelmente|provavelmente|suponho que|supõe que|suponhamos que|imagina que|acho que|pode ser que|hipótese:|maybe|perhaps)(?=[\s,]|$)[\s,]*/i;

function classificarOperacao(texto) {
  const t = String(texto || '').trim();
  if (t.startsWith('/')) return { operacao: 'comando', texto: t };
  // "Quem tem asas voa." é uma regra, e não uma pergunta
  if (!t.includes('?') && /^(quem|o que) /i.test(t) && Interprete.eRegra(t)) return { operacao: 'ensinar', texto: t };
  if (t.includes('?') || PERGUNTA_INICIAL.test(t) || /^compara (?:[oa]s? )?\S+ (?:com|e) /i.test(t)) return { operacao: 'perguntar', texto: t };
  if (HIPOTESE.test(t)) return { operacao: 'supor', texto: t.replace(HIPOTESE, '$1').trim() };
  return { operacao: 'ensinar', texto: t };
}

// ============================================================================
// PROPOSITION STORE
// Guarda proposições completas com tipo de relação e proveniência.
// Persiste no IndexedDB via tabela 'propositions'.
// ============================================================================
const PropositionStore = (() => {

  // Cache em memória — evita IDB constante
  const _props  = new Map(); // id → Proposition
  let   _nextId = 1;

  // Índices para busca rápida
  const _bySubject   = new Map(); // subjectForm → Set<id>
  const _byPredicate = new Map(); // predicateForm → Set<id>
  const _byRelation  = new Map(); // relationType → Set<id>
  // Estrutura de uma proposição
  // polarity: +1 = afirmativa ("X é Y"), -1 = negativa ("X não é Y")
  function makeProp(subject, predicate, object, relation, opts = {}) {
    return {
      id:           'p_' + (_nextId++) + '_' + Date.now(),
      subject:      subject,
      predicate:    predicate,
      object:       object,
      relation:     relation.code,
      relationLabel:relation.label,
      polarity:     opts.polarity != null ? opts.polarity : 1, // +1 ou -1
      confidence:   opts.confidence || 1.0,
      source:       opts.source    || 'taught',
      cycle:        opts.cycle     || 0,
      createdAt:    Date.now(),
      fireCount:    0,
      lastUsed:     Date.now(),
      verified:     opts.verified !== false,
      psiSubject:   opts.psiSubject   || null,
      psiObject:    opts.psiObject    || null,
      derivedFrom:  opts.derivedFrom || null,
      // Estado do ciclo de vida: 'active' | 'deprecated' | 'disputed'
      // deprecated = candidata a remoção pelo Dream Cycle, não imediata
      // disputed   = contradita por uma correcção explícita, mantida para auditoria
      state:        opts.state || 'active',
      deprecatedAt: null,
      // Cadeia de correcção: liga proposições substituídas e substituintes
      supersedes:     opts.supersedes     || null, // id da proposição que esta substitui
      supersededBy:   null,                          // preenchido quando outra a substitui
      // Cláusula de contexto/situação extraída da frase original, se existir
      // ("Em casa" em "Em casa, o fogo destrói tudo"). Camada 4 do ensino
      // por camadas — situações específicas, não regras gerais.
      context:        opts.context || null,
      // Modificador de sintagma nominal composto ("aplicação DE calor")
      // — preservado quando detectado, mesmo não fazendo parte do SPO principal
      qualifier:      opts.qualifier || null,
      // Estado epistémico, persistido com a proposição:
      //   ensinado | inferido | corrigido | contestado | pendente
      // Só 'ensinado' e 'inferido' servem para responder e para inferir.
      epistemic:      opts.epistemic || (opts.source === 'inferred' ? 'inferido' : 'ensinado'),
      pendingReason:  opts.pendingReason || null,
      conflictsWith:  null, // id da afirmação oposta, enquanto não for esclarecida
      quarantined:    false,
      // Como a frase foi lida (ver aio-patch-interprete.js)
      preposicao:     opts.preposicao || null,
      quantificador:  opts.quantificador || null,
      parcial:        !!opts.parcial,       // vale só para alguns casos: nunca é regra geral
      tempo:          opts.tempo || null,   // null = presente; r, i, f, c = passado, futuro, condicional
      complementos:   opts.complementos || [],
      desconhecidas:  opts.desconhecidas || [], // palavras guardadas como foram escritas
      superficie:     opts.superficie || null,  // { s, v, o, neg } tal como a pessoa disse
      frase:          opts.frase || null,
      // Numa regra ("todo o X que A é Y"), o que tem de se verificar para valer
      condicoes:      opts.condicoes || null,
      // Quem o afirmou, sem repetições, e a qualidade do que foi dito (0 a 1).
      // A confiança sai daqui; fireCount conta o uso e não entra na conta.
      fontes:         opts.fontes || null,
      qualidade:      opts.qualidade ?? 1,
      regra:          opts.regra || null,   // regra do catálogo, nas conclusões
      history:        [],   // mudanças de estado: { ts, de, para, motivo, confianca }
    };
  }

  // ── CONFIANÇA ───────────────────────────────────────────────────────────────
  // c = qualidade · n / (n + m + k), com n fontes independentes a favor e m
  // contra. Uma pessoa a dizer dez vezes o mesmo é uma fonte só. Rever um facto
  // de propósito (/correct, /confirmar) conta uma vez como verificação.
  // k é um ponto de partida experimental: com 0,25, uma fonte dá 80%.
  const K_CONFIANCA = 0.25;
  const FONTE_PESSOA = 'utilizador', FONTE_REVISAO = 'revisão explícita';
  const _fontes = p => p?.fontes?.length || 1;
  function _reavaliar(p) {
    const contra = p.epistemic === 'contestado' && _props.get(p.conflictsWith);
    const n = _fontes(p), m = contra ? _fontes(contra) : 0;
    p.confidence = +((p.qualidade ?? 1) * n / (n + m + K_CONFIANCA)).toFixed(3);
    return p;
  }
  function _novaFonte(p, fonte) {
    p.fontes = p.fontes || [FONTE_PESSOA];
    if (p.fontes.includes(fonte)) return false;
    p.fontes.push(fonte);
    return true;
  }

  function _usable(p) {
    return !!p && p.state === 'active' && !p.quarantined &&
           (p.epistemic === 'ensinado' || p.epistemic === 'inferido');
  }

  // Única via de mudança de estado: regista a origem da mudança e persiste.
  function _setState(p, para, motivo) {
    p.history = p.history || [];
    p.history.push({ ts: Date.now(), de: p.epistemic, para, motivo, confianca: p.confidence });
    p.epistemic     = para;
    p.disputed      = para === 'contestado' || para === 'corrigido';
    p.pendingReason = para === 'pendente' ? motivo : null;
    if (para !== 'contestado') p.conflictsWith = null;
    _persistProp(p);
  }

  // Uma conclusão não fica confirmada sem as suas premissas.
  function _suspendDependents(id, motivo) {
    let n = 0;
    for (const p of _props.values()) {
      if (p.epistemic !== 'inferido' || !p.derivedFrom?.includes(id)) continue;
      _setState(p, 'pendente', motivo);
      n += 1 + _suspendDependents(p.id, motivo);
    }
    return n;
  }

  // Chave de comparação: sem maiúsculas, com cada nome conhecido no singular
  // Só para comparar: uma palavra desconhecida também conta no plural
  // O léxico traz alguns plurais como palavras próprias ("mamíferos", "felinos"). São o
  // mesmo conceito que o singular, menos onde o plural é outra coisa.
  const PLURAL_PROPRIO = new Set(['férias','caldas','copas','papas','pénis','rés','melhoras','honorários','tratos','artes','damas']);
  const _nominal = w => { const a = Lexico.analisar(w); return !!a && (a.nome || a.adjectivo); };
  const _singular = w => { if (w === 'mais' || w === 'menos') return w; const s = Lexico.singular(w), curto = w.slice(0, -1); return s === w && /[aeiouáéíóúê]s$/.test(w) && !PLURAL_PROPRIO.has(w) && _nominal(curto) && Lexico.singular(curto) === curto ? curto : s === w && w.length > 3 && !Lexico.analisar(w) ? w.replace(/s$/, '') : s; };
  const _chaves = new Map();
  function _chave(x) {
    x = String(x || '');
    let k = _chaves.get(x);
    if (k === undefined) {
      if (_chaves.size > 20000) _chaves.clear();
      _chaves.set(x, k = _calcularChave(x));
    }
    return k;
  }
  function _calcularChave(x) {
    // "noventa e cinco luas" e "95 luas" são o mesmo; "1 lua" é "uma lua"
    if (!x.includes('_') && /\d|\s/.test(x)) x = Numeros.canonico(x).replace(/^1 (?=\p{L})/u, '');
    return x.toLowerCase().replace(/^entity_person_/, '').split(/\s+/).map(_singular).join(' ');
  }
  const VAZIAS = new Set([...ARTIGOS, 'de','do','da','dos','das','e','ou','em','no','na','nos','nas','com','por','para','que']);
  const _palavras = x => _chave(x).split(' ').filter(w => !VAZIAS.has(w));

  function _index(prop) {
    const s = _chave(prop.subject);
    const r = prop.relation;

    if (!_bySubject.has(s))   _bySubject.set(s, new Set());
    if (!_byRelation.has(r))  _byRelation.set(r, new Set());

    _bySubject.get(s).add(prop.id);
    _byRelation.get(r).add(prop.id);

    if (prop.object) {
      // pelo todo e por cada palavra: "água sólida" encontra-se por "água"
      for (const o of new Set([_chave(prop.object), ..._palavras(prop.object)])) {
        if (!_byPredicate.has(o)) _byPredicate.set(o, new Set());
        _byPredicate.get(o).add(prop.id);
      }
    }
  }

  // Compara duas formas: iguais, ou só com plural/género diferente. O género só
  // é ignorado entre adjectivos ("fina"/"fino"); a semelhança de letras não
  // serve, porque aproxima "legal" de "ilegal".
  function _sameForm(a, b, adjectivos = false) {
    a = (a || '').toLowerCase(); b = (b || '').toLowerCase();
    if (a === b || _chave(a) === _chave(b)) return true;
    const raiz = x => x.replace(/[oa]s?$/, '');
    return adjectivos && a.length > 3 && raiz(a) === raiz(b);
  }

  // Proposições que falam da mesma afirmação, com qualquer polaridade ou estado.
  // Contextos diferentes não se contradizem: "em casa" não é uma regra geral.
  function _sameClaim(c) {
    const familia = r => r === 'CATEGORY' ? 'IS' : r;
    const ids = _bySubject.get(_chave(c.subject)) || new Set();
    const extras = x => (x.complementos || []).join(' ').toLowerCase();
    // "Alguns são" e "nem todos são" não se contradizem; "todos são" e "nem todos são", sim
    const mesmoAlcance = p => p.polarity === c.polarity
      ? !!p.parcial === !!c.parcial && (!c.parcial || p.quantificador === c.quantificador)
      : !(p.parcial && c.parcial) && (!!p.parcial === !!c.parcial || /^(todos|nenhum)$/.test((p.parcial ? c : p).quantificador || ''));
    return Array.from(ids).map(id => _props.get(id)).filter(p => p && p.state !== 'archived' && mesmoAlcance(p) &&
      (p.preposicao || null) === (c.preposicao || null) && (p.tempo || null) === (c.tempo || null) && extras(p) === extras(c) &&
      familia(p.relation) === familia(c.relation.code) && Raciocinio.quantoDe(p) === Raciocinio.quantoDe(c) &&
      (p.relation === c.relation.code || p.polarity !== c.polarity) &&
      (p.context || '').toLowerCase() === (c.context || '').toLowerCase() &&
      (p.qualifier || '').toLowerCase() === (c.qualifier || '').toLowerCase() &&
      _sameForm(p.object, c.object, p.psiObject?.morphClass === 'ADJETIVO' && c.psiObject?.morphClass === 'ADJETIVO'));
  }

  function _add(c, opts) {
    const prop = makeProp(c.subject, c.predicate || null, c.object, c.relation, { ...opts,
      polarity: c.polarity, psiSubject: c.psiSubject, psiObject: c.psiObject,
      context: c.context, qualifier: c.qualifier, preposicao: c.preposicao, quantificador: c.quantificador, parcial: c.parcial,
      tempo: c.tempo, complementos: c.complementos, desconhecidas: c.desconhecidas, superficie: c.superficie, frase: c.frase, condicoes: c.condicoes });
    if (prop.fontes) _reavaliar(prop);
    _props.set(prop.id, prop);
    _index(prop);
    _persistProp(prop);
    return prop;
  }

  // Guarda uma afirmação feita por uma pessoa. Ponto único de escrita para
  // teach() e teachStructured().
  // opts.correction: instrução explícita, vence o que lhe é oposto.
  // opts.hypothesis: fica pendente e não afecta mais nada.
  // opts.fonte: de onde vem a afirmação, quando não é da pessoa que escreve.
  function _commit(c, opts = {}) {
    const claims = _sameClaim(c);
    const same   = claims.find(p => p.polarity === c.polarity);
    const opposed = claims.filter(p => p.polarity !== c.polarity);
    const fonte = opts.fonte || FONTE_PESSOA, qualidade = opts.confidence || 1.0;
    const base   = { confidence: 1, qualidade, source: 'taught', cycle: opts.cycle || 0, fontes: [fonte] };
    const novo   = extra => { const p = _add(c, { ...base, fontes: extra ? [fonte, extra] : [fonte] }); return p; };

    if (opts.hypothesis) {
      return same || _add(c, { ...base, source: 'hypothesis', confidence: 0.3, verified: false,
        epistemic: 'pendente', pendingReason: 'hipótese por confirmar', fontes: null });
    }

    // A pessoa disse-o agora por estas palavras: são elas que se repetem, e não as
    // de uma conclusão ou de uma versão anterior com um erro de escrita
    const redizer = p => { if (c.superficie) { p.superficie = c.superficie; p.frase = c.frase; p.predicate = c.predicate; p.relationLabel = c.relation.label; } };
    const confirm = (p, motivo) => {
      if (p.source !== 'taught') p.fontes = [fonte];
      p.source = 'taught'; p.verified = true; p.quarantined = false; p.derivedFrom = null; p.regra = null;
      p.state = 'active'; p.deprecatedAt = null; p.supersededBy = null;
      p.qualidade = qualidade; redizer(p);
      _novaFonte(p, fonte); if (opts.correction) _novaFonte(p, FONTE_REVISAO);
      _setState(p, 'ensinado', motivo);
      _reavaliar(p); _persistProp(p);
      return p;
    };

    if (opts.correction) {
      const prop = !same ? novo(FONTE_REVISAO) : confirm(same, 'correcção explícita');
      opposed.filter(p => p.epistemic !== 'corrigido').forEach(p => api.disputeProp(p, prop.id));
      return prop;
    }

    if (same?.epistemic === 'corrigido')
      return { conflict: true, corrected: true, existingProp: same, subject: c.subject, object: c.object, relation: c.relation.code };

    const rivals = opposed.filter(p => p.source === 'taught' && !p.quarantined && p.state === 'active' &&
      (p.epistemic === 'ensinado' || p.epistemic === 'contestado'));

    if (rivals.length > 0) {
      const rival = rivals[0];
      const mine  = same || novo();
      const nova  = rival.epistemic !== 'contestado' || mine.epistemic !== 'contestado';
      if (nova) {
        // As duas afirmações ficam guardadas, com a sua origem e confiança.
        // O que é suspenso é só o que depende delas.
        for (const [p, q] of [[rival, mine], [mine, rival]]) {
          _setState(p, 'contestado', 'afirmação oposta por esclarecer');
          p.conflictsWith = q.id;
          _reavaliar(p); // a confiança anterior fica no histórico
          _persistProp(p);
          _suspendDependents(p.id, 'premissa contestada');
        }
      }
      return { conflict: true, isNew: nova, existingProp: rival, counterProp: mine,
        attemptedPolarity: c.polarity, subject: c.subject, object: c.object, relation: c.relation.code };
    }

    // Um facto ensinado vale mais do que uma conclusão do próprio agente
    opposed.filter(p => p.epistemic === 'inferido').forEach(p => {
      _setState(p, 'pendente', 'contrariada por um facto ensinado');
      _suspendDependents(p.id, 'premissa suspensa');
    });

    if (!same) return novo();
    if (!_usable(same) || same.source !== 'taught') return confirm(same, 'ensinado por uma pessoa');

    // Repetir a mesma frase não é evidência nova: conta o uso, não a confiança.
    // Só uma fonte diferente a faz subir.
    if (_novaFonte(same, fonte)) _reavaliar(same);
    redizer(same);
    same.fireCount++;
    same.lastUsed = Date.now();
    _persistProp(same);
    return same;
  }

  // Extrai sujeito, predicado, objecto E POLARIDADE de uma sequência de tokens
  // A polaridade vem de roles.isNeg / roles.underNegation já calculados
  // pelo SemanticTokenizer — só precisava de chegar até aqui, e agora chega.
  // FIX: um token de uma só letra maiúscula (raw) é provavelmente um
  // símbolo/variável real (elemento químico, incógnita) — não deve ser
  // descartado só por ser curto. Ex: "T", "X", "H", "O" em contextos
  // científicos ou algébricos.
  function _isLikelySymbol(t) {
    return t.raw && /^[A-ZÁÉÍÓÚÀÂÊÔ]$/.test(t.raw);
  }

  const PREPOSICOES = new Set(['de','do','da','dos','das','a','ao','à','aos','às']);
  const NAO_CONCEITO = new Set([...ARTIGOS, ...PREPOSICOES,
    'em','na','no','nas','nos','num','numa','duma','dum','durante','quando','se','entre','sob','perante','ante','após','apos','in','at','during','when','if','while',
    'não','nem','nunca','jamais','sem','no','not','e','ou','mas','que','quê','qual','quais','quem','quanto','quantos','quantas',
    'onde','como','porquê','porque','também','isso','isto','todos','todas','nenhum','nenhuma']);
  function _isConcept(form) {
    if (!form) return false;
    const f = form.toLowerCase();
    const verboConjugado = resolveBuiltinOperator(f) && !/(ar|er|ir|or|ção)$/.test(f);
    return !NAO_CONCEITO.has(f) && !verboConjugado;
  }

  // Frase mínima: [artigo] X [não] VERBO [preposição] [artigo] Y, sem mais nada.
  // A posição chega, e não depende da classe gramatical, que falha muito.
  function _extractSimple(tokens) {
    const w = tokens.filter((t, i) => !ARTIGOS.has(t.form) || (i > 0 && t.form === 'a' && resolveBuiltinOperator(tokens[i-1].form) === 'PART_OF'));
    let i = 0;
    const s = w[i++];
    const neg = ['não','nunca'].includes(w[i]?.form) ? !!w[i++] : false;
    const v = w[i++];
    if (!v || !(SynonymRegistry.resolveOperator(v.form) || resolveBuiltinOperator(v.form))) return null;
    if (w.length > i + 1 && PREPOSICOES.has(w[i].form)) i++;
    const o = w[i++];
    if (!o || i !== w.length || !_isConcept(s.form) || !_isConcept(o.form)) return null;
    return { subject: s.form, predicate: v.form, object: o.form,
      psiSubject: s.psi || null, psiObject: o.psi || null, polarity: neg ? -1 : 1 };
  }

  function _extractSPO(tokens, enrichedTokens) {
    const toks = enrichedTokens || tokens;
    const simples = _extractSimple(toks);
    if (simples) return simples;
    const meaningful = toks.filter(t =>
      !t.roles?.isStop && (t.form?.length > 1 || _isLikelySymbol(t))
    );

    let subject = null, predicate = null, object = null;

    // FIX: "causa" (e qualquer futuro homónimo verbo/substantivo) está
    // classificado como SUBSTANTIVO (NOUN_EXCEPTIONS, ver aio-worker-v4.js)
    // E é simultaneamente gatilho da relação CAUSES (BUILTIN_VERB_OPERATORS)
    // E é a própria etiqueta textual dessa relação ("causa"). Sem esta
    // defesa, "causa" podia ser escolhida como sujeito e também determinar
    // a relação, produzindo frases tautológicas do tipo "Causa causa X".
    // Prioriza candidatos que NÃO sejam gatilho de relação; só recorre a
    // um gatilho como sujeito se for genuinamente a única opção disponível.
    const nonTriggerFirst = meaningful.filter(t => {
      const mc = t.psi?.morphClass || '';
      const isNounLike = ['SUBSTANTIVO','PRONOME','PROPRIO','ACRONIMO','VERBO_INF'].includes(mc);
      const isTrigger   = typeof BUILTIN_VERB_OPERATORS !== 'undefined' && (t.form in BUILTIN_VERB_OPERATORS);
      return isNounLike && !isTrigger;
    });
    if (nonTriggerFirst.length > 0) {
      subject = nonTriggerFirst[0];
    } else {
      for (const t of meaningful) {
        const mc = t.psi?.morphClass || '';
        if (['SUBSTANTIVO','PRONOME','PROPRIO','ACRONIMO','VERBO_INF'].includes(mc)) {
          if (!subject) { subject = t; break; }
        }
      }
    }

    for (const t of meaningful) {
      const mc = t.psi?.morphClass || '';
      if (mc.startsWith('VERBO') && t !== subject) {
        if (!predicate) { predicate = t; continue; }
      }
    }

    // Objecto: inclui tokens sob negação — a negação define a POLARIDADE,
    // não exclui o objecto
    if (predicate) {
      const predIdx = meaningful.indexOf(predicate);
      const afterPred = meaningful.slice(predIdx + 1).filter(t => !t.roles?.isCausal);
      if (afterPred.length > 0) object = afterPred[0];
    }

    // FIX: cópula implícita — "Parar [é] contínuo" sem verbo "é" escrito.
    // Se não há objecto distinto do predicado, o "predicado" detectado é na
    // verdade o complemento de uma relação implícita (normalmente IS).
    // Evita a colisão onde object === predicate (mesmo token duplicado).
    if (!object && predicate && predicate !== subject) {
      object    = predicate;
      predicate = null; // a relação fica a cargo do RelationType detectado
    }

    // FIX: o fallback de sujeito nunca deve escolher o mesmo token já
    // atribuído ao predicado — evita {subject:X, predicate:X} duplicado
    if (!subject && meaningful.length > 0) {
      subject = meaningful.find(t => t !== predicate) || meaningful[0];
    }
    if (!object  && meaningful.length > 1) {
      const candidate = meaningful[meaningful.length - 1];
      if (candidate !== subject) object = candidate;
    }

    // ── Determina polaridade da proposição ─────────────────────────────────
    // Negativa se: há um marcador de negação ANTES do predicado ou objecto,
    // ou se o predicado/objecto está marcado underNegation pelo tokenizer
    let polarity = 1;
    const hasNegMarker = meaningful.some(t => t.roles?.isNeg);
    const predUnderNeg = predicate?.roles?.underNegation;
    const objUnderNeg  = object?.roles?.underNegation;

    if (hasNegMarker && (predUnderNeg || objUnderNeg || !predicate)) {
      polarity = -1;
    }
    // Caso "X não Y" sem verbo cópula claro (negação adjacente ao objecto)
    if (hasNegMarker && !predUnderNeg && !objUnderNeg && predicate) {
      // Verifica se o negador está logo antes do predicado na sequência original
      const negIdx  = meaningful.findIndex(t => t.roles?.isNeg);
      const predIdx = meaningful.indexOf(predicate);
      if (negIdx >= 0 && negIdx < predIdx) polarity = -1;
    }

    return {
      subject:   subject?.form   || null,
      predicate: predicate?.form || null,
      object:    object?.form    || null,
      psiSubject: subject?.psi   || null,
      psiObject:  object?.psi    || null,
      polarity,
    };
  }

  // ── Da leitura da frase para a memória ──────────────────────────────────────
  // Uma relação só é uma das nativas se o verbo e a preposição corresponderem:
  // "precisa de luz" é REQUIRES, "produz em Angola" não é CAUSES. As outras
  // guardam o próprio verbo, sem lhe atribuir significado.
  const PREP_NATIVA = { REQUIRES: ['de'], PART_OF: ['a', 'de', 'em'], OPPOSES: ['a'], SIMILAR: ['a', 'com'], CATEGORY: ['de'] };
  function _relacaoDe(v) {
    const palavra = v.superficie.split(' ').at(-1), base = v.lema.replace(/-se$/, '');
    const codigo = v.codigo || (v.modal || v.comparacao || base.includes(' ') ? null
      : SynonymRegistry.resolveOperator(palavra) || SynonymRegistry.resolveOperator(base) || resolveBuiltinOperator(base) || resolveBuiltinOperator(palavra));
    const nativa = codigo && (!v.prep || PREP_NATIVA[codigo]?.includes(v.prep));
    const label = v.superficie + (v.prep ? ' ' + v.prep : '');
    return nativa ? { ...RelationTypes[codigo], label } : { code: v.lema, label, livre: true };
  }

  const _pessoa = x => x.pronome === 'eu' ? EntityFrame.USER_ID : /^(tu|você)$/.test(x.pronome || '') ? EntityFrame.SELF_ID : x.texto;

  function _claimDe(a, frase) {
    const ancora = x => x && anchorPsi({ form: x.texto.split(' ')[0], roles: {}, semanticWeight: 0.85 });
    const quant = a.quantificador;
    return {
      subject: _pessoa(a.sujeito), predicate: a.verbo.lema, object: a.objecto ? _pessoa(a.objecto) : null, relation: _relacaoDe(a.verbo),
      polarity: a.negada ? -1 : 1, psiSubject: ancora(a.sujeito), psiObject: ancora(a.objecto), context: a.contexto, qualifier: null,
      condicoes: a.condicoes?.map(x => { const { predicate, object, relation, polarity, preposicao, complementos, superficie } = _claimDe(x, ''); return { predicate, object, relation: relation.code, polarity, preposicao, complementos, superficie }; }) || null,
      preposicao: a.verbo.prep, quantificador: quant, parcial: a.parcial, tempo: a.verbo.tempo, complementos: a.complementos, frase,
      superficie: { s: a.sujeito.superficie, v: a.verbo.superficie, o: a.objecto?.superficie || null, neg: a.negada && !/^(nenhum|nem)/.test(quant || '') ? a.verbo.negacao || 'não' : '' },
    };
  }

  // O que foi dito antes, para "ele", "ela", "também" e "o fogo não"
  let _discurso = [];

  function _ensinarTexto(texto, opts) {
    const lido = Interprete.ler(texto, _discurso);
    self._leitura = lido;
    const claims = lido.afirmacoes.map(a => ({ ..._claimDe(a, texto.trim()), desconhecidas: lido.desconhecidas }))
      .filter(c => !(c.object && _chave(c.subject) === _chave(c.object)));
    if (claims.length === 0) return null;
    if (opts.dryRun || opts.correction || opts.hypothesis) {
      if (claims.length > 1) return null; // corrigir e confirmar tratam uma só afirmação
      return opts.dryRun ? { dryRun: true, claim: claims[0] } : _commit(claims[0], opts);
    }
    _discurso = Object.assign(Interprete.referentes(lido.afirmacoes), { ultima: lido.ultima });
    const feitas = claims.map(c => _commit(c, opts));
    self._definicao = null;
    if (claims.length === lido.afirmacoes.length) for (const d of lido.definicoes || []) {
      const [genero, ...partes] = feitas.slice(d.inicio, d.fim);
      if (!genero || genero.conflict) continue;
      const mesmas = partes.filter((p, i) => { const c = claims[d.inicio + 1 + i]; return !p.conflict && _chave(c.subject) === _chave(claims[d.inicio].subject) && !c.parcial && !c.context; });
      // Uma segunda definição junta condições à primeira; uma condição corrigida deixa de contar
      const antes = genero.definicao || { frases: [], partes: [], ilegivel: [], completa: false };
      genero.definicao = { frases: [...antes.frases.filter(f => f.texto !== d.frase), { texto: d.frase, partes: mesmas.map(p => p.id) }], partes: [...new Set([...antes.partes, ...mesmas.map(p => p.id)])],
        ilegivel: [...new Set([...antes.ilegivel, ...d.ilegivel])], completa: antes.completa || !d.soNecessaria };
      _persistProp(genero);
      self._definicao = { genero, frase: d.frase, condicoes: mesmas, ilegivel: d.ilegivel, soNecessaria: d.soNecessaria };
    }
    return feitas.find(r => r.conflict) || (feitas.length === 1 ? feitas[0] : { varias: true, props: feitas });
  }

  // ── API pública ─────────────────────────────────────────────────────────────

  // Adiciona uma proposição ensinada directamente
  function teach(tokens, enrichedTokens, opts = {}) {
    const rawInput = opts.rawInput || '';

    // ── PRIORIDADE 1: declaração de sinonímia ("produzir é emitir ou gerar") ──
    // Interpretar e corrigir tratam uma só afirmação: sem atalhos de escrita
    const single  = opts.dryRun || opts.correction || opts.hypothesis;
    const verbos  = single || !rawInput ? null : Interprete.sinonimos(rawInput);
    const op = verbos && verbos.slice(1).map(v => SynonymRegistry.resolveOperator(v) || resolveBuiltinOperator(v)).find(Boolean);
    if (op) {
      SynonymRegistry.register(verbos, op, opts.confidence || 1.0);
      return { synonymRegistered: true, operator: op, verbs: verbos };
    }

    // Texto de uma pessoa: só o intérprete o lê. Os comandos (/mean, /catgmn)
    // chegam já divididos em três partes e seguem o caminho de baixo.
    if (rawInput && !opts.forceRelation) return _ensinarTexto(rawInput, opts);

    // ── Pipeline normal de extracção SPO ────────────────────────────────────────
    const spo      = _extractSPO(tokens, enrichedTokens);
    if (!spo.subject) return null;
    // Uma extracção com "não", "que" ou um verbo no lugar de um conceito falhou.
    // Guardar isso corrompe a memória; é preferível não guardar.
    if (!_isConcept(spo.subject) || (spo.object && !_isConcept(spo.object))) {
      console.warn('[PropStore] Extracção inválida, não guardada:', spo.subject, '/', spo.object);
      return null;
    }

    // FIX: bloqueia auto-referência também no caminho de linguagem natural —
    // "Cor é um tipo de cor" nunca deveria ser persistida. Mesma protecção
    // já aplicada em teachStructured() para dados importados.
    if (spo.object && spo.subject.toLowerCase() === spo.object.toLowerCase()) {
      console.warn('[PropStore] Bloqueado (auto-referencial):', spo.subject, '~', spo.object);
      return null;
    }

    // FIX: permite forçar a relação directamente (usado por /catgmn para
    // CATEGORY, que não tem um verbo-gatilho único em português — "é um
    // tipo de" é multi-palavra e não passa pela detecção automática)
    const relation = opts.forceRelation && RelationTypes[opts.forceRelation]
      ? RelationTypes[opts.forceRelation]
      : detectRelationType(enrichedTokens || tokens);

    // FIX ALARGADO: bloqueia ensino de relações UNKNOWN de forma mais ampla.
    // Antes, só bloqueava quando NÃO havia objecto — mas "A água extingue
    // o fogo" TEM objecto ("fogo"), e "extingue" nunca foi reconhecido como
    // gatilho de relação (vocabulário incompleto). Isso deixava passar
    // proposições como {água, UNKNOWN, fogo} com confiança 100%, renderizadas
    // como "Água → Fogo" — factualmente vazias mas persistidas como se
    // fossem conhecimento real, poluindo /why e /reconcile.
    //
    // A rede de segurança correcta não é tentar cobrir todo o vocabulário
    // possível (sempre incompleto) — é nunca ensinar uma relação não
    // reconhecida, mesmo com objecto presente, A MENOS que tenha sido
    // forçada explicitamente (/catgmn, /mean) onde o humano já confirmou
    // a relação por fora do texto.
    if (relation.code === 'UNKNOWN' && !opts.forceRelation) {
      console.warn('[PropStore] Relação não reconhecida — não ensinado:',
        spo.subject, '(verbo desconhecido)', spo.object || '(sem objecto)');
      return null;
    }

    const claim = { ...spo, relation, context: null, qualifier: null };
    if (opts.dryRun) return { dryRun: true, claim };

    const result = _commit(claim, opts);
    if (result.conflict) {
      console.warn('[PropStore] CONFLITO:', spo.subject, relation.code, spo.object);
      return result;
    }
    return result;
  }

  // Lê uma frase sem escrever. Passa pelos mesmos patches que o ensino, para
  // que os nomes sejam resolvidos da mesma maneira.
  function parse(texto) {
    if (!String(texto || '').trim()) return null;
    const tokens = SemanticTokenizer.extract(texto);
    const enriched = typeof CompositionalWeight !== 'undefined' ? CompositionalWeight.compute(tokens).tokens : tokens;
    const r = api.teach(tokens, enriched, { dryRun: true, rawInput: texto });
    return r?.dryRun ? { claim: r.claim, tokens, enriched } : null;
  }

  // A proposição guardada que diz exactamente isto, ou null
  function find(claim) {
    return _sameClaim(claim).find(p => p.polarity === claim.polarity) || null;
  }

  // ============================================================================
  // TEACH STRUCTURED — entrada de conhecimento já resolvido (JSON de currículo)
  // Percorre o MESMO caminho estrutural que teach(): _commit, makeProp,
  // _index, _persistProp — a única coisa que salta é a extracção de
  // linguagem natural (_extractSPO, detectRelationType), porque os dados já
  // chegam com subject/relation/object resolvidos. Isto é deliberado: dados
  // importados usam source:'taught' e por isso têm de obedecer às mesmas
  // regras de conflito, verificação e persistência que qualquer facto
  // ensinado interactivamente — nenhum atalho na validação.
  //
  // entry: { subject, relation, object, qualifier?, context?, strength?,
  //          polarity? }
  // Devolve: { ok, prop? , conflict?, existingProp?, reason? }
  // ============================================================================
  function teachStructured(entry, opts = {}) {
    if (!entry || !entry.subject || !entry.relation) {
      return { ok: false, reason: 'missing_subject_or_relation' };
    }
    const relationObj = RelationTypes[entry.relation];
    if (!relationObj) {
      return { ok: false, reason: 'unknown_relation:' + entry.relation };
    }

    const subject  = String(entry.subject).toLowerCase();
    const object   = entry.object != null ? String(entry.object).toLowerCase() : null;
    const polarity = entry.polarity != null ? entry.polarity : 1;

    // FIX: bloqueia proposições auto-referenciais NA ESCRITA, não só na
    // selecção de resposta. Antes desta correcção, "cor é um tipo de cor"
    // (CATEGORY, subject===object) podia ser persistida — só era filtrada
    // depois, em selectBest(), quando havia alternativa. Isso deixava a
    // tautologia visível em /why e a contaminar /reconcile, mesmo nunca
    // aparecendo numa resposta directa. Bloqueia na origem.
    if (object && subject === object) {
      return { ok: false, reason: 'self_referential', subject, object };
    }

    // Calcula ψ real para sujeito e objecto — para que a KD-Tree, o
    // PatternLayer (zBand) e qualquer outra camada geométrica tratem
    // proposições importadas EXACTAMENTE como proposições ensinadas por
    // texto, não como uma via secundária de segunda classe.
    const subjToken = { form: subject, roles: { isStop:false, isNeg: polarity===-1, isCausal:false }, semanticWeight: 0.8 };
    const psiSubject = anchorPsi(subjToken);
    let psiObject = null;
    if (object) {
      const objToken = { form: object, roles: { isStop:false, isNeg:false, isCausal:false }, semanticWeight: 0.8 };
      psiObject = anchorPsi(objToken);
    }

    // Verificação estrutural leve — mesmo sem tokens de frase natural,
    // ainda vale a pena confirmar que sujeito/objecto não colidem por
    // polaridade directa no NegationGraph (proteção real, não decorativa)
    if (typeof PropositionVerifier !== 'undefined') {
      const seq = [
        { form: subject, role: 'subject', polarity, psi: psiSubject },
      ];
      if (object) seq.push({ form: object, role: 'object', polarity, psi: psiObject });
      const verification = PropositionVerifier.verify(seq, 'assertion');
      if (!verification.valid) {
        return { ok: false, reason: 'verification_failed', verification };
      }
    }

    const result = _commit({ subject, object, relation: relationObj, polarity, psiSubject, psiObject,
      context: entry.context || null, qualifier: entry.qualifier || null }, {
      confidence: entry.strength != null ? Math.max(0, Math.min(1, entry.strength)) : (opts.defaultConfidence || 1.0),
      cycle: opts.cycle || 0, fonte: opts.fonte,
    });
    if (result.conflict) return { ok: false, conflict: true, existingProp: result.existingProp };
    return { ok: true, prop: result };
  }

  // ── RACIOCÍNIO ─────────────────────────────────────────────────────────────
  // As regras estão em aio-patch-raciocinio.js. Aqui só se decide que factos
  // servem de premissa, e o que se guarda das conclusões.
  const _premissa = p => _usable(p) && p.source === 'taught' && p.confidence >= 0.3;
  const _de = (indice, k) => Array.from(indice.get(k) || [], id => _props.get(id)).filter(_premissa);
  let _motor = null;
  function _raciocinio() {
    // O motor guarda os caminhos que já percorreu: só serve até a memória mudar
    return _motor || (_motor = Raciocinio.criar({ chave: _chave, porSujeito: k => _de(_bySubject, k), porObjecto: k => _de(_byPredicate, k),
      regras: Array.from(_props.values()).filter(p => p.condicoes?.length && _premissa(p)), definicoes: _definicoes(),
      contrarios: R => Array.from(_props.values()).filter(p => _premissa(p) && !p.condicoes && !p.parcial && !p.context && !p.tempo && p.polarity === -R.polarity && p.predicate === R.predicate && _chave(p.object) === _chave(R.object)) }));
  }
  // As frases da definição que continuam inteiras. Se uma condição foi corrigida, diz-se com as que ficaram
  function definicaoDe(p) {
    const vale = id => { const x = _props.get(id); return x && _premissa(x); }, fs = p.definicao.frases.filter(f => f.partes.every(vale)).map(f => f.texto);
    if (fs.length) return fs;
    const ditas = p.definicao.partes.filter(vale).map(id => PropResponseBuilder.ditoDe(_props.get(id)));
    return ditas.length ? [`${PropResponseBuilder.propToSentence(p, 'pt').replace(/\.$/, '')} que ${ditas.join(' e ')}`] : [];
  }
  // As definições, com as condições que continuam em vigor
  function _definicoes() {
    const v = [];
    for (const p of _props.values()) {
      if (!p.definicao || !_premissa(p)) continue;
      const partes = p.definicao.partes.map(id => _props.get(id)).filter(x => x && _premissa(x)); if (!partes.length) continue;
      v.push({ id: 'def' + p.id, subject: p.object, polarity: 1, facto: p, partes, completa: p.definicao.completa && !p.definicao.ilegivel.length, ilegivel: p.definicao.ilegivel, frases: definicaoDe(p),
        condicoes: partes.map(x => ({ predicate: x.predicate, object: x.object, relation: x.relation, polarity: x.polarity, preposicao: x.preposicao, tempo: x.tempo, complementos: x.complementos, superficie: x.superficie })) });
    }
    return v.map(d => ({ ...d, genero: d.subject, subject: d.facto.subject }));
  }
  // O que um facto acabado de ensinar revela sobre as regras que já existiam
  function avisosDeRegra(p) {
    const m = _raciocinio(), v = [];
    if (p.condicoes || p.parcial || p.context) return v;
    for (const R of _props.values()) {
      if (!R.condicoes?.length || !_premissa(R)) continue;
      const contra = R.object ? m.contraExemplos(R).find(x => x.facto.id === p.id || x.premissas.some(q => q.id === p.id)) : null;
      if (contra) { v.push({ regra: R, contra, nome: nomeDe(contra.k) }); continue; }
      if (p.polarity === R.polarity && p.predicate === R.predicate && R.object && _chave(p.object) === _chave(R.object)) { const r = m.verificar(_chave(p.subject), R); if (r.falha) v.push({ regra: R, falha: r.falha }); }
    }
    return v;
  }

  // O que se sabe, ou se conclui, das duas coisas ao mesmo tempo
  function comum(a, b) {
    const m = _raciocinio(), vistos = new Set(), v = [];
    for (const n of m.acima(_chave(a)).keys()) for (const p of _de(_bySubject, n)) {
      if (p.context || p.parcial || p.tempo || p.complementos?.length || !p.superficie) continue;
      const k = [p.relation, p.polarity, _chave(p.object).replace(/^sua? /, '')].join('|');
      if (vistos.has(k)) continue; vistos.add(k);
      const vale = s => m.provar({ ...p, quantificador: null, subject: s, relation: { code: p.relation } }).veredicto === p.polarity;
      if (vale(a) && vale(b)) v.push(p);
    }
    const directas = [[a, b], [b, a]].flatMap(([x, y]) => _de(_bySubject, _chave(x)).filter(p => p.object && (_chave(p.object) === _chave(y) || _palavras(p.object).join(' ').endsWith(' ' + _palavras(y).join(' ')))));
    return { iguais: v, directas };
  }
  // ── Explorar: tudo o que se sabe de um conceito, dito dele ou da classe a que pertence
  function sobre(x) {
    const m = _raciocinio(), k = _chave(x), nos = m.acima(k), vistos = new Set(), v = [];
    for (const [n, { degraus }] of nos) for (const p of _de(_bySubject, n)) {
      if (p.condicoes || p.parcial) continue;
      const id = [p.relation, p.polarity, _chave(p.object), p.preposicao || '', (p.complementos || []).join(' ')].join('|'), tipo = Raciocinio.tipoDe(p, _chave);
      if (vistos.has(id)) continue;
      let certo = true;
      if (degraus) {
        if (tipo === 'classe' || tipo === 'identidade' || tipo === 'especie') continue;
        const r = m.provar({ ...p, quantificador: null, subject: x, relation: { code: p.relation } });
        if (!(r.veredicto === p.polarity || (r.geral?.polaridade === p.polarity && !r.geral.fraco))) continue;
        certo = !!r.veredicto;
      }
      vistos.add(id); v.push({ p, tipo, degraus, certo, classe: degraus ? n : null, id });
    }
    return { chave: k, nos, factos: v, usado: _de(_byPredicate, k).filter(p => _chave(p.object) === k) };
  }
  const conceitos = () => [...new Set([..._props.values()].filter(_premissa).map(p => _chave(p.subject)))];
  const nomeDe = k => _de(_bySubject, k).find(p => p.superficie)?.superficie.s || k;
  const membros = (classe, leitura, sinal) => _raciocinio().membros(_chave(classe), _claimDe({ ...leitura, sujeito: leitura.sujeito || { texto: classe, superficie: classe } }, ''), sinal);
  const agentes = (leitura, sinal) => _raciocinio().agentes(_claimDe({ ...leitura, sujeito: { texto: '?', superficie: '?' } }, ''), sinal);
  const caminho = (x, k) => _raciocinio().acima(_chave(x)).get(k)?.via || [];
  const acima = x => [..._raciocinio().acima(_chave(x)).keys()];
  // As regras com condições que concluem isto, com o sinal pedido, para esta classe ou uma acima
  const regrasDe = (leitura, sinal) => { const c = _claimDe(leitura, ''), s = acima(leitura.sujeito.texto);
    return [..._props.values()].filter(p => p.condicoes?.length && _premissa(p) && p.polarity === sinal && p.predicate === c.predicate && _chave(p.object) === _chave(c.object) && (p.subject === 'tudo' || s.includes(_chave(p.subject)))); };
  const ensinados = () => [..._props.values()].filter(_premissa);

  // Uma palavra já usada na memória que só difere numa letra
  function parecida(w) {
    if (w.length < 4) return null;
    const perto = x => { if (Math.abs(x.length - w.length) > 1 || x === w) return false; let i = 0; while (i < x.length && x[i] === w[i]) i++;
      return x.slice(i + 1) === w.slice(i + 1) || x.slice(i + 1) === w.slice(i) || x.slice(i) === w.slice(i + 1); };
    let achada = null;
    for (const p of _props.values()) if (_usable(p)) for (const x of `${p.subject} ${p.object || ''}`.toLowerCase().split(' ')) { if (x === w) return null; if (perto(x)) achada = achada || x; }
    return achada;
  }

  // A pessoa já disse que esta afirmação estava errada?
  const _rejeitada = c => _sameClaim(c).find(p => p.polarity === c.polarity && p.epistemic === 'corrigido');

  // Responde a uma afirmação lida de uma pergunta (ver Interprete.perguntar)
  function provar(leitura) {
    const c = { ..._claimDe(leitura, ''), razao: !!leitura.razao }, r = _raciocinio().provar(c);
    if (r.directo) return r;
    const errada = !c.quantificador && (_rejeitada({ ...c, polarity: 1 }) || _rejeitada({ ...c, polarity: -1 }));
    return errada ? { veredicto: -errada.polarity, corrigida: errada, certa: _props.get(errada.supersededBy), premissas: [errada], regras: [], confianca: 0.5 } : r;
  }
  // "não voam" também é excepção a "podem voar"
  const _contrariada = (c, polaridade) => {
    const m = _raciocinio(), pode = 'poder ' + c.predicate;
    return m.regraContrariada(c, polaridade) || (polaridade === -1 && !/^[A-Z_]+$/.test(c.relation.code) ? m.regraContrariada({ ...c, predicate: pode, relation: { code: pode } }, polaridade) : null);
  };
  const regraContrariada = (leitura, polaridade) => _contrariada(_claimDe(leitura, ''), polaridade);
  // A mesma pergunta sobre um facto guardado
  const excepcaoDe = p => p.relation && !p.parcial && !p.context && !p.quantificador && p.epistemic === 'ensinado'
    ? _contrariada({ ...p, relation: { code: p.relation } }, p.polarity) : null;
  const herdados = leitura => {
    const h = _raciocinio().herdados(_claimDe(leitura, ''));
    return { ...h, certos: h.certos.filter(({ p }) => !_rejeitada({ ...p, subject: _pessoa(leitura.sujeito), relation: { code: p.relation } })) };
  };

  // Uma conclusão a partir de duas premissas. Só fica guardada se o motor, que vê
  // também as excepções e o que lhe é contrário, chegar ao mesmo.
  function _conclusao(propA, propB) {
    const code = Raciocinio.compor(propA, propB);
    if (!code || !propB.object || _chave(propA.subject) === _chave(propB.object)) return null;
    const relation = RelationTypes[code] || { code, label: propB.relationLabel };
    const c = { subject: propA.subject, predicate: code === 'IS' || code === 'CATEGORY' ? propA.predicate : propB.predicate, object: propB.object, relation,
      polarity: propB.polarity, psiSubject: propA.psiSubject, psiObject: propB.psiObject, context: null, qualifier: null,
      preposicao: code === propB.relation ? propB.preposicao : null,
      superficie: propA.superficie && propB.superficie && { ...propA.superficie, v: relation.code === 'IS' ? propA.superficie.v : propB.superficie.v, o: propB.superficie.o, neg: propB.polarity === -1 ? 'não' : '' } };
    const r = _raciocinio().provar(c);
    return r.veredicto === c.polarity && !r.directo && r.premissas.length ? { c, r } : null;
  }

  function _infer(propA, propB) {
    const x = _conclusao(propA, propB);
    if (!x) return null;
    const { c, r } = x;
    let confidence = r.confianca;
    // Mais cautela quando a conclusão ecoa um erro já corrigido por uma pessoa
    let antiPatternFlag = null;
    if (typeof AntiPatternRegistry !== 'undefined' && AntiPatternRegistry.checkAgainstHistory) {
      const check = AntiPatternRegistry.checkAgainstHistory({ subject: c.subject, object: c.object, relation: c.relation.code });
      if (check && check.matched) {
        confidence *= 0.5;
        antiPatternFlag = { failureRef: check.failure, subjSim: check.subjSim, objSim: check.objSim };
      }
    }
    if (confidence < 0.3) return null;
    // O que uma pessoa disse, corrigiu ou ainda não esclareceu nunca é repetido nem contrariado aqui
    const claims = _sameClaim(c), dados = { derivedFrom: r.premissas.map(p => p.id), regra: r.regras[0], confidence: +confidence.toFixed(3) };
    if (claims.some(p => p.source !== 'inferred' || p.epistemic === 'corrigido')) return null;
    claims.filter(p => p.polarity !== c.polarity && p.epistemic === 'inferido').forEach(p => _setState(p, 'pendente', 'deixou de se seguir das premissas'));
    const same = claims.find(p => p.polarity === c.polarity);
    if (same) {
      // Reactiva uma conclusão suspensa que voltou a ter premissas; o resto fica como está
      if (same.epistemic !== 'pendente' || same.quarantined || same.state !== 'active') return null;
      Object.assign(same, dados);
      _setState(same, 'inferido', 'premissas confirmadas de novo');
      return same;
    }
    const prop = _add(c, { ...dados, source: 'inferred', cycle: propA.cycle, verified: false });
    if (antiPatternFlag) { prop.antiPatternFlag = antiPatternFlag; _persistProp(prop); }
    return prop;
  }

  // Busca proposições sobre um sujeito — por defeito, só as utilizáveis
  function queryBySubject(subjectForm, minConfidence = 0.3, includeDeprecated = false) {
    const ids = _bySubject.get(_chave(subjectForm)) || new Set();
    return Array.from(ids)
      .map(id => _props.get(id))
      .filter(p => p && p.confidence >= minConfidence &&
                   (includeDeprecated ? p.state !== 'archived' : _usable(p)))
      .sort((a, b) => b.confidence - a.confidence);
  }

  // Busca proposições por objecto (busca inversa) — por defeito, só as utilizáveis
  function queryByObject(objectForm, minConfidence = 0.3, includeDeprecated = false) {
    const ids = _byPredicate.get(_chave(objectForm)) || new Set();
    return Array.from(ids)
      .map(id => _props.get(id))
      .filter(p => p && p.confidence >= minConfidence &&
                   (includeDeprecated ? p.state !== 'archived' : _usable(p)))
      .sort((a, b) => b.confidence - a.confidence);
  }

  // Busca proposições por tipo de relação
  function queryByRelation(relationType, minConfidence = 0.3) {
    const ids = _byRelation.get(relationType) || new Set();
    return Array.from(ids)
      .map(id => _props.get(id))
      .filter(p => _usable(p) && p.confidence >= minConfidence)
      .sort((a, b) => b.confidence - a.confidence);
  }

  // Contradição por esclarecer que diz respeito a esta mensagem: fala do sujeito
  // e do objecto, ou de um sujeito sobre o qual nada mais se sabe.
  function getActiveConflict(forms) {
    const lista = (Array.isArray(forms) ? forms : [forms]).filter(Boolean).map(f => f.toLowerCase());
    const fala  = x => { const ws = _palavras(x); return ws.length > 0 && ws.every(w => lista.some(f => _sameForm(f, w, true))); };
    for (const p of _props.values()) {
      if (p.epistemic !== 'contestado' || p.quarantined || p.state !== 'active' || !fala(p.subject)) continue;
      if (fala(p.object) || queryBySubject(p.subject).length === 0)
        return { existingProp: p, counterProp: _props.get(p.conflictsWith) || null };
    }
    return null;
  }

  // ── DEPRECATE: marca proposições como candidatas a remoção gradual ──────────
  // Não apaga nada imediatamente. O Dream Cycle decide depois se purga.
  // Devolve o número de proposições marcadas.
  function deprecate(subjectForm, objectForm) {
    if (!subjectForm) return 0;
    const sLower = _chave(subjectForm);
    const oLower = objectForm ? _chave(objectForm) : null;
    const ids = _bySubject.get(sLower) || new Set();
    let marked = 0;

    for (const id of ids) {
      const p = _props.get(id);
      if (!p || p.state === 'deprecated') continue;
      if (oLower && _chave(p.object) !== oLower) continue;
      p.state        = 'deprecated';
      p.deprecatedAt = Date.now();
      _persistProp(p);
      _suspendDependents(p.id, 'premissa esquecida');
      marked++;
    }

    if (marked > 0) console.log('[PropStore] Marcado para esquecimento gradual:',
      subjectForm, objectForm||'(todos)', '|', marked, 'proposições');
    return marked;
  }

  // ── PURGE: arquiva proposições deprecated há tempo suficiente ───────
  // Chamado pelo Dream Cycle, não pelo utilizador directamente.
  // Só purga se: está deprecated há mais de minAgeMs E não foi reforçada
  // (fireCount baixo) desde que foi marcada — protege contra remoção de
  // conhecimento que continua a ser activamente útil.
  function purgeDeprecated(minAgeMs = 300000, maxFireCount = 1) {
    const now = Date.now();
    let purged = 0;

    for (const p of _props.values()) {
      if (p.state !== 'deprecated') continue;
      const age = now - (p.deprecatedAt || now);
      if (age < minAgeMs) continue;
      if (p.fireCount > maxFireCount) {
        // Foi usada desde que foi marcada — reactiva em vez de purgar
        p.state = 'active';
        p.deprecatedAt = null;
        _persistProp(p);
        console.log('[PropStore] Reactivada (uso recente):', p.subject, p.object);
        continue;
      }

      // Arquivada, não apagada: deixa de ser usada e listada, mas pode ser reposta
      p.state = 'archived';
      _persistProp(p);
      purged++;
    }

    if (purged > 0) console.log('[PropStore] Dream Cycle arquivou', purged, 'proposições deprecated');
    return purged;
  }

  // ── DISPUTE: demove uma proposição em conflito com uma correcção,
  // sem a apagar. Mantém-na visível para auditoria (/why), com peso
  // estrutural reduzido — em vez de "dados flutuantes sem peso", a
  // contradição fica registada e ponderada.
  function disputeProp(prop, supersedingId) {
    if (!prop) return;
    prop.supersededBy = supersedingId || prop.supersededBy;
    _setState(prop, 'corrigido', 'corrigido por uma pessoa'); // guarda a confiança anterior no histórico
    prop.confidence   = Math.max(0.05, prop.confidence * 0.15);
    _persistProp(prop);
    _suspendDependents(prop.id, 'premissa corrigida');
  }

  function confirmClaim(claim) {
    const p = find(claim);
    if (!p) return null;
    return _commit(claim, { correction: true });
  }

  function pending() {
    return Array.from(_props.values()).filter(p => p.state === 'active' && (p.epistemic === 'pendente' || p.epistemic === 'contestado'));
  }

  // Busca proposições relevantes para um input (sujeito ou objecto match)
  function queryRelevant(tokens, maxResults = 5) {
    const forms = tokens
      .filter(t => !t.roles?.isStop && t.semanticWeight > 0.4)
      .map(t => t.form.toLowerCase());

    const candidates = new Map();

    for (const form of forms) {
      // Busca por sujeito
      const bySubj = queryBySubject(form, 0.25);
      bySubj.forEach(p => candidates.set(p.id, p));
      // Busca por objecto
      const byObj = queryByObject(form, 0.25);
      byObj.forEach(p => candidates.set(p.id, p));
    }

    return Array.from(candidates.values())
      .sort((a, b) => {
        // Ordena por: source (taught > inferred > emergent) × confidence
        const srcWeight = { taught: 1.0, inferred: 0.7, emergent: 0.5 };
        const wa = (srcWeight[a.source] || 0.5) * a.confidence;
        const wb = (srcWeight[b.source] || 0.5) * b.confidence;
        return wb - wa;
      })
      .slice(0, maxResults);
  }

  // ── Pergunta → factos que lhe respondem ─────────────────────────────────────
  // Só compara com o que está guardado: não conclui nada de novo.
  // possiveis: aceita também "pode causar" quando se pergunta o que "causa"
  function procurar(q, serve = _usable, possiveis = false) {
    const rel = _relacaoDe(q.verbo), IGUAL = ['IS', 'CATEGORY'], familia = c => c === 'CATEGORY' ? 'IS' : c;
    const prep = q.prepPedida || q.verbo.prep, definicao = q.falta === 'sujeito' && rel.code === 'IS';
    const grau = (guardado, pedido) => {              // 2: o mesmo conceito; 1: contém todas as palavras
      if (_chave(guardado) === _chave(pedido)) return 2;
      const g = _palavras(guardado), w = _palavras(pedido);
      return w.length > 0 && w.every(x => g.includes(x)) ? 1 : 0;
    };
    const pode = p => { const v = /^poder (\S+)$/.exec(p.predicate || '')?.[1]; return !!v && !definicao && (v === q.verbo.lema || (!rel.livre && resolveBuiltinOperator(v) === rel.code)); };
    const achados = [];
    for (const p of _props.values()) {
      if (!serve(p) || p.confidence < 0.3) continue;
      const generica = q.falta === 'objecto' && q.verbo.lema === 'fazer' && !IGUAL.includes(p.relation); // "O que faz o coração?"
      if (!generica && familia(p.relation) !== familia(rel.code) && p.predicate !== q.verbo.lema && !(possiveis && pode(p))) continue;
      const objecto = [p.object, p.qualifier].filter(Boolean).join(' de ');
      const tudo = [objecto, ...(p.complementos || [])].join(' ');
      if (q.local ? !/^(em|a|por|de)$/.test(p.preposicao || '') && !(p.complementos || []).some(c => /^(em|n[oa]s?|a[os]*|à)\b/.test(c)) && !p.context
                  : prep && p.preposicao && prep !== p.preposicao) continue;
      if (q.falta === 'circunstancia' && !p.context && !p.complementos?.length) continue;
      // "no Huambo" não responde a "porquê"
      if (q.razao && !/(^|[\s,])(porque|pois|por|pel[oa]s?|devido|graças|com|se|quando)\s/i.test([p.context, ...(p.complementos || [])].join(' '))) continue;
      let g;
      if (definicao) {
        const alvo = _pessoa(q.objecto);
        g = grau(p.subject, alvo);
        // "Lisboa é a capital de Portugal" responde a "Qual é a capital de Portugal?"
        if (g < 2 && q.objecto.definido && (/^(o|a|os|as) /.test(p.superficie?.o || '') || p.qualifier)) g = Math.max(g, grau(objecto, alvo));
      } else {
        const a = q.sujeito ? grau(p.subject, _pessoa(q.sujeito)) : 2, b = q.objecto ? Math.max(grau(objecto, _pessoa(q.objecto)), Math.min(1, grau(tudo, _pessoa(q.objecto)))) : 2;
        g = Math.min(a, b);
        if (q.falta === 'objecto' && !generica && !p.object && !p.complementos?.length) g = 0;
      }
      if (g) achados.push([g, p]);
    }
    const melhor = Math.max(0, ...achados.map(a => a[0]));
    // "O que voa?" pergunta por quem voa; só mostra quem não voa se não houver mais nada
    const mesmoSinal = q.falta && achados.some(a => a[0] === melhor && (a[1].polarity === -1) === q.negada);
    return achados.filter(a => !mesmoSinal || (a[1].polarity === -1) === q.negada).filter(a => a[0] === melhor).map(a => a[1]).sort((a, b) => (a.source === 'taught' ? 0 : 1) - (b.source === 'taught' ? 0 : 1) || b.confidence - a.confidence);
  }

  // Aplica as regras às proposições utilizáveis. Chamado pelo AutonomousLoop e
  // depois de cada correcção.
  function runInference() {
    let newInferences = 0;
    // Uma excepção ensinada depois retira a conclusão que deixou de ser válida
    for (const p of _props.values()) {
      if (p.source !== 'inferred' || !_usable(p)) continue;
      const r = _raciocinio().provar({ ...p, quantificador: null, relation: { code: p.relation } });
      if (r.veredicto !== p.polarity) _setState(p, 'pendente', 'deixou de se seguir das premissas');
    }
    const base = Array.from(_props.values()).filter(p => _premissa(p) && p.object && !p.context && !p.qualifier && !p.parcial && !p.tempo && !p.complementos?.length);
    const bySubj = new Map();
    for (const p of base) {
      const k = _chave(p.subject);
      if (!bySubj.has(k)) bySubj.set(k, []);
      bySubj.get(k).push(p);
    }
    for (const a of base)
      for (const b of bySubj.get(_chave(a.object)) || [])
        if (_infer(a, b)) newInferences++;

    if (newInferences > 0) console.log('[PropStore] Inferências produzidas:', newInferences);
    return newInferences;
  }

  // Memórias gravadas antes dos estados epistémicos: atribui o estado e põe em
  // quarentena o que tem sinais objectivos de corrupção. Nada é apagado, e cada
  // registo guarda o motivo. episodes serve para reconhecer factos criados por
  // perguntas: o episódio da mesma mensagem é gravado logo a seguir ao facto.
  function migrateLegacy(episodes = []) {
    const legacy = Array.from(_props.values()).filter(p => p.epistemic === undefined);
    if (legacy.length === 0) return { total: 0, quarantined: 0 };
    const eps = episodes.filter(e => e.timestamp && e.input).sort((a, b) => a.timestamp - b.timestamp);
    const quarantine = (p, motivo) => {
      p.quarantined = true;
      _setState(p, 'pendente', 'quarentena: ' + motivo);
    };
    for (const p of legacy) {
      p.epistemic = p.disputed ? (p.supersededBy ? 'corrigido' : 'contestado') : p.source === 'inferred' ? 'inferido' : 'ensinado';
      p.quarantined = false; p.history = []; p.pendingReason = null; p.conflictsWith = null;
    }
    for (const p of legacy.filter(p => p.source !== 'inferred')) {
      const ep = eps.find(e => e.timestamp >= p.createdAt - 5);
      if (!_isConcept(p.subject) || (p.object && !_isConcept(p.object))) quarantine(p, 'sujeito ou objecto inválido');
      else if (ep && ep.timestamp - p.createdAt < 5000 && classificarOperacao(ep.input).operacao === 'perguntar') quarantine(p, 'criado por uma pergunta');
      else _persistProp(p);
    }
    const vistas = new Set();
    for (const p of legacy.filter(p => p.source === 'inferred')) {
      const [a, b] = (p.derivedFrom || []).map(id => _props.get(id));
      const chave = [p.subject, p.relation, p.object, p.polarity].join('|').toLowerCase();
      const contra = _sameClaim({ ...p, relation: RelationTypes[p.relation] || RelationTypes.UNKNOWN })
        .some(q => q.source === 'taught' && q.polarity !== p.polarity && q.epistemic !== 'corrigido' && !q.quarantined);
      if (!a || !b || !_usable(a) || !_usable(b)) quarantine(p, 'conclusão sem premissas válidas');
      else if (Raciocinio.compor(a, b) !== p.relation) quarantine(p, 'regra de inferência inválida');
      else if (contra) quarantine(p, 'contraria um facto ensinado');
      else if (vistas.has(chave)) quarantine(p, 'conclusão repetida');
      else { vistas.add(chave); _persistProp(p); }
    }
    return { total: legacy.length, quarantined: legacy.filter(p => p.quarantined).length };
  }

  // Persiste proposição no IndexedDB
  // FIX CRÍTICO: a tabela 'propositions' agora existe no schema (DB v3).
  // Antes deste fix, esta função nunca persistia nada — o PropositionStore
  // inteiro vivia só em memória e desaparecia a cada reload do worker.
  async function _persistProp(prop) {
    if (prop.source !== 'inferred') _motor = null; // mudou a memória de onde saem as premissas
    Conceitos.actualizar(prop);                    // o grafo acompanha todas as mudanças
    try {
      await DB.open();
      await DB.propositions.put(prop);
    } catch(e) {
      console.warn('[PropStore] Falha ao persistir proposição:', e.message);
    }
  }

  // Carrega proposições do IndexedDB no arranque — agora funciona de facto,
  // porque a tabela 'propositions' existe (DB v3). Antes deste fix, esta
  // função nunca encontrava a tabela e o agente "esquecia" tudo o que
  // tinha sido ensinado sempre que o worker reiniciava.
  async function warmup() {
    try {
      await DB.open();
      const stored = await DB.propositions.toArray();
      stored.forEach(p => {
        // Gravado antes de haver fontes: foi uma pessoa que o disse. O valor antigo
        // (1, ou a força dada em /mean) passa a ser a qualidade. Só em memória, até ser reescrito.
        if (p.source === 'taught' && !p.fontes) {
          p.fontes = [FONTE_PESSOA]; p.qualidade = p.confidence;
          if (_usable(p) || p.epistemic === undefined) _reavaliar(p);
        }
        _props.set(p.id, p);
        _index(p);
        Conceitos.actualizar(p);
        if (p.id) {
          const num = parseInt(p.id.split('_')[1]);
          if (!isNaN(num) && num >= _nextId) _nextId = num + 1;
        }
      });
      console.log('[PropStore] Warmup:', _props.size, 'proposições carregadas do disco');
    } catch(e) {
      console.warn('[PropStore] Warmup falhou:', e.message);
    }
  }

  function stats() {
    const bySource = { taught: 0, inferred: 0, emergent: 0 };
    const byRelation = {};
    for (const p of _props.values()) {
      bySource[p.source] = (bySource[p.source] || 0) + 1;
      byRelation[p.relation] = (byRelation[p.relation] || 0) + 1;
    }
    return {
      total:      _props.size,
      bySource,
      byRelation,
      byState:    Array.from(_props.values()).reduce((r, p) => (r[p.epistemic] = (r[p.epistemic] || 0) + 1, r), {}),
      quarantined: Array.from(_props.values()).filter(p => p.quarantined).length,
      subjects:   _bySubject.size,
      synonyms:   SynonymRegistry.size(),
    };
  }

  function all(minConfidence = 0) {
    return Array.from(_props.values())
      .filter(p => p.confidence >= minConfidence)
      .sort((a, b) => b.confidence - a.confidence);
  }

  // Os métodos são chamados por aqui para passarem pelos patches que os envolvem
  const api = {
    teach, queryRelevant, queryBySubject, queryByObject, queryByRelation,
    runInference, warmup, stats, all, getActiveConflict, teachStructured,
    deprecate, purgeDeprecated, disputeProp, parse, procurar, entidade: _pessoa, get: id => _props.get(id) || null, todas: () => [..._props.values()], serve: id => _usable(_props.get(id)), find, confirmClaim, pending, migrateLegacy,
    definicaoDe, avisosDeRegra, chave: _chave, sobre, conceitos, nomeDe, membros, agentes, acima, caminho, regrasDe, ensinados,
    provar, herdados, regraContrariada, excepcaoDe, comum, parecida,
    markUsed(p) { p.fireCount++; p.lastUsed = Date.now(); _persistProp(p); },
    synonyms: SynonymRegistry, // expõe directamente para /why e diagnóstico
    get size() { return _props.size; },
  };
  return api;
})();

// ============================================================================
// PROPOSITION-AWARE RESPONSE BUILDER
// Substitui a lógica de montagem do ResponseSynthesizer quando há proposições.
// Prioridade: proposições ensinadas > inferidas > KD-Tree (fallback existente)
// ============================================================================
const PropResponseBuilder = (() => {

  // Monta uma frase a partir de uma proposição — RESPEITA POLARIDADE
  function propToSentence(prop, lang) {
    if (!prop) return null;
    const maiuscula = x => x.charAt(0).toUpperCase() + x.slice(1);
    const dito = prop.superficie;
    if (dito) {
      // De uma pessoa para a outra "eu" muda de sentido: cita-se a frase
      if (prop.frase && /^(eu|tu|você)$/i.test(dito.s + '')) return `Disseste: "${prop.frase.replace(/[.\s]+$/, '')}".`;
      return maiuscula([prop.context && !prop.condicoes && prop.context + ',', dito.s, dito.neg, dito.v, dito.o, ...(prop.complementos || [])].filter(Boolean).join(' ')) + '.';
    }
    const subj = maiuscula(prop.subject);
    const neg  = prop.polarity === -1 ? (lang === 'pt' ? 'não ' : "doesn't ") : '';
    // Reconstrói o qualifier na superfície textual: "aplicação de calor"
    // em vez de apenas "aplicação" — preserva a informação capturada pelo
    // detector de sintagma composto.
    const subjWithQual = prop.qualifier
      ? (lang === 'pt' ? `${subj} de ${prop.qualifier}` : `${subj} of ${prop.qualifier}`)
      : subj;

    if (!prop.object) {
      return `${subjWithQual} ${neg}${prop.relationLabel}.`;
    }
    return `${subjWithQual} ${neg}${prop.relationLabel} ${prop.object}.`;
  }

  // Escolhe a melhor proposição para responder dado o input
  // Critérios: relevância para o input + confiança + proveniência
  function selectBest(relevantProps, speechAct) {
    if (!relevantProps || relevantProps.length === 0) return null;

    // Filtra proposições verificadas ou ensinadas
    let safe = relevantProps.filter(p =>
      p.source === 'taught' || p.source === 'inferred'
    );

    if (safe.length === 0) return null;

    // FIX: defesa contra proposições auto-referenciais (subject === object).
    // "Calor causa calor." nunca deve ser emitido — se existirem outras
    // opções válidas, exclui as auto-referenciais; só as mantém se forem
    // literalmente a única alternativa disponível.
    const nonSelfRef = safe.filter(p =>
      p.subject?.toLowerCase() !== p.object?.toLowerCase()
    );
    if (nonSelfRef.length > 0) safe = nonSelfRef;

    // FIX: pergunta elíptica sobre relação específica ("O fogo causa?")
    // Prioridade máxima — o utilizador perguntou literalmente por esta relação.
    if (speechAct?.act === 'question' && speechAct?.subtype === 'relation_query' && speechAct?.relationCode) {
      const match = safe.find(p => p.relation === speechAct.relationCode);
      if (match) return match;
    }

    // Para questões: prefere proposições IS (definições)
    if (speechAct?.act === 'question' && speechAct?.subtype === 'definition') {
      const isDef = safe.find(p => p.relation === 'IS');
      if (isDef) return isDef;
    }

    // Para questões causais (explicação): prefere CAUSES
    if (speechAct?.act === 'question' && speechAct?.subtype === 'explanation') {
      const isCause = safe.find(p => p.relation === 'CAUSES');
      if (isCause) return isCause;
    }

    return safe[0]; // melhor por score (já ordenados)
  }

  function responderConflito({ existingProp: ep, counterProp }, lang) {
    const frase = p => (PropResponseBuilder.propToSentence(p, lang) || '').replace(/\.$/, '');
    const outra = counterProp || { ...ep, polarity: -ep.polarity, superficie: null };
    return {
      text: lang === 'pt'
        ? `Há uma contradição por esclarecer: "${frase(ep)}" e "${frase(outra)}". Qual é a correcta? Responde com /incorrect:"frase errada" /correct:"frase certa".`
        : `There is an unresolved contradiction: "${frase(ep)}" and "${frase(outra)}". Which one is right? Reply with /incorrect:"wrong sentence" /correct:"right sentence".`,
      props:      [ep, counterProp].filter(Boolean),
      confidence: 0.5, // é uma tensão, não uma certeza
      source:     'conflict',
      relation:   ep.relation,
      isConflict: true,
    };
  }

  // ── Sim, não ou não sei, com as premissas e a regra ─────────────────────────
  const citar = p => { // a meio de uma frase, só os nomes próprios mantêm a maiúscula
    const f = PropResponseBuilder.propToSentence(p, 'pt').replace(/\.$/, ''), w = f.split(/[\s,]/)[0].toLowerCase(), a = Lexico.analisar(w);
    return a?.proprio && !a.nome ? f : a || w.length < 4 || /^(disseste|tod[oa]s?|cada|qualquer|quem|tudo|quando|enquanto|durante|porque|como|depois|antes|sempre|nenhuma?|algu(ns|ma|mas))$/.test(w) ? f.charAt(0).toLowerCase() + f.slice(1) : f;
  };
  const enumerar = v => v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1);
  const razoes = ps => enumerar([...new Set(ps.map(citar))]);
  const regraDita = r => ` (inferido por ${enumerar(r.regras.map(x => CATALOGO[x].nome))}${r.excepcoes ? '; pode haver excepções' : ''})`;
  const conclusao = (q, positiva) => /^(eu|tu|você)$/.test(q.sujeito?.pronome || '') || q.quantificador ? null
    : [q.sujeito.superficie, positiva ? '' : 'não', q.verbo.superficie, q.objecto?.superficie, ...(q.complementos || [])].filter(Boolean).join(' ');
  const pacote = (text, r, extra) => ({ text, props: r.premissas.slice(0, 6), confidence: Math.max(0.5, r.confianca || 0), source: r.directo ? 'taught' : 'inferred',
    relation: r.premissas[0]?.relation || null, propId: r.premissas[0]?.id, veredicto: r.veredicto, regras: r.regras, confianca: r.confianca, ...extra });

  const excepcao = d => d ? ` É uma excepção ao que se diz em geral: ${razoes(d.premissas)}.` : '';

  let _dito = null;                        // o que se acabou de afirmar ou negar, para "Porquê?"
  function explicarProva(q, r, lang) {
    _dito = r.corrigida ? null : conclusao(q, r.veredicto === 1);
    const sim = (r.veredicto === 1) !== !!q.negada, inicio = sim ? 'Sim' : 'Não';
    r.premissas.forEach(PropositionStore.markUsed);
    if (r.corrigida) {
      const certa = r.certa && r.certa.epistemic === 'ensinado' ? ' O que está certo: ' + PropResponseBuilder.propToSentence(r.certa, lang) : '';
      return pacote(`${inicio}. Disseste-me que "${citar(r.corrigida)}" estava errado.${certa}`, r);
    }
    if (r.directo) return pacote(`${inicio}. ${PropResponseBuilder.propToSentence(r.premissas[0], lang)}${excepcao(PropositionStore.regraContrariada(q, r.veredicto))}`, r);
    if (r.excepcoes) return comReserva(q, r);
    const c = conclusao(q, r.veredicto === 1);
    return pacote(`${inicio}${c ? ': ' + c : ''}, porque ${razoes(r.premissas)}${regraDita(r)}.`, r);
  }
  // Herdado de uma classe sem "todos": a premissa admite excepções, e a conclusão também
  function comReserva(q, r) {
    const sim = (r.veredicto === 1) !== !!q.negada, c = conclusao(q, r.veredicto === 1);
    const fora = r.noO || !r.no || r.no === PropositionStore.chave(q.sujeito.texto) ? [] : [...new Set(PropositionStore.membros(r.no, q, -r.veredicto).map(m => m.nome))].slice(0, 3);
    return pacote(`Em princípio, ${sim ? 'sim' : 'não'}${c ? ': ' + c : ''}, porque ${razoes(r.premissas)}. ${r.regras.includes('transitiva') ? 'Segue-se de uma cadeia' : 'É uma regra geral'} (${enumerar(r.regras.map(x => CATALOGO[x].nome))}) e pode haver excepções${fora.length ? ` (já conheço: ${enumerar(fora.map(inicioMinusculo))})` : ''}.`, r);
  }
  // A causa B e B causa C: a cadeia é uma pista, e não uma prova
  function soCadeia(q, ps) {
    const pode = q.verbo.modal === 'poder', c = conclusao({ ...q, negada: false }, true), de = ps.every(p => /^(REQUIRES|depender)/.test(p.relation)) ? 'dependências' : 'causas';
    return desconhecido(pode ? `Não sei ao certo, mas é uma possibilidade: ${razoes(ps)}. Uma cadeia de ${de} não chega para o provar.`
      : `Não sei ao certo. Sei que ${razoes(ps)}, mas uma cadeia de ${de} não chega para concluir que ${c || 'seja assim'}. Se for verdade, ensina-mo.`, ps);
  }
  // Uma regra geral ("os líquidos congelam") dá uma resposta com reserva, e nunca um "sim" categórico
  function presumida(q, g, lang, porque = false) {
    g.premissas.forEach(PropositionStore.markUsed);
    if (g.definicao) {
      const D = g.definicao, sim = (g.polaridade === 1) !== !!q.negada, c = conclusao(q, g.polaridade === 1), base = { premissas: g.premissas, veredicto: 0, regras: ['definicao'] }, mais = { source: 'inferred', presumido: g.polaridade };
      const inicio = porque ? 'Em princípio, ' : `Em princípio, ${sim ? 'sim' : 'não'}${c ? ': ' + c : ''}, `;
      return pacote(g.polaridade === 1 ? `${inicio}porque cumpre todas as condições da definição: ${razoes(g.premissas.filter(p => p !== D.facto))}.` : `${inicio}porque ${razoes(g.premissas)}.`, base, mais);
    }
    const sim = (g.polaridade === 1) !== !!q.negada, c = conclusao(q, g.polaridade === 1);
    const fora = [...new Set((g.noO || !g.no ? [] : g.duvidosa ? [] : PropositionStore.membros(g.no, q, -g.polaridade)).map(m => m.nome))].slice(0, 3);
    return pacote(`Em princípio, ${porque ? '' : `${sim ? 'sim' : 'não'}${c ? ': ' + c : ''}, `}porque ${razoes(g.premissas)}. É uma regra geral e pode haver excepções${fora.length ? ` (já conheço: ${enumerar(fora.map(inicioMinusculo))})` : ''}.`,
      { premissas: g.premissas, veredicto: 0, regras: ['geral'] }, { source: 'inferred', presumido: g.polaridade });
  }
  const inicioMinusculo = x => /^(O|A|Os|As|Um|Uma) /.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x;
  // "A garrafa contém água. A garrafa congela?": sabe-se do que está lá dentro
  function peloConteudo(q, lang) {
    if (!Raciocinio.incoativo(q.verbo.lema.replace(/^poder /, '')) || q.objecto || q.quantificador) return null;
    for (const { p } of PropositionStore.sobre(PropositionStore.entidade(q.sujeito)).factos) {
      const material = p.predicate === 'ser' && p.preposicao === 'de';
      if (p.polarity !== 1 || !(material || /^(CONTAINS|HAS)$/.test(p.relation)) || !p.object || /^(um|uma|uns|umas|o|a|os|as|\d)/i.test((p.superficie?.o || '').split(' ')[0])) continue;
      const dentro = { ...q, sujeito: { texto: p.object, superficie: (p.superficie?.o || p.object).replace(/^de /, ''), pronome: null } }, r = PropositionStore.provar(dentro), sinal = r.veredicto || (!r.geral?.fraco && r.geral?.polaridade);
      if (!sinal) continue;
      const prem = [p, ...r.premissas];
      if (material) return pacote(`Em princípio, ${(sinal === 1) !== !!q.negada ? 'sim' : 'não'}, porque ${razoes(prem)}. É uma regra geral e pode haver excepções.`, { premissas: prem, veredicto: 0, regras: ['geral'] }, { source: 'inferred', presumido: sinal });
      return pacote(`Em parte: ${citar(p)}, e ${conclusao(dentro, sinal === 1)}${r.veredicto ? '' : ', em princípio'}, porque ${razoes(r.premissas)}. Só sei isto do que está lá dentro, e não do resto.`, { premissas: prem, veredicto: 0, regras: [] }, { source: 'inferred', presumido: 0 });
    }
    return null;
  }
  // "Que líquidos não congelam?", e as excepções de uma classe
  function osQue(classe, q) {
    const sinal = q.negada ? -1 : 1, ms = PropositionStore.membros(classe.texto, q, sinal), nomes = [...new Set(ms.map(m => inicioMinusculo(m.nome)))];
    if (!nomes.length) return null;
    const certo = ms.every(m => m.r.veredicto), prem = [...new Set(ms.slice(0, 3).flatMap(m => m.r.premissas))];
    const t = enumerar(nomes.slice(0, 6));
    return pacote(`Dos que conheço${certo ? '' : ', em princípio'}: ${t}. ${prem.map(p => propToSentence(p, 'pt')).join(' ')}`, { premissas: prem, veredicto: 0, regras: [] }, { source: 'inferred' });
  }
  // "Quando não congela um líquido?": as regras com condições e as excepções conhecidas
  function quandoNao(q) {
    const regras = PropositionStore.regrasDe(q, -1), fora = PropositionStore.membros(q.sujeito.texto, q, -1).filter(m => !m.r.premissas.some(p => regras.includes(p))), positivas = PropositionStore.regrasDe(q, 1);
    const partes = [];
    if (regras.length) partes.push(`Sei que ${razoes(regras)}.`);
    if (fora.length) partes.push(`Excepções que conheço: ${enumerar([...new Set(fora.map(m => inicioMinusculo(m.nome)))].slice(0, 5))}. ${[...new Set(fora.slice(0, 3).map(m => propToSentence(m.r.premissas.at(-1), 'pt')))].join(' ')}`);
    if (!partes.length && positivas.length) partes.push(`Só sei quando se verifica: ${razoes(positivas)}. Se faltar uma dessas condições, já não o posso concluir.`);
    return partes.length ? pacote(partes.join(' '), { premissas: [...regras, ...fora.flatMap(m => m.r.premissas), ...positivas], veredicto: 0, regras: [] }, { source: 'inferred' }) : null;
  }
  // "O que acontece à água com o frio?": o que se sabe que acontece a cada coisa, nessa condição
  function oQueAcontece(pergunta) {
    const m = limpa(pergunta).match(/^(?:o )?que (?:é que )?(?:acontece|sucede) (à|às|ao|aos|a) (.+?)(?:,? (com|quando|se) (.+))?$/i); if (!m) return null;
    const art = { à: 'a', às: 'as', ao: 'o', aos: 'os' }[m[1].toLowerCase()], s = (art ? art + ' ' : '') + m[2], v = [];
    for (const verbo of new Set(PropositionStore.ensinados().map(p => Raciocinio.incoativo(p.predicate)).filter(x => x && !/^poder/.test(x)))) {
      const f = Lexico.conjugar(verbo, 'p', /s$/.test(art || '') || /^(os|as) /i.test(m[2]) ? '3p' : '3s'), base = `${s} ${f}${m[4] ? ` ${m[3]} ${m[4]}` : ''}`;
      const r = [base + '?', ...Interprete.outrasFormas(base)].map(t => responder(t, 'pt')).find(r => r && !r.isUnknown);
      if (r) v.push(r);
    }
    return v.length ? varias(v.slice(0, 3).map(r => ({ ...r, text: r.text.replace(/^(Em princípio, )?(?:sim|não): (.)/i, (_, p, c) => p ? p + c : c.toUpperCase()) }))) : null;
  }
  const naoGarante = (g, todos) => `Não sei ao certo. Sei que ${razoes(g.premissas)}, mas isso é dito em geral e ${todos ? 'não sei se vale para todos' : 'pode não valer neste caso'}.`;
  const exceptuada = g => `Não sei ao certo. A regra geral é que ${citar(g.premissas.at(-1))}, mas ensinaste-me uma excepção: ${citar(g.excepto)}.`;
  const desconhecido = (text, props = []) => ({ text, props, confidence: 0.5, source: 'none', relation: null, isUnknown: true });

  const varias = rs => rs.some(r => !r) ? null
    : { ...(rs.find(r => r.isUnknown) || rs[0]), text: [...new Set(rs.map(r => r.text))].join(' '), props: rs.flatMap(r => r.props || []).slice(0, 6) };

  const condicaoDita = (x, plural) => x.classe ? `é ${x.classe}` : [x.polarity === -1 ? 'não' : '', (!plural && !x.tempo && Lexico.conjugar(x.predicate, 'p', '3s')) || x.superficie.v, x.superficie.o, ...(x.complementos || [])].filter(Boolean).join(' ');
  // O que se acabou de ensinar não condiz com uma regra anterior: diz-se já, para a pessoa a poder corrigir
  function avisos(p) {
    return PropositionStore.avisosDeRegra(p).slice(0, 2).map(a => a.contra
      ? ` Isto mostra que a regra "${propToSentence(a.regra, 'pt').replace(/\.$/, '')}" não vale sempre: ${inicioMinusculo(a.nome)} cumpre as condições e é uma excepção. Passo a usá-la só com reserva. Falta-lhe alguma condição?`
      : ` Repara que a tua regra "${propToSentence(a.regra, 'pt').replace(/\.$/, '')}" tem a condição "${condicaoDita(a.falha)}", que aqui não se verifica. Se essa condição não é precisa, ensina a regra sem ela.`).join('');
  }
  function definicaoDita(d) {
    const n = d.condicoes.length;
    return `${d.frase.replace(/\.$/, '')}. Guardei a definição inteira, com ${n} ${n === 1 ? 'condição' : 'condições'}: ${enumerar(d.condicoes.map(p => condicaoDita(p)))}.${d.soNecessaria ? ' São condições necessárias: sem elas não é, mas só com elas não posso concluir que é.' : ''}${d.ilegivel.length ? ` Não percebi esta parte, e por isso não a uso para concluir: "${d.ilegivel.join('"; "')}". Podes explicá-la noutra frase.` : ''}`;
  }

  // "Marte seria um planeta se tivesse lua": a regra que quase se aplica, e o que falta saber
  const quaseRegra = (q, s) => {
    const falta = s.falta.map(x => x.classe && s.regra.partes ? `é ${s.regra.facto.superficie?.o || x.classe}` : condicaoDita(x, q.sujeito.plural));
    s.premissas.forEach(PropositionStore.markUsed);
    if (s.falha) return desconhecido(`Não sei. A regra que me ensinaste (${citar(s.regra)}) não se aplica aqui, porque falta esta condição: "${condicaoDita(s.falha, q.sujeito.plural)}". Mas isso, só por si, não prova que a resposta seja não.`, [s.regra, ...s.premissas]);
    if (s.regra.partes) {
      const D = s.regra, inteiro = D.frases.at(-1).replace(/\.$/, '');
      if (!falta.length) return desconhecido(`Não sei ao certo. ${q.sujeito.superficie} cumpre as condições que conheço, mas ${D.ilegivel.length ? `há uma parte da definição que não percebi: "${D.ilegivel.join('"; "')}"` : 'são só necessárias, e não chegam para concluir'}.`, [D.facto, ...D.partes].slice(0, 6));
      return desconhecido(`Ainda não sei. A definição que me ensinaste é: "${inteiro}". Falta-me saber se ${q.sujeito.superficie} ${enumerar(falta)}.`, [D.facto, ...s.premissas].slice(0, 6));
    }
    return desconhecido(`Ainda não sei. Ensinaste-me que ${citar(s.regra)}. Falta-me saber se ${q.sujeito.superficie} ${enumerar(falta)}.`, [s.regra, ...s.premissas]);
  };

  // ── Perguntas que dependem do que foi dito antes ───────────────────────────
  let _anterior = null;                    // a última frase ou pergunta completa
  let _feita = null;                       // a última pergunta, tal como foi feita
  const limpa = x => String(x || '').trim().replace(/[\s?.!]+$/, '');
  function expandir(entrada) {
    const t = limpa(entrada);
    if (/^((e|mas|então) )?(porque|porquê|por que|por quê|como sabes|como sabes isso|qual (é )?a razão)( é que)?( não)?$/i.test(t))
      return _anterior ? { texto: `Porque ${_anterior}?`, porque: true } : { sem: 'Diz-me a que se refere o "porquê": escreve a pergunta inteira.' };
    const m = t.match(/^(?:(?:e|mas) )?(.+?) também( não)?$/i) || t.match(/^e ((?:[oa]s? )?\S+)$/i);
    if (m && _anterior) {
      // "E o leão?" repete a pergunta feita, e não a resposta ("o tigre não tem juba")
      const feita = _feita && Interprete.ler(_feita), l = feita?.afirmacoes.length === 1 ? feita : Interprete.ler(_anterior), n = l.afirmacoes.length === 1 && Interprete.ler(`${m[1]} também${m[2] || ''}`, { ultima: l.ultima });
      if (n && n.afirmacoes.length === 1) return { texto: Interprete.descrever(n.afirmacoes) + '?' };
    }
    return { texto: entrada };
  }
  function lembrar(texto) { _feita = null; if (typeof Associar !== 'undefined') Associar.focar(texto); const t = limpa(texto).replace(/^(porque|por que|como sabes que)( é que)? /i, '').replace(/^(e|mas|logo|então|portanto) /i, ''); if (t) _anterior = t.replace(/^(O|A|Os|As|Um|Uma|Todos|Todas|Todo|Toda) /, x => x.toLowerCase()); }

  // O que um facto diz, no singular, sem o sujeito: "tem ruas"
  const ditoDe = p => { const v = p.superficie, um = p.predicate && Lexico.conjugar(p.predicate, 'p', '3s'), plural = !v || /s$/.test(v.s.split(' ').at(0)) || /m$/.test(v.v);
    return [v?.neg || (p.polarity === -1 ? 'não' : ''), (plural && !p.tempo && um) || v?.v || p.relationLabel, (plural && um && /^(ser|estar|ficar)$/.test(p.predicate) ? (v?.o || p.object || '').split(' ').map(PropositionStore.chave).join(' ') : v?.o) || p.object, ...(p.complementos || [])].filter(Boolean).join(' '); };
  function emComum(pergunta, lang) {
    const t = limpa(pergunta), nome = '((?:[oa]s? )?[^,]+?)';
    const m = t.match(new RegExp(`(?:rela[çc]|liga[çc])(?:ão|ões) (?:que )?(?:há |existe |existem )?entre ${nome} e ${nome}$`, 'i')) || t.match(new RegExp(`em comum (?:entre )?${nome} e ${nome}$`, 'i')) || t.match(new RegExp(`^(?:o )?que (?:é que )?(?:relaciona|liga|une|associa) ${nome} (?:e|com|a) ${nome}$`, 'i')) || t.match(new RegExp(`rela[çc](?:ão|ões) (?:de |da |do )${nome} com ${nome}$`, 'i')) || t.match(new RegExp(`^(?:o )?que (?:é que )?(?:têm |tem )?${nome} e ${nome} (?:têm|tem) em comum$`, 'i'));
    if (!m) return null;
    const [a, b] = [m[1], m[2]], so = x => x.toLowerCase().replace(/^(o|a|os|as) /, ''), r = PropositionStore.comum(so(a), so(b));
    const g = typeof Associar !== 'undefined' && Associar.entre(a, b, /em comum/i.test(t), r); if (g) return { confidence: 0.5, source: 'inferred', relation: null, ...g };
    if (!r.iguais.length && !r.directas.length) return desconhecido(`Não sei. O que me ensinaste não mostra nada em comum entre ${a} e ${b}.`);
    const text = [r.directas.length ? dizerFrases(r.directas, lang) : '', r.iguais.length ? `O que sei que vale para ${a} e para ${b}: ${[...new Set(r.iguais.map(ditoDe))].join('; ')}.` : ''].filter(Boolean).join(' ');
    return { text, props: [...r.directas, ...r.iguais].slice(0, 6), confidence: 0.5, source: 'inferred', relation: null };
  }
  const dizerFrases = (ps, lang) => [...new Set(ps.map(p => propToSentence(p, lang)))].join(' ');

  // "É necessariamente...?": só o que se segue de regras sem excepções é necessário
  function necessario(texto, lang) {
    const N = /[ ,]+(necessariamente|obrigatoriamente|forçosamente)(?=[ ,?.!]|$)/i; if (!N.test(texto)) return null;
    const l = Interprete.perguntar(limpa(texto.replace(N, '')) + '?').filter(q => q.falta === null && q.sujeito && !q.negada); if (!l.length) return null;
    const [q, r] = l.map(q => [q, PropositionStore.provar(q)]).sort((a, b) => !!(b[1].veredicto || b[1].geral) - !!(a[1].veredicto || a[1].geral))[0], c = conclusao(q, true), g = r.geral;
    if (r.veredicto === -1 || g?.polaridade === -1) return responder(limpa(texto.replace(N, '')) + '?', lang);
    if (r.directo && !Raciocinio.sempre(r.premissas[0])) return pacote(`Não posso dizer que seja necessário. Sei que ${razoes(r.premissas)}, porque me foi ensinado, mas não sei se tem de ser assim.`, { ...r, veredicto: 0 });
    if (r.veredicto && !r.excepcoes) return pacote(`Sim, se o que me ensinaste estiver certo: ${razoes(r.premissas)}, sem excepções.`, r);
    if (r.veredicto || (g && !g.fraco)) return pacote(`Não necessariamente. Em princípio, ${c || 'sim'}, porque ${razoes(r.premissas)}, mas isso é dito em geral e pode haver excepções.`, { ...r, veredicto: 0 });
    return null;
  }

  function perguntado(entrada, lang) {
    if (typeof Associar !== 'undefined') entrada = Associar.completar(entrada);
    const x = expandir(entrada);
    if (x.sem) return desconhecido(x.sem);
    const comum = emComum(x.texto, lang); if (comum) { lembrar(x.texto); return comum; }
    const extra = (typeof Quantidades !== 'undefined' && Quantidades.responder(x.texto)) || (typeof Tempo !== 'undefined' && Tempo.responder(x.texto)) || (typeof Associar !== 'undefined' && Associar.responder(x.texto)) || (typeof Explorar !== 'undefined' && Explorar.responder(x.texto));
    if (extra) { lembrar(x.texto); return extra.isUnknown ? desconhecido(extra.text, extra.props) : { relation: null, confidence: 0.5, source: 'inferred', ...extra }; }
    if (!x.porque) { lembrar(x.texto); _feita = limpa(x.texto).replace(/^(?:e|mas|então) /i, ''); }
    else { const k = PropositionStore.getActiveConflict(limpa(x.texto).toLowerCase().split(/\s+/)); if (k) return responderConflito(k, lang); }
    _dito = null;
    const certeza = necessario(x.texto, lang); if (certeza) return certeza;
    let r = responder(x.texto, lang);
    if (!r || r.isUnknown) {
      const formas = Interprete.outrasFormas(x.texto).map(t => [t, responder(t, lang)]);
      if (!r) r = formas.map(f => f[1]).filter(Boolean).at(-1) || null;   // percebida, mas sem resposta: não se troca por um facto parecido
      const outra = oQueAcontece(x.texto) || formas.filter(([, o]) => o && !o.isUnknown).map(([t, o]) => { if (!x.porque) lembrar(t); return o; }).at(-1);
      if (outra) r = outra;
    }
    if (_dito && !x.porque) { const f = _feita; lembrar(_dito); _feita = f; }
    if (x.porque && !r) r = desconhecido('Não sei dizer a razão disso.');
    if (r?.isUnknown) for (const w of Interprete.estranhas(x.texto)) {
      const p = PropositionStore.parecida(w);
      if (p) return { ...r, text: `Não conheço a palavra "${w}". Querias dizer "${p}"?` };
    }
    return r;
  }

  // Responde a uma pergunta com o que está guardado. null se não a soube ler.
  function responder(pergunta, lang) {
    const leituras = Interprete.perguntar(pergunta || '');
    if (leituras.length === 0) {
      // "Os pinguins são aves mas não voam?": uma resposta para cada afirmação
      const partes = Interprete.repartir(pergunta || '');
      return partes.length > 1 ? varias(partes.map(p => responder(p, lang))) : null;
    }
    const dizer = ps => [...new Set(ps.map(p => PropResponseBuilder.propToSentence(p, lang)))].slice(0, 3).join(' ');
    const ensinada = p => p.source === 'taught' && p.state === 'active' && !p.quarantined && p.epistemic === 'ensinado';
    const fechadas = leituras.filter(q => q.falta === null && !q.local && q.sujeito), provas = fechadas.map(q => [q, PropositionStore.provar(q)]);
    const certas = provas.filter(([, r]) => r.veredicto);
    if (certas.length) {
      const ditas = certas.map(([q, r]) => explicarProva(q, r, lang));
      const textos = [...new Set(ditas.map(d => d.text))];
      return textos.length === 1 ? ditas[0] : { ...ditas[0], text: 'A pergunta pode ser lida de duas maneiras. ' + textos.join(' ') };
    }
    const contestadas = q => PropositionStore.procurar(q, p => p.epistemic === 'contestado' && !p.quarantined && p.state === 'active');
    const oposto = p => responderConflito({ existingProp: p, counterProp: PropositionStore.get(p.conflictsWith) }, lang);
    if (fechadas.length) {
      const contestado = fechadas.flatMap(contestadas)[0];
      if (contestado) return oposto(contestado);
      const duvida = provas.find(([, r]) => r.conflito)?.[1];
      if (duvida) return desconhecido(`Não sei: o que me ensinaste leva a conclusões opostas. Por um lado, ${razoes(duvida.conflito[0].premissas)}; por outro, ${razoes(duvida.conflito[1].premissas)}.`, duvida.premissas);
      const g = provas.find(([, r]) => r.geral)?.[1].geral;
      if (g) {
        // "Podem voar?": saber que não voam não prova que não podem, mas é o que mais importa dizer
        const directa = fechadas.filter(q => q.verbo.modal === 'poder').map(q => ({ ...q, verbo: { ...q.verbo, lema: q.verbo.lema.replace(/^poder /, ''), modal: null } }))
          .map(q => PropositionStore.provar(q)).find(r => r.directo && r.veredicto === -g.polaridade);
        const [qg] = provas.find(([, r]) => r.geral);
        if (g.excepto) return desconhecido(exceptuada(g), [...g.premissas, g.excepto]);
        if (!g.fraco && !directa && !qg.quantificador) return presumida(qg, g, lang);
        return desconhecido(naoGarante(g, qg.quantificador === 'todos') + (directa ? ` Também me ensinaste que ${razoes(directa.premissas)}.` : ''), g.premissas);
      }
      const quase = provas.find(([, r]) => r.porSaber);
      if (quase) return quaseRegra(quase[0], quase[1].porSaber);
      const dentro = fechadas.map(q => peloConteudo(q, lang)).find(Boolean); if (dentro) return dentro;
      const elos = provas.find(([, r]) => r.cadeia); if (elos) return soCadeia(elos[0], elos[1].cadeia);
      // Não se sabe se acontece, mas sabe-se que pode acontecer
      for (const q of fechadas.filter(q => !q.verbo.modal && !q.verbo.tempo && !q.verbo.comparacao && !/^(ser|estar|ter)$/.test(q.verbo.lema))) {
        const pq = { ...q, negada: false, verbo: { ...q.verbo, lema: 'poder ' + q.verbo.lema, modal: 'poder', superficie: (/m$/.test(q.verbo.superficie) ? 'podem ' : 'pode ') + q.verbo.lema } }, r = PropositionStore.provar(pq);
        if ((r.veredicto === 1 || (r.geral?.polaridade === 1 && !r.geral.fraco)) && !r.directo) return desconhecido(`Não sei ao certo. Sei só que ${conclusao(pq, true)}, ${r.veredicto ? '' : 'em princípio, '}porque ${razoes(r.premissas)}.`, r.premissas);
      }
      const perto = fechadas.flatMap(q => { const a = PropositionStore.procurar(q, ensinada); return a.length ? a : PropositionStore.procurar(q, ensinada, true); });
      if (perto.length) return desconhecido('Não sei ao certo. O que me ensinaste é: ' + dizer(perto), perto.slice(0, 3));
    }
    const abertas = leituras.filter(q => !fechadas.includes(q));
    for (const q of abertas) {
      const r = q.classe && q.falta === 'sujeito' && !q.local ? osQue(q.classe, q) : q.quando && q.negada && q.sujeito ? quandoNao(q) : null;
      if (r) return r;
    }
    let achados = abertas.map(q => PropositionStore.procurar(q, ensinada)).filter(a => a.length);
    // "O que causa incêndio?": "pode causar" também responde, e a frase mostra que só pode
    if (!achados.length) achados = abertas.map(q => PropositionStore.procurar(q, ensinada, true)).filter(a => a.length);
    // "Quantas riscas tem o tigre?": saber que tem riscas não diz quantas
    const quantos = abertas.find(q => q.quantos)?.quantos;
    const alvo = quantos && PropositionStore.chave(quantos), deles = p => !alvo || ` ${PropositionStore.chave(p.object)} ${PropositionStore.chave(p.subject)} `.includes(` ${alvo} `);
    if (quantos) achados = achados.map(a => a.filter(deles)).filter(a => a.length);
    if (achados.length && quantos) {
      const contados = achados.map(a => a.filter(p => p.polarity === -1 || Numeros.quantidade(p.superficie?.o || p.object || '') || Numeros.quantidade(p.superficie?.s || '') || Raciocinio.quantoDe(p))).filter(a => a.length);
      if (!contados.length) return desconhecido(`Não sei: não me ensinaste o número. O que sei é: ${dizer(achados.flat())}`, achados.flat().slice(0, 3));
      achados = contados;
    }
    if (achados.length) {
      const props = [...new Set(achados.flat())], p = selectBest(props) || props[0];
      PropositionStore.markUsed(p);
      const duas = achados.length > 1 && achados[0].some(x => !achados[1].includes(x)) && achados[1].some(x => !achados[0].includes(x));
      const def = props.find(p => p.definicao && PropositionStore.definicaoDe(p).length && abertas.some(q => q.verbo.lema === 'ser'));
      if (def) return { text: [...PropositionStore.definicaoDe(def).map(f => f.replace(/\.?$/, '.')), ...props.filter(p => p !== def).slice(0, 2).map(p => propToSentence(p, lang))].join(' '), props: props.slice(0, 3), confidence: Math.max(0.5, p.confidence), source: p.source, relation: p.relation, propId: p.id };
      const text = (duas ? 'A pergunta pode ser lida de duas maneiras. ' : '') + (duas ? achados.map(a => dizer(a)).join(' ') : dizer(props));
      return { text, props: props.slice(0, 3), confidence: Math.max(0.5, p.confidence), source: p.source, relation: p.relation, propId: p.id };
    }
    // A única resposta pode ser uma afirmação contestada: diz qual é, em vez de "não sei"
    const contestado = abertas.flatMap(contestadas)[0];
    if (contestado) return oposto(contestado);
    // "Porque ...?": as premissas, se for uma conclusão; senão, de onde veio o facto
    for (const q of abertas.filter(q => q.razao && q.sujeito)) {
      const r = PropositionStore.provar(q);
      if (r.porSaber) return quaseRegra(q, r.porSaber);
      if (r.geral?.excepto) return desconhecido(exceptuada(r.geral), [...r.geral.premissas, r.geral.excepto]);
      if (r.cadeia) return soCadeia(q, r.cadeia);
      if (r.geral && !r.geral.fraco) return presumida({ ...q, negada: false }, r.geral, lang, (r.geral.polaridade === -1) === !!q.negada);
      if (!r.veredicto && !r.conflito && !r.geral) {
        const s = conclusao({ ...q, negada: false }, true);
        if (s) return desconhecido(`Não sei a razão, porque não sei se ${s}. Nada do que me ensinaste o permite concluir.`);
      }
      if (!r.veredicto) continue;
      if (r.corrigida || (r.veredicto === 1) === q.negada) return explicarProva({ ...q, negada: false }, r, lang);
      r.premissas.forEach(PropositionStore.markUsed);
      return pacote(r.directo ? `Sei-o porque me foi ensinado: "${propToSentence(r.premissas[0], lang).replace(/\.$/, '')}".${excepcao(PropositionStore.regraContrariada(q, r.veredicto)) || ` Ainda ninguém me ensinou a razão. Podes ensinar-ma assim: "${propToSentence(r.premissas[0], lang).replace(/\.$/, '')} porque ...".`}`
        : `Porque ${razoes(r.premissas)}${regraDita(r)}.`, r);
    }
    // "Porque é que os pinguins não voam, se são aves?": a condição já se sabe, e não muda a pergunta
    const semSe = abertas.filter(q => q.razao && /^(se|embora)\s/i.test(q.contexto || ''));
    if (semSe.length) return responder(String(pergunta).replace(/[,\s]+(se|embora)\s.*$/i, '?'), lang);
    // "O que congela a água?": sabe-se o que congela os líquidos
    for (const q of abertas.filter(q => q.falta === 'sujeito' && q.objecto && !q.prepPedida)) {
      const as = PropositionStore.agentes(q, q.negada ? -1 : 1);
      if (as.length) return pacote(`Em princípio, ${enumerar(as.slice(0, 3).map(a => inicioMinusculo(a.p.superficie?.s || a.p.subject)))}, porque ${razoes(as.slice(0, 3).flatMap(a => a.r.premissas))}. É uma regra geral e pode haver excepções.`, { premissas: as[0].r.premissas, veredicto: 0, regras: ['geral'] }, { source: 'inferred' });
    }
    // "Quando congela a água?", "Como congela?": a circunstância está na premissa
    for (const q of abertas.filter(q => q.falta === 'circunstancia' && !q.razao && q.sujeito)) {
      const r = PropositionStore.provar(q), sinal = r.veredicto || (!r.geral?.fraco && r.geral?.polaridade);
      if (sinal === (q.negada ? -1 : 1) && !r.corrigida) return pacote(`O que sei é que ${razoes(r.premissas)}.${r.premissas.some(p => p.complementos?.length || p.context || Raciocinio.incoativo(p.predicate) && p.object) ? '' : ' Não me ensinaste em que circunstância.'}`, { ...r, premissas: r.premissas, veredicto: 0, regras: [] }, { source: 'inferred' });
    }
    // "O que causa destruição das casas?": só se sabe o que causa destruição
    for (const q of abertas.filter(q => q.falta === 'sujeito' && q.objecto && !/^(ser|estar)/.test(q.verbo.lema))) {
      const geral = q.objecto.texto.match(/^(.+?) d(?:e|[oa]s?) /)?.[1], perto = geral ? PropositionStore.procurar({ ...q, objecto: { ...q.objecto, texto: geral } }, ensinada, true).filter(p => p.object === geral) : [];
      if (perto.length) return desconhecido(`Não sei ao certo quanto a "${q.objecto.superficie}". O que me ensinaste é: ${dizer(perto)}`, perto.slice(0, 3));
    }
    // "O que tem o pardal?": nada foi dito do pardal, mas pode seguir-se do que ele é
    for (const q of abertas.filter(q => q.falta === 'objecto' && q.sujeito && !q.local && !q.quantificador)) {
      const h = PropositionStore.herdados(q);
      if (alvo) { h.certos = h.certos.filter(({ p }) => deles(p)); h.gerais = h.gerais.filter(g => g.premissas.some(deles)); }
      if (h.certos.length) {
        const frases = h.certos.slice(0, 3).map(({ p, r }) => {
          const s = q.sujeito.superficie, v = p.superficie, c = [s, p.polarity === -1 ? 'não' : '', q.verbo.superficie, v?.o || p.object].filter(Boolean).join(' ');
          return (/^(eu|tu)$/.test(q.sujeito.pronome || '') ? '' : (r.excepcoes ? 'Em princípio, ' + inicioMinusculo(c.charAt(0).toUpperCase() + c.slice(1)) : c.charAt(0).toUpperCase() + c.slice(1)) + ', ') + `porque ${razoes(r.premissas)}${regraDita(r)}.`;
        });
        return pacote(frases.join(' '), h.certos[0].r);
      }
      if (h.gerais.length) return desconhecido(naoGarante(h.gerais[0]), h.gerais[0].premissas);
    }
    // Sem resposta directa: diz que não sabe, e só depois o que sabe do tema
    const tema = leituras.map(q => q.sujeito || q.objecto).find(Boolean);
    const sobre = tema ? PropositionStore.queryBySubject(PropositionStore.entidade(tema)).filter(ensinada).slice(0, 2) : [];
    return desconhecido('Não sei responder a isso.' + (sobre.length ? ' O que sei sobre o tema: ' + dizer(sobre) : ''), sobre);
  }

  // Constrói resposta a partir de proposições relevantes
  // Retorna { text, props, confidence, source } ou null se não há proposições
  const outroNumero = (p, lang) => {
    const o = typeof Quantidades !== 'undefined' && Quantidades.diferente(p), f = x => propToSentence(x, lang).replace(/\.$/, '');
    return o ? ` Mas antes ensinaste-me: "${f(o)}". Se já não está certo, responde /incorrect:"${f(o)}" /correct:"${f(p)}".` : '';
  };
  function build(tokens, enrichedTokens, speechAct, lang, cycle) {

    // ── FIX: verifica conflito activo ANTES de responder com confiança ──────
    // Se o utilizador acabou de contradizer uma crença existente, a resposta
    // deve reconhecer a tensão, não reafirmar a crença antiga como se nada
    // tivesse acontecido.
    const conflito = self._lastConflict?.counterProp ? self._lastConflict : PropositionStore.getActiveConflict(
      (enrichedTokens || tokens).filter(t => !t.roles?.isStop).map(t => t.form));
    if (conflito) return responderConflito(conflito, lang);

    if (self._ensinadas?.length) {
      const novas = self._leitura?.desconhecidas || [];
      const nota = novas.length ? ` Guardei "${novas.join('", "')}" tal como escreveste, porque não conheço ${novas.length > 1 ? 'essas palavras' : 'essa palavra'}.` : '';
      const p = self._ensinadas[0];
      lembrar(propToSentence(p, lang));
      const d = self._definicao;
      if (d) return { text: definicaoDita(d) + d.condicoes.map(avisos).join('') + nota, props: self._ensinadas, confidence: Math.max(0.5, p.confidence), confianca: p.confidence, source: p.source, relation: p.relation, propId: p.id };
      return { text: self._ensinadas.map(p => PropResponseBuilder.propToSentence(p, lang) + excepcao(PropositionStore.excepcaoDe(p)) + outroNumero(p, lang) + avisos(p)).join(' ') + nota, props: self._ensinadas,
        confidence: Math.max(0.5, p.confidence), confianca: p.confidence, source: p.source, relation: p.relation, propId: p.id };
    }
    if (self._operacao === 'perguntar') {
      const r = perguntado(self._entrada, lang);
      if (r) return r;
    }

    const relevant = PropositionStore.queryRelevant(enrichedTokens || tokens, 4);
    if (relevant.length === 0) return null;

    const best = selectBest(relevant, speechAct);
    if (!best) return null;

    // Marca como usada
    PropositionStore.markUsed(best);

    const sentence = propToSentence(best, lang);
    if (!sentence) return null;

    // Uma pergunta que não foi percebida não recebe um facto parecido como se fosse a resposta
    if (self._operacao === 'perguntar') return desconhecido('Não percebi bem a pergunta. O que sei sobre o tema: ' + sentence, [best]);

    // Para questões, pode adicionar uma segunda proposição relacionada
    // FIX: agora valida que a segunda proposição tem objecto real e não é
    // um fragmento sem sentido ("Parar é." sem complemento)
    let text = sentence;
    if (speechAct?.act === 'question' && relevant.length > 1) {
      const second = relevant.find(p => p.id !== best.id &&
        p.source === 'taught' && p.confidence > 0.5 && p.object);
      if (second) {
        const s2 = propToSentence(second, lang);
        if (s2 && s2 !== sentence && s2.length > 4) text += ' ' + s2;
      }
    }

    // Marca de confiança
    const confMark = best.source === 'inferred'
      ? (lang === 'pt' ? ' (inferido)' : ' (inferred)')
      : '';

    return {
      text:       text + confMark,
      props:      relevant.slice(0, 3),
      confidence: best.confidence,
      source:     best.source,
      relation:   best.relation,
      propId:     best.id,
    };
  }

  return { build, propToSentence, selectBest, citar, ditoDe, oQueAcontece };
})();

// Uma frase que não foi percebida não é guardada, e a pessoa fica a saber porquê
const SAUDACAO = /^(olá|oi|bom dia|boa tarde|boa noite|obrigad[oa]|adeus|até|tudo bem|sim|não|ok|está bem|desculpa)(?=[\s,.!]|$)/i;
function explicarLeitura(l, texto) {
  if (!l || !l.motivo || SAUDACAO.test(texto.trim())) return null;
  if (l.leituras) return `Esta frase pode ser lida de mais do que uma maneira: ${l.descricoes.map((d, i) => `${i + 1}) ${d}`).join('; ')}. Não guardei nenhuma. Escreve só a que queres dizer.`;
  const falta = Estrutura.esclarecer(texto); if (falta) return `Não guardei esta frase. ${falta}`;
  const palavras = texto.trim().split(/\s+/).length;
  return palavras >= 3 || (l.verbo && palavras >= 2) ? `Não guardei esta frase. ${l.motivo}.` : null;
}

// ============================================================================
// PATCH DE INTEGRAÇÃO
// ============================================================================
(function applyPropositionPatch() {
  const _orig = self.onmessage;

  self.onmessage = async function(e) {
    const { command, payload } = e.data;

    // ── Comandos novos ────────────────────────────────────────────────────────
    if (command === 'getPropositions') {
      self.postMessage({
        type:        'propositionsState',
        stats:       PropositionStore.stats(),
        propositions: PropositionStore.all(0.2).slice(0, 50),
      });
      return;
    }

    if (command === 'teachProposition') {
      // Permite ensinar proposições directamente via interface
      const { subject, relation, object, confidence } = payload || {};
      if (subject && object) {
        const fakeTokens = [subject, relation||'é', object].map(f => ({
          form: f, roles: { isStop: false, isNeg: false, isCausal: false },
          semanticWeight: 0.8, psi: anchorPsi({ form: f, roles: {}, semanticWeight: 0.8 })
        }));
        const prop = PropositionStore.teach(fakeTokens, fakeTokens, {
          confidence: confidence || 1.0, cycle: brain.cycle
        });
        self.postMessage({ type: 'propositionTaught', prop });
      }
      return;
    }

    // ── perceive / chat: intercepta e ensina proposições ─────────────────────
    if (command === 'perceive' || command === 'chat') {
      const inputStr = typeof payload === 'string' ? payload : '';

      // Extrai tokens para o PropositionStore
      const tokens         = SemanticTokenizer.extract(inputStr);
      const enrichedResult = typeof CompositionalWeight !== 'undefined'
        ? CompositionalWeight.compute(tokens)
        : { tokens };
      const enrichedTokens = enrichedResult.tokens || tokens;

      const op = classificarOperacao(inputStr);
      self._operacao = op.operacao;
      self._respostaOperacao = null;
      self._lastTaughtProp = null;
      self._lastConflict   = null;
      self._definicao = null;
      self._entrada = inputStr; self._leitura = null; self._ensinadas = null;

      if (op.operacao === 'ensinar') {
        // rawInput é essencial para os operadores "mas" e "também", que
        // operam sobre a frase original, não sobre tokens já processados
        const taught = PropositionStore.teach(tokens, enrichedTokens, {
          confidence: 1.0, cycle: brain.cycle + 1, rawInput: inputStr,
        });
        if (taught?.conflict) {
          self._lastConflict = taught;
          // Só uma contradição nova conta, e uma vez
          if (taught.isNew) Metacognition.update({ frustration: 0.12, confidence: -0.05 });
          if (taught.corrected) self._respostaOperacao =
            `Já me corrigiste isto antes. Se afinal está certo, responde /confirmar:"${inputStr.replace(/["]/g, '').replace(/[.!\s]+$/, '')}".`;
        } else {
          self._lastTaughtProp = taught;
          if (taught?.synonymRegistered) self._respostaOperacao = `Passo a usar ${taught.verbs.map(v => `"${v}"`).join(', ')} como verbos com o mesmo sentido.`;
          self._ensinadas = !taught || taught.synonymRegistered ? null : taught.varias ? taught.props : [taught];
          if (!taught) self._respostaOperacao = explicarLeitura(self._leitura, inputStr);
        }
      } else if (op.operacao === 'supor') {
        const h = SemanticTokenizer.extract(op.texto);
        const guardada = PropositionStore.teach(h, h, { hypothesis: true, cycle: brain.cycle + 1, rawInput: op.texto });
        if (guardada) self._respostaOperacao = guardada.epistemic === 'ensinado'
          ? 'Isso já está confirmado na minha memória.'
          : `Fica como hipótese, sem contar como facto. Para a confirmar: /confirmar:"${op.texto.replace(/["]/g, '').replace(/[.!\s]+$/, '')}".`;
      }

      // Handler original
      await _orig.call(this, e);

      // Pós-processamento: emite estado das proposições
      if (brain.cycle % 5 === 0) {
        self.postMessage({
          type:  'propositionsUpdate',
          cycle: brain.cycle,
          stats: PropositionStore.stats(),
          recent: PropositionStore.all(0.5).slice(0, 10).map(p => ({
            subject:   p.subject,
            relation:  p.relationLabel,
            object:    p.object,
            confidence: +p.confidence.toFixed(2),
            source:    p.source,
          })),
        });
      }

      return;
    }

    return _orig.call(this, e);
  };

  console.log('[AIO-Patch] PropositionStore aplicado.');
})();

// ── Patch ResponseSynthesizer — usa PropositionStore como fonte primária ──────
// ── PORTÃO DE HONESTIDADE ──────────────────────────────────────────────────
// Antes de cair no fallback geométrico (KD-Tree + Planner), verifica se o
// input é genuinamente desconhecido — nenhum dos seus tokens significativos
// existe no PropositionStore nem no grafo de nós com uso real. Se for
// desconhecido, recusa responder com confiança em vez de costurar conceitos
// geometricamente próximos mas semanticamente irrelevantes.
// Resolve: "Why" → "Fogo queima O fogo é energia." (alucinação por
// proximidade geométrica). Agora devolve honestamente "não sei".
function isInputKnown(tokens) {
  const meaningful = (tokens || []).filter(t => !t.roles?.isStop && (t.semanticWeight||0) > 0.3);
  if (meaningful.length === 0) return false;

  for (const t of meaningful) {
    const form = t.form;
    if (!form) continue;

    // 1. Existe como sujeito ou objecto de alguma proposição (mesmo deprecated/disputed)
    const bySubj = PropositionStore.queryBySubject(form, 0, true);
    const byObj  = PropositionStore.queryByObject(form, 0, true);
    if (bySubj.length > 0 || byObj.length > 0) return true;

    // 2. Existe no grafo de nós com utilização real (fireCount > 0)
    let foundInGraph = false;
    brain.nodes.forEach(node => {
      if (foundInGraph) return;
      const lex = node.signature?.lexical?.toLowerCase() || '';
      if (lex.includes(form.toLowerCase()) && (node.fireCount || 0) > 0) foundInGraph = true;
    });
    if (foundInGraph) return true;
  }
  return false;
}

(function patchSynthesizerWithProps() {
  const _origSynth = ResponseSynthesizer.synthesize;

  ResponseSynthesizer.synthesize = function(opts) {
    const { input, semantic } = opts;
    const lang      = ResponseSynthesizer.detectLang(input || '');
    const speechAct = self._currentSpeechAct;
    const tokens    = semantic?.tokens || SemanticTokenizer.extract(input || '');

    if (self._respostaOperacao) return {
      text: self._respostaOperacao, lang, intent: 'operation', regime: opts.regime || 'STABLE',
      resonance: 0, tension: 0, plannerUsed: false, propUsed: false, psiInput: null, collapsed: [],
      recalled: [], episodicBoost: 0, contextPsi: opts.context?.contextPsi || null,
    };

    // ── Tenta responder com proposições verificadas primeiro ─────────────────
    const propResult = PropResponseBuilder.build(
      tokens,
      self._enrichedTokens || tokens,
      speechAct,
      lang,
      opts.cycle
    );

    if (propResult && propResult.confidence >= 0.5) {
      // Resposta baseada em proposição verificada — alta fiabilidade
      const psiInput = opts.context?.contextPsi || null;

      return {
        text:             propResult.text,
        lang,
        intent:           opts.decision?.action || 'proceed',
        regime:           opts.regime || 'STABLE',
        resonance:        propResult.isUnknown ? 0 : Math.round((propResult.confianca ?? propResult.confidence) * 100), // o que a página mostra
        tension:          0,
        plannerUsed:      false,
        propUsed:         true,             // flag: veio do PropositionStore
        propSource:       propResult.source,
        propRelation:     propResult.relation,
        propConfidence:   propResult.confidence,
        usedProps:        propResult.props,
        psiInput,
        collapsed:        [],
        recalled:         opts.context?.recalledEpisodes || [],
        episodicBoost:    opts.context?.episodicBoost    || 0,
        contextPsi:       opts.context?.contextPsi       || null,
      };
    }

    // ── PORTÃO DE HONESTIDADE ────────────────────────────────────────────────
    // Sem proposição directa E o input não é reconhecido em lugar nenhum
    // do sistema → recusa, não alucina por proximidade geométrica.
    if (!isInputKnown(tokens)) {
      return {
        text: lang === 'pt'
          ? 'Não sei. Não tenho informação sobre isto ainda.'
          : "I don't know. I don't have information about this yet.",
        lang,
        intent:        'unknown',
        regime:        opts.regime || 'STABLE',
        resonance:     0,
        tension:       0,
        plannerUsed:   false,
        propUsed:      false,
        isUnknown:     true,
        psiInput:      null,
        collapsed:     [],
        recalled:      opts.context?.recalledEpisodes || [],
        episodicBoost: opts.context?.episodicBoost    || 0,
        contextPsi:    opts.context?.contextPsi        || null,
      };
    }

    // ── Fallback: pipeline original (KD-Tree + Planner) ──────────────────────
    // Só chega aqui se pelo menos UM token do input é genuinamente conhecido
    const original = _origSynth.call(this, opts);

    if (original) {
      // O percurso geométrico junta conceitos próximos sem os relacionar: o texto
      // que produz não é conhecimento, e não é mostrado como resposta.
      original.text        = lang === 'pt' ? 'Não sei. Ainda não aprendi nada que responda a isto.' : "I don't know. I haven't learned anything that answers this yet.";
      original.propUsed    = false;
      original.propMissing = PropositionStore.size === 0;
    }

    return original;
  };

  console.log('[AIO-Patch] ResponseSynthesizer patchado com PropositionStore + portão de honestidade.');
})();

// ── Patch AutonomousLoop: inferência periódica ─────────────────────────────────
(function patchAutonomousLoopProps() {
  const _orig = AutonomousLoop._step.bind(AutonomousLoop);

  AutonomousLoop._step = async function() {
    await _orig();

    // Inferência transitiva a cada 40 ticks
    if (this._tick % 40 === 0 && PropositionStore.size > 1) {
      PropositionStore.runInference();
    }

    // Expõe stats no tick
    if (this._tick % 10 === 0) {
      self.postMessage({
        type:      'propStoreTick',
        tick:      this._tick,
        propStats: PropositionStore.stats(),
      });
    }
  };
})();

// ── Warmup no arranque ────────────────────────────────────────────────────────
(function initPropositionStore() {
  const _origMsg = self.onmessage;
  self.onmessage = async function(e) {
    if (e.data.command === 'init') {
      await PropositionStore.warmup();
    }
    return _origMsg.call(this, e);
  };
})();
