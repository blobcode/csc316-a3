let width = window.innerWidth, height = window.innerHeight;
const N = 512;
let gridSize = Math.min(width, height) - 40, cellSize = gridSize / N;

const loccMapping = {
    "A": "General Works", "B": "Philosophy, Psychology, Religion", "C": "Auxiliary Sciences of History",
    "D": "World History", "E": "History of the Americas", "F": "History of the Americas (Local)",
    "G": "Geography, Anthropology, Recreation", "H": "Social Sciences", "J": "Political Science",
    "K": "Law", "L": "Education", "M": "Music", "N": "Fine Arts", "P": "Language and Literature",
    "Q": "Science", "R": "Medicine", "S": "Agriculture", "T": "Technology", "U": "Military Science",
    "V": "Naval Science", "Z": "Bibliography, Library Science", "Unknown": "Unclassified"
};

const colors = [
    "#4e79a7", "#f28e2c", "#e15759", "#76b7b2", "#59a14f", "#edc949", "#af7aa1", "#ff9da7", "#9c755f", "#bab0ab",
    "#7fc97f", "#beaed4", "#fdc086", "#ffff99", "#386cb0", "#f0027f", "#bf5b17", "#666666"
];
const catColors = {};
let colorCounter = 0;
const getColor = c => catColors[c] || (catColors[c] = colors[colorCounter++ % colors.length]);

const hexToRgb = h => [
    parseInt(h.substring(1, 3), 16) / 255,
    parseInt(h.substring(3, 5), 16) / 255,
    parseInt(h.substring(5, 7), 16) / 255
];

// hillbert
const rot = (s, x, y, rx, ry) => (ry === 0 ? (rx === 1 ? [s - 1 - y, s - 1 - x] : [y, x]) : [x, y]);
const d2xy = (n, d) => {
    let x = 0, y = 0, t = d;
    for (let s = 1; s < n; s *= 2) {
        let rx = 1 & (t >> 1), ry = 1 & (t ^ rx);
        const pos = rot(s, x, y, rx, ry);
        x = pos[0] + s * rx; y = pos[1] + s * ry;
        t >>= 2;
    }
    return [x, y];
};

const vizDiv = document.getElementById("viz");
vizDiv.style.position = "relative";

const loader = document.createElement("div");
loader.innerText = "Loading metadata...";
Object.assign(loader.style, {
    position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
    color: "#333", fontFamily: "sans-serif", fontSize: "16px", background: "rgba(255,255,255,0.9)",
    padding: "20px 30px", borderRadius: "8px", zIndex: "100", textAlign: "center", boxShadow: "0 4px 12px rgba(0,0,0,0.15)"
});
vizDiv.appendChild(loader);

const webglCanvas = document.createElement("canvas");
const overlayCanvas = document.createElement("canvas");
overlayCanvas.style.pointerEvents = "none";
[webglCanvas, overlayCanvas].forEach(c => {
    c.style.position = "absolute"; c.style.top = c.style.left = "0";
    vizDiv.appendChild(c);
});

const updateSizes = () => {
    const sizeStr = width + "px", heightStr = height + "px";
    [vizDiv, webglCanvas, overlayCanvas].forEach(el => { el.style.width = sizeStr; el.style.height = heightStr; });
    webglCanvas.width = overlayCanvas.width = width;
    webglCanvas.height = overlayCanvas.height = height;
};
updateSizes();

// webgl
const gl = webglCanvas.getContext("webgl2");
const overlayCtx = overlayCanvas.getContext("2d");

const vsSource = `#version 300 es
in vec2 a_quadVertex, a_gridPos;
in vec3 a_color;
in float a_visible;
out vec3 v_color;
out float v_visible;
out vec2 v_quadCoord;
uniform vec2 u_resolution, u_offset, u_pan;
uniform float u_cellSize, u_zoom;
void main() {
    vec2 pos = (u_offset + (a_gridPos * u_cellSize) + u_cellSize / 2.0 + a_quadVertex * u_cellSize) * u_zoom + u_pan;
    gl_Position = vec4((pos / u_resolution) * 2.0 - 1.0, 0.0, 1.0);
    gl_Position.y = -gl_Position.y;
    v_color = a_color;
    v_visible = a_visible;
    v_quadCoord = a_quadVertex + 0.5;
}`;

