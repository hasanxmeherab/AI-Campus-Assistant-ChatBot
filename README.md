# DIU Campus Assistant

The DIU Admissions Guide includes a university overview, application instructions, a searchable FAQ, and official DIU resources. The homepage works with the frontend alone. Select **Ask Assistant** or visit `/chat` to open the dedicated English campus chat page, which uses Express and MongoDB to answer from imported university documents.

## Run locally

1. Install Node.js 24 or newer and make a MongoDB instance available.
2. Run `npm ci` at the project root to install dependencies for both npm workspaces.
3. Open two terminals at the project root and run one command block in each.

**Terminal 1 · Express API**

```powershell
cd server
npm start
```

**Terminal 2 · React frontend**

```powershell
cd client
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Vite forwards frontend API requests to the separately running Express server. If you have a dev session running from before the split, stop it with Ctrl+C before using the two terminals.

The API listens on port 3001 and uses local MongoDB at `127.0.0.1:27017` by default. To customize the API port, MongoDB URI, or database name, copy `.env.example` to `.env` at the project root or use `server/.env`. Shell environment variables take priority, then the root `.env`, then `server/.env`. Restart the running processes after changing these settings.

## Verify the connection

Open [the API health endpoint](http://127.0.0.1:3001/api/health). It returns HTTP 200 when MongoDB responds and HTTP 503 when the API cannot reach MongoDB.

To serve a production build through Express, run `npm run build` in `client` while the API is running. Open [http://127.0.0.1:3001](http://127.0.0.1:3001) or use the configured API port.

## Import the DIU knowledge base

Run `npm run import:diu_knowledge_base.json` from the project root or the `server` folder to load `server/info/diu_knowledge_base.json` and `server/info/diucontactinfo.json` into MongoDB. This adds campus information, an undergraduate program list, waiver notes, services, and current contact details. Re-running the command replaces both imports.

To import a text-based PDF, run `npm run import:pdf -- "path/to/document.pdf"`. PDF imports retain source page numbers and any URLs in the excerpts.

With the API running, try the [library search example](http://127.0.0.1:5173/api/search?q=What%20are%20the%20library%20hours%3F). Search returns up to three ranked English keyword matches. Confirm time-sensitive information such as fees and deadlines with DIU.

## Import program fees

Run `npm run import:tuition` from the project root or the `server` folder to import `server/info/DIU_tuition_fees.json` into the same MongoDB search collection. Re-running the command updates the fee dataset after validation. The assistant uses these entries in place of the bundled PDF's sample fee table. The JSON includes unverified figures and incomplete breakdowns. Amounts are in BDT before waivers.

## Import admission requirements

Run `npm run import:admissions` from the project root or the `server` folder to import or update `server/info/admission_requirements.json`. The import keeps undergraduate and postgraduate requirements, applicant qualification types, and the online and in-person document checklists distinct. Programs flagged as unverified and fields left blank are marked accordingly.

## Import scholarships and waivers

Run `npm run import:waivers` from the project root or the `server` folder to import or update `server/info/scholarships_waivers.json`. The import retains each rule’s eligible programs, application details, coverage, intake, and policy status. Confirm conflicting rules and unverified later intakes with DIU.

## Try the chat

After importing the knowledge base, open the dedicated [campus assistant page](http://127.0.0.1:5173/chat) and select a suggested question or enter your own. Try “When does the library open?” and then “And on Fridays?” You can also ask general questions when an AI provider is configured. DIU answers use the imported material, and the API retains supporting citations for verification.

`POST /api/chat` accepts a `question` string of up to 4,000 characters and optional `history` ordered oldest first. Each history entry has a `role` of `user` or `assistant` and a `content` string. The tab keeps the transcript until reload or **New chat**. It sends up to 60 recent messages and 48,000 characters of history with each request.

The chat endpoint is limited to 30 requests per client IP every 15 minutes. When the limit is reached, the API returns HTTP 429 with a `Retry-After` header.

## Assistant scope and content coverage

See [`server/info/chatbot_scope.json`](./server/info/chatbot_scope.json) for the maintained topic coverage, limitations, out-of-scope requests, and answering rules. The current data is partial: faculty-member details and current academic calendars, class routines, and results are not available. Fee figures and admission dates may be unverified or intake-specific. The assistant must identify those limits instead of filling gaps. Public fee schedules are in scope; personal student records and individual payment transactions are not.

## Enable AI answers

### Google Gemini

1. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Add `GEMINI_API_KEY=your_key_here` to `server/.env`. If you already keep your settings in the root `.env`, add it there instead. Keep the key in your server environment.
3. Restart Express with `npm start` from the project root and ask “What time does the library close on Fridays?” in the [campus chat](http://127.0.0.1:5173/chat).

Gemini uses `gemini-3.1-flash-lite` for answers and `gemini-embedding-2` for document retrieval. Both have a free tier subject to project quotas. Set `GEMINI_MODEL` to choose a different Gemini text model with structured output support. [Gemini pricing](https://aistudio.google.com/docs/pricing)

### OpenAI

If Gemini or Groq is unavailable or not configured, the server can use `OPENAI_API_KEY`. Create one in the [OpenAI Platform](https://platform.openai.com/api-keys) and add it to your server environment. The default model is `gpt-4.1-mini`. Set `OPENAI_MODEL` to use a different model that supports Structured Outputs in the Responses API. OpenAI API usage is billed to the configured project.

### GroqCloud fallback

Create a key in [GroqCloud](https://console.groq.com/keys) and set `GROQ_API_KEY` in the root `.env` or `server/.env`. With all keys configured, provider priority is Gemini, then Groq, then OpenAI. Groq is used automatically when Gemini cannot answer. Its default model is `openai/gpt-oss-20b`, which supports Groq strict JSON Schema output; set `GROQ_MODEL` to choose another compatible model. Groq is used for generation, while embeddings use Gemini or OpenAI when available. If no embedding provider works, the assistant uses keyword retrieval with the configured generation providers.

The selected provider receives the current question and recent conversation. For DIU questions it also receives DIU document text. The server reuses document embeddings until the indexed text changes or Express restarts, and checks the model's quotes and numeric values against the retrieved passages. Keep personal information out of demo questions, as provider data terms vary. [Gemini API terms](https://aistudio.google.com/docs/terms)

If no AI key is configured or all configured providers fail or reach their quota, the assistant uses local document search and labels the fallback. The server logs the provider and error category.

## Admin panel

Set `ADMIN_USERNAME` (defaults to `admin`) and a strong `ADMIN_PASSWORD` in the root `.env` or `server/.env`, then restart the API. Open `/admin` on the frontend (for example, `http://127.0.0.1:5173/admin`) and sign in with those credentials. Admin access is disabled when `ADMIN_PASSWORD` is empty. Sessions use an HTTP-only, same-site cookie and expire after eight hours; restarting the API signs admins out.

