// The on-device model runs in this Web Worker, so the page stays responsive while it loads and answers.
// Bundled on its own by Vite and loaded only after the user turned "Answer on this device" on.
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event: MessageEvent) => handler.onmessage(event);