const fsSource = `#version 300 es
precision highp float;
in vec3 v_color;
in float v_visible;
in vec2 v_quadCoord;
out vec4 fragColor;
uniform float u_zoom, u_cellSize;
void main() {
    vec3 col = v_color;
    if (u_zoom > 5.0) {
        if (v_quadCoord.x < 0.15) col *= 0.8;
        float bw = 0.5 / (u_cellSize * u_zoom);
        if (v_quadCoord.x < bw || v_quadCoord.x > 1.0 - bw || v_quadCoord.y < bw || v_quadCoord.y > 1.0 - bw) col *= 0.9;
    }
    fragColor = vec4(col, v_visible);
}`;

const createShader = (t, s) => {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return sh;
};
const program = gl.createProgram();
gl.attachShader(program, createShader(gl.VERTEX_SHADER, vsSource));
gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fsSource));
gl.linkProgram(program);

const getLoc = (n, isU) => isU ? gl.getUniformLocation(program, n) : gl.getAttribLocation(program, n);
const locs = {
    quad: getLoc("a_quadVertex"), grid: getLoc("a_gridPos"), color: getLoc("a_color"), visible: getLoc("a_visible"),
    res: getLoc("u_resolution", 1), offset: getLoc("u_offset", 1), cellSize: getLoc("u_cellSize", 1),
    pan: getLoc("u_pan", 1), zoom: getLoc("u_zoom", 1)
};

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

const setupBuffer = (loc, size, divisor) => {
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    if (divisor) gl.vertexAttribDivisor(loc, divisor);
    return buf;
};

const quadBuf = setupBuffer(locs.quad, 2);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5]), gl.STATIC_DRAW);

const gridPosBuf = setupBuffer(locs.grid, 2, 1);
const colorBuf = setupBuffer(locs.color, 3, 1);
const visibleBuf = setupBuffer(locs.visible, 1, 1);

let data = [];
const gridIndex = new Int32Array(N * N).fill(-1);
let categories = [];
let transform = { x: 0, y: 0, k: 1.0 };
let hoveredBook = null, pinned = null;

const tooltipEl = document.querySelector(".tooltip");
tooltipEl.addEventListener("click", e => e.stopPropagation());

const updatePositions = () => {
    const xOffset = (width - gridSize) / 2, yOffset = (height - gridSize) / 2;
    data.forEach(d => {
        d.x = xOffset + d.gridPos[0] * cellSize + cellSize / 2;
        d.y = yOffset + d.gridPos[1] * cellSize + cellSize / 2;
    });
};

const computeCategories = () => {
    const map = {};
    data.forEach(d => {
        const cat = d.LoCC ? d.LoCC.substring(0, 1) : "Unknown";
        const info = map[cat] || (map[cat] = { sumX: 0, sumY: 0, count: 0, color: d.color, name: loccMapping[cat] || "Other" });
        info.sumX += d.x; info.sumY += d.y; info.count++;
    });
    categories = Object.entries(map).map(([key, v]) => ({
        centerX: v.sumX / v.count, centerY: v.sumY / v.count, color: v.color, fullName: v.name
    }));
};

const TEXT_ZOOM_THRESHOLD = 30;

