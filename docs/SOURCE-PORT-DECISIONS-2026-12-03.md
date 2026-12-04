# Decisão sobre a leva de fontes de 2026-12-03

Decisão: portar tudo que cabe numa responsabilidade que o exonous já tem, reescrito com as nossas palavras, e aceitar os novos pins. Pular o que é plumbing de outra ferramenta, o que conflita com simplificações deliberadas ou o que o upstream apagou. Cada salto abaixo tem motivo.

## Estado da entrega

| PR | Conteúdo | Fonte |
| --- | --- | --- |
| [#93](https://github.com/zaqueu-1/exonous/pull/93) | Prosa completa em perguntas ao usuário; revisão de necessidade no `exo-qa`; done-checks que discriminam; nunca apressar agente rodando | nomos-terse, deliver-engine |
| [#94](https://github.com/zaqueu-1/exonous/pull/94) | Correções de migrations (NOT NULL sem default falha), lifespan em testes FastAPI, aceitação no alvo, pods substituídos no Kubernetes, AwesomeAssertions; referências de Celery e Terraform; notas de prompt cache | techne |
| [#95](https://github.com/zaqueu-1/exonous/pull/95) | Correções de fatos em ui-motion e native-ui; referências de coreografia, gestos, performance e remoção | ui-motion |
| [#96](https://github.com/zaqueu-1/exonous/pull/96) | Referência de copy; hover, alvo de 24px, RTL, escrita árabe, gestos interrompidos, quebra de linha, layout shift | ui-design-styles, ui-design |
| [#97](https://github.com/zaqueu-1/exonous/pull/97) | Stop checks acham a config do formatter acima do `package.json` em monorepos | techne |
| [#98](https://github.com/zaqueu-1/exonous/pull/98) | Guard `no-verify` contra 9 classes de bypass, mais os caminhos fail-open achados na revisão de segurança | techne |
| [#99](https://github.com/zaqueu-1/exonous/pull/99) | Engine do ui-design 0.1.35 com wrapper só-offline (adr-0018) | ui-design |
| esta | Pins aceitos, mapa de ui-design-styles refeito, este registro | todas |

## Base da análise

Artefatos: `port-manifest.json` e `summary.md` do Source review (run 47126129534, `2026-12-03T14:25:27Z`). O revisor do CI devolveu 0 adopt, 46 defer e 25 reject, quase tudo por falta de contexto, porque cada diff chega cortado em 8 mil caracteres. Por isso a triagem foi refeita lendo os diffs completos nos mirrors locais, fonte por fonte, e cada porte passou por testes, pelo gate de originalidade e por revisão (`exo-qa`; `exo-security` nos hooks e no engine).

## Portado

| Fonte | Escopo | O que entrou |
| --- | --- | --- |
| techne | map-076 | Guard `no-verify`: nome do git em qualquer grafia, `env -S/-C`, wrappers, texto enviado para shell, código inline de interpretador, alias e include, função e `case`, expansão de chaves, `pull`/`revert`. A revisão de segurança achou e fechou caminhos fail-open: input quadrático que estourava o timeout, limites de aninhamento que liberavam e um veredito que não saía. |
| techne | map-079 | Nomes de config do prettier e raiz do formatter em monorepo. |
| techne | map-020, map-045, map-055, map-064, regra C# | Lifespan em testes, migrations, aceitação no alvo, pods substituídos, AwesomeAssertions. |
| techne | discovery | Celery (python), Terraform (delivery), notas de prompt cache (ml). |
| ui-motion | map-001 a map-013, discovery | Correções de fatos (Sonner 2.0.8, Base UI 1.9, Swift) e quatro referências novas. |
| ui-design-styles | discovery | `styles/copy.md`. |
| ui-design | watch-001 a watch-005 | Referências independentes do engine e o bump do engine 0.1.35, com allowlist offline, estado isolado e URLs só locais. |
| nomos-terse | watch | Prosa completa em perguntas ao usuário, dentro do orçamento de 4.5 KB. |
| deliver-engine | watch | Revisão de necessidade, done-checks que discriminam, caminhos relativos à raiz, nunca apressar agente. |

## Não portado

| Fonte | Escopo | Motivo |
| --- | --- | --- |
| techne | map-077, map-078, map-080, `hooks.json` | O local já cobre (MultiEdit, caminhos de diagnóstico) ou não se aplica. |
| techne | map-003, 022, 030, 054, 059, 063, 065, `rules/common` | Fora do propósito local ou já coberto por nomos e praxis; `rules/common` tem 245 B de folga no limite de 4 KB. |
| techne | map-076, partes | Rastreio de estado do shell e varredura de todo argumento de comando desconhecido (bloquearia `gh pr create --body` com o texto). Prefixo `--no-v` mantido em `--no-veri`. |
| ui-motion | `learn-taste`, `ask-emil`, `break-ui`; afirmação do Motion 14.2 | Persona e afirmações que não deu pra verificar. |
| ui-design-styles | reestruturação em kit de 1631 arquivos; map-002 a map-013 | Kit com scripts, assets e gate próprio fora do nosso modelo; os demais são arquivos que o upstream apagou e que já mantemos. |
| ui-design | `foundations`, `font-fetch`, `font-match --rank`, `generate-image`, login, conta, upload | Mandam dado para fora da máquina (adr-0018). |
| nomos-terse | "manter comentários existentes"; discovery de skills | Conflita com a regra de cortar comentário longo; o resto é ferramenta própria do upstream. |
| deliver-engine | comandos, agentes extras, `gsd-core` | Plumbing do runtime upstream sem equivalente local. |
| atlas, biblos, browser | todos | Nomes de ferramenta, URL e comando de launch inalterados. O pin do atlas vai para o release v0.12.1 (já instalado, digests conferidos), não para o `main` não lançado. |
| sophia | watch-001 (3 commits) | Sem mirror local; a URL só existe nos secrets do CI. Fica para a próxima leva. |

## Pins

Aceitos nos candidatos revisados: techne `4adeee67`, ui-motion `f2a50de0`, ui-design-styles `952435f6`, ui-design `1b869a1e`, nomos-terse `41d4d9af`, deliver-engine `6375d1e8`, biblos `4ee27f09`, browser `935322d4`. atlas vai para `a7158ac2` (v0.12.1). Os campos `version` de ui-design e deliver-engine saem porque os candidatos não são releases. O `map` de ui-design-styles passa a apontar para os caminhos que existem depois da reestruturação; o `originality.local` continua cobrindo `ui-mockup`.

## Pendências

- Guard: chaves de sequência (`{n..n}`) e hook assíncrono lido como allow; os dois são LOW e não há hook assíncrono hoje.
- Engine: download no primeiro uso fora de darwin-arm64 (verificado por hash), launchers crus executáveis direto e atribuição dos crates Rust, que o upstream não publica.
- deliver-engine não tem bloco `originality` em `sources.json`, então o gate não roda para ele.
