document.addEventListener('DOMContentLoaded', () => {
    // Fade in body once fonts are fully loaded to prevent flickering
    document.fonts.ready.then(() => {
        document.body.classList.add('loaded');
    });

    const canvas = document.getElementById('topo-canvas');
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    
    let width, height;
    
    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        // Handle high DPI displays
        const dpr = window.devicePixelRatio || 1;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.scale(dpr, dpr);
    }
    
    window.addEventListener('resize', resize);
    resize();
    
    let mouseX = -1000;
    let mouseY = -1000;
    
    let idleDisturbances = [];
    let idleTimer;
    
    function handleMove(clientX, clientY) {
        mouseX = clientX;
        mouseY = clientY;
        
        // Trigger shrink on all growing disturbances since pointer moved
        for (let d of idleDisturbances) {
            if (d.growing) d.growing = false;
        }
        
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            // Pointer became idle, spawn a growing disturbance
            idleDisturbances.push({
                x: mouseX,
                y: mouseY,
                radius: 120, // Starts at small cursor size
                force: 0,    // Starts at 0 force for smooth blending
                growing: true
            });
        }, 80); // 80ms of idle time triggers growth
    }

    function handleEnd() {
        mouseX = -1000;
        mouseY = -1000;
        for (let d of idleDisturbances) {
            if (d.growing) d.growing = false;
        }
        clearTimeout(idleTimer);
    }

    // Mouse events
    document.addEventListener('mousemove', (e) => handleMove(e.clientX, e.clientY));
    document.addEventListener('mouseleave', handleEnd);

    // Touch events for mobile
    document.addEventListener('touchstart', (e) => {
        if (e.touches.length > 0) {
            handleMove(e.touches[0].clientX, e.touches[0].clientY);
        }
    });
    
    document.addEventListener('touchmove', (e) => {
        if (e.touches.length > 0) {
            handleMove(e.touches[0].clientX, e.touches[0].clientY);
        }
    });
    
    document.addEventListener('touchend', handleEnd);
    document.addEventListener('touchcancel', handleEnd);
    
    // Config
    const spacingX = 40;
    const spacingY = 40;
    const repulsionRadius = 250;
    const repulsionRadiusSq = repulsionRadius * repulsionRadius;
    const repulsionForce = 100;
    
    // Randomize topography shape on each load
    const rOffset1 = Math.random() * 1000;
    const rOffset2 = Math.random() * 1000;
    const rFreq1 = 100 + Math.random() * 100;
    const rFreq2 = 200 + Math.random() * 150;
    
    function draw(time = 0) {
        ctx.clearRect(0, 0, width, height);
        ctx.strokeStyle = '#222222'; // Dark subtle lines
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        
        // Time variable for subtle animation
        const t = time * 0.0005;
        
        // Animate idle disturbances
        for (let i = idleDisturbances.length - 1; i >= 0; i--) {
            let d = idleDisturbances[i];
            if (d.growing) {
                d.radius += (400 - d.radius) * 0.04; // Grow to large radius
                d.force += (repulsionForce * 1.5 - d.force) * 0.04; // Grow to high force
            } else {
                d.radius += (0 - d.radius) * 0.12; // Shrink quickly
                d.force += (0 - d.force) * 0.12;
                
                if (d.radius < 5 || d.force < 1) {
                    idleDisturbances.splice(i, 1);
                }
            }
        }
        
        // Calculate a bounding diagonal to ensure the rotated grid covers the screen
        const diag = Math.sqrt(width * width + height * height);
        // We add some buffer so the wavy edges don't show on screen
        const linesCount = Math.ceil(diag / spacingY) + 20;
        const pointsCount = Math.ceil(diag / spacingX) + 20;
        
        // Center offsets so grid revolves around screen center
        const offsetX = (pointsCount * spacingX) / 2;
        const offsetY = (linesCount * spacingY) / 2;
        const cx = width / 2;
        const cy = height / 2;
        
        // Rotation angle (-25 degrees approx for a nice left-bottom to right-top slope)
        const angle = -Math.PI / 7;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        
        for (let i = 0; i < linesCount; i++) {
            ctx.beginPath();
            
            for (let j = 0; j < pointsCount; j++) {
                let baseX = j * spacingX;
                let baseY = i * spacingY;
                
                // To maximize variation while mathematically guaranteeing lines never cross:
                // Max vertical shift between adjacent lines = (30 * 0.4) + (45 * 0.3) = 25.5
                // Since spacing is 40px, the lines will squeeze to 14.5px and expand to 65.5px apart.
                let waveY = baseY 
                    + (Math.sin((baseX + rOffset1) / rFreq1 + (i * 0.4) + t) * 30) 
                    + (Math.cos((baseX + rOffset2) / rFreq2 - (i * 0.3) - (t * 0.8)) * 45);
                
                // Shift grid relative to center, then apply rotation
                let ox = baseX - offsetX;
                let oy = waveY - offsetY;
                
                let x = cx + (ox * cosA - oy * sinA);
                let y = cy + (ox * sinA + oy * cosA);
                
                // Calculate all spatial disturbances
                let totalDX = 0;
                let totalDY = 0;
                
                // 1. Small continuous mouse disturbance
                const smallRadius = 120;
                let mdx = x - mouseX;
                if (Math.abs(mdx) < smallRadius) {
                    let mdy = y - mouseY;
                    if (Math.abs(mdy) < smallRadius) {
                        let distSq = mdx * mdx + mdy * mdy;
                        if (distSq < smallRadius * smallRadius) {
                            let dist = Math.sqrt(distSq);
                            let ease = 1 - (dist / smallRadius);
                            let pushStrength = (ease * ease * ease) * (repulsionForce * 0.4 / 25);
                            totalDX += mdx * pushStrength;
                            totalDY += mdy * pushStrength;
                        }
                    }
                }
                
                // 2. Idle expanding disturbances
                for (let k = 0; k < idleDisturbances.length; k++) {
                    let d = idleDisturbances[k];
                    let idx = x - d.x;
                    if (Math.abs(idx) < d.radius) {
                        let idy = y - d.y;
                        if (Math.abs(idy) < d.radius) {
                            let distSq = idx * idx + idy * idy;
                            if (distSq < d.radius * d.radius) {
                                let dist = Math.sqrt(distSq);
                                let ease = 1 - (dist / d.radius);
                                let pushStrength = (ease * ease * ease) * (d.force / 25);
                                totalDX += idx * pushStrength;
                                totalDY += idy * pushStrength;
                            }
                        }
                    }
                }
                
                x += totalDX;
                y += totalDY;
                
                if (j === -5) {
                    ctx.moveTo(x, y);
                } else {
                    // For perfectly smooth curves we could use bezier/quadratic, 
                    // but with small spacingX (40px) lineTo is fast and smooth enough.
                    ctx.lineTo(x, y);
                }
            }
            
            ctx.stroke();
        }
        
        requestAnimationFrame(draw);
    }
    
    draw();
});
