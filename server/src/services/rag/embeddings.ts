// Ембеддинги: локальна модель multilingual-e5-small (384 виміри), працює на CPU через ONNX Runtime.
// RAG працює без API-ключа і з будь-яким провайдером, модель розуміє українську.
// Модель e5 вимагає префікси: "passage: " для документів і "query: " для запитів.
import { env, type FeatureExtractionPipeline, pipeline } from '@huggingface/transformers';
import { config } from '../../config.ts';

const MODEL = 'Xenova/multilingual-e5-small';
const BATCH_SIZE = 32;

env.cacheDir = config.modelsDir;
let extractor: Promise<FeatureExtractionPipeline> | undefined;
// модель (~130 МБ) завантажується при першому використанні, а не під час старту сервера
// якщо завантаження впало (мережа), кеш скидається — наступний файл спробує ще раз
const model = () =>
  (extractor ??= pipeline('feature-extraction', MODEL, { dtype: 'q8' }).catch((e) => {
    extractor = undefined;
    throw e;
  }));

async function embed(texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = await (await model())(texts.slice(i, i + BATCH_SIZE), { pooling: 'mean', normalize: true });
    vectors.push(...(batch.tolist() as number[][]));
  }
  return vectors;
}

export const embedPassages = (passages: string[]) => embed(passages.map((p) => `passage: ${p}`));

export async function embedQuery(query: string): Promise<number[]> {
  const [vector] = await embed([`query: ${query}`]);
  return vector;
}
