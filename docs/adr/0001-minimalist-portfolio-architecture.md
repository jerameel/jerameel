# ADR 0001: Minimalist Portfolio Architecture

## Status
Accepted

## Context
The project required a minimalist, modern, "mecha" aesthetic focused strictly on core identity, skills, and links, without a bloated tech stack.

Furthermore, the design required a dynamic background (topography map lines) that avoids the mouse cursor and regenerates organically on every page load, rather than a static or simple parallax image.

## Decision
1.  **Tech Stack:** We opted for a zero-dependency, vanilla tech stack (HTML, CSS, JavaScript). No frameworks or utility libraries were used. This ensures lightning-fast load times, zero build steps, and extreme simplicity for a single-page architecture.
2.  **Topography Background:** We implemented an HTML5 `<canvas>` solution with procedural generation in `js/script.js`.
    *   *Why:* Static images or SVGs with CSS parallax were too rigid and repeated noticeably. Drawing procedural splines via Canvas enables dynamic regeneration (different every load) and physics-based cursor repulsion.
3.  **Aesthetic & Styling:** Used a strict dark mode palette with a single tech-green accent color (`#00ff66`).
    *   *Icons:* Used scalable, inline monotone SVGs (`stroke="currentColor"`) for social links and skill categories to avoid loading external icon font libraries.
4.  **Content Management:** All content and assets are served directly through a minimalist DOM structure, keeping the repository entirely self-contained.

## Consequences
*   **Pros:** The repository is extremely lightweight. Anyone can fork or modify it without installing `npm` dependencies. Deployments to platforms like Cloudflare Pages will be instant.
*   **Cons:** Any future requirement for complex state management, routing, or heavy component reuse will require manually building those systems or migrating to a framework later.
