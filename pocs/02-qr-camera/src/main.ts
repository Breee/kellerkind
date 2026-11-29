import {
  prepareZXingModule,
  readBarcodes,
  ZXING_WASM_SHA256,
} from "zxing-wasm/reader";

declare global {
  interface Window {
    __poc?: {
      ready: Promise<unknown>;
      clear: () => void;
      result: () => string | null;
      wasmUrl: string;
    };
  }
}

const resultEl = document.querySelector<HTMLElement>("#result")!;
const statusEl = document.querySelector<HTMLElement>("#status")!;
const manualEl = document.querySelector<HTMLInputElement>("#manual")!;
const clearEl = document.querySelector<HTMLButtonElement>("#clear")!;
const pauseEl = document.querySelector<HTMLButtonElement>("#pause")!;
const video = document.querySelector<HTMLVideoElement>("#camera")!;

// The .wasm is copied from node_modules into public/ by scripts/copy-wasm.mjs.
// locateFile must be overridden: zxing-wasm otherwise fetches from jsDelivr.
const wasmUrl = new URL("zxing_reader.wasm", document.baseURI).href;
const ready: Promise<unknown> = Promise.resolve(
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? wasmUrl : prefix + path,
    },
    fireImmediately: true,
  }),
);

let paused = false;
clearEl.addEventListener("click", () => {
  resultEl.textContent = "—";
  statusEl.textContent = "result cleared";
});
pauseEl.addEventListener("click", () => {
  paused = !paused;
  pauseEl.textContent = paused ? "Resume camera decode" : "Pause camera decode";
  statusEl.textContent = paused ? "camera decode paused" : "camera decode resumed";
});
manualEl.addEventListener("change", () => {
  resultEl.textContent = manualEl.value;
  statusEl.textContent = "manual fallback input";
});
manualEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    resultEl.textContent = manualEl.value;
    statusEl.textContent = "manual fallback input";
  }
});

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

async function startCamera(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment" },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  statusEl.textContent = "camera running, decoding…";
}

async function decodeLoop(): Promise<void> {
  for (;;) {
    if (
      !paused &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0
    ) {
      try {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hits = await readBarcodes(frame, {
          formats: ["QRCode"],
          tryHarder: true,
          tryDenoise: true,
          maxNumberOfSymbols: 1,
        });
        if (hits.length > 0) {
          resultEl.textContent = hits[0].text;
          statusEl.textContent = `decoded ${hits[0].format} from ${canvas.width}x${canvas.height} camera frame`;
        }
      } catch (error) {
        statusEl.textContent = `decode error: ${String(error)}`;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

window.__poc = {
  ready,
  clear: () => {
    resultEl.textContent = "—";
  },
  result: () => resultEl.textContent,
  wasmUrl,
};

console.log(`ZXING_WASM_SHA256 (from package): ${ZXING_WASM_SHA256}`);
console.log(`local wasm URL: ${wasmUrl}`);

ready.then(async () => {
  try {
    await startCamera();
    void decodeLoop();
  } catch (error) {
    statusEl.textContent = `camera error: ${String(error)}`;
    console.error(error);
  }
});
