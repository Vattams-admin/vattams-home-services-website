# Marketplace release preview

The production Pages branch is `main`. On any other Cloudflare Pages branch or Vercel preview,
the build requires both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for a
separate staging project. The preview build rejects the production host even
when a preview variable is set. Configure only the public anon key in Pages;
never put a service-role key or email provider secret in a VITE variable.
Shared browser requests, technician registration, and push token registration
use the same configured project. Use separate staging Firebase credentials for
an end-to-end push test.

Do not use real customer data in a preview. Validate the fee-free registration
migration and matching Edge Functions, email delivery, private KYC, approval,
and technician login with synthetic accounts and documents. Production is a
separate Cloudflare/Supabase rollout and should follow a passing staging check.
