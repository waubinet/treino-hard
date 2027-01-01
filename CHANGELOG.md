# Changelog

## 3.13.0 — aviso de semana concluída

- Ao salvar a sexta ficha distinta da semana de periodização ativa, o resumo oferece continuar ou iniciar a próxima semana. Fechar mantém a semana. A escolha não depende do dia da semana nem altera os registros concluídos.
- A passagem da semana 7 para a 8 identifica o deload. Ao finalizar a 8, o resumo orienta como arquivar o ciclo, sem reiniciar ou apagar nada. Mesma ficha, periodização e esquema 17.

## 3.12.1 — auditoria do ciclo completo

- Ao atingir o topo da faixa com RIR dentro da meta, a recomendação pede revisão se faltar carga ou se ela for zero em alguma série de trabalho. Não altera as cargas registradas.
- Histórico e busca de máquina respeitam data e horário. Duas sessões no mesmo dia não fazem uma execução posterior aparecer como referência anterior. Ao iniciar uma pendência, a busca usa a data efetiva.
- Ficha, periodização, catálogo e formato dos dados (esquema 17) preservados. Novo teste de oito semanas, exportação, limpeza, restauração integral das sessões e arquivamento.

## 3.12.0 — começar do zero

- Ajustes → Começar do zero exige digitar APAGAR e confirmar. Reinicia na semana 1 com novo ciclo, sem histórico, medidas, caminhadas, rotinas, decisões de progressão, arquivos de ciclos, snapshots ou cópias automáticas do armazenamento ativo. Preserva configurações, ficha, arquivos externos e material bruto de recuperação. Não executa na atualização.
- No IndexedDB, a troca do documento e a remoção das cópias formam uma única transação. No fallback localStorage, substitui o documento antes de remover as cópias, sob bloqueio entre abas. A revisão continua crescente. Sem mudança de formato (esquema 17).
- Para arquivar o histórico em vez de apagar, continua disponível Ciclos → Zerar periodização.

## 3.11.2 — auditoria da semana completa

- Cargas anteriores e sugestões nos campos seguem a posição da série. Pular uma série na origem ou confirmar uma no destino não desloca as demais. Uma ficha já planejada pode recuperar a máquina ao iniciar, se não houver dados nesse exercício, respeitando variação e lado.
- Resumo da ficha com a faixa inicial e o total da sessão, inclusive terra, deload e consultas históricas. Sem mudanças no catálogo, séries, metas, exercícios ou progressão.
- Evolução distingue carga ausente de zero e não calcula assimetrias sem duas cargas. FORDO separa a data efetiva dos treinos da agenda do ciclo; o selo de PR usa a data real antes de desempatar pelo horário.
- Relato de desconforto do check-in e ocorrências por exercício separados no resumo. Indicação de volume parcial quando faltam cargas.
- Remarcação valida a data no modal e protege contra duplo toque. Ao recarregar outra versão dos dados, ações de desfazer e cronômetro anteriores são descartados.
- Esquema 17: reabrir preserva o início e desconta o tempo fechado. Migração do esquema 16 amplia o intervalo aceito de pausa, sem reconstrução de horários já alterados por versões antigas.

## 3.11.1

- Auditoria móvel de Empurrar A: 3 aquecimentos e 20 séries, pausa e recarga. Bloqueio de zero repetições, proteção de correções contra desfazer e CSV com check-in, Luna, tipo de atividade e FC. 160 testes de dados e 90 de navegador.
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.11.0

- Check-in opcional na finalização, com energia, desconforto e nota curta. Esquema 16 sem respostas retroativas. 160 testes de dados e 88 de navegador.
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.10.1

- Lembrete local após mais de 14 dias com novos registros em Hoje e Ajustes. Exportação JSON apenas por ação manual.
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.10.0

- Importação local CSV e JSON em Caminhada. Esquema 15, horários únicos por minuto e FC média. Validado com arquivos sintéticos de cinco campos.
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.9.0

- Caminhada opcional aos domingos e companhia da Luna no histórico. Migração 13 para 14.
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.8.1

- Recordes por exercício, variação, máquina e lado com data e selo de carga e volume
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.8.0

- Resumo semanal FORDO na aba Evolução
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## 3.7.3

- Foco visível na série pendente, grupos acessíveis e campos em duas linhas até 440 px
- Validação local: testes unitários, Chrome e offline aprovados. iPhone, instalação nativa e leitor de tela real pendentes.

## [3.7.1] — organização e legibilidade da interface — 2026-10-23

- Resumo da sessão com descrição em largura total e ações em grade responsiva, mantendo todas as ações e sua ordem no DOM. Iniciar/Retomar ocupam linha própria; cancelar fica visualmente secundário, sem perder identificação de ação destrutiva.
- A explicação “Faixa, RIR e falha” passa a um bloco expansível recolhido por padrão. O texto foi preservado; abertura por teclado e manutenção do estado durante redesenho do painel verificadas.
- Grupos do formulário de medidas passam a ter espaçamento real entre si. Títulos e descrições de cartões de apoio têm margens e escala consistentes.
- Metadados dos vídeos separam ressalva e trecho indicado; classificação fica mais legível. Não houve alteração de vínculo, curadoria ou conteúdo de vídeo.
- Seletor RIR ganha chevron; reserva de espaço para número/unidade/seta e faixa de repetições revista em telas de 320 a 760 px. Tema grafite, logo, ficha 3.6.10 e esquema 13 preservados; versão/cache 3.7.1.

