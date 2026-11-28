let worker;
let nextId = 0;
const requests = new Map();

browser.runtime.onMessage.addListener(({texts}, sender) => {
  if (!sender.tab || !Array.isArray(texts) || !texts.length || texts.length > 32 ||
      !texts.every(text => typeof text === "string")) return;
  if (!worker) {
    worker = new Worker(browser.runtime.getURL("worker.js"));
    worker.onmessage = ({data}) => {
      const request = requests.get(data.id);
      requests.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data.results);
    };
    worker.onerror = event => {
      for (const request of requests.values()) request.reject(new Error(event.message));
      requests.clear();
      worker.terminate();
      worker = null;
    };
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    requests.set(id, {resolve, reject});
    worker.postMessage({id, texts});
  });
});