function draw() {
    gl.clearColor(1.0, 1.0, 1.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    
    gl.useProgram(program); gl.bindVertexArray(vao);
    const xOffset = (width - gridSize) / 2, yOffset = (height - gridSize) / 2;
    gl.uniform2f(locs.res, width, height); gl.uniform2f(locs.offset, xOffset, yOffset);
    gl.uniform1f(locs.cellSize, cellSize); gl.uniform2f(locs.pan, transform.x, transform.y);
    gl.uniform1f(locs.zoom, transform.k);
    
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, data.length);
    overlayCtx.clearRect(0, 0, width, height);
    
    // Category labels
    if (transform.k > 0.8 && transform.k < TEXT_ZOOM_THRESHOLD) {
        categories.forEach(cat => {
            const sx = cat.centerX * transform.k + transform.x, sy = cat.centerY * transform.k + transform.y;
            if (sx >= -150 && sx <= width + 150 && sy >= -50 && sy <= height + 50) {
                const fs = Math.max(10, 4 * transform.k);
                overlayCtx.font = `bold ${fs}px sans-serif`; overlayCtx.textAlign = "center"; overlayCtx.textBaseline = "middle";
                const w = overlayCtx.measureText(cat.fullName).width, p = 4;
                overlayCtx.fillStyle = "rgba(0, 0, 0, 0.7)";
                overlayCtx.fillRect(sx - w / 2 - p, sy - fs / 2 - p, w + p * 2, fs + p * 2);
                overlayCtx.fillStyle = "white"; overlayCtx.fillText(cat.fullName, sx, sy);
            }
        });
    }
    
    // Book titles
    if (transform.k > TEXT_ZOOM_THRESHOLD) {
        const tx = -transform.x / transform.k, ty = -transform.y / transform.k, vw = width / transform.k, vh = height / transform.k;
        data.forEach(d => {
            if (d.visible && d.x >= tx - cellSize && d.x <= tx + vw + cellSize && d.y >= ty - cellSize && d.y <= ty + vh + cellSize) {
                const sx = d.x * transform.k + transform.x, sy = d.y * transform.k + transform.y, sc = cellSize * transform.k;
                overlayCtx.save(); overlayCtx.translate(sx + sc / 12, sy + sc / 8);
                const fs = sc * 0.1;
                overlayCtx.font = `${fs}px serif`; overlayCtx.textAlign = "center"; overlayCtx.textBaseline = "middle";
                overlayCtx.fillStyle = "rgba(255, 255, 255, 0.9)";
                
                const words = (d.Title || "").split(' '), lines = [];
                let currLine = words[0] || "";
                for (let j = 1; j < Math.min(words.length, 8); j++) {
                    if (currLine.length + words[j].length < 16) currLine += " " + words[j];
                    else { lines.push(currLine); currLine = words[j]; }
                }
                lines.push(currLine);
                const lh = fs * 0.8, th = lines.length * lh;
                lines.forEach((line, index) => {
                    const yOff = (index * lh) - (th / 2) + (lh / 2);
                    overlayCtx.fillText(line.length > 16 ? line.substring(0, 15) + "..." : line, 0, yOff);
                });
                overlayCtx.restore();
            }
        });
    }
    
    const highlightItem = pinned || hoveredBook;
    if (highlightItem) {
        const sx = highlightItem.x * transform.k + transform.x, sy = highlightItem.y * transform.k + transform.y, sc = cellSize * transform.k;
        overlayCtx.strokeStyle = "black"; overlayCtx.lineWidth = 3;
        overlayCtx.strokeRect(sx - sc / 2, sy - sc / 2, sc, sc);
    }
}

let pendingRender = false;
const triggerRedraw = () => {
    if (!pendingRender) { pendingRender = true; requestAnimationFrame(() => { draw(); pendingRender = false; }); }
};

const getBookAtMouse = (mx, my) => {
    const wx = (mx - transform.x) / transform.k, wy = (my - transform.y) / transform.k;
    const xOffset = (width - gridSize) / 2, yOffset = (height - gridSize) / 2;
    const gx = Math.floor((wx - xOffset) / cellSize), gy = Math.floor((wy - yOffset) / cellSize);
    if (gx >= 0 && gx < N && gy >= 0 && gy < N) {
        const idx = gridIndex[gy * N + gx];
        if (idx !== -1) return data[idx];
    }
    return null;
};

const updateTooltip = (px, py) => {
    const book = pinned || hoveredBook;
    if (!book) { tooltipEl.style.opacity = 0; return; }
    tooltipEl.innerHTML = `
        <strong>${book.Title || 'Untitled'}</strong>
        ${book.Authors || 'Unknown Author'}<br>
        <small>Classification: ${book.LoCC || 'N/A'}</small><br>
        <small>Date: ${book.Issued || 'N/A'}</small><br>
        <small>Subjects: ${book.Subjects || 'N/A'}</small><br>
        <small><a href="${book.ReadOnline}" target="_blank">link</a></small>
    `;
    tooltipEl.style.opacity = 1;
    if (pinned) {
        const sx = book.x * transform.k + transform.x, sy = book.y * transform.k + transform.y;
        tooltipEl.style.left = (sx + 15) + "px"; tooltipEl.style.top = (sy + 15) + "px";
    } else {
        tooltipEl.style.left = (px + 15) + "px"; tooltipEl.style.top = (py + 15) + "px";
    }
};