## [3.7.0] — identidade grafite e refinamento de interface — 2026-10-23

- Rosa substituído por grafite, cinza e prata em marca, ações, abas, semana, cartões, formulários, cronômetro, gráficos e silhueta. Verde, âmbar e vermelho continuam distinguindo sucesso, atenção e erro.
- Hierarquia de superfícies, bordas mais discretas, contraste de textos secundários, espaçamentos, estados selecionados/indisponíveis, foco por teclado e organização das séries em telas estreitas revisados.
- Ursinho editado em tons neutros, preservando personagem, pose e barra; logo e ícones de instalação regenerados, incluindo zona segura do maskable. Manifesto e cor do navegador alinhados ao fundo grafite.
- CSP termina com separador explícito, evitando concatenação inválida de diretivas por intermediários. O teste de CSP isola os bytes originais da página de reescritas por antivírus, mantendo a prova de bloqueio de script inline.
- Versão/cache 3.7.0; esquema 13 e ficha 3.6.10 preservados. Não houve troca de exercício, série, vídeo ou regra de progressão.
- Evidências e limites em `DESIGN-3.7.0.md` e `TESTES.md`.

## [3.6.10] — opções de equipamento nos supinos — 2026-10-23

- Em Empurrar A e B, supino reto oferece máquina ou convencional com barra; supino inclinado oferece máquina ou halteres. Máquina permanece padrão; ordem, três séries de trabalho, aquecimentos e periodização não mudaram.
- Nomes dos cartões passam a Supino reto / Supino inclinado para não contradizer a alternativa escolhida. Notas explicam carga total da barra e peso de cada halter.
- Duas demonstrações brasileiras específicas adicionadas, com incorporação real confirmada. O supino reto com barra abre somente em 0:02–0:24; o inclinado com halteres usa demonstração específica BlueFit/Leandro Twin.
- Ficha e versão/cache passam a 3.6.10, mantendo esquema 13. O refresh existente atualiza sessões planejadas de teste; sessões iniciadas ou encerradas não são remodeladas.
- Inventário: 49 associações para 42 vídeos únicos, 44 correspondências de execução e 5 guias-base. Evidências em `TESTES.md` e `REVISAO-VIDEOS-2026-10-23.md`.

## [3.6.9] — panturrilhas, mobilidade e remada com anilhas — 2026-10-23

- Panturrilha unilateral no leg press 45° e sentada passam a ter demonstrações realmente unilaterais, em vez dos guias bilaterais anteriores.
- Borboleta de mobilidade passa a mostrar movimento dinâmico; o alongamento estático continua com seu vídeo próprio.
- A variação existente de remada unilateral com anilhas e apoio no peito recebe vídeo separado da máquina seletorizada. O desenho das alavancas do vídeo não é idêntico ao da foto do usuário; essa limitação fica documentada, sem alegar manual do modelo específico.
- Corrigida a resolução de vídeos em sessões anteriores: a curadoria atual pode ser consultada por exercício + variação exatos sem reescrever snapshot, cargas, lados ou identidades históricas. Padrão da máquina e prescrição permanecem inalterados.
- Inventário: 47 associações para 40 vídeos únicos, 42 correspondências de execução e 5 guias-base. Reprodução dos quatro novos IDs confirmada pelo IFrame Player API; fontes e limites em `REVISAO-VIDEOS-2026-10-23.md`.
- Versão/cache 3.6.9; esquema 13 preservado.

## [3.6.8] — lote de vídeos específicos e reprodução interna — 2026-10-23

- Leg press 45° unilateral passa a ter demonstração unilateral específica de Fernando Maradona, com trecho de apoio delimitado.
- Vacuum em pé e quatro apoios usam trechos distintos do Treino Mestre, correspondentes à posição escolhida.
- Confirmada a reprodução incorporada de extensora unilateral e panturrilha unilateral em pé, que agora respeitam a preferência de assistir dentro do app.
- Inventário: 46 associações para 36 vídeos únicos, 38 correspondências exatas e 8 guias-base. Origem, inspeção e limites em `REVISAO-VIDEOS-2026-10-23.md`.
- Versão/cache 3.6.8; esquema 13 e prescrição preservados.

## [3.6.7] — extensora unilateral — 2026-10-23

- Extensora unilateral recebeu demonstração específica brasileira do Foco30Dias, substituindo o guia bilateral. Abre no YouTube até confirmar incorporação.
- Catálogo: 46 associações, 34 vídeos únicos, 35 correspondências exatas e 11 guias de movimento-base. Ficha e esquema 13 preservados.

## [3.6.6] — demonstração unilateral e auditoria — 2026-10-23

- Panturrilha unilateral em pé na máquina recebeu demonstração específica brasileira, com apoio nos ombros e execução de uma perna, substituindo o guia bilateral. O vídeo abre no YouTube; incorporação ainda não confirmada.
- Corrigida a condição instável do teste de atualização da 2.2: manter um cliente antigo aberto é necessário para exigir um worker em espera. Fechar todos os clientes permite ativação automática legítima.
- Origem atual do canal e inspeção visual registradas em `REVISAO-VIDEOS-2026-10-23.md`. Inventário: 46 associações, 33 vídeos únicos, 34 correspondências exatas e 12 guias de movimento-base.
- Esquema 13 e prescrição preservados; versão e cache elevados para 3.6.6.

