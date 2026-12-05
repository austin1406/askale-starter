# Admin login (magic link) and dashboard

`/admin` is where the client runs their customers: a drag-and-drop **Pipeline** of jobs, a
**Customers** list with each customer's full history and notes, upcoming bookings, every automated
text and email, and which automations are on. Clients never log in to Supabase. Askale also logs in here and sees
one extra section, **System status**.

Sign-in is by **magic link**: type your email, click the link in your inbox, you're in. No passwords.

## Roles

| Role (`app_metadata.role`) | Who | Sees |
|---|---|---|
| `admin` | Askale | Everything, including System status and missing-key warnings |
| `client` | The business owner (and staff they ask for) | Pipeline, customers, bookings, messages, automations |

Anyone else, including a real Supabase user without a role, is sent back to the login page.

## Pipeline and customers (the simple CRM)

- **Customers** (`/admin/contacts`): one record per person. Every lead (form, booking, missed call,
  text) is linked to a customer automatically by phone, then email, so a repeat customer's jobs,
  texts, emails, bookings and notes show on one page (`/admin/contacts/<id>`). Staff can edit the
  details (their jobs pick up the change, so automations reach the new number), add and delete notes,
  add a new job, and add customers by hand for phone calls and walk-ins (no automatic texts for those).
- **Pipeline** (`/admin`): each job is a card in **New → Contacted → Quoted → Booked → Done**, plus
  **Lost**. Drag a card with a mouse, or use its menu on a phone. Moving a job to **Done** starts the
  review request, rebooking reminder and referral ask (whichever are on). Done and Lost show their
  latest 25; older ones stay on each customer's page.
- Tables: `contacts` and `contact_notes`, plus `leads.contact_id`, in
  `supabase/migrations/20261205000000_contacts_and_pipeline.sql`. Same RLS rules as everything else.
  Contacts can't be deleted from `/admin` (on purpose); do it in Supabase if a client asks.

## How it is protected

- **Proxy** (`src/proxy.ts`): every request to `/admin` checks the Supabase session and role.
- **Pages and actions** (`requireStaff()` in `src/lib/admin-auth.ts`) check again next to the data.
- **Database (RLS)**: the dashboard reads as the signed-in user, and the policies only let through
  users whose role is `admin` or `client` (`public.is_staff()` in the migration). Users can't change
  `app_metadata` themselves.
- **Magic links only go to existing users** (`shouldCreateUser: false`), sign-ups are off in Supabase,
  link requests are rate-limited (5 per IP per 10 minutes), and the form gives the same answer for
  unknown emails.
- `/admin` and `/auth` are `noindex` and disallowed in `robots.txt`.

## One-time setup (per client Supabase project)

Do these in the client's Supabase project (supabase.com → pick the project).

1. **Turn off sign-ups.** Left sidebar **Authentication → Sign In / Providers**. Turn **off**
   *Allow new users to sign up*. Leave the **Email** provider on. Click **Save**.
2. **Tell Supabase where links may go.** **Authentication → URL Configuration**.
   - **Site URL**: the live address, e.g. `https://clientdomain.com` (before launch: the
     `https://<project>.vercel.app` address).
   - **Redirect URLs → Add URL**: add both `https://<project>.vercel.app/**` and
     `https://clientdomain.com/**` (and `http://localhost:3000/**` if you test locally). **Save**.
3. **Make links work on any device** (recommended). **Authentication → Emails → Templates →
   Magic Link**. Replace the template body with:
   ```html
   <h2>Sign in to {{ .SiteURL }}</h2>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email">Sign in</a></p>
   <p>This link works once and expires in an hour. If you didn't ask for it, ignore this email.</p>
   ```
   Click **Save**. (With Supabase's default template the link still works, but only in the same
   browser that asked for it.)
4. **Send login emails through Resend** (needed before the client can log in: Supabase's built-in
   email only reaches members of your Supabase org, and only a few per hour).
   **Authentication → Emails → SMTP Settings** → turn on **Enable custom SMTP**:
   - Sender email: `login@clientdomain.com` (a domain verified in Resend), sender name: the business name
   - Host `smtp.resend.com`, Port `465`, Username `resend`, Password: the client's Resend API key
   - **Save**.
5. **Create the accounts.** **Authentication → Users → Add user → Create new user**. Enter the email,
   any long random password (nobody will use it), tick **Auto Confirm User**, **Create user**.
   Do it once for yourself and once for the client.
6. **Give each account its role.** Left sidebar **SQL Editor → New query**, paste, change the emails,
   click **Run**:
   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'::jsonb
   where email = 'you@askale.app';

   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role": "client"}'::jsonb
   where email = 'owner@clientdomain.com';
   ```
7. Open `https://<site>/admin`, enter your email, click the link in your inbox.

To remove someone's access: **Authentication → Users** → the user's **⋯** menu → **Delete user**.
