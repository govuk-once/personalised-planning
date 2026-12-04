# Backend

Two Node.js 24 Lambdas between the Next.js server and the two agents.

```
Next.js Server Action → Api Lambda → DynamoDB jobs table
                           └→ Worker Lambda (async) → agent → saves the reply to the job
```

- **Api** (`src/api-handler.ts`): `start_chat` and `start_plan` save a pending job and start the Worker. `get_job` returns the job. The page polls it.
- **Worker** (`src/worker-handler.ts`): calls the agent and saves its reply.
- Deployed by `infrastructure/lib/jobs/`. `MAX_WORKERS` is in `worker-function.ts` there.

## Check it

```bash
cd backend
npm ci
npm run typecheck
npm run lint
npm run format
```

## Run it locally

`make local` runs the whole service (`docs/end-to-end/pipeline.md`). `QUICK_REPLIES=off make local`
turns off the answer buttons and date picker under the agent's questions; deployed, it's the
`quickReplies` setting.
