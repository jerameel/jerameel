document.addEventListener('DOMContentLoaded', () => {
    // Fade in body once fonts are ready, with a short fallback for slow connections
    const revealBody = () => {
        if (!document.body.classList.contains('loaded')) {
            document.body.classList.add('loaded');
        }
    };
    const revealTimer = setTimeout(revealBody, 350);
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
    const LINE_COLOR = '#202020';
    const SPACING_X = 28;
    const SPACING_Y = 40;
    const SMALL_RADIUS = 100;
    const SMALL_RADIUS_SQ = SMALL_RADIUS * SMALL_RADIUS;
    const INV_SMALL_RADIUS_SQ = 1 / SMALL_RADIUS_SQ;
    const REPULSION_FORCE = 65;
    const SMALL_FORCE_SCALE = (REPULSION_FORCE * 0.4) / 25;
    const MAX_IDLE_DISTURBANCES = 2;
    const IDLE_DELAY_MS = 90;
    const ANGLE = -Math.PI / 7;
    const COS_A = Math.cos(ANGLE);
    const SIN_A = Math.sin(ANGLE);

    // Cap frame rate: ~60fps during interaction, ~30fps when idle (avoids 120fps burn on ProMotion)
    const ACTIVE_FRAME_MS = 1000 / 60;
    const IDLE_FRAME_MS = 1000 / 30;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouchOnly = window.matchMedia && window.matchMedia('(hover: none)').matches;

    // On touch devices (no hover), auto-highlight the focus card near viewport center as you scroll
    if (isTouchOnly && 'IntersectionObserver' in window) {
        const cards = Array.from(document.querySelectorAll('.focus-item'));
        if (cards.length > 0) {
            const ratios = new Map();
            const setActiveCard = () => {
                let bestCard = null;
                let bestRatio = 0;
                for (const card of cards) {
                    const r = ratios.get(card) || 0;
                    if (r > bestRatio) {
                        bestRatio = r;
                        bestCard = card;
                    }
                }
                for (const card of cards) {
                    card.classList.toggle('is-active', card === bestCard && bestRatio > 0);
                }
            };

            const observer = new IntersectionObserver((entries) => {
                for (const entry of entries) {
                    ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
                }
                setActiveCard();
            }, {
                rootMargin: '-28% 0px -28% 0px',
                threshold: [0, 0.25, 0.5, 0.75, 1]
            });

            cards.forEach((card) => observer.observe(card));
        }
    }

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

        // 1x DPR for subtle background lines keeps GPU fill & compositing minimal
        canvas.width = width;
        canvas.height = height;

        const diag = Math.hypot(width, height);
        linesCount = Math.ceil(diag / SPACING_Y) + 4;
        pointsCount = Math.ceil(diag / SPACING_X) + 4;

        const offsetX = (pointsCount * SPACING_X) * 0.5;
        offsetY = (linesCount * SPACING_Y) * 0.5;
        const cx = width * 0.5;
        const cy = height * 0.5;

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
    let pointerWeight = 0;
    let unfocusTime = 0;
    let lastMoveTime = 0;
    let idleSpawned = false;

    const UNFOCUS_BUFFER_MS = 450;
    const MOVE_RELEASE_BUFFER_MS = 200;

    // Mobile gyro rolling state (marble physics driven by phone tilt, only where no permission prompt is needed)
    let gyroActive = false;
    let baseBeta = null;
    let baseGamma = null;
    let tiltX = 0;
    let tiltY = 0;
    let rollX = 0;
    let rollY = 0;
    let rollVX = 0;
    let rollVY = 0;

    function handleDeviceOrientation(e) {
        if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;

        // Account for portrait vs landscape screen rotation
        const orient = (window.screen && window.screen.orientation && window.screen.orientation.angle) || window.orientation || 0;
        let rawX = e.gamma;
        let rawY = e.beta;
        if (orient === 90) {
            rawX = e.beta;
            rawY = -e.gamma;
        } else if (orient === -90 || orient === 270) {
            rawX = -e.beta;
            rawY = e.gamma;
        } else if (orient === 180) {
            rawX = -e.gamma;
            rawY = -e.beta;
        }

        if (baseBeta === null || baseGamma === null) {
            baseGamma = rawX;
            baseBeta = rawY;
            rollX = width * 0.5;
            rollY = height * 0.5;
        }

        // Clamp relative tilt to +-35 deg for comfortable one-handed rolling
        const dx = Math.max(-35, Math.min(35, rawX - baseGamma));
        const dy = Math.max(-35, Math.min(35, rawY - baseBeta));

        // Gently adapt neutral holding angle over time so it stays natural if posture shifts
        baseGamma += (rawX - baseGamma) * 0.005;
        baseBeta += (rawY - baseBeta) * 0.005;

        // Deadzone of 1.5 deg prevents micro-jitter when held still
        tiltX = Math.abs(dx) > 1.5 ? dx / 35 : 0;
        tiltY = Math.abs(dy) > 1.5 ? dy / 35 : 0;
        gyroActive = true;
    }

    // Only attach gyro when no permission prompt is required (skips iOS Safari; iOS uses ambient drift silently)
    if (
        isTouchOnly &&
        !prefersReducedMotion &&
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission !== 'function'
    ) {
        window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
    }

    const idleDisturbances = [];

    // Zero-allocation, zero-timer pointer handler
    function handleMove(clientX, clientY) {
        const now = performance.now();
        mouseX = clientX;
        mouseY = clientY;
        pointerActive = true;
        lastMoveTime = now;
        idleSpawned = false;

        if (gyroActive) {
            rollX = clientX;
            rollY = clientY;
            rollVX = 0;
            rollVY = 0;
        }

        for (let i = 0; i < idleDisturbances.length; i++) {
            const d = idleDisturbances[i];
            if (d.growing) {
                d.growing = false;
                d.holdUntil = now + MOVE_RELEASE_BUFFER_MS;
            }
        }
    }

    function handleEnd() {
        const now = performance.now();
        pointerActive = false;
        unfocusTime = now;
        idleSpawned = true;
        for (let i = 0; i < idleDisturbances.length; i++) {
            const d = idleDisturbances[i];
            d.growing = false;
            d.holdUntil = Math.max(d.holdUntil || 0, now + UNFOCUS_BUFFER_MS);
        }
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
        // Spawn an idle ripple once pointer pauses, without setTimeout churn
        if (pointerActive && !idleSpawned && (time - lastMoveTime) >= IDLE_DELAY_MS) {
            idleSpawned = true;
            if (idleDisturbances.length >= MAX_IDLE_DISTURBANCES) {
                idleDisturbances.shift();
            }
            idleDisturbances.push({
                x: mouseX,
                y: mouseY,
                radius: SMALL_RADIUS,
                force: 0,
                growing: true,
                holdUntil: 0
            });
        }

        // Smoothly ease cursor ripple in, hold during unfocus buffer, then dissolve gracefully
        if (pointerActive) {
            const enterAlpha = 1 - Math.pow(0.8, dtNorm);
            pointerWeight += (1 - pointerWeight) * enterAlpha;
        } else if (pointerWeight > 0 && (time - unfocusTime) >= UNFOCUS_BUFFER_MS) {
            pointerWeight *= Math.pow(0.94, dtNorm);
            if (pointerWeight < 0.005) {
                pointerWeight = 0;
            }
        }

        ctx.fillStyle = BG_COLOR;
        ctx.fillRect(0, 0, width, height);

        ctx.strokeStyle = LINE_COLOR;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'bevel';
        ctx.lineCap = 'butt';

        const t = time * 0.0005;
        const growAlpha = 1 - Math.pow(0.96, dtNorm);
        const forceDecay = Math.pow(0.945, dtNorm);
        const radiusDecay = Math.pow(0.972, dtNorm);

        for (let i = idleDisturbances.length - 1; i >= 0; i--) {
            const d = idleDisturbances[i];
            if (d.growing) {
                d.radius += (175 - d.radius) * growAlpha;
                d.force += (REPULSION_FORCE * 1.1 - d.force) * growAlpha;
            } else if (time >= (d.holdUntil || 0)) {
                d.force *= forceDecay;
                d.radius *= radiusDecay;

                if (d.radius < 8 || d.force < 0.25) {
                    idleDisturbances.splice(i, 1);
                }
            }
        }

        const distCount = idleDisturbances.length;
        const hasPointerRipple = pointerWeight > 0.005;
        // On touch devices without an active finger: use rolling gyro if available, else gentle ambient drift
        const useGyro = isTouchOnly && gyroActive && !pointerActive;
        const useAmbient = isTouchOnly && !gyroActive && !hasPointerRipple && distCount === 0;
        const hasInteraction = hasPointerRipple || distCount > 0 || useGyro || useAmbient;
        const pointerForceScale = SMALL_FORCE_SCALE * pointerWeight;
        const ambientRadius = 125;
        const ambientRadiusSq = ambientRadius * ambientRadius;
        const invAmbientRadiusSq = 1 / ambientRadiusSq;
        const ambientForceScale = 1.6;

        let ambientX = -1000;
        let ambientY = -1000;

        if (useGyro) {
            // Marble-like rolling physics: tilt accelerates, friction damps, edges cushion softly
            const accel = 1.15 * dtNorm;
            const damping = Math.pow(0.91, dtNorm);
            rollVX = (rollVX + tiltX * accel) * damping;
            rollVY = (rollVY + tiltY * accel) * damping;

            rollX += rollVX * dtNorm;
            rollY += rollVY * dtNorm;

            const padX = width * 0.08;
            const padY = height * 0.08;
            if (rollX < padX) {
                rollX = padX;
                rollVX *= -0.35;
            } else if (rollX > width - padX) {
                rollX = width - padX;
                rollVX *= -0.35;
            }
            if (rollY < padY) {
                rollY = padY;
                rollVY *= -0.35;
            } else if (rollY > height - padY) {
                rollY = height - padY;
                rollVY *= -0.35;
            }

            ambientX = rollX;
            ambientY = rollY;
        } else if (useAmbient) {
            ambientX = width * (0.5 + Math.sin(t * 1.1) * 0.34);
            ambientY = height * (0.5 + Math.cos(t * 0.85) * 0.3);
        }

        // Viewport culling bounds (padded so displaced lines never pop at edges)
        const minX = -160;
        const maxX = width + 160;
        const minY = -160;
        const maxY = height + 160;

        ctx.beginPath();

        for (let i = 0; i < linesCount; i++) {
            const baseY = i * SPACING_Y - offsetY;

            const phase1 = i * 0.4 + t;
            const sinI1 = Math.sin(phase1);
            const cosI1 = Math.cos(phase1);

            const phase2 = -i * 0.3 - t * 0.8;
            const sinI2 = Math.sin(phase2);
            const cosI2 = Math.cos(phase2);

            let segCount = 0;
            let prevX = 0;
            let prevY = 0;

            for (let j = 0; j < pointsCount; j++) {
                const oy = baseY
                    + (sinX1[j] * cosI1 + cosX1[j] * sinI1) * 30
                    + (cosX2[j] * cosI2 - sinX2[j] * sinI2) * 45;

                let x = rotX_x[j] - oy * SIN_A;
                let y = rotX_y[j] + oy * COS_A;

                // Skip off-screen vertices to avoid wasted math and stroking
                if (x < minX || x > maxX || y < minY || y > maxY) {
                    if (segCount > 1) {
                        ctx.lineTo(prevX, prevY);
                    }
                    segCount = 0;
                    continue;
                }

                if (hasInteraction) {
                    let totalDX = 0;
                    let totalDY = 0;

                    if (hasPointerRipple) {
                        const mdx = x - mouseX;
                        if (mdx > -SMALL_RADIUS && mdx < SMALL_RADIUS) {
                            const mdy = y - mouseY;
                            if (mdy > -SMALL_RADIUS && mdy < SMALL_RADIUS) {
                                const distSq = mdx * mdx + mdy * mdy;
                                if (distSq < SMALL_RADIUS_SQ) {
                                    // Smooth squared falloff without Math.sqrt
                                    const ease = 1 - distSq * INV_SMALL_RADIUS_SQ;
                                    const pushStrength = ease * ease * pointerForceScale;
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
                                const rSq = r * r;
                                const distSq = idx * idx + idy * idy;
                                if (distSq < rSq) {
                                    const ease = 1 - distSq / rSq;
                                    const pushStrength = ease * ease * (d.force * 0.04);
                                    totalDX += idx * pushStrength;
                                    totalDY += idy * pushStrength;
                                }
                            }
                        }
                    }

                    if (useGyro || useAmbient) {
                        const adx = x - ambientX;
                        if (adx > -ambientRadius && adx < ambientRadius) {
                            const ady = y - ambientY;
                            if (ady > -ambientRadius && ady < ambientRadius) {
                                const distSq = adx * adx + ady * ady;
                                if (distSq < ambientRadiusSq) {
                                    const ease = 1 - distSq * invAmbientRadiusSq;
                                    const pushStrength = ease * ease * ambientForceScale;
                                    totalDX += adx * pushStrength;
                                    totalDY += ady * pushStrength;
                                }
                            }
                        }
                    }

                    x += totalDX;
                    y += totalDY;
                }

                if (segCount === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
                }
                prevX = x;
                prevY = y;
                segCount++;
            }

            if (segCount > 1) {
                ctx.lineTo(prevX, prevY);
            }
        }

        ctx.stroke();
    }

    let rafId = 0;
    let lastRenderTime = 0;

    function loop(time) {
        if (document.hidden) {
            rafId = 0;
            return;
        }

        const gyroMoving = gyroActive && (Math.abs(rollVX) > 0.15 || Math.abs(rollVY) > 0.15 || tiltX !== 0 || tiltY !== 0);
        const isActive = pointerActive || pointerWeight > 0.005 || idleDisturbances.length > 0 || gyroMoving;
        const minInterval = isActive ? ACTIVE_FRAME_MS : IDLE_FRAME_MS;

        if (!lastRenderTime || (time - lastRenderTime) >= minInterval) {
            const dt = lastRenderTime ? Math.min(time - lastRenderTime, 64) : 16.67;
            lastRenderTime = time;
            renderFrame(time, dt / 16.67);
        }

        rafId = requestAnimationFrame(loop);
    }

    function start() {
        if (!rafId && !prefersReducedMotion && !document.hidden) {
            lastRenderTime = 0;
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
