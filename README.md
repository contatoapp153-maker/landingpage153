# 153.app — React + catálogo compartilhado

Landing page, catálogo de equipamentos, guias de sistemas e painel administrativo em **React**, compilados com **Vite**. A API Python e o SQLite preservam os equipamentos, fotos e acessos existentes.

## Como abrir normalmente

Requisitos: Node.js 22.12+ (ou 24+) e Python 3.11+. Na pasta do projeto:

```powershell
npm install
npm start
```

`npm start` compila o React e inicia o servidor. Mantenha o terminal aberto.

- Site: http://localhost:8000
- Catálogo: http://localhost:8000/equipamentos
- Painel: http://localhost:8000/admin

As URLs antigas (admin.html, equipamentos.html, sistemas.html e boraaqui.html) continuam funcionando. Se a porta 8000 já estiver em uso por uma execução anterior, encerre-a com Ctrl+C antes de iniciar novamente.

## Desenvolvimento

```powershell
npm run dev
```

Inicia o Vite em http://localhost:5173, com atualização automática, e a API na porta 8000. Se a API já estiver ativa, reutiliza o mesmo servidor e os mesmos dados. O Vite encaminha /api e /media para a API.

Para compilar sem iniciar: `npm run build`. Para executar a compilação existente: `python server.py`. A pasta dist é gerada pelo build e não contém banco ou credenciais.

## Administração

Na tela de entrada, **Criar conta** permite escolher usuário, senha e confirmação. O cadastro fica pendente até um administrador aprovar em **Acessos da equipe → Cadastros pendentes**. A aprovação concede o perfil Equipe; o cadastro público nunca concede administração. A pessoa entra com a senha que escolheu. Administradores podem recusar pedidos, e tentativas de cadastro têm limite por conexão.

Em **Acessos da equipe → Redefinir senha**, um administrador confirma a própria senha e define uma nova senha para outra pessoa. As sessões e links anteriores são revogados. A pessoa pode entrar diretamente com a nova senha. Esse fluxo funciona sem SMTP. Para recuperar a única conta administrativa sem e-mail configurado, use `python manage_admin.py reset-password` no terminal.

Acesse diretamente http://localhost:8000/admin. Use as credenciais existentes. O primeiro administrador é criado **somente no terminal** com `python manage_admin.py create-owner`; o cadastro inicial via HTTP está desativado. Não há senha padrão. Novas senhas têm mínimo de **6 caracteres**, são armazenadas com salt e PBKDF2-SHA256 (600 mil iterações) e não ficam no código nem no navegador.

Contas anteriores e acessos recém-criados podem usar o painel diretamente após o login, sem troca obrigatória de senha. A troca continua disponível em Segurança da conta. As tentativas de login são limitadas por conta e por conexão, sem confiar em `X-Forwarded-For`. Sessões têm expiração absoluta de 8 horas e de 30 minutos sem atividade, com cookies HttpOnly e SameSite=Strict; em HTTPS, configure também Secure.

Em **Segurança da conta**, cada pessoa troca a própria senha, configura o e-mail de recuperação e encerra todas as sessões. Essas ações exigem a senha atual. Os últimos 100 eventos ficam visíveis para os administradores; o banco mantém registros por 90 dias, sem senhas ou tokens.

Em **Acessos da equipe**, um administrador pode criar contas com perfil **Administrador** (catálogo, acessos e eventos de segurança) ou **Equipe** (equipamentos e segurança da própria conta). O padrão é Equipe. Novos acessos podem usar o painel diretamente após o login. Não há cadastro público de administradores.

Administradores também podem alterar o perfil, desativar ou reativar outros acessos, confirmando a própria senha em cada operação. Mudanças de perfil e status revogam sessões e links de recuperação da pessoa e são registradas no histórico. A API impede alterar o próprio perfil/status e mantém ao menos um administrador ativo, com validação dentro da mesma transação mesmo quando duas alterações chegam simultaneamente. Para sair da administração, peça a outro administrador que altere sua conta.

### Recuperação de senha

O botão **Esqueci minha senha** usa somente endereços previamente confirmados. Os links expiram em 20 minutos, são de uso único e ficam armazenados apenas como SHA-256. Duas tentativas simultâneas de usar o mesmo link resultam em uma única alteração. Recuperar ou trocar a senha encerra todas as sessões e invalida os links pendentes. A resposta não revela se o e-mail corresponde a uma conta.

O envio está **preparado, mas depende de um provedor SMTP**. Sem essa configuração, a interface informa a indisponibilidade. Veja os nomes das variáveis em [.env.example](.env.example). O servidor não lê `.env` automaticamente: injete os valores reais pelo ambiente do processo/serviço. Não salve credenciais no repositório.

