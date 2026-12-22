# Налаштування безкоштовного ШІ (Vercel → Settings → Environment Variables)

Після додавання змінних обов’язково зроби **Deployments → Redeploy**.

## 0. Redis (обов’язково — без нього не працюють ліміти, акаунти ШІ і адмін-панель)
Vercel → проєкт → **Storage → Create → Upstash Redis (Free) → Connect Project**.
Змінні UPSTASH_REDIS_REST_URL / KV_REST_API_URL додадуться самі. Потім Redeploy.

## 1. Текстові моделі (додай хоча б одну, краще всі)
- `GROQ_API_KEY` — console.groq.com (безкоштовно, без картки)
- `OPENROUTER_API_KEY` — openrouter.ai (використовуються лише моделі з :free)

## 2. Картинки і редагування фото
- `CF_ACCOUNT_ID` і `CF_API_TOKEN` — Cloudflare → Workers AI (токен з правом Workers AI). Також дає запасні текстові моделі.

## Ліміти на кожен акаунт (api/chat.js, LIMITS і WINDOW)
100 повідомлень і 15 ігор/сайтів/програм на 2 години, 15 картинок на добу. Відлік від першого використання.
Gemini не використовується (умови Google забороняють сервіси, куди можуть заходити до 18 років).
