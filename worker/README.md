# Backend de Gemini en Cloudflare Workers

Este Worker mantiene `GEMINI_API_KEY` en un secreto de Cloudflare y ofrece `POST /api/chat` a la página de GitHub Pages. No pongas la clave en `index.html`, `wrangler.toml` ni en GitHub.

## Configuración y publicación

1. Averigua la URL pública de GitHub Pages en **GitHub → repositorio → Settings → Pages**. En `wrangler.toml`, reemplaza `https://YOUR_GITHUB_USER.github.io` con su origen. Por ejemplo, si la página es `https://usuario.github.io/mi-sitio/`, el origen es `https://usuario.github.io` (sin la ruta ni la barra final). Si usas un dominio personalizado, coloca ese origen.
2. Instala Node.js LTS. Abre una terminal nueva y, desde esta carpeta, inicia sesión en Cloudflare y publica el Worker:

   ```powershell
   npx wrangler@latest login
   npx wrangler@latest deploy
   ```

   `deploy` imprime la URL pública del Worker y crea el servicio. Si Wrangler solicita instalarse, acepta.
3. Crea una clave en [Google AI Studio](https://aistudio.google.com/apikey). Luego, desde esta misma carpeta, guárdala como secreto del Worker:

   ```powershell
   npx wrangler@latest secret put GEMINI_API_KEY
   ```

   Pega la clave cuando la terminal lo solicite; no la añadas a ningún archivo del repositorio.
4. Copia la URL `workers.dev` que imprimió Wrangler, añádele `/api/chat` y asígnala a `GEMINI_WORKER_URL` en `index.html`, por ejemplo:

   ```js
   const GEMINI_WORKER_URL = 'https://santi-gemini-api.TU_SUBDOMINIO.workers.dev/api/chat';
   ```

5. Publica el `index.html` actualizado en GitHub Pages y prueba el asistente desde esa URL HTTPS.

El Worker limita el tamaño de los mensajes, acepta solo el origen configurado y permite hasta 10 solicitudes por minuto por IP. El limitador de Cloudflare es aproximado y funciona por ubicación; cambia `namespace_id` en `wrangler.toml` si `1001` ya está ocupado en tu cuenta.

El endpoint es público para que funcione sin inicio de sesión. CORS restringe el uso desde páginas web de otros orígenes, pero no impide llamadas directas desde otros servidores. Configura límites de uso/cuota para la clave de Gemini y revisa su consumo en Google AI Studio.