The panel can add, edit, and delete indexed knowledge entries for faculty, departments, fees, deadlines, and requirements. Changes to imported entries are stored in MongoDB and can be replaced if you re-run the matching import command from its JSON source. New admin entries are stored separately and included in document search.

Imported tuition entries include a structured editor for total cost, admission payment, average semester fee, tuition, other fees, credits, and duration. These values drive the direct fee answers. Admission and waiver passages that only support text edits are labeled **Text-only edit, does not affect structured answers**.

## Freshness fields

Time-sensitive records use `verified_at`, `valid_until`, and `source_url`. Dates use `YYYY-MM-DD`; set unknown dates to `null` instead of guessing. Chat answers warn when the verification date is missing or the validity date has passed, and include the official source URL when available. The admission date records are in `server/info/admissiondate.json`; import them with `npm run import:admissions`.

## Answer quality evaluation

Run `npm run eval` from the project root or the `server` folder to evaluate the deterministic answer pipeline against the local JSON knowledge files. This does not require MongoDB or call a generative provider. It checks expected answer facts and cited passage IDs, prints pass rates by category, and writes detailed results to `server/eval/results/latest.json`. The benchmark questions and their supporting passage IDs are maintained in `server/eval/questions.json`.

The panel stores unanswered question text (with common email, phone, and long-number patterns removed), but does not store full chat transcripts, account identities, or IP addresses. Admins can review, delete, or export this list as CSV. If configured AI providers are unavailable but local search answers the question, it is not added to the unanswered list.
