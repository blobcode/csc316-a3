let width = window.innerWidth;
let height = window.innerHeight;
const N = Math.pow(2, 9);

const gridSize = Math.min(width, height) - 40;
const cellSize = gridSize / N;

const loccMapping = {
    "A": "General Works",
    "B": "Philosophy, Psychology, Religion",
    "C": "Auxiliary Sciences of History",
    "D": "World History",
    "E": "History of the Americas",
    "F": "History of the Americas (Local)",
    "G": "Geography, Anthropology, Recreation",
    "H": "Social Sciences",
    "J": "Political Science",
    "K": "Law",
    "L": "Education",
    "M": "Music",
    "N": "Fine Arts",
    "P": "Language and Literature",
    "Q": "Science",
    "R": "Medicine",
    "S": "Agriculture",
    "T": "Technology",
    "U": "Military Science",
    "V": "Naval Science",
    "Z": "Bibliography, Library Science",
    "Unknown": "Unclassified"
};

const tooltip = d3.select(".tooltip");
tooltip.on("click", (event) => {
    event.stopPropagation();
});

var pinned; // pinned tooltip

function rot(s, x, y, rx, ry) {
    if (ry === 0) {
        if (rx === 1) {
            x = s - 1 - x;
            y = s - 1 - y;
        }
        return [y, x];
    }
    return [x, y];
}

function d2xy(n, d) {
    let x = 0, y = 0, t = d;
    for (let s = 1; s < n; s *= 2) {
        let rx = 1 & (Math.floor(t / 2));
        let ry = 1 & (Math.floor(t ^ rx));
        let pos = rot(s, x, y, rx, ry);
        x = pos[0] + s * rx;
        y = pos[1] + s * ry;
        t = Math.floor(t / 4);
    }
    return [x, y];
}

const canvas = d3.select("#viz").append("canvas")
    .attr("width", width)
    .attr("height", height)
    .node();

const ctx = canvas.getContext("2d");

let transform = d3.zoomIdentity;