const updateFilters = () => {
    const tAll = document.getElementById("filter-all").value.toLowerCase();
    const tTitle = document.getElementById("filter-title").value.toLowerCase();
    const tClass = document.getElementById("filter-class").value.toLowerCase();
    const tSub = document.getElementById("filter-subject").value.toLowerCase();
    
    const visibleArr = new Float32Array(data.length);
    data.forEach((d, i) => {
        const mAll = !tAll || [d.Title, d.Authors, d.LoCC, d.Subjects].some(s => s && s.toLowerCase().includes(tAll));
        const mTitle = !tTitle || (d.Title && d.Title.toLowerCase().includes(tTitle));
        const mClass = !tClass || (d.LoCC && d.LoCC.toLowerCase().includes(tClass));
        const mSub = !tSub || (d.Subjects && d.Subjects.toLowerCase().includes(tSub));
        d.visible = mAll && mTitle && mClass && mSub;
        visibleArr[i] = d.visible ? 1.0 : 0.1;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, visibleBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, visibleArr);
    triggerRedraw();
};

["filter-all", "filter-title", "filter-class", "filter-subject"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateFilters);
});

// Dragging and Zooming
let isPanning = false, startX = 0, startY = 0;
const zoomFactor = 1.15;

const zoomTo = (mx, my, factor) => {
    const wx = (mx - transform.x) / transform.k, wy = (my - transform.y) / transform.k;
    transform.k = Math.max(0.5, Math.min(200, transform.k * factor));
    transform.x = mx - wx * transform.k; transform.y = my - wy * transform.k;
    if (pinned) updateTooltip();
    triggerRedraw();
};

webglCanvas.addEventListener("mousedown", e => {
    if (e.button === 0) { isPanning = true; startX = e.clientX - transform.x; startY = e.clientY - transform.y; webglCanvas.style.cursor = "grabbing"; }
});

webglCanvas.addEventListener("mousemove", e => {
    const r = webglCanvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (isPanning) {
        transform.x = e.clientX - startX; transform.y = e.clientY - startY;
        if (pinned) updateTooltip();
        triggerRedraw();
    } else {
        const book = getBookAtMouse(mx, my);
        if (book !== hoveredBook) { hoveredBook = book; updateTooltip(e.pageX, e.pageY); triggerRedraw(); }
        else if (hoveredBook && !pinned) updateTooltip(e.pageX, e.pageY);
    }
});

window.addEventListener("mouseup", () => { if (isPanning) { isPanning = false; webglCanvas.style.cursor = "crosshair"; } });
webglCanvas.addEventListener("mouseleave", () => { if (!pinned) { hoveredBook = null; tooltipEl.style.opacity = 0; triggerRedraw(); } });
webglCanvas.addEventListener("wheel", e => { e.preventDefault(); const r = webglCanvas.getBoundingClientRect(); zoomTo(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? zoomFactor : 1 / zoomFactor); }, { passive: false });

webglCanvas.addEventListener("click", e => {
    if (isPanning) return;
    const r = webglCanvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (pinned) {
        pinned = null; tooltipEl.classList.remove("pinned");
        hoveredBook = getBookAtMouse(mx, my);
        if (hoveredBook) updateTooltip(e.pageX, e.pageY); else tooltipEl.style.opacity = 0;
    } else {
        pinned = getBookAtMouse(mx, my);
        if (pinned) { tooltipEl.classList.add("pinned"); updateTooltip(); }
    }
    triggerRedraw();
});

let touchPoints = [], initDist = 0, initK = 1, initCenter = {}, initPan = {};
const getTouchDist = (t1, t2) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
const getTouchCenter = (t1, t2) => ({ x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 });

webglCanvas.addEventListener("touchstart", e => {
    touchPoints = Array.from(e.touches);
    if (touchPoints.length === 1) { isPanning = true; startX = touchPoints[0].clientX - transform.x; startY = touchPoints[0].clientY - transform.y; }
    else if (touchPoints.length === 2) {
        isPanning = false; initDist = getTouchDist(touchPoints[0], touchPoints[1]);
        initK = transform.k; initCenter = getTouchCenter(touchPoints[0], touchPoints[1]);
        initPan = { x: transform.x, y: transform.y };
    }
});

webglCanvas.addEventListener("touchmove", e => {
    touchPoints = Array.from(e.touches);
    if (touchPoints.length === 1 && isPanning) {
        transform.x = touchPoints[0].clientX - startX; transform.y = touchPoints[0].clientY - startY;
        if (pinned) updateTooltip();
        triggerRedraw();
    } else if (touchPoints.length === 2) {
        const dist = getTouchDist(touchPoints[0], touchPoints[1]), center = getTouchCenter(touchPoints[0], touchPoints[1]);
        transform.k = Math.max(0.5, Math.min(200, initK * (dist / initDist)));
        const r = webglCanvas.getBoundingClientRect(), mx = initCenter.x - r.left, my = initCenter.y - r.top;
        const wx = (mx - initPan.x) / initK, wy = (my - initPan.y) / initK;
        transform.x = mx - wx * transform.k + (center.x - initCenter.x);
        transform.y = my - wy * transform.k + (center.y - initCenter.y);
        if (pinned) updateTooltip();
        triggerRedraw();
    }
});

