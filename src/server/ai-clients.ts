import { GoogleGenAI } from '@google/genai';

export const ai = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const audioAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const liveAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export type EngineProvider = 'gemini' | 'nvidia' | 'groq' | 'openrouter';

export interface ProviderKeys {
  nvidia?: string;
  groq?: string;
  openrouter?: string;
}

export interface InferenceRequest {
  engine: EngineProvider;
  modelName: string;
  systemInstruction: string;
  prompt: string;
  useGoogleSearch?: boolean;
  jsonSchema?: Record<string, unknown>;
  providerKeys?: ProviderKeys;
}

export interface InferenceResponse {
  text: string;
  providerUsed: string;
  modelUsed: string;
  sources: Array<{ url: string; title?: string }>;
}

const PROVIDER_ENDPOINTS: Record<'nvidia' | 'groq' | 'openrouter', string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

const DEFAULT_MODELS: Record<EngineProvider, string> = {
  gemini: 'gemini-4-hydrogen',
  nvidia: 'meta/llama-3.3-70b-instruct',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'openai/gpt-4o-mini',
};

function sanitizeGeminiModel(model: string): string {
  const allowed = new Set(['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  return allowed.has(model) ? model : 'gemini-4-hydrogen';
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage = 'انتهت مهلة الاستجابة من مزود الذكاء الاصطناعي.',
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runEmployeeInference(
  req: InferenceRequest,
): Promise<InferenceResponse> {
  const engine = req.engine || 'gemini';

  if (engine === 'gemini') {
    const model = sanitizeGeminiModel(req.modelName || DEFAULT_MODELS.gemini);
    const tools = req.useGoogleSearch ? [{ type: 'google_search' as const }] : undefined;

    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        input: req.prompt,
        system_instruction: req.systemInstruction,
        ...(tools ? { tools } : {}),
        ...(req.jsonSchema
          ? {
              response_format: {
                type: 'text' as const,
                mime_type: 'application/json',
                schema: req.jsonSchema,
              },
            }
          : {}),
        store: false,
      }),
      20000,
      'استغرق محرك Gemini وقتاً أطول من المتوقع في هذه المهمة.',
    );

    const sources: Array<{ url: string; title?: string }> = [];
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    return {
      text: interaction.output_text?.trim() || '',
      providerUsed: 'gemini',
      modelUsed: model,
      sources,
    };
  }

  // External OpenAI-compatible providers: NVIDIA, Groq, OpenRouter
  const envKeyMap: Record<'nvidia' | 'groq' | 'openrouter', string | undefined> = {
    nvidia: req.providerKeys?.nvidia || process.env['NVIDIA_API_KEY'],
    groq: req.providerKeys?.groq || process.env['GROQ_API_KEY'],
    openrouter: req.providerKeys?.openrouter || process.env['OPENROUTER_API_KEY'],
  };

  const apiKey = envKeyMap[engine]?.trim();
  if (!apiKey) {
    throw new Error(
      `MISSING_PROVIDER_KEY:${engine}:مفتاح API الخاص بمحرك ${engine.toUpperCase()} غير مضبوط حالياً.`,
    );
  }

  const endpoint = PROVIDER_ENDPOINTS[engine];
  const model = req.modelName?.trim() || DEFAULT_MODELS[engine];

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  if (engine === 'openrouter') {
    headers['HTTP-Referer'] = process.env['APP_URL'] || 'https://callsync.app';
    headers['X-Title'] = 'CalSync';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(18000),
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: req.systemInstruction },
        { role: 'user', content: req.prompt },
      ],
      ...(req.jsonSchema ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(
      `تعذر الاتصال بمحرك ${engine.toUpperCase()} (${res.status}): ${errBody.slice(0, 180)}`,
    );
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim() || '';

  return {
    text: content,
    providerUsed: engine,
    modelUsed: model,
    sources: [],
  };
}

export async function runFastClassifier<T>(
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>,
): Promise<T> {
  const interaction = await withTimeout(
    ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    }),
    7000,
    'انتهت مهلة تصنيف الأمر السريع.',
  );

  const raw = interaction.output_text?.trim() || '{}';
  return JSON.parse(raw) as T;
}

export async function embedText(text: string): Promise<number[] | null> {
  try {
    const result = await withTimeout(
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text.slice(0, 3000),
      }),
      3500,
      'Embedding timeout',
    );
    const values = result.embeddings?.[0]?.values;
    return Array.isArray(values) ? values : null;
  } catch (err) {
    console.warn('Embedding generation skipped:', err instanceof Error ? err.message : err);
    return null;
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function synthesizeSpeech(
  text: string,
  voiceName = 'Kore',
  style = 'Warm, natural Egyptian Arabic office colleague',
): Promise<{ audioBase64: string; mimeType: string }> {
  const interaction = await withTimeout(
    audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: text.slice(0, 1200),
          annotations: [
            {
              type: 'speech_metadata',
              style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'ar-EG',
            voice: voiceName,
          },
        ],
      },
      store: false,
    }),
    9000,
    'انتهت مهلة توليد الصوت.',
  );

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('لم يتم توليد الصوت من محرك TTS.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

export async function synthesizeDialogue(
  lines: Array<{ speaker: string; voice: string; text: string; style?: string }>,
): Promise<{ audioBase64: string; mimeType: string } | null> {
  if (!lines.length) return null;
  const uniqueSpeakers = Array.from(
    new Map(lines.map((l) => [l.speaker, { speaker: l.speaker, voice: l.voice }])).values(),
  ).slice(0, 2);

  if (uniqueSpeakers.length < 2) {
    return synthesizeSpeech(lines.map((l) => l.text).join(' '), lines[0].voice);
  }

  const interaction = await withTimeout(
    audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: lines.map((line) => ({
        type: 'text' as const,
        text: `${line.speaker}: ${line.text}`,
        annotations: [
          {
            type: 'speech_metadata' as const,
            speaker: line.speaker,
            style: line.style || 'Natural Egyptian Arabic workplace conversation',
          },
        ],
      })),
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: {
          speakers: uniqueSpeakers,
        },
      },
      store: false,
    }),
    9000,
    'انتهت مهلة توليد حوار المكالمة الصوتي.',
  );

  const audio = interaction.output_audio;
  if (!audio?.data) return null;
  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

export async function transcribeAudio(
  base64Audio: string,
  mimeType: string,
): Promise<string> {
  const interaction = await withTimeout(
    audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: base64Audio,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe this audio accurately in its spoken language (Arabic or English). Return only the transcript.',
        },
      ],
      store: false,
    }),
    9000,
    'انتهت مهلة تحويل الصوت إلى نص.',
  );
  return interaction.output_text?.trim() || '';
}
