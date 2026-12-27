# Mobile push delivery

The server queues delivery in the same transaction that writes an in-app agent notification. Each opted-in handset gets one queued job per account and event. Only current agent editors with an active session in the same workspace can receive an alert. A job contains a notification reference, registration identity, token fingerprint and delivery state. The worker reads the live token just before sending and sends generic text plus the routing identifiers. Keep device tokens, Expo credentials and scheduler headers out of logs.

## Cloud Run

1. Apply migrations `0030_mobile` and `0031_mobile_push_queue`. The existing deployment workflow runs migrations before deploying.
2. Configure the mobile Expo project, APNs and FCM credentials, and authenticated push access. Provision `expo-access-token-staging` and `expo-access-token-prod` in Secret Manager for their respective deployments. Give the Cloud Run runtime identity access to the corresponding secret.
3. Enable Cloud Scheduler in the project. Give the deployment identity permission to get, create, update, pause and resume the corresponding HTTP job. Use `MOBILE_PUSH_SCHEDULER_REGION` in GitHub if the Cloud Run region is unsuitable. Restrict access to job configuration since it contains the worker token.
4. For each GitHub environment, generate a distinct `openssl rand -hex 32` value and store it as the environment secret `MOBILE_PUSH_WORKER_SECRET`. Keep the secret separate from `CRON_SECRET` and the Expo access token. Set the environment variable `MOBILE_PUSH_ENABLED=true`. The canonical application URL must be a reachable HTTPS origin.
5. Deploy through the existing trusted branch workflow. It configures the server with the token digest and creates or updates the job `vibesboard-mobile-push-staging` or `vibesboard-mobile-push-prod`. Each job calls the corresponding worker once per minute. To rotate the worker token, replace the GitHub secret and redeploy. To stop push, set the flag to false and redeploy before removing the worker secret so the workflow can pause the job.

## Other installations

Configure the server with `NEXT_PUBLIC_APP_URL`, `EXPO_ACCESS_TOKEN` and `MOBILE_PUSH_ENABLED=true`. Use a dedicated scheduler token generated as above. Store the SHA-256 hex digest of its 64 ASCII characters without a trailing newline as the server variable `MOBILE_PUSH_WORKER_SHA256`. For example, with the original in your secret store and loaded as `WORKER_SECRET`, compute the digest with this command.

```sh
printf '%s' "$WORKER_SECRET" | openssl dgst -sha256 -r | cut -d' ' -f1
```

Schedule an HTTPS POST every minute to `/api/cron/mobile-push` with the original token in the `x-push-worker-token` header. Disable redirect following. The endpoint rejects missing or incorrect credentials with HTTP 401. It returns 503 on a worker failure. Monitor these responses and the worker logs for exhausted attempts. Keep the worker token out of query strings and repositories.

## Delivery behavior

The worker leases up to 100 jobs per batch, with up to five batches per invocation. Leases expire in two minutes so interrupted jobs become available again. A worker rechecks the tenant, conversation, membership, session, role, agent settings, workspace flags and token fingerprint on every attempt. Session removal, opt-out and membership deletion cascade to queued deliveries.

Sending is limited to six attempts over the first hour with exponential backoff. The first receipt check runs after 15 minutes. Missing receipts are polled again with backoff up to seven checks and a 24-hour job age limit. An invalid registration response removes matching subscriptions for that account and workspace. A rotated token survives late errors. An acknowledged ticket with an unavailable receipt is polled without resending. A network interruption before a ticket is recorded can still cause duplicate delivery. Provider acceptance cannot prove that the user saw an alert.

Monitor queue age and outstanding work using a privileged read-only operations connection. The application role has no visibility into this table.

```sql
SELECT count(*) FILTER (WHERE due_at <= now()) AS ready,
       count(*) FILTER (WHERE ticket_id IS NOT NULL) AS awaiting_receipts,
       now() - min(due_at) FILTER (WHERE due_at <= now()) AS oldest_overdue
FROM mobile_push_queue;
```
