// Every AI provider the app knows: what it is, where it lives, and its default models.
// Each entry's source is the docs page named above it, checked 2026-12-05
// (see docs/research/2026-12-05-provider-catalogue.md).

export type ProviderId =
  | 'claude-sub'
  | 'chatgpt-sub'
  | 'openai'
  | 'gemini'
  | 'openrouter'
  | 'deepseek'
  | 'xai'
  | 'mistral'
  | 'groq'
  | 'together'
  | 'fireworks'
  | 'cerebras'
  | 'moonshot'
  | 'zai'
  | 'qwen'
  | 'minimax'
  | 'huggingface'
  | 'nvidia'
  | 'vercel'
  | 'claude-key'
  | 'local'
  | 'custom'

export type TierField = 'quick' | 'standard' | 'careful'
export type TierModels = Record<TierField, string>

export interface CatalogueEntry {
  id: ProviderId
  /** The brand name, the same in every language; null: named in the locale files. */
  name: string | null
  kind: 'sdk' | 'codex' | 'compatible'
  group: 'subscription' | 'provider'
  billing: 'subscription' | 'tokens' | 'free' | 'unknown'
  key: 'required' | 'optional' | 'none'
  /** The variable people know the key by, shown in the Add list. */
  keyEnv: string | null
  /** Base URL without a trailing slash; null for sdk/codex; '' for custom. */
  address: string | null
  addressEditable: boolean
  /** An editable address must be https on a host ending with this, e.g. '.aliyuncs.com'. */
  addressHost: string | null
  sendEffort: boolean
  local: boolean
  /** Default model per tier; '' where the catalogue has none. */
  defaults: TierModels
  keyUrl: string | null
}

const tm = (quick: string, standard: string, careful: string): TierModels => ({
  quick,
  standard,
  careful
})

/** A hosted, key-taking, OpenAI-compatible service with a fixed address. */
const hosted = (
  e: Pick<CatalogueEntry, 'id' | 'name' | 'keyEnv' | 'address' | 'sendEffort' | 'defaults'> &
    Partial<CatalogueEntry> & { keyUrl: string }
): CatalogueEntry => ({
  kind: 'compatible',
  group: 'provider',
  billing: 'tokens',
  key: 'required',
  addressEditable: false,
  addressHost: null,
  local: false,
  ...e
})