## [3.6.5] — salvamento, cache e reprodução interna — 2026-09-21

- Campos de carga, repetições e observações passam a salvar após uma breve pausa na digitação, sem depender de sair do campo. Uma gravação antiga não pode marcar uma edição mais nova como salva.
- Falha no autosave mantém o conteúdo digitado e oferece nova tentativa. Atualização da PWA, restauração, importação e troca de ciclo aguardam a gravação pendente; a saída sinaliza alterações ainda não salvas quando o navegador permite.
- Falha ao gravar o cache offline não descarta mais uma resposta válida da internet. Erros de rede, leitura e escrita do cache são tratados separadamente, sem substituir conteúdo novo por cópia antiga por falta de espaço.
- Reprodução incorporada confirmada para supino inclinado, remada unilateral e bracing pelo IFrame Player API (estado 1). A preferência de assistir dentro do app passa a ser respeitada nesses três casos.
- Documentação corrigida: são 46 associações para 32 vídeos únicos, com 33 correspondências exatas e 13 guias de movimento-base; essas aproximações continuam identificadas, não são demonstrações idênticas do equipamento.
- Nenhuma alteração de exercícios, séries, ordem, aquecimento, progressão ou histórico. Esquema permanece 13; versão e cache passam a 3.6.5.

## [3.6.4] — correção da curadoria e navegação móvel — 2026-09-18

- Corrigidas associações inexatas: supino inclinado agora usa demonstração específica da máquina; remada unilateral mostra execução unilateral; alongamento posterior sentado deixou de apontar para uma execução em pé; bracing usa uma explicação dedicada.
- Corrigidos título, duração e/ou recorte de desenvolvimento na máquina, remada sentada, crossover e voador inverso. O desenvolvimento abre diretamente em 1:28–2:10, sem apresentar as versões com barra como se fossem a máquina.
- A proveniência brasileira dos quatro novos vídeos foi registrada por canal oficial. Quando a incorporação não pôde ser comprovada, o cartão abre no YouTube em vez de prometer reprodução interna.
- Cartões alcançados por atalho passam a respeitar a altura da navegação fixa no celular, evitando que o início do exercício fique encoberto.
- Nenhum exercício, ordem, série, aquecimento, descanso, periodização, histórico ou esquema persistido foi alterado. Versão e cache elevados para 3.6.4; esquema continua 13.

## [3.6.3] — vídeo brasileiro em todos os exercícios — 2026-09-17

- As 46 entradas do catálogo agora têm vídeo de apoio em português de criador ou canal brasileiro com proveniência documentada; nenhum candidato estrangeiro permanece publicado.
- Crossover, desenvolvimento na máquina, remada sentada no cabo, panturrilha em pé, crucifixo invertido, mobilidade posterior e vacuum receberam substituições brasileiras revisadas.
- Variações sem demonstração brasileira exatamente equivalente usam a classificação visível **Guia do movimento-base**, com a diferença descrita no próprio cartão. Isso cobre versões unilaterais, supino inclinado, remadas alternativas, bracing e posições de vacuum sem fingir correspondência exata.
- Nenhum exercício, ordem, série, aquecimento, descanso, progressão, histórico ou esquema persistido foi alterado. Versão do app e cache elevados para 3.6.3; esquema continua 13 e a revisão da ficha continua 3.6.1.
- Gate local: 124/124 testes de núcleo/medidas/lateralidade e 60/60 cenários em Chrome, além de revisão visual desktop/móvel, atualização da PWA, recarga offline e zero erros de página/console.

## [3.6.1] — correção das séries nos treinos A/B — 2026-09-17

- Tríceps na polia com corda passou de duas para três séries nos dois treinos de empurrar.
- Remada unilateral na máquina passou de duas para três séries por lado nos dois treinos de puxar.
- Totais fora do deload: Empurrar A/B 20 séries, Puxar A/B 16 e Pernas A/B 15.
- Sessões ainda planejadas são reconstruídas quando a revisão da ficha muda, mesmo que contenham preenchimentos usados nos testes. Sessões iniciadas ou terminais permanecem protegidas.

### Correção final da ficha planejada — 2026-09-17

- Sessões futuras completamente vazias deixam de ficar presas ao retrato antigo da ficha e recebem a revisão atual, incluindo o aquecimento do primeiro aparelho; IDs, máquina e preferência de faixa alta são preservados.
- Sessões iniciadas, parciais, concluídas, canceladas ou com qualquer dado de execução continuam imutáveis.
- Exercícios bilaterais de força em máquina passam a três séries efetivas. Exercícios unilaterais permanecem com duas por lado; a semana de deload permanece limitada a duas.
- Totais daquela revisão: Empurrar A/B 19 séries, Puxar A/B 15 e Pernas A/B 15.
- Gate local: 124/124 testes de núcleo/medidas/lateralidade e 60/60 cenários em Chrome, além de inspeção visual desktop/móvel.

### Pedido adicional em revisão — 2026-09-07

- Troca autorizada do crossover por Voador (peck deck) na ficha Empurrar A, mantendo séries, descanso e periodização. Histórico de crossover preservado com identidade própria.
- Candidato de vídeo brasileiro do Treino em FOCO cadastrado para o voador, ainda pendente de correspondência com o modelo do aparelho e revisão final.

