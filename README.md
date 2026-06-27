# unicorn-tg-post

Cloudflare Worker for posting blog news to a Telegram channel. Called by Strapi on blog publish.

## API

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | — | Health check, returns `{ "ok": true }` |
| `POST` | `/post` | `Authorization: Bearer <WORKER_SECRET>` | Post to Telegram |

### POST /post body

```json
{
  "message": "Title\n\nDescription\n\nBody text",
  "linkUrl": "https://example.com/news/slug",
  "imageUrl": "https://example.com/image.jpg",
  "parseMode": "HTML"
}
```

`message` is required. `imageUrl`, `linkUrl`, and `parseMode` are optional.

### Response

Success:

```json
{
  "ok": true,
  "messageId": 123,
  "method": "sendPhoto",
  "imageError": "optional, when photo failed and text-only fallback was used"
}
```

Error:

```json
{ "ok": false, "error": "reason" }
```

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars
# fill in .dev.vars
npm run dev
```

Test:

```bash
curl http://localhost:8787/health

curl -X POST http://localhost:8787/post \
  -H "Authorization: Bearer change-me-shared-secret" \
  -H "Content-Type: application/json" \
  -d '{"message":"Test post","linkUrl":"https://example.com/news/test"}'
```

## Deploy

### One-time setup

1. Log in to Cloudflare:

   ```bash
   npx wrangler login
   ```

2. Set secrets (values are not stored in the repo):

   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHANNEL_ID
   npx wrangler secret put WORKER_SECRET
   ```

3. Deploy:

   ```bash
   npm run deploy
   ```

   Worker URL: `https://unicorn-telegram-posting.<account>.workers.dev`

### Strapi configuration

In the Strapi server `.env`:

```env
TELEGRAM_POSTING_ENABLED=true
TELEGRAM_WORKER_URL=https://unicorn-telegram-posting.<account>.workers.dev/post
TELEGRAM_WORKER_SECRET=<same value as WORKER_SECRET>
```

`TELEGRAM_WORKER_SECRET` on Strapi must match `WORKER_SECRET` on the Worker.

## CI/CD

Push to `main` triggers `.github/workflows/deploy.yml` when these GitHub secrets are set:

- `CLOUDFLARE_API_TOKEN` — token with Workers edit permission
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account ID

Worker secrets (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID`, `WORKER_SECRET`) are configured once via `wrangler secret put`, not in GitHub Actions.
