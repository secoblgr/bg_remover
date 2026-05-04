let modelReady = false;
let loadingPromise = null;
let qualityWorker = null;
let qualityWorkerReady = false;
let qualityInitPromise = null;
let qualityRequestId = 0;
const qualityRequests = new Map();

function notify(dotNetRef, jobId, progress, stage) {
    if (!dotNetRef || !jobId) {
        return;
    }

    dotNetRef.invokeMethodAsync("ReportProgress", jobId, Math.max(0, Math.min(100, Math.round(progress))), stage)
        .catch(() => {});
}

async function ensureImgly() {
    if (window.imglyReady && typeof window.imglyReady.then === "function") {
        try {
            await window.imglyReady;
        } catch (error) {
            throw new Error(`IMG.LY modulu yuklenemedi: ${error?.message ?? error}`);
        }
    }

    if (window.imglyLoadError) {
        throw new Error(`IMG.LY modulu yuklenemedi: ${window.imglyLoadError?.message ?? window.imglyLoadError}`);
    }

    if (typeof window.imglyRemoveBackground !== "function") {
        throw new Error("IMG.LY arka plan temizleme kutuphanesi yuklenemedi. CDN erisimini ve tarayici konsolundaki module hatalarini kontrol edin.");
    }
}

function createConfig(dotNetRef, jobId, stage) {
    return {
        model: "medium",
        output: {
            format: "image/png",
            quality: 1,
            type: "foreground"
        },
        progress: (_, current, total) => {
            const percent = total ? (current / total) * 100 : 50;
            notify(dotNetRef, jobId, percent, stage);
        }
    };
}

export async function initModel(dotNetRef, jobId) {
    await ensureImgly();

    if (modelReady) {
        notify(dotNetRef, jobId, 100, "model");
        return;
    }

    if (!loadingPromise) {
        loadingPromise = (async () => {
            notify(dotNetRef, jobId, 5, "model");
            if (typeof window.imglyPreloadBackgroundRemoval === "function") {
                await window.imglyPreloadBackgroundRemoval(createConfig(dotNetRef, jobId, "model"));
            } else {
                const warmupSvg = "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='white'/><circle cx='32' cy='32' r='18' fill='black'/></svg>";
                const warmupBlob = new Blob([warmupSvg], { type: "image/svg+xml" });
                await window.imglyRemoveBackground(warmupBlob, createConfig(dotNetRef, jobId, "model"));
            }

            modelReady = true;
            notify(dotNetRef, jobId, 100, "model");
        })();
    }

    await loadingPromise;
}

export async function initRmbg2Model(dotNetRef, jobId) {
    if (qualityWorkerReady) {
        notify(dotNetRef, jobId, 100, "model");
        return;
    }

    if (!qualityInitPromise) {
        qualityInitPromise = (async () => {
            notify(dotNetRef, jobId, 2, "model");
            await sendQualityWorkerRequest("init", null, dotNetRef, jobId);
            qualityWorkerReady = true;
            notify(dotNetRef, jobId, 100, "model");
        })();
    }

    await qualityInitPromise;
}

export async function removeBackground(base64ImageData, dotNetRef, jobId) {
    await ensureImgly();
    await initModel(dotNetRef, jobId);
    notify(dotNetRef, jobId, 1, "process");

    const sourceBlob = await (await fetch(base64ImageData)).blob();
    const resultBlob = await window.imglyRemoveBackground(sourceBlob, createConfig(dotNetRef, jobId, "process"));

    const dataUrl = await blobToDataUrl(resultBlob);
    notify(dotNetRef, jobId, 100, "process");
    return dataUrl;
}

export async function removeBackgroundRmbg2(base64ImageData, dotNetRef, jobId) {
    await initRmbg2Model(dotNetRef, jobId);
    notify(dotNetRef, jobId, 1, "process");

    try {
        const result = await sendQualityWorkerRequest("process", base64ImageData, dotNetRef, jobId);
        const outputBlob = new Blob([result.buffer], { type: result.mimeType || "image/png" });
        const dataUrl = await blobToDataUrl(outputBlob);
        notify(dotNetRef, jobId, 100, "process");
        return dataUrl;
    } catch (error) {
        throw new Error(createRmbg2ErrorMessage(error, false));
    }
}

function ensureQualityWorker() {
    if (!qualityWorker) {
        qualityWorker = new Worker(new URL("./bgWorker.js", import.meta.url), { type: "module" });
        qualityWorker.onmessage = event => handleQualityWorkerMessage(event.data);
        qualityWorker.onerror = event => rejectAllQualityWorkerRequests(event.message || "BEN2 worker hatası.");
    }

    return qualityWorker;
}

function sendQualityWorkerRequest(action, payload, dotNetRef, jobId) {
    const worker = ensureQualityWorker();
    const id = ++qualityRequestId;

    return new Promise((resolve, reject) => {
        qualityRequests.set(id, { resolve, reject, dotNetRef, jobId });
        worker.postMessage({ id, action, payload });
    });
}

function handleQualityWorkerMessage(message) {
    const request = qualityRequests.get(message.id);
    if (!request) {
        return;
    }

    if (message.type === "progress") {
        notify(request.dotNetRef, request.jobId, message.progress, message.stage);
        return;
    }

    qualityRequests.delete(message.id);

    if (message.type === "result") {
        request.resolve(message);
        return;
    }

    if (message.type === "ready") {
        request.resolve(true);
        return;
    }

    request.reject(new Error(message.error || "BEN2 worker bilinmeyen hata döndürdü."));
}

function rejectAllQualityWorkerRequests(error) {
    for (const [id, request] of qualityRequests) {
        request.reject(new Error(error));
        qualityRequests.delete(id);
    }
}

function createRmbg2ErrorMessage(error, usedWebGpu) {
    const message = error?.message ?? String(error);

    if (/gated|401|403|access|authorization|authorized|token/i.test(message)) {
        return "BEN2 Base modeli indirilemedi. Tarayıcı ağ engeli, Hugging Face erişimi veya model CDN bağlantısını kontrol edin.";
    }

    if (/out of memory|memory|allocation|buffer/i.test(message)) {
        return `BEN2 Base modeli bu tarayıcıda yeterli bellek bulamadı. ${usedWebGpu ? "WebGPU açık olsa da model bu görsel için ağır geldi." : "Daha küçük görsel veya daha güçlü tarayıcı/cihaz ile tekrar deneyin."}`;
    }

    if (/webgpu|adapter|device/i.test(message)) {
        return "BEN2 Base modeli tarayıcı çalışma ortamında başlatılamadı.";
    }

    return `BEN2 Base modeli çalıştırılamadı: ${message}`;
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}