As mudanças relevantes deste projeto são registradas aqui. Este arquivo distingue implementação observada no código de validação final.

## [3.6.0] — acompanhamento dos lados — 2026-09-06

Esquema **13**, em revisão local. Publicação depende dos gates em `TESTES.md`.

- Perfil neutro de acompanhamento entre lados, ativado por padrão com direito primeiro. Mudar preferências não remodela sessões existentes.
- Modo bilateral/unilateral por variante: leg press/extensora oferecem ambos; flexora em pé cria dois logs; panturrilhas unilaterais são condicionais ao aparelho. Agachamento e terra continuam bilaterais.
- Retrato completo da ficha e do modo por sessão. Migração 12 → 13 usa catálogo 3.5.1 congelado e nunca divide um registro bilateral antigo, inclusive em ciclos arquivados.
- Feedback de amplitude habitual, compensação, controle e rigidez por lado; relato opcional após pernas e caminhada vinculada qualificam sugestões sem alterar cargas.
- Evolução absoluta de cada lado; medidas com diferença absoluta/relativa e valores legados derivados identificados. Mobilidade mostra frequência de relatos, sem escala clínica.
- Trocas estruturais bloqueadas após qualquer execução. Faixa alta, descansos, aparelhos e histórico preservados em mudanças de semana/variante e reagendamento.
- Backups/snapshots 11/12 restauráveis, inclusive criptografados. Staging antigo reconciliado pelos hashes originais; esquemas inválidos/fracionários não caem no migrador ABC.
- Cinco associações de vídeo novas pendentes, sem usar demonstração bilateral como guia unilateral. Inventário: 46 entradas, 10 aprovadas, 36 pendentes; política brasileira mantida.

Pesquisa consolidada em `report-source.md`, com limites de aplicação clínica explícitos.

## [3.5.1] — correção da atualização móvel — 2026-08-31

Esquema **12** inalterado. Corrigida a inicialização de instalações que ainda
tinham o documento físico no esquema 11, especialmente após atualizar uma PWA
ou abrir no Safari/iPhone com a semana já planejada.

- A migração 11 → 12 agora é preservada e confirmada imediatamente no documento
  primário, antes da cópia automática e de qualquer outra rotina de inicialização.
- Antes, a migração podia existir apenas em memória quando nenhuma sessão nova
  precisava ser planejada. A cópia automática então encontrava o primário ainda
  em 11 e interrompia o app com “O documento local não está no esquema atual”.
- Conflitos entre duas abas continuam protegidos: se outra aba concluir a
  migração primeiro, a inicialização relê o documento vencedor sem sobrescrever.
- Novo teste de navegador reproduz documento 11 com sessões existentes, recarrega
  a versão nova e exige documento físico 12, revisão avançada, sessões preservadas,
  backup funcional e estado “Salvo neste aparelho”.
- Gate local: **82/82 testes de núcleo** e **52/52 cenários em Chrome real**.

## [3.5.0] — carga por aparelho e evolução consolidada — 2026-08-31

Esquema persistido elevado de **11 para 12** exclusivamente para guardar o degrau
de carga personalizado por exercício, variação e máquina. A ficha canônica, a
ordem dos exercícios, as séries e a periodização permanecem intactas.

### Degrau de carga configurável

- Os detalhes de cada exercício permitem informar o degrau real daquela máquina.
  Deixar vazio mantém a presunção do catálogo; Ajustes lista os valores e permite
  voltar ao padrão.
- A configuração é compartilhada entre lado esquerdo e direito do mesmo aparelho,
  mas nunca entre máquinas ou variações diferentes.
- A progressão usa o degrau configurado apenas para arredondar a sugestão à carga
  disponível. O aplicativo continua sem alterar a carga automaticamente.

### Volume por grupo muscular

- Evolução ganhou um painel da semana atual com séries diretas confirmadas versus
  planejadas para peito, costas, ombros, tríceps, bíceps, quadríceps, posteriores,
  glúteos e panturrilhas.
- Participações secundárias são exibidas à parte e não são transformadas em “meia
  série”. Aquecimentos, mobilidade e séries não confirmadas ficam fora.
- Nos registros unilaterais, os dois lados formam uma série corporal equivalente;
  só um lado confirmado aparece como fração, sem duplicar o volume.

### Gráficos de evolução

- Mudanças de faixa da periodização deixaram de criar opções e gráficos separados
  para o mesmo exercício + variação + máquina + lado.
- Cada ponto e cada linha de sessão continuam declarando a faixa daquele dia; a
  comparabilidade usada pela decisão de progressão permanece mais estrita e inclui
  a faixa.

### Integridade e testes

- Migração explícita 11 → 12, normalização, validação profunda, deduplicação e
  limites para até 500 configurações de degrau.
- **81/81 testes de núcleo** e **51/51 cenários em Chrome real**, sem falha nem
  erro de console/página aceito no gate local final.

## [3.4.0] — histórico comparável, integridade e progressão — 2026-08-30

Esquema **11** inalterado. Ficha e periodização permanecem intactas; a
classificação dos vídeos foi revisada para aplicar a política brasileira.

### O que mudou na comparação entre treinos

