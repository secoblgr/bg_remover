import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0";

const QUALITY_MODEL_ID = "onnx-community/BEN2-ONNX";
let segmenter = null;
let loadingPromise = null;

env.allowRemoteModels = true;

self.onmessage = async event => {
    const { id, action, payload } = event.data;

    try {
        if (action === "init") {
            await ensureSegmenter(id);
            self.postMessage({ id, type: "ready" });
            return;
        }

        if (action === "process") {
            await ensureSegmenter(id);
            self.postMessage({ id, type: "progress", stage: "process", progress: 5 });
            const sourceBlob = await (await fetch(payload)).blob();
            const output = await segmenter(sourceBlob);
            self.postMessage({ id, type: "progress", stage: "process", progress: 94 });
            const pngBlob = await rawImageToPngBlob(output);
            const buffer = await pngBlob.arrayBuffer();
            self.postMessage({ id, type: "result", buffer, mimeType: "image/png" }, [buffer]);
            return;
        }

        throw new Error(`Bilinmeyen worker işlemi: ${action}`);
    } catch (error) {
        self.postMessage({ id, type: "error", error: normalizeError(error) });
    }
};

async function ensureSegmenter(id) {
    if (segmenter) {
        self.postMessage({ id, type: "progress", stage: "model", progress: 100 });
        return;
    }

    if (!loadingPromise) {
        loadingPromise = pipeline("background-removal", QUALITY_MODEL_ID, {
            dtype: "fp16",
            device: "wasm",
            progress_callback: data => reportProgress(id, data)
        }).then(model => {
            segmenter = model;
            self.postMessage({ id, type: "progress", stage: "model", progress: 100 });
            return model;
        }).catch(error => {
            loadingPromise = null;
            throw error;
        });
    }

    await loadingPromise;
}

function reportProgress(id, data) {
    if (!data) {
        return;
    }

    if (data.status === "progress" && Number.isFinite(data.progress)) {
        self.postMessage({
            id,
            type: "progress",
            stage: "model",
            progress: Math.max(3, Math.min(96, data.progress))
        });
        return;
    }

    if (data.status === "download" || data.status === "initiate") {
        self.postMessage({ id, type: "progress", stage: "model", progress: 8 });
        return;
    }

    if (data.status === "ready" || data.status === "done") {
        self.postMessage({ id, type: "progress", stage: "model", progress: 96 });
    }
}

async function rawImageToPngBlob(rawImage) {
    if (rawImage && typeof rawImage.toBlob === "function") {
        try {
            return await rawImage.toBlob("image/png", 1);
        } catch {
            return rawImageDataToBlob(rawImage);
        }
    }

    return rawImageDataToBlob(rawImage);
}

async function rawImageDataToBlob(rawImage) {
    if (!rawImage?.data || !rawImage.width || !rawImage.height) {
        throw new Error("BEN2 Base beklenen PNG çıktısını üretemedi.");
    }

    const canvas = new OffscreenCanvas(rawImage.width, rawImage.height);
    const context = canvas.getContext("2d");
    const rgba = new Uint8ClampedArray(rawImage.width * rawImage.height * 4);

    for (let pixel = 0; pixel < rawImage.width * rawImage.height; pixel++) {
        const source = pixel * rawImage.channels;
        const target = pixel * 4;

        if (rawImage.channels === 4) {
            rgba[target] = rawImage.data[source];
            rgba[target + 1] = rawImage.data[source + 1];
            rgba[target + 2] = rawImage.data[source + 2];
            rgba[target + 3] = rawImage.data[source + 3];
        } else if (rawImage.channels === 3) {
            rgba[target] = rawImage.data[source];
            rgba[target + 1] = rawImage.data[source + 1];
            rgba[target + 2] = rawImage.data[source + 2];
            rgba[target + 3] = 255;
        } else if (rawImage.channels === 1) {
            rgba[target] = rawImage.data[source];
            rgba[target + 1] = rawImage.data[source];
            rgba[target + 2] = rawImage.data[source];
            rgba[target + 3] = 255;
        }
    }

    context.putImageData(new ImageData(rgba, rawImage.width, rawImage.height), 0, 0);
    return await canvas.convertToBlob({ type: "image/png", quality: 1 });
}

function normalizeError(error) {
    const message = error?.message ?? String(error);

    if (/out of memory|memory|allocation|bad_alloc|buffer/i.test(message)) {
        return "BEN2 Base modeli bu görsel için tarayıcı belleğini aştı. Görseli küçültüp tekrar deneyin.";
    }

    if (/gated|401|403|access|authorization|authorized|token/i.test(message)) {
        return "BEN2 Base modeli indirilemedi. Hugging Face/CDN erişimini kontrol edin.";
    }

    return `BEN2 Base modeli çalıştırılamadı: ${message}`;
}
