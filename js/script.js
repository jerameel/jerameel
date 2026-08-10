document.addEventListener('DOMContentLoaded', () => {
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
    
    document.addEventListener('mousemove', (e) => {
        mouseX = e.clientX;
        mouseY = e.clientY;
    });
    
    // When mouse leaves the window, move repulsion point far away
    document.addEventListener('mouseleave', () => {
        mouseX = -1000;
        mouseY = -1000;
    });
    
    // Config
    const spacingX = 40;
    const spacingY = 40;
    const repulsionRadius = 250;
    const repulsionForce = 120;
    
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
                
                // Mouse repulsion
                let dx = x - mouseX;
                let dy = y - mouseY;
                let dist = Math.sqrt(dx * dx + dy * dy);
                
                if (dist < repulsionRadius) {
                    let force = (repulsionRadius - dist) / repulsionRadius;
                    force = Math.pow(force, 2); // Smoother easing curve
                    
                    if (dist > 0) {
                        x += (dx / dist) * force * repulsionForce;
                        y += (dy / dist) * force * repulsionForce;
                    }
                }
                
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