- A carga passou a pertencer ao **aparelho**, não à faixa da semana. Antes, a
  periodização trocar de 12–15 para 10–12 apagava o histórico daquela máquina —
  exatamente na semana em que saber a carga anterior importa mais. Agora a
  identidade de carga é exercício + variação + máquina + lado, e a faixa entra
  declarada na tela (`Faixa naquele dia: 12–15 reps`).
- A **identificação da máquina é herdada** da última execução registrada do
  mesmo exercício e lado. Sem isso seria preciso redigitar o nome do aparelho
  toda semana para que qualquer histórico existisse. O campo continua editável;
  trocar o nome inicia outro histórico, como deve ser.
- Sem histórico comparável, o app diz **por quê**: "há registro em máquina
  'polia 1'", em vez de ficar mudo. Máquina, variação e lado diferentes nunca
  têm as cargas convertidas entre si.

### Referência da execução anterior

- A linha do último treino ganhou o **RIR** registrado, a faixa vigente naquele
  dia e a marca de deload quando for o caso.
- Novo botão **☰ Histórico** em cada exercício: as últimas oito execuções
  comparáveis com data, semana, séries, RIR e faixa, mais a melhor série
  registrada — **semanas de deload ficam fora da melhor marca**, porque deload é
  recuperação planejada e não referência de progressão.

### Progressão com um número em vez de um conselho

- Ao completar o topo da faixa com o RIR planejado, a recomendação passou a
  dizer a carga concreta: *"Considere testar 35 kg"*. O valor cai sempre num
  degrau que o aparelho tem — com passo de 5 kg, 40 vira 45 e 42 vira 45, nunca
  42,5.
- O degrau é **presumido por equipamento** (5 kg em máquinas e polias, 2 kg em
  halteres, 2,5 kg na barra W), não medido. Está declarado no catálogo e não
  altera prescrição nenhuma. Se as séries usaram cargas diferentes, nenhum
  número único é sugerido.
- A carga continua sem nunca ser alterada sozinha pelo aplicativo.

### Testes

Além da cobertura de histórico e progressão, a rodada final fechou:

- validação profunda, recuperação de corrupção e rejeição de importações que
  exigiriam truncamento ou trouxessem estrutura inesperada;
- concorrência por revisão exata, staging, Web Lock e modo somente leitura
  quando não há garantia de persistência durável;
- presença das sessões arquivadas em histórico, evolução, exportação e herança,
  sem recolocá-las na fila corrente;
- tempo de pausa, finalização idempotente, foco semântico, rolagem e edição
  contínua de carga/repetições sem remontagem destrutiva da interface;
- prioridade correta para avisos críticos de armazenamento e isolamento do
  service worker nos testes comuns, mantendo casos offline/PWA explícitos;
- inventário de vídeo com 41 entradas: **10 aprovadas**, **31 pendentes** e
  **0 rejeitadas**, exigindo pt-BR, criador/canal brasileiro e proveniência;
- **78/78 testes de núcleo** e **50/50 cenários em Chrome real**, sem falha nem
  erro de console/página aceito.

## [3.3.0] — experiência durante o treino — 2026-08-09

Esquema **11** inalterado. Ficha, periodização e catálogo de vídeos intocados.

### Tela Hoje

- Responde de imediato: treino, dia da semana, semana, faixa e RIR, quantos
  exercícios já foram concluídos, barra de progresso e a próxima ação
  (**Iniciar treino** ou **Continuar treino**).
- Mostra o último treino igual concluído e, quando existir, o desconforto que
  você mesmo registrou nele — sem diagnóstico e sem sugerir troca.
- Sessão pendente de outro dia ganha bloco próprio com **Continuar pendente** e
  **Ir para o treino de hoje**. Nada é remarcado ou concluído em silêncio.
- Caminhada com último registro e atalho direto, sem meta no domingo.

### Durante a série

- Confirmar uma série deixou de jogar a página para o topo: rolagem e foco são
  preservados no re-render. Era o atrito mais grave no uso em academia.
- **Repetir 1ª série** não sobrescreve mais séries já confirmadas.
- **Copiar anterior** copia só a carga e ignora séries confirmadas; conclusão,
  horário, status, RIR, observação e feedback continuam sendo de hoje.
- **Desfazer** informa "Última alteração desfeita".
- Exercício concluído mostra o próximo e um atalho para ele, sem forçar navegação.
- Chips do unilateral mostram o progresso de cada lado (`Direito 1/2`), e o
  exercício só conta como concluído quando os dois lados terminam.

### Fim do treino

- Finalizar com pendências abre um aviso com a contagem de exercícios e séries
  faltando, e oferece **Voltar ao treino** ou **Finalizar parcialmente**.
- Ao encerrar, um resumo factual: duração, exercícios, séries confirmadas,
  volume registrado, desconforto e melhores séries. Sem pontuação inventada.

### Testes

Quatro novos cenários de navegador: tela Hoje, preservação de rolagem ao
confirmar série, finalização com pendências mais resumo, e a garantia de que
copiar/repetir nunca confirmam uma série nem sobrescrevem uma já confirmada.

## [3.2.2] — disponibilidade de vídeo separada da qualidade — 2026-08-09

Esquema **11** inalterado.

### Corrigido

- `oEmbed 401` havia sido tratado como prova de indisponibilidade. Não é. Sondei
  os 31 identificadores com o **IFrame Player API** real: `4L5nBs8Eq7g`
  (agachamento livre) e `2s6jU4I5gy4` (posterior de coxa) devolvem **erro 150**,
  ou seja, o vídeo existe e o proprietário bloqueia incorporação. Ambos voltaram
  a `accepted` — o rebaixamento da 3.2.1 estava errado.