- `CATALOG_PUBLIC_URL`: origem pública HTTPS, sem caminho; os links nunca usam o Host da requisição.
- `CATALOG_SMTP_HOST`, `CATALOG_SMTP_PORT`: servidor e porta do provedor.
- `CATALOG_SMTP_TLS`: `starttls` (587, padrão) ou `ssl` (465). Não há modo sem TLS; certificados são validados.
- `CATALOG_MAIL_FROM`: remetente autorizado pelo provedor; configure SPF, DKIM e DMARC no domínio.
- `CATALOG_SMTP_USER`, `CATALOG_SMTP_PASSWORD`: credenciais pelo ambiente.

Depois de configurar, cada usuário entra em Segurança da conta, informa seu e-mail e senha atual e confirma o link recebido. Só então a recuperação é habilitada para aquela conta. Valide a entrega real antes de depender dela. A fila de envio é limitada e fica em memória: uma reinicialização pode perder mensagens pendentes; solicite outro link. Falhas de SMTP geram aviso no log, sem expor links ou credenciais.

### Ativação do e-mail pelo responsável da empresa

Quem desenvolve o site não precisa receber a senha pessoal do e-mail da empresa. O responsável pela instalação pode configurar uma credencial de aplicação ou de um serviço de envio autorizado diretamente no ambiente da hospedagem. Essa ativação requer o remetente autorizado, servidor SMTP, porta, modo TLS, credencial quando exigida pelo provedor e o endereço HTTPS real do site.

O pacote inclui um verificador que não modifica contas, banco ou arquivos de configuração e não mostra credenciais:

```powershell
python check_email.py
```

Sem argumentos, ele apenas verifica se as variáveis estão preenchidas e válidas; não faz conexão SMTP nem envia mensagens. Depois de configurar as variáveis, o responsável pode solicitar explicitamente o teste, substituindo o endereço abaixo por um destinatário autorizado:

```powershell
python check_email.py --send-test destinatario@empresa.com
```

Esse teste usa o mesmo transporte SMTP com TLS das mensagens de recuperação. O resultado informa se o servidor aceitou a mensagem ou se houve falha, sem mostrar detalhes que possam conter credenciais. A aceitação SMTP ainda precisa ser confirmada pela chegada da mensagem na caixa de entrada ou no spam. O teste não cria links de recuperação nem altera senhas.

Após essa confirmação, inicie ou reinicie a aplicação no mesmo ambiente configurado. Confirme um e-mail em Segurança da conta e valide o fluxo completo de Esqueci minha senha no endereço HTTPS publicado. Os testes automatizados simulam o provedor; eles não substituem esse teste real.

Enquanto a empresa não disponibilizar essa configuração, a recuperação por e-mail continua indisponível. A alternativa já funcional é **Acessos da equipe → Redefinir senha**, na qual um administrador confirma a própria senha e define uma nova senha para a pessoa. Se o único administrador perder o acesso, o responsável pelo servidor usa `python manage_admin.py reset-password`.

Se ainda não houver SMTP ou se o acesso ao e-mail for perdido, o responsável com acesso ao terminal e ao banco pode executar `python manage_admin.py reset-password`. A senha é lida com entrada oculta, e as sessões e tokens são revogados. Esse comando não reativa uma conta desativada.

Em **Novo equipamento**, informe nome, categoria, descrição e características. Em **Foto do equipamento**, clique em **Enviar imagem do dispositivo** para escolher uma foto do computador/celular ou arraste um arquivo para a área indicada. Aceita JPG, PNG e WebP de até 5 MB. A foto aparece na prévia e pode ser trocada ou removida antes de salvar. O envio ocorre ao clicar em **Salvar equipamento**, com o aviso **Enviando imagem…**; a imagem fica armazenada no servidor e disponível no catálogo. Como alternativa, expanda **Ou usar o link de uma imagem** e informe uma URL HTTPS.

Em **Categorias**, administradores e equipe com acesso ativo podem criar novas categorias (nomes de 2 a 60 caracteres). Também é possível usar **Não encontrou a categoria? Criar nova** no formulário de equipamento: a nova opção é selecionada automaticamente, sem perder os outros campos. As categorias ficam no SQLite e aparecem nos seletores, filtros e cards do catálogo. As cinco categorias originais e os produtos existentes são preservados. Nomes repetidos são bloqueados mesmo com diferenças de maiúsculas, acentos ou espaços; o cadastro é registrado nos eventos de segurança.

