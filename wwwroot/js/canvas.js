class CanvasManager {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.width = 1500;
        this.height = 1500;
        this.objects = [];
        this.selectedId = null;
        this.dragState = null;
        this.history = [];
        this.handleSize = 14;
        this.minSize = 20;
        this.deviceScale = 1;

        this.canvas.tabIndex = 0;
        this.bindEvents();
        this.render();
    }

    bindEvents() {
        this.canvas.addEventListener("mousedown", event => this.pointerDown(event));
        window.addEventListener("mousemove", event => this.pointerMove(event));
        window.addEventListener("mouseup", () => this.pointerUp());
        this.canvas.addEventListener("dblclick", event => this.doubleClick(event));
        this.canvas.addEventListener("keydown", event => this.keyDown(event));
    }

    addImage(base64Png, x, y) {
        const image = new Image();
        image.onload = () => {
            this.pushHistory();
            const maxSize = 680;
            const ratio = Math.min(1, maxSize / image.width, maxSize / image.height);
            const width = Math.max(this.minSize, image.width * ratio);
            const height = Math.max(this.minSize, image.height * ratio);
            const object = {
                id: crypto.randomUUID(),
                image,
                src: base64Png,
                x: this.clamp(x, 0, this.width - width),
                y: this.clamp(y, 0, this.height - height),
                width,
                height
            };

            this.objects.push(object);
            this.selectedId = object.id;
            this.render();
            this.canvas.focus();
        };
        image.src = base64Png;
    }

    pointerDown(event) {
        const point = this.getPoint(event);
        const selected = this.selectedObject();
        const handle = selected ? this.hitHandle(selected, point) : null;

        if (selected && handle) {
            this.pushHistory();
            this.dragState = {
                type: "resize",
                handle,
                startPoint: point,
                objectStart: { ...selected },
                freeScale: event.shiftKey
            };
            this.canvas.focus();
            return;
        }

        const hit = this.hitObject(point);
        if (hit) {
            if (this.selectedId !== hit.id) {
                this.selectedId = hit.id;
                this.render();
            }

            this.pushHistory();
            this.dragState = {
                type: "move",
                objectId: hit.id,
                offsetX: point.x - hit.x,
                offsetY: point.y - hit.y
            };
        } else {
            this.selectedId = null;
            this.render();
        }

        this.canvas.focus();
    }

    pointerMove(event) {
        if (!this.dragState) {
            this.updateCursor(this.getPoint(event));
            return;
        }

        const point = this.getPoint(event);
        const object = this.selectedObject();
        if (!object) {
            return;
        }

        if (this.dragState.type === "move") {
            object.x = this.clamp(point.x - this.dragState.offsetX, 0, this.width - object.width);
            object.y = this.clamp(point.y - this.dragState.offsetY, 0, this.height - object.height);
        }

        if (this.dragState.type === "resize") {
            this.resizeObject(object, point, event.shiftKey || this.dragState.freeScale);
        }

        this.render();
    }

    pointerUp() {
        this.dragState = null;
        this.canvas.style.cursor = "default";
    }

    doubleClick(event) {
        const hit = this.hitObject(this.getPoint(event));
        if (!hit) {
            return;
        }

        this.selectedId = hit.id;
        this.bringForward();
        this.render();
    }

    keyDown(event) {
        if (event.key === "Delete" || event.key === "Backspace") {
            this.deleteSelected();
            event.preventDefault();
        }

        if (event.ctrlKey && event.key.toLowerCase() === "z") {
            this.undo();
            event.preventDefault();
        }
    }

    resizeObject(object, point, freeScale) {
        const start = this.dragState.objectStart;
        let left = start.x;
        let top = start.y;
        let right = start.x + start.width;
        let bottom = start.y + start.height;
        const handle = this.dragState.handle;

        if (handle.includes("w")) {
            left = this.clamp(point.x, 0, right - this.minSize);
        }
        if (handle.includes("e")) {
            right = this.clamp(point.x, left + this.minSize, this.width);
        }
        if (handle.includes("n")) {
            top = this.clamp(point.y, 0, bottom - this.minSize);
        }
        if (handle.includes("s")) {
            bottom = this.clamp(point.y, top + this.minSize, this.height);
        }

        let newWidth = right - left;
        let newHeight = bottom - top;
        const isCorner = handle.length === 2;

        if (isCorner && !freeScale) {
            const aspect = start.width / start.height;
            if (newWidth / newHeight > aspect) {
                newWidth = newHeight * aspect;
            } else {
                newHeight = newWidth / aspect;
            }

            if (handle.includes("w")) {
                left = start.x + start.width - newWidth;
            } else {
                right = left + newWidth;
            }

            if (handle.includes("n")) {
                top = start.y + start.height - newHeight;
            } else {
                bottom = top + newHeight;
            }
        }

        object.x = this.clamp(left, 0, this.width - newWidth);
        object.y = this.clamp(top, 0, this.height - newHeight);
        object.width = this.clamp(newWidth, this.minSize, this.width - object.x);
        object.height = this.clamp(newHeight, this.minSize, this.height - object.y);
    }

    selectedObject() {
        return this.objects.find(object => object.id === this.selectedId) ?? null;
    }

    hitObject(point) {
        for (let index = this.objects.length - 1; index >= 0; index--) {
            const object = this.objects[index];
            if (point.x >= object.x && point.x <= object.x + object.width && point.y >= object.y && point.y <= object.y + object.height) {
                return object;
            }
        }

        return null;
    }

    hitHandle(object, point) {
        return this.handles(object).find(handle => (
            point.x >= handle.x - this.handleSize / 2 &&
            point.x <= handle.x + this.handleSize / 2 &&
            point.y >= handle.y - this.handleSize / 2 &&
            point.y <= handle.y + this.handleSize / 2
        ))?.name ?? null;
    }

    handles(object) {
        const midX = object.x + object.width / 2;
        const midY = object.y + object.height / 2;
        const right = object.x + object.width;
        const bottom = object.y + object.height;
        return [
            { name: "nw", x: object.x, y: object.y },
            { name: "n", x: midX, y: object.y },
            { name: "ne", x: right, y: object.y },
            { name: "e", x: right, y: midY },
            { name: "se", x: right, y: bottom },
            { name: "s", x: midX, y: bottom },
            { name: "sw", x: object.x, y: bottom },
            { name: "w", x: object.x, y: midY }
        ];
    }

    bringForward() {
        const index = this.objects.findIndex(object => object.id === this.selectedId);
        if (index >= 0 && index < this.objects.length - 1) {
            this.pushHistory();
            const [object] = this.objects.splice(index, 1);
            this.objects.splice(index + 1, 0, object);
            this.render();
        }
    }

    sendBackward() {
        const index = this.objects.findIndex(object => object.id === this.selectedId);
        if (index > 0) {
            this.pushHistory();
            const [object] = this.objects.splice(index, 1);
            this.objects.splice(index - 1, 0, object);
            this.render();
        }
    }

    deleteSelected() {
        if (!this.selectedId) {
            return;
        }

        this.pushHistory();
        this.objects = this.objects.filter(object => object.id !== this.selectedId);
        this.selectedId = null;
        this.render();
    }

    clear() {
        this.pushHistory();
        this.objects = [];
        this.selectedId = null;
        this.render();
    }

    undo() {
        const previous = this.history.pop();
        if (!previous) {
            return;
        }

        this.objects = previous.map(object => ({ ...object, image: this.restoreImage(object.src) }));
        this.selectedId = null;
        this.renderWhenImagesReady();
    }

    pushHistory() {
        this.history.push(this.objects.map(object => ({
            id: object.id,
            src: object.src,
            x: object.x,
            y: object.y,
            width: object.width,
            height: object.height
        })));

        if (this.history.length > 10) {
            this.history.shift();
        }
    }

    restoreImage(src) {
        const image = new Image();
        image.src = src;
        return image;
    }

    renderWhenImagesReady() {
        const pending = this.objects
            .map(object => object.image)
            .filter(image => !image.complete);

        if (pending.length === 0) {
            this.render();
            return;
        }

        let loaded = 0;
        pending.forEach(image => {
            image.onload = () => {
                loaded += 1;
                if (loaded === pending.length) {
                    this.render();
                }
            };
        });
    }

    export(backgroundMode) {
        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = this.width;
        exportCanvas.height = this.height;
        const exportCtx = exportCanvas.getContext("2d");

        if (backgroundMode === "white") {
            exportCtx.fillStyle = "#ffffff";
            exportCtx.fillRect(0, 0, this.width, this.height);
        }

        if (backgroundMode === "light") {
            exportCtx.fillStyle = "#f3f4f6";
            exportCtx.fillRect(0, 0, this.width, this.height);
        }

        this.drawObjects(exportCtx);
        this.download(exportCanvas.toDataURL("image/png"), "canvas-1500x1500.png");
    }

    render() {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.drawGrid();
        this.drawObjects(this.ctx);
        this.drawSelection();
    }

    drawObjects(ctx) {
        for (const object of this.objects) {
            ctx.drawImage(object.image, object.x, object.y, object.width, object.height);
        }
    }

    drawSelection() {
        const object = this.selectedObject();
        if (!object) {
            return;
        }

        this.ctx.save();
        this.ctx.strokeStyle = "#0d6efd";
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([10, 6]);
        this.ctx.strokeRect(object.x, object.y, object.width, object.height);
        this.ctx.setLineDash([]);
        this.ctx.fillStyle = "#ffffff";
        this.ctx.strokeStyle = "#0d6efd";
        this.ctx.lineWidth = 2;

        for (const handle of this.handles(object)) {
            this.ctx.fillRect(handle.x - this.handleSize / 2, handle.y - this.handleSize / 2, this.handleSize, this.handleSize);
            this.ctx.strokeRect(handle.x - this.handleSize / 2, handle.y - this.handleSize / 2, this.handleSize, this.handleSize);
        }

        this.ctx.restore();
    }

    drawGrid() {
        const size = 30;
        this.ctx.save();
        this.ctx.fillStyle = "#ffffff";
        this.ctx.fillRect(0, 0, this.width, this.height);
        for (let y = 0; y < this.height; y += size) {
            for (let x = 0; x < this.width; x += size) {
                this.ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? "#f5f6f8" : "#e9ecef";
                this.ctx.fillRect(x, y, size, size);
            }
        }
        this.ctx.restore();
    }

    updateCursor(point) {
        const selected = this.selectedObject();
        if (selected && this.hitHandle(selected, point)) {
            this.canvas.style.cursor = "nwse-resize";
            return;
        }

        this.canvas.style.cursor = this.hitObject(point) ? "move" : "default";
    }

    getPoint(event) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: (event.clientX - rect.left) * (this.canvas.width / rect.width),
            y: (event.clientY - rect.top) * (this.canvas.height / rect.height)
        };
    }

    clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    download(dataUrl, fileName) {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
    }
}

let manager = null;

export function initializeCanvas(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) {
        throw new Error("Canvas bulunamadi.");
    }

    manager = new CanvasManager(canvas);
}

export function addImage(base64Png, x, y) {
    manager?.addImage(base64Png, x, y);
}

export function bringForward() {
    manager?.bringForward();
}

export function sendBackward() {
    manager?.sendBackward();
}

export function deleteSelected() {
    manager?.deleteSelected();
}

export function clearCanvas() {
    manager?.clear();
}

export function exportCanvas(backgroundMode) {
    manager?.export(backgroundMode);
}