### Modelo de disponibilidade

- `availability` passa a ser `available`, `external_only`, `removed_or_private`
  ou `unknown`, e `embedCompatible` é booleano verificado no app.
- Estado verificado do catálogo: **30 available**, **2 external_only**,
  **0 removed_or_private**, 9 sem candidato.
- `accepted` descreve o conteúdo; `availability` descreve onde ele toca. Um
  vídeo aprovado e bloqueado para incorporação continua aprovado.

### Interface

- Aprovado e incorporável: `▶ Ver demonstração` com canal, revisão,
  classificação, cobertura e duração.
- Aprovado e só externo: `↗ Abrir no YouTube` com `Reprodução externa · duração`
  e sem oferecer prévia interna, mesmo com a preferência "assistir dentro do app".
- Pendente com candidato: "Vídeo em revisão". Sem candidato: "Vídeo em curadoria".
  Removido ou privado: aviso explícito, sem abrir substituto automaticamente.
- O modal interno passa a trazer sempre a saída para o YouTube e uma linha
  explicando o que fazer se o vídeo não tocar.

### Testes

Quatro novos: independência entre disponibilidade e qualidade, `external_only`
abrindo fora do app mesmo na preferência interna, pendente que nunca vira botão
de vídeo, e o modal interno sempre com saída externa.

`CURADORIA-DE-VIDEOS.md` passa a ser gerado a partir do catálogo.

## [3.2.1] — auditoria factual do catálogo de vídeos — 2026-08-09

Correção de estado, sem reforma. Esquema **11** inalterado.

### Corrigido

- `squat_free_barbell` e `mob_hamstring_seated` estavam `accepted` mas deixaram de
  responder publicamente (oEmbed 401 em 09/08/2026). Voltaram para `pending` com a
  disponibilidade registrada; a revisão de conteúdo já feita foi preservada e pode
  ser reaproveitada se os vídeos voltarem. Sem essa correção, dois cartões
  ofereciam um vídeo que não abre.
- `CHANGELOG` e `PENDENCIAS` declaravam estados incompatíveis do catálogo. Os
  números passam a vir do código e são travados por testes.
- `CLAUDE.md` apontava uma branch de trabalho que não era mais a corrente.

### Adicionado

- Seis testes de inventário de vídeo em `tests/app.test.cjs`: contagem por estado,
  enum válido, metadados obrigatórios de aprovado, pendente que não se disfarça de
  aprovado, reaproveitamento de identificador só com recorte distinto e
  documentado, e resolução de toda execução possível da ficha.
- Dois testes de navegador: preferência de reprodução (três modos, persistência,
  `youtube-nocookie.com`, nada abre no modo "perguntar" antes da escolha) e
  estrutura do cartão de exercício, incluindo a checagem de que a linha da série
  não tem borda nem fundo de cartão.

### Estado do catálogo, extraído do código

41 entradas · 27 `accepted` · 14 `pending` · 0 `rejected` · 32 com identificador ·
15 `technical_guide`, 12 `objective_demo`, 2 `visual_reference` · 0 aprovados com
metadado faltando. O identificador `ON8kg47QpOY` é reaproveitado de propósito em
peck deck e crucifixo invertido, com recortes de 48 s e 97 s documentados.

## [3.2.0] — cartão de exercício da referência 2.2 — 2026-08-09

Continuação do trabalho recebido do Codex, preservado integralmente. Esquema de
dados continua **11**; nenhuma migração foi criada.

### Cartão de exercício reconstruído sobre a referência

- Ordem fixa: nome + botão **Marcar**, subtítulo, selo, bloco **Alvo · S1** com
  `3 × 12–15 reps · RIR 3 · 1:30`, bloco do vídeo, cabeçalho das séries com o
  alvo, ações rápidas, linhas de série, "Como me senti" e o descanso.
- As séries deixaram de ser cartões dentro do cartão: agora são linhas do
  exercício, separadas por espaço e um filete discreto.
- Cada série mostra `[n] [carga kg] × [reps] [RIR] [✓]` com carga, repetições e
  RIR sempre visíveis. Status, descanso e observação continuam registrados em
  "Mais". A confirmação da série é o botão ✓ e nada mais.
- Aquecimento em bloco próprio, com selo `A1`/`A2` azul, fora do volume.
- Ações rápidas de volta no cartão: **Copiar anterior**, **Repetir 1ª série** e
  **Desfazer**, mais a referência do último treino e o placeholder com a carga
  anterior.
- Exercício unilateral em **um único cartão**, com chips Direito/Esquerdo. O
  histórico continua separado por lado e o volume conta o exercício uma vez.
- Variações como chips sob "Equipamento desta ocorrência".
- "Como me senti" recolhido, com 🙂/😕/⚠️/🔄, observação e **Copiar feedback
  para revisão**.
- Descanso em largura total ao final do cartão; mobilidade com **Marcar feito**
  em largura total.
- "Finalizar treino do dia" em destaque no cabeçalho da sessão.
- Em 320 px a linha da série quebra em duas sem esconder nenhum campo.

### Vídeos