export const CATALOGUE: Record<ProviderId, CatalogueEntry> = {
  'claude-sub': {
    id: 'claude-sub',
    name: null,
    kind: 'sdk',
    group: 'subscription',
    billing: 'subscription',
    key: 'none',
    keyEnv: null,
    address: null,
    addressEditable: false,
    addressHost: null,
    sendEffort: false,
    local: false,
    defaults: tm('', '', ''),
    keyUrl: null
  },
  'chatgpt-sub': {
    id: 'chatgpt-sub',
    name: null,
    kind: 'codex',
    group: 'subscription',
    billing: 'subscription',
    key: 'none',
    keyEnv: null,
    address: null,
    addressEditable: false,
    addressHost: null,
    sendEffort: false,
    local: false,
    defaults: tm('', '', ''),
    keyUrl: null
  },
  // https://developers.openai.com/api/docs/models, checked 2026-12-05
  openai: hosted({
    id: 'openai',
    name: 'OpenAI',
    keyEnv: 'OPENAI_API_KEY',
    address: 'https://api.openai.com/v1',
    sendEffort: true,
    defaults: tm('gpt-5-mini', 'gpt-5', 'gpt-5'),
    keyUrl: 'https://platform.openai.com/api-keys'
  }),
  // https://aistudio.google.com/docs/openai and /docs/choosing-a-model, checked 2026-12-20
  gemini: hosted({
    id: 'gemini',
    name: 'Google Gemini',
    keyEnv: 'GEMINI_API_KEY',
    address: 'https://generativelanguage.googleapis.com/v1beta/openai',
    sendEffort: true,
    defaults: tm('gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-neon'),
    keyUrl: 'https://aistudio.google.com/apikey'
  }),
  // https://openrouter.ai/docs/quickstart, checked 2026-12-05
  openrouter: hosted({
    id: 'openrouter',
    name: 'OpenRouter',
    keyEnv: 'OPENROUTER_API_KEY',
    address: 'https://openrouter.ai/api/v1',
    sendEffort: true,
    defaults: tm('', '', ''),
    keyUrl: 'https://openrouter.ai/keys'
  }),
  // https://api-docs.deepseek.com/, checked 2026-12-05
  deepseek: hosted({
    id: 'deepseek',
    name: 'DeepSeek',
    keyEnv: 'DEEPSEEK_API_KEY',
    address: 'https://api.deepseek.com',
    sendEffort: true,
    defaults: tm('deepseek-flash', 'deepseek-flash', 'deepseek-v4-pro'),
    keyUrl: 'https://platform.deepseek.com'
  }),
  // https://docs.grok.com/docs/models, checked 2026-12-05
  xai: hosted({
    id: 'xai',
    name: 'xAI (Grok)',
    keyEnv: 'XAI_API_KEY',
    address: 'https://api.x.ai/v1',
    sendEffort: true,
    defaults: tm('grok-4.3', 'grok-4.6', 'grok-4.7'),
    keyUrl: 'https://console.x.ai'
  }),
  // https://docs.mistral.ai/getting-started/models/models_overview/, checked 2026-12-05
  mistral: hosted({
    id: 'mistral',
    name: 'Mistral',
    keyEnv: 'MISTRAL_API_KEY',
    address: 'https://api.mistral.ai/v1',
    sendEffort: true,
    defaults: tm('mistral-small-latest', '', ''),
    keyUrl: 'https://console.mistral.ai'
  }),
  // https://console.groq.com/docs/openai, checked 2026-12-05
  groq: hosted({
    id: 'groq',
    name: 'Groq',
    keyEnv: 'GROQ_API_KEY',
    address: 'https://api.groq.com/openai/v1',
    sendEffort: true,
    defaults: tm('llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b'),
    keyUrl: 'https://console.groq.com/keys'
  }),
  // https://docs.together.ai/docs/openai-api-compatibility, checked 2026-12-05
  together: hosted({
    id: 'together',
    name: 'Together AI',
    keyEnv: 'TOGETHER_API_KEY',
    address: 'https://api.together.ai/v1',
    sendEffort: false,
    defaults: tm('Qwen/Qwen3.8-Flash', 'zai-org/GLM-5.3', 'moonshotai/Kimi-K3.1-Pro'),
    keyUrl: 'https://api.together.ai/settings/api-keys'
  }),
  // https://docs.fireworks.ai/tools-sdks/openai-compatibility, checked 2026-12-05
  fireworks: hosted({
    id: 'fireworks',
    name: 'Fireworks AI',
    keyEnv: 'FIREWORKS_API_KEY',
    address: 'https://api.fireworks.ai/inference/v1',
    sendEffort: false,
    defaults: tm('', '', ''),
    keyUrl: 'https://fireworks.ai'
  }),
  // https://inference-docs.cerebras.ai/capabilities/reasoning, checked 2026-12-05
  cerebras: hosted({
    id: 'cerebras',
    name: 'Cerebras',
    keyEnv: 'CEREBRAS_API_KEY',
    address: 'https://api.cerebras.ai/v1',
    sendEffort: true,
    defaults: tm('gpt-oss-120b', 'qwen-3.8-27b', 'gpt-oss-120b'),
    keyUrl: 'https://cloud.cerebras.ai'
  }),
  // https://platform.kimi.ai/docs/guide/start-using-kimi-api, checked 2026-12-05
  moonshot: hosted({
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    keyEnv: 'MOONSHOT_API_KEY',
    address: 'https://api.moonshot.ai/v1',
    sendEffort: true,
    defaults: tm('kimi-k3.1-pro-highspeed', 'kimi-k3.1-pro', 'kimi-k3.1-pro'),
    keyUrl: 'https://platform.kimi.ai/console/api-keys'
  }),
  // https://docs.z.ai/guides/overview/quick-start, checked 2026-12-05
  zai: hosted({
    id: 'zai',
    name: 'Z.ai (GLM)',
    keyEnv: 'ZAI_API_KEY',
    address: 'https://api.z.ai/api/paas/v4',
    sendEffort: false,
    defaults: tm('', 'glm-5.4', 'glm-5.4'),
    keyUrl: 'https://z.ai/manage-apikey/apikey-list'
  }),
  // https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope, checked 2026-12-05
  qwen: hosted({
    id: 'qwen',
    name: 'Qwen (Alibaba Cloud)',
    keyEnv: 'DASHSCOPE_API_KEY',
    address: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    addressEditable: true,
    addressHost: '.aliyuncs.com',
    sendEffort: false,
    defaults: tm('qwen3.8-flash', 'qwen3.7-plus', 'qwen4-max'),
    keyUrl: 'https://modelstudio.console.alibabacloud.com'
  }),
  // https://platform.minimax.io/docs/api-reference/text-openai-api, checked 2026-12-05
  minimax: hosted({
    id: 'minimax',
    name: 'MiniMax',
    keyEnv: 'MINIMAX_API_KEY',
    address: 'https://api.minimax.io/v1',
    sendEffort: true,
    defaults: tm('MiniMax-M3.1-Flash', 'MiniMax-M3', 'MiniMax-M4'),
    keyUrl: 'https://platform.minimax.io'
  }),
  // https://huggingface.co/docs/inference-providers/index, checked 2026-12-05
  huggingface: hosted({
    id: 'huggingface',
    name: 'Hugging Face',
    keyEnv: 'HF_TOKEN',
    address: 'https://router.huggingface.co/v1',
    sendEffort: false,
    defaults: tm('deepseek-ai/DeepSeek-V4.1-Flash:fastest', '', ''),
    keyUrl: 'https://huggingface.co/settings/tokens'
  }),
  // https://docs.api.nvidia.com/nim/reference/llm-apis, checked 2026-12-05
  nvidia: hosted({
    id: 'nvidia',
    name: 'NVIDIA',
    keyEnv: 'NVIDIA_API_KEY',
    address: 'https://integrate.api.nvidia.com/v1',
    sendEffort: false,
    defaults: tm(
      'meta/llama-3.3-70b-instruct',
      'openai/gpt-oss-120b',
      'deepseek-ai/deepseek-v4-pro'
    ),
    keyUrl: 'https://build.nvidia.com'
  }),
  // https://vercel.com/docs/ai-gateway/openai-compat, checked 2026-12-05
  vercel: hosted({
    id: 'vercel',
    name: 'Vercel AI Gateway',
    keyEnv: 'AI_GATEWAY_API_KEY',
    address: 'https://ai-gateway.vercel.sh/v1',
    sendEffort: true,
    defaults: tm('', '', 'anthropic/claude-opus-5'),
    keyUrl: 'https://vercel.com/ai-gateway'
  }),
  // https://platform.claude.com/docs/en/api/openai-sdk, checked 2026-12-05
  'claude-key': {
    id: 'claude-key',
    name: null,
    kind: 'sdk',
    group: 'provider',
    billing: 'tokens',
    key: 'required',
    keyEnv: 'ANTHROPIC_API_KEY',
    address: null,
    addressEditable: false,
    addressHost: null,
    sendEffort: false,
    local: false,
    defaults: tm('', '', ''),
    keyUrl: 'https://platform.claude.com/keys/api-keys'
  },
  // https://docs.ollama.com/api/openai-compatibility, checked 2026-12-05
  local: {
    id: 'local',
    name: null,
    kind: 'compatible',
    group: 'provider',
    billing: 'free',
    key: 'none',
    keyEnv: null,
    address: 'http://localhost:11434/v1',
    addressEditable: true,
    addressHost: null,
    sendEffort: false,
    local: true,
    defaults: tm('', '', ''),
    keyUrl: null
  },
  custom: {
    id: 'custom',
    name: null,
    kind: 'compatible',
    group: 'provider',
    billing: 'unknown',
    key: 'optional',
    keyEnv: null,
    address: '',
    addressEditable: true,
    addressHost: null,
    sendEffort: false,
    local: false,
    defaults: tm('', '', ''),
    keyUrl: null
  }
}

/** The Add list, in the spec's order. */
export const ADD_ORDER: readonly ProviderId[] = [
  'openai',
  'gemini',
  'openrouter',
  'deepseek',
  'xai',
  'mistral',
  'groq',
  'together',
  'fireworks',
  'cerebras',
  'moonshot',
  'zai',
  'qwen',
  'minimax',
  'huggingface',
  'nvidia',
  'vercel',
  'claude-key',
  'local',
  'custom'
]

export const PROVIDER_IDS: readonly ProviderId[] = ['claude-sub', 'chatgpt-sub', ...ADD_ORDER]

export const isProviderId = (v: unknown): v is ProviderId =>
  typeof v === 'string' && (PROVIDER_IDS as readonly string[]).includes(v)

/** Locale keys cannot hold a hyphen. */
export const localeId = (id: ProviderId): string => id.replace(/-/g, '_')
