let initialized;
const ready = new Promise(resolve => { initialized = resolve; });
var Module = {
  locateFile: name => new URL("vendor/" + name, self.location.href).href,
  onRuntimeInitialized: initialized
};
importScripts("vendor/bergamot-translator-worker.js");

async function memory(name, alignment) {
  const response = await fetch("vendor/" + name);
  if (!response.ok) throw new Error("Ошибка загрузки " + name);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const block = new Module.AlignedMemory(bytes.length, alignment);
  block.getByteArrayView().set(bytes);
  return block;
}

async function loadEngine() {
  await ready;
  const [weights, lexicon, vocabulary] = await Promise.all([
    memory("model.enru.intgemm.alphas.bin", 256),
    memory("lex.50.50.enru.s2t.bin", 64),
    memory("vocab.enru.spm", 64)
  ]);
  const vocabs = new Module.AlignedMemoryList();
  vocabs.push_back(vocabulary);
  const config = [
    "beam-size: 1", "normalize: 1.0", "word-penalty: 0", "max-length-break: 128",
    "mini-batch-words: 1024", "workspace: 128", "max-length-factor: 2.0",
    "skip-cost: true", "cpu-threads: 0", "quiet: true", "quiet-translation: true",
    "gemm-precision: int8shiftAll"
  ].join("\n");
  const model = new Module.TranslationModel(config, weights, lexicon, vocabs, null);
  return {model, service: new Module.BlockingService({cacheSize: 0})};
}
let engine;
self.onmessage = async ({data: {id, texts}}) => {
  try {
    const {service, model} = await (engine ??= loadEngine());
    const input = new Module.VectorString();
    const options = new Module.VectorResponseOptions();
    let output;
    try {
      for (const text of texts) {
        input.push_back(text);
        options.push_back({qualityScores: false, alignment: false, html: false});
      }
      output = service.translate(model, input, options);
      const results = texts.map((_, i) => {
        const response = output.get(i);
        try { return response.getTranslatedText(); } finally { response.delete(); }
      });
      self.postMessage({id, results});
    } finally {
      output?.delete();
      input.delete();
      options.delete();
    }
  } catch (error) {
    self.postMessage({id, error: String(error)});
  }
};
