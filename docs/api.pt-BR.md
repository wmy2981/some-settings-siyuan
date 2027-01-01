[English](api.md) | [简体中文](api.zh-CN.md) | [繁體中文](api.zh-TW.md) | [日本語](api.ja.md) | [Türkçe](api.tr.md) | **Português**

# API de Controle para Plugins Externos

Quando outro plugin do SiYuan entra em conflito com uma funcionalidade deste plugin (ou precisa alternar uma
funcionalidade específica), ele pode usar a propriedade `api` exposta na instância deste plugin para ativar ou
desativar a configuração persistida do recurso (arquivo `feature-<id>`, **não** o patch `.patch.yml`), com bloqueio de
controle opcional.

## Como descobrir a API e lidar com a ordem de carregamento

O SiYuan carrega plugins de forma concorrente; seu plugin pode iniciar antes de `some-settings-siyuan` ou continuar
carregado enquanto este plugin é recarregado. Trate tanto a consulta imediata quanto os eventos de ciclo de vida:

```ts
import type {Plugin} from "siyuan";

const TARGET = "some-settings-siyuan";
const READY_EVENT = "some-settings-siyuan:ready";

interface SomeSettingsApi {
    readonly version: number;
    readonly pluginName: string;
    ready(): Promise<void>;
    setFeature(request: {
        caller: string | {name: string; displayName?: string;};
        featureId: string;
        enabled: boolean | string;
        takeover?: boolean;
        reason?: string | Partial<Record<string, string>>;
    }): Promise<unknown>;
    disableFeature(
        caller: string | {name: string; displayName?: string;},
        featureId: string,
        options?: {takeover?: boolean; reason?: string | Partial<Record<string, string>>;},
    ): Promise<unknown>;
    enableFeature(
        caller: string | {name: string; displayName?: string;},
        featureId: string,
        options?: {value?: string; takeover?: boolean; reason?: string | Partial<Record<string, string>>;},
    ): Promise<unknown>;
    release(caller: string | {name: string; displayName?: string;}, featureId: string): {
        released: number;
        featureIds: string[];
    };
    releaseAll(caller: string | {name: string; displayName?: string;}): {
        released: number;
        featureIds: string[];
    };
    getFeatureState(featureId: string): Promise<unknown>;
    listControllableFeatures(): Promise<unknown[]>;
}

const getSomeSettingsApi = (plugin: Plugin): SomeSettingsApi | undefined => {
    const target = plugin.app.plugins.find((item) => item.name === TARGET) as
        | (Plugin & {api?: SomeSettingsApi;})
        | undefined;
    return target?.api;
};
```

Exemplo completo de integração (com suporte a recarregamento e liberação ao descarregar):

```ts
export default class MyPlugin extends Plugin {
    private onReady = (event: Event) => {
        const detail = (event as CustomEvent<{api: SomeSettingsApi;}>).detail;
        void this.applyCompatibility(detail.api);
    };

    onload() {
        window.addEventListener(READY_EVENT, this.onReady);
        // plugin.api já está disponível mesmo enquanto some-settings-siyuan ainda executa onload;
        // os métodos assíncronos aguardam a inicialização automaticamente.
        const api = getSomeSettingsApi(this);
        if (api) {
            void this.applyCompatibility(api);
        }
    }

    private async applyCompatibility(api: SomeSettingsApi) {
        await api.disableFeature(this, "modal-blur", {
            takeover: true,
            reason: {
                "pt-BR": "Conflita com os estilos de modal personalizados deste plugin",
                en: "Conflicts with this plugin's custom modal styles",
            },
        });
    }

    onunload() {
        window.removeEventListener(READY_EVENT, this.onReady);
        getSomeSettingsApi(this)?.releaseAll(this);
    }
}
```

### Eventos de ciclo de vida

| Nome do evento (`window`)     | Quando é disparado                | Conteúdo de `event.detail`     |
| ----------------------------- | --------------------------------- | ------------------------------ |
| `some-settings-siyuan:ready`  | Após este plugin concluir `load`  | `{ pluginName, version, api }` |
| `some-settings-siyuan:unload` | Quando este plugin é descarregado | `{ pluginName, version }`      |

## Dois modos de controle

### 1. Modo de controle assumido (`takeover: true`)

* Grava o arquivo de configuração do recurso e aplica imediatamente (montando ou desmontando o recurso).
* O título, a descrição e o aviso amarelo permanecem nítidos no painel de configurações, enquanto **todos os controles
  interativos daquele recurso (exceto a seta de recolher/expandir) ficam desativados e esmaecidos**.
* Uma linha de aviso amarela permanece sempre visível como última linha filha do recurso (mesmo que o valor já fosse o
  mesmo).
* **O bloqueio existe apenas em memória nesta execução**: seu plugin deve declarar o controle a cada inicialização e
  chamar `release()` / `releaseAll()` em `onunload()`. Se seu plugin for desativado, desinstalado ou não declarar
  novamente após reiniciar, os controles são desbloqueados automaticamente.
* **Ao liberar o controle, o valor gravado na configuração é mantido** (não volta automaticamente ao valor anterior).

### 2. Modo sem controle assumido (`takeover: false`, padrão)

* Grava o arquivo de configuração do recurso e aplica imediatamente **sem bloquear os controles**.
* Exibe o aviso amarelo como última linha filha **somente quando o valor da configuração realmente mudou** (nenhum aviso é exibido se o valor já corresponder ao solicitado).
* O aviso é salvo separadamente em `external-notices` no armazenamento do plugin (nunca misturado aos arquivos
  `feature-*` nem às exportações) e persiste entre reinicializações.