- **Publicar no catálogo:** torna o equipamento visível aos clientes ao salvar.
- **Rascunho/oculto:** aparece somente para a equipe.
- **Editar:** atualiza os dados do equipamento.
- **Ocultar:** retira temporariamente do catálogo público.
- **Excluir:** pede confirmação e remove o produto definitivamente.

O painel avisa se outra pessoa já tiver alterado a versão do equipamento, evitando sobrescrever uma edição mais recente. O catálogo atualiza seus dados ao voltar para a aba.

Em **Acessos da equipe**, o administrador cria usuários individuais. Membros da equipe gerenciam equipamentos, mas não criam outras contas.

## Compras

O site é uma vitrine, sem carrinho, checkout ou pagamento online. Cada produto abre o WhatsApp com seu nome e referência. Preço, disponibilidade, condições de compra e dados da loja física são consultados com a equipe pelo WhatsApp. A venda é finalizada pelo WhatsApp ou na loja.

## Conteúdo do site pelo painel

Administradores têm acesso a **Conteúdo do site**, com três abas:

- **Landing page:** edite os principais títulos, descrições e botões; oculte ou reordene as seções existentes. Em **Seções adicionais**, crie blocos de texto com imagem por link HTTPS ou envio de JPG, PNG e WebP de até 5 MB. A identidade visual, os links dos sistemas e o mapa são preservados.
- **Vídeos de tutoriais:** cadastre título, descrição e link do YouTube, Vimeo ou arquivo MP4 HTTPS. Também é possível enviar um vídeo MP4 ou WebM do dispositivo, limitado a 100 MB por arquivo. Use **Onde exibir** para selecionar um sistema ou conteúdo geral. Os vídeos gerais aparecem na landing page e nos guias de todos os sistemas; os demais aparecem somente no guia escolhido. O player externo só carrega após o visitante clicar em assistir. A disponibilidade e a permissão de incorporação dependem da plataforma do vídeo.
- **Dúvidas frequentes:** adicione perguntas e respostas gerais ou específicas de cada sistema. As respostas abrem ao clicar na pergunta. Perguntas gerais aparecem também na landing page.

Marque **Mostrar no site ao publicar** nos itens que devem ficar públicos. Use as setas para ordenar vídeos, dúvidas e novas seções. Remover ou ocultar itens no editor só altera o site após uma publicação.

**Salvar rascunho** guarda a edição sem alterar o site público. **Prévia da landing page** mostra o rascunho no painel; salve antes para testar links novos de vídeo. **Publicar alterações** aplica o conteúdo das três abas de uma só vez. **Usar versão publicada** recupera a última publicação no editor; revise e salve para substituir o rascunho. Não há histórico completo de versões anteriores. Se outra pessoa salvar primeiro, a API bloqueia a gravação e pede para recarregar.

Essas alterações ficam no SQLite existente e entram no backup de `.data/`. Contas de Equipe não podem ler rascunhos nem gerenciar o conteúdo. Publicar no painel atualiza o site servido por esta instalação; não configura a hospedagem externa. A instalação existente não recebe textos ou vídeos de demonstração automaticamente.

Para verificar o fluxo completo com dados temporários, execute `npm run test:content` depois de `npm run build`.

## Estrutura

- `src/components/`: navegação, rodapé, modais e mapa.
- `src/pages/`: Home, Catalog, Admin e System.
- `src/data/`: guias dos sistemas e localidades atendidas.
- `src/lib.js`: cliente da API e dados compartilhados.
- `src/styles.css`: identidade visual e layouts responsivos.
- `public/assets/`: logo e arquivos públicos.
- `server.py`: API, autenticação e servidor da compilação React.
- `content.py` e `site-content-defaults.json`: validação, persistência e conteúdo editorial original.
- `src/pages/AdminContent.jsx`: editor da landing page, vídeos e dúvidas no painel.
- `test_catalog.py`: testes de integração com banco temporário.
- `test_security.py` e `test_persistence.py`: testes de segurança e de persistência após reiniciar o servidor.
- `check_email.py`: verificação da configuração de e-mail e teste explícito de envio pelo responsável da instalação.
- `test_email_setup.py`: testes do verificador de e-mail com SMTP simulado.
- `legacy/`: cópia preservada da versão anterior em HTML/JS, fora do build.
- `.data/`: banco e fotos privados, fora do build e do Git.

O servidor serve somente dist, as APIs e imagens de /media. Python, credenciais e banco não são expostos como arquivos estáticos.

## Banco e backup

O banco permanece em `.data/catalog.sqlite3` e as fotos em `.data/media/`. Preserve os dois juntos no backup, preferencialmente com o servidor parado. Compilar ou atualizar o React não apaga contas nem equipamentos.