d3.csv("data/gutenberg_metadata.csv").then(data => {
    data.sort((a, b) => d3.ascending(a.LoCC, b.LoCC));
    const colorScale = d3.scaleOrdinal(d3.schemeTableau10.concat(d3.schemeAccent));

    const xOffset = (width - gridSize) / 2;
    const yOffset = (height - gridSize) / 2;

    data.forEach((d, i) => {
        const [xPos, yPos] = d2xy(N, i);
        d.x = xOffset + (xPos * cellSize) + (cellSize / 2);
        d.y = yOffset + (yPos * cellSize) + (cellSize / 2);

        const cat = d.LoCC ? d.LoCC.substring(0, 1) : "Unknown";
        d.color = colorScale(cat);
        d.visible = true;
    });

    const tree = d3.quadtree()
        .x(d => d.x)
        .y(d => d.y)
        .addAll(data);

    const categoryroids = d3.rollup(data, v => ({
        x0: d3.min(v, d => d.x - cellSize / 2),
        y0: d3.min(v, d => d.y - cellSize / 2),
        x1: d3.max(v, d => d.x + cellSize / 2),
        y1: d3.max(v, d => d.y + cellSize / 2),
        centerX: d3.mean(v, d => d.x),
        centerY: d3.mean(v, d => d.y),
        color: v[0].color,
        fullName: loccMapping[v[0].LoCC ? v[0].LoCC.substring(0, 1) : "Unknown"] || "Other"
    }), d => d.LoCC ? d.LoCC.substring(0, 1) : "Unknown");

    const categories = Array.from(categoryroids, ([key, value]) => ({
        key, ...value
    }));

    const TEXT_ZOOM_THRESHOLD = 30;

    function draw(highlightItem = null) {
        const topX = -transform.x / transform.k;
        const topY = -transform.y / transform.k;
        const visibleWidth = width / transform.k;
        const visibleHeight = height / transform.k;

        ctx.save();
        ctx.clearRect(0, 0, width, height);
        ctx.translate(transform.x, transform.y);
        ctx.scale(transform.k, transform.k);

        const visibleData = data.filter(d =>
            d.x >= topX - cellSize &&
            d.x <= topX + visibleWidth + cellSize &&
            d.y >= topY - cellSize &&
            d.y <= topY + visibleHeight + cellSize
        );

        ctx.globalAlpha = 0.1;
        visibleData.forEach(d => {
            if (!d.visible) {
                ctx.fillStyle = d.color;
                ctx.fillRect(d.x - cellSize / 2, d.y - cellSize / 2, cellSize, cellSize);
            }
        });

        ctx.globalAlpha = 1.0;
        visibleData.forEach(d => {
            if (d.visible) {
                const x = d.x - cellSize / 2;
                const y = d.y - cellSize / 2;

                ctx.fillStyle = d.color;
                ctx.fillRect(x, y, cellSize, cellSize);

                if (transform.k > 5) {
                    ctx.fillStyle = "rgba(0,0,0,0.2)";
                    ctx.fillRect(x, y, cellSize * 0.15, cellSize);

                    ctx.strokeStyle = "rgba(0,0,0,0.1)";
                    ctx.lineWidth = 0.5 / transform.k;
                    ctx.strokeRect(x, y, cellSize, cellSize);
                }
                
                // book titles
                if (transform.k > TEXT_ZOOM_THRESHOLD && d.Title) {
                    ctx.save();
                    ctx.translate(d.x+cellSize/12, d.y+cellSize/8);

                    const fontSize = cellSize * 0.1; 
                    ctx.font = `${fontSize}px serif`;
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";

                    const words = d.Title.split(' ');
                    const lines = [];
                    let currentLine = words[0];

                    for (let i = 1; i < Math.min(words.length,8); i++) {
                        if (currentLine.length + words[i].length < 16) {
                            currentLine += " " + words[i];
                        } else {
                            lines.push(currentLine);
                            currentLine = words[i];
                        }
                    }
                    lines.push(currentLine);

                    const lineHeight = fontSize * 0.8;
                    const totalHeight = lines.length * lineHeight;

                    lines.forEach((line, index) => {
                        const yOffset = (index * lineHeight) - (totalHeight / 2) + (lineHeight / 2);

                        let displayLine = line.length > 16 ? line.substring(0, 15) + "..." : line;

                        ctx.fillText(displayLine, 0, yOffset);
                    });

                    ctx.restore();
                }
            }
        });
        
        // category labels
        categories.forEach(cat => {
            if (transform.k > 0.8 && transform.k < TEXT_ZOOM_THRESHOLD) {
                const fontSize = Math.max(10 / transform.k, 4);
                ctx.font = `bold ${fontSize}px sans-serif`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";

                const labelText = cat.fullName;
                const textWidth = ctx.measureText(labelText).width;

                ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
                const padding = 4 / transform.k;
                ctx.fillRect(
                    cat.centerX - (textWidth / 2) - padding,
                    cat.centerY - (fontSize / 2) - padding,
                    textWidth + (padding * 2),
                    fontSize + (padding * 2)
                );

                ctx.fillStyle = "white";
                ctx.fillText(labelText, cat.centerX, cat.centerY);
            }
        });

        if (highlightItem) {
            ctx.strokeStyle = "white";
            ctx.lineWidth = 3 / transform.k;
            ctx.strokeRect(
                highlightItem.x - cellSize / 2,
                highlightItem.y - cellSize / 2,
                cellSize,
                cellSize
            );
        }

        ctx.restore();
    }

    function updateFilters() {
        const termAll = d3.select("#filter-all").property("value").toLowerCase();
        const termTitle = d3.select("#filter-title").property("value").toLowerCase();
        const termClass = d3.select("#filter-class").property("value").toLowerCase();
        const termSubject = d3.select("#filter-subject").property("value").toLowerCase();

        data.forEach(d => {
            const matchAll = termAll === "" ||
                (d.Title && d.Title.toLowerCase().includes(termAll)) ||
                (d.Authors && d.Authors.toLowerCase().includes(termAll)) ||
                (d.LoCC && d.LoCC.toLowerCase().includes(termAll)) ||
                (d.Subjects && d.Subjects.toLowerCase().includes(termAll));

            const matchTitle = termTitle === "" || (d.Title && d.Title.toLowerCase().includes(termTitle));
            const matchClass = termClass === "" || (d.LoCC && d.LoCC.toLowerCase().includes(termClass));
            const matchSubject = termSubject === "" || (d.Subjects && d.Subjects.toLowerCase().includes(termSubject));

            d.visible = matchAll && matchTitle && matchClass && matchSubject;
        });

        draw();
    }

    d3.selectAll("#filter-all, #filter-title, #filter-class, #filter-subject")
        .on("input", updateFilters);
    let pendingRender = false;

    const zoomBehavior = d3.zoom()
        .scaleExtent([0.5, 200])
        .on("zoom", (event) => {
            transform = event.transform;
            if (!pendingRender) {
                pendingRender = true;
                requestAnimationFrame(() => {
                    draw();
                    pendingRender = false;
                });
            }
        });

    d3.select(canvas).call(zoomBehavior);

    d3.select(canvas).on("mousemove", (event) => {
        const [mX, mY] = d3.pointer(event);

        const worldPoint = transform.invert([mX, mY]);
        let closest = tree.find(worldPoint[0], worldPoint[1], cellSize / 2);
        if (pinned) {
            closest = pinned;
        }
        if (closest) {
            tooltip
                .style("opacity", 1)
                .style("left", (pinned ? pinned.px : event.pageX + 15) + "px")
                .style("top", (pinned ? pinned.py : event.pageY + 15) + "px")
                .html(`
                    <strong>${closest.Title}</strong><br>
                    ${closest.Authors}<br>
                    <small>Classification: ${closest.LoCC || 'N/A'}</small><br>
                    <small>Date: ${closest.Issued}</small><br>
                    <small>Subjects: ${closest.Subjects}</small><br>
                    <small><a href="${closest.ReadOnline}" target="_blank">link</a></small>
                `);

            draw(closest);
        } else {
            tooltip.style("opacity", 0);
            draw();
        }
    });

    d3.select(canvas).on("mouseleave", () => {
        if (!pinned) {
            tooltip.style("opacity", 0);
            draw();
        } draw();
    });

    d3.select(canvas).on("click", (event) => {
        if (pinned) {
            pinned = null
            tooltip.classed("pinned", false);
            tooltip.style("opacity", 0);
        } else {
            const [mX, mY] = d3.pointer(event);
            const worldPoint = transform.invert([mX, mY]);
            pinned = tree.find(worldPoint[0], worldPoint[1], cellSize / 2);
            if (pinned) {
                tooltip.classed("pinned", true);
                pinned.xp = worldPoint[0]
                pinned.yp = worldPoint[1]
            }
        }
    })

    window.addEventListener("resize", () => {
        width = window.innerWidth;
        height = window.innerHeight;
        d3.select(canvas).attr("width", width).attr("height", height);
        draw();
    });

    draw();
});