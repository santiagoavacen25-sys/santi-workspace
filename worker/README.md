# Backend de Gemini en Cloudflare Workers

Este Worker mantiene `GEMINI_API_KEY` en un secreto de Cloudflare y ofrece `POST /api/chat` a la página de GitHub Pages. No pongas la clave en `index.html`, `wrangler.toml` ni en GitHub.

## Configuración y publicación

1. En `wrangler.toml`, reemplaza `https://YOUR_GITHUB_USER.github.io` con el origen exacto de la página. Para GitHub Pages de proyecto, el origen es `https://YOUR_GITHUB_USER.github.io` (sin `/nombre-del-repositorio`). Si usas un dominio personalizado, coloca ese origen en su lugar.
2. Instala Node.js y Wrangler 4.36 o posterior. En una terminal, desde esta carpeta, ejecuta:

   ```powershell
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler deploy
   ```

   Wrangler pedirá la clave de Gemini en la terminal y la guardará como secreto, no en el repositorio.
3. Copia la URL `workers.dev` que imprime el despliegue y añádele `/api/chat`.
4. En `index.html`, asigna esa URL a `GEMINI_WORKER_URL`, por ejemplo:

   ```js
   const GEMINI_WORKER_URL = 'https://santi-gemini-api.TU_SUBDOMINIO.workers.dev/api/chat';
   ```

5. Publica `index.html` actualizado en GitHub Pages.

El Worker limita el tamaño de los mensajes, acepta solo el origen configurado y permite hasta 10 solicitudes por minuto por IP. El limitador de Cloudflare es aproximado y funciona por ubicación; cambia `namespace_id` en `wrangler.toml` si `1001` ya está ocupado en tu cuenta.

El endpoint es público para que funcione sin inicio de sesión. CORS restringe el uso desde páginas web de otros orígenes, pero no impide llamadas directas desde otros servidores. Configura límites de uso/cuota para la clave de Gemini y revisa su consumo en Google AI Studio.