- Catálogo de 41 entradas com título, canal, duração, idioma, data da revisão,
  disponibilidade, pontos positivos, limitações e decisão.
- O cartão mostra `Ver demonstração`, o canal com a data da revisão, a
  classificação e a cobertura com a duração.
- Preferência em Ajustes: abrir no YouTube (padrão), assistir dentro do app ou
  perguntar. A prévia interna continua restrita a `youtube-nocookie.com`.

### Preservado do trabalho anterior

Confirmação explícita da série (`isSetConfirmed`), limites de armazenamento sem
truncamento silencioso, ciclos arquivados presentes nos gráficos, PBKDF2-SHA-256
com 600 000 iterações em arquivos novos com leitura dos antigos de 310 000, e o
cabeçalho do backup criptografado autenticado a partir do próprio arquivo.

## [3.1.0] — restauração da identidade visual clássica — 2026-08-08

A interface da v3 foi reprojetada sobre a linguagem visual da versão 2.2,
preservando a arquitetura, ficha, dados, segurança e funcionalidades da versão 3.
Esquema de dados continua **11**; nenhuma migração foi criada.

### Identidade restaurada

- Paleta preto + rosa empoeirado da logo, com as variáveis originais de fundo,
  elevação, cartão e borda.
- Largura principal de volta a 760 px, pensada primeiro para o celular e
  centralizada no desktop.
- Cabeçalho compacto com a logo protagonista; versão e estado de salvamento
  deixam de competir com o título.
- As oito semanas voltam a ser botões visíveis (4 + 4 em telas pequenas), com
  deload diferenciado, em vez de um seletor escondido.
- Resumo unificado da semana com valores grandes e rótulos pequenos, no lugar de
  quatro cartões separados.
- Abas em cápsula, horizontais, roláveis e fixas no topo, com toda a semântica
  ARIA e a navegação por teclado da v3 preservadas.
- Cada exercício volta a ser percebido como um cartão próprio, com borda lateral
  por categoria: mobilidade roxo, terra azul, compostos rosa, acessórios laranja
  e concluído verde.
- Bloco “Meta da semana” antes dos campos, com faixa, RIR e descanso.
- Séries redesenhadas: carga, repetições, RIR e concluir em destaque; status,
  descanso e observação continuam registrados dentro de “Mais”.
- Aquecimentos com borda azul e selo próprio, ainda fora do volume.
- Variações com poucas opções viram chips; o seletor fica só a partir de quatro.
- Vídeo pendente vira nota discreta; vídeo aprovado ganha botão largo no cartão.
- Barra de progresso simples com texto curto, no lugar do medidor nativo.
- Cronômetro compacto, fixo no rodapé, dentro da mesma largura do aplicativo.
- Tela “Hoje” simplificada: treino do dia, semana, meta e ação principal.

### Corrigido

- `registerPwa` quebrava com “Cannot read properties of undefined” em perfis que
  bloqueiam service worker; agora avisa e o aplicativo segue funcionando.
- Contraste ajustado apenas em luminosidade nos elementos claros da identidade
  (semana ativa, botão principal, selo de série, cronômetro e link de atalho),
  mantendo o rosa e atendendo ao mínimo aplicável do WCAG AA.

### Preservado

Ficha canônica, periodização, séries por lado, variantes, progressão dupla,
descansos, cronômetro, caminhada, vacuum, medidas, gráficos separados por
máquina/variação/lado/faixa, IndexedDB com fallback, migrações, backups, backup
criptografado, recuperação, PWA, service worker, CSP e acessibilidade.

## [3.0.1] — 2026-08-08

Lote 1: sincronização da ficha com a versão canônica aprovada. O esquema de dados
permanece **11**: nenhuma mudança de formato persistido foi necessária.

### Ficha sincronizada com a versão canônica

- **Remada unilateral na máquina** passa a ser registrada **por lado**: Puxar A e
  Puxar B criam um registro esquerdo e um direito, com duas séries cada, usando o
  campo `side` que o esquema 11 já possuía. O volume planejado continua contando o
  exercício uma única vez (15 e 14 séries), como na ficha.
- **Tríceps de Empurrar B** volta a ser uma escolha: “Tríceps testa ou extensão
  acima da cabeça”, com as duas variações selecionáveis e vídeos próprios. As
  cargas das duas execuções não são comparadas entre si.
- **Faixa alta opcional** de elevação lateral, crucifixo invertido e panturrilhas
  corrigida de 15–20 para **12–20** repetições.

### Adicionado

- `APP_VERSION`, independente de `SCHEMA_VERSION` e do nome do cache.
- Cartão “Sobre esta versão” em Ajustes com versão do app, esquema e cache em uso,
  e rodapé com a mesma identificação — para conferir no aparelho se a publicação
  nova chegou.
- Ícones `icon-192.png`, `icon-512.png` e `icon-maskable-512.png`, com o maskable
  preparado dentro da zona segura de 80%, e não uma cópia marcada como maskable.
- Backup criptografado por senha (AES-GCM 256, PBKDF2-SHA-256, salt e IV
  aleatórios, cabeçalho autenticado), preservando o JSON comum.
- Cópias automáticas e recuperação bruta passam a ser listadas, restauráveis e
  exportáveis pela interface.
- 14 testes de conformidade da ficha em `tests/app.test.cjs` e conferência dos
  seis treinos na interface real em `tests/browser.test.cjs`.

### Corrigido