`catalogo-inicial.json` é importado somente na primeira inicialização. Os próximos cadastros são feitos no painel. Para outra porta: `python server.py --port 8001`. Para um diretório separado: `python server.py --data-dir C:\caminho\dados`.

## Validação

```powershell
npm run build
npm test
```

Os testes usam banco temporário e verificam o catálogo, permissões, cadastro inicial fechado, expiração e revogação de sessões, cookies, CSRF, recuperação sem enumeração de contas, links inválidos/expirados/reutilizados, concorrência na recuperação, confirmação de e-mail, desativação de contas, limites de tentativas, migração de dados e proteção dos arquivos privados. O SMTP é simulado: a entrega real depende da configuração do provedor. `npm audit` verifica os avisos conhecidos das dependências JavaScript.

`npm run test:persistence` também encerra e reinicia um processo real do servidor três vezes, usando uma instalação temporária. Verifica a gravação de contas, categorias, equipamentos, imagens, rascunhos, vídeos, dúvidas, publicação, exclusão e desativação de acessos. O banco real da empresa não é modificado. A suíte de segurança testa ainda gravações simultâneas, rollback em falha de armazenamento, cabeçalhos Host inválidos/duplicados, JSON malformado e versões de equipamentos com tipo inválido. O teste de conteúdo no navegador recarrega o painel e confirma que textos HTML são exibidos como texto, sem execução de scripts.

Na verificação de 30/11/2026, os **49 testes automatizados passaram**, assim como os testes de administração e conteúdo no navegador. A auditoria das dependências JavaScript não apontou vulnerabilidades conhecidas naquele momento. O banco existente passou na verificação de integridade e não havia imagens locais referenciadas faltando. Esses resultados registram essa revisão; execute os comandos novamente após alterações.

Após a inclusão do verificador de e-mail, a suíte completa passou com **54 testes**. Os cinco novos testes cobrem a ausência de configuração, validação sem envio, configuração inválida, envio solicitado explicitamente com TLS e falha do provedor sem exposição de credenciais. O SMTP foi simulado nesses testes; o envio real continua dependendo da configuração pelo responsável e da confirmação de recebimento.

Para validar também o fluxo no Chrome/Edge instalado, após o build: `node scripts/check-admin-browser.mjs`. O script abre o navegador em modo invisível, usa uma instalação e contas temporárias, valida login, segurança, layout móvel e recuperação, e encerra o backend de teste ao terminar. Não altera `.data/catalog.sqlite3`. Em outro sistema, defina `CHROME_PATH` com o executável Chromium instalado.

Para conferir a responsividade, execute `node scripts/check-responsive-browser.mjs` após o build. Ele usa dados temporários e testa páginas públicas, login, cadastro, menus do painel e janelas de detalhes/edição em sete larguras, de 320 a 1440 px, além de orientação horizontal e texto ampliado. O relatório e as capturas ficam em `artifacts/responsive/`.

O mapa permite arrastar com mouse ou toque e aproximar/afastar com roda do mouse, trackpad, gesto de pinça e botões. A navegação é preservada quando a malha do IBGE termina de carregar. Para verificar esses gestos no Chrome com dados temporários e geometria simulada, execute `node scripts/check-map-browser.mjs` após o build.

## Hospedagem

A execução atual é **local**, vinculada a 127.0.0.1. Para acessar pela internet, publique frontend e API no mesmo domínio com HTTPS e armazenamento persistente para banco e fotos. A API Python não roda em uma hospedagem apenas de arquivos estáticos.

O servidor HTTP da biblioteca padrão é para desenvolvimento local. Estas alterações **não tornam essa hospedagem pronta para produção**. Publicar exige uma camada de serviço/reverse proxy revisada, HTTPS, limites de conexões/requisições/corpos, timeout, proteção de acesso ao servidor e banco, backups testados e monitoramento. Não exponha diretamente a porta Python à internet. Autenticação de dois fatores ainda não está implementada; para operação pública, priorize uma camada de identidade com MFA/passkeys ou implemente esse recurso antes da liberação.

`CATALOG_PRODUCTION=1` impede iniciar sem `CATALOG_HOST`, `CATALOG_PUBLIC_URL` HTTPS correspondente e `CATALOG_SECURE_COOKIE=1`, e exige a origem pública exata nas alterações. Isso não configura certificados nem substitui a infraestrutura acima. O proxy deve preservar Host/Origin, rejeitar hosts desconhecidos e terminar TLS; cabeçalhos de encaminhamento do cliente não são confiáveis. Como o limitador usa o endereço da conexão, o proxy deve também limitar por IP real na borda; múltiplos visitantes atrás de um proxy podem compartilhar o limite do backend.

