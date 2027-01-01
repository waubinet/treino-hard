# Plano e evidências de teste

## 3.13.0 — aviso após seis fichas

164/164 testes de lógica e dados; 99/99 de navegador. Em Chrome 390 × 844, a semana pelos controles mostrou o aviso somente no sexto resumo. Cenários separados: avançar 1 → 2, manter 2, avançar 7 → deload e encerrar 8 sem nova semana. Conferida igualdade das sessões após recarga. Teste de lógica exclui repetição, parcial, cancelamento, remarcação e semana distinta. Sintaxe e revisão local offline passaram, esquema 17, cache treino-hard-v3.13.0, zero erros de página/console. Logs locais em output/playwright/*3.13.0.log.

## 3.12.1 — oito semanas e recuperação

163/163 testes de lógica/dados e 98/98 no Chrome. Sintaxe aprovada. Recarga offline local confirmada, versão e cache 3.12.1, esquema 17, zero erros de página/console. Logs locais em output/playwright/{unit,browser,local}-3.12.1.log.

- Chrome 390 × 844, relógio simulado: seleção das oito semanas pela interface, séries sintéticas gravadas no banco descartável usando as sessões planejadas pelo app, FORDO 6/6 em cada domingo. Não equivale a 48 treinos digitados à mão. O cenário semanal separado opera os controles reais de cada treino.
- Semanas 1–7: 102 séries equivalentes por semana; deload 14/12/10/14/12/9 = 71. Total 785. Testados por registro o topo com RIR correto e controles negativos de carga ausente, dor, RIR ausente e repetições insuficientes. Nenhum aumento no deload. Teste separado de ordenação com três referências no mesmo dia.
- Exportação JSON → limpeza confirmada → importação pela interface → igualdade das 48 sessões, ajustes, oito medições bilaterais, oito caminhadas e oito rotinas. Reinício com arquivamento das 48 sessões. Testes separados de falha de gravação, importação inválida, pausa, remarcação e reabertura.
- 49 vínculos para 42 IDs do YouTube, 44 classificados como exatos e cinco guias gerais, três externos. Conferência por amostras visuais, incluindo novas tentativas no YouTube quando anúncio ou carregamento impediram a inspeção incorporada. Entre os trechos: voador com pegadores, puxadas supinada e neutra, remada com anilhas, agachamento livre e Smith. Não equivale à reprodução integral nem à confirmação de todos os players incorporados. Logs locais video312.log, video2.log, video3.log e video4.log.

## 3.12.0 — limpeza confirmada

162 testes de dados/cache e 96 em Chrome passaram. No IndexedDB, confirmação vazia e cancelamento não apagaram a caminhada; abortar a transação preservou o registro. Nova tentativa iniciou a semana 1 com outro ciclo, sem caminhada e com duração personalizada de vacuum preservada. No fallback, revisão divergente bloqueou a limpeza e a confirmação válida removeu o snapshot. Revisão local offline: esquema 17, cache treino-hard-v3.12.0, zero erros. Logs em output/playwright/*3.12.log. Sem teste em iPhone físico.

## Rodada 3.11.2 / esquema 17 — auditoria de uso semanal

- No Chrome, com dados fictícios e tela de 390 × 844, a simulação percorreu Empurrar, Puxar e Pernas A e B: mobilidade, aquecimentos, cargas, repetições, RIR, registros por lado, reaproveitamento da máquina e check-in. Foram 20 + 16 + 15 séries de trabalho em cada metade da semana, 102 equivalentes no total. FORDO mostrou 6 de 6 no domingo e 0 de 6 na segunda seguinte, com os seis registros preservados.
- Regressões: cópia e sugestões por posição da série; lacunas sem deslocar cargas; comparação entre lados sem inventar zero; remarcação em data passada e toque duplo; descarte de desfazer e descanso ao reler dados de outra aba; contagem pela data efetiva, faixas e totais na semana de descarga. Testada também a reabertura com pausa longa e ida/volta de backup na migração 16 → 17.
- Na primeira execução completa, uma expectativa antiga exigia que a carga da segunda série ocupasse a primeira, interrompida por dor. O teste passou a exigir a primeira posição vazia e a segunda com a carga original, mantendo a verificação de exclusão da série interrompida dos recordes.
- Resultado local final: **161/161** testes de lógica/dados/cache e **95/95** de navegador, sem falhas, cancelamentos ou testes ignorados. Sintaxe e diferenças verificadas. Revisão local em Chrome com app 3.11.2, esquema 17, cache `treino-hard-v3.11.2`, recarga offline e zero erros de página/console. Ficha e periodização inalteradas.
- Evidências locais em `output/playwright/`: `unit-3.11.2.log`, `browser-3.11.2-final.log`, `local-3.11.2.log` e capturas em `3.11.2-local/`. A simulação não substitui iPhone físico, instalação nativa, leitor de tela real ou reprodução individual dos vídeos.

## Rodada 3.7.2 / esquema 13 — 2026-10-23

Gate local aprovado: **156/156** testes de lógica/dados/cache e **83/83** em Chrome (80 cenários principais e três subtestes), zero falhas, cancelamentos ou ignorados na execução final (**481.429 ms**). Publicação e smoke público aprovados.

- Sintaxe de JavaScript/testes/scripts e `git diff --check` aprovados. **156/156** testes de lógica/dados/cache passaram; log `output/playwright/unit-3.7.2.tap.log`.
- Novos cenários dirigidos: estados Hoje sem reabertura/retomada implícita; próximo pendente e mobilidade; foco de navegação; rascunho de Medidas, falha e descarte; edição durante gravação lenta/submissão duplicada; seleção do lado pendente; guarda PWA antes/depois do flush e após ativação; desfazer contextual; encerramentos com falha/retry e preservação do intervalo de outra sessão; anúncio do novo descanso.
- Suíte final sobre o código corrigido: `output/playwright/browser-3.7.2.tap.log`. Smoke local `node tests/visual-review.cjs` aprovado, com app/cache 3.7.2 e esquema 13; tema/hashes dos assets, migração de quatro sessões fictícias, autosave sem blur, alternativas e vínculos de vídeo, atalho de pendência, descanso contextual, rascunho/descarte, larguras 320/390/1280 e recarga offline. Zero erros de página/console. Quinze capturas salvas e inspecionadas em `output/playwright/3.7.2-local/`; log `output/playwright/visual-3.7.2-local.log`. Capturas de elementos longos podem registrar a navegação fixa sobre o elemento; não equivalem à composição de um único viewport.
- GitHub Pages confirmou `built` para o commit funcional **`e974b2ddd6b16c63bd1bc512e5750d36806965e3`**. Smoke público em `https://waubinet.github.io/treino-hard/?v=e974b2d` repetiu os gates, inclusive atalho, rascunho/descarte, botão contextual do descanso e offline; app/cache 3.7.2, esquema 13 e zero erros de página/console. Log `output/playwright/visual-3.7.2-public.log`; quinze capturas públicas, com conferência visual adicional das três interfaces alteradas (resumo, rascunho e cronômetro).
- Comparação HTTP do conteúdo público de core/app/workouts/storage/measurements, styles, worker, HTML e manifest com os arquivos locais: todos iguais ao desconsiderar somente CRLF/LF. Os quatro assets de imagem também tiveram SHA-256 confirmado pelo smoke. Não basta que o push tenha terminado para declarar publicação.
- A regressão PWA lenta inicialmente bloqueou todas as gravações do teste (inclusive o blur) e expirou esperando a fila. O controle foi corrigido para suspender só a primeira gravação; a janela continua demonstrada e o caso final passou (`functional-pwa-final-3.7.2.tap.log`). Nenhum erro de console foi filtrado. Execuções completas preliminares interrompidas foram preservadas e não contam como gate aprovado.
- Ficha/catalogo/modelo (`workouts.js`, `legacy-v12.js`, `measurements.js`) sem alterações contra `main`; apenas APP_VERSION e nome do cache evoluem. Periodização, esquema 13, progressão e identidade por variação/máquina/lado continuam nos testes canônicos.
- Limites: contextos descartáveis e dados fictícios em Chrome. Não substituem iPhone físico, leitor de tela real ou instalação nativa. O rascunho de Medidas é apenas em memória e não promete sobreviver ao fechamento do app.

## Rodada 3.7.1 / esquema 13 — 2026-10-23

Gate local aprovado: **156/156** testes de lógica/dados/cache e **69/69** em Chrome, zero falhas, cancelamentos ou ignorados na execução final (**435.232 ms**). Publicação e smoke público aprovados.

- Sintaxe dos scripts/testes e `git diff --check` aprovados. 156/156 testes de lógica/dados/cache passaram; log `output/playwright/unit-3.7.1.tap.log`.
- Cenários dirigidos: refino visual, contraste, responsividade/texto ampliado e cartão canônico aprovados (4/4). Após o ajuste final do resumo e do seletor, refino/responsividade passaram (2/2), e o refino foi repetido com medição do texto da faixa de trabalho (1/1).
- O cenário novo verifica orientação recolhida, abertura por Enter sem gravação, preservação da abertura após iniciar/redesenhar, todas as ações na ordem original, primária em largura total, RIR `5+`, chevron e faixa de repetições sem corte em 320/390/430/440/460/560/760 px, metadados em blocos e espaçamento do formulário.
- Teste de contraste agora expande a orientação antes de medir, para não ignorar seu texto por estar recolhida. Os demais gates de persistência, CSP, PWA e ficha permanecem ativos.
- Revisão visual atual, com antes/depois e foco/RIR: `output/playwright/ui-polish-3.7.1/`; detalhes em `UI-REFINO-3.7.1.md`. Suíte completa final aprovada em `output/playwright/browser-3.7.1.tap.log`: **69/69**.
- Primeira suíte completa: 68/69 em 447.886 ms. A única falha foi um carregamento de `styles.css` com `net::ERR_NO_BUFFER_SPACE` no cenário de troca de semana; as asserções de dados do cenário passaram. Sua repetição isolada passou sem alteração no app (1/1, 10.647 ms). Registro preservado em `browser-3.7.1-first.tap.log`; repetição completa exigida, sem silenciar o erro nem alterar configurações do sistema.
- Repetição completa aprovada, inclusive o cenário anterior, sem mudança no app ou filtros de erro. Smoke local `node tests/visual-review.cjs` passou: app/cache 3.7.1, esquema 13, orientação recolhida/expansível, grade de ações, metadados em blocos, gap de Medidas, tema e hashes das imagens. Migração de quatro sessões fictícias, backup, autosave sem blur, variantes/vídeos, larguras 320/390/1280 e reload offline conferidos; zero erros de página/console. Doze capturas finais inspecionadas em `output/playwright/3.7.1-local/`; log `output/playwright/visual-3.7.1-local.log`.
- Pages confirmou `built` para o commit funcional **`d18c0951c2feeda4071f4d5d7aa4e68564b2b264`**. Smoke público em `https://waubinet.github.io/treino-hard/?v=d18c095` repetiu os gates de componentes, tema, hashes, app/cache 3.7.1, esquema 13, migração, backup, autosave, variantes/vídeos e offline; zero erros de página/console. Log `output/playwright/visual-3.7.1-public.log`.
- IAB público: confirmada a atualização explícita por “Atualizar agora”, sem limpeza de dados; Ajustes mostra app/cache 3.7.1 e esquema 13. Novas ações e orientação recolhida inspecionadas em `ui-polish-3.7.1/10-public-session.jpg`; versão/cache em `11-public-version.jpg`. Zero erros de console no fluxo.
- Esquema 13, ficha 3.6.10, logo/ícones e catálogo de vídeos inalterados. Alterações em `app.js` são de composição/estilo, sem mudar eventos, regras, gravação ou conteúdos de orientação.
- Limites: contextos descartáveis e dados fictícios em Chrome; não substituem iPhone físico, leitor de tela real ou instalação nativa.

## Rodada 3.7.0 / esquema 13 — 2026-10-23

Gate local aprovado: **156/156** testes de lógica/dados/cache e **68/68** cenários em Chrome, zero falhas, cancelamentos ou ignorados. Suíte completa final em **390.319 ms**. Publicação e smoke público aprovados.

- Sintaxe dos scripts/testes verificada; 156/156 testes de lógica/dados/cache passaram. Log: `output/playwright/unit-3.7.0.tap.log`.
- Cenários dirigidos de neutralidade da identidade, contraste aplicável, larguras móveis/texto ampliado, ícones e cartão de exercício passaram. Primeira execução registrou aviso de CSP reescrita pelo Kaspersky; separador final corrigiu a concatenação. O cenário de CSP passou após isolar sua resposta HTML dos intermediários, sem alterar o código de segurança do app nem silenciar erros.
- Novo gate de identidade mede tokens e seleções em escala neutra; gate de ícones confere dimensões, ausência de rosa e zona segura do maskable. Manifesto/meta/CSS compartilham fundo `#111315`.
- Primeira suíte completa: 66/68 passaram em 505.662 ms. As duas falhas eram do harness: leitura do aviso anterior durante importação assíncrona e chamadas externas injetadas pelo Kaspersky (`gc.kis.v2.scr.kaspersky-labs.com/.../dp.onGetFields`) quando o teste de fallback simulava offline. A primeira passou a aguardar uma mutação nova do aviso; o segundo e o cenário de CSP recebem somente a resposta HTML original por interceptação local de teste. Não há filtro que descarte erros; a exigência `errors=[]` permanece. Diagnóstico com URL e repetição dos três cenários passaram (3/3). Nenhuma configuração do antivírus foi alterada.
- Segunda suíte: 67/68 em 388.836 ms; a única falha veio do `longpooling` do mesmo domínio do Kaspersky durante o teste longo de sequência, no final após as asserções funcionais. O transporte de HTML original foi centralizado em `openApp` para todos os testes comuns com service workers bloqueados. Os testes PWA/offline com worker habilitado mantêm transporte real; não foram filtrados erros nem alteradas proteções do sistema.
- Revisão visual IAB: quatro telas antes/depois, foco interno de feedback e desktop, com imagens inspecionadas. Evidências e prompt da logo em `DESIGN-3.7.0.md`.
- Suíte completa final: `node --test --test-concurrency=1 --test-reporter=tap tests/browser.test.cjs`, log `output/playwright/browser-3.7.0.tap.log`, **68/68** aprovados. As execuções anteriores foram preservadas nos logs `browser-3.7.0-first.tap.log` e `browser-3.7.0-second.tap.log`.
- Smoke local `node tests/visual-review.cjs` aprovado: tema CSS/meta/manifesto alinhado, logo 512 carregada e SHA-256 exato dos quatro assets; comparação corporal atual contínua/anterior tracejada; nove capturas inspecionadas. Quatro sessões fictícias migradas, backup, autosave sem blur, variantes dos supinos e onze vínculos/recortes de vídeo conferidos. Larguras 320/390/1280 sem overflow global, cache `treino-hard-v3.7.0`, reload offline e zero erros de página/console. Log: `output/playwright/visual-3.7.0-local.log`; imagens em `output/playwright/3.7.0-local/`.
- Pages confirmou `built` para o commit funcional **`947ef3bc601b348e984a5a764d88c92f4dd0952c`**. Smoke em `https://waubinet.github.io/treino-hard/?v=947ef3b` passou: versão 3.7.0, esquema 13, cache correto, tema/meta/manifesto grafite, SHA-256 dos quatro assets igual ao pacote local, comparação corporal contínua/tracejada, migração de quatro sessões fictícias, backup, autosave sem blur, variantes/vídeos e reload offline; zero erros de página/console. Log: `output/playwright/visual-3.7.0-public.log`; capturas em `output/playwright/3.7.0-public/`.
- Conferência visual adicional no IAB público: tema/logo renderizados; instalação anterior mostrou cache 3.6.10 até o aviso “Atualizar agora”. Após confirmação explícita, Ajustes mostrou app 3.7.0, esquema 13 e cache `treino-hard-v3.7.0`, sem limpeza de dados. Capturas `gray-audit/12-public-today.jpg` e `13-public-settings.jpg` inspecionadas; zero erros de console nesse fluxo.
- Nenhuma mudança em `js/workouts.js`, `js/app.js`, `js/storage.js` ou `js/measurements.js`. `APP_VERSION=3.7.0`, `SCHEMA_VERSION=13`, `WORKOUT_REVISION=3.6.10`, cache `treino-hard-v3.7.0`.
- Limites: Chrome desktop com viewports móveis e dados fictícios; não houve QA em iPhone físico, leitor de tela real ou instalação nativa. A navegação por teclado, contraste e semântica automatizados não provam conformidade completa com WCAG.

## Rodada 3.6.10 / esquema 13 — 2026-10-23

Gate aprovado: **156/156** testes de lógica/dados/cache e **67/67** cenários em Chrome, sem falhas, cancelamentos ou ignorados. Suíte completa em 391.157 ms. Publicação e smoke público aprovados.

- **156/156** testes de lógica/dados/cache aprovados. Duas regressões novas cobrem as opções, vínculos de vídeo, unidade da carga, chaves separadas e manutenção de séries/aquecimento.
- Cenário novo em Chrome aprovado: as duas opções nos supinos de Empurrar A/B, máquina como padrão, troca para barra/halteres, vídeo correspondente, recorte e persistência após reload; sem overflow global em 320/390/1280. Três cenários dirigidos adicionais (atualização física, degrau e faixa) passaram antes da última seleção de vídeo.
- Reprodução real e inspeção individual dos dois IDs finais confirmadas; fonte/limites em `REVISAO-VIDEOS-2026-10-23.md`. Um candidato anterior foi descartado por cartela incorreta e o teste dirigido foi repetido após selecionar BlueFit.
- Inventário executado: 49 associações, 42 vídeos únicos, 44 correspondências de execução e 5 guias-base. WORKOUT_REVISION/APP_VERSION/cache 3.6.10; esquema permanece 13.
- Sessões planejadas recebem a ficha nova pelo refresh existente. Sessões iniciadas/encerradas mantêm a ficha anterior; para conferir num treino de teste antigo, iniciar um novo ciclo pela opção já existente, sem migração adicional criada nesta rodada.
- Sintaxe de todos os scripts/testes e `git diff --check` aprovados. Sete capturas desktop/móvel inspecionadas, incluindo reto com barra e inclinado com halteres; versão/cache 3.6.10, onze registros de vídeo, recorte da barra 0:02–0:24, seleção das alternativas no cartão e ausência de overflow global em 320/390/1280 confirmados. Migração de quatro sessões fictícias, backup, autosave sem blur e reload offline passaram, zero erros de página/console.
- Publicação funcional confirmada: Pages `built` para `a0ccc7ec6982da5d874a6d144c565cb0ebe8cf80`. Smoke público em `https://waubinet.github.io/treino-hard/?v=a0ccc7e` passou: versão/ficha/cache 3.6.10, esquema 13, onze registros de vídeo com IDs/recortes esperados, seletores de barra/halteres no cartão, migração de quatro sessões fictícias, backup, autosave sem blur, responsividade, reload offline e zero erros de página/console.
- Testes com dados fictícios; iPhone físico, leitor de tela e instalação nativa continuam não verificados. A verificação de reprodução real foi feita separadamente dos testes de integração.

## Rodada 3.6.9 / esquema 13 — 2026-10-23

Gate local final aprovado: **154/154** testes de lógica/dados/cache e **66/66** cenários em Chrome, zero falhas, cancelamentos ou ignorados. Suíte completa de navegador em 397.330 ms. Publicação e smoke público aprovados.

- Lógica/dados/cache: **154/154** aprovados. Sintaxe de todos os scripts/testes e `git diff --check` aprovados.
- Quatro novos IDs inspecionados individualmente e com reprodução real confirmada pelo IFrame Player API (estado 1): `m4ky4df0t4Y`, `MhUzkSK2Slk`, `VFd1fO_H7do`, `rXAP7YQF6ps`. Fontes e limites em `REVISAO-VIDEOS-2026-10-23.md`.
- Cenário dirigido de integração: nove associações, incluindo panturrilhas, borboleta, remada e vacuum, abrem ID e recorte corretos. Novo cenário de sessão anterior com `plate_loaded`, carga 45 e snapshot sem a chave nova comprova acesso à curadoria atual sem alterar snapshot ou registros. Ambos aprovados; YouTube interceptado nesses testes, sem alegar reprodução real a partir deles.
- A primeira execução completa foi interrompida após detectar leitura prematura no teste de arquivamento. O teste esperava qualquer revisão posterior e podia capturar o autosave antes de concluir o reset; agora aguarda também o fechamento do modal, que só ocorre após persistência do reset. Repetição dirigida e repetição completa passaram.
- Revisão visual: cinco capturas desktop/móvel inspecionadas, incluindo o novo cartão de remada com anilhas. Larguras 320/390/1280 sem overflow global; quatro sessões fictícias preservadas pela migração, backup, autosave sem blur, cache `treino-hard-v3.6.9` e recarga offline aprovados; zero erros de página/console. O smoke confere nove entradas de vídeo, seus recortes e o vínculo da variante com anilhas.
- Inventário executado: 47 associações, 40 vídeos únicos, 42 correspondências de execução e 5 guias-base. Prescrição, padrão de máquina, esquema e identidades históricas preservados.
- Limites: testes com dados fictícios, sem acessar o perfil pessoal. iPhone físico, leitor de tela real e instalação nativa não executados.
- Publicação funcional confirmada: Pages `built` para `679ee27c6a6ffc83e6c2b19dcdad7d51bda55a07`. Smoke público em `https://waubinet.github.io/treino-hard/?v=679ee27` aprovou versão 3.6.9, esquema 13, cache correto, nove registros de vídeo com IDs/recortes esperados e o vínculo `plate_loaded`. Migração de quatro sessões fictícias, backup, autosave sem blur, responsividade, recarga offline e zero erros de página/console confirmados.
- Orientação reafirmada pelo usuário nesta rodada: o app ainda não está em uso; dados atuais são de teste. Preservação desse histórico não deve ser prioridade de desenvolvimento, sem dispensar correção básica do salvamento futuro.

## Rodada 3.6.8 / esquema 13 — 2026-10-23

Gate local final aprovado: **154/154** testes de lógica/dados/cache e **65/65** cenários em Chrome, zero falhas, cancelamentos ou ignorados. Suíte completa de navegador em 530.759 ms. Dois cenários dirigidos de variantes/integração também passaram antes da execução completa.

- Novos conteúdos: leg press 45° unilateral (1:55–2:45), vacuum em pé (2:18–2:33) e quatro apoios (2:34–2:47). Origem e inspeção individual registradas em `REVISAO-VIDEOS-2026-10-23.md`.
- Reprodução real, independente dos testes simulados: `ausscKK91R8`, `TU9XSn6TYxs`, `fSQ5LGWfnYU` e `7HcK7fmYJP0` chegaram ao estado 1, sem erro, no IFrame Player API em localhost, host `youtube-nocookie.com`.
- Novo cenário de integração: três variantes unilaterais e duas posições de vacuum abrem o ID e recorte corretos dentro do app; preferência interna respeitada. O YouTube é interceptado nesse teste, portanto ele não é prova de reprodução real.
- Inventário conferido no código: 46 associações, 36 vídeos únicos, 38 correspondências exatas e 8 guias-base. Vacuum sentado continua aproximação: ajoelhado sobre os calcanhares não equivale a cadeira.
- Revisão visual: quatro capturas desktop/móvel inspecionadas; larguras 320/390/1280 sem overflow global. Migração preservou quatro sessões fictícias e backup; autosave sem blur, cache `treino-hard-v3.6.8` e recarga offline passaram, com zero erros de página/console. Smoke também confere os cinco registros de vídeo alterados.
- Sintaxe dos scripts/testes e `git diff --check`: aprovados. Nenhuma mudança de prescrição, esquema ou identidades de histórico. Continuam pendentes testes em iPhone físico, leitor de tela real e instalação nativa.
- Publicação funcional confirmada: Pages `built` para `c81ad5f53a8eddb15663b41cd9f74970b67b11d7`. Smoke público em `https://waubinet.github.io/treino-hard/?v=c81ad5f` passou: versão 3.6.8, esquema 13, cache correto, cinco entradas de vídeo com IDs/recortes/incorporação esperados, quatro sessões fictícias migradas, backup, autosave sem blur, recarga offline e zero erros de página/console.

## Rodada 3.6.7 / esquema 13 — 2026-10-23

- 154/154 testes de lógica/dados/cache aprovados; sintaxe e diff check aprovados.
- Suíte completa do navegador: 63/64 passaram em 539.401 ms. A única falha era a expectativa antiga de guia bilateral na extensora unilateral, que passou a ter demonstração específica. Atualizada somente essa expectativa, mantendo a exigência de ressalva no leg press bilateral; repetição dirigida do cenário passou (1/1, 8.274 ms). Nenhuma falha funcional remanescente nos cenários verificados.
- Demonstração de extensora unilateral do Foco30Dias inspecionada em 5, 15 e 22 segundos; origem e limitações em `REVISAO-VIDEOS-2026-10-23.md`. Abre externamente; incorporação ainda não confirmada.
- Revisão visual local: quatro capturas inspecionadas, larguras 320/390/1280 sem overflow global; versão 3.6.7, esquema 13, quatro sessões fictícias migradas, backup, autosave sem blur, cache `treino-hard-v3.6.7`, recarga offline e zero erros de página/console.
- Publicação confirmada: Pages `built` para `9c23869b06e4ed93fe6ee74a49c304b21643ba66`. Smoke público em `https://waubinet.github.io/treino-hard/?v=9c23869` confirmou versão 3.6.7, esquema 13, cache correto, quatro sessões fictícias migradas, backup, autosave sem blur e reload offline, sem erros de página/console.

## Rodada 3.6.6 / esquema 13 — 2026-10-23

- Gate final: **154/154** testes de lógica/dados/cache e **64/64** cenários em Chrome, 0 falhas, 0 ignorados; suíte de navegador em 538.954 ms.
- A primeira execução teve 63/64, com timeout no aviso de atualização da 2.2. O teste fechava o último cliente antigo antes de exigir worker em espera; o navegador podia ativá-lo automaticamente. Mantido um cliente antigo aberto, a execução completa passou, incluindo atualização confirmada e preservação do histórico.
- Vídeo específico de panturrilha unilateral em pé na máquina integrado; origem brasileira conferida no canal atual e inspeção visual documentada em `REVISAO-VIDEOS-2026-10-23.md`. Abre no YouTube; incorporação ainda não confirmada.
- Inventário executável: 46 associações, 33 vídeos únicos, 34 correspondências exatas e 12 guias de movimento-base.
- Sintaxe dos scripts e testes e `git diff --check`: aprovados. Revisão visual: quatro capturas desktop/móvel inspecionadas; larguras 320/390/1280 sem overflow global; migração preservou quatro sessões fictícias e backup; autosave sem blur e reload offline passaram, cache `treino-hard-v3.6.6`, zero erros de página/console.
- Não foi reproduzido novo defeito funcional nos cenários auditados. Isso não substitui testes em iPhone físico, leitor de tela ou instalação nativa, que seguem pendentes.
- Publicação confirmada: commit funcional `f76ee385297d07dd162d9d54c3eb9ff8f06cac9c` com status `built` no Pages. Smoke em `https://waubinet.github.io/treino-hard/?v=f76ee38` passou: versão 3.6.6, esquema 13, cache correto, quatro sessões fictícias preservadas pela migração, backup, autosave sem blur, reload offline e zero erros de página/console.

## Rodada 3.6.5 / esquema 13 — 2026-09-21

Gate local concluído: **154/154** testes de lógica/dados/cache e **64/64** cenários em Chrome (443.283 ms), nenhuma falha, cancelamento ou teste ignorado.

- Sintaxe dos JavaScripts e testes, JSON do manifesto e `git diff --check`: aprovados.
- Quatro regressões novas de navegador: carga 37 salva sem blur e mantida após reload; gravação lenta não confirma edição posterior; falha conserva texto e permite tentar novamente; ocultar a página antecipa salvamento de observação.
- Trinta testes do service worker: resposta HTTP válida preservada quando cache falha por quota/indisponibilidade; fallback da versão atual; erros HTTP mantidos sem cache; instalação incompleta rejeitada; remoção apenas dos caches antigos do app.
- Suíte completa: persistência, concorrência, backups, importações hostis, migrações físicas 11/12 → 13, histórico, lados, progressão, acessibilidade automatizada, vídeos, atualização e offline.
- `tests/visual-review.cjs`: quatro capturas desktop/móvel inspecionadas; larguras 320/390/1280 sem overflow global; migração preservou quatro sessões fictícias e backup; autosave sem blur confirmado; cache `treino-hard-v3.6.5`; reload offline; zero erros de página/console.
- Reprodução real: `s20MPQbKIHQ`, `Prevu525iYQ` e `6OTssJK_sVU` chegaram ao estado 1 no IFrame Player API em Chrome isolado, em 2026-09-21. Isso corrige sua disponibilidade incorporada, não constitui nova revisão visual integral de todo o catálogo.
- Comandos: `node --test tests/app.test.cjs tests/measurements-sides.test.cjs tests/laterality.test.cjs tests/service-worker.test.cjs`; `node --test --test-concurrency=1 --test-reporter=tap tests/browser.test.cjs`; `node tests/visual-review.cjs`.
- Limites: iPhone físico, leitor de tela real e instalação nativa ainda não verificados. As 13 associações classificadas como movimento-base continuam aproximações explícitas. Nenhum dado pessoal foi usado nos testes.

Publicação funcional: commit `a04d99ade864537cdd562d1c0d9a42aee0e24b1d`, confirmado como `built` pelo GitHub Pages em 2026-09-21. O smoke em `https://waubinet.github.io/treino-hard/?v=a04d99a` confirmou versão 3.6.5, esquema 13, cache `treino-hard-v3.6.5`, quatro sessões fictícias preservadas pela migração, backup, carga 37 mantida após reload sem blur, funcionamento offline e zero erros de página/console. Nenhum dado do perfil pessoal do navegador foi acessado.

## Rodada 3.6.4 / esquema 13 — 2026-09-18

Gate local concluído: **124/124** testes de lógica/dados e **60/60** cenários em Chrome aprovados. A rodada corrige quatro associações aproximadas, metadados/recortes de quatro vídeos e o deslocamento de cartões sob a navegação fixa móvel, sem alterar a ficha ou os registros persistidos. O catálogo continua com 46/46 entradas aprovadas e proveniência brasileira fechada. A revisão visual automatizada confirmou versão 3.6.4, cache `treino-hard-v3.6.4`, quatro capturas, recarga offline e zero erros.

Publicação funcional: commit `879e9b992f475b382d29e9ef397ff31fb533b1d1`, confirmado como `built` pelo GitHub Pages. O smoke público com cache-busting confirmou versão 3.6.4, esquema 13, cache correto, migração, backup, funcionamento offline e zero erros de página/console.

## Rodada 3.6.3 / esquema 13 — 2026-09-17

Gate local concluído: **124/124** testes de lógica/dados e **60/60** cenários em Chrome aprovados. O inventário tem 46 entradas e **46 aprovadas**, todas em pt-BR, com origem brasileira verificada e chave resolvida para cada execução possível da ficha. Reutilizações não exatas são identificadas por `coverageScope: foundation` e aparecem na interface como **Guia do movimento-base**, junto da limitação específica. A revisão visual automatizada confirmou versão 3.6.3, cache `treino-hard-v3.6.3`, quatro capturas, recarga offline e zero erros.

## Rodada 3.6.2 / esquema 13 — 2026-09-17

Gate local concluído: **124/124** testes de lógica/dados e **60/60** cenários em Chrome aprovados, além da revisão visual automatizada com quatro capturas, cache `treino-hard-v3.6.2`, recarga offline e zero erros de página/console. O teste real do IFrame Player API confirmou estado 1 para `YJ4kGE3eemY` e `QyvIEdEHzHc`; `yj3CnWaoIRI` respondeu erro 150 e foi corretamente classificado como `external_only`. Inventário atual: 46 entradas, 24 aprovadas e 22 pendentes.

## Rodada 3.6.1 / esquema 13 — 2026-09-17

Gate local concluído: **124/124** testes de lógica/dados e **60/60** cenários em Chrome aprovados. A rodada comprovou 20 séries em Empurrar A/B, 16 em Puxar A/B, três séries na corda e três séries por lado na remada unilateral, além da reconstrução dos planos de teste ainda não iniciados. Revisão visual local, cache `treino-hard-v3.6.1`, migração, backup e recarga offline passaram sem erros.

## Rodada 3.6.0 / esquema 13 — 2026-09-17

Gate local e publicação pública concluídos.

- Núcleo, medidas e lateralidade: **124/124 aprovados**.
- Chrome/Playwright: **60/60 aprovados** em uma única execução final, 0 falhas, em 367.705,480 ms.
- Cobertura dirigida da correção atual: planos futuros vazios recebem a revisão atual da ficha, com aquecimento e séries corrigidos, sem remodelar sessão iniciada, parcial, concluída ou qualquer exercício com execução.
- Ficha validada naquela rodada: exercícios bilaterais de força em máquina usavam três séries efetivas; a remada unilateral ainda mantinha duas séries por lado e o deload limitava a duas.
- Revisão visual automatizada e inspeção das quatro capturas: desktop de medidas, leg press móvel, medidas móveis e mobilidade, sem erro de página/console.
- Migração física 12 → 13: documento, recuperação e backup preservados após recargas; apenas o plano futuro completamente vazio é atualizado para `3.6.0-r2`.
- Núcleo: `node --test tests/app.test.cjs tests/measurements-sides.test.cjs tests/laterality.test.cjs`.
- Navegador: `node --test --test-concurrency=1 tests/browser.test.cjs`, com o `NODE_PATH` abaixo.
- GitHub Pages confirmou como `built` o commit `99a5c67d4629b3e72ce2d898bef30a3ce812bc08`.
- Smoke público com cache-busting confirmou versão 3.6.0, esquema 13, cache `treino-hard-v3.6.0`, migração, backup, recarga offline e zero erros de página/console.

## Estado da versão 3.5.1

Validado localmente e publicado em **2026-08-31**, esquema persistido **12**,
cache `treino-hard-v3.5.1`. O commit funcional
`6834706a33236ecedacb27524aad204ed238ad74` foi integrado em `main`, recebeu
status `built` no GitHub Pages e passou no smoke público com cache-busting.

Resultados do gate local:

- sintaxe de `js/workouts.js`, `js/core.js`, `js/storage.js`,
  `js/measurements.js`, `js/app.js`, `sw.js` e do teste de navegador: **aprovada**;
- `manifest.webmanifest`: **JSON válido**;
- `git diff --check`: **aprovado**, sem erro de whitespace;
- `node --test tests/app.test.cjs`: **82/82 aprovados**;
- `node --test tests/browser.test.cjs`: **52/52 aprovados**
  em Google Chrome real via Playwright, **0 falhas**, exit code 0;
- suíte completa de navegador: **674.259,166 ms**;
- erros de console/página aceitos: **0**;
- URL pública: **HTTP 200**, estado “Salvo neste aparelho”, versão 3.5.1,
  esquema 12, cache `treino-hard-v3.5.1` e **0 erros** no Chrome. O smoke
  rebaixou temporariamente um documento fictício para o esquema 11 e comprovou
  revisão avançada e sessões preservadas após o reload.

## Ambiente e comandos

| Item | Valor |
|---|---|
| sistema | Windows, PowerShell |
| navegador | Google Chrome local controlado pelo Playwright |
| app | estático, servido em `127.0.0.1` por porta efêmera |
| dados | IndexedDB; testes explícitos de `localStorage` e somente leitura |
| branch validada | `codex/3.5.1-mobile-migration` |
| commit-base | `a1f7d07b1a74c732b2c6e3007cddafc3833e2060` |
| commit funcional publicado | `6834706a33236ecedacb27524aad204ed238ad74` |
| URL pública | `https://waubinet.github.io/treino-hard/` |

```powershell
node --check js\workouts.js
node --check js\core.js
node --check js\storage.js
node --check js\measurements.js
node --check js\app.js
node --check sw.js
node --test --test-reporter=tap tests\app.test.cjs
$env:NODE_PATH = 'C:\Users\waubi\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules'
node --test --test-reporter=tap tests\browser.test.cjs
```

Nunca execute duas suítes Playwright ao mesmo tempo. O harness bloqueia service
workers por padrão para os testes de aplicação e os habilita explicitamente nos
casos offline/PWA, reduzindo acúmulo de sockets sem retirar a cobertura real.

## Cobertura comprovada

Os 82 testes de núcleo cobrem catálogo e ficha canônica, periodização,
progressão dupla, comparabilidade por máquina/variação/lado/faixa, migrações,
limites sem truncamento silencioso, IDs únicos, documentos corrompidos,
recuperação, staging, concorrência, snapshots, backups, criptografia,
prototype pollution, CSV, medidas, silhueta, inventário brasileiro de vídeos,
degrau configurável por aparelho e volume direto/secundário por músculo.

Os 52 cenários em Chrome cobrem:

- início, pausa, retomada, finalização parcial/completa, reabertura, cancelamento
  e remarcação, incluindo duração e pausa acumulada;
- modos calendário e sequência, semanas, deload, arquivamento e continuidade;
- carga, repetições, RIR, confirmação explícita, status, foco, rolagem,
  descanso, desfazer, histórico por máquina, degrau personalizado e séries adversas;
- caminhada, vacuum, medidas bilaterais, ciclos, volume muscular, evolução sem
  fragmentação por faixa, JSON, CSV,
  snapshots, backups comuns e criptografados;
- corrupção, importação hostil, esquema futuro, duas abas, queda de IndexedDB,
  falha de quota e ausência total de persistência em modo somente leitura;
- XSS, CSP, teclado, ARIA, contraste WCAG AA, 320–1280 px, zoom de 200%,
  texto ampliado e movimento reduzido;
- manifesto, ícones, zona maskable, funcionamento offline, atualização de cache,
  falha do service worker, migração da versão 2.2 e confirmação durável da
  atualização 3.4/esquema 11 antes do backup inicial;
- ficha canônica dos seis treinos e política de vídeo em pt-BR de criador/canal
  brasileiro com proveniência verificada.

## Limites ainda manuais

- leitor de tela real (NVDA, JAWS ou Narrador);
- instalação pelo prompt nativo `beforeinstallprompt` em perfil limpo;
- importação de um backup real do usuário, depois de guardar cópia externa;

Esses itens não são contados como aprovados pela suíte local.
