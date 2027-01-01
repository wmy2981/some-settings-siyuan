[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [Türkçe](README.tr.md) | **Português**

# Algumas configurações

> Um conjunto de aprimoramentos do SiYuan **ativáveis de forma independente** — cada item de configuração pode ser ativado ou desativado por conta própria.

Comentários e sugestões de funcionalidades são bem-vindos — [abra uma issue](https://github.com/wmy2981/some-settings-siyuan/issues/new/choose).

## Funcionalidades

As categorias seguem a funcionalidade nativa do SiYuan afetada por cada configuração e correspondem às abas do painel
de configurações.

### IA

* Saldo do DeepSeek no painel do agente
* Enviar a mensagem do agente com Enter
* Ocultar os prompts sugeridos do agente
* Fixar o cabeçalho de raciocínio do agente (SiYuan ≤ 3.8.10-alpha.1; incorporado nas versões posteriores)
* Detalhes das chamadas de ferramentas do agente
* Traduzir o raciocínio do agente

### Editor

* Nunca lembrar a linguagem do código
* Abrir links no editor com Ctrl/⌘ + clique
* Confirmar antes de abrir um link da web
* Tamanho e metadados do arquivo no menu do ativo
* Criar um arquivo em assets pelo menu slash
* Uma janela flutuante no lugar do aviso de gravação
* Nível do título exibido no ícone
* Botão de copiar para código em linha
* Ocultar a barra de ferramentas de seleção

### Árvore de documentos

* Ícone fixo para o primeiro documento adicionado
* Ir para a última posição quando um marcador abre uma nota
* Destaque para a nota aberta
* Largura do recuo da árvore de documentos (opcional: zerar ao passar o ponteiro)
* Markdown em linha nos títulos da árvore de documentos (SiYuan ≤ 3.8.10-alpha.1; incorporado nas versões posteriores)
* Markdown em linha nos títulos das abas (SiYuan ≤ 3.8.10-alpha.1; incorporado nas versões posteriores)
* Fechar abas inativas
* Limite de nível de título no esboço
* Tamanho do título da árvore de documentos do celular de volta à 3.8.9
* Criar a nota diária diretamente
* Criar novos documentos em um local fixo

### Aparência

* Desfoque atrás das caixas de diálogo
* Manter a tela de saída desfocada
* Ctrl + roda do mouse muda o tamanho da fonte do editor
* Painel de comandos do desktop mais enxuto
* Desfoque atrás da barra de encaixe do celular
* Barras do celular mais suaves
* Painel de candidatos mais alto no celular
* Altura da gaveta do celular conforme o conteúdo
* Sempre mostrar Sincronizar no celular
* Estilo nativo do SiYuan nos menus suspensos do celular (SiYuan ≤ 3.8.7-alpha.1; incorporado nas versões posteriores)
* Rótulos no menu de toque longo do celular
* Manter o ícone do bloco visível no celular
* Ocultar o botão Sair no celular

### Conexão

* Botão Reconectar no painel de desconexão
* Reconexão automática após uma desconexão

### Configurações

* Perguntar antes de sair
* Uso do bucket do Aliyun OSS
* Realce de sintaxe para snippets
* F12 abre e fecha as ferramentas do desenvolvedor no desktop
* Visualizador do log do console

### Mercado

* Ícones personalizados para pacotes do mercado
* Bloquear pacotes do mercado por autor
* Ocultar botões de doação nas listas de baixados do mercado
* Gaveta de configurações do plugin em tela cheia no celular

### Este plugin

* Saída detalhada de logs
* Mostrar configurações indisponíveis
* Pesquisa no painel de configurações
* Layout do painel de configurações no desktop (abas ou lista plana)
* Nova interação de abas no celular
* Recolhimento de configurações (estado padrão para novos recursos, recolher / expandir tudo)
* Como o painel de configurações abre (seguir o SiYuan, janela separada ou caixa de diálogo)
* Limpar a configuração deste plugin
* Sobre este plugin
* Importar e exportar a configuração deste plugin

## Instalação

1. **Mercado do SiYuan** — abra **Configurações → Mercado**, encontre _Algumas configurações_ e instale; as atualizações
   posteriores chegam pelo mesmo caminho.
2. **Download do lançamento** — baixe o `package.zip` das
   [versões](https://github.com/wmy2981/some-settings-siyuan/releases) e extraia em
   `<workspace>/data/plugins/some-settings-siyuan/`, de modo que o `plugin.json` fique diretamente nessa pasta;
   depois reinicie o SiYuan.
3. **Compilar a partir do código-fonte** — clone o repositório, execute `pnpm install` e depois `pnpm run build`
   (Node 24 ou mais recente); a compilação gera o `package.zip` e um `dist/` plano; extraia `package.zip` ou copie o
   conteúdo de `dist/` para a mesma pasta.

### Como abrir o painel de configurações

Abra **Configurações → Mercado → Baixado → Algumas configurações → Configurações**. Essa é a única entrada — o plugin
não adiciona botão na barra superior, item na barra de status nem item de encaixe. Por padrão, o painel segue a sua própria
configuração **Abrir configurações em uma janela independente**: uma janela independente quando ela está ativada, a
caixa de diálogo habitual quando está desativada. Em **Este plugin → Como o painel de configurações abre**, você também
pode fixá-lo em uma janela separada ou na caixa de diálogo, independentemente dessa opção. Uma janela separada exige o
aplicativo desktop — no celular e no navegador o painel é sempre uma caixa de diálogo.

## Caixas de diálogo no celular

No SiYuan **3.9.0-rc.1 ou mais recente**, as caixas de diálogo e de confirmação deste plugin abrem como folhas inferiores
(bottom sheet) no celular, seguindo o padrão das caixas de diálogo do próprio SiYuan (alça, arrastar para fechar, adaptação ao
teclado virtual, botões de toque unificados); no desktop continuam sendo caixas de diálogo normais. Versões mais antigas do
SiYuan não oferecem essa interface; nelas, as mesmas caixas de diálogo continuam abrindo centralizadas na tela e todos os
recursos funcionam como antes.

## Uso avançado

* Consulte [Patch de declaração no nível do usuário: `.patch.yml`](docs/patch.pt-BR.md) para substituir as declarações
  de funcionalidades e os textos da interface na sua própria máquina.
* Consulte [API de Controle para Plugins Externos](docs/api.pt-BR.md) para ativar, desativar ou assumir o controle de
  configurações a partir de outro plugin do SiYuan para resolver conflitos de compatibilidade.

## Gráfico de estatísticas do mercado

![Gráfico de estatísticas do mercado](https://siyuan-bazaar-stats-graph.sr1.cc.cd/api/chart/wmy2981/some-settings-siyuan?metrics=downloads,rating,ratings&range=all&area=true&lang=en)

## Desenvolvimento

Requer Node.js 24 ou mais recente. Depois de clonar o repositório:

```bash
pnpm install --frozen-lockfile # instalar as dependências
pnpm run dev         # observar as fontes e gravar index.js / index.css / i18n na raiz do repositório
pnpm run build       # validar as declarações de funcionalidades e então gerar dist/ e package.zip
pnpm run check       # validar apenas as declarações de funcionalidades e todos os arquivos de idioma
pnpm run typecheck   # verificação de tipos do TypeScript
pnpm run lint        # ESLint
pnpm run format      # formatar com o dprint (format:check apenas verifica)
pnpm test            # testes unitários (vitest)
```

## Licença

[AGPL-3.0-or-later](./LICENSE)

Os materiais de terceiros distribuídos com o plugin e as ferramentas usadas para compilá-lo e testá-lo estão listados
nos [avisos de terceiros](./THIRD_PARTY_NOTICES.md).