As respostas incluem CSP (scripts apenas da própria origem), proteção contra frames, MIME sniffing, referrer e cache de dados administrativos. HSTS é emitido no modo de cookie Secure. Estilos inline permanecem permitidos para os componentes e o mapa. A hospedagem, o domínio, SMTP e MFA ainda precisam ser configurados/validados antes de acesso público. Preserve `.data` ao atualizar a aplicação e restrinja suas permissões de leitura à conta do serviço e aos administradores do servidor.

### Opção gratuita em avaliação: PythonAnywhere

O [plano gratuito do PythonAnywhere](https://www.pythonanywhere.com/pricing/) oferece um endereço como `suaempresa.pythonanywhere.com`, HTTPS e 512 MiB de armazenamento. O [SQLite está disponível](https://help.pythonanywhere.com/pages/KindsOfDatabases), mas a própria plataforma ressalva seu uso como banco de produção. A aplicação gratuita tem validade de um mês e precisa ser renovada conforme as regras do serviço. Consulte os [limites atuais](https://help.pythonanywhere.com/pages/FreeAccountsFeatures/) antes de publicar.

**A adaptação para essa hospedagem ainda não foi implementada.** O servidor atual usa `http.server`; para o PythonAnywhere, é necessário adaptar o backend para uma aplicação WSGI e configurar o ambiente de produção. Enviar o ZIP sozinho não conclui a publicação.

O roteiro é criar a conta gratuita, adaptar o backend, enviar os arquivos compilados, transferir banco e fotos por acesso privado, configurar o endereço HTTPS e os cookies seguros e repetir os testes na hospedagem. Não compartilhe senhas da conta nos arquivos ou no chat. O plano gratuito serve como opção inicial de demonstração, sujeito aos limites do provedor; a hospedagem definitiva da empresa ainda precisa ser escolhida e validada.

O [Render gratuito](https://render.com/docs/free) não preserva alterações no disco entre reinicializações, incluindo SQLite e imagens enviadas. Para usá-lo com este projeto, seria necessário migrar o banco e as fotos para armazenamento persistente externo ou usar infraestrutura com disco persistente. Não publique a versão atual nele contando com a persistência do disco local.

## Entrega para a empresa — revisão de 30/11/2026

Esta entrega é para instalação e homologação local. A empresa ainda não definiu hospedagem e domínio; a publicação na internet e a entrega real de e-mails não foram realizadas. A configuração necessária está em Hospedagem e em `.env.example`.

Foram corrigidos os metadados em português, o título dos detalhes públicos de equipamentos, a consistência do guia BoraAqui, o tratamento de âncoras inválidas e respostas inválidas da API, além do contraste de textos do painel. A API rejeita origens malformadas, uploads com enquadramento HTTP ambíguo ou incompleto e características de produtos inválidas. Novas senhas exigem pelo menos 6 caracteres; o login de contas existentes continua funcionando.

Para gerar o pacote de entrega, execute `npm run package:delivery`. O arquivo `artifacts/153-entrega.zip` inclui fontes, build, catálogo inicial, testes e instruções. O arquivo `.sha256` permite conferir sua integridade. O pacote exclui banco, credenciais, fotos da instalação existente, dependências locais e arquivos antigos. Em uma instalação nova, execute `npm ci`, crie o administrador com `python manage_admin.py create-owner` e inicie com `npm start`. Ao transferir um banco existente, use os acessos já cadastrados.

Para uma entrega limpa, envie esse ZIP. Não envie a pasta inteira do computador: `.data/` contém as contas, sessões, fotos e personalizações da instalação local. O arquivo `.env.example` é um modelo com domínio, remetente e credenciais em branco; o responsável deve preencher os valores reais no ambiente da hospedagem. Endereços fictícios presentes nos testes automatizados servem apenas às instalações temporárias de teste e não configuram o remetente do site.

Se a empresa precisar manter os equipamentos e contas desta instalação, transfira também `.data/` por um canal privado, preservando banco e fotos juntos. Faça backup antes de atualizar. Não envie essa pasta em links públicos. A instalação pelo pacote sem essa transferência importa o catálogo inicial e começa sem contas.

Validações reproduzíveis: `npm test`, `npm run test:browser`, `npm run test:content`, `npm run test:responsive`, `npm run test:map` e `npm audit`. Os testes usam dados temporários; o teste do mapa simula a geometria do IBGE. Esses resultados não certificam a segurança da infraestrutura futura. Os materiais oficiais dos tutoriais podem ser cadastrados por link em Conteúdo do site.
