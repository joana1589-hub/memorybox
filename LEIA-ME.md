# MemoryBox — controlo simples: saber se dá lucro

App para registar os serviços da MemoryBox, as compras e acompanhar a recuperação do investimento inicial.
Mesma lógica da folha `MemoryBox_FINAL_CORRIGIDO_LOGICA.xlsx`.

## Como funciona
- **Custo/foto** = preço do rolo ÷ fotos por rolo.
- **Lucro do serviço** = Recebido − (nº de fotos × custo/foto).
- **Quero abater** = quanto desse serviço vai para recuperar o investimento inicial.
  O **abate real** é limitado ao que ainda falta recuperar (os serviços são contados por ordem de data).
- **Fica para dividir** = Recebido − Abate real, dividido 50% / 50%.
- **Deslocações**: em cada serviço escreves a localidade e a app calcula os km desde Casal Comba (OpenStreetMap/OSRM, gratuito) e o custo do combustível (km × 2 × nº de deslocações × média do carro × preço do combustível). Esse custo entra no lucro do serviço.
- **Simulador de orçamento** (separador Orçamentos): localidade, carro, nº de fotos e margem desejada → custo total e preço sugerido.
- **Pacotes** (Ajustes): nome, nº de horas, preço e o que inclui, mais o preço da hora extra. Ao escolher um pacote num serviço ou no simulador, o valor e as horas preenchem-se sozinhos.
- **Orçamentos**: cada pedido passa por *Pedido → Enviado → Aceite / Recusado*. Ao carregar em *✓ Aceite* o serviço passa a Confirmado e aparece na Agenda; os orçamentos não contam nos totais.
- **Agenda**: calendário do mês com os eventos marcados (pago / confirmado; os orçamentos em aberto aparecem como pontos vazios). Cada evento pode ir para o calendário do telemóvel.
- **Menu**: Resumo · Orçamentos · Agenda · Serviços · Mais (Compras, Histórico, Ajustes).
- **Compras**: novos rolos e outras despesas, com quanto pagou cada uma (botão *A meias*).

## 1. Ativar o GitHub Pages
Repositório → **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main` / pasta `/ (root)` → Save.
Ao fim de 1–2 minutos fica em `https://joana1589-hub.github.io/memorybox/`.

## 2. Instalar no telemóvel
- **Android (Chrome):** abre o link → menu ⋮ → *Instalar aplicação*.
- **iPhone (Safari):** abre o link → Partilhar → **Adicionar ao ecrã principal**.

## 3. Dados partilhados entre a Joana e a Eliana (Firebase)
Sem este passo a app funciona, mas os dados ficam **só no telemóvel** onde são introduzidos
(usa *Configuração → Exportar cópia* para fazer cópias de segurança).

Para partilhar os dados:
1. [console.firebase.google.com](https://console.firebase.google.com) → **Adicionar projeto** → nome `memorybox`.
2. **Authentication → Começar → Google → Ativar**.
3. **Authentication → Settings → Authorized domains → Add domain** → `joana1589-hub.github.io`
4. **Firestore Database → Criar base de dados** (região europe-west) → separador **Regras** → cola o conteúdo de `firestore.rules` → **Publicar**.
5. **Definições do projeto (⚙) → As suas apps → Web (</>)** → regista a app → copia o objeto `firebaseConfig`.
6. No `index.html`, troca `const FIREBASE_CONFIG = null;` pelo objeto copiado:
   `const FIREBASE_CONFIG = { apiKey:"...", authDomain:"...", projectId:"...", ... };`

Emails autorizados (em `index.html` → `EMAILS` e em `firestore.rules`):
`joana1589@gmail.com` (Joana), `elianasantosphotography@gmail.com` (Eliana).

Os dados reais (serviços, compras, preços) ficam só na Firebase, protegidos pelas regras — não estão no código.

## Atualizações
Sempre que alterares a app, muda `const VERSAO = 'memorybox-v1';` no `sw.js` (v2, v3…)
para os telemóveis apanharem a versão nova.

## Orçamentos, mensagens, clientes e relatório
- **Detalhe do preço** (no serviço/orçamento): linhas livres, pacote como base e desconto em € ou % com motivo. "Quero cobrar…" calcula o desconto sozinho.
- **📄 PDF**: gera o orçamento com logótipo, linhas, desconto, sinal e condições, pronto a enviar. Contactos, sinal, validade e condições em Ajustes → Orçamentos em PDF.
- **💬 Mensagem**: mensagens prontas para o WhatsApp, com os dados do evento. Textos editáveis em Ajustes → Mensagens prontas.
- **Mais → Clientes**: lista feita a partir dos serviços (telefone ou nome do cliente).
- **Mais → Relatório**: faturado, lucro, eventos, média, descontos e taxa de aceitação por ano.
- **Resumo → Precisa de atenção**: eventos de hoje/amanhã, dinheiro por receber, eventos sem sinal, orçamentos sem resposta e pedidos por enviar.
- **Várias opções**: no Detalhe do preço escolhe "Várias opções" para dar ao cliente opções com tempos e preços diferentes (podem vir dos pacotes) e uma oferta especial. Quando o cliente escolher, marca a opção — passa a ser o valor do serviço. O PDF e a mensagem "Enviar opções de orçamento" mostram tudo.
- **Vários eventos no mesmo orçamento**: com "Várias opções", carrega em "+ Outro evento (outra data)". Em "Escolha do cliente" marca, para cada evento, a opção aceite, a oferta ou "Não quis". Se o cliente só decidir um evento, deixa o outro em "ainda não escolheu": o aceite vai para a Agenda e o outro passa a um orçamento à parte (com as mesmas opções) para aceitar mais tarde. A oferta é dividida pelos eventos do orçamento.
- **Novo orçamento em 3 passos** (botão + em Orçamentos): 1) cliente e data(s), 2) preço — um preço, um pacote ou opções para o cliente escolher (com desconto ou oferta especial), 3) enviar por WhatsApp ou PDF. "Editar" continua a abrir o formulário completo.
- **✓ Aceite** abre "O que aceitou o cliente?": toca na opção de cada evento (ou "Não quis" / "Ainda não decidiu") e no sinal, e confirma.
- **🧮 Simulador** (Mais → Simulador, ou no orçamento novo em "Ver distância e custos"): km até ao local, combustível, custo das fotos e preço sugerido. É só para consulta; a partir do orçamento novo, "Usar este preço" passa o valor para o orçamento.
- **Preço do combustível automático**: uma vez por dia a app lê a média nacional da DGEG (Preços dos Combustíveis Online) para gasóleo, gasolina 95 e GPL, e usa-a nas deslocações e no simulador, conforme o combustível de cada carro (Ajustes → Deslocações). O preço escrito à mão fica como reserva; pode desligar-se.
- **Orçamento num só ecrã** (botão + em Orçamentos, e "Editar" nos orçamentos em aberto): cliente, datas, opções só com nome e preço (as usadas antes aparecem para acrescentar com um toque), "Inclui sempre" (pontos comuns a todas as opções, nos Ajustes), preço especial ligado a uma opção para todas as datas, sinal, e enviar por WhatsApp ou PDF. "Todos os campos" abre o formulário completo.
- **✓ Aceitou?** em todos os orçamentos em aberto: lista simples por data; o preço especial marca-se em todas as datas de uma vez.