* Assim que o usuário editar qualquer ajuste desse recurso, ou limpar/importar as configurações, o aviso é removido.

## Métodos

### `ready(): Promise<void>`

Resolve quando este plugin conclui sua inicialização (patches, configurações e avisos persistidos). Todos os métodos
assíncronos já aguardam essa promessa internamente.

### `setFeature(request): Promise<ExternalControlResult>`

Parâmetros:

| Campo       | Tipo                                               | Obrigatório | Descrição                                                                                                                                                          |
| ----------- | -------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `caller`    | `string \| { name: string; displayName?: string }` | Sim         | Nome do plugin chamador ou instância `Plugin` do SiYuan (o painel prefere o `displayName` atual do host, depois o `displayName` passado e, por fim, o nome)        |
| `featureId` | `string`                                           | Sim         | ID do recurso alvo (corresponde a `src/features/<id>`, ex.: `"modal-blur"`)                                                                                        |
| `enabled`   | `boolean \| string`                                | Sim         | `true` / `false` para chaves booleanas; para chaves de seleção, `false` (desligado), `true` (somente quando existe exatamente uma opção ativa) ou uma opção válida |
| `takeover`  | `boolean`                                          | Não         | Se deve bloquear os controles (padrão `false`)                                                                                                                     |
| `reason`    | `string \| Partial<Record<string, string>>`        | Não         | Motivo opcional anexado ao aviso localizado (string ou mapa por idioma)                                                                                            |

Retorno em caso de sucesso:

```ts
{
    ok: true,
    featureId: string,
    key: string,             // Chave do campo de controle principal (ex.: "enabled" / "mode" / "scope")
    value: boolean | string, // Valor aplicado
    changed: boolean,        // Se o valor gravado em disco mudou
    takeover: boolean,       // Se o chamador mantém o bloqueio de controle
    release: () => void,     // Função idempotente para liberar o controle (sem efeito quando takeover é false)
}
```

Retorno em caso de falha:

```ts
{
    ok: false,
    featureId: string,
    code:
        | "invalid-caller"  // Chamador vazio ou inválido
        | "invalid-feature" // ID de recurso desconhecido
        | "protected"       // Recurso pertence à categoria protegida "plugin"
        | "unavailable"     // Recurso indisponível nesta interface, versão do SiYuan ou patch
        | "no-switch"       // Recurso não possui interruptor controlável
        | "invalid-value"   // Tipo de valor incorreto ou opção de seleção inválida
        | "readonly"        // SiYuan está em modo somente leitura ou de publicação
        | "conflict"        // Conflita com um controle assumido ativo de outro plugin
        | "write-failed"    // Falha ao gravar ou verificar a leitura de retorno, ou a alteração foi descartada por uma limpeza/importação em lote em andamento
        | "disposed",       // Este plugin foi descarregado
    message: string,
    holders?: string[],     // Nomes dos detentores ativos quando code é "conflict"
}
```

### `disableFeature(caller, featureId, options?)`

Atalho para `setFeature({ caller, featureId, enabled: false, ...options })`. Funciona tanto para chaves booleanas quanto
para seletores.

### `enableFeature(caller, featureId, options?)`

Atalho para `setFeature({ caller, featureId, enabled: options?.value ?? true, ...options })`. Para seletores com várias
opções ativas (como `inline-code-copy`, `outline-level-filter`, `exit-confirm`), passe `options.value` explicitamente.

### `release(caller, featureId)` e `releaseAll(caller)`

Liberam de forma idempotente o controle assumido por `caller` em um recurso específico ou em todos os recursos,
retornando `{ released: number, featureIds: string[] }`.

### `getFeatureState(featureId)` e `listControllableFeatures()`

Consultas somente leitura que retornam disponibilidade, controlabilidade, metadados do interruptor (incluindo opções de
seleção e valor desligado), valor atual, estado de execução, controles ativos e aviso persistido.

## Limites e regras de conflito

1. **Recursos protegidos**: recursos da categoria `plugin` ("Este plugin", como `log-output`,
   `show-unavailable-settings`, `settings-search`) e itens sem interruptor não podem ser controlados externamente
   (`protected` / `no-switch`).
2. **Recursos indisponíveis**: recursos indisponíveis na plataforma/versão atual ou desativados por declaração/patch não
   são gravados (`unavailable`).
3. **Conflitos entre múltiplos plugins (compartilhamento compatível + recusa em conflito)**:
   * Múltiplos plugins assumindo o mesmo recurso com o **mesmo valor alvo** compartilham o bloqueio; todos os detentores
     são listados linha por linha no painel e os controles só são desbloqueados quando todos o liberarem.
   * Enquanto houver controle assumido, chamadas sem `takeover` ou com **valor alvo diferente** vindas de outro plugin
     retornam `conflict` (ordem de chegada).
4. **Limpeza automática de plugins descarregados**: se um plugin for desativado ou desinstalado sem chamar
   `releaseAll()`, este plugin detecta sua ausência em `app.plugins` ao abrir o painel ou consultar a API e remove o
   bloqueio automaticamente.
5. **Sincronização ao vivo**: se o painel de configurações estiver aberto quando ocorrer uma tomada de controle, uma
   liberação ou uma alteração externa de configuração, os valores dos controles, o estado desativado e a linha de aviso
   amarela do recurso afetado são atualizados no lugar.
6. **Múltiplas janelas e janela independente de configurações**: no desktop, cada subjanela e janela independente de
   configurações possui sua própria instância do plugin; chame a API de controle apenas na janela principal e
   redeclare o controle ao receber `some-settings-siyuan:ready` após sincronizações ou recarregamentos entre janelas.
