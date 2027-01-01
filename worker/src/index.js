const MAX_REQUEST_BYTES = 32 * 1024;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 8000;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function jsonResponse(body, status, origin, allowedOrigin, extraHeaders = {}) {
    const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...extraHeaders
    });

    if (origin && origin === allowedOrigin) {
        headers.set('Access-Control-Allow-Origin', allowedOrigin);
        headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Content-Type');
        headers.set('Access-Control-Max-Age', '86400');
        headers.set('Vary', 'Origin');
    }

    return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

async function readJsonBody(request) {
    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (declaredLength > MAX_REQUEST_BYTES) {
        throw new HttpError(413, 'El mensaje es demasiado grande.');
    }

    if (!request.body) {
        throw new HttpError(400, 'Falta el cuerpo de la solicitud.');
    }

    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_REQUEST_BYTES) {
            await reader.cancel();
            throw new HttpError(413, 'El mensaje es demasiado grande.');
        }
        chunks.push(value);
    }

    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }

    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        throw new HttpError(400, 'La solicitud no contiene JSON válido.');
    }
}

function validateContents(payload) {
    if (!payload || !Array.isArray(payload.contents) ||
        payload.contents.length === 0 || payload.contents.length > MAX_MESSAGES) {
        throw new HttpError(400, 'El historial del chat no es válido.');
    }

    let totalLength = 0;
    const contents = payload.contents.map((message, index) => {
        const expectedRole = index % 2 === 0 ? 'user' : 'model';
        const text = message?.parts?.[0]?.text;
        if (message?.role !== expectedRole ||
            !Array.isArray(message.parts) ||
            message.parts.length !== 1 ||
            typeof text !== 'string' ||
            !text.trim() ||
            text.length > MAX_MESSAGE_LENGTH) {
            throw new HttpError(400, 'El historial contiene un mensaje no válido.');
        }

        totalLength += text.length;
        return { role: expectedRole, parts: [{ text: text.trim() }] };
    });

    if (contents[contents.length - 1].role !== 'user' || totalLength > MAX_REQUEST_BYTES) {
        throw new HttpError(400, 'El historial del chat supera el límite permitido.');
    }

    return contents;
}

async function handleChat(request, env, origin) {
    if (!env.ALLOWED_ORIGIN) {
        return jsonResponse({ error: 'El backend aún no está configurado.' }, 500, origin, env.ALLOWED_ORIGIN);
    }

    if (origin !== env.ALLOWED_ORIGIN) {
        return jsonResponse({ error: 'Origen no permitido.' }, 403, origin, env.ALLOWED_ORIGIN);
    }

    const url = new URL(request.url);
    if (url.pathname !== '/api/chat') {
        return jsonResponse({ error: 'Ruta no encontrada.' }, 404, origin, env.ALLOWED_ORIGIN);
    }

    if (request.method === 'OPTIONS') {
        return jsonResponse(null, 204, origin, env.ALLOWED_ORIGIN);
    }

    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Método no permitido.' }, 405, origin, env.ALLOWED_ORIGIN, {
            Allow: 'POST, OPTIONS'
        });
    }

    const clientIp = request.headers.get('CF-Connecting-IP');
    const rateLimit = await env.AI_RATE_LIMITER.limit({ key: clientIp || 'unknown' });
    if (!rateLimit.success) {
        return jsonResponse({ error: 'Demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.' }, 429, origin, env.ALLOWED_ORIGIN);
    }

    if (!env.GEMINI_API_KEY) {
        console.error('Falta configurar el secreto GEMINI_API_KEY en Cloudflare.');
        return jsonResponse({ error: 'El asistente no está configurado. Inténtalo más tarde.' }, 503, origin, env.ALLOWED_ORIGIN);
    }

    if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
        return jsonResponse({ error: 'El tipo de contenido debe ser application/json.' }, 415, origin, env.ALLOWED_ORIGIN);
    }

    const payload = await readJsonBody(request);
    const contents = validateContents(payload);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55000);

    try {
        const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': env.GEMINI_API_KEY
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: 'Eres un asistente útil para estudiar y organizarse. Responde siempre en español, con claridad y de forma concisa, adaptándote a la pregunta del usuario. Usa Markdown sencillo cuando ayude a organizar la respuesta: encabezados breves, listas y negritas. Para operaciones básicas escribe símbolos legibles como ×, ÷ y · en lugar de comandos LaTeX; no encierres matemáticas simples entre signos $. Reserva LaTeX para fórmulas complejas y mantén las respuestas fáciles de leer.' }]
                },
                contents,
                generationConfig: { temperature: 0.7, maxOutputTokens: 1024 }
            }),
            signal: controller.signal
        });

        if (!response.ok) {
            if (response.status === 429) {
                return jsonResponse({ error: 'Gemini alcanzó su límite de uso. Inténtalo más tarde.' }, 429, origin, env.ALLOWED_ORIGIN);
            }
            if (response.status === 400) {
                return jsonResponse({ error: 'Gemini rechazó el mensaje. Reformúlalo e inténtalo de nuevo.' }, 400, origin, env.ALLOWED_ORIGIN);
            }
            if (response.status === 401 || response.status === 403) {
                console.error('Gemini rechazó la clave del backend.');
                return jsonResponse({ error: 'El servicio de IA no está disponible. Revisa la clave configurada en Cloudflare.' }, 502, origin, env.ALLOWED_ORIGIN);
            }

            console.error('Gemini devolvió el estado HTTP', response.status);
            return jsonResponse({ error: 'Gemini no pudo responder. Inténtalo de nuevo más tarde.' }, 502, origin, env.ALLOWED_ORIGIN);
        }

        const result = await response.json();
        const reply = result.candidates
            ?.flatMap(candidate => candidate.content?.parts || [])
            .map(part => typeof part.text === 'string' ? part.text : '')
            .join('')
            .trim();

        if (!reply) {
            return jsonResponse({ error: 'Gemini no devolvió una respuesta. Reformula el mensaje e inténtalo de nuevo.' }, 502, origin, env.ALLOWED_ORIGIN);
        }

        return jsonResponse({ reply }, 200, origin, env.ALLOWED_ORIGIN);
    } catch (error) {
        if (error.name === 'AbortError') {
            return jsonResponse({ error: 'Gemini tardó demasiado en responder. Inténtalo de nuevo.' }, 504, origin, env.ALLOWED_ORIGIN);
        }

        console.error('No se pudo completar la solicitud a Gemini:', error);
        return jsonResponse({ error: 'No se pudo conectar con Gemini. Inténtalo de nuevo más tarde.' }, 502, origin, env.ALLOWED_ORIGIN);
    } finally {
        clearTimeout(timeout);
    }
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin');
        try {
            return await handleChat(request, env, origin);
        } catch (error) {
            if (error instanceof HttpError) {
                return jsonResponse({ error: error.message }, error.status, origin, env.ALLOWED_ORIGIN);
            }

            console.error('No se pudo procesar la solicitud del Worker:', error);
            return jsonResponse({ error: 'No se pudo procesar la solicitud. Inténtalo de nuevo.' }, 500, origin, env.ALLOWED_ORIGIN);
        }
    }
};