webglCanvas.addEventListener("touchend", e => {
    isPanning = false; touchPoints = Array.from(e.touches);
    if (touchPoints.length === 1) { isPanning = true; startX = touchPoints[0].clientX - transform.x; startY = touchPoints[0].clientY - transform.y; }
});

window.addEventListener("resize", () => {
    width = window.innerWidth; height = window.innerHeight;
    updateSizes(); gl.viewport(0, 0, width, height);
    gridSize = Math.min(width, height) - 40; cellSize = gridSize / N;
    updatePositions(); computeCategories();
    triggerRedraw();
});

const parseCSV = text => {
    const len = text.length, results = [];
    let row = [], inQuotes = false, cellStart = 0, cellVal = '';
    for (let i = 0; i < len; i++) {
        const char = text[i];
        if (inQuotes) {
            if (char === '"') {
                if (i + 1 < len && text[i + 1] === '"') {
                    cellVal += text.substring(cellStart, i) + '"'; cellStart = i + 2; i++;
                } else {
                    inQuotes = false; cellVal += text.substring(cellStart, i); cellStart = i + 1;
                }
            }
        } else {
            if (char === '"') {
                if (i === cellStart) { inQuotes = true; cellStart = i + 1; }
            } else if (char === ',') {
                cellVal += text.substring(cellStart, i); row.push(cellVal); cellVal = ''; cellStart = i + 1;
            } else if (char === '\n' || char === '\r') {
                cellVal += text.substring(cellStart, i); row.push(cellVal); results.push(row); row = []; cellVal = '';
                if (char === '\r' && i + 1 < len && text[i + 1] === '\n') i++;
                cellStart = i + 1;
            }
        }
    }
    if (cellStart < len) row.push(cellVal + text.substring(cellStart));
    if (row.length > 0) results.push(row);
    
    const headers = results[0], parsedData = [];
    for (let i = 1; i < results.length; i++) {
        const rowData = results[i];
        if (rowData.length < headers.length) continue;
        const obj = {};
        for (let j = 0; j < headers.length; j++) obj[headers[j]] = rowData[j];
        parsedData.push(obj);
    }
    return parsedData;
};

// Data loading sequence
const loadData = async () => {
    try {
        loader.innerText = "loading...";
        const res = await fetch(new URL('data/gutenberg_metadata.csv', window.location.href).href);
        if (!res.ok) throw new Error('Response error');
        
        setTimeout(async () => {
            const text = await res.text();
            data = parseCSV(text);
            
            setTimeout(() => {
                data.sort((a, b) => (a.LoCC || "") < (b.LoCC || "") ? -1 : 1);
                
                const gridPosArr = new Float32Array(data.length * 2);
                const colorArr = new Float32Array(data.length * 3);
                const visibleArr = new Float32Array(data.length);
                
                data.forEach((d, i) => {
                    const [x, y] = d2xy(N, i);
                    d.gridPos = [x, y]; gridIndex[y * N + x] = i;
                    gridPosArr[i * 2] = x; gridPosArr[i * 2 + 1] = y;
                    d.color = getColor(d.LoCC ? d.LoCC.substring(0, 1) : "Unknown");
                    const rgb = hexToRgb(d.color);
                    colorArr[i * 3] = rgb[0]; colorArr[i * 3 + 1] = rgb[1]; colorArr[i * 3 + 2] = rgb[2];
                    d.visible = true; visibleArr[i] = 1.0;
                });
                
                gl.bindBuffer(gl.ARRAY_BUFFER, gridPosBuf); gl.bufferData(gl.ARRAY_BUFFER, gridPosArr, gl.STATIC_DRAW);
                gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf); gl.bufferData(gl.ARRAY_BUFFER, colorArr, gl.STATIC_DRAW);
                gl.bindBuffer(gl.ARRAY_BUFFER, visibleBuf); gl.bufferData(gl.ARRAY_BUFFER, visibleArr, gl.DYNAMIC_DRAW);
                
                updatePositions(); computeCategories();
                loader.remove();
                draw();
            }, 50);
        }, 50);
    } catch (err) {
        loader.innerText = "Error: " + err.message;
        loader.style.background = "rgba(180,0,0,0.85)";
        loader.style.color = "white";
    }
};

loadData();
