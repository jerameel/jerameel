document.addEventListener('DOMContentLoaded', () => {
    // Fade in body once fonts are ready, with a fallback timeout for slow connections
    const revealBody = () => {
        if (document.body.classList.contains('loaded')) return;
        document.body.classList.add('loaded');
        setTimeout(() => document.body.classList.add('settled'), 950);
    };
    const revealTimer = setTimeout(revealBody, 400);
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
            clearTimeout(revealTimer);
            revealBody();
        });
    } else {
        clearTimeout(revealTimer);
        revealBody();
    }

    const canvas = document.getElementById('topo-canvas');
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const BG_COLOR = '#0a0a0a';
    const LINE_COLOR = '#202020'; // Subtle, clearly visible topographic lines over #0a0a0a without alpha compositing
    const MAX_DPR = 1.5;
    const SPACING_X = 40;
    const SPACING_Y = 40;
    const SMALL_RADIUS = 120;
    const SMALL_RADIUS_SQ = SMALL_RADIUS * SMALL_RADIUS;
    const REPULSION_FORCE = 100;
    const SMALL_FORCE_SCALE = (REPULSION_FORCE * 0.4) / 25;
    const MAX_IDLE_DISTURBANCES = 5;
    const ANGLE = -Math.PI / 7;
    const COS_A = Math.cos(ANGLE);
    const SIN_A = Math.sin(ANGLE);

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Randomize topography shape on each load
    const rOffset1 = Math.random() * 1000;
    const rOffset2 = Math.random() * 1000;
    const rFreq1 = 100 + Math.random() * 100;
    const rFreq2 = 200 + Math.random() * 150;

    let width = 0;
    let height = 0;
    let linesCount = 0;
    let pointsCount = 0;
    let offsetY = 0;
    let cx = 0;
    let cy = 0;

    // Precomputed per-column arrays to avoid trig/rotations inside the inner loop
    let rotX_x = new Float32Array(0);
    let rotX_y = new Float32Array(0);
    let sinX1 = new Float32Array(0);
    let cosX1 = new Float32Array(0);
    let sinX2 = new Float32Array(0);
    let cosX2 = new Float32Array(0);

    function resize() {
        const nextWidth = window.innerWidth;
        const nextHeight = window.innerHeight;
        if (nextWidth === width && nextHeight === height) return;

        width = nextWidth;
        height = nextHeight;

        const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Minimal buffer (+6 cells = 240px) covers max wave amplitude (75px) without excessive off-screen geometry
        const diag = Math.hypot(width, height);
        linesCount = Math.ceil(diag / SPACING_Y) + 6;
        pointsCount = Math.ceil(diag / SPACING_X) + 6;

        const offsetX = (pointsCount * SPACING_X) * 0.5;
        offsetY = (linesCount * SPACING_Y) * 0.5;
        cx = width * 0.5;
        cy = height * 0.5;

        rotX_x = new Float32Array(pointsCount);
        rotX_y = new Float32Array(pointsCount);
        sinX1 = new Float32Array(pointsCount);
        cosX1 = new Float32Array(pointsCount);
        sinX2 = new Float32Array(pointsCount);
        cosX2 = new Float32Array(pointsCount);

        const invFreq1 = 1 / rFreq1;
        const invFreq2 = 1 / rFreq2;

        for (let j = 0; j < pointsCount; j++) {
            const baseX = j * SPACING_X;
            const ox = baseX - offsetX;
            rotX_x[j] = cx + ox * COS_A;
            rotX_y[j] = cy + ox * SIN_A;

            const p1 = (baseX + rOffset1) * invFreq1;
            const p2 = (baseX + rOffset2) * invFreq2;
            sinX1[j] = Math.sin(p1);
            cosX1[j] = Math.cos(p1);
            sinX2[j] = Math.sin(p2);
            cosX2[j] = Math.cos(p2);
        }

        if (prefersReducedMotion) {
            renderFrame(0, 1);
        }
    }

    let resizeRaf = 0;
    window.addEventListener('resize', () => {
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
            resizeRaf = 0;
            resize();
        });
    }, { passive: true });

    let mouseX = -1000;
    let mouseY = -1000;
    let pointerActive = false;

    const idleDisturbances = [];
    let idleTimer = 0;

    function handleMove(clientX, clientY) {
        mouseX = clientX;
        mouseY = clientY;
        pointerActive = true;

        for (let i = 0; i < idleDisturbances.length; i++) {
            idleDisturbances[i].growing = false;
        }

        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (!pointerActive) return;
            if (idleDisturbances.length >= MAX_IDLE_DISTURBANCES) {
                idleDisturbances.shift();
            }
            idleDisturbances.push({
                x: mouseX,
                y: mouseY,
                radius: SMALL_RADIUS,
                force: 0,
                growing: true
            });
        }, 80);
    }

    function handleEnd() {
        pointerActive = false;
        mouseX = -1000;
        mouseY = -1000;
        for (let i = 0; i < idleDisturbances.length; i++) {
            idleDisturbances[i].growing = false;
        }
        clearTimeout(idleTimer);
    }

    if (!prefersReducedMotion) {
        document.addEventListener('mousemove', (e) => handleMove(e.clientX, e.clientY), { passive: true });
        document.addEventListener('mouseleave', handleEnd, { passive: true });

        document.addEventListener('touchstart', (e) => {
            if (e.touches.length > 0) {
                handleMove(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: true });

        document.addEventListener('touchmove', (e) => {
            if (e.touches.length > 0) {
                handleMove(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: true });

        document.addEventListener('touchend', handleEnd, { passive: true });
        document.addEventListener('touchcancel', handleEnd, { passive: true });
    }

    function renderFrame(time, dtNorm) {
        ctx.fillStyle = BG_COLOR;
        ctx.fillRect(0, 0, width, height);

        ctx.strokeStyle = LINE_COLOR;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'bevel';
        ctx.lineCap = 'butt';

        const t = time * 0.0005;
        const growAlpha = 1 - Math.pow(0.96, dtNorm);
        const shrinkAlpha = 1 - Math.pow(0.88, dtNorm);

        // Animate idle disturbances with framerate-independent easing
        for (let i = idleDisturbances.length - 1; i >= 0; i--) {
            const d = idleDisturbances[i];
            if (d.growing) {
                d.radius += (400 - d.radius) * growAlpha;
                d.force += (REPULSION_FORCE * 1.5 - d.force) * growAlpha;
            } else {
                d.radius += (0 - d.radius) * shrinkAlpha;
                d.force += (0 - d.force) * shrinkAlpha;

                if (d.radius < 5 || d.force < 1) {
                    idleDisturbances.splice(i, 1);
                }
            }
        }

        const distCount = idleDisturbances.length;
        const hasInteraction = pointerActive || distCount > 0;

        // Batch all contour lines into a single path and stroke once per frame
        ctx.beginPath();

        for (let i = 0; i < linesCount; i++) {
            const baseY = i * SPACING_Y - offsetY;

            // Compute line-level trig once per line instead of per point
            const phase1 = i * 0.4 + t;
            const sinI1 = Math.sin(phase1);
            const cosI1 = Math.cos(phase1);

            const phase2 = -i * 0.3 - t * 0.8;
            const sinI2 = Math.sin(phase2);
            const cosI2 = Math.cos(phase2);

            for (let j = 0; j < pointsCount; j++) {
                // sin(a + b) = sin(a)cos(b) + cos(a)sin(b)
                // cos(a + b) = cos(a)cos(b) - sin(a)sin(b)
                const oy = baseY
                    + (sinX1[j] * cosI1 + cosX1[j] * sinI1) * 30
                    + (cosX2[j] * cosI2 - sinX2[j] * sinI2) * 45;

                let x = rotX_x[j] - oy * SIN_A;
                let y = rotX_y[j] + oy * COS_A;

                if (hasInteraction) {
                    let totalDX = 0;
                    let totalDY = 0;

                    if (pointerActive) {
                        const mdx = x - mouseX;
                        if (mdx > -SMALL_RADIUS && mdx < SMALL_RADIUS) {
                            const mdy = y - mouseY;
                            if (mdy > -SMALL_RADIUS && mdy < SMALL_RADIUS) {
                                const distSq = mdx * mdx + mdy * mdy;
                                if (distSq < SMALL_RADIUS_SQ) {
                                    const dist = Math.sqrt(distSq);
                                    const ease = 1 - dist / SMALL_RADIUS;
                                    const pushStrength = ease * ease * ease * SMALL_FORCE_SCALE;
                                    totalDX += mdx * pushStrength;
                                    totalDY += mdy * pushStrength;
                                }
                            }
                        }
                    }

                    for (let k = 0; k < distCount; k++) {
                        const d = idleDisturbances[k];
                        const r = d.radius;
                        const idx = x - d.x;
                        if (idx > -r && idx < r) {
                            const idy = y - d.y;
                            if (idy > -r && idy < r) {
                                const distSq = idx * idx + idy * idy;
                                if (distSq < r * r) {
                                    const dist = Math.sqrt(distSq);
                                    const ease = 1 - dist / r;
                                    const pushStrength = ease * ease * ease * (d.force * 0.04);
                                    totalDX += idx * pushStrength;
                                    totalDY += idy * pushStrength;
                                }
                            }
                        }
                    }

                    x += totalDX;
                    y += totalDY;
                }

                if (j === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
        }

        ctx.stroke();
    }

    let rafId = 0;
    let lastTime = 0;

    function loop(time) {
        if (document.hidden) {
            rafId = 0;
            return;
        }
        const dt = lastTime ? Math.min(time - lastTime, 50) : 16.67;
        lastTime = time;
        renderFrame(time, dt / 16.67);
        rafId = requestAnimationFrame(loop);
    }

    function start() {
        if (!rafId && !prefersReducedMotion && !document.hidden) {
            lastTime = 0;
            rafId = requestAnimationFrame(loop);
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
        } else {
            start();
        }
    });

    resize();
    if (prefersReducedMotion) {
        renderFrame(0, 1);
    } else {
        start();
    }
});