- **Pernas A e Pernas B não abriam**: `renderVideoStatus` acessava `variants` em
  exercícios de mobilidade, lançava `TypeError` e o app permanecia em silêncio no
  painel anterior. Dois dos seis treinos estavam inacessíveis.
- Falha ao montar um painel deixava de ser silenciosa: agora aparece um aviso
  explícito no lugar do painel anterior.
- Service worker deixava de recarregar a página sozinho na primeira ativação; o
  reload só ocorre após o usuário confirmar a atualização.
- `aria-controls` das abas apontava para doze painéis inexistentes.
- `.split-row` transbordava horizontalmente em 320 px.

## [3.0.0] — validada localmente, não publicada — 2026-08-08

### Adicionado

- Estrutura estática separada em `index.html`, `styles.css` e módulos JavaScript locais.
- Catálogo de seis treinos: Empurrar A, Puxar A, Pernas A, Empurrar B, Puxar B e Pernas B.
- Prescrições de oito semanas por categoria, com RIR e deload.
- Modelo cronológico de sessão, exercício e série.
- Campos por série para carga, repetições, RIR, status, observação, tipo, conclusão e descanso seguinte.
- Chaves comparáveis por exercício, variação, máquina, lado e faixa de repetições.
- Progressão dupla como recomendação, sem alteração automática de carga.
- Modelo separado para caminhada e rotina de vacuum em casa.
- Medidas bilaterais e módulo de silhueta comparativa aproximada.
- IndexedDB com fallback em `localStorage`, snapshots, cópias automáticas e recuperação.
- Migrações versionadas 9→10→11 e aliases de IDs legados.
- Conversão de metadados de sessão, ciclos arquivados e até três cópias automáticas legadas, com preservação da fonte bruta.
- Catálogo de 34 necessidades de vídeo, todas explicitamente pendentes.
- CSP sem manipuladores de script inline e estrutura de abas WAI-ARIA na nova página.
- Documentação de auditoria, migração, testes, vídeos, pendências e relatório.
- Exemplos fictícios de backup do esquema 11 e CSV.
- Suíte de núcleo em `tests/app.test.cjs`.
- Cenário integrado com Chrome real em `tests/browser.test.cjs`.

### Alterado

- A grade antiga ABC com duas ocorrências semanais dá lugar a sessões cronológicas dos seis dias.
- Supinos padrão passam a usar máquinas; variações antigas permanecem apenas como histórico/legado.
- Aquecimento deixa de contar no volume de musculação.
- Bracing passa a ser orientação integrada, não exercício.
- Vacuum sai do treino da academia e passa para rotina em casa.
- Descanso passa a ser definido por exercício e iniciado por conclusão explícita da série.
- Registros antigos passam a ser preservados como ciclo legado quando não há equivalência segura.
- Vídeos antigos deixam de ser considerados confiáveis automaticamente.

### Segurança e privacidade

- Whitelist do documento do esquema 11.
- Rejeição de chaves ligadas a prototype pollution.
- Normalização e limites de campos, textos, sessões e séries.
- Separação entre documento corrente, snapshot, backup e recuperação.
- Detecção de conflito de revisão entre abas.
- Neutralização de fórmulas no CSV.
- Aviso explícito de que o armazenamento do navegador não é criptografado.

### Validação local realizada

- Sintaxe aprovada em `js/workouts.js`, `js/core.js`, `js/storage.js`, `js/measurements.js`, `js/app.js` e `sw.js`.
- `node --test tests\app.test.cjs`: **20/20 aprovados, 0 falhas**.
- `node --test tests\browser.test.cjs`: **1/1 aprovado, 0 falhas**, com Playwright e Chrome real.
- Cenário de navegador com 13 abas, roving tabindex, ArrowRight + Enter, modal fechado por Escape com retorno de foco, início de treino, conclusão de série, descanso explícito e desfazer.
- Viewports 320, 360, 430 e 1280 px sem overflow horizontal global.
- Service worker controlando a página e reload offline com aviso; 0 console/page errors no cenário.
- Browser integrado: 0 errors/warnings, seis sessões novas, formulários de caminhada/vacuum, medidas e silhueta finitas, 0 IDs duplicados, 0 manipuladores inline e 0 controles sem rótulo.

### Pendências declaradas

- Curadoria audiovisual: 0 de 34 candidatos novos assistidos e 0 aprovados; 37 IDs únicos legados apenas inventariados.
- Ícones 192×192 e `maskable` ainda não existem.
- Backup criptografado por senha com Web Crypto ainda não foi implementado.
- Fluxos manuais restantes estão discriminados em `TESTES.md` e `PENDENCIAS.md`, sem serem promovidos a “passou”.
- A versão 3.0 **ainda não foi publicada**; a URL pública e o fluxo de atualização após publicação não foram verificados.

Consulte `TESTES.md` e `PENDENCIAS.md`. A aprovação local não equivale a publicação ou a curadoria dos vídeos.
# 3.6.2 — 2026-09-17

- Adicionados vídeos brasileiros revisados para supino reto na máquina, extensão acima da cabeça com halter e duas variantes de remada com apoio.
- Mantida a barreira central que impede a reprodução de candidatos estrangeiros ou sem proveniência brasileira comprovada.
- Os recortes distinguem explicação, regulagem e execução; nenhuma série, ordem ou regra da periodização foi alterada.
